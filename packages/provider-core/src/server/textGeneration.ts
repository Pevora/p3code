import type {
  BranchNamingOptions,
  ChatAttachment,
  CodebaseMapOutline,
  CodebaseMapPart,
  CodebaseMapStep,
  ModelSelection,
  ProjectId,
  PullRequestReviewGuide,
  TextGenerationError,
} from "@t3tools/contracts";
import type * as Duration from "effect/Duration";
import type * as Effect from "effect/Effect";

import type { TextGenerationPolicy } from "./textGenerationPolicy.ts";
import type { ChangeProducer, ThreadTitleForkSource } from "./textGenerationPrompts.ts";

export interface CommitMessageGenerationInput {
  cwd: string;
  branch: string | null;
  stagedSummary: string;
  stagedPatch: string;
  includeBranch?: boolean;
  policy?: TextGenerationPolicy | undefined;
  modelSelection: ModelSelection;
  projectId?: ProjectId | null | undefined;
}

export interface CommitMessageGenerationResult {
  subject: string;
  body: string;
  branch?: string | undefined;
}

export interface PrContentGenerationInput {
  cwd: string;
  baseBranch: string;
  headBranch: string;
  commitSummary: string;
  diffSummary: string;
  diffPatch: string;
  changeRequestTemplate?: string | undefined;
  threadContext?: string | undefined;
  producedBy?: ReadonlyArray<ChangeProducer> | undefined;
  policy?: TextGenerationPolicy | undefined;
  modelSelection: ModelSelection;
  projectId?: ProjectId | null | undefined;
}

export interface PrContentGenerationResult {
  title: string;
  body: string;
}

export interface BranchNameGenerationInput {
  naming?: BranchNamingOptions | undefined;
  cwd: string;
  message: string;
  attachments?: ReadonlyArray<ChatAttachment> | undefined;
  modelSelection: ModelSelection;
  projectId?: ProjectId | null | undefined;
  /** How long to wait for the model's answer once the provider is ready, not for it to start. */
  responseTimeout?: `${number} ${Duration.Unit}` | undefined;
}

export interface BranchNameGenerationResult {
  branch: string;
}

export interface ThreadTitleGenerationInput {
  linkedContext?: string | undefined;
  cwd: string;
  message: string;
  projectTitle?: string | undefined;
  previousTitle?: string | undefined;
  forkSource?: ThreadTitleForkSource | undefined;
  attachments?: ReadonlyArray<ChatAttachment> | undefined;
  instructions?: string | undefined;
  modelSelection: ModelSelection;
  projectId?: ProjectId | null | undefined;
}

export interface ThreadTitleGenerationResult {
  title: string;
  needsRefinement?: boolean | undefined;
}

export interface ReviewGuideStackLayer {
  readonly number: number;
  readonly title: string | null;
  readonly headSha: string | null;
  readonly state: "open" | "closed" | "merged";
}

export interface ReviewGuideGenerationInput {
  /** A scratch checkout of the pull request's head. */
  cwd: string;
  /** The project folder the checkout was made from; the user's own relative paths resolve here. */
  projectCwd: string;
  number: number;
  title: string;
  description: string;
  baseBranch: string;
  baseCommit: string;
  settledReview: string;
  instructions?: string | undefined;
  stack?: ReadonlyArray<ReviewGuideStackLayer> | undefined;
  modelSelection: ModelSelection;
  projectId?: ProjectId | null | undefined;
}

export type ReviewGuideGenerationResult = Omit<
  PullRequestReviewGuide,
  "headSha" | "generatedAt" | "modelSelection"
>;

export interface CodebaseMapGenerationInput {
  cwd: string;
  /** The project folder; the user's own relative paths resolve here. */
  projectCwd: string;
  projectTitle: string;
  /** Every file, or in a big project the folders with their file counts. */
  listing: string;
  fileCount: number;
  task: CodebaseMapTask;
  modelSelection: ModelSelection;
  projectId?: ProjectId | null | undefined;
}

export type CodebaseMapDraft = Pick<
  CodebaseMapOutline,
  "name" | "summary" | "parts" | "connections"
>;

export type CodebaseMapTask =
  | { readonly type: "draw" }
  /** Divides one part, which owns `files`. */
  | {
      readonly type: "split";
      readonly part: CodebaseMapPart;
      readonly files: ReadonlyArray<string>;
      readonly outline: CodebaseMapDraft;
    }
  /** Finds a place for the `missing` files, which no innermost part owns. */
  | {
      readonly type: "complete";
      /** With the id of the part around them, null where no part has them at all. */
      readonly missing: ReadonlyArray<{ readonly path: string; readonly partId: string | null }>;
      readonly outline: CodebaseMapDraft;
    }
  /** Says how each of the `parts` works. */
  | {
      readonly type: "explain";
      readonly parts: ReadonlyArray<CodebaseMapPart>;
      readonly outline: CodebaseMapDraft;
    }
  /** Catches the outline up with a change to the code. No part owns the `unclaimed` files yet. */
  | {
      readonly type: "update";
      readonly changes: string;
      /** Those with an explanation that the change may have made wrong. */
      readonly touched: ReadonlyArray<CodebaseMapPart>;
      readonly unclaimed: ReadonlyArray<string>;
      readonly outline: CodebaseMapDraft;
    };

/** All of a drawn map or a split part, but only the differences for the other tasks. */
export interface CodebaseMapGenerationResult extends Omit<CodebaseMapDraft, "parts"> {
  readonly parts: ReadonlyArray<Omit<CodebaseMapPart, "howItWorks">>;
  /** Parts whose explanation a change made wrong. */
  readonly outdatedExplanations: ReadonlyArray<string>;
  /** Only for `explain`. */
  readonly explanations: ReadonlyArray<{
    readonly id: string;
    readonly steps: ReadonlyArray<CodebaseMapStep>;
  }>;
  readonly removedParts: ReadonlyArray<string>;
  readonly removedConnections: ReadonlyArray<{ readonly from: string; readonly to: string }>;
}

export interface MessageTargetGenerationInput {
  cwd: string;
  message: string;
  /** Names of the parts of the project the message is about. */
  places: ReadonlyArray<string>;
  /** Last active first. */
  threads: ReadonlyArray<MessageTargetThread>;
  modelSelection: ModelSelection;
  projectId?: ProjectId | null | undefined;
}

export interface MessageTargetThread {
  readonly title: string;
  readonly status: string;
  readonly places: ReadonlyArray<string>;
  readonly latestMessage: { readonly role: string; readonly text: string } | null;
}

export interface MessageTargetGenerationResult {
  /** Position in `threads`, or null for a message that starts new work. */
  readonly threadIndex: number | null;
}

export interface TranscriptionPostProcessingInput {
  cwd: string;
  prompt: string;
  modelSelection: ModelSelection;
}

export interface TranscriptionPostProcessingResult {
  transcription: string;
}

export interface ProviderTextGeneration {
  readonly generateTranscriptionPostProcessing: (
    input: TranscriptionPostProcessingInput,
  ) => Effect.Effect<TranscriptionPostProcessingResult, TextGenerationError>;

  readonly generateCommitMessage: (
    input: CommitMessageGenerationInput,
  ) => Effect.Effect<CommitMessageGenerationResult, TextGenerationError>;

  readonly generatePrContent: (
    input: PrContentGenerationInput,
  ) => Effect.Effect<PrContentGenerationResult, TextGenerationError>;

  readonly generateBranchName: (
    input: BranchNameGenerationInput,
  ) => Effect.Effect<BranchNameGenerationResult, TextGenerationError>;

  readonly generateThreadTitle: (
    input: ThreadTitleGenerationInput,
  ) => Effect.Effect<ThreadTitleGenerationResult, TextGenerationError>;

  readonly generateReviewGuide: (
    input: ReviewGuideGenerationInput,
  ) => Effect.Effect<ReviewGuideGenerationResult, TextGenerationError>;

  readonly generateCodebaseMap: (
    input: CodebaseMapGenerationInput,
  ) => Effect.Effect<CodebaseMapGenerationResult, TextGenerationError>;

  readonly generateMessageTarget: (
    input: MessageTargetGenerationInput,
  ) => Effect.Effect<MessageTargetGenerationResult, TextGenerationError>;
}
