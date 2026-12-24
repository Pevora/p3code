import {
  ABOUT_LINE_HEIGHT,
  aboutLinesIn,
  aboutNode,
  CARD_PADDING,
  FACTS_HEIGHT,
  fileCount,
  ICON_SPACE,
  type MapMark,
  type MapNode,
  NARROWEST_LAYOUT,
  ROOM_FOR_FACTS,
} from "@t3tools/client-runtime/codebase-map";
import { part, plural, T, useGT, useMessages } from "gt-react";
import type { CSSProperties, ReactNode } from "react";

import { Badge } from "~/components/ui/badge";
import { cn } from "~/lib/utils";

import { MapNodeIcon, mapNodeName } from "./mapNodePresentation";

function MapNodeFacts({
  node,
  mark,
  inChat,
  planned,
  changed,
  threads,
}: {
  node: MapNode;
  mark: MapMark | undefined;
  inChat: boolean;
  planned: number;
  changed: number;
  threads: ReactNode;
}) {
  const gt = useGT();
  const files = fileCount(node);
  const parts = node.children.filter((child) => child.kind === "planned" || child.role !== null);
  const count = parts.length;
  const lines = node.code === null ? 0 : node.code.end - node.code.start;
  return (
    <span className="flex min-w-0 items-center gap-1 text-2xs whitespace-nowrap text-muted-foreground tabular-nums">
      {threads}
      {node.code !== null ? (
        <span>
          {gt`${plural(
            { count: lines },
            {
              one: part`${{ count: lines }} line`,
              other: part`${{ count: lines }} lines`,
            },
          )}`}
        </span>
      ) : count > 0 ? (
        <span>
          {gt`${plural(
            { count },
            { one: part`${{ count }} part`, other: part`${{ count }} parts` },
          )}`}
        </span>
      ) : node.kind === "file" || files === 0 ? null : (
        <span>
          {gt`${plural(
            { count: files },
            {
              one: part`${{ count: files }} file`,
              other: part`${{ count: files }} files`,
            },
          )}`}
        </span>
      )}
      {node.kind === "planned" ? (
        <Badge variant="info" size="sm">
          <T context="a part on the map that will be built">New</T>
        </Badge>
      ) : null}
      {mark?.removal != null ? (
        <Badge variant="error" size="sm">
          <T context="a part on the map that will be removed">Remove</T>
        </Badge>
      ) : null}
      {mark?.move != null ? (
        <Badge variant="info" size="sm">
          <T context="a part on the map that will be moved here">Moved</T>
        </Badge>
      ) : null}
      {inChat ? (
        <Badge variant="info" size="sm">
          <T context="a part on the map that the message being written is about">In chat</T>
        </Badge>
      ) : null}
      {planned > 0 ? (
        <Badge variant="info" size="sm">
          {gt`${plural(
            { count: planned },
            {
              one: part`${{ count: planned }} planned`,
              other: part`${{ count: planned }} planned`,
            },
          )}`}
        </Badge>
      ) : null}
      {changed > 0 ? (
        <Badge variant="success" size="sm">
          {node.kind === "file"
            ? gt({ context: "file state" })`Changed`
            : gt`${plural(
                { count: changed },
                {
                  one: part`${{ count: changed }} changed`,
                  other: part`${{ count: changed }} changed`,
                },
              )}`}
        </Badge>
      ) : null}
    </span>
  );
}

const TITLE_HEIGHT = 40;
const CODE_LINE_HEIGHT = 20;
const CODE_PADDING = 8;

/** What the code surface uses, so opening a box colors its code and changes nothing else. */
const CODE_TEXT = {
  fontSize: "var(--diffs-font-size, 13px)",
  lineHeight: `var(--diffs-line-height, ${CODE_LINE_HEIGHT}px)`,
};

/** The size a card's words are laid out for. They are drawn at `rect.width` over its width. */
export function cardLayout(
  rect: { readonly width: number; readonly height: number },
  restWidth: number,
) {
  const width = Math.max(NARROWEST_LAYOUT, Math.round(restWidth));
  return { width, height: Math.round((rect.height / rect.width) * width) };
}

/** The first lines of some code, laid out as the code surface does. */
export function CodePreview({
  contents,
  start = 0,
  end = Number.POSITIVE_INFINITY,
  height,
}: {
  contents: string;
  start?: number;
  end?: number;
  /** As much as can be seen of it, before any scaling. */
  height: number;
}) {
  return (
    <pre
      aria-hidden
      className="px-2 break-words whitespace-pre-wrap text-muted-foreground"
      style={CODE_TEXT}
    >
      {contents
        .split("\n", start + Math.ceil(height / CODE_LINE_HEIGHT))
        .slice(start, end)
        .join("\n")}
    </pre>
  );
}

const share = (from: number, to: number) =>
  `clamp(0, (var(--map-reveal) - ${from}) / ${to - from}, 1)`;

/** One name is always solid, so where both read the same nothing seems to happen. */
const OPEN_NAME = `calc(${share(0.05, 0.3)})`;
const CLOSED_NAME = `calc(1 - ${share(0.3, 0.55)})`;
/** Gone by the time the inside comes in, or the two would be read as one. */
const CLOSED = `calc(1 - ${share(0, 0.4)})`;
/** An open box has its name on one line, so only the first is still there when they change over. */
const NAME_LINES = `linear-gradient(#000 1.25em, rgb(0 0 0 / calc(1 - ${share(0, 0.3)})) 1.25em)`;

/**
 * What a box says, closed or open. A closed box is laid out once and then drawn larger or smaller
 * with its box, like a picture. As it opens, its name settles into the title at its usual size.
 */
export function MapCard({
  node,
  mark,
  inChat,
  planned,
  changed,
  threads,
  theme,
  width,
  height,
  fullWidth,
  opening,
  open,
  isTold,
  contents,
}: {
  node: MapNode;
  mark: MapMark | undefined;
  inChat: boolean;
  /** Changes planned for what is inside. */
  planned: number;
  changed: number;
  /** The thread about it, to go to. */
  threads: ReactNode;
  theme: "light" | "dark";
  /** What `cardLayout` gives. */
  width: number;
  height: number;
  fullWidth: number;
  /** Its inside shows, or starts to. */
  opening: boolean;
  /** Nothing of the closed box shows anymore. */
  open: boolean;
  /** Its inside starts with the summary, so the title goes without. */
  isTold: boolean;
  /** The text of the file the node is in, once it has been read. */
  contents: string | undefined;
}) {
  const m = useMessages();
  const { code } = node;
  const name = mapNodeName(node, m);
  const about = aboutNode(node, (child) => mapNodeName(child, m));
  const hasFacts =
    height >= ROOM_FOR_FACTS &&
    (mark !== undefined ||
      inChat ||
      planned > 0 ||
      changed > 0 ||
      threads !== null ||
      code !== null ||
      node.kind === "planned" ||
      (node.kind !== "file" && fileCount(node) > 0));
  const nameLines = height < 44 ? 1 : height < 62 || code !== null ? 2 : 3;
  const aboutLines = aboutLinesIn(
    name,
    { width, height: height - (hasFacts ? FACTS_HEIGHT : CARD_PADDING / 2) },
    nameLines,
  );
  const codeScale = width / fullWidth;
  const facts = (
    <MapNodeFacts
      node={node}
      mark={mark}
      inChat={inChat}
      planned={planned}
      changed={changed}
      threads={threads}
    />
  );
  return (
    <>
      {open ? null : (
        <div
          className="absolute top-0 left-0 origin-top-left overflow-hidden"
          style={{ width, height, transform: "scale(var(--map-scale))" }}
        >
          <div
            className="absolute inset-x-0 top-0 overflow-hidden"
            style={{ bottom: hasFacts ? FACTS_HEIGHT : 0 }}
          >
            <div
              className="flex origin-top-left items-start gap-1.5 pt-2 pl-3"
              style={{ opacity: CLOSED_NAME, transform: "scale(var(--map-name-scale))" }}
            >
              <MapNodeIcon node={node} theme={theme} className="mt-px" />
              <span
                dir="auto"
                className={cn(
                  "shrink-0 text-sm leading-tight font-medium break-words hyphens-auto",
                  nameLines === 1
                    ? "line-clamp-1"
                    : nameLines === 2
                      ? "line-clamp-2"
                      : "line-clamp-3",
                  mark?.removal != null && "line-through",
                )}
                style={{
                  width: width - CARD_PADDING * 2 - ICON_SPACE,
                  hyphenateLimitChars: "9 4 4",
                  maskImage: NAME_LINES,
                }}
              >
                {name}
              </span>
            </div>
            {code !== null ? (
              contents === undefined ? null : (
                <div
                  className="absolute left-0 origin-top-left"
                  style={{
                    // Where the open box has it by the time that takes over.
                    top: `calc(${TITLE_HEIGHT}px * var(--map-name-scale) + ${CODE_PADDING * codeScale}px)`,
                    width: fullWidth - 2,
                    transform: `scale(${codeScale})`,
                    opacity: CLOSED,
                  }}
                >
                  <CodePreview
                    contents={contents}
                    start={code.start}
                    end={code.end}
                    height={height / codeScale}
                  />
                </div>
              )
            ) : about === "" || aboutLines === 0 ? null : (
              <p
                dir="auto"
                className="mx-3 mt-1 line-clamp-(--about-lines) text-3xs break-words text-muted-foreground"
                style={
                  {
                    "--about-lines": aboutLines,
                    lineHeight: `${ABOUT_LINE_HEIGHT}px`,
                    opacity: CLOSED,
                  } as CSSProperties
                }
              >
                {about}
              </p>
            )}
            {code !== null ? (
              <span
                aria-hidden
                className="absolute inset-x-0 bottom-0 h-3 bg-linear-to-t from-(--map-box) to-transparent"
                style={{ opacity: CLOSED }}
              />
            ) : null}
          </div>
          {hasFacts ? (
            <div className="absolute right-2 bottom-2 left-3 flex" style={{ opacity: CLOSED }}>
              {facts}
            </div>
          ) : null}
          <span
            aria-hidden
            className="absolute inset-y-0 right-0 w-1.5 bg-linear-to-l from-(--map-box) to-transparent"
            style={{ opacity: CLOSED }}
          />
        </div>
      )}
      {opening ? (
        <div
          className="relative flex min-w-0 flex-1 items-start gap-1.5 overflow-hidden whitespace-nowrap"
          style={{
            opacity: OPEN_NAME,
            // From the corner of the box, where the closed one's name is drawn from too.
            transformOrigin: "-12px -8px",
            transform: "scale(calc(var(--map-scale) * var(--map-name-scale)))",
          }}
        >
          <MapNodeIcon node={node} theme={theme} className="mt-px" />
          <span
            dir="auto"
            className={cn(
              "shrink-0 text-sm leading-tight font-medium",
              mark?.removal != null && "line-through",
            )}
          >
            {name}
          </span>
          <span
            className="flex min-w-0 flex-1 items-center gap-1 ps-0.5"
            // The title is near its usual size by then.
            style={{ opacity: `calc(${share(0.6, 1)})` }}
          >
            {node.summary !== "" && !isTold ? (
              <span
                dir="auto"
                className="min-w-0 overflow-hidden pe-4 text-xs text-muted-foreground"
                style={{ maskImage: "linear-gradient(to left, transparent, #000 1rem)" }}
              >
                {node.summary}
              </span>
            ) : null}
            <span className="shrink-0">{facts}</span>
          </span>
        </div>
      ) : (
        <span className="flex-1" />
      )}
    </>
  );
}
