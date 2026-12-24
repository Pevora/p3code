#!/usr/bin/env node
import * as NodeUtil from "node:util";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { CodexSettings, ProviderInstanceId } from "@t3tools/contracts";
import type { CodebaseMapTask } from "@t3tools/provider-core/server/textGeneration";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import {
  describeFiles,
  writeDraft,
  writeExplanations,
} from "../../apps/server/src/codebaseMap/outline.ts";
import * as ServerConfig from "../../apps/server/src/config.ts";
import * as CodexTextGeneration from "../../apps/server/src/textGeneration/CodexTextGeneration.ts";
import { gradeExplanations, gradeMap } from "./grade.ts";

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

const cases = [
  {
    id: "desktop",
    source: "Reported map of an 82-file app that left 54 files without a part, December 2026",
    directory: "apps/desktop",
  },
  {
    id: "small",
    source: "Control: a package small enough to map in one go",
    directory: "packages/provider-pi",
  },
].filter(({ id }) => values.case === undefined || values.case.split(",").includes(id));
if (cases.length === 0) throw new Error(`Unknown --case ${values.case}.`);

const settings = Schema.decodeSync(CodexSettings)({});
const encodeReport = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

await Effect.runPromise(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const baseline = values.baseline ? yield* fs.readFileString(values.baseline) : undefined;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const repository = path.resolve(import.meta.dirname, "../..");
    const generation = yield* CodexTextGeneration.makeCodexTextGeneration(settings);
    const samples = cases.flatMap((entry) =>
      Array.from({ length: Number(values.samples) }, (_, sample) => ({ ...entry, sample })),
    );
    const results = yield* Effect.forEach(
      samples,
      Effect.fnUntraced(function* ({ id, source, directory, sample }) {
        const cwd = path.join(repository, directory);
        const listed = yield* spawner.string(ChildProcess.make("git", ["ls-files"], { cwd }));
        const files = listed.split("\n").filter((file) => file !== "");
        const project = { title: directory, files };
        const startedAt = yield* Clock.currentTimeMillis;
        const calls: Array<CodebaseMapTask["type"]> = [];
        const generate = (task: CodebaseMapTask) => {
          calls.push(task.type);
          return generation.generateCodebaseMap({
            cwd,
            projectCwd: cwd,
            projectTitle: project.title,
            listing: describeFiles(files),
            fileCount: files.length,
            task,
            modelSelection: {
              instanceId: ProviderInstanceId.make("codex"),
              model,
              options: [{ id: "reasoningEffort", value: effort }],
            },
          });
        };
        const drawn = yield* writeDraft(generate, { type: "draw" }, project);
        const outline = yield* writeExplanations(
          generate,
          drawn,
          drawn.parts,
          project,
          () => Effect.void,
        );
        const contents = new Map(
          yield* Effect.forEach(
            new Set(
              outline.parts.flatMap(({ howItWorks }) =>
                howItWorks.flatMap(({ snippet }) => snippet?.path ?? []),
              ),
            ),
            (file) =>
              fs.readFileString(path.join(cwd, file)).pipe(
                Effect.orElseSucceed(() => ""),
                Effect.map((text) => [file, text] as const),
              ),
          ),
        );
        const seconds = Math.round(((yield* Clock.currentTimeMillis) - startedAt) / 1000);
        const map = gradeMap(outline, files);
        const explanations = gradeExplanations(outline, contents);
        const grade = { ...map, explanations, passed: map.passed && explanations.passed };
        yield* Effect.log(id, sample, { ...grade, seconds, calls: calls.join(" ") });
        return { id, source, sample, seconds, calls, ...grade, outline };
      }),
      { concurrency: 3 },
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
      ServerConfig.layerTest(process.cwd(), { prefix: "t3-map-eval-state-" }).pipe(
        Layer.provideMerge(NodeServices.layer),
      ),
    ),
    Effect.scoped,
  ),
);
