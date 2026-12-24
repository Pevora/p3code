import { type PlanEdit, type PlanEdits, type PlanPlace, plannedPartId } from "./plan.ts";
import { childrenOf, findNode, type MapScene } from "./scene.ts";
import { type MapNode, partIdOf, pathsOf, pathTo } from "./tree.ts";

/** What the sketch does to a box. */
export interface MapMark {
  readonly removal: PlanEdit | null;
  readonly move: Extract<PlanEdit, { type: "move" }> | null;
}

const NO_MARK: MapMark = { removal: null, move: null };

export function marksOf(edits: PlanEdits): ReadonlyMap<string, MapMark> {
  const marks = new Map<string, MapMark>();
  const mark = (id: string, change: Partial<MapMark>) =>
    marks.set(id, { ...(marks.get(id) ?? NO_MARK), ...change });
  for (const edit of edits) {
    if (edit.type === "remove") mark(edit.target.id, { removal: edit });
    else if (edit.type === "move") mark(edit.target.id, { move: edit });
  }
  return marks;
}

/** How many planned changes a box hides while it is closed. Connections are drawn wherever they end. */
export function plannedInside(scene: MapScene, edits: PlanEdits): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const edit of edits) {
    if (edit.type === "connect" || edit.type === "disconnect") continue;
    const node = findNode(
      scene,
      edit.type === "add" ? { id: plannedPartId(edit.id), path: null } : edit.target,
    );
    for (let at = node?.parent ?? null; at !== null; at = at.parent) {
      counts.set(at.id, (counts.get(at.id) ?? 0) + 1);
    }
  }
  return counts;
}

/** A connection as the map shows it, with the edit that adds it or takes it away. */
export interface SketchedLink {
  readonly from: MapNode;
  readonly to: MapNode;
  readonly labels: ReadonlyArray<string>;
  readonly edit: Extract<PlanEdit, { type: "connect" | "disconnect" }> | null;
}

export const linkKey = ({ from, to }: Pick<SketchedLink, "from" | "to">) => `${from.id}\0${to.id}`;

export function sketchedLinks(scene: MapScene, edits: PlanEdits): ReadonlyArray<SketchedLink> {
  return edits.flatMap((edit) => {
    if (edit.type !== "connect" && edit.type !== "disconnect") return [];
    const from = findNode(scene, edit.from);
    const to = findNode(scene, edit.to);
    if (from === null || to === null || from === to) return [];
    return [{ from, to, labels: edit.label === "" ? [] : [edit.label], edit }];
  });
}

/** Boxes the map draws to make room are not places of their own. */
const isPlace = (node: MapNode) =>
  node.kind === "app" ||
  node.kind === "part" ||
  node.kind === "folder" ||
  node.kind === "planned" ||
  partIdOf(node) !== null;

/** What holds a new part put down at a node: the node itself, or what it is in. */
export function containerAt(scene: MapScene, node: MapNode): MapNode {
  let at = node;
  while (at.parent !== null) {
    const showsCode = at.kind === "file" && childrenOf(scene, at).length === 0;
    if (isPlace(at) && !showsCode) return at;
    at = at.parent;
  }
  return at;
}

export const canSketch = (node: MapNode) =>
  node.parent !== null && (isPlace(node) || node.kind === "file" || node.kind === "code");

const MOST_FILES = 4;

export function placeOf(node: MapNode, nameOf: (node: MapNode) => string): PlanPlace {
  const files = pathsOf(node);
  return {
    id: node.id,
    path: node.path,
    name: nameOf(node),
    trail: pathTo(node)
      .slice(1, -1)
      .map((above) => ({ id: above.id, name: nameOf(above) })),
    files: files.slice(0, MOST_FILES),
    moreFiles: Math.max(0, files.length - MOST_FILES),
    code:
      node.code === null
        ? null
        : {
            declared: node.code.declared,
            firstLine: node.code.start + 1,
            lastLine: node.code.end,
          },
  };
}

/** The first added part that says nothing about itself, which nobody could build. */
export const unnamedAddition = (edits: PlanEdits) =>
  edits.find(
    (edit) => edit.type === "add" && edit.name.trim() === "" && edit.summary.trim() === "",
  );
