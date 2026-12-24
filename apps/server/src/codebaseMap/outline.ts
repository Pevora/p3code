import type { CodebaseMapConnection, CodebaseMapPart, CodebaseMapStep } from "@t3tools/contracts";
import type {
  CodebaseMapDraft,
  CodebaseMapGenerationResult,
  CodebaseMapTask,
} from "@t3tools/provider-core/server/textGeneration";
import { claimFiles, pathMatcher } from "@t3tools/shared/codebaseMap";
import * as Effect from "effect/Effect";
import * as SynchronizedRef from "effect/SynchronizedRef";

import { IMPORT_SEARCHES } from "./importLinks.ts";

const MAX_PARTS = 1_000;
const MAX_CONNECTIONS = 1_500;
const MAX_HIDDEN_FOLDER_FILES = 500;
const LISTING_CHARS = 12_000;
const MAX_FOLLOW_UPS = 8;
const MAX_SPLITS = 8;
/** An innermost part with more code than this hides several jobs behind one name. */
const CROWDED_FILES = 12;
/** A file the model twice leaves in the same place belongs to no part, such as generated code. */
const MAX_ASKS_PER_FILE = 2;
/** Each needs its files read, so with more of them the last ones get a sentence at best. */
const EXPLAINED_AT_ONCE = 6;
const MAX_ASKS_PER_PART = 4;
const MOST_STEPS = 8;
const MOST_SNIPPET_LINES = 14;

/** In a folder whose name starts with a dot, such as an editor's settings or vendored copies. */
const inHiddenFolder = (path: string) => /(?:^|\/)\.[^/]+\//.test(path);

/** Hidden folders hold a project's settings, or thousands of files copied from other projects. */
export function withoutVendoredCopies(files: ReadonlyArray<string>): ReadonlyArray<string> {
  const hiddenFolderOf = (path: string) => /^(?:.*?\/)??\.[^/]+(?=\/)/.exec(path)?.[0];
  const counts = new Map<string, number>();
  for (const path of files) {
    const folder = hiddenFolderOf(path);
    if (folder !== undefined) counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  return files.filter((path) => {
    const folder = hiddenFolderOf(path);
    return folder === undefined || (counts.get(folder) ?? 0) <= MAX_HIDDEN_FOLDER_FILES;
  });
}

/** Every file, or where those do not fit, whole levels of folders, shallowest first. */
export function describeFiles(files: ReadonlyArray<string>): string {
  const visible = files.filter((path) => !inHiddenFolder(path)).join("\n");
  return visible.length <= LISTING_CHARS ? visible : describeFolders(files);
}

function describeFolders(files: ReadonlyArray<string>): string {
  const counts = new Map<string, number>();
  for (const path of files) {
    if (inHiddenFolder(path)) continue;
    const segments = path.split("/");
    for (let depth = 1; depth < segments.length; depth += 1) {
      const folder = segments.slice(0, depth).join("/");
      counts.set(folder, (counts.get(folder) ?? 0) + 1);
    }
  }
  const levels = Map.groupBy(counts.keys(), (folder) => folder.split("/").length);
  const listed: Array<string> = [];
  let length = 0;
  for (let depth = 1; levels.has(depth); depth += 1) {
    const level = (levels.get(depth) ?? []).map((folder) => `${folder} (${counts.get(folder)})`);
    length += level.reduce((total, line) => total + line.length + 1, 0);
    if (depth > 1 && length > LISTING_CHARS) break;
    listed.push(...level);
  }
  return listed.toSorted().join("\n");
}

interface ThreadChange {
  /** What the user asked for. */
  readonly request: string;
  readonly isUndone: boolean;
  readonly files: ReadonlyArray<{
    readonly path: string;
    readonly additions: number;
    readonly deletions: number;
  }>;
}

const MOST_LISTED_CHANGES = 150;
const REQUEST_CHARS = 5_000;

/** What agents did, for the model that updates the map. Several changes share the room there is. */
export function describeChanges(
  changes: ReadonlyArray<ThreadChange>,
  present: ReadonlySet<string>,
): string {
  const share = Math.max(1, changes.length / 2);
  return changes
    .map(({ request, isUndone, files }) => {
      const listed = files.slice(0, Math.ceil(MOST_LISTED_CHANGES / share));
      return [
        isUndone
          ? "An agent's work was taken back. It had been asked:"
          : "An agent finished working. It was asked:",
        request.trim().slice(0, Math.ceil(REQUEST_CHARS / share)),
        "",
        isUndone ? "Files put back as they were:" : "Files it changed:",
        ...listed.map(({ path, additions, deletions }) =>
          present.has(path) ? `- ${path} (+${additions} -${deletions})` : `- ${path} (deleted)`,
        ),
        ...(files.length > listed.length ? [`- and ${files.length - listed.length} more`] : []),
      ].join("\n");
    })
    .join("\n\n");
}

const cleanPath = (path: string) =>
  path
    .trim()
    .replaceAll("\\", "/")
    .replace(/^(?:\.?\/)+/, "")
    .replace(/\/(?:\*\*?)?(?:\/\*)?$/, "");

const normalizeSteps = (steps: ReadonlyArray<CodebaseMapStep>): ReadonlyArray<CodebaseMapStep> =>
  steps
    .flatMap(({ text, snippet }) => {
      if (text.trim() === "") return [];
      const path = snippet === null ? "" : cleanPath(snippet.path);
      const firstLine = snippet?.firstLine.trim().split("\n")[0]?.trim() ?? "";
      const lineCount = Math.round(snippet?.lineCount ?? 0);
      const isWhole = path !== "" && firstLine !== "" && lineCount > 0;
      return [
        {
          text: text.trim(),
          snippet: isWhole
            ? { path, firstLine, lineCount: Math.min(lineCount, MOST_SNIPPET_LINES) }
            : null,
        },
      ];
    })
    .slice(0, MOST_STEPS);

/** Keeps what fits together: unique ids, parents that exist, no cycles, and connections that lead somewhere. */
function normalizeOutline(draft: CodebaseMapDraft): CodebaseMapDraft {
  const parts = new Map<string, CodebaseMapPart>();
  for (const part of draft.parts) {
    const id = part.id.trim();
    const name = part.name.trim();
    if (id === "" || name === "" || parts.has(id) || parts.size >= MAX_PARTS) continue;
    parts.set(id, {
      id,
      parentId: part.parentId?.trim() || null,
      name,
      summary: part.summary.trim(),
      kind: part.kind,
      paths: [...new Set(part.paths.map(cleanPath))].filter(
        (path) => path !== "" && !path.split("/").includes(".."),
      ),
      howItWorks: normalizeSteps(part.howItWorks),
    });
  }
  const ancestorsOf = (id: string) => {
    const ancestors = new Set<string>();
    for (let at = parts.get(id)?.parentId; at != null; at = parts.get(at)?.parentId) {
      if (ancestors.has(at)) break;
      ancestors.add(at);
    }
    return ancestors;
  };
  for (const part of parts.values()) {
    if (
      part.parentId !== null &&
      (!parts.has(part.parentId) || ancestorsOf(part.id).has(part.id))
    ) {
      parts.set(part.id, { ...part, parentId: null });
    }
  }
  const connections = new Map<string, CodebaseMapConnection>();
  for (const connection of draft.connections) {
    const from = connection.from.trim();
    const to = connection.to.trim();
    if (!parts.has(from) || !parts.has(to) || connections.size >= MAX_CONNECTIONS) continue;
    if (from === to || ancestorsOf(from).has(to) || ancestorsOf(to).has(from)) continue;
    connections.set(connectionKey({ from, to }), { from, to, label: connection.label.trim() });
  }
  return {
    name: draft.name.trim(),
    summary: draft.summary.trim(),
    parts: [...parts.values()],
    connections: [...connections.values()],
  };
}

const connectionKey = ({ from, to }: { readonly from: string; readonly to: string }) =>
  `${from.trim()}\0${to.trim()}`;

function descendantsOf(parts: ReadonlyArray<CodebaseMapPart>, partId: string): ReadonlySet<string> {
  const childrenOf = Map.groupBy(parts, (part) => part.parentId);
  const found = new Set<string>();
  const collect = (id: string) => {
    for (const child of childrenOf.get(id) ?? []) {
      if (found.has(child.id)) continue;
      found.add(child.id);
      collect(child.id);
    }
  };
  collect(partId);
  return found;
}

/** The parts a change to these files is about, with those around them, as far as they are explained. */
export function touchedParts(
  parts: ReadonlyArray<CodebaseMapPart>,
  files: ReadonlyArray<string>,
): ReadonlyArray<CodebaseMapPart> {
  const byId = new Map(parts.map((part) => [part.id, part]));
  const shown = new Set(files);
  const touched = new Set(
    parts.flatMap(({ id, howItWorks }) =>
      howItWorks.some(({ snippet }) => snippet !== null && shown.has(snippet.path)) ? [id] : [],
    ),
  );
  for (const owner of claimFiles(parts, files).keys()) {
    for (let at = owner; at !== null; at = byId.get(at)?.parentId ?? null) touched.add(at);
  }
  return parts.filter(({ id, howItWorks }) => touched.has(id) && howItWorks.length > 0);
}

/** Which of the files no innermost part owns. */
export function unownedFiles(
  parts: ReadonlyArray<CodebaseMapPart>,
  files: ReadonlyArray<string>,
): ReadonlyArray<string> {
  const parents = new Set(parts.map(({ parentId }) => parentId));
  return [...claimFiles(parts, files)].flatMap(([owner, owned]) =>
    owner === null || parents.has(owner) ? owned : [],
  );
}

/** The files a part owns, with those of the parts inside it. */
export function filesOfPart(
  parts: ReadonlyArray<CodebaseMapPart>,
  partId: string,
  files: ReadonlyArray<string>,
): ReadonlyArray<string> {
  const inside = descendantsOf(parts, partId);
  return claimFiles(parts, files)
    .entries()
    .filter(([owner]) => owner !== null && (owner === partId || inside.has(owner)))
    .flatMap(([, owned]) => owned)
    .toArray();
}

export interface MappedProject {
  readonly title: string;
  /** What is in the folder the model reads. */
  readonly files: ReadonlyArray<string>;
  /** In the project's own folder but not in that one, when a thread works in a worktree. */
  readonly unmergedFiles?: ReadonlyArray<string>;
  /** What the change being mapped touched, deleted files included. */
  readonly changedFiles?: ReadonlyArray<string>;
}

/**
 * Models name files that are not there, above all when asked about a change that was never made.
 * Paths the map already had stay unless this change took them away: another thread's worktree may
 * have them, and the map shows nothing for a file it cannot find.
 */
function withoutInventions(
  draft: CodebaseMapDraft,
  task: CodebaseMapTask,
  { files, unmergedFiles = [], changedFiles = [] }: MappedProject,
): CodebaseMapDraft {
  const isThere = pathMatcher([...files, ...unmergedFiles]);
  const changed = new Set(changedFiles);
  const known = new Set(
    task.type === "draw"
      ? []
      : task.outline.parts.flatMap(({ paths, howItWorks }) => [
          ...paths,
          ...howItWorks.flatMap(({ snippet }) => snippet?.path ?? []),
        ]),
  );
  const exists = (path: string) => isThere(path) || (known.has(path) && !changed.has(path));
  let parts = draft.parts.map((part) => ({
    ...part,
    paths: part.paths.filter(exists),
    howItWorks: part.howItWorks.map((step) =>
      step.snippet === null || exists(step.snippet.path) ? step : { ...step, snippet: null },
    ),
  }));
  for (;;) {
    const parents = new Set(parts.map(({ parentId }) => parentId));
    const real = parts.filter(
      ({ id, kind, paths }) => kind === "outside" || paths.length > 0 || parents.has(id),
    );
    if (real.length === parts.length) break;
    parts = real;
  }
  const kept = new Set(parts.map(({ id }) => id));
  return {
    ...draft,
    parts,
    connections: draft.connections.filter(({ from, to }) => kept.has(from) && kept.has(to)),
  };
}

/** Fits what the model wrote into the outline it was asked about. */
export const applyGenerated = (
  generated: CodebaseMapGenerationResult,
  task: CodebaseMapTask,
  project: MappedProject,
): CodebaseMapDraft => withoutInventions(mergeGenerated(generated, task, project), task, project);

const unexplained = (part: CodebaseMapGenerationResult["parts"][number]): CodebaseMapPart => ({
  ...part,
  howItWorks: [],
});

function withExplanations(
  draft: CodebaseMapDraft,
  { explanations }: Pick<CodebaseMapGenerationResult, "explanations">,
): CodebaseMapDraft {
  const stepsOf = new Map(
    explanations.flatMap(({ id, steps }) => {
      const howItWorks = normalizeSteps(steps);
      return howItWorks.length === 0 ? [] : [[id.trim(), howItWorks] as const];
    }),
  );
  return {
    ...draft,
    parts: draft.parts.map((part) => ({
      ...part,
      howItWorks: stepsOf.get(part.id) ?? part.howItWorks,
    })),
  };
}

function mergeGenerated(
  generated: CodebaseMapGenerationResult,
  task: CodebaseMapTask,
  project: MappedProject,
): CodebaseMapDraft {
  if (task.type === "draw") {
    return normalizeOutline({
      ...generated,
      name: generated.name.trim() || project.title,
      parts: generated.parts.map(unexplained),
    });
  }
  const { outline } = task;
  if (task.type === "explain") {
    const asked = new Set(task.parts.map(({ id }) => id));
    return normalizeOutline(
      withExplanations(outline, {
        explanations: generated.explanations.filter(({ id }) => asked.has(id.trim())),
      }),
    );
  }
  if (task.type === "complete") {
    const known = new Map(outline.parts.map((part) => [part.id, part]));
    for (const part of generated.parts) {
      const id = part.id.trim();
      const existing = known.get(id);
      known.set(
        id,
        existing === undefined
          ? unexplained(part)
          : { ...existing, paths: [...existing.paths, ...part.paths] },
      );
    }
    return normalizeOutline({
      ...outline,
      parts: [...known.values()],
      connections: [...outline.connections, ...generated.connections],
    });
  }
  if (task.type === "split") {
    const { id: partId } = task.part;
    const replaced = descendantsOf(outline.parts, partId);
    const added = new Set(generated.parts.map((part) => part.id.trim()));
    // The model cannot see every id in use, so its own get the part's in front.
    const idOf = (id: string) => (added.has(id.trim()) ? `${partId}/${id.trim()}` : id.trim());
    return normalizeOutline({
      ...outline,
      parts: [
        ...outline.parts.filter((part) => !replaced.has(part.id)),
        ...generated.parts.map((part) => ({
          ...unexplained(part),
          id: idOf(part.id),
          parentId:
            part.parentId !== null && added.has(part.parentId.trim())
              ? idOf(part.parentId)
              : partId,
        })),
      ],
      connections: [
        ...outline.connections,
        ...generated.connections.map(({ from, to, label }) => ({
          from: idOf(from),
          to: idOf(to),
          label,
        })),
      ],
    });
  }
  // Until a worktree is merged, the project still has what was removed there.
  const isUnmerged = pathMatcher(project.unmergedFiles ?? []);
  const isHere = pathMatcher(project.files);
  const unmergedPaths = (part: CodebaseMapPart | undefined) =>
    part?.paths.filter((path) => isUnmerged(path) && !isHere(path)) ?? [];
  const removedParts = new Set(generated.removedParts.map((id) => id.trim()));
  const parts = new Map(
    outline.parts.flatMap((part) =>
      removedParts.has(part.id) && unmergedPaths(part).length === 0
        ? []
        : [[part.id, part] as const],
    ),
  );
  for (const part of generated.parts) {
    const id = part.id.trim();
    const existing = parts.get(id);
    parts.set(id, {
      ...part,
      paths: [...part.paths, ...unmergedPaths(existing)],
      howItWorks: existing?.howItWorks ?? [],
    });
  }
  const connections = new Map(
    outline.connections.map((connection) => [connectionKey(connection), connection] as const),
  );
  for (const removed of generated.removedConnections) connections.delete(connectionKey(removed));
  for (const connection of generated.connections) {
    connections.set(connectionKey(connection), connection);
  }
  const outdated = new Set(generated.outdatedExplanations.map((id) => id.trim()));
  return normalizeOutline({
    name: outline.name,
    summary: outline.summary,
    parts: [...parts.values()].map((part) => (outdated.has(part.id) ? unexplained(part) : part)),
    connections: [...connections.values()],
  });
}

const CODE_FILE = new RegExp(
  `\\.(?:${[
    ...IMPORT_SEARCHES.flatMap(({ extensions }) => extensions),
    ..."swift mm cs fs vb ex exs erl hs ml lua jl r zig sh sql html graphql proto ipynb".split(" "),
  ].join("|")})$`,
  "i",
);

const isCode = (path: string) => CODE_FILE.test(path) && !inHiddenFolder(path);

/** What the outline still hides: code no innermost part owns, and innermost parts with too much. */
function gapsIn(parts: ReadonlyArray<CodebaseMapPart>, files: ReadonlyArray<string>) {
  const parents = new Set(parts.map(({ parentId }) => parentId));
  const byId = new Map(parts.map((part) => [part.id, part]));
  const missing: Array<{ readonly path: string; readonly partId: string | null }> = [];
  const crowded: Array<{
    readonly part: CodebaseMapPart;
    readonly files: ReadonlyArray<string>;
  }> = [];
  for (const [owner, owned] of claimFiles(parts, files.filter(isCode))) {
    const part = owner === null || parents.has(owner) ? undefined : byId.get(owner);
    if (part === undefined) missing.push(...owned.map((path) => ({ path, partId: owner })));
    else if (owned.length > CROWDED_FILES) crowded.push({ part, files: owned });
  }
  crowded.sort((left, right) => right.files.length - left.files.length);
  return { missing, crowded };
}

/**
 * Has the model do the task, then asks again about what it left out. Models stop early, and the
 * quick ones people pick for small jobs stop after a few files.
 */
export const writeDraft = Effect.fn("CodebaseMap.writeDraft")(function* <E, R>(
  generate: (task: CodebaseMapTask) => Effect.Effect<CodebaseMapGenerationResult, E, R>,
  task: Exclude<CodebaseMapTask, { readonly type: "explain" }>,
  project: MappedProject,
) {
  let draft = applyGenerated(yield* generate(task), task, project);
  const scope =
    task.type === "split" ? task.files : task.type === "update" ? task.unclaimed : project.files;
  const asks = new Map<string, number>();
  const placeOf = ({ path, partId }: { readonly path: string; readonly partId: string | null }) =>
    `${partId}\0${path}`;
  const divided = new Set<string>();

  const nextTasks = (): ReadonlyArray<CodebaseMapTask> => {
    if (task.type === "draw" && draft.parts.length === 0) return [task];
    const { missing, crowded } = gapsIn(draft.parts, scope);
    let length = 0;
    const asked = missing
      .filter((file) => (asks.get(placeOf(file)) ?? 0) < MAX_ASKS_PER_FILE)
      .filter((file) => (length += placeOf(file).length + 1) <= LISTING_CHARS);
    if (asked.length > 0) {
      for (const file of asked) {
        const place = placeOf(file);
        asks.set(place, (asks.get(place) ?? 0) + 1);
      }
      return [{ type: "complete", missing: asked, outline: draft }];
    }
    if (task.type !== "draw") return [];
    const splits = crowded
      .filter(({ part }) => !divided.has(part.id))
      .slice(0, Math.max(0, MAX_SPLITS - divided.size));
    for (const { part } of splits) divided.add(part.id);
    return splits.map((split) => ({ type: "split", ...split, outline: draft }));
  };

  for (let round = 0; round < MAX_FOLLOW_UPS; round += 1) {
    const tasks = nextTasks();
    if (tasks.length === 0) break;
    const answers = yield* Effect.forEach(
      tasks,
      (next) =>
        generate(next).pipe(
          Effect.map((generated) => ({ generated, next })),
          Effect.tapError((cause) =>
            Effect.logWarning("Codebase map follow-up failed", { task: next.type, cause }),
          ),
          Effect.option,
        ),
      { concurrency: 3 },
    );
    const answered = answers.flatMap((answer) => (answer._tag === "Some" ? [answer.value] : []));
    // The map so far is worth keeping, and another try would most likely fail the same way.
    if (answered.length === 0) break;
    for (const { generated, next } of answered) {
      if (next.type === "split" && generated.parts.length === 0) continue;
      const onto = next.type === "draw" ? next : { ...next, outline: draft };
      draft = applyGenerated(generated, onto, project);
    }
  }
  return draft;
});

/**
 * Has the model explain the parts, a few at a time, and asks again about those it left empty. Each
 * answer is passed on as it comes, since all of them take minutes. Fails only when nothing could be
 * explained.
 */
export const writeExplanations = Effect.fn("CodebaseMap.writeExplanations")(function* <
  E,
  R,
  E2,
  R2,
>(
  generate: (task: CodebaseMapTask) => Effect.Effect<CodebaseMapGenerationResult, E, R>,
  draft: CodebaseMapDraft,
  parts: ReadonlyArray<CodebaseMapPart>,
  project: MappedProject,
  onExplained: (draft: CodebaseMapDraft) => Effect.Effect<void, E2, R2>,
) {
  const latest = yield* SynchronizedRef.make(draft);
  let left = parts;
  for (let ask = 0; ask < MAX_ASKS_PER_PART && left.length > 0; ask += 1) {
    const batches = Array.from({ length: Math.ceil(left.length / EXPLAINED_AT_ONCE) }, (_, index) =>
      left.slice(index * EXPLAINED_AT_ONCE, (index + 1) * EXPLAINED_AT_ONCE),
    );
    const [, failures] = yield* Effect.partition(
      batches,
      Effect.fnUntraced(function* (batch) {
        const task = { type: "explain", parts: batch, outline: draft } as const;
        const generated = yield* generate(task);
        yield* SynchronizedRef.updateEffect(latest, (current) => {
          const next = applyGenerated(generated, { ...task, outline: current }, project);
          return onExplained(next).pipe(Effect.as(next));
        });
      }),
      { concurrency: 3 },
    );
    const [failure] = failures;
    if (failure !== undefined) {
      if (ask === 0 && failures.length === batches.length) return yield* Effect.fail(failure);
      yield* Effect.logWarning("Some of the codebase map could not be explained", { failure });
      // Another try would most likely fail the same way.
      break;
    }
    const explained = new Set(
      (yield* SynchronizedRef.get(latest)).parts.flatMap(({ id, howItWorks }) =>
        howItWorks.length > 0 ? [id] : [],
      ),
    );
    left = left.filter(({ id }) => !explained.has(id));
  }
  return yield* SynchronizedRef.get(latest);
});
