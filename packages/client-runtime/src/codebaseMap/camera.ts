import { type MapRect, ROOT_RECT } from "./layout.ts";

/** The map point at the middle of the view, and how many pixels one map unit takes. */
export interface MapCamera {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/** The part of the canvas nothing floats over, in canvas pixels. */
export interface MapViewport {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

const FIT_MARGIN = 0.94;

export function toScreen(rect: MapRect, camera: MapCamera, viewport: MapViewport): MapRect {
  return {
    x: (rect.x - camera.x) * camera.scale + viewport.left + viewport.width / 2,
    y: (rect.y - camera.y) * camera.scale + viewport.top + viewport.height / 2,
    width: rect.width * camera.scale,
    height: rect.height * camera.scale,
  };
}

export function toMap(
  point: { readonly x: number; readonly y: number },
  camera: MapCamera,
  viewport: MapViewport,
) {
  return {
    x: (point.x - viewport.left - viewport.width / 2) / camera.scale + camera.x,
    y: (point.y - viewport.top - viewport.height / 2) / camera.scale + camera.y,
  };
}

export function fitRect(rect: MapRect, viewport: MapViewport): MapCamera {
  return {
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
    scale: Math.max(
      Number.MIN_VALUE,
      Math.min(viewport.width / rect.width, viewport.height / rect.height) * FIT_MARGIN,
    ),
  };
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

const furthestScale = (viewport: MapViewport) => fitRect(ROOT_RECT, viewport).scale * 0.85;

/** Keeps the map in reach: never further out than the whole app, nor off its edge. */
export function clampCamera(camera: MapCamera, viewport: MapViewport): MapCamera {
  const furthest = furthestScale(viewport);
  return {
    x: clamp(camera.x, ROOT_RECT.x, ROOT_RECT.x + ROOT_RECT.width),
    y: clamp(camera.y, ROOT_RECT.y, ROOT_RECT.y + ROOT_RECT.height),
    scale: Math.max(furthest, camera.scale),
  };
}

/** How far the map gives past its edge, in pixels, and past its smallest size, as a logarithm. */
const EDGE_GIVE = 110;
const ZOOM_GIVE = 0.22;

const soften = (excess: number, give: number) => (excess * give) / (Math.abs(excess) + give);
const harden = (shown: number, give: number) => {
  const reached = Math.min(Math.abs(shown), give * 0.95);
  return (Math.sign(shown) * reached * give) / (give - reached);
};

function bendPastEdge(
  camera: MapCamera,
  viewport: MapViewport,
  bend: (excess: number, give: number) => number,
  shownScale: (bent: number) => number,
): MapCamera {
  const inside = clampCamera(camera, viewport);
  const scale = inside.scale * Math.exp(bend(Math.log(camera.scale / inside.scale), ZOOM_GIVE));
  const give = EDGE_GIVE / shownScale(scale);
  return {
    x: inside.x + bend(camera.x - inside.x, give),
    y: inside.y + bend(camera.y - inside.y, give),
    scale,
  };
}

/** What a view pulled past the edge shows: the further it is pulled, the less it gives. */
export const stretchCamera = (pulled: MapCamera, viewport: MapViewport): MapCamera =>
  bendPastEdge(pulled, viewport, soften, (bent) => bent);

/** Where a view was pulled to for it to show this. Undoes `stretchCamera`. */
export const unstretchCamera = (shown: MapCamera, viewport: MapViewport): MapCamera =>
  bendPastEdge(shown, viewport, harden, () => shown.scale);

const COAST_MS = 325;
const COAST_PAST_EDGE_MS = 25;
const RETURN_MS = 40;
const ZOOM_COAST_MS = 170;
/** Share of a scroll that counts past the edge. */
const SCROLL_PAST_EDGE = 0.2;

/**
 * Takes most of the strength out of a scroll past the edge. A trackpad goes on scrolling for a
 * second after the fingers leave it, which would hold the map out there for as long.
 */
export function resistScroll(from: MapCamera, to: MapCamera, viewport: MapViewport): MapCamera {
  const before = clampCamera(from, viewport);
  const after = clampCamera(to, viewport);
  const resist = (was: number, is: number) =>
    is * was >= 0 && Math.abs(is) > Math.abs(was) ? was + (is - was) * SCROLL_PAST_EDGE : is;
  return {
    x: after.x + resist(from.x - before.x, to.x - after.x),
    y: after.y + resist(from.y - before.y, to.y - after.y),
    scale: to.scale,
  };
}

/** What is left of a zoom's speed after a moment that nobody keeps it going. */
export const slowZoom = (
  speed: number,
  camera: MapCamera,
  viewport: MapViewport,
  elapsed: number,
): number =>
  speed *
  Math.exp(
    -elapsed / (camera.scale < furthestScale(viewport) ? COAST_PAST_EDGE_MS : ZOOM_COAST_MS),
  );

/** In pixels per millisecond. */
export interface MapVelocity {
  readonly x: number;
  readonly y: number;
}

/** A moment of a view nobody holds: it slows down by friction, and returns from past the edge. */
export function coastCamera(
  pulled: MapCamera,
  velocity: MapVelocity,
  viewport: MapViewport,
  elapsed: number,
): { readonly camera: MapCamera; readonly velocity: MapVelocity } {
  const moved = {
    x: pulled.x + (velocity.x * elapsed) / pulled.scale,
    y: pulled.y + (velocity.y * elapsed) / pulled.scale,
    scale: pulled.scale,
  };
  const inside = clampCamera(moved, viewport);
  const left = Math.exp(-elapsed / RETURN_MS);
  const slow = (speed: number, isPast: boolean) =>
    speed * Math.exp(-elapsed / (isPast ? COAST_PAST_EDGE_MS : COAST_MS));
  return {
    camera: {
      x: inside.x + (moved.x - inside.x) * left,
      y: inside.y + (moved.y - inside.y) * left,
      scale: inside.scale * (moved.scale / inside.scale) ** left,
    },
    velocity: {
      x: slow(velocity.x, moved.x !== inside.x),
      y: slow(velocity.y, moved.y !== inside.y),
    },
  };
}

/** Whether two views look the same. */
export const isSameView = (a: MapCamera, b: MapCamera): boolean =>
  Math.abs(Math.log(a.scale / b.scale)) < 0.001 && Math.hypot(a.x - b.x, a.y - b.y) * a.scale < 0.5;

/** Zooms by `factor` with the map point under `point` staying where it is. */
export function zoomAt(
  camera: MapCamera,
  viewport: MapViewport,
  point: { readonly x: number; readonly y: number },
  factor: number,
): MapCamera {
  // Past the smallest size only the scale gives, or the map would wander off on its way back.
  const furthest = furthestScale(viewport);
  const from = { ...camera, scale: Math.max(furthest, camera.scale) };
  const anchor = toMap(point, from, viewport);
  const scale = camera.scale * factor;
  const ratio = from.scale / Math.max(furthest, scale);
  return {
    x: anchor.x + (camera.x - anchor.x) * ratio,
    y: anchor.y + (camera.y - anchor.y) * ratio,
    scale,
  };
}

/**
 * A straight zoom from one view to the other: both keep one fixed point, so nothing swings.
 * Progress past 1 overshoots along the same line.
 */
export function interpolateCamera(from: MapCamera, to: MapCamera, progress: number): MapCamera {
  if (progress <= 0) return from;
  if (progress === 1) return to;
  const scale = from.scale * (to.scale / from.scale) ** progress;
  const span = 1 / to.scale - 1 / from.scale;
  // Views at about the same zoom slide instead.
  const share =
    Math.abs(Math.log(to.scale / from.scale)) < 0.02
      ? progress
      : (1 / scale - 1 / from.scale) / span;
  return {
    x: from.x + (to.x - from.x) * share,
    y: from.y + (to.y - from.y) * share,
    scale,
  };
}

/** The same view of a node after the map around it was laid out again. */
export function followRect(camera: MapCamera, from: MapRect, to: MapRect): MapCamera {
  const ratio = to.width / from.width;
  return {
    x: to.x + (camera.x - from.x) * ratio,
    y: to.y + ((camera.y - from.y) / from.height) * to.height,
    scale: camera.scale / ratio,
  };
}
