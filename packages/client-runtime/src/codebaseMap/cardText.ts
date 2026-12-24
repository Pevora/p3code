import type { MapNode } from "./tree.ts";

/** Below this a card's words are laid out as if it had it, and drawn smaller. */
export const NARROWEST_LAYOUT = 160;
/** From this height on, a card has a line for its facts. */
export const ROOM_FOR_FACTS = 84;
export const FACTS_HEIGHT = 28;
export const CARD_PADDING = 12;
export const ICON_SPACE = 22;
export const ABOUT_LINE_HEIGHT = 14;

const TOP = 8;
const NAME_LINE_HEIGHT = 17.5;
const ABOUT_GAP = 4;
const MOST_NAME_LINES = 3;
const MOST_ABOUT_LINES = 3;
const CONTENTS_NAMED = 6;
/** Average widths in the widest interface font, so other fonts leave room to spare. */
const NAME_CHARACTER = 7.2;
const ABOUT_CHARACTER = 5;

const FULL_WIDTH = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]/gu;

/** Lines some text wraps to, without measuring it: the map is laid out where there is no page. */
function countLines(text: string, width: number, characterWidth: number): number {
  const room = Math.max(1, Math.floor(width / characterWidth));
  let lines = 1;
  let used = 0;
  for (const word of text.trim().split(/\s+/)) {
    const length = word.length + (word.match(FULL_WIDTH)?.length ?? 0);
    if (used > 0 && used + 1 + length > room) {
      lines += 1;
      used = 0;
    }
    used += (used > 0 ? 1 : 0) + length;
    if (used > room) {
      lines += Math.ceil(used / room) - 1;
      used = ((used - 1) % room) + 1;
    }
  }
  return lines;
}

/** What a card says below its name: its description, or else what is in it. */
export const aboutNode = (
  node: MapNode,
  nameOf: (node: MapNode) => string = ({ name }) => name,
): string =>
  node.summary !== ""
    ? node.summary
    : node.children.slice(0, CONTENTS_NAMED).map(nameOf).join(" · ");

const nameHeight = (name: string, width: number, most: number) =>
  Math.min(most, countLines(name, width - CARD_PADDING * 2 - ICON_SPACE, NAME_CHARACTER)) *
  NAME_LINE_HEIGHT;

/** The height at which a card this wide has room for what it says. */
export function cardHeightFor(node: MapNode, width: number): number {
  const about = aboutNode(node);
  const lines =
    about === ""
      ? 0
      : Math.min(MOST_ABOUT_LINES, countLines(about, width - CARD_PADDING * 2, ABOUT_CHARACTER));
  const height =
    TOP +
    nameHeight(node.name, width, MOST_NAME_LINES) +
    (lines === 0 ? 0 : ABOUT_GAP + lines * ABOUT_LINE_HEIGHT) +
    FACTS_HEIGHT;
  return Math.max(ROOM_FOR_FACTS, height);
}

/** Whole lines of description that fit below the name. */
export const aboutLinesIn = (
  name: string,
  card: { readonly width: number; readonly height: number },
  nameLines: number,
): number =>
  Math.max(
    0,
    Math.floor(
      (card.height - TOP - nameHeight(name, card.width, nameLines) - ABOUT_GAP) / ABOUT_LINE_HEIGHT,
    ),
  );
