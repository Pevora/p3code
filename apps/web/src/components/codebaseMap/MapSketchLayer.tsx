import {
  isInside,
  linkKey,
  type MapNode,
  type MapRect,
  type SketchedLink,
} from "@t3tools/client-runtime/codebase-map";
import { useId } from "react";

import { cn } from "~/lib/utils";

import { LinkArrow, LinkPath, linkShape } from "./MapLinks";

const LABEL_HEIGHT = 20;
/** Close to what the words take up, without measuring them on every frame of a zoom. */
const labelWidth = (text: string) => Math.min(144, text.length * 6 + 14);

const wordsOf = ({ labels }: SketchedLink) =>
  labels.length === 1 ? (labels[0] ?? "") : `${labels[0]} +${labels.length - 1}`;

const overlaps = (a: MapRect, b: MapRect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The box on screen a node is, or is somewhere inside of. */
function shownAt(node: MapNode, rects: ReadonlyMap<string, MapRect>): MapNode | null {
  for (let at: MapNode | null = node; at !== null; at = at.parent) {
    if (rects.has(at.id)) return at;
  }
  return null;
}

/** Drawn over the boxes: planned connections, words on the ones in question, and grips to move them. */
export function MapSketchLayer({
  planned,
  labelled,
  selected,
  rects,
  cards,
  locked,
  pulled,
}: {
  planned: ReadonlyArray<SketchedLink>;
  /** Existing connections to put their words on. */
  labelled: ReadonlyArray<SketchedLink>;
  selected: SketchedLink | null;
  rects: ReadonlyMap<string, MapRect>;
  /** Boxes with words of their own, which other words should not cover. */
  cards: ReadonlyArray<MapRect>;
  locked: boolean;
  /** The connection being drawn, from box to pointer or the other way round. */
  pulled: { readonly from: MapRect; readonly to: MapRect } | null;
}) {
  const arrow = useId();
  const place = (link: SketchedLink) => {
    const from = shownAt(link.from, rects);
    const to = shownAt(link.to, rects);
    if (from === null || to === null || isInside(from, to) || isInside(to, from)) return [];
    const fromRect = rects.get(from.id);
    const toRect = rects.get(to.id);
    if (fromRect === undefined || toRect === undefined) return [];
    return [{ link, shape: linkShape(fromRect, toRect) }];
  };
  const drawn = planned.flatMap(place);
  const grips = selected === null || locked ? [] : place(selected);
  const taken: Array<MapRect> = [];
  const isAsked = (link: SketchedLink) => selected !== null && linkKey(link) === linkKey(selected);
  const spoken = [...drawn, ...labelled.flatMap(place)]
    .filter(({ link }) => link.labels.length > 0)
    .toSorted((left, right) => Number(isAsked(right.link)) - Number(isAsked(left.link)))
    .flatMap(({ link, shape }) => {
      const words = wordsOf(link);
      const x = (shape.start.x + shape.end.x) / 2;
      const y = (shape.start.y + shape.end.y) / 2;
      const width = labelWidth(words);
      const box = { x: x - width / 2, y: y - LABEL_HEIGHT / 2, width, height: LABEL_HEIGHT };
      const isCovering = cards.some((card) => overlaps(box, card));
      if (taken.some((other) => overlaps(box, other))) return [];
      if (isCovering && link.edit === null && !isAsked(link)) return [];
      taken.push(box);
      return [{ link, words, x, y }];
    });
  const pull = pulled === null ? null : linkShape(pulled.from, pulled.to);
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <svg className="absolute inset-0 size-full">
        <LinkArrow id={arrow} />
        {drawn.map(({ link, shape }) => (
          <LinkPath
            key={link.edit?.id}
            link={link}
            shape={shape}
            arrow={arrow}
            width={selected?.edit?.id === link.edit?.id ? 2.75 : 2}
            dashed
            className={
              link.edit?.type === "disconnect" ? "stroke-destructive opacity-70" : "stroke-primary"
            }
          />
        ))}
        {pull !== null ? (
          <path
            d={pull.path}
            fill="none"
            markerEnd={`url(#${arrow})`}
            strokeWidth={2}
            className="stroke-primary"
          />
        ) : null}
      </svg>
      {spoken.map(({ link, words, x, y }) => (
        <span
          key={linkKey(link)}
          dir="auto"
          className={cn(
            "absolute top-0 left-0 max-w-36 truncate rounded-full border bg-popover px-1.5 py-px text-2xs text-popover-foreground shadow-xs",
            link.edit?.type === "disconnect" && "line-through opacity-70",
          )}
          style={{
            transform: `translate(${x}px, ${y}px) translate(-50%, -50%)`,
          }}
        >
          {words}
        </span>
      ))}
      {grips.flatMap(({ shape }) =>
        (["from", "to"] as const).map((end) => {
          const point = end === "from" ? shape.start : shape.end;
          return (
            <span
              key={end}
              aria-hidden
              data-map-grip={end}
              className="pointer-events-auto absolute top-0 left-0 flex size-6 cursor-grab touch-none items-center justify-center"
              style={{ transform: `translate(${point.x - 12}px, ${point.y - 12}px)` }}
            >
              <span className="size-3 rounded-full border-2 border-primary bg-background" />
            </span>
          );
        }),
      )}
    </div>
  );
}
