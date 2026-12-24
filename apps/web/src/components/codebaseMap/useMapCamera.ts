import {
  clampCamera,
  fitRect,
  coastCamera,
  interpolateCamera,
  isSameView,
  type MapCamera,
  type MapRect,
  type MapVelocity,
  type MapViewport,
  ROOT_RECT,
  resistScroll,
  slowZoom,
  stretchCamera,
  unstretchCamera,
} from "@t3tools/client-runtime/codebase-map";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useOwnerWindow } from "~/lib/ownerWindow";

/** How a move is shown: under the hand that makes it, or catching up with it. */
export type MapPace = "held" | "loose" | "smooth" | "gentle";

/** How quickly the view catches up with a wheel's notches and with buttons, which are jumps. */
const CATCH_UP_MS = { held: 0, loose: 0, smooth: 95, gentle: 120 } satisfies Record<
  MapPace,
  number
>;
const AT_REST: MapVelocity = { x: 0, y: 0 };
const SLOWEST_COAST = 0.02;
const FASTEST_COAST = 5;

/** A zoom that goes on by itself once the fingers making it are gone. */
export interface MapZoomThrow {
  /** The logarithm of the scale, per millisecond. */
  readonly speed: number;
  readonly by: (factor: number) => (from: MapCamera) => MapCamera;
}

interface Motion {
  pulled: MapCamera;
  velocity: MapVelocity;
  pace: MapPace;
  zoom: MapZoomThrow | null;
  /** When the zoom takes over, unless more input comes first. */
  zoomsFrom: number;
}

const SLOWEST_ZOOM = 0.00005;
const FASTEST_ZOOM = 0.008;
/** Below this, pressing the map is a click and not a catch. */
const CATCHABLE_ZOOM = 0.0005;
/** Nothing says that a trackpad pinch ended, only that no more of it comes. */
const PINCH_ENDS_AFTER_MS = 32;

const limitZoom = (zoom: MapZoomThrow | null): MapZoomThrow | null =>
  zoom === null || Math.abs(zoom.speed) < SLOWEST_ZOOM
    ? null
    : { ...zoom, speed: Math.max(-FASTEST_ZOOM, Math.min(FASTEST_ZOOM, zoom.speed)) };

const FLIGHT_FREQUENCY = 0.019;
/** Just below 1, so a flight goes past its end by about a hundredth before it settles. */
const FLIGHT_DAMPING = 0.8;
const FLIGHT_SETTLES_AT = 7.5;

/** Progress of a spring let go at 0 and at rest at 1. */
function spring(phase: number): number {
  const swing = Math.sqrt(1 - FLIGHT_DAMPING ** 2);
  return (
    1 -
    Math.exp(-FLIGHT_DAMPING * phase) *
      (Math.cos(swing * phase) + (FLIGHT_DAMPING / swing) * Math.sin(swing * phase))
  );
}

/** Flights between far apart places rise first, or the map would blur past. */
function stopover(from: MapCamera, to: MapCamera, viewport: MapViewport): MapCamera | null {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const nearest = Math.min(from.scale, to.scale);
  if (distance * nearest < viewport.width * 0.75) return null;
  const overview = fitRect(
    {
      x: Math.min(from.x, to.x) - distance * 0.25,
      y: Math.min(from.y, to.y) - distance * 0.25,
      width: Math.abs(to.x - from.x) + distance * 0.5,
      height: Math.abs(to.y - from.y) + distance * 0.5,
    },
    viewport,
  );
  return { ...overview, scale: Math.min(overview.scale, nearest) };
}

export function useMapCamera(initial: MapCamera | null) {
  const view = useOwnerWindow();
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  // Null shows the whole app, at whatever size the canvas turns out to be.
  const [camera, setCamera] = useState(initial);
  const frame = useRef<number | null>(null);
  const motion = useRef<Motion | null>(null);

  const stop = useStableCallback(() => {
    if (frame.current !== null) view.cancelAnimationFrame(frame.current);
    frame.current = null;
    motion.current = null;
  });
  const readCamera = useStableCallback(() => camera);
  const start = useStableCallback((first: Motion, viewport: MapViewport) => {
    stop();
    motion.current = first;
    let shown = camera;
    let last = view.performance.now();
    const step = (now: number) => {
      frame.current = null;
      const current = motion.current;
      // The map was laid out again under the motion, so its target means another place now.
      if (current === null || readCamera() !== shown) {
        motion.current = null;
        return;
      }
      const elapsed = Math.min(50, Math.max(4, now - last));
      last = now;
      if (reducedMotion) {
        current.pulled = clampCamera(current.pulled, viewport);
        current.velocity = AT_REST;
        current.zoom = null;
      } else if (current.pace !== "held") {
        const coasted = coastCamera(current.pulled, current.velocity, viewport, elapsed);
        current.pulled = coasted.camera;
        current.velocity = coasted.velocity;
        if (current.zoom !== null && now >= current.zoomsFrom) {
          const { speed, by } = current.zoom;
          current.pulled = by(Math.exp(speed * elapsed))(current.pulled);
          current.zoom = limitZoom({
            by,
            speed: slowZoom(speed, current.pulled, viewport, elapsed),
          });
        }
      }
      const from = shown ?? fitRect(ROOT_RECT, viewport);
      const inside = clampCamera(current.pulled, viewport);
      const isSettled =
        current.pace === "held" ||
        (current.zoom === null &&
          Math.hypot(current.velocity.x, current.velocity.y) < SLOWEST_COAST &&
          isSameView(current.pulled, inside));
      const goal =
        isSettled && current.pace !== "held" ? inside : stretchCamera(current.pulled, viewport);
      const catchUp = reducedMotion ? 0 : CATCH_UP_MS[current.pace];
      const isThere = catchUp === 0 || isSameView(goal, from);
      const next = isThere ? goal : interpolateCamera(from, goal, 1 - Math.exp(-elapsed / catchUp));
      shown = next;
      if (isThere && isSettled) motion.current = null;
      else frame.current = view.requestAnimationFrame(step);
      flushSync(() => setCamera(next));
    };
    frame.current = view.requestAnimationFrame(step);
  });
  /** Input arrives faster than frames do, so it adds up here and is drawn once per frame. */
  const move = useStableCallback(
    (
      change: (from: MapCamera) => MapCamera,
      viewport: MapViewport,
      pace: MapPace,
      zoom: MapZoomThrow | null = null,
    ) => {
      const from =
        motion.current?.pulled ?? unstretchCamera(camera ?? fitRect(ROOT_RECT, viewport), viewport);
      const to = change(from);
      const next: Motion = {
        pulled: pace === "loose" ? resistScroll(from, to, viewport) : to,
        velocity: AT_REST,
        pace,
        zoom: limitZoom(zoom),
        zoomsFrom: view.performance.now() + PINCH_ENDS_AFTER_MS,
      };
      if (motion.current === null) start(next, viewport);
      else motion.current = next;
    },
  );
  /** Stops a map that is still coasting, and says whether it was. */
  const grab = useStableCallback(() => {
    const current = motion.current;
    if (current === null) return false;
    if (
      Math.hypot(current.velocity.x, current.velocity.y) < SLOWEST_COAST &&
      Math.abs(current.zoom?.speed ?? 0) < CATCHABLE_ZOOM
    ) {
      return false;
    }
    stop();
    return true;
  });
  /** Lets go of the map, which keeps the speed it had. */
  const release = useStableCallback(
    (velocity: MapVelocity, viewport: MapViewport, thrown: MapZoomThrow | null = null) => {
      const isFlying = frame.current !== null && motion.current === null;
      const isMovingAlready = motion.current !== null && motion.current.pace !== "held";
      if (isFlying || isMovingAlready) return;
      const speed = Math.hypot(velocity.x, velocity.y);
      const pulled =
        motion.current?.pulled ?? (camera === null ? null : unstretchCamera(camera, viewport));
      if (pulled === null) return;
      const zoom = limitZoom(thrown);
      const isStill = speed < SLOWEST_COAST && zoom === null;
      if (isStill && isSameView(pulled, clampCamera(pulled, viewport))) return;
      const share = Math.min(1, FASTEST_COAST / Math.max(speed, SLOWEST_COAST));
      start(
        {
          pulled,
          velocity: { x: velocity.x * share, y: velocity.y * share },
          pace: "loose",
          zoom,
          zoomsFrom: 0,
        },
        viewport,
      );
    },
  );
  const fly = useStableCallback((target: MapRect, viewport: MapViewport) => {
    const to = target === ROOT_RECT ? null : clampCamera(fitRect(target, viewport), viewport);
    const from = camera ?? fitRect(ROOT_RECT, viewport);
    const end = to ?? fitRect(ROOT_RECT, viewport);
    stop();
    if (reducedMotion) {
      setCamera(to);
      return;
    }
    const via = stopover(from, end, viewport);
    const frequency = via === null ? FLIGHT_FREQUENCY : FLIGHT_FREQUENCY / 1.6;
    const startedAt = view.performance.now();
    const step = (now: number) => {
      const phase = Math.max(0, now - startedAt) * frequency;
      const progress = spring(phase);
      if (phase * FLIGHT_DAMPING >= FLIGHT_SETTLES_AT) {
        frame.current = null;
        setCamera(to);
        return;
      }
      setCamera(
        via === null
          ? interpolateCamera(from, end, progress)
          : progress < 0.5
            ? interpolateCamera(from, via, progress * 2)
            : interpolateCamera(via, end, progress * 2 - 1),
      );
      frame.current = view.requestAnimationFrame(step);
    };
    frame.current = view.requestAnimationFrame(step);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels the animation frame of a flight the map closed on
  useEffect(() => stop, [stop]);

  /** `place` moves the view without ending a flight, and may be called while rendering. */
  return { camera, move, grab, release, fly, place: setCamera };
}
