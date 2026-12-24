import type { CodebaseMapDraft } from "@t3tools/provider-core/server/textGeneration";
import { claimFiles, locateSnippet } from "@t3tools/shared/codebaseMap";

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

/** Parts pass when nearly all are explained, and nearly all snippets are where the model says. */
export function gradeExplanations(
  outline: CodebaseMapDraft,
  contents: ReadonlyMap<string, string>,
) {
  const parents = new Set(outline.parts.map(({ parentId }) => parentId));
  const share = (part: number, whole: number) =>
    Math.round((part / Math.max(1, whole)) * 100) / 100;
  const explained = share(
    outline.parts.filter(({ howItWorks }) => howItWorks.length > 0).length,
    outline.parts.length,
  );
  const innermost = outline.parts.filter(({ id, kind }) => !parents.has(id) && kind !== "outside");
  const illustrated = share(
    innermost.filter(({ howItWorks }) => howItWorks.some(({ snippet }) => snippet !== null)).length,
    innermost.length,
  );
  const snippets = outline.parts.flatMap(({ howItWorks }) =>
    howItWorks.flatMap(({ snippet }) => (snippet === null ? [] : [snippet])),
  );
  const located = share(
    snippets.filter((snippet) => locateSnippet(contents.get(snippet.path) ?? "", snippet) !== null)
      .length,
    snippets.length,
  );
  return {
    explained,
    illustrated,
    snippets: snippets.length,
    located,
    passed: explained >= 0.95 && illustrated >= 0.7 && located >= 0.9,
  };
}
