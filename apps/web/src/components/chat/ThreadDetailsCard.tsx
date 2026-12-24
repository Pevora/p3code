import { useGT } from "gt-react";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import {
  useLayoutEffect,
  useState,
  type Dispatch,
  type MouseEventHandler,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { ScrollArea } from "../ui/scroll-area";
import { cn } from "../../lib/utils";
import { Popover, PopoverPopup, PopoverCreateHandle } from "../ui/popover";
import { selectThreadPanelOpen, useRightPanelStore } from "../../rightPanelStore";
import { useChatCanvas } from "./ChatCanvasContext";
import {
  THREAD_DETAILS_CARD_GAP,
  resolveThreadDetailsCardDensity,
} from "./threadDetailsCardLayout";
import { observeResize } from "../../lib/observeResize";
import { requestWorkspaceFocus } from "../../lib/workspaceFocus";
import { useOwnerWindow } from "../../lib/ownerWindow";

/** Of the card's height, what the thread's own details can take while a map part shares it. */
const DETAILS_SHARE_ON_MAP = 0.55;

function MapPartSlot({
  onSlot,
  separated,
}: {
  onSlot: Dispatch<SetStateAction<HTMLElement | null>>;
  separated: boolean;
}) {
  return (
    <div
      ref={(element) => {
        onSlot(element);
        // A closing popover leaves after the next slot is in place, so it only takes back its own.
        return () => onSlot((current) => (current === element ? null : current));
      }}
      data-map-part-slot
      className={cn("flex min-h-0 flex-col empty:hidden", separated && "border-t border-border/65")}
    />
  );
}

export function ThreadDetailsCard({
  threadRef,
  anchor,
  handle,
  contentKey,
  mapPart,
  onContextMenu,
  children,
}: {
  threadRef: ScopedThreadRef;
  anchor: RefObject<Element | null>;
  handle: ReturnType<typeof PopoverCreateHandle>;
  /** Changes when the set of rendered items changes, so cached heights are measured again. */
  contentKey: string;
  /** Set while the map is open. It draws the selected part into this card, below the details. */
  mapPart: {
    readonly onSlot: Dispatch<SetStateAction<HTMLElement | null>>;
    /** Height the composer covers at the bottom. */
    readonly bottomInset: number;
  } | null;
  onContextMenu?: MouseEventHandler<HTMLDivElement>;
  children: (density: "full" | "compact" | "essential") => ReactNode;
}) {
  const gt = useGT();
  const ownerDocument = useOwnerWindow().document;
  const detailsArea = workspaceAreaProps("details", 3, gt`Thread details`);
  const canvas = useChatCanvas();
  const preferredPlacement = canvas?.preferredDetailsCard ?? null;
  const placement = canvas?.detailsCardPlacement ?? null;
  const mode = placement ? "inline" : "popover";
  const topInset = canvas?.detailsCardTopInset ?? 0;
  const inlineOpen = useRightPanelStore((state) =>
    selectThreadPanelOpen(state.threadPanelVisibilityByThreadKey, threadRef, "inline"),
  );
  const popoverOpen = useRightPanelStore((state) =>
    selectThreadPanelOpen(state.threadPanelVisibilityByThreadKey, threadRef, "popover"),
  );
  const measurementKey = `${threadRef.environmentId}:${threadRef.threadId}:${preferredPlacement?.width ?? "popup"}:${contentKey}`;
  const [measurements, setMeasurements] = useState({
    key: measurementKey,
    heights: { full: 0, compact: 0 },
  });
  const contentHeights =
    measurements.key === measurementKey ? measurements.heights : { full: 0, compact: 0 };
  const height = placement?.height ?? Math.max(0, (canvas?.container.height ?? 0) - 52);
  const detailsHeight = mapPart ? Math.floor(height * DETAILS_SHARE_ON_MAP) : height;
  const density = resolveThreadDetailsCardDensity(detailsHeight, contentHeights);
  const measureDetailsCard = canvas?.measureDetailsCard;
  const cardWidth = preferredPlacement?.width;
  // The mode derives from canvas measurements, the preview frame and the
  // inline flag, which live in three stores, so no single write site sees the
  // card leave popover mode. A flag left set would reopen the popover unasked
  // when the card returns to popover mode, so an open popover moves to inline; a card
  // opened as a popover before it measured can turn out to fit beside a preview.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves the open flag in the right panel store from popover to inline when the derived mode turns inline
  useLayoutEffect(() => {
    if (mode !== "inline" || !popoverOpen) return;
    const panels = useRightPanelStore.getState();
    panels.setThreadPanelOpen(threadRef, "popover", false);
    panels.setThreadPanelOpen(threadRef, "inline", true);
  }, [mode, popoverOpen, threadRef]);
  const [contentElement, setContentElement] = useState<HTMLDivElement | null>(null);
  const { environmentId, threadId } = threadRef;
  // Re-measures when the density or measurement key changes, so each density's
  // height is measured once it renders.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the card's DOM height via ResizeObserver and reports it to the canvas
  useLayoutEffect(() => {
    const element = contentElement;
    if (!element || density === "essential") return;
    const measure = () => {
      const frame = element.closest<HTMLElement>("[data-thread-details-card]");
      const next = element.offsetHeight + (frame ? frame.offsetHeight - frame.clientHeight : 0);
      // PR and issue lists, servers, repositories, tasks, lineage, side chats and automations scroll as they grow.
      // Counting them toward density would hide the section and workspace controls when the user asks to see more.
      const lists = element.querySelectorAll<HTMLElement>(
        "[data-thread-relationships-panel], [data-thread-side-chats-panel], [data-thread-details-pr-list], [data-thread-details-issue-list], [data-thread-automations-panel], [data-thread-details-server-overflow], [data-thread-details-repository-overflow], [data-thread-details-task-list]",
      );
      const fittingHeight =
        next - Array.from(lists).reduce((sum, list) => sum + list.offsetHeight, 0);
      setMeasurements((current) => {
        const heights = current.key === measurementKey ? current.heights : { full: 0, compact: 0 };
        return current.key === measurementKey && heights[density] === fittingHeight
          ? current
          : { key: measurementKey, heights: { ...heights, [density]: fittingHeight } };
      });
      // Only the laid-out DOM knows the full card height, and the canvas keeps preview
      // frames clear of it, so it is reported from this measure effect.
      if (density === "full" && cardWidth !== undefined) {
        measureDetailsCard?.({
          threadRef: { environmentId, threadId },
          width: cardWidth,
          fullContentHeight: next,
        });
      }
    };
    measure();
    return observeResize(element, measure);
  }, [
    contentElement,
    density,
    measurementKey,
    cardWidth,
    measureDetailsCard,
    environmentId,
    threadId,
  ]);
  const showsInlineDetails = placement !== null && inlineOpen;
  const renderCard = (showsDetails: boolean, maxHeight: number | undefined) => (
    <div
      className={cn(
        "dropdown-glass isolate contain-paint flex max-h-full flex-col overflow-hidden rounded-2xl",
        // Blurring a map that pans and zooms underneath would repaint the card every frame.
        mapPart && "[--glass-backdrop-filter:none] [--glass-opacity:100%]",
        mode === "popover" &&
          "max-h-[min(calc(100dvh-6.5rem),calc(var(--available-height,100dvh)-1rem))]",
      )}
      style={maxHeight === undefined ? undefined : { maxHeight }}
      onContextMenu={onContextMenu}
      data-thread-details-card
    >
      {showsDetails ? (
        <div
          className={cn("grid min-h-0 grid-rows-[minmax(0,1fr)]", mapPart && "shrink-0")}
          style={mapPart ? { maxHeight: detailsHeight } : undefined}
        >
          <ScrollArea scrollFade className="min-h-0">
            <div ref={setContentElement}>{children(density)}</div>
          </ScrollArea>
        </div>
      ) : null}
      {mapPart ? <MapPartSlot onSlot={mapPart.onSlot} separated={showsDetails} /> : null}
    </div>
  );
  const inlineTop = placement?.y ?? THREAD_DETAILS_CARD_GAP + topInset;
  // Only open details move the composer out of the way. A map part on its own ends above it.
  const inlineHeight = showsInlineDetails
    ? height
    : Math.max(
        0,
        (canvas?.container.height ?? 0) -
          inlineTop -
          (mapPart?.bottomInset ?? 0) -
          THREAD_DETAILS_CARD_GAP,
      );
  return (
    <Popover
      handle={handle}
      open={mode === "popover" && popoverOpen}
      onOpenChange={(open, details) => {
        // Escape during a block drag cancels the drag, which listens on the document.
        if (
          !open &&
          details.reason === "escape-key" &&
          details.event.target instanceof Element &&
          details.event.target.closest("[aria-roledescription='sortable'][aria-pressed='true']")
        ) {
          details.cancel();
          details.allowPropagation();
          return;
        }
        const target =
          details.reason === "focus-out"
            ? (details.event as FocusEvent).relatedTarget
            : details.reason === "outside-press"
              ? details.event.target
              : null;
        if (!open && target instanceof Element && target.closest("[data-thread-find-bar]")) {
          details.cancel();
          return;
        }
        useRightPanelStore.getState().setThreadPanelOpen(threadRef, "popover", open);
      }}
    >
      {showsInlineDetails || (mapPart && !(mode === "popover" && popoverOpen)) ? (
        <aside
          {...detailsArea}
          data-workspace-focus-key={`details:${threadRef.environmentId}:${threadRef.threadId}`}
          // Skip the return transition to avoid overlapping the rising preview.
          className={cn(
            "absolute z-20",
            !showsInlineDetails && "has-[[data-map-part-slot]:empty]:hidden",
            !placement && "w-(--thread-details-panel-width) max-w-[calc(100%-1.5rem)]",
            topInset > 0 && "transition-[top] duration-150 ease-out motion-reduce:transition-none",
          )}
          style={{
            right: THREAD_DETAILS_CARD_GAP,
            top: inlineTop,
            width: placement?.width,
            maxHeight: inlineHeight,
          }}
          data-density={density}
          data-thread-details-panel="inline"
        >
          {renderCard(showsInlineDetails, inlineHeight)}
        </aside>
      ) : null}
      {/* Rendered in both modes: base-ui keeps a popup that unmounts mid-open
          mounted, because its exit animation never finishes. Staying in the tree
          lets it close cleanly when the card switches inline. */}
      <PopoverPopup
        {...(mode === "popover" ? detailsArea : {})}
        role="dialog"
        data-workspace-focus-key={`details:${threadRef.environmentId}:${threadRef.threadId}`}
        initialFocus={() => {
          requestWorkspaceFocus({ area: "details" }, ownerDocument);
          return false;
        }}
        anchor={anchor}
        align="end"
        // Account for the find panel's 8px card padding.
        alignOffset={THREAD_DETAILS_CARD_GAP - 8}
        collisionAvoidance={{ side: "shift", align: "shift", fallbackAxisSide: "none" }}
        side="bottom"
        sideOffset={topInset}
        variant="panel"
        padding="none"
      >
        {mode === "popover" ? (
          <div data-density={density} data-thread-details-panel="popover">
            {renderCard(true, undefined)}
          </div>
        ) : null}
      </PopoverPopup>
    </Popover>
  );
}
