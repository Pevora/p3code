import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import {
  type CodebaseMapAddThreadInput,
  CodebaseMapThread,
  CodebaseMapThreadPlace,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts";

import {
  type CodebaseMapThreadRepositoryError,
  PersistenceDecodeError,
  PersistenceSqlError,
} from "./Errors.ts";

const Places = Schema.fromJsonString(Schema.Array(CodebaseMapThreadPlace));
const ThreadRow = CodebaseMapThread.mapFields((fields) => ({ ...fields, places: Places }));

export class CodebaseMapThreadRepository extends Context.Service<
  CodebaseMapThreadRepository,
  {
    /** Last active first. Archived and deleted threads are left out. */
    readonly list: (
      projectId: ProjectId,
    ) => Effect.Effect<ReadonlyArray<CodebaseMapThread>, CodebaseMapThreadRepositoryError>;
    readonly add: (
      input: CodebaseMapAddThreadInput,
    ) => Effect.Effect<void, CodebaseMapThreadRepositoryError>;
  }
>()("t3/persistence/CodebaseMapThreads/CodebaseMapThreadRepository") {}

const toRepositoryError = (operation: string) => (cause: unknown) =>
  Schema.isSchemaError(cause)
    ? PersistenceDecodeError.fromSchemaError("CodebaseMapThread", cause)
    : new PersistenceSqlError({ operation, cause });

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const listThreads = SqlSchema.findAll({
    Request: ProjectId,
    Result: ThreadRow,
    execute: (projectId) =>
      sql`
        SELECT m.thread_id AS "threadId", m.places_json AS "places", t.title AS "title"
        FROM codebase_map_threads m
        LEFT JOIN orchestration_v2_projection_threads t ON t.thread_id = m.thread_id
        WHERE m.project_id = ${projectId} AND t.deleted_at IS NULL AND t.archived_at IS NULL
        ORDER BY t.updated_at IS NULL DESC, t.updated_at DESC, m.thread_id
      `,
  });
  const findPlaces = SqlSchema.findAll({
    Request: Schema.Struct({ projectId: ProjectId, threadId: ThreadId }),
    Result: Schema.Struct({ places: Places }),
    execute: ({ projectId, threadId }) =>
      sql`
        SELECT places_json AS "places"
        FROM codebase_map_threads
        WHERE project_id = ${projectId} AND thread_id = ${threadId}
      `,
  });
  const encodePlaces = Schema.encodeEffect(Places);

  const addThread = Effect.fnUntraced(function* (input: CodebaseMapAddThreadInput) {
    const { projectId, threadId } = input;
    const [stored] = yield* findPlaces({ projectId, threadId });
    const places = new Map(
      [...(stored?.places ?? []), ...input.places].map((place) => [place.id, place]),
    );
    const placesJson = yield* encodePlaces([...places.values()]);
    yield* sql`
      INSERT INTO codebase_map_threads (project_id, thread_id, places_json)
      VALUES (${projectId}, ${threadId}, ${placesJson})
      ON CONFLICT (project_id, thread_id) DO UPDATE SET places_json = excluded.places_json
    `;
  });

  return CodebaseMapThreadRepository.of({
    list: Effect.fn("CodebaseMapThreadRepository.list")(function (projectId) {
      return listThreads(projectId).pipe(
        NodeSqliteClient.readOnly,
        Effect.mapError(toRepositoryError("listCodebaseMapThreads")),
      );
    }),
    add: Effect.fn("CodebaseMapThreadRepository.add")(function (input) {
      return sql
        .withTransaction(addThread(input))
        .pipe(Effect.mapError(toRepositoryError("addCodebaseMapThread")));
    }),
  });
});

export const layer = Layer.effect(CodebaseMapThreadRepository, make);
