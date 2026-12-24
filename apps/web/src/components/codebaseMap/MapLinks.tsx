import {
  linkKey,
  type MapLink,
  type MapRect,
  type SketchedLink,
} from "@t3tools/client-runtime/codebase-map";
import { useMessages } from "gt-react";
import { useId } from "react";

import { cn } from "~/lib/utils";

import { mapNodeName } from "./mapNodePresentation";

const MOST_LINKS = 14;
const HIT_WIDTH = 14;

interface LinkShape {
  readonly path: string;
  readonly start: { readonly x: number; readonly y: number };
  readonly end: { readonly x: number; readonly y: number };
}

/** Runs from the user to what it uses, leaving each card by the side that faces the other. */
export function linkShape(from: MapRect, to: MapRect): LinkShape {
  const middle = (rect: MapRect) => ({
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
  });
  const a = middle(from);
  const b = middle(to);
  if (from.x + from.width <= to.x || to.x + to.width <= from.x) {
    const forward = from.x < to.x ? 1 : -1;
    const start = { x: a.x + (from.width / 2) * forward, y: a.y };
    const end = { x: b.x - (to.width / 2 + 3) * forward, y: b.y };
    const bend = Math.max(12, Math.abs(end.x - start.x) / 2) * forward;
    return {
      path: `M${start.x} ${start.y}C${start.x + bend} ${start.y} ${end.x - bend} ${end.y} ${end.x} ${end.y}`,
      start,
      end,
    };
  }
  const down = from.y < to.y ? 1 : -1;
  const start = { x: a.x, y: a.y + (from.height / 2) * down };
  const end = { x: b.x, y: b.y - (to.height / 2 + 3) * down };
  const bend = Math.max(8, Math.abs(end.y - start.y) / 2) * down;
  return {
    path: `M${start.x} ${start.y}C${start.x} ${start.y + bend} ${end.x} ${end.y - bend} ${end.x} ${end.y}`,
    start,
    end,
  };
}

export function LinkArrow({ id }: { id: string }) {
  return (
    <defs>
      <marker
        id={id}
        viewBox="0 0 6 6"
        refX="5"
        refY="3"
        markerWidth="6"
        markerHeight="6"
        orient="auto"
        markerUnits="userSpaceOnUse"
      >
        <path d="M0 0L6 3L0 6Z" fill="context-stroke" />
      </marker>
    </defs>
  );
}

/** The arrow, and a wider unseen one around it that a pointer can hit. */
export function LinkPath({
  link,
  shape,
  arrow,
  width,
  className,
  dashed = false,
}: {
  link: Pick<SketchedLink, "from" | "to" | "labels">;
  shape: LinkShape;
  arrow: string;
  width: number;
  className: string;
  dashed?: boolean;
}) {
  const m = useMessages();
  return (
    <g data-map-link={linkKey(link)} className="group/link cursor-pointer">
      <title>
        {[mapNodeName(link.from, m), link.labels.join(", ") || "→", mapNodeName(link.to, m)].join(
          " ",
        )}
      </title>
      <path
        d={shape.path}
        fill="none"
        stroke="transparent"
        strokeWidth={HIT_WIDTH}
        pointerEvents="stroke"
      />
      <path
        d={shape.path}
        fill="none"
        markerEnd={`url(#${arrow})`}
        strokeWidth={width}
        strokeDasharray={dashed ? "5 4" : undefined}
        className={cn(className, "group-hover/link:stroke-primary")}
      />
    </g>
  );
}

/** The connections between the boxes in one container. */
export function MapLinks({
  links,
  rects,
  activeId,
  selectedKey,
  hidden,
  opacity,
}: {
  links: ReadonlyArray<MapLink>;
  rects: ReadonlyMap<string, MapRect>;
  activeId: string | null;
  selectedKey: string | null;
  /** Keys of links that are drawn elsewhere. */
  hidden: ReadonlySet<string>;
  opacity: number;
}) {
  const arrow = useId();
  // Imports say little next to connections somebody described, and would bury them.
  const isDescribed = links[0] !== undefined && links[0].labels.length > 0;
  const isActive = (link: MapLink) =>
    link.from.id === activeId || link.to.id === activeId || linkKey(link) === selectedKey;
  const active = links.filter(isActive);
  const usual = isDescribed
    ? links.filter(({ labels }) => labels.length > 0)
    : links.slice(0, MOST_LINKS);
  const shown = [...usual.filter((link) => !active.includes(link)), ...active].filter(
    (link) => !hidden.has(linkKey(link)),
  );
  return (
    <svg className="pointer-events-none absolute inset-0 size-full" style={{ opacity }}>
      <LinkArrow id={arrow} />
      {shown.map((link) => {
        const from = rects.get(link.from.id);
        const to = rects.get(link.to.id);
        if (from === undefined || to === undefined) return null;
        return (
          <LinkPath
            key={linkKey(link)}
            link={link}
            shape={linkShape(from, to)}
            arrow={arrow}
            width={
              linkKey(link) === selectedKey
                ? 2.5
                : active.includes(link)
                  ? 1.75
                  : Math.min(2, 0.75 + Math.log10(link.weight) / 2)
            }
            className={
              active.includes(link)
                ? "stroke-primary"
                : active.length > 0
                  ? "stroke-muted-foreground/15"
                  : link.labels.length > 0
                    ? "stroke-muted-foreground/55"
                    : "stroke-muted-foreground/35"
            }
          />
        );
      })}
    </svg>
  );
}
