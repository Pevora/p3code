import type {
  CodebaseMapFiles,
  CodebaseMapOutline,
  CodebaseMapPart,
  CodebaseMapPartKind,
  CodebaseMapStep,
} from "@t3tools/contracts";
import { claimFiles } from "@t3tools/shared/codebaseMap";

import { plainCodeName, plainFileName } from "./plainNames.ts";
import { type PlanEdit, plannedPartId } from "./plan.ts";
import { type CodePiece, type CodePieceKind, outlineCode } from "./symbols.ts";

/**
 * `rest` holds the files no part claims, `hidden` the project's dot folders, and `group` a run of
 * neighbours in a crowded folder. `code` is a piece of a file, and `planned` a part to be built. A
 * part with one file is that file, under the part's name.
 */
export type MapNodeKind =
  | "app"
  | "part"
  | "rest"
  | "tests"
  | "hidden"
  | "folder"
  | "group"
  | "file"
  | "code"
  | "planned";

export interface MapNode {
  readonly id: string;
  readonly kind: MapNodeKind;
  /** Empty where the client names it, as for `rest` and pieces of code that declare nothing. */
  readonly name: string;
  readonly summary: string;
  /** What happens in a part. Empty for anything else, and until an agent has explained it. */
  readonly howItWorks: ReadonlyArray<CodebaseMapStep>;
  /** What the part around it is for. Null outside of parts, where names are those of files. */
  readonly role: CodebaseMapPartKind | null;
  readonly parent: MapNode | null;
  readonly depth: number;
  /** The folder or file, workspace-relative. Null where it is spread over several. */
  readonly path: string | null;
  /** Range in the tree's file order. A piece of code has its file's. */
  readonly firstFile: number;
  readonly lastFile: number;
  /** Everything but a file's own pieces, which `piecesOf` reads from its contents. */
  readonly children: ReadonlyArray<MapNode>;
  readonly code: {
    readonly kind: CodePieceKind;
    /** As the code spells it. */
    readonly declared: string;
    readonly start: number;
    readonly end: number;
  } | null;
}

export interface MapTree {
  readonly root: MapNode;
  /** Files in map order, so each node holds one unbroken range. */
  readonly files: ReadonlyArray<MapNode>;
  readonly fileByPath: ReadonlyMap<string, MapNode>;
  /** Pairs of positions in `files`. */
  readonly links: ReadonlyArray<readonly [from: number, to: number]>;
  /** Between parts, as the outline describes them. */
  readonly connections: ReadonlyArray<{
    readonly from: MapNode;
    readonly to: MapNode;
    readonly label: string;
  }>;
  readonly byId: ReadonlyMap<string, MapNode>;
}

const NOT_EXPLAINED: ReadonlyArray<CodebaseMapStep> = [];

const MAX_SIBLINGS = 48;
/** The first view shows what the project is made of, which a pile of settings files would hide. */
const MAX_ROOT_FILES = 5;

interface Draft {
  readonly id: string;
  readonly kind: MapNodeKind;
  readonly name: string;
  readonly summary: string;
  readonly path: string | null;
  readonly role?: CodebaseMapPartKind;
  readonly howItWorks?: ReadonlyArray<CodebaseMapStep>;
  readonly children: ReadonlyArray<Draft>;
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const lastSegment = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const compareDrafts = (left: Draft, right: Draft) => byName.compare(left.name, right.name);

const isHiddenFolder = (draft: Draft) => draft.kind === "folder" && draft.name.startsWith(".");

function groupInto(
  count: number,
  owner: string,
  drafts: ReadonlyArray<Draft>,
): ReadonlyArray<Draft> {
  return Array.from({ length: count }, (_, index) => {
    const children = drafts.slice(
      Math.round((index * drafts.length) / count),
      Math.round(((index + 1) * drafts.length) / count),
    );
    const first = children[0]?.name ?? "";
    const id = `${owner}[${first}]`;
    return {
      id,
      kind: "group" as const,
      name: children.length === 1 ? first : `${first} – ${children.at(-1)?.name ?? ""}`,
      summary: "",
      path: null,
      children: groupCrowded(id, children),
    };
  });
}

const SMALLEST_FAMILY = 3;
const NAME_WORDS = /[^A-Za-z0-9]*(?:[A-Z]+(?![a-z])|[A-Z]?[a-z0-9]+)/g;

/** Neighbours named alike, as `provider-codex` and `provider-claude` are, become `provider-*`. */
function groupByName(owner: string, drafts: ReadonlyArray<Draft>): ReadonlyArray<Draft> {
  const words = new Map(drafts.map((draft) => [draft, draft.name.match(NAME_WORDS) ?? []]));
  const sharedWords = (members: ReadonlyArray<Draft>) => {
    const [first, ...others] = members.map((member) => words.get(member) ?? []);
    const end = (first ?? []).findIndex((word, index) =>
      others.some((other) => other[index] !== word),
    );
    return (first ?? []).slice(0, end === -1 ? undefined : end);
  };
  const shared = sharedWords(drafts).length;
  const families = Map.groupBy(drafts, (draft) => words.get(draft)?.[shared] ?? "");
  return [...families].flatMap(([word, members]): ReadonlyArray<Draft> => {
    if (word === "" || members.length < SMALLEST_FAMILY || members.length === drafts.length) {
      return members;
    }
    const name = `${sharedWords(members).join("")}*`;
    const id = `${owner}[${name}]`;
    const children = groupCrowded(id, members);
    return [{ id, kind: "group", name, summary: "", path: null, children }];
  });
}

function filesBox(owner: string, files: ReadonlyArray<Draft>): Draft {
  const id = `${owner}[]`;
  const children = groupCrowded(id, files);
  return { id, kind: "group", name: "", summary: "", path: null, children };
}

/**
 * Nobody can take in a crowded level at a glance. Its files share a box, names that
 * start alike do too, and what is left becomes runs.
 */
function groupCrowded(owner: string, drafts: ReadonlyArray<Draft>): ReadonlyArray<Draft> {
  if (drafts.length <= MAX_SIBLINGS) return drafts;
  const files = drafts.filter((draft) => draft.kind === "file");
  const folders = drafts.filter((draft) => draft.kind !== "file");
  if (files.length > 1 && folders.length > 0) {
    return [...groupCrowded(owner, folders), filesBox(owner, files)];
  }
  const families = groupByName(owner, drafts);
  if (families.length <= MAX_SIBLINGS) return families;
  return groupInto(Math.ceil(Math.sqrt(families.length)), owner, families);
}

function folderDrafts(
  owner: string,
  folder: string,
  paths: ReadonlyArray<string>,
): ReadonlyArray<Draft> {
  const prefix = folder === "" ? "" : `${folder}/`;
  const folders = new Map<string, Array<string>>();
  const files: Array<Draft> = [];
  for (const path of paths) {
    const slash = path.indexOf("/", prefix.length);
    if (slash === -1) {
      files.push({
        id: `file:${path}`,
        kind: "file",
        name: lastSegment(path),
        summary: "",
        path,
        children: [],
      });
      continue;
    }
    const child = path.slice(0, slash);
    const inside = folders.get(child);
    if (inside) inside.push(path);
    else folders.set(child, [path]);
  }
  const nested = [...folders].map(([path, inside]): Draft => {
    // A folder that only holds another folder adds a zoom and says nothing.
    let deepest = path;
    for (;;) {
      const next = inside[0]?.indexOf("/", deepest.length + 1) ?? -1;
      const only = next === -1 ? null : `${inside[0]?.slice(0, next)}/`;
      if (only === null || !inside.every((file) => file.startsWith(only))) break;
      deepest = only.slice(0, -1);
    }
    const id = `folder:${owner}:${deepest}`;
    return {
      id,
      kind: "folder",
      name: deepest.slice(prefix.length),
      summary: "",
      path: deepest,
      children: folderDrafts(owner, deepest, inside),
    };
  });
  const id = `group:${owner}:${folder}`;
  nested.sort(compareDrafts);
  files.sort(compareDrafts);
  if (folder !== "") return groupCrowded(id, [...nested, ...files]);
  // Tools fill a project's root with settings folders, which would crowd out the code too.
  const hidden = nested.filter(isHiddenFolder);
  const visible = nested.filter((draft) => !isHiddenFolder(draft));
  const boxHidden = hidden.length > 1 && visible.length > 0;
  const boxFiles = files.length > MAX_ROOT_FILES && visible.length > 1;
  return [
    ...groupCrowded(id, [
      ...(boxHidden ? visible : nested),
      ...(boxFiles ? [filesBox(id, files)] : files),
    ]),
    ...(boxHidden
      ? [
          {
            id: `hidden:${owner}`,
            kind: "hidden" as const,
            name: "",
            summary: "",
            path: null,
            children: groupCrowded(`hidden:${owner}`, hidden),
          },
        ]
      : []),
  ];
}

/** The files as folders, starting where they first branch. */
function looseDrafts(owner: string, paths: ReadonlyArray<string>): ReadonlyArray<Draft> {
  const drafts = folderDrafts(owner, "", paths);
  const [only] = drafts;
  return drafts.length === 1 && only?.kind === "folder" ? only.children : drafts;
}

const TEST_FILE =
  /(?:^|\/)(?:__tests__|tests?|specs?)\/|[._-](?:test|spec)s?\.[^/]+$|(?:^|\/)test_[^/]+$/i;

/** A part's own files as the pieces it is made of, whichever folders they are in. */
function pieceDrafts(part: CodebaseMapPart, paths: ReadonlyArray<string>): ReadonlyArray<Draft> {
  const pieces = paths
    .map((path): Draft => ({
      id: `file:${path}`,
      kind: "file",
      name: plainFileName(path),
      summary: "",
      path,
      role: part.kind,
      children: [],
    }))
    .toSorted(compareDrafts);
  const tests = pieces.filter(({ path }) => TEST_FILE.test(path ?? ""));
  const others = pieces.filter((piece) => !tests.includes(piece));
  const id = `pieces:${part.id}`;
  if (tests.length === 0 || others.length === 0) return groupCrowded(id, pieces);
  const testsId = `tests:${part.id}`;
  return [
    ...groupCrowded(id, others),
    {
      id: testsId,
      kind: "tests",
      name: "",
      summary: "",
      path: null,
      children: groupCrowded(testsId, tests),
    },
  ];
}

function partDrafts(
  outline: CodebaseMapOutline,
  files: ReadonlyArray<string>,
): ReadonlyArray<Draft> {
  const claimed = claimFiles(outline.parts, files);
  const childrenOf = Map.groupBy(outline.parts, (part) => part.parentId);
  const inside = (parent: CodebaseMapPart | null): ReadonlyArray<Draft> => {
    const owner = parent?.id ?? "";
    const parts = (childrenOf.get(parent?.id ?? null) ?? []).flatMap(
      (part): ReadonlyArray<Draft> => {
        const children = inside(part);
        // The code moved on since the parts were named, so this one has nothing left to show.
        if (children.length === 0 && part.paths.length > 0) return [];
        const [only] = children;
        const isOneFile = children.length === 1 && only?.kind === "file";
        return [
          {
            id: `part:${part.id}`,
            kind: isOneFile ? "file" : "part",
            name: part.name,
            summary: part.summary,
            path: isOneFile ? only.path : null,
            role: part.kind,
            howItWorks: part.howItWorks,
            children: isOneFile ? [] : children,
          },
        ];
      },
    );
    const own = claimed.get(parent?.id ?? null) ?? [];
    const loose = parent === null ? looseDrafts(owner, own) : pieceDrafts(parent, own);
    if (parts.length === 0 || loose.length === 0) return parts.length === 0 ? loose : parts;
    return [
      ...parts,
      {
        id: `rest:${owner}`,
        kind: "rest",
        name: "",
        summary: "",
        path: null,
        children: loose,
      },
    ];
  };
  return inside(null);
}

interface OpenDraft extends Draft {
  readonly children: Array<OpenDraft>;
}

/** Puts added parts in and moved ones where they go. An edit whose place is gone changes nothing. */
function withPlan(root: Draft, edits: ReadonlyArray<PlanEdit>): Draft {
  if (!edits.some(({ type }) => type === "add" || type === "move")) return root;
  const byId = new Map<string, OpenDraft>();
  const parentOf = new Map<string, OpenDraft>();
  const open = (draft: Draft): OpenDraft => {
    const copy: OpenDraft = { ...draft, children: draft.children.map(open) };
    for (const child of copy.children) parentOf.set(child.id, copy);
    byId.set(copy.id, copy);
    return copy;
  };
  const opened = open(root);
  // Made first, since a part can sit in one that was added after it.
  for (const edit of edits) {
    if (edit.type !== "add") continue;
    const id = plannedPartId(edit.id);
    const { name, summary } = edit;
    byId.set(id, { id, kind: "planned", name, summary, path: null, children: [] });
  }
  for (const edit of edits) {
    if (edit.type !== "add" && edit.type !== "move") continue;
    const moved = byId.get(edit.type === "add" ? plannedPartId(edit.id) : edit.target.id);
    const to = edit.type === "add" ? (byId.get(edit.parent.id) ?? opened) : byId.get(edit.to.id);
    if (moved === undefined || to === undefined) continue;
    let above: OpenDraft | undefined = to;
    while (above !== undefined && above !== moved) above = parentOf.get(above.id);
    if (above === moved) continue;
    const from = parentOf.get(moved.id);
    from?.children.splice(from.children.indexOf(moved), 1);
    to.children.push(moved);
    parentOf.set(moved.id, to);
  }
  return opened;
}

export function buildMapTree(
  { files, links }: Pick<CodebaseMapFiles, "files" | "links">,
  outline: CodebaseMapOutline,
  edits: ReadonlyArray<PlanEdit> = [],
): MapTree {
  const byId = new Map<string, MapNode>();
  const ordered: Array<MapNode> = [];
  const place = (draft: Draft, parent: MapNode | null, depth: number): MapNode => {
    const firstFile = ordered.length;
    const children: Array<MapNode> = [];
    const node = {
      ...draft,
      role: draft.role ?? null,
      howItWorks: draft.howItWorks ?? NOT_EXPLAINED,
      parent,
      depth,
      firstFile,
      lastFile: firstFile,
      children,
      code: null,
    };
    byId.set(node.id, node);
    if (draft.kind === "file") ordered.push(node);
    for (const child of draft.children) children.push(place(child, node, depth + 1));
    node.lastFile = ordered.length - 1;
    return node;
  };
  const root = place(
    withPlan(
      {
        id: "app",
        kind: "app",
        name: outline.name,
        summary: outline.summary,
        path: null,
        children: partDrafts(outline, files),
      },
      edits,
    ),
    null,
    0,
  );
  const fileByPath = new Map(ordered.map((file) => [file.path ?? "", file]));
  const position = files.map((path) => fileByPath.get(path)?.firstFile ?? -1);
  const placedLinks: Array<readonly [number, number]> = [];
  for (let index = 0; index + 1 < links.length; index += 2) {
    const from = position[links[index] ?? -1] ?? -1;
    const to = position[links[index + 1] ?? -1] ?? -1;
    if (from !== -1 && to !== -1) placedLinks.push([from, to]);
  }
  const connections = outline.connections.flatMap(({ from, to, label }) => {
    const fromPart = byId.get(`part:${from}`);
    const toPart = byId.get(`part:${to}`);
    return fromPart === undefined || toPart === undefined
      ? []
      : [{ from: fromPart, to: toPart, label }];
  });
  return { root, files: ordered, fileByPath, links: placedLinks, connections, byId };
}

/** The outline's id for a node that is one of its parts. */
export const partIdOf = (node: MapNode) =>
  node.id.startsWith("part:") && node.code === null ? node.id.slice("part:".length) : null;

/** An innermost part, which is told in words before it is shown as code. */
export const isInnermostPart = (node: MapNode) =>
  partIdOf(node) !== null &&
  !node.children.some((child) => child.kind === "planned" || partIdOf(child) !== null);

/** Where a node's code is, as few paths as say it. */
export function pathsOf(node: MapNode): ReadonlyArray<string> {
  return node.path !== null ? [node.path] : node.children.flatMap(pathsOf);
}

/** The nodes inside a file, for the contents it has now. Empty when it is best shown whole. */
export function piecesOf(file: MapNode, contents: string): ReadonlyArray<MapNode> {
  const place = (pieces: ReadonlyArray<CodePiece>, parent: MapNode): ReadonlyArray<MapNode> => {
    const seen = new Map<string, number>();
    return pieces.map((piece) => {
      const key = piece.name || piece.kind;
      const count = seen.get(key) ?? 0;
      seen.set(key, count + 1);
      const children: Array<MapNode> = [];
      const node: MapNode = {
        id: `${parent.id}#${key}${count === 0 ? "" : `~${count}`}`,
        kind: "code",
        name: file.role === null ? piece.name : plainCodeName(piece),
        summary: piece.summary,
        howItWorks: NOT_EXPLAINED,
        role: file.role,
        parent,
        depth: parent.depth + 1,
        path: file.path,
        firstFile: file.firstFile,
        lastFile: file.lastFile,
        children,
        code: { kind: piece.kind, declared: piece.name, start: piece.start, end: piece.end },
      };
      children.push(...place(piece.children, node));
      return node;
    });
  };
  const pieces = outlineCode(file.path ?? "", contents);
  if (file.role === null) return place(pieces, file);
  const parts = pieces.filter(({ kind }) => kind !== "imports");
  return parts.length === 1 && parts[0]?.children.length === 0 ? [] : place(parts, file);
}

export const isInside = (node: MapNode, ancestor: MapNode): boolean => {
  for (let at: MapNode | null = node; at !== null; at = at.parent) {
    if (at.id === ancestor.id) return true;
  }
  return false;
};

/** From the whole app down to the node. */
export function pathTo(node: MapNode): ReadonlyArray<MapNode> {
  const path: Array<MapNode> = [];
  for (let at: MapNode | null = node; at !== null; at = at.parent) path.unshift(at);
  return path;
}

export const fileCount = (node: MapNode) => node.lastFile - node.firstFile + 1;

export interface MapLink {
  readonly from: MapNode;
  readonly to: MapNode;
  readonly weight: number;
  /** What the outline says happens between them. Empty when only the code links them. */
  readonly labels: ReadonlyArray<string>;
}

/** A connection somebody described says more than files that import each other. */
const DESCRIBED_WEIGHT = 4;

function collectLinks() {
  const links = new Map<
    string,
    { from: MapNode; to: MapNode; weight: number; labels: Array<string> }
  >();
  return {
    add(from: MapNode, to: MapNode, label?: string) {
      const key = `${from.id}\0${to.id}`;
      let link = links.get(key);
      if (!link) links.set(key, (link = { from, to, weight: 0, labels: [] }));
      link.weight += label === undefined ? 1 : DESCRIBED_WEIGHT;
      if (label !== undefined && !link.labels.includes(label)) link.labels.push(label);
    },
    sorted: (): ReadonlyArray<MapLink> =>
      [...links.values()].toSorted(
        (left, right) =>
          Number(right.labels.length > 0) - Number(left.labels.length > 0) ||
          right.weight - left.weight,
      ),
  };
}

const treeLinks = new WeakMap<MapTree, ReadonlyMap<string, ReadonlyArray<MapLink>>>();

/** Uses between siblings, heaviest first, by the id of the node they sit in. */
export function linksByContainer(tree: MapTree): ReadonlyMap<string, ReadonlyArray<MapLink>> {
  const cached = treeLinks.get(tree);
  if (cached) return cached;
  const containers = new Map<string, ReturnType<typeof collectLinks>>();
  const add = (first: MapNode | undefined, second: MapNode | undefined, label?: string) => {
    let from = first;
    let to = second;
    while (from && to && from.parent !== to.parent) {
      if (from.depth >= to.depth) from = from.parent ?? undefined;
      else to = to.parent ?? undefined;
    }
    if (!from || !to || from === to || from.parent === null) return;
    let links = containers.get(from.parent.id);
    if (!links) containers.set(from.parent.id, (links = collectLinks()));
    links.add(from, to, label);
  };
  for (const [from, to] of tree.links) add(tree.files[from], tree.files[to]);
  for (const { from, to, label } of tree.connections) add(from, to, label);
  const result = new Map([...containers].map(([id, links]) => [id, links.sorted()] as const));
  treeLinks.set(tree, result);
  return result;
}

const WORD = /[A-Za-z_$][\w$]*/g;

/** Pieces of one file that mention another by name. */
export function linksBetweenPieces(
  pieces: ReadonlyArray<MapNode>,
  contents: string,
): ReadonlyArray<MapLink> {
  const lines = contents.split("\n");
  const byDeclaredName = new Map<string, MapNode>();
  for (const piece of pieces) {
    if (piece.code?.kind === "imports") continue;
    for (const name of piece.code?.declared.match(WORD) ?? []) byDeclaredName.set(name, piece);
  }
  const links = collectLinks();
  for (const piece of pieces) {
    if (piece.code === null || piece.code.kind === "imports") continue;
    const mentioned = new Set(lines.slice(piece.code.start, piece.code.end).join("\n").match(WORD));
    for (const name of mentioned) {
      const target = byDeclaredName.get(name);
      if (target !== undefined && target !== piece) links.add(piece, target);
    }
  }
  return links.sorted();
}

/** What a file, folder or part uses elsewhere, and what uses it, each named at its own level. */
export function neighboursOf(
  tree: MapTree,
  node: MapNode,
): { readonly uses: ReadonlyArray<MapLink>; readonly usedBy: ReadonlyArray<MapLink> } {
  const uses = collectLinks();
  const usedBy = collectLinks();
  const contains = (file: number) => file >= node.firstFile && file <= node.lastFile;
  const outermost = (file: MapNode) => {
    let outer = file;
    let at = file.parent;
    while (at !== null && !isInside(node, at)) {
      // A box that only makes room says less than what is inside it.
      if (at.kind !== "group" && at.kind !== "tests") outer = at;
      at = at.parent;
    }
    return outer;
  };
  for (const [from, to] of tree.links) {
    if (contains(from) === contains(to)) continue;
    const other = tree.files[contains(from) ? to : from];
    if (other === undefined) continue;
    if (contains(from)) uses.add(node, outermost(other));
    else usedBy.add(outermost(other), node);
  }
  for (const { from, to, label } of tree.connections) {
    const isUser = isInside(from, node);
    const other = isUser ? to : from;
    if (isUser === isInside(to, node) || isInside(node, other)) continue;
    if (isUser) uses.add(node, outermost(other), label);
    else usedBy.add(outermost(other), node, label);
  }
  return { uses: uses.sorted(), usedBy: usedBy.sorted() };
}
