import { useSyncLayout } from "@legendapp/list/react";
import { repositoryFilePath, turnChanges } from "@t3tools/client-runtime/state/thread-repositories";
import { part, plural, T, useGT } from "gt-react";
import { ChevronRightIcon, FileDiffIcon } from "lucide-react";
import { lazy, Suspense, use, useState } from "react";

import { useFormattingLocale } from "~/i18n/I18nProvider";
import { trackRequiredChunkLoad } from "~/lib/chunkReloadGuard";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { DiffStatLabel } from "./DiffStatLabel";
import { FileToolResultPath } from "./FileToolResult";
import { TimelineRowCtx, type TimelineRow } from "./timelineRowContext";

const TurnFileDiff = lazy(() => trackRequiredChunkLoad(() => import("./TurnFileDiff")));

const COLLAPSED_FILE_COUNT = 5;

/** The files a finished turn changed, each unfolding to its diff. */
export function TurnChangesTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "turn-changes" }>;
}) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const formatCount = new Intl.NumberFormat(useFormattingLocale()).format;
  const syncLayout = useSyncLayout();
  const { summary } = row;
  const { rootFiles, repositories, totals } = turnChanges(summary);
  const files = [
    ...rootFiles,
    ...repositories.flatMap((repository) =>
      repository.files.map((file) => ({
        ...file,
        path: repositoryFilePath(repository.relativePath ?? repository.name, file.path),
      })),
    ),
  ];

  // The timeline unmounts rows that scroll away, so what is open lives with the thread's view state.
  const { expandedEntries } = ctx.workGroupViewState;
  const allFilesKey = `${row.id}:all`;
  const fileKey = (path: string) => `${row.id}:file:${path}`;
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(
    () => new Set([...expandedEntries].filter((key) => key.startsWith(`${row.id}:`))),
  );
  const toggle = (key: string) => {
    ctx.onToggleWorkEntry(row.id);
    const next = new Set(expanded);
    if (next.delete(key)) expandedEntries.delete(key);
    else {
      next.add(key);
      expandedEntries.add(key);
    }
    setExpanded(next);
    syncLayout();
  };

  const showsAll = files.length <= COLLAPSED_FILE_COUNT || expanded.has(allFilesKey);
  const shownFiles = showsAll ? files : files.slice(0, COLLAPSED_FILE_COUNT);
  const hiddenCount = files.length - COLLAPSED_FILE_COUNT;
  // A very large turn records only its first files.
  const unlistedCount = totals.count - files.length;
  const { onOpenTurnDiff, threadRef } = ctx;

  return (
    <section
      aria-label={gt`Files changed in this turn`}
      className="mx-1 overflow-hidden rounded-xl border border-border bg-card text-sm"
    >
      <div className="flex min-h-9 items-center gap-2 px-3 py-1">
        <FileDiffIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 truncate font-medium">
          {gt`${plural(
            { count: totals.count },
            {
              one: part`${{ formatted: formatCount(totals.count) }} file changed`,
              other: part`${{ formatted: formatCount(totals.count) }} files changed`,
            },
          )}`}
        </span>
        <DiffStatLabel
          layout="inline"
          className="shrink-0 text-xs"
          additions={totals.additions}
          deletions={totals.deletions}
        />
        {onOpenTurnDiff ? (
          <div className="ml-auto shrink-0">
            <Button size="xs" variant="ghost" onClick={() => onOpenTurnDiff(summary.runId)}>
              <T>Open in Diff pane</T>
            </Button>
          </div>
        ) : null}
      </div>
      <ul className="border-t border-border/60 py-1">
        {shownFiles.map((file) => {
          const key = fileKey(file.path);
          const isOpen = expanded.has(key);
          return (
            <li key={key}>
              <button
                type="button"
                aria-expanded={isOpen}
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-1 text-left font-mono text-xs hover:bg-accent/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                onClick={() => toggle(key)}
              >
                <ChevronRightIcon
                  aria-hidden
                  className={cn("size-3.5 shrink-0 text-muted-foreground", isOpen && "rotate-90")}
                />
                <FileToolResultPath path={file.path} keepFileName className="flex-1" />
                <DiffStatLabel
                  layout="inline"
                  className="shrink-0"
                  additions={file.additions}
                  deletions={file.deletions}
                />
              </button>
              {isOpen && threadRef ? (
                <Suspense fallback={null}>
                  <TurnFileDiff
                    threadRef={threadRef}
                    turnCount={summary.checkpointTurnCount}
                    path={file.path}
                    changedLines={file.additions + file.deletions}
                    onOpenInDiffPane={
                      onOpenTurnDiff ? () => onOpenTurnDiff(summary.runId, file.path) : undefined
                    }
                  />
                </Suspense>
              ) : null}
            </li>
          );
        })}
      </ul>
      {files.length > COLLAPSED_FILE_COUNT ? (
        <div className="px-1.5 pb-1.5">
          <Button size="xs" variant="ghost" onClick={() => toggle(allFilesKey)}>
            {showsAll ? (
              <T>Show fewer files</T>
            ) : (
              gt`${plural(
                { count: hiddenCount },
                {
                  one: part`Show ${{ formatted: formatCount(hiddenCount) }} more file`,
                  other: part`Show ${{ formatted: formatCount(hiddenCount) }} more files`,
                },
              )}`
            )}
          </Button>
        </div>
      ) : null}
      {showsAll && unlistedCount > 0 ? (
        <p className="px-3 pb-2 text-xs text-muted-foreground">
          {gt`${plural(
            { count: unlistedCount },
            {
              one: part`${{ formatted: formatCount(unlistedCount) }} more file is not listed here.`,
              other: part`${{ formatted: formatCount(unlistedCount) }} more files are not listed here.`,
            },
          )}`}
        </p>
      ) : null}
    </section>
  );
}
