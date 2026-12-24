import type { CodebaseMapThread, EnvironmentId } from "@t3tools/contracts";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { T, useGT, useMessages } from "gt-react";

import { cn } from "~/lib/utils";
import { useQuietThreadShell } from "~/state/entities";
import { useUiStateStore } from "~/uiStateStore";

import { THREAD_DETAILS_PANEL_HALF_HOVER_SURFACE_CLASS } from "../chat/threadDetailsPanelStyles";
import { resolveThreadLastVisitedAt, resolveThreadStatusPill } from "../Sidebar.logic";

function useMapThread(environmentId: EnvironmentId, { threadId, title }: CodebaseMapThread) {
  const m = useMessages();
  const ref = scopeThreadRef(environmentId, threadId);
  const shell = useQuietThreadShell(ref);
  const localVisit = useUiStateStore(
    (state) => state.threadLastVisitedAtById[scopedThreadKey(ref)],
  );
  const status =
    shell === null
      ? null
      : resolveThreadStatusPill({
          thread: {
            ...shell,
            lastVisitedAt: resolveThreadLastVisitedAt(shell.lastVisitedAt, localVisit),
          },
        });
  return {
    title: shell?.title ?? title ?? "",
    status: status === null ? null : { label: m(status.label), dotClass: status.dotClass },
  };
}

function StatusDot({ dotClass }: { dotClass: string | undefined }) {
  return (
    <span
      aria-hidden
      className={cn("size-1.5 shrink-0 rounded-full", dotClass ?? "bg-muted-foreground/40")}
    />
  );
}

/** On a box: the thread that was active last, and how many more there are. */
export function MapThreadChip({
  environmentId,
  thread,
  more,
  onOpen,
}: {
  environmentId: EnvironmentId;
  thread: CodebaseMapThread;
  more: number;
  onOpen: (thread: CodebaseMapThread) => void;
}) {
  const gt = useGT();
  const { title, status } = useMapThread(environmentId, thread);
  return (
    <>
      <button
        type="button"
        tabIndex={-1}
        aria-label={
          status === null
            ? gt`Open thread ${{ title }}`
            : gt`Open thread ${{ title }}, ${{ status: status.label }}`
        }
        className="pointer-events-auto flex h-4.5 max-w-44 min-w-8 cursor-pointer items-center gap-1 rounded-full border bg-popover px-1.5 text-2xs text-popover-foreground hover:bg-accent"
        onClick={() => onOpen(thread)}
      >
        <StatusDot dotClass={status?.dotClass} />
        <span dir="auto" className="truncate">
          {title}
        </span>
      </button>
      {more > 0 ? <span className="shrink-0">+{more}</span> : null}
    </>
  );
}

/** For a box that is too small to name its threads. */
export function MapThreadDot({
  environmentId,
  thread,
}: {
  environmentId: EnvironmentId;
  thread: CodebaseMapThread;
}) {
  const { status } = useMapThread(environmentId, thread);
  return (
    <span className="pointer-events-none absolute end-1.5 top-1.5">
      <StatusDot dotClass={status?.dotClass} />
    </span>
  );
}

function MapThreadRow({
  environmentId,
  nodeId,
  thread,
  onOpen,
}: {
  environmentId: EnvironmentId;
  nodeId: string;
  thread: CodebaseMapThread;
  onOpen: (thread: CodebaseMapThread) => void;
}) {
  const { title, status } = useMapThread(environmentId, thread);
  const places = thread.places
    .filter(({ id }) => id !== nodeId)
    .map(({ name }) => name)
    .join(", ");
  const detail = [status?.label ?? "", places].filter((text) => text !== "").join(" · ");
  return (
    <button
      type="button"
      className={cn(
        "flex min-h-7 min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-1 text-start text-xs text-foreground/80 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        THREAD_DETAILS_PANEL_HALF_HOVER_SURFACE_CLASS,
      )}
      onClick={() => onOpen(thread)}
    >
      <span className="flex size-4 shrink-0 items-center justify-center">
        <StatusDot dotClass={status?.dotClass} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span dir="auto" className="truncate">
          {title}
        </span>
        {detail === "" ? null : (
          <span dir="auto" className="truncate text-2xs text-muted-foreground">
            {detail}
          </span>
        )}
      </span>
    </button>
  );
}

export function MapThreadList({
  environmentId,
  nodeId,
  threads,
  onOpen,
}: {
  environmentId: EnvironmentId;
  /** The box these are listed for, which a row leaves out of the places it names. */
  nodeId: string;
  threads: ReadonlyArray<CodebaseMapThread>;
  onOpen: (thread: CodebaseMapThread) => void;
}) {
  if (threads.length === 0) return null;
  return (
    <section className="flex min-w-0 flex-col px-2 pb-1">
      <h3 className="flex gap-1.5 px-2.5 pt-2 pb-1 text-2xs font-medium text-muted-foreground">
        <T>Threads</T>
        <span className="tabular-nums opacity-70">{threads.length}</span>
      </h3>
      {threads.map((thread) => (
        <MapThreadRow
          key={thread.threadId}
          environmentId={environmentId}
          nodeId={nodeId}
          thread={thread}
          onOpen={onOpen}
        />
      ))}
    </section>
  );
}
