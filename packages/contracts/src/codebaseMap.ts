import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import {
  IsoDateTime,
  NonNegativeInt,
  ProjectId,
  RunId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";

export const CodebaseMapReadInput = Schema.Struct({ cwd: TrimmedNonEmptyString });
export type CodebaseMapReadInput = typeof CodebaseMapReadInput.Type;

export const CodebaseMapFiles = Schema.Struct({
  /** Workspace-relative, with "/" separators. */
  files: Schema.Array(Schema.NonEmptyString),
  /** Flat pairs of `files` indexes: the importing file, then the file it uses. */
  links: Schema.Array(NonNegativeInt),
  truncated: Schema.Boolean,
});
export type CodebaseMapFiles = typeof CodebaseMapFiles.Type;

/** `screen` is what people see, `outside` a service somebody else runs. */
export const CodebaseMapPartKind = Schema.Literals([
  "screen",
  "logic",
  "data",
  "outside",
  "support",
]);
export type CodebaseMapPartKind = typeof CodebaseMapPartKind.Type;

/** A few lines of code, found by their first one, since line numbers shift with every edit. */
export const CodebaseMapSnippet = Schema.Struct({
  path: Schema.NonEmptyString,
  firstLine: Schema.NonEmptyString,
  lineCount: NonNegativeInt,
});
export type CodebaseMapSnippet = typeof CodebaseMapSnippet.Type;

export const CodebaseMapStep = Schema.Struct({
  text: Schema.String,
  /** The code this step is about, where some lines show it. */
  snippet: Schema.NullOr(CodebaseMapSnippet),
});
export type CodebaseMapStep = typeof CodebaseMapStep.Type;

export const CodebaseMapPart = Schema.Struct({
  id: TrimmedNonEmptyString,
  parentId: Schema.NullOr(TrimmedNonEmptyString),
  name: TrimmedNonEmptyString,
  summary: Schema.String,
  /** Files, folders (which own everything under them) or `*` patterns. */
  paths: Schema.Array(Schema.NonEmptyString),
  kind: CodebaseMapPartKind.pipe(Schema.withDecodingDefault(Effect.succeed("logic" as const))),
  /** What happens in it, in order. Empty until an agent has explained it. */
  howItWorks: Schema.Array(CodebaseMapStep).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
});
export type CodebaseMapPart = typeof CodebaseMapPart.Type;

export const CodebaseMapConnection = Schema.Struct({
  /** Part ids: the one that acts, then the one it uses. */
  from: TrimmedNonEmptyString,
  to: TrimmedNonEmptyString,
  /** What happens between them, such as "saves orders in". */
  label: Schema.String,
});
export type CodebaseMapConnection = typeof CodebaseMapConnection.Type;

export const CodebaseMapOutline = Schema.Struct({
  name: TrimmedNonEmptyString,
  summary: Schema.String,
  parts: Schema.Array(CodebaseMapPart),
  connections: Schema.Array(CodebaseMapConnection).pipe(
    Schema.withDecodingDefault(Effect.succeed([])),
  ),
  generatedAt: IsoDateTime,
  modelSelection: ModelSelection,
});
export type CodebaseMapOutline = typeof CodebaseMapOutline.Type;

export const CodebaseMapOutlineInput = Schema.Struct({ projectId: ProjectId });
export type CodebaseMapOutlineInput = typeof CodebaseMapOutlineInput.Type;

export const CodebaseMapWriteOutlineInput = Schema.Struct({
  projectId: ProjectId,
  cwd: TrimmedNonEmptyString,
  /** Breaks this part into smaller ones and leaves the rest of the outline alone. */
  partId: Schema.optionalKey(TrimmedNonEmptyString),
  /** Explains every part that has no explanation, `partId` first, and changes nothing else. */
  explain: Schema.optionalKey(Schema.Boolean),
  /**
   * Updates the outline to what this run changed instead of starting over. The server does so for
   * every run that changes files; asking says when it has, and never does it twice.
   */
  run: Schema.optionalKey(Schema.Struct({ threadId: ThreadId, runId: RunId })),
});
export type CodebaseMapWriteOutlineInput = typeof CodebaseMapWriteOutlineInput.Type;

export const CodebaseMapOutlineRun = Schema.Union([
  Schema.TaggedStruct("Running", {
    startedAt: IsoDateTime,
    partId: Schema.optionalKey(TrimmedNonEmptyString),
  }),
  Schema.TaggedStruct("Failed", { failedAt: IsoDateTime, detail: TrimmedNonEmptyString }),
]);
export type CodebaseMapOutlineRun = typeof CodebaseMapOutlineRun.Type;

export const CodebaseMapOutlineResult = Schema.Struct({
  outline: Schema.NullOr(CodebaseMapOutline),
  run: Schema.NullOr(CodebaseMapOutlineRun),
});
export type CodebaseMapOutlineResult = typeof CodebaseMapOutlineResult.Type;

/** A box of the map as it was called when a message was about it. */
export const CodebaseMapThreadPlace = Schema.Struct({
  id: TrimmedNonEmptyString,
  name: Schema.String,
});
export type CodebaseMapThreadPlace = typeof CodebaseMapThreadPlace.Type;

const CodebaseMapThreadPlaces = Schema.Array(CodebaseMapThreadPlace).check(Schema.isMaxLength(100));

export const CodebaseMapThread = Schema.Struct({
  threadId: ThreadId,
  /** Null until the server has created the thread. */
  title: Schema.NullOr(Schema.String),
  /** Empty for a thread that is about the project as a whole. */
  places: Schema.Array(CodebaseMapThreadPlace),
});
export type CodebaseMapThread = typeof CodebaseMapThread.Type;

export const CodebaseMapThreadsInput = Schema.Struct({ projectId: ProjectId });
export type CodebaseMapThreadsInput = typeof CodebaseMapThreadsInput.Type;

export const CodebaseMapThreadsResult = Schema.Struct({
  /** Last active first, without archived threads. */
  threads: Schema.Array(CodebaseMapThread),
});
export type CodebaseMapThreadsResult = typeof CodebaseMapThreadsResult.Type;

export const CodebaseMapAddThreadInput = Schema.Struct({
  projectId: ProjectId,
  threadId: ThreadId,
  /** Added to the places the thread already has. */
  places: CodebaseMapThreadPlaces,
});
export type CodebaseMapAddThreadInput = typeof CodebaseMapAddThreadInput.Type;

export const CodebaseMapRouteMessageInput = Schema.Struct({
  projectId: ProjectId,
  text: Schema.String.check(Schema.isMaxLength(20_000)),
  places: CodebaseMapThreadPlaces,
});
export type CodebaseMapRouteMessageInput = typeof CodebaseMapRouteMessageInput.Type;

export const CodebaseMapRouteMessageResult = Schema.Struct({
  /** The thread the message follows up on. Null when it is new work. */
  threadId: Schema.NullOr(ThreadId),
});
export type CodebaseMapRouteMessageResult = typeof CodebaseMapRouteMessageResult.Type;

export class CodebaseMapError extends Schema.TaggedError<CodebaseMapError>()("CodebaseMapError", {
  operation: Schema.Literals([
    "read",
    "outline",
    "writeOutline",
    "threads",
    "addThread",
    "routeMessage",
  ]),
  detail: TrimmedNonEmptyString,
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return this.detail;
  }
}
