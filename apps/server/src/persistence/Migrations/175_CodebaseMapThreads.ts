import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS codebase_map_threads (
      project_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      places_json TEXT NOT NULL,
      PRIMARY KEY (project_id, thread_id)
    ) WITHOUT ROWID
  `;
});
