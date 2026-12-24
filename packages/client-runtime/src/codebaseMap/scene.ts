import { fitRect, type MapCamera, type MapViewport, toScreen } from "./camera.ts";
import { layoutChildren, type MapRect, ROOT_RECT } from "./layout.ts";
import {
  linksBetweenPieces,
  linksByContainer,
  type MapLink,
  type MapNode,
  type MapTree,
  piecesOf,
} from "./tree.ts";

/** The tree and the contents of the files that have been opened, by path. */
export interface MapScene {
  readonly tree: MapTree;
  readonly contents: ReadonlyMap<string, string>;
}

export interface MapNodeRef {
  readonly id: string;
  readonly path: string | null;
}

/** `open` shows more of what is inside than of a card. */
export type MapDetail = "card" | "open";

export interface VisibleMapNode {
  readonly node: MapNode;
  /** In canvas pixels. */
  readonly rect: MapRect;
  readonly detail: MapDetail;
  /** From 0 for a card to 1 once its inside has fully replaced that. */
  readonly reveal: number;
  /** The box around it may still be opening. */
  readonly opacity: number;
  /** Its width while the box around it fills the view. Words are laid out for this, at any zoom. */
  readonly restWidth: number;
  /** Its width while it fills the view itself. */
  readonly fullWidth: number;
}

const SMALLEST_BOX = 12;
/** On-screen width from which a box can say its name, so none is shown before it has that. */
const SMALLEST_CARD = 128;
const NO_LINKS: ReadonlyArray<MapLink> = [];

const pieces = new WeakMap<
  MapNode,
  { readonly contents: string; readonly nodes: ReadonlyArray<MapNode> }
>();
const pieceLinks = new WeakMap<ReadonlyArray<MapNode>, ReadonlyArray<MapLink>>();
const layouts = new WeakMap<ReadonlyArray<MapNode>, ReadonlyMap<string, MapRect>>();

export function childrenOf(scene: MapScene, node: MapNode): ReadonlyArray<MapNode> {
  if (node.kind !== "file") return node.children;
  const contents = scene.contents.get(node.path ?? "");
  if (contents === undefined) return node.children;
  const cached = pieces.get(node);
  if (cached?.contents === contents) return cached.nodes;
  // Parts planned inside a file go after what it has.
  const nodes = [...piecesOf(node, contents), ...node.children];
  pieces.set(node, { contents, nodes });
  return nodes;
}

export function linksInside(scene: MapScene, node: MapNode): ReadonlyArray<MapLink> {
  if (node.kind !== "file" && node.kind !== "code") {
    return linksByContainer(scene.tree).get(node.id) ?? NO_LINKS;
  }
  const children = childrenOf(scene, node);
  const contents = scene.contents.get(node.path ?? "");
  if (children.length === 0 || contents === undefined) return NO_LINKS;
  let links = pieceLinks.get(children);
  if (links === undefined) {
    links = linksBetweenPieces(children, contents);
    pieceLinks.set(children, links);
  }
  return links;
}

/** Where the node sits on the map, whatever the camera shows. */
export function rectOf(scene: MapScene, node: MapNode): MapRect {
  if (node.parent === null) return ROOT_RECT;
  const siblings = childrenOf(scene, node.parent);
  let layout = layouts.get(siblings);
  if (layout === undefined) {
    layout = layoutChildren(rectOf(scene, node.parent), siblings, linksInside(scene, node.parent));
    layouts.set(siblings, layout);
  }
  return layout.get(node.id) ?? ROOT_RECT;
}

/** The node a reference meant, or the closest one around it that is still there. */
export function findNode(scene: MapScene, ref: MapNodeRef): MapNode | null {
  const found = scene.tree.byId.get(ref.id);
  if (found !== undefined) return found;
  let closest = ref.path === null ? undefined : scene.tree.fileByPath.get(ref.path);
  while (closest !== undefined) {
    const next: MapNode | undefined = childrenOf(scene, closest).find(
      (child) => ref.id === child.id || ref.id.startsWith(`${child.id}#`),
    );
    if (next === undefined) return closest;
    closest = next;
  }
  return null;
}

/** On-screen width from which a node shows its inside. Fitting any node reaches it. */
const openWidth = (viewport: MapViewport) => Math.min(520, viewport.width * 0.62);

/** Share of the open scale at which the inside starts to show through. */
const REVEALS_FROM = 0.78;
/** Fitting any node opens it, however small what it holds is. */
const OPENS_BEFORE_FIT = 0.95;
/** Share of the open width at which a file is read, so its pieces are there when it opens. */
const READS_FROM = 0.6;

export const isLeaf = (scene: MapScene, node: MapNode) =>
  childrenOf(scene, node).length === 0 && (node.kind !== "file" || node.path !== null);

const INSIDE_SHOWS_FROM = 0.35;

/** How far the inside has faded in. It waits until the card it replaces is nearly gone. */
export const insideOpacity = (reveal: number) =>
  Math.max(0, (reveal - INSIDE_SHOWS_FROM) / (1 - INSIDE_SHOWS_FROM));

/** Parents come before what they hold, so later nodes draw on top. */
export function visibleNodes(
  scene: MapScene,
  camera: MapCamera,
  viewport: MapViewport,
  canvas: { readonly width: number; readonly height: number },
): ReadonlyArray<VisibleMapNode> {
  const visible: Array<VisibleMapNode> = [];
  const widthWhenFit = (node: MapNode, around: MapNode) =>
    rectOf(scene, node).width * fitRect(rectOf(scene, around), viewport).scale;
  const openScale = (node: MapNode) => {
    const box = rectOf(scene, node);
    const latest = fitRect(box, viewport).scale * OPENS_BEFORE_FIT;
    if (node.kind === "file" && !scene.contents.has(node.path ?? "")) return latest;
    const [child] = childrenOf(scene, node);
    const roomy = child === undefined ? 0 : SMALLEST_CARD / rectOf(scene, child).width;
    return Math.min(latest, Math.max(openWidth(viewport) / box.width, roomy));
  };
  const visit = (node: MapNode, opacity: number) => {
    const rect = toScreen(rectOf(scene, node), camera, viewport);
    if (
      rect.width < SMALLEST_BOX ||
      rect.x > canvas.width ||
      rect.y > canvas.height ||
      rect.x + rect.width < 0 ||
      rect.y + rect.height < 0
    ) {
      return;
    }
    const share = (camera.scale / openScale(node) - REVEALS_FROM) / (1 - REVEALS_FROM);
    const reveal = node.parent === null ? 1 : Math.min(1, Math.max(0, share));
    visible.push({
      node,
      rect,
      detail: reveal >= 0.5 ? "open" : "card",
      reveal,
      opacity,
      restWidth: widthWhenFit(node, node.parent ?? node),
      fullWidth: widthWhenFit(node, node),
    });
    if (reveal === 0) return;
    for (const child of childrenOf(scene, node)) visit(child, opacity * insideOpacity(reveal));
  };
  visit(scene.tree.root, 1);
  return visible;
}

/** Files on screen that are about to open, whose contents the map therefore needs. */
export function openFiles(
  tree: MapTree,
  camera: MapCamera,
  viewport: MapViewport,
  canvas: { readonly width: number; readonly height: number },
): ReadonlyArray<string> {
  return visibleNodes({ tree, contents: new Map() }, camera, viewport, canvas).flatMap(
    ({ node, rect }) =>
      node.kind === "file" && rect.width >= openWidth(viewport) * READS_FROM && node.path !== null
        ? [node.path]
        : [],
  );
}

/** The innermost node at a map point, no smaller on screen than `smallest` pixels. */
export function nodeAt(
  scene: MapScene,
  camera: MapCamera,
  point: { readonly x: number; readonly y: number },
  smallest: number,
): MapNode {
  let node = scene.tree.root;
  for (;;) {
    const inside = childrenOf(scene, node).find((child) => {
      const rect = rectOf(scene, child);
      return (
        rect.width * camera.scale >= smallest &&
        point.x >= rect.x &&
        point.x <= rect.x + rect.width &&
        point.y >= rect.y &&
        point.y <= rect.y + rect.height
      );
    });
    if (inside === undefined) return node;
    node = inside;
  }
}

/** The level a view is at: the innermost open node around its middle. */
export const focusOf = (scene: MapScene, camera: MapCamera, viewport: MapViewport): MapNode =>
  nodeAt(scene, camera, camera, openWidth(viewport));
