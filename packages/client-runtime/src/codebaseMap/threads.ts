import type { CodebaseMapThread } from "@t3tools/contracts";

import type { MapNode, MapTree } from "./tree.ts";

export interface PlacedThreads {
  /** By box id, the threads about exactly that box. The app has those about no other box. */
  readonly at: ReadonlyMap<string, ReadonlyArray<CodebaseMapThread>>;
  /** By box id, the threads about it or anything in it. The app has all of them. */
  readonly within: ReadonlyMap<string, ReadonlyArray<CodebaseMapThread>>;
}

/** The box itself, or for a piece of code the file it is in. */
function findPlace(tree: MapTree, id: string): MapNode | undefined {
  const node = tree.byId.get(id);
  const end = id.lastIndexOf("#");
  return node !== undefined || end === -1 ? node : findPlace(tree, id.slice(0, end));
}

/** Boxes can be gone after the map is drawn again. A thread left without any goes to the app. */
export function placeThreads(
  tree: MapTree,
  threads: ReadonlyArray<CodebaseMapThread>,
): PlacedThreads {
  const at = new Map<string, Array<CodebaseMapThread>>();
  const within = new Map<string, Array<CodebaseMapThread>>();
  const put = (
    map: Map<string, Array<CodebaseMapThread>>,
    ids: Iterable<string>,
    thread: CodebaseMapThread,
  ) => {
    for (const id of ids) map.set(id, [...(map.get(id) ?? []), thread]);
  };
  for (const thread of threads) {
    const found = new Set(thread.places.flatMap(({ id }) => findPlace(tree, id) ?? []));
    const nodes = found.size === 0 ? [tree.root] : [...found];
    const around = new Set<string>();
    for (const node of nodes) {
      for (let up: MapNode | null = node; up !== null; up = up.parent) around.add(up.id);
    }
    put(
      at,
      nodes.map(({ id }) => id),
      thread,
    );
    put(within, around, thread);
  }
  return { at, within };
}
