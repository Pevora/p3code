import * as Context from "effect/Context";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import { CodebaseMapOutline, ProjectId } from "@t3tools/contracts";

import {
  type CodebaseMapOutlineRepositoryError,
  PersistenceDecodeError,
  PersistenceSqlError,
} from "./Errors.ts";

const OutlineRow = Schema.Struct({
  outline: Schema.fromJsonString(CodebaseMapOutline),
});

export class CodebaseMapOutlineRepository extends Context.Service<
  CodebaseMapOutlineRepository,
  {
    readonly get: (
      projectId: ProjectId,
    ) => Effect.Effect<Option.Option<CodebaseMapOutline>, CodebaseMapOutlineRepositoryError>;
    readonly put: (
      projectId: ProjectId,
      outline: CodebaseMapOutline,
    ) => Effect.Effect<void, CodebaseMapOutlineRepositoryError>;
  }
>()("t3/persistence/CodebaseMapOutlines/CodebaseMapOutlineRepository") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  const findOutline = SqlSchema.findOneOption({
    Request: ProjectId,
    Result: OutlineRow,
    execute: (projectId) =>
      sql`
        SELECT outline_json AS "outline"
        FROM codebase_map_outlines
        WHERE project_id = ${projectId}
      `,
  });
  const encodeOutline = Schema.encodeEffect(Schema.fromJsonString(CodebaseMapOutline));

  return CodebaseMapOutlineRepository.of({
    get: Effect.fn("CodebaseMapOutlineRepository.get")(function (projectId) {
      return findOutline(projectId).pipe(
        NodeSqliteClient.readOnly,
        Effect.map(Option.map((row) => row.outline)),
        Effect.mapError((cause) =>
          Schema.isSchemaError(cause)
            ? PersistenceDecodeError.fromSchemaError("CodebaseMapOutline", cause)
            : new PersistenceSqlError({ operation: "getCodebaseMapOutline", cause }),
        ),
      );
    }),
    put: Effect.fn("CodebaseMapOutlineRepository.put")(function (projectId, outline) {
      return encodeOutline(outline).pipe(
        Effect.mapError((cause) =>
          PersistenceDecodeError.fromSchemaError("CodebaseMapOutline", cause),
        ),
        Effect.flatMap((outlineJson) =>
          sql`
            INSERT INTO codebase_map_outlines (project_id, outline_json)
            VALUES (${projectId}, ${outlineJson})
            ON CONFLICT (project_id) DO UPDATE SET outline_json = excluded.outline_json
          `.pipe(
            Effect.mapError(
              (cause) => new PersistenceSqlError({ operation: "putCodebaseMapOutline", cause }),
            ),
          ),
        ),
        Effect.asVoid,
      );
    }),
  });
});

export const layer = Layer.effect(CodebaseMapOutlineRepository, make);
