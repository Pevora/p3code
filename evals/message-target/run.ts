#!/usr/bin/env node
import * as NodeUtil from "node:util";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { CodexSettings, ProviderInstanceId } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as ServerConfig from "../../apps/server/src/config.ts";
import * as CodexTextGeneration from "../../apps/server/src/textGeneration/CodexTextGeneration.ts";
import { cases as allCases } from "./cases.ts";

const { values } = NodeUtil.parseArgs({
  options: {
    model: { type: "string", default: "gpt-6-luna" },
    effort: { type: "string", default: "low" },
    out: { type: "string" },
    baseline: { type: "string" },
    case: { type: "string" },
    samples: { type: "string", default: "3" },
  },
});
if (!values.out) throw new Error("Use --out <directory>.");
const { model, effort, out } = values;
const cases = allCases.filter(
  ({ id }) => values.case === undefined || values.case.split(",").includes(id),
);
if (cases.length === 0) throw new Error(`Unknown --case ${values.case}.`);

const settings = Schema.decodeSync(CodexSettings)({});
const encodeReport = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

await Effect.runPromise(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const baseline = values.baseline ? yield* fs.readFileString(values.baseline) : undefined;
    const generation = yield* CodexTextGeneration.makeCodexTextGeneration(settings);
    const samples = cases.flatMap((entry) =>
      Array.from({ length: Number(values.samples) }, (_, sample) => ({ ...entry, sample })),
    );
    const results = yield* Effect.forEach(
      samples,
      Effect.fnUntraced(function* ({ id, source, sample, message, places, threads, expected }) {
        const startedAt = yield* Clock.currentTimeMillis;
        const { threadIndex } = yield* generation.generateMessageTarget({
          cwd: process.cwd(),
          message,
          places,
          threads,
          modelSelection: {
            instanceId: ProviderInstanceId.make("codex"),
            model,
            options: [{ id: "reasoningEffort", value: effort }],
          },
        });
        const latencyMs = (yield* Clock.currentTimeMillis) - startedAt;
        const chosen = threadIndex === null ? null : threadIndex + 1;
        const passed = chosen === expected;
        yield* Effect.log(id, sample, { passed, chosen, expected, latencyMs });
        return { id, source, sample, message, chosen, expected, passed, latencyMs };
      }),
      { concurrency: 4 },
    );
    yield* fs.makeDirectory(out, { recursive: true });
    yield* fs.writeFileString(path.join(out, "results.json"), yield* encodeReport(results));
    if (baseline !== undefined) {
      yield* fs.writeFileString(path.join(out, "baseline.json"), baseline);
    }
    yield* Effect.log(
      `${results.filter(({ passed }) => passed).length}/${results.length} passed; results in ${out}`,
    );
  }).pipe(
    Effect.provide(
      ServerConfig.layerTest(process.cwd(), { prefix: "t3-message-target-eval-state-" }).pipe(
        Layer.provideMerge(NodeServices.layer),
      ),
    ),
    Effect.scoped,
  ),
);
