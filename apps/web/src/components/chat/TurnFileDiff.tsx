import { FileDiff } from "@pierre/diffs/react";
import { turnDiffSections } from "@t3tools/client-runtime/state/thread-repositories";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { T, useMessages } from "gt-react";

import { useClientSettings } from "~/hooks/useSettings";
import { useRenderedAppearance } from "~/hooks/useTheme";
import {
  getRenderablePatchSections,
  resolveFileDiffPath,
  useDiffThemeName,
} from "~/lib/diffRendering";
import { PREFERRED_HIGHLIGHTER } from "~/lib/syntaxHighlighting";
import { useCheckpointDiff } from "~/state/queries";
import { DIFF_VIEW_UNSAFE_CSS } from "../diffs/StyledDiffCodeView";
import { DiffWorkerPoolProvider } from "../DiffWorkerPoolProvider";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";

// This view draws every line at once. The Diff pane is virtualized, so longer diffs go there.
const INLINE_MAX_CHANGED_LINES = 1_000;

interface TurnFileDiffProps {
  readonly threadRef: ScopedThreadRef;
  readonly turnCount: number;
  /** From the thread's folder, as the turn's sections name it. */
  readonly path: string;
  readonly changedLines: number;
  readonly onOpenInDiffPane: (() => void) | undefined;
}

export default function TurnFileDiff(props: TurnFileDiffProps) {
  return (
    <div className="border-y border-border/60">
      {props.changedLines > INLINE_MAX_CHANGED_LINES ? (
        <DiffNotice onOpenInDiffPane={props.onOpenInDiffPane}>
          <T>This diff is too large to show here.</T>
        </DiffNotice>
      ) : (
        <LoadedTurnFileDiff {...props} />
      )}
    </div>
  );
}

function LoadedTurnFileDiff({ threadRef, turnCount, path, onOpenInDiffPane }: TurnFileDiffProps) {
  const messages = useMessages();
  const appearance = useRenderedAppearance();
  const theme = useDiffThemeName(appearance);
  const ignoreWhitespace = useClientSettings((settings) => settings.diffIgnoreWhitespace);
  const query = useCheckpointDiff({
    environmentId: threadRef.environmentId,
    threadId: threadRef.threadId,
    fromTurnCount: Math.max(0, turnCount - 1),
    toTurnCount: turnCount,
    ignoreWhitespace,
  });

  if (query.data === null) {
    return query.error === null ? (
      <div className="px-3 py-2">
        <Spinner size="sm" />
      </div>
    ) : (
      <p role="alert" className="px-3 py-2 text-xs text-destructive">
        {query.error}
      </p>
    );
  }

  const patch = getRenderablePatchSections(
    turnDiffSections(query.data, ""),
    `turn-changes:${appearance}`,
    undefined,
    messages,
  );
  const file =
    patch?.kind === "files"
      ? patch.files.find((candidate) => resolveFileDiffPath(candidate) === path)
      : undefined;
  if (file === undefined || file.hunks.length === 0) {
    return (
      <DiffNotice onOpenInDiffPane={onOpenInDiffPane}>
        <T>
          No text changes to show. The file may be binary, renamed or changed only in whitespace.
        </T>
      </DiffNotice>
    );
  }

  return (
    <div className="max-h-112 overflow-y-auto">
      <DiffWorkerPoolProvider>
        <FileDiff
          fileDiff={file}
          options={{
            diffStyle: "unified",
            overflow: "scroll",
            disableFileHeader: true,
            theme,
            themeType: appearance,
            preferredHighlighter: PREFERRED_HIGHLIGHTER,
            unsafeCSS: DIFF_VIEW_UNSAFE_CSS,
          }}
        />
      </DiffWorkerPoolProvider>
    </div>
  );
}

function DiffNotice(props: {
  readonly children: React.ReactNode;
  readonly onOpenInDiffPane: (() => void) | undefined;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
      <span>{props.children}</span>
      {props.onOpenInDiffPane ? (
        <Button size="xs" variant="outline" onClick={props.onOpenInDiffPane}>
          <T>Open in Diff pane</T>
        </Button>
      ) : null}
    </div>
  );
}
