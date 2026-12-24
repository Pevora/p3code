import type { CodebaseMapDraft } from "@t3tools/provider-core/server/textGeneration";
import { claimFiles } from "@t3tools/shared/codebaseMap";

const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|css|html)$/;

/** A map passes when its innermost parts own nearly all code and none is a catch-all. */
export function gradeMap(outline: CodebaseMapDraft, files: ReadonlyArray<string>) {
  const source = files.filter((path) => SOURCE_FILE.test(path));
  const parents = new Set(outline.parts.map(({ parentId }) => parentId));
  const placed = [...claimFiles(outline.parts, source)].filter(
    ([owner]) => owner !== null && !parents.has(owner),
  );
  const covered = placed.reduce((total, [, owned]) => total + owned.length, 0) / source.length;
  const largest = Math.max(0, ...placed.map(([, owned]) => owned.length));
  return {
    parts: outline.parts.length,
    connections: outline.connections.length,
    covered: Math.round(covered * 100) / 100,
    largest,
    passed: covered >= 0.95 && largest <= Math.max(12, source.length / 8),
  };
}
