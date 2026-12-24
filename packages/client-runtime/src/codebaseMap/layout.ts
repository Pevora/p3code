import { cardHeightFor, NARROWEST_LAYOUT } from "./cardText.ts";
import type { MapLink, MapNode } from "./tree.ts";

export interface MapRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const ROOT_RECT: MapRect = { x: 0, y: 0, width: 1600, height: 1000 };

/** Shares of an open node's size. Its title sits in the header. */
export const HEADER_SHARE = 0.11;
const PADDING_SHARE = 0.025;
const GAP_SHARE = 0.16;
const CARD_ASPECT = 1.6;
const NARROWEST_CARD = 1.2;
const WIDEST_CARD = 2.2;
/** The view cards are sized for. The layout stays the same when the real one is resized. */
const USUAL_VIEW = { width: 760, height: 600 };
/** How far cards grow past what they say to use up a column. */
const MOST_GROWTH = 1.25;

/**
 * Users before what they use, as far as cycles allow (Eades, Lin and Smyth's greedy order). Nodes
 * without links keep their order and go last.
 */
function dependencyOrder(
  nodes: ReadonlyArray<MapNode>,
  links: ReadonlyArray<MapLink>,
): ReadonlyArray<MapNode> {
  const remaining = new Map(nodes.map((node) => [node.id, node]));
  const outgoing = new Map(nodes.map((node) => [node.id, new Map<string, number>()]));
  const incoming = new Map(nodes.map((node) => [node.id, new Map<string, number>()]));
  for (const { from, to, weight } of links) {
    outgoing.get(from.id)?.set(to.id, weight);
    incoming.get(to.id)?.set(from.id, weight);
  }
  const unlinked = nodes.filter(
    (node) => outgoing.get(node.id)?.size === 0 && incoming.get(node.id)?.size === 0,
  );
  for (const node of unlinked) remaining.delete(node.id);
  const total = (weights: ReadonlyMap<string, number> | undefined) => {
    let sum = 0;
    for (const weight of weights?.values() ?? []) sum += weight;
    return sum;
  };
  const take = (node: MapNode) => {
    remaining.delete(node.id);
    for (const id of outgoing.get(node.id)?.keys() ?? []) incoming.get(id)?.delete(node.id);
    for (const id of incoming.get(node.id)?.keys() ?? []) outgoing.get(id)?.delete(node.id);
  };
  const first: Array<MapNode> = [];
  const last: Array<MapNode> = [];
  while (remaining.size > 0) {
    const candidates = [...remaining.values()];
    const sink = candidates.find((node) => outgoing.get(node.id)?.size === 0);
    if (sink !== undefined) {
      last.unshift(sink);
      take(sink);
      continue;
    }
    let best = candidates[0];
    let bestScore = Number.NEGATIVE_INFINITY;
    for (const node of candidates) {
      const score = total(outgoing.get(node.id)) - total(incoming.get(node.id));
      if (score > bestScore) {
        best = node;
        bestScore = score;
      }
    }
    if (best === undefined) break;
    first.push(best);
    take(best);
  }
  return [...first, ...last, ...unlinked];
}

/** The grid whose cards come out closest to the shape text fits best. */
function chooseColumns(count: number, width: number, height: number): number {
  let best = 1;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let columns = 1; columns <= count; columns += 1) {
    const rows = Math.ceil(count / columns);
    const aspect = width / columns / (height / rows);
    const empty = columns * rows - count;
    const score = Math.abs(Math.log(aspect / CARD_ASPECT)) + (empty / (columns * rows)) * 0.6;
    if (score < bestScore) {
      best = columns;
      bestScore = score;
    }
  }
  return best;
}

/** Splits an ordered list into columns of about the same height, none of them empty. */
function fillColumns(
  nodes: ReadonlyArray<MapNode>,
  columns: number,
  heightOf: (node: MapNode) => number,
): Array<Array<MapNode>> {
  const grid: Array<Array<MapNode>> = [];
  let left = nodes.reduce((sum, node) => sum + heightOf(node), 0);
  let next = 0;
  for (let remaining = columns; remaining > 0; remaining -= 1) {
    const target = left / remaining;
    const column: Array<MapNode> = [];
    let filled = 0;
    while (next < nodes.length - (remaining - 1)) {
      const node = nodes[next];
      if (node === undefined) break;
      const height = heightOf(node);
      if (remaining > 1 && column.length > 0 && filled + height / 2 > target) break;
      column.push(node);
      filled += height;
      next += 1;
    }
    left -= filled;
    grid.push(column);
  }
  return grid;
}

/** Columns read left to right from users to what they use; pieces of a file keep its order. */
export function layoutChildren(
  parent: MapRect,
  children: ReadonlyArray<MapNode>,
  links: ReadonlyArray<MapLink>,
): ReadonlyMap<string, MapRect> {
  const placed = new Map<string, MapRect>();
  if (children.length === 0) return placed;
  const inset = parent.width * PADDING_SHARE;
  const area = {
    x: parent.x + inset,
    y: parent.y + parent.height * HEADER_SHARE,
    width: parent.width - inset * 2,
    height: parent.height * (1 - HEADER_SHARE) - inset,
  };
  const columns = chooseColumns(children.length, area.width, area.height);
  const rows = Math.ceil(children.length / columns);
  const cell = { width: area.width / columns, height: area.height / rows };
  const gap = Math.min(cell.width, cell.height * CARD_ASPECT) * GAP_SHARE;
  const card = { width: cell.width - gap, height: cell.height - gap * 0.7 };
  if (card.width / card.height > WIDEST_CARD) card.width = card.height * WIDEST_CARD;
  if (card.width / card.height < NARROWEST_CARD) card.height = card.width / NARROWEST_CARD;

  const inFile = children[0]?.kind === "code";
  const ordered = inFile ? children : dependencyOrder(children, links);
  const usualScale = Math.min(USUAL_VIEW.width / parent.width, USUAL_VIEW.height / parent.height);
  const layoutWidth = Math.max(NARROWEST_LAYOUT, card.width * usualScale);
  const rowGap = gap * 0.7;
  const heights = new Map(
    children.map((node) => [
      node.id,
      inFile
        ? card.height
        : Math.max(
            card.width / WIDEST_CARD,
            (cardHeightFor(node, layoutWidth) / layoutWidth) * card.width,
          ),
    ]),
  );
  const heightOf = (node: MapNode) => heights.get(node.id) ?? card.height;
  // Code reads in rows like the file does. The rest fills columns.
  const grid = inFile
    ? Array.from({ length: columns }, (_, column) =>
        ordered.filter((_node, index) => index % columns === column),
      )
    : fillColumns(ordered, columns, (node) => heightOf(node) + rowGap);
  if (!inFile) {
    const rowOf = new Map<string, number>();
    for (const column of grid) {
      const pulls = new Map(
        column.map((node, index) => {
          const rowsLinked = links.flatMap(({ from, to }) => {
            const other = from.id === node.id ? to.id : to.id === node.id ? from.id : null;
            const row = other === null ? undefined : rowOf.get(other);
            return row === undefined ? [] : [row];
          });
          const pull =
            rowsLinked.length === 0
              ? index
              : rowsLinked.reduce((sum, row) => sum + row, 0) / rowsLinked.length;
          return [node.id, pull] as const;
        }),
      );
      column.sort((left, right) => (pulls.get(left.id) ?? 0) - (pulls.get(right.id) ?? 0));
      for (const [index, node] of column.entries()) rowOf.set(node.id, index);
    }
  }
  for (const [columnIndex, column] of grid.entries()) {
    const x = area.x + columnIndex * cell.width + (cell.width - card.width) / 2;
    if (inFile) {
      for (const [rowIndex, node] of column.entries()) {
        const y = area.y + rowIndex * cell.height + (cell.height - card.height) / 2;
        placed.set(node.id, { x, y, ...card });
      }
      continue;
    }
    const wanted = column.reduce((sum, node) => sum + heightOf(node), 0);
    const room = area.height - rowGap * column.length;
    const growth = Math.min(MOST_GROWTH, room / wanted);
    let y = area.y + (area.height - wanted * growth - rowGap * (column.length - 1)) / 2;
    for (const node of column) {
      const height = heightOf(node) * growth;
      placed.set(node.id, { x, y, width: card.width, height });
      y += height + rowGap;
    }
  }
  return placed;
}
