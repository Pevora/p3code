import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Ref from "effect/Ref";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import {
  type CodebaseMapAddThreadInput,
  CodebaseMapError,
  type CodebaseMapFiles,
  type CodebaseMapOutline,
  type CodebaseMapOutlineInput,
  type CodebaseMapOutlineResult,
  type CodebaseMapOutlineRun,
  type CodebaseMapReadInput,
  type CodebaseMapRouteMessageInput,
  type CodebaseMapRouteMessageResult,
  type CodebaseMapThreadsInput,
  type CodebaseMapThreadsResult,
  type CodebaseMapWriteOutlineInput,
  type OrchestrationV2Run,
  type OrchestrationV2ThreadShell,
  type ProjectId,
  type RunId,
  type ThreadId,
} from "@t3tools/contracts";
import type {
  CodebaseMapDraft,
  CodebaseMapTask,
} from "@t3tools/provider-core/server/textGeneration";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";

import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as CodebaseMapOutlines from "../persistence/CodebaseMapOutlines.ts";
import * as CodebaseMapThreads from "../persistence/CodebaseMapThreads.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as WorkspaceEntries from "../workspace/WorkspaceEntries.ts";
import {
  IMPORT_SEARCHES,
  type ImportLine,
  type WorkspacePackage,
  resolveImportLinks,
} from "./importLinks.ts";
import {
  describeChanges,
  describeFiles,
  filesOfPart,
  type MappedProject,
  touchedParts,
  unownedFiles,
  withoutVendoredCopies,
  writeDraft,
  writeExplanations,
} from "./outline.ts";

const MAX_FILES = 20_000;
const MAX_LINKS = 60_000;
const MAX_OUTPUT_BYTES = 32 * 1024 * 1024;
/** Older ones are rarely what a message means, and each makes the choice slower. */
const MOST_ROUTED_THREADS = 20;
/** The user waits for this. After that, their message starts a thread as it would without it. */
const ROUTE_TIMEOUT = "25 seconds";
const VISIBLE_FILES_ONLY = ":(exclude,glob)**/.*/**";
const CHECKPOINT_READS = 60;
const MOST_SEEN_RUNS = 1_000;
const ENDED_RUN_STATUSES: ReadonlySet<OrchestrationV2Run["status"]> = new Set([
  "completed",
  "failed",
  "interrupted",
  "cancelled",
  "rolled_back",
]);

/** A run whose changes are not on the map yet. */
interface ThreadRun {
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly worktreePath: string | null;
  /** Rewound, so its changes were taken back. */
  readonly isUndone: boolean;
  readonly isRetry: boolean;
}

const runKey = ({ runId, isUndone }: Pick<ThreadRun, "runId" | "isUndone">) =>
  isUndone ? `${runId}:undone` : runId;

export class CodebaseMap extends Context.Service<
  CodebaseMap,
  {
    readonly read: (
      input: CodebaseMapReadInput,
    ) => Effect.Effect<CodebaseMapFiles, CodebaseMapError>;
    /** Follows threads, so that a drawn map shows what they change. */
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    /** The outline now, and again whenever one is being written or was. */
    readonly subscribeOutline: (
      input: CodebaseMapOutlineInput,
    ) => Stream.Stream<CodebaseMapOutlineResult, CodebaseMapError>;
    readonly writeOutline: (
      input: CodebaseMapWriteOutlineInput,
    ) => Effect.Effect<CodebaseMapOutlineResult, CodebaseMapError>;
    /** The threads that were started from the project's map. */
    readonly threads: (
      input: CodebaseMapThreadsInput,
    ) => Effect.Effect<CodebaseMapThreadsResult, CodebaseMapError>;
    readonly addThread: (input: CodebaseMapAddThreadInput) => Effect.Effect<void, CodebaseMapError>;
    /** Finds the thread of the map that a message follows up on. */
    readonly routeMessage: (
      input: CodebaseMapRouteMessageInput,
    ) => Effect.Effect<CodebaseMapRouteMessageResult, CodebaseMapError>;
  }
>()("t3/codebaseMap/CodebaseMap") {}

const nowIso = Clock.currentTimeMillis.pipe(
  Effect.map((millis) => DateTime.formatIso(DateTime.makeUnsafe(millis))),
);

/** `git grep -z` rows: path, NUL, then the matching line. */
function* grepRows(stdout: string): Generator<ImportLine> {
  for (const row of stdout.split("\n")) {
    const separator = row.indexOf("\0");
    if (separator > 0) yield { path: row.slice(0, separator), text: row.slice(separator + 1) };
  }
}

const failureDetail = (cause: Cause.Cause<unknown>): string => {
  const error = Cause.squash(cause);
  return Predicate.hasProperty(error, "detail") && Predicate.isString(error.detail)
    ? error.detail
    : "The systems could not be drawn.";
};

const threadStatus = (shell: OrchestrationV2ThreadShell, now: number): string => {
  if (shell.pendingRuntimeRequest !== null) return "waiting for the user's answer";
  if (shell.activeRunId !== null) return "working now";
  const minutes = Math.round((now - DateTime.toEpochMillis(shell.updatedAt)) / 60_000);
  return `not working, last active ${minutes} minutes ago`;
};

const make = Effect.gen(function* () {
  const vcsProcess = yield* VcsProcess.VcsProcess;
  const workspaceEntries = yield* WorkspaceEntries.WorkspaceEntries;
  const outlines = yield* CodebaseMapOutlines.CodebaseMapOutlineRepository;
  const mapThreads = yield* CodebaseMapThreads.CodebaseMapThreadRepository;
  const projectionStore = yield* ProjectionStore.ProjectionStoreV2;
  const projects = yield* ProjectService.ProjectService;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
  const textGeneration = yield* TextGeneration.TextGeneration;
  const serviceScope = yield* Effect.scope;
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const fileSystem = yield* FileSystem.FileSystem;
  const runs = yield* SubscriptionRef.make<ReadonlyMap<ProjectId, CodebaseMapOutlineRun>>(
    new Map(),
  );
  const waiting = yield* Ref.make<ReadonlyMap<ProjectId, ReadonlyArray<ThreadRun>>>(new Map());
  const seenRuns = yield* Ref.make<ReadonlySet<string>>(new Set());

  /** None when git cannot answer here: no repository, or no git. */
  const git = Effect.fn("CodebaseMap.git")(function* (cwd: string, args: ReadonlyArray<string>) {
    const output = yield* vcsProcess
      .run({
        operation: "CodebaseMap.git",
        command: "git",
        args: [
          ...VcsProcess.WORKSPACE_GIT_HARDENED_CONFIG_ARGS,
          ...["core.quotePath=false", "grep.threads=4", "grep.lineNumber=false"].flatMap(
            (setting) => ["-c", setting],
          ),
          ...["grep.column=false", "grep.fullName=false", "submodule.recurse=false"].flatMap(
            (setting) => ["-c", setting],
          ),
          ...args,
        ],
        cwd,
        allowNonZeroExit: true,
        maxOutputBytes: MAX_OUTPUT_BYTES,
        outputMode: "truncate",
        appendTruncationMarker: false,
        concurrency: { key: "CodebaseMap.git", limit: 4 },
      })
      .pipe(Effect.option);
    // git grep exits 1 when nothing matches.
    return Option.filter(output, ({ exitCode }) => exitCode <= 1);
  });

  const listFiles = Effect.fn("CodebaseMap.listFiles")(function* (cwd: string) {
    const [listed, deleted] = yield* Effect.all(
      [
        git(cwd, ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--deduplicate"]),
        git(cwd, ["ls-files", "-z", "--deleted"]),
      ],
      { concurrency: "unbounded" },
    );
    const paths = (stdout: string) => stdout.split("\0").filter((path) => path !== "");
    if (Option.isSome(listed) && listed.value.exitCode === 0) {
      const missing = new Set(Option.isSome(deleted) ? paths(deleted.value.stdout) : []);
      return {
        files: paths(listed.value.stdout).filter((path) => !missing.has(path)),
        truncated: listed.value.stdoutTruncated,
        inRepository: true,
      };
    }
    const { entries, truncated } = yield* workspaceEntries.list({ cwd }).pipe(
      Effect.mapError(
        (cause) =>
          new CodebaseMapError({
            operation: "read",
            detail: "Could not list this project's files.",
            cause,
          }),
      ),
    );
    return {
      files: entries.flatMap((entry) =>
        entry.kind === "file" && entry.ignored !== true ? [entry.path] : [],
      ),
      truncated,
      inRepository: false,
    };
  });

  const readLinks = Effect.fn("CodebaseMap.readLinks")(function* (
    cwd: string,
    files: ReadonlyArray<string>,
  ) {
    const grep = (args: ReadonlyArray<string>, pathspecs: ReadonlyArray<string>) =>
      git(cwd, [
        "grep",
        "--untracked",
        "--no-color",
        "-I",
        "-z",
        ...args,
        "--",
        ...pathspecs,
        VISIBLE_FILES_ONLY,
      ]).pipe(Effect.map(Option.match({ onNone: () => "", onSome: ({ stdout }) => stdout })));
    const [packageNames, ...imports] = yield* Effect.all(
      [
        grep(
          ["-m", "1", "-E", "-e", '^[[:space:]]*"?name"?[[:space:]]*[:=]'],
          ["*package.json", "*Cargo.toml"],
        ),
        ...IMPORT_SEARCHES.map(({ extensions, pattern }) =>
          grep(
            ["-E", "-e", pattern],
            extensions.map((extension) => `*.${extension}`),
          ),
        ),
      ],
      { concurrency: "unbounded" },
    );
    const packages: Array<WorkspacePackage> = [];
    for (const { path, text } of grepRows(packageNames)) {
      const name = /name"?\s*[:=]\s*"([^"]+)"/.exec(text)?.[1];
      const directory = /^(?:(.*)\/)?(?:package\.json|Cargo\.toml)$/.exec(path);
      if (name !== undefined && directory) packages.push({ name, directory: directory[1] ?? "" });
    }
    return resolveImportLinks(files, imports.values().flatMap(grepRows), packages).slice(
      0,
      MAX_LINKS * 2,
    );
  });

  const read: CodebaseMap["Service"]["read"] = Effect.fn("CodebaseMap.read")(function* ({ cwd }) {
    const listed = yield* listFiles(cwd);
    const files = withoutVendoredCopies(listed.files).slice(0, MAX_FILES);
    return {
      files,
      links: listed.inRepository ? yield* readLinks(cwd, files) : [],
      truncated: listed.truncated || files.length < listed.files.length,
    };
  });

  const readStored = (projectId: ProjectId) =>
    outlines.get(projectId).pipe(
      Effect.mapError(
        (cause) =>
          new CodebaseMapError({
            operation: "outline",
            detail: "Could not read the saved map.",
            cause,
          }),
      ),
      Effect.map(Option.getOrNull),
    );

  const subscribeOutline: CodebaseMap["Service"]["subscribeOutline"] = ({ projectId }) =>
    SubscriptionRef.changes(runs).pipe(
      Stream.map((current) => current.get(projectId) ?? null),
      Stream.changesWith((left, right) => left === right),
      Stream.mapEffect((run) =>
        readStored(projectId).pipe(Effect.map((outline) => ({ run, outline }))),
      ),
    );

  const taskFor = (
    { partId, explain }: CodebaseMapWriteOutlineInput,
    stored: CodebaseMapOutline | null,
    files: ReadonlyArray<string>,
  ): CodebaseMapTask | null => {
    if (explain === true) {
      return stored === null
        ? null
        : {
            type: "explain",
            // The one somebody is looking at comes first.
            parts: stored.parts
              .filter(({ howItWorks }) => howItWorks.length === 0)
              .toSorted((left, right) => Number(right.id === partId) - Number(left.id === partId)),
            outline: stored,
          };
    }
    if (partId === undefined) return { type: "draw" };
    const part = stored?.parts.find(({ id }) => id === partId);
    return stored === null || part === undefined
      ? null
      : { type: "split", part, files: filesOfPart(stored.parts, partId, files), outline: stored };
  };

  /** Has those who watch the project's outline read it again before the run is over. */
  const showProgress = (projectId: ProjectId) =>
    SubscriptionRef.update(runs, (current) => {
      const run = current.get(projectId);
      return run === undefined ? current : new Map(current).set(projectId, { ...run });
    });

  const carryOut = Effect.fn("CodebaseMap.carryOut")(function* (
    projectId: ProjectId,
    task: CodebaseMapTask,
    folders: { readonly cwd: string; readonly projectCwd: string },
    project: MappedProject,
  ) {
    const [settings, providers] = yield* Effect.all([
      serverSettings.getSettings,
      providerRegistry.getProviders,
    ]);
    const modelSelection = ServerSettings.resolveCodebaseMapModelSelection(
      resolveProjectSettings(settings, projectId).settings,
      providers,
      projectId,
    );
    const listing = describeFiles(project.files);
    const generate = (next: CodebaseMapTask) =>
      textGeneration.generateCodebaseMap({
        ...folders,
        projectTitle: project.title,
        listing,
        fileCount: project.files.length,
        task: next,
        modelSelection,
        projectId,
      });
    const saverAt = (generatedAt: string) => (draft: CodebaseMapDraft) =>
      outlines
        .put(projectId, { ...draft, generatedAt, modelSelection })
        .pipe(Effect.andThen(showProgress(projectId)));
    if (task.type === "explain") {
      const save = saverAt(yield* nowIso);
      yield* writeExplanations(generate, task.outline, task.parts, project, save);
      return;
    }
    const drawn = yield* writeDraft(generate, task, project);
    if (
      drawn.parts.length === 0 ||
      (task.type === "split" && !drawn.parts.some(({ parentId }) => parentId === task.part.id))
    ) {
      return yield* new CodebaseMapError({
        operation: "writeOutline",
        detail: "The model did not name any parts. Try again.",
      });
    }
    // What was never explained stays that way until somebody asks, as on maps from before there was any.
    const neverExplained = new Set(
      task.type === "draw"
        ? []
        : task.outline.parts.flatMap(({ id, howItWorks }) => (howItWorks.length === 0 ? [id] : [])),
    );
    const toExplain = drawn.parts.filter(
      ({ id, howItWorks }) => howItWorks.length === 0 && !neverExplained.has(id),
    );
    // One time for all of them, since clients read the project's files again for each new one.
    const save = saverAt(yield* nowIso);
    yield* save(drawn);
    if (toExplain.length === 0) return;
    // The parts are worth having without it, and the app offers to explain what is left.
    yield* writeExplanations(generate, drawn, toExplain, project, save).pipe(
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.interrupt
          : Effect.logWarning("Codebase map could not be explained", { projectId, cause }),
      ),
    );
  });

  const write = Effect.fn("CodebaseMap.write")(function* (
    input: CodebaseMapWriteOutlineInput,
    project: { readonly title: string; readonly workspaceRoot: string },
    stored: CodebaseMapOutline | null,
  ) {
    const { cwd, projectId } = input;
    const files = withoutVendoredCopies((yield* listFiles(cwd)).files);
    const task = taskFor(input, stored, files);
    if (task === null) {
      return yield* new CodebaseMapError({
        operation: "writeOutline",
        detail: "This part is no longer on the map.",
      });
    }
    yield* carryOut(
      projectId,
      task,
      { cwd, projectCwd: project.workspaceRoot },
      { title: project.title, files },
    );
  });

  /** A run's checkpoint comes shortly after the run ends, and says which files it changed. */
  const awaitCheckpoint = Effect.fn("CodebaseMap.awaitCheckpoint")(function* ({
    threadId,
    runId,
  }: ThreadRun) {
    for (let attempt = 0; attempt < CHECKPOINT_READS; attempt += 1) {
      const run = yield* projectionStore.getRun(threadId, runId);
      if (run === undefined || run.checkpointId !== null) return run;
      yield* Effect.sleep("500 millis");
    }
    return undefined;
  });

  const readChange = Effect.fn("CodebaseMap.readChange")(function* (change: ThreadRun) {
    const run = yield* awaitCheckpoint(change);
    if (run === undefined || run.checkpointId === null) return [];
    const { checkpoints, messages } = yield* projectionStore.getThreadRecords(
      change.threadId,
      ["checkpoints", "messages"],
      { checkpointIds: [run.checkpointId], messageIds: [run.userMessageId] },
    );
    const files = checkpoints.flatMap((checkpoint) => checkpoint.files);
    if (files.length === 0) return [];
    return [{ request: messages[0]?.text ?? "", isUndone: change.isUndone, files }];
  });

  /** Brings the outline in line with what threads changed in one folder. */
  const reflect = Effect.fn("CodebaseMap.reflect")(function* (
    projectId: ProjectId,
    runsToMap: ReadonlyArray<ThreadRun>,
  ) {
    const stored = yield* readStored(projectId);
    const project = Option.getOrUndefined(yield* projects.getShell(projectId));
    const [first] = runsToMap;
    if (stored === null || project === undefined || first === undefined) return;
    const { title, workspaceRoot } = project;
    // A worktree is often removed once merged, which leaves its changes in the project's folder.
    const isInWorktree =
      first.worktreePath !== null &&
      (yield* fileSystem.exists(first.worktreePath).pipe(Effect.orElseSucceed(() => false)));
    const cwd = isInWorktree ? first.worktreePath : workspaceRoot;
    const [changes, listed, inProject, prefix] = yield* Effect.all(
      [
        Effect.forEach(runsToMap, readChange, { concurrency: 4 }).pipe(
          Effect.map((all) => all.flat()),
        ),
        listFiles(cwd),
        isInWorktree ? listFiles(workspaceRoot) : Effect.succeed({ files: [] }),
        git(cwd, ["rev-parse", "--show-prefix"]),
      ],
      { concurrency: "unbounded" },
    );
    const files = withoutVendoredCopies(listed.files);
    // Checkpoints name files from the repository's root, which can be above the project's folder.
    const above = Option.match(prefix, {
      onNone: () => "",
      onSome: ({ stdout }) => stdout.replace(/\n$/, ""),
    });
    const inFolder = changes.flatMap((change) => {
      const own = change.files.flatMap((file) =>
        file.path.startsWith(above) ? [{ ...file, path: file.path.slice(above.length) }] : [],
      );
      return own.length === 0 ? [] : [{ ...change, files: own }];
    });
    if (inFolder.length === 0) {
      // Whoever waits for these runs sees by the time that the map has caught up.
      yield* outlines.put(projectId, { ...stored, generatedAt: yield* nowIso });
      return;
    }
    const present = new Set(files);
    const changedFiles = [
      ...new Set(inFolder.flatMap((change) => change.files.map(({ path }) => path))),
    ];
    yield* carryOut(
      projectId,
      {
        type: "update",
        changes: describeChanges(inFolder, present),
        unclaimed: unownedFiles(
          stored.parts,
          changedFiles.filter((path) => present.has(path)),
        ),
        touched: touchedParts(stored.parts, changedFiles),
        outline: stored,
      },
      { cwd, projectCwd: workspaceRoot },
      {
        title,
        files,
        unmergedFiles: withoutVendoredCopies(inProject.files).filter((path) => !present.has(path)),
        changedFiles,
      },
    );
  });

  /** One at a time for a project. Says what is running, which is another run if one already was. */
  const begin = Effect.fnUntraced(function* <E>(
    projectId: ProjectId,
    partId: string | undefined,
    work: Effect.Effect<void, E>,
  ) {
    const running: CodebaseMapOutlineRun = {
      _tag: "Running",
      startedAt: yield* nowIso,
      ...(partId === undefined ? {} : { partId }),
    };
    const claimed = yield* SubscriptionRef.modify(runs, (current) => {
      const existing = current.get(projectId);
      return existing?._tag === "Running"
        ? [existing, current]
        : [running, new Map(current).set(projectId, running)];
    });
    if (claimed !== running) return claimed;

    const finish = (next: CodebaseMapOutlineRun | null) =>
      SubscriptionRef.update(runs, (current) => {
        const updated = new Map(current);
        if (next === null) updated.delete(projectId);
        else updated.set(projectId, next);
        return updated;
      });
    yield* work.pipe(
      Effect.andThen(finish(null)),
      Effect.andThen(Effect.suspend(() => catchUp(projectId))),
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause)
          ? finish(null)
          : Effect.logWarning("Codebase map outline failed", {
              projectId,
              cause: Cause.pretty(cause),
            }).pipe(
              Effect.andThen(nowIso),
              Effect.flatMap((failedAt) =>
                finish({ _tag: "Failed", failedAt, detail: failureDetail(cause) }),
              ),
            ),
      ),
      Effect.forkIn(serviceScope),
    );
    return running;
  });

  /** Maps the runs that ended since, those of one folder together. */
  const catchUp: (projectId: ProjectId) => Effect.Effect<void> = Effect.fn("CodebaseMap.catchUp")(
    function* (projectId) {
      const all = (yield* Ref.get(waiting)).get(projectId) ?? [];
      const batch = all.filter(({ worktreePath }) => worktreePath === all[0]?.worktreePath);
      if (batch.length === 0) return;
      const replaceBatch = (kept: ReadonlyArray<ThreadRun>) =>
        Ref.update(waiting, (current) => {
          const others = (current.get(projectId) ?? []).filter((run) => !batch.includes(run));
          return new Map(current).set(projectId, [...kept, ...others]);
        });
      yield* begin(
        projectId,
        undefined,
        reflect(projectId, batch).pipe(
          Effect.andThen(replaceBatch([])),
          // Tried once more with the next run, by when a usage limit may have passed.
          Effect.tapCause(() =>
            replaceBatch(
              batch.filter(({ isRetry }) => !isRetry).map((run) => ({ ...run, isRetry: true })),
            ),
          ),
        ),
      );
    },
  );

  const mapRun = Effect.fn("CodebaseMap.mapRun")(function* (
    projectId: ProjectId,
    run: Omit<ThreadRun, "isRetry">,
  ) {
    const key = runKey(run);
    const isNew = yield* Ref.modify(seenRuns, (seen) =>
      seen.has(key) ? [false, seen] : [true, new Set([...seen, key].slice(-MOST_SEEN_RUNS))],
    );
    if (isNew) {
      yield* Ref.update(waiting, (current) =>
        new Map(current).set(projectId, [
          ...(current.get(projectId) ?? []),
          { ...run, isRetry: false },
        ]),
      );
    }
    yield* catchUp(projectId);
  });

  const followRun = Effect.fn("CodebaseMap.followRun")(
    function* (run: OrchestrationV2Run) {
      const { threadId, id: runId, checkpointId } = run;
      const isUndone = run.status === "rolled_back";
      if (checkpointId === null || (yield* Ref.get(seenRuns)).has(runKey({ runId, isUndone }))) {
        return;
      }
      const { thread, checkpoints } = yield* projectionStore.getThreadRecords(
        threadId,
        ["checkpoints"],
        { checkpointIds: [checkpointId] },
      );
      if (!checkpoints.some(({ files }) => files.length > 0)) return;
      const { projectId, worktreePath } = thread;
      const isDrawing = (yield* SubscriptionRef.get(runs)).get(projectId)?._tag === "Running";
      if (!isDrawing && (yield* readStored(projectId)) === null) return;
      yield* mapRun(projectId, { threadId, runId, worktreePath, isUndone });
    },
    (effect, run) =>
      effect.pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("Codebase map could not follow a run", {
            threadId: run.threadId,
            runId: run.id,
            cause,
          }),
        ),
      ),
  );

  const start: CodebaseMap["Service"]["start"] = Effect.fn("CodebaseMap.start")(function* () {
    yield* forkParked(
      Stream.runForEach(orchestrator.streamReactorEvents("lifecycle"), (event) =>
        event.type === "run.updated" && ENDED_RUN_STATUSES.has(event.payload.status)
          ? followRun(event.payload)
          : Effect.void,
      ).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("Codebase map event stream failed", { cause }),
        ),
      ),
    );
  });

  const writeOutline: CodebaseMap["Service"]["writeOutline"] = Effect.fn(
    "CodebaseMap.writeOutline",
  )(function* (input) {
    const { projectId, partId } = input;
    const project = Option.getOrUndefined(
      yield* projects.getShell(projectId).pipe(Effect.orElseSucceed(() => Option.none())),
    );
    if (project === undefined) {
      return yield* new CodebaseMapError({
        operation: "writeOutline",
        detail: "This project no longer exists.",
      });
    }
    const stored = yield* readStored(projectId);
    if (input.run === undefined) {
      return {
        outline: stored,
        run: yield* begin(projectId, partId, write(input, project, stored)),
      };
    }
    const { threadId, runId } = input.run;
    const thread = yield* projectionStore
      .findThread(threadId)
      .pipe(Effect.orElseSucceed(() => null));
    if (thread === null || thread.projectId !== projectId) {
      return yield* new CodebaseMapError({
        operation: "writeOutline",
        detail: "This thread is not in the project.",
      });
    }
    yield* mapRun(projectId, {
      threadId,
      runId,
      worktreePath: thread.worktreePath,
      isUndone: false,
    });
    return { outline: stored, run: (yield* SubscriptionRef.get(runs)).get(projectId) ?? null };
  });

  const listThreads = (operation: "threads" | "routeMessage", projectId: ProjectId) =>
    mapThreads
      .list(projectId)
      .pipe(
        Effect.mapError(
          (cause) =>
            new CodebaseMapError({ operation, detail: "Could not read the map's threads.", cause }),
        ),
      );

  const threads: CodebaseMap["Service"]["threads"] = Effect.fn("CodebaseMap.threads")(function* ({
    projectId,
  }) {
    return { threads: yield* listThreads("threads", projectId) };
  });

  const addThread: CodebaseMap["Service"]["addThread"] = Effect.fn("CodebaseMap.addThread")(
    function* (input) {
      yield* mapThreads.add(input).pipe(
        Effect.mapError(
          (cause) =>
            new CodebaseMapError({
              operation: "addThread",
              detail: "Could not put the thread on the map.",
              cause,
            }),
        ),
      );
    },
  );

  const routeMessage: CodebaseMap["Service"]["routeMessage"] = Effect.fn(
    "CodebaseMap.routeMessage",
  )(function* ({ projectId, text, places }) {
    const started = (yield* listThreads("routeMessage", projectId))
      .filter(({ title }) => title !== null)
      .slice(0, MOST_ROUTED_THREADS);
    const project = Option.getOrUndefined(
      yield* projects.getShell(projectId).pipe(Effect.orElseSucceed(() => Option.none())),
    );
    if (started.length === 0 || project === undefined) return { threadId: null };
    const now = yield* Clock.currentTimeMillis;
    return yield* Effect.gen(function* () {
      const candidates = (yield* Effect.forEach(
        started,
        (thread) =>
          projectionStore
            .getThreadShell(thread.threadId)
            .pipe(Effect.map((shell) => (shell === null ? [] : [{ ...thread, shell }]))),
        { concurrency: 4 },
      )).flat();
      if (candidates.length === 0) return { threadId: null };
      const settings = resolveProjectSettings(
        yield* serverSettings.getSettings,
        projectId,
      ).settings;
      const { threadIndex } = yield* textGeneration.generateMessageTarget({
        cwd: project.workspaceRoot,
        message: text,
        places: places.map(({ name }) => name),
        threads: candidates.map(({ shell, places: about }) => ({
          title: shell.title,
          status: threadStatus(shell, now),
          places: about.map(({ name }) => name),
          latestMessage: shell.latestVisibleMessage,
        })),
        modelSelection: settings.textGenerationModelSelection,
        projectId,
      });
      return { threadId: candidates[threadIndex ?? -1]?.threadId ?? null };
    }).pipe(
      Effect.timeout(ROUTE_TIMEOUT),
      Effect.catch((cause) =>
        Effect.logWarning("Codebase map message routing failed", { projectId, cause }).pipe(
          Effect.as({ threadId: null }),
        ),
      ),
    );
  });

  return CodebaseMap.of({
    start,
    read,
    subscribeOutline,
    writeOutline,
    threads,
    addThread,
    routeMessage,
  });
});

export const layer = Layer.effect(CodebaseMap, make).pipe(
  Layer.provide(Layer.merge(CodebaseMapOutlines.layer, CodebaseMapThreads.layer)),
);
