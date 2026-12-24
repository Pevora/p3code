import type { CodebaseMapPart, CodebaseMapSnippet } from "@t3tools/contracts";

const MAP_SECTION_PREFIX = "map:";

/** Boxes of the map travel as review comments, told apart by their section. */
export const mapSectionId = (nodeId: string) => `${MAP_SECTION_PREFIX}${nodeId}`;

export const isMapSectionId = (sectionId: string) => sectionId.startsWith(MAP_SECTION_PREFIX);

export const mapNodeIdOfSection = (sectionId: string) =>
  isMapSectionId(sectionId) ? sectionId.slice(MAP_SECTION_PREFIX.length) : null;

const patternOf = (path: string) =>
  new RegExp(
    `^${path
      .split("*")
      .map((literal) => literal.replaceAll(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join("[^/]*")
      .replaceAll("[^/]*[^/]*", ".*")}(?:/|$)`,
  );

/** Whether a part's path names a file or folder that is there, or a pattern that some file fits. */
export function pathMatcher(files: ReadonlyArray<string>): (path: string) => boolean {
  const known = new Set<string>();
  for (const file of files) {
    for (let end = file.length; end > 0; end = file.lastIndexOf("/", end - 1)) {
      const path = file.slice(0, end);
      if (known.has(path)) break;
      known.add(path);
    }
  }
  return (path) => {
    if (!path.includes("*")) return known.has(path);
    const pattern = patternOf(path);
    return files.some((file) => pattern.test(file));
  };
}

/** Where a snippet is in its file now, counted from 0. Null once the code has moved on. */
export function locateSnippet(
  contents: string,
  { firstLine, lineCount }: CodebaseMapSnippet,
): { readonly start: number; readonly end: number } | null {
  const wanted = firstLine.trim();
  if (wanted === "") return null;
  const lines = contents.split("\n");
  const exact = lines.findIndex((line) => line.trim() === wanted);
  const start = exact === -1 ? lines.findIndex((line) => line.includes(wanted)) : exact;
  return start === -1 ? null : { start, end: Math.min(lines.length, start + lineCount) };
}

/** Each file goes to the part that names it most precisely; a deeper part wins a tie. */
export function claimFiles(
  parts: ReadonlyArray<CodebaseMapPart>,
  files: ReadonlyArray<string>,
): ReadonlyMap<string | null, ReadonlyArray<string>> {
  const parentOf = new Map(parts.map((part) => [part.id, part.parentId]));
  const depthOf = (id: string) => {
    let depth = 0;
    for (let at = parentOf.get(id); at != null; at = parentOf.get(at)) depth += 1;
    return depth;
  };
  const exact = new Map<string, { readonly id: string; readonly depth: number }>();
  const patterns: Array<{
    readonly id: string;
    readonly depth: number;
    readonly length: number;
    readonly pattern: RegExp;
  }> = [];
  for (const { id, paths } of parts) {
    const depth = depthOf(id);
    for (const path of paths) {
      if (path.includes("*")) {
        const length = path.replaceAll("*", "").length;
        patterns.push({ id, depth, length, pattern: patternOf(path) });
      } else if ((exact.get(path)?.depth ?? -1) < depth) {
        exact.set(path, { id, depth });
      }
    }
  }
  patterns.sort((left, right) => right.length - left.length || right.depth - left.depth);
  return Map.groupBy(files, (file) => {
    let path = file;
    let owner: string | null = null;
    let length = -1;
    for (;;) {
      const claim = exact.get(path);
      if (claim !== undefined) {
        owner = claim.id;
        length = path.length;
        break;
      }
      const slash = path.lastIndexOf("/");
      if (slash === -1) break;
      path = path.slice(0, slash);
    }
    if (length === file.length) return owner;
    const match = patterns.find((entry) => entry.pattern.test(file));
    return match !== undefined && match.length > length ? match.id : owner;
  });
}
