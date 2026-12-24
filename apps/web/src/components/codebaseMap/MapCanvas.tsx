import {
  canSketch,
  childrenOf,
  containerAt,
  fitRect,
  focusOf,
  isInside,
  isLeaf,
  isToldInWords,
  linkKey,
  linksInside,
  type MapCamera,
  type MapMark,
  type MapNode,
  type MapRect,
  type MapScene,
  type MapVelocity,
  type MapViewport,
  nodeAt,
  type PlacedThreads,
  rectOf,
  shownChildrenOf,
  type SketchedLink,
  toMap,
  insideOpacity,
  ROOM_FOR_FACTS,
  visibleNodes,
  type VisibleMapNode,
  zoomAt,
} from "@t3tools/client-runtime/codebase-map";
import type { CodebaseMapThread, EnvironmentId } from "@t3tools/contracts";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { isElementOfAnyWindow, useOwnerWindow } from "~/lib/ownerWindow";
import { cn } from "~/lib/utils";

import { cardLayout, MapCard } from "./MapCard";
import { MapLinks } from "./MapLinks";
import { MapSketchLayer } from "./MapSketchLayer";
import { MapThreadChip, MapThreadDot } from "./MapThreads";
import { MapNodeIcon, mapNodeName } from "./mapNodePresentation";
import type { MapPace, MapZoomThrow } from "./useMapCamera";

const DRAG_THRESHOLD = 4;
/** A pinch arrives in many steps smaller than this, a wheel's notches are far larger. */
const PINCH_STEP = 30;
/** Speed is taken over this long, and a hand that paused for longer throws nothing. */
const THROW_MS = 80;
const PAUSE_MS = 50;
const TITLE_HEIGHT = 40;
/** How far a box has opened when its name is down to a title's size, clear of what fades in. */
const TITLE_SETTLES_BY = 0.6;

/** What a drag that started on a box, its handle or an arrow's end does. */
type Gesture =
  | { readonly type: "move"; readonly node: MapNode }
  | { readonly type: "connect"; readonly node: MapNode }
  | { readonly type: "reconnect"; readonly link: SketchedLink; readonly end: "from" | "to" };

type Drop =
  | { readonly type: "into"; readonly node: MapNode }
  | { readonly type: "onto"; readonly node: MapNode }
  | { readonly type: "new"; readonly node: MapNode };

interface MapCanvasProps {
  scene: MapScene;
  camera: MapCamera;
  viewport: MapViewport;
  canvas: { readonly width: number; readonly height: number };
  theme: "light" | "dark";
  selected: MapNode | null;
  selectedLink: SketchedLink | null;
  marks: ReadonlyMap<string, MapMark>;
  plannedIn: ReadonlyMap<string, number>;
  planned: ReadonlyArray<SketchedLink>;
  /** A sent sketch is only shown. */
  locked: boolean;
  /** Waits for the box that this one is to use. */
  connecting: MapNode | null;
  /** Drawn as one piece of code instead of what it is made of. */
  whole: MapNode | null;
  changedIn: (node: MapNode) => number;
  environmentId: EnvironmentId;
  threads: PlacedThreads;
  onOpenThread: (thread: CodebaseMapThread) => void;
  /** Boxes that the message being written has as context. */
  inChat: ReadonlySet<string>;
  onSelect: (node: MapNode | null) => void;
  /** A click, which may be the first of a double-click. */
  onPick: (node: MapNode) => void;
  onOpen: (node: MapNode) => void;
  onToggleInChat: (node: MapNode) => void;
  onEnter: (node: MapNode) => void;
  onSelectLink: (link: SketchedLink) => void;
  onConnect: (from: MapNode, to: MapNode) => void;
  /** Adds a part that the node uses. */
  onExtend: (from: MapNode, container: MapNode) => void;
  onReconnect: (link: SketchedLink, end: "from" | "to", node: MapNode) => void;
  onMoveInto: (node: MapNode, container: MapNode) => void;
  onRemove: () => boolean;
  onUndo: () => boolean;
  onLeave: () => boolean;
  /** A click landed outside the node being edited. */
  onEndEdit: () => void;
  onMove: (
    change: (from: MapCamera) => MapCamera,
    pace: MapPace,
    zoom?: MapZoomThrow | null,
  ) => void;
  /** Says whether the map was still coasting. */
  onGrab: () => boolean;
  onRelease: (velocity: MapVelocity, zoom: MapZoomThrow | null) => void;
  /** `height` is what the leaf has before it is scaled, and at rest it is not. */
  renderLeaf: (node: MapNode, height: number, isAtRest: boolean) => ReactNode;
  renderActions: (node: MapNode) => ReactNode;
}

const stop = (event: KeyboardEvent) => {
  event.preventDefault();
  event.stopPropagation();
};

const isTypingTarget = (event: Event) =>
  event
    .composedPath()
    .some(
      (target) =>
        isElementOfAnyWindow(target as EventTarget) &&
        ((target as HTMLElement).isContentEditable ||
          (target as Element).matches("input, textarea, button, a")),
    );

/** Keeps huge nodes within a few pixels of the canvas; browsers misplace boxes millions wide. */
function clipRect(rect: MapRect, canvas: { readonly width: number; readonly height: number }) {
  const margin = 8;
  const x = Math.max(-margin, rect.x);
  const y = Math.max(-margin, rect.y);
  return {
    x,
    y,
    width: Math.min(canvas.width + margin, rect.x + rect.width) - x,
    height: Math.min(canvas.height + margin, rect.y + rect.height) - y,
  };
}

/** On whole device pixels, or letters shift against the box they are in as it moves. */
function snapRect(rect: MapRect, density: number): MapRect {
  const snap = (value: number) => Math.round(value * density) / density;
  const x = snap(rect.x);
  const y = snap(rect.y);
  return { x, y, width: snap(rect.x + rect.width) - x, height: snap(rect.y + rect.height) - y };
}

export function MapCanvas({
  scene,
  camera,
  viewport,
  canvas,
  theme,
  selected,
  selectedLink,
  marks,
  plannedIn,
  planned,
  locked,
  connecting,
  whole,
  changedIn,
  environmentId,
  threads,
  onOpenThread,
  inChat,
  onSelect,
  onPick,
  onOpen,
  onToggleInChat,
  onEnter,
  onSelectLink,
  onConnect,
  onExtend,
  onReconnect,
  onMoveInto,
  onRemove,
  onUndo,
  onLeave,
  onEndEdit,
  onMove,
  onGrab,
  onRelease,
  renderLeaf,
  renderActions,
}: MapCanvasProps) {
  const gt = useGT();
  const m = useMessages();
  const { devicePixelRatio } = useOwnerWindow();
  const surface = useRef<HTMLDivElement>(null);
  const pressedInEditor = useRef(false);
  const drag = useRef<{
    readonly pointerId: number;
    readonly x: number;
    readonly y: number;
    readonly gesture: Gesture | null;
    /** Where the pointer was lately, while it pans. */
    trail: ReadonlyArray<{ readonly x: number; readonly y: number; readonly time: number }>;
    moved: boolean;
  } | null>(null);
  const [pull, setPull] = useState<{
    readonly gesture: Gesture;
    readonly at: { readonly x: number; readonly y: number };
  } | null>(null);
  /** The latest steps of a pinch, and how it would go on. */
  const pinch = useRef<{
    readonly steps: ReadonlyArray<{ readonly change: number; readonly time: number }>;
    readonly zoom: MapZoomThrow;
  } | null>(null);
  const touches = useRef(new Map<number, { readonly x: number; readonly y: number }>());

  const visible = visibleNodes(scene, camera, viewport, canvas).filter(
    ({ node }) => whole === null || node.id === whole.id || !isInside(node, whole),
  );
  const rects = new Map(visible.map(({ node, rect }) => [node.id, rect]));
  const nodes = new Map(visible.map(({ node }) => [node.id, node]));
  // Only the innermost node that covers the canvas can be seen of those that do.
  const covering = Math.max(
    0,
    visible.findLastIndex(
      ({ rect, reveal }) =>
        reveal === 1 &&
        rect.x <= 0 &&
        rect.y <= 0 &&
        rect.x + rect.width >= canvas.width &&
        rect.y + rect.height >= canvas.height,
    ),
  );
  const drawn = visible.slice(covering);
  const linksOf = ({ node, reveal }: VisibleMapNode) =>
    reveal > 0 && node.id !== whole?.id && !isLeaf(scene, node) ? linksInside(scene, node) : [];
  const existingLinks = drawn.flatMap(linksOf);

  const pointIn = (event: { readonly clientX: number; readonly clientY: number }) => {
    const bounds = surface.current?.getBoundingClientRect();
    return { x: event.clientX - (bounds?.left ?? 0), y: event.clientY - (bounds?.top ?? 0) };
  };
  const zoomChange =
    (point: { readonly x: number; readonly y: number }, factor: number) => (from: MapCamera) => {
      const under = nodeAt(scene, from, toMap(point, from, viewport), 40);
      const closest = isLeaf(scene, under)
        ? fitRect(rectOf(scene, under), viewport).scale
        : Number.POSITIVE_INFINITY;
      const allowed = factor > 1 ? Math.max(1, Math.min(factor, closest / from.scale)) : factor;
      return zoomAt(from, viewport, point, allowed);
    };
  const zoom = (point: { readonly x: number; readonly y: number }, factor: number, pace: MapPace) =>
    onMove(zoomChange(point, factor), pace);
  /** A step of a pinch, which has the speed to go on when the fingers let go. */
  const pinchBy = (
    point: { readonly x: number; readonly y: number },
    factor: number,
    time: number,
    pace: MapPace,
  ) => {
    const steps = [
      ...(pinch.current?.steps ?? []).filter((step) => time - step.time < THROW_MS),
      { change: Math.log(factor), time },
    ];
    const span = time - (steps[0]?.time ?? time);
    const total = steps.slice(1).reduce((sum, step) => sum + step.change, 0);
    const zoom: MapZoomThrow = {
      speed: span > 0 ? total / span : 0,
      by: (further) => zoomChange(point, further),
    };
    pinch.current = { steps, zoom };
    onMove(zoomChange(point, factor), pace, zoom);
  };

  const onWheel = useStableCallback((event: WheelEvent) => {
    // Only code being edited scrolls. Anywhere else the map moves, whatever is under the pointer.
    if (whole !== null && !event.ctrlKey) {
      const target = isElementOfAnyWindow(event.target) ? event.target : null;
      const scroller = target?.closest("[data-map-scroll]")?.firstElementChild;
      const editor = surface.current?.querySelector(
        `[data-map-node="${CSS.escape(whole.id)}"] [data-map-scroll]`,
      )?.firstElementChild;
      if (editor && editor === scroller) return;
      event.preventDefault();
      const unit = event.deltaMode === 0 ? 1 : 30;
      editor?.scrollBy({ left: event.deltaX * unit, top: event.deltaY * unit });
      return;
    }
    const words = isElementOfAnyWindow(event.target)
      ? event.target.closest("[data-map-words]")?.firstElementChild
      : null;
    // A text at its own size scrolls like any other. Pinching still zooms out of it.
    if (words && words.scrollHeight > words.clientHeight && !event.ctrlKey) return;
    event.preventDefault();
    const isTrackpadScroll =
      !event.ctrlKey &&
      event.deltaMode === 0 &&
      (event.deltaX !== 0 || Math.abs(event.deltaY) < 40);
    if (isTrackpadScroll) {
      const { deltaX, deltaY } = event;
      onMove(
        (from) => ({ ...from, x: from.x + deltaX / from.scale, y: from.y + deltaY / from.scale }),
        "loose",
      );
      return;
    }
    const lines = event.deltaMode === 0 ? event.deltaY : event.deltaY * 30;
    const factor = Math.exp(-lines * (event.ctrlKey ? 0.01 : 0.0025));
    if (Math.abs(lines) > PINCH_STEP) zoom(pointIn(event), factor, "smooth");
    else pinchBy(pointIn(event), factor, event.timeStamp, "loose");
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- React listens to wheel passively, so only a listener on the element can keep the page from zooming
  useEffect(() => {
    const element = surface.current;
    if (element === null) return;
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [onWheel]);

  const nodeOf = (target: EventTarget) => {
    const id = (target as Element).closest<HTMLElement>("[data-map-node]")?.dataset["mapNode"];
    return id === undefined ? undefined : nodes.get(id);
  };
  const gestureAt = (event: PointerEvent<HTMLDivElement>): Gesture | null => {
    if (locked || connecting !== null || whole !== null) return null;
    const target = event.target as Element;
    const end = target.closest<HTMLElement>("[data-map-grip]")?.dataset["mapGrip"];
    if (selectedLink !== null && (end === "from" || end === "to")) {
      return { type: "reconnect", link: selectedLink, end };
    }
    const node = nodeOf(target);
    if (node === undefined || !canSketch(node)) return null;
    if (target.closest("[data-map-handle]")) return { type: "connect", node };
    const isCard = visible.some((entry) => entry.node === node && entry.detail !== "open");
    // Fingers have no other way to pan.
    return isCard && event.pointerType !== "touch" ? { type: "move", node } : null;
  };
  /** What letting go here would do. */
  const dropAt = (
    gesture: Gesture,
    point: { readonly x: number; readonly y: number },
  ): Drop | null => {
    const under = visible.findLast(
      ({ rect }) =>
        point.x >= rect.x &&
        point.x <= rect.x + rect.width &&
        point.y >= rect.y &&
        point.y <= rect.y + rect.height,
    );
    if (under === undefined) return null;
    const { node } = under;
    if (gesture.type === "move") {
      if (isInside(node, gesture.node)) return null;
      const container = containerAt(scene, node);
      return container === gesture.node.parent || isInside(container, gesture.node)
        ? null
        : { type: "into", node: container };
    }
    const fixed =
      gesture.type === "connect"
        ? gesture.node
        : gesture.end === "to"
          ? gesture.link.from
          : gesture.link.to;
    const isSpace = under.detail === "open" && !isLeaf(scene, node);
    if (isSpace) {
      return gesture.type === "connect" ? { type: "new", node: containerAt(scene, node) } : null;
    }
    return isInside(node, fixed) || isInside(fixed, node) || !canSketch(node)
      ? null
      : { type: "onto", node };
  };
  const drop = pull === null ? null : dropAt(pull.gesture, pull.at);
  const finish = (gesture: Gesture, point: { readonly x: number; readonly y: number }) => {
    const result = dropAt(gesture, point);
    if (result === null) return;
    if (gesture.type === "move") onMoveInto(gesture.node, result.node);
    else if (gesture.type === "reconnect") onReconnect(gesture.link, gesture.end, result.node);
    else if (result.type === "new") onExtend(gesture.node, result.node);
    else onConnect(gesture.node, result.node);
  };

  const isInEditor = (target: EventTarget) => {
    const node = nodeOf(target);
    return whole !== null && node !== undefined && isInside(node, whole);
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    pressedInEditor.current = isInEditor(event.target);
    if (event.button !== 0 || isTypingTarget(event.nativeEvent)) return;
    touches.current.set(event.pointerId, pointIn(event));
    if ((event.target as Element).closest("[data-map-scroll]")) return;
    // Catching a map that still moves is no click on what happens to be under the pointer.
    const isCatch = onGrab();
    if (isCatch) event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      ...pointIn(event),
      gesture: isCatch ? null : gestureAt(event),
      trail: [],
      moved: isCatch || touches.current.size > 1,
    };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const from = touches.current.get(event.pointerId);
    if (from === undefined) return;
    const to = pointIn(event);
    const other = [...touches.current].find(([id]) => id !== event.pointerId)?.[1];
    if (other !== undefined) {
      touches.current.set(event.pointerId, to);
      const before = Math.hypot(from.x - other.x, from.y - other.y);
      const after = Math.hypot(to.x - other.x, to.y - other.y);
      if (drag.current) {
        drag.current.moved = true;
        drag.current.trail = [];
      }
      setPull(null);
      if (before > 0)
        pinchBy(
          { x: (to.x + other.x) / 2, y: (to.y + other.y) / 2 },
          after / before,
          event.timeStamp,
          "held",
        );
      return;
    }
    const start = drag.current;
    if (start?.pointerId !== event.pointerId) return;
    if (!start.moved && Math.hypot(to.x - start.x, to.y - start.y) < DRAG_THRESHOLD) return;
    if (!start.moved) event.currentTarget.setPointerCapture(event.pointerId);
    start.moved = true;
    if (whole !== null) return;
    if (start.gesture !== null) {
      setPull({ gesture: start.gesture, at: to });
      return;
    }
    touches.current.set(event.pointerId, to);
    const time = event.timeStamp;
    start.trail = [...start.trail.filter((point) => time - point.time < THROW_MS), { ...to, time }];
    onMove(
      (at) => ({
        ...at,
        x: at.x - (to.x - from.x) / at.scale,
        y: at.y - (to.y - from.y) / at.scale,
      }),
      "held",
    );
  };
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const wasPinch = touches.current.size > 1;
    const wasDown = touches.current.delete(event.pointerId);
    const lastPinch = pinch.current;
    const lastStep = lastPinch?.steps.at(-1);
    if (wasPinch) {
      pinch.current = null;
      const isThrown =
        event.type === "pointerup" &&
        lastStep !== undefined &&
        event.timeStamp - lastStep.time < PAUSE_MS;
      onRelease({ x: 0, y: 0 }, isThrown ? (lastPinch?.zoom ?? null) : null);
    }
    const held = drag.current;
    if (wasDown && touches.current.size === 0 && held !== null && held.gesture === null) {
      const first = held.trail[0];
      const last = held.trail.at(-1);
      const time = first === undefined || last === undefined ? 0 : last.time - first.time;
      const isThrown =
        event.type === "pointerup" &&
        time > 0 &&
        last !== undefined &&
        event.timeStamp - last.time < PAUSE_MS;
      onRelease(
        isThrown && first !== undefined
          ? { x: (first.x - last.x) / time, y: (first.y - last.y) / time }
          : { x: 0, y: 0 },
        null,
      );
    }
    if (pull !== null && event.type === "pointerup") finish(pull.gesture, pointIn(event));
    setPull(null);
  };

  /** The nearest sibling whose middle lies in a direction. */
  const siblingToward = (node: MapNode, x: number, y: number) => {
    if (node.parent === null) return undefined;
    const from = rectOf(scene, node);
    let best: MapNode | undefined;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const sibling of childrenOf(scene, node.parent)) {
      const rect = rectOf(scene, sibling);
      const along = (rect.x - from.x) * x + (rect.y - from.y) * y;
      const across = Math.abs((rect.x - from.x) * y) + Math.abs((rect.y - from.y) * x);
      if (along <= from.height * 0.1) continue;
      const distance = along + across * 2;
      if (distance < bestDistance) {
        best = sibling;
        bestDistance = distance;
      }
    }
    return best;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.altKey) return;
    if (event.metaKey || event.ctrlKey) {
      if (event.key.toLowerCase() !== "z" || event.shiftKey || !onUndo()) return;
      stop(event);
      return;
    }
    if (event.key === "Escape" && pull !== null) {
      drag.current = null;
      setPull(null);
      stop(event);
      return;
    }
    const focus = focusOf(scene, camera, viewport);
    const arrows: Record<string, readonly [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const arrow = arrows[event.key];
    const middle = {
      x: viewport.left + viewport.width / 2,
      y: viewport.top + viewport.height / 2,
    };
    if (arrow !== undefined) {
      const next =
        selected === null || !rects.has(selected.id)
          ? shownChildrenOf(scene, focus)[0]
          : siblingToward(selected, ...arrow);
      if (next !== undefined) onSelect(next);
    } else if (event.key === "Enter") {
      const target = selected ?? shownChildrenOf(scene, focus)[0];
      if (connecting !== null) {
        if (selected !== null) onConnect(connecting, selected);
      } else if (target !== undefined) onEnter(target);
    } else if (event.key === " ") {
      if (selected !== null) onToggleInChat(selected);
    } else if (event.key === "Delete") {
      if (!onRemove()) return;
    } else if (event.key === "Escape" || event.key === "Backspace") {
      if (event.key === "Backspace" && onRemove()) {
        stop(event);
        return;
      }
      // At the outermost level Escape keeps what it does in the chat.
      if (!onLeave()) return;
    } else if (event.key === "+" || event.key === "=") {
      zoom(middle, 1.5, "gentle");
    } else if (event.key === "-") {
      zoom(middle, 1 / 1.5, "gentle");
    } else {
      return;
    }
    stop(event);
  };
  const isRemoved = (node: MapNode) => {
    for (let at: MapNode | null = node; at !== null; at = at.parent) {
      if (marks.get(at.id)?.removal != null) return true;
    }
    return false;
  };
  const moving = pull?.gesture.type === "move" ? pull.gesture.node : null;

  const renderNode = ({
    node,
    rect: exact,
    detail,
    reveal,
    opacity,
    restWidth,
    fullWidth,
  }: VisibleMapNode) => {
    const rect = snapRect(exact, devicePixelRatio);
    const isSelected = selected?.id === node.id;
    const leaf = reveal > 0 && (node.id === whole?.id || isLeaf(scene, node));
    const box = reveal === 0 || (leaf && node.id !== whole?.id) ? rect : clipRect(rect, canvas);
    // Scrolls away with the top of a box that reaches above the canvas.
    const titleTop = rect.y - box.y;
    const layout = cardLayout(exact, restWidth);
    const cardScale = exact.width / layout.width;
    const nameScale = cardScale + (1 - cardScale) * Math.min(1, reveal / TITLE_SETTLES_BY);
    const titleHeight = TITLE_HEIGHT * nameScale;
    const fullLayoutWidth = Math.round(fullWidth);
    // The editor measures itself on screen, so it can only be drawn at its own size.
    const isAtRest = node.id === whole?.id || Math.abs(exact.width / fullLayoutWidth - 1) < 0.002;
    const leafScale = isAtRest ? 1 : exact.width / fullLayoutWidth;
    const leafTop = Math.max(0, titleTop + titleHeight);
    const leafHeight = Math.max(0, (box.height - 2 - leafTop) / leafScale);
    const changed = changedIn(node);
    const mark = marks.get(node.id);
    // An open box leaves the threads about its insides to the boxes in it.
    const [thread, ...otherThreads] =
      (detail === "open" && !leaf ? threads.at : threads.within).get(node.id) ?? [];
    const showsFacts = detail === "open" || layout.height >= ROOM_FOR_FACTS;
    const isPlanned = node.kind === "planned" || mark?.move != null;
    const isRemoval = isRemoved(node);
    const isTinted = inChat.has(node.id) || (node.kind === "planned" && detail !== "open");
    return (
      <div
        key={node.id}
        id={`map-${node.id}`}
        data-map-node={node.id}
        role="treeitem"
        aria-level={node.depth + 1}
        aria-selected={isSelected}
        aria-expanded={leaf ? undefined : detail === "open"}
        aria-label={mapNodeName(node, m)}
        className={cn(
          "group/node absolute top-0 left-0 overflow-hidden rounded-lg border border-border bg-(--map-box) text-card-foreground shadow-xs contain-strict transition-[border-color,box-shadow] duration-150 motion-reduce:transition-none",
          detail !== "open" &&
            "cursor-pointer hover:border-ring/60 hover:shadow-md active:shadow-xs",
          // Pieces come once their file has been read, whatever the zoom is by then.
          node.kind === "code" && "transition-opacity starting:opacity-0",
          opacity < 0.5 && "pointer-events-none",
          inChat.has(node.id) && "border-primary/70",
          isPlanned && "border-dashed border-primary/70",
          isRemoval && "border-dashed border-destructive/60 opacity-50",
          moving !== null && isInside(node, moving) && "opacity-40",
          isSelected && "border-primary ring-1 ring-primary",
          drop?.node === node && "border-primary ring-2 ring-primary/50",
          connecting !== null && detail === "card" && "cursor-crosshair",
        )}
        style={{
          transform: `translate(${box.x}px, ${box.y}px)`,
          width: box.width,
          height: box.height,
          ...(opacity < 1 ? { opacity } : {}),
          ...({
            "--map-reveal": reveal,
            "--map-scale": cardScale,
            "--map-name-scale": nameScale / cardScale,
            "--map-box": isTinted
              ? "color-mix(in oklab, var(--primary) 6%, var(--card))"
              : "var(--card)",
          } as CSSProperties),
        }}
      >
        {reveal > 0 && !leaf ? (
          <span
            aria-hidden
            className="absolute inset-0 bg-background"
            style={{ opacity: "var(--map-reveal)" }}
          />
        ) : null}
        {reveal < 1 || titleTop > -TITLE_HEIGHT ? (
          <div
            className={cn(
              "absolute inset-0 flex items-start gap-2 pt-2 pr-2 pl-3",
              leaf && detail === "open" && "border-b",
            )}
            style={{
              top: titleTop,
              ...(leaf && detail === "open" ? { maxHeight: titleHeight } : {}),
            }}
          >
            <MapCard
              node={node}
              mark={mark}
              inChat={inChat.has(node.id)}
              planned={plannedIn.get(node.id) ?? 0}
              changed={changed}
              threads={
                thread !== undefined && showsFacts ? (
                  <MapThreadChip
                    environmentId={environmentId}
                    thread={thread}
                    more={otherThreads.length}
                    onOpen={onOpenThread}
                  />
                ) : null
              }
              theme={theme}
              width={layout.width}
              height={layout.height}
              fullWidth={fullLayoutWidth}
              opening={reveal > 0}
              open={reveal === 1}
              isTold={leaf && isToldInWords(scene, node)}
              contents={scene.contents.get(node.path ?? "")}
            />
            {detail === "open" ? (
              <span
                className="relative -mt-1 flex shrink-0 gap-1"
                style={{ opacity: "var(--map-reveal)" }}
              >
                {renderActions(node)}
              </span>
            ) : null}
          </div>
        ) : null}
        {thread !== undefined && !showsFacts ? (
          <MapThreadDot environmentId={environmentId} thread={thread} />
        ) : null}
        {leaf ? (
          <div
            className="absolute left-0 flex origin-top-left flex-col"
            style={{
              top: leafTop,
              // Laid out for the size it is read at, and drawn smaller until then.
              width: (isAtRest ? Math.max(fullLayoutWidth, rect.width) : fullLayoutWidth) - 2,
              height: leafHeight,
              ...(isAtRest ? {} : { transform: `scale(${leafScale})` }),
              opacity: insideOpacity(reveal),
            }}
          >
            {renderLeaf(node, leafHeight, isAtRest)}
          </div>
        ) : null}
        {detail === "card" && !locked && !isRemoval && canSketch(node) && rect.height >= 44 ? (
          <span
            aria-hidden
            data-map-handle
            className={cn(
              "absolute end-0 top-1/2 flex h-10 w-6 -translate-y-1/2 cursor-crosshair touch-none items-center justify-center",
              !isSelected && "opacity-0 group-hover/node:opacity-100",
            )}
          >
            <span className="size-2.5 rounded-full border-2 border-primary bg-background hover:bg-primary" />
          </span>
        ) : null}
      </div>
    );
  };

  const hiddenLinks = new Set(planned.map(linkKey));
  const labelled = existingLinks.flatMap((link): ReadonlyArray<SketchedLink> => {
    const key = linkKey(link);
    const isAsked =
      link.from.id === selected?.id ||
      link.to.id === selected?.id ||
      (selectedLink !== null && key === linkKey(selectedLink));
    return isAsked && !hiddenLinks.has(key) ? [{ ...link, edit: null }] : [];
  });
  const pulledLine = (() => {
    if (pull === null || pull.gesture.type === "move") return null;
    const { gesture, at } = pull;
    const pointer: MapRect = { ...at, width: 0, height: 0 };
    const loose = (drop?.type === "onto" ? rects.get(drop.node.id) : undefined) ?? pointer;
    const fixed =
      gesture.type === "connect"
        ? gesture.node
        : gesture.end === "to"
          ? gesture.link.from
          : gesture.link.to;
    const fixedRect = rects.get(fixed.id);
    if (fixedRect === undefined) return null;
    return gesture.type === "reconnect" && gesture.end === "from"
      ? { from: loose, to: fixedRect }
      : { from: fixedRect, to: loose };
  })();

  return (
    <div
      ref={surface}
      role="tree"
      aria-label={gt`Codebase map`}
      aria-activedescendant={
        selected !== null && rects.has(selected.id) ? `map-${selected.id}` : undefined
      }
      tabIndex={0}
      // Named here so the composer leaves these keys to the map.
      aria-keyshortcuts="+ - = Shift++ Space"
      className="absolute inset-0 touch-none overflow-hidden outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onClick={(event) => {
        const wasDrag = drag.current?.moved === true;
        drag.current = null;
        if (wasDrag || isTypingTarget(event.nativeEvent)) return;
        if (whole !== null && !isInEditor(event.target)) {
          // Selecting text past the editor's edge ends in a click out here.
          if (pressedInEditor.current) return;
          onEndEdit();
        }
        const key = (event.target as Element).closest<SVGElement>("[data-map-link]")?.dataset[
          "mapLink"
        ];
        const link =
          key === undefined
            ? undefined
            : (planned.find((entry) => linkKey(entry) === key) ??
              existingLinks.find((entry) => linkKey(entry) === key));
        const node = nodeOf(event.target);
        if (connecting !== null) {
          if (node !== undefined) onConnect(connecting, node);
        } else if (link !== undefined) {
          onSelectLink({ ...link, edit: "edit" in link ? link.edit : null });
        } else if (node === undefined) {
          onSelect(null);
        } else if ((event.target as Element).closest("[data-map-scroll]")) {
          onSelect(node);
        } else if (event.detail <= 1) onPick(node);
      }}
      onDoubleClick={(event) => {
        if (isTypingTarget(event.nativeEvent)) return;
        const node = nodeOf(event.target);
        if (node !== undefined) onOpen(node);
      }}
      onKeyDown={onKeyDown}
    >
      {drawn.map((entry) => {
        const links = linksOf(entry);
        return [
          renderNode(entry),
          links.length > 0 ? (
            <MapLinks
              key={`links:${entry.node.id}`}
              links={links}
              rects={rects}
              activeId={selected?.id ?? null}
              selectedKey={selectedLink === null ? null : linkKey(selectedLink)}
              hidden={hiddenLinks}
              opacity={entry.opacity * insideOpacity(entry.reveal)}
            />
          ) : null,
        ];
      })}
      <MapSketchLayer
        planned={planned}
        labelled={labelled}
        selected={selectedLink}
        rects={rects}
        cards={drawn.flatMap(({ rect, detail }) => (detail === "card" ? [rect] : []))}
        locked={locked}
        pulled={pulledLine}
      />
      {pull !== null ? (
        <span
          className="pointer-events-none absolute top-0 left-0 flex max-w-72 items-center gap-1.5 rounded-lg border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md transition-[transform,opacity] duration-100 ease-out motion-reduce:transition-none starting:opacity-0"
          style={{ transform: `translate(${pull.at.x + 14}px, ${pull.at.y + 14}px)` }}
        >
          {moving !== null ? <MapNodeIcon node={moving} theme={theme} /> : null}
          <span dir="auto" className="min-w-0 truncate">
            {drop === null ? (
              moving !== null ? (
                mapNodeName(moving, m)
              ) : (
                <T>Let go on a box to connect it</T>
              )
            ) : drop.type === "into" ? (
              <T>
                Move into <Var>{mapNodeName(drop.node, m)}</Var>
              </T>
            ) : drop.type === "new" ? (
              <T>
                New part in <Var>{mapNodeName(drop.node, m)}</Var>
              </T>
            ) : (
              <T>
                Connect to <Var>{mapNodeName(drop.node, m)}</Var>
              </T>
            )}
          </span>
        </span>
      ) : null}
    </div>
  );
}
