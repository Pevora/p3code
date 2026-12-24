import type { CodePiece } from "./symbols.ts";

/** Says nothing about what is inside, so the folder has to. */
const NAMELESS_FILE = /^(?:index|main|mod|lib|__init__|init)$/i;
/** Frameworks give every screen's file one of these, so it needs the folder in front. */
const ROUTE_FILE = /^(?:page|layout|route|loading|error|template|default|\+\w+)$/i;
const WORDS = /[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+|[^\sA-Za-z\d]+/g;

/** "useMapCamera" and "use-map-camera" both become "Use map camera". */
function sentence(identifier: string): string {
  // MAX_RETRIES shouts because it is a constant, not because it is an abbreviation.
  const isConstant = identifier.includes("_") && identifier === identifier.toUpperCase();
  const words = identifier.replaceAll(/[-_.$[\](){}+@#]+/g, " ").match(WORDS) ?? [];
  const text = words
    .map((word) =>
      !isConstant && word.length > 1 && word === word.toUpperCase() ? word : word.toLowerCase(),
    )
    .join(" ");
  return text === "" ? identifier : `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

export function plainFileName(path: string): string {
  const segments = path.split("/");
  const base = segments.at(-1) ?? path;
  const stem = base.replace(/(?<=[^.])(?:\.d)?\.[A-Za-z]\w{0,9}$/, "");
  const folder = segments.at(-2);
  if (folder === undefined) return sentence(stem);
  if (NAMELESS_FILE.test(stem)) return sentence(folder);
  return sentence(ROUTE_FILE.test(stem) ? `${folder} ${stem}` : stem);
}

export const plainCodeName = ({ kind, name }: Pick<CodePiece, "kind" | "name">): string =>
  kind !== "section" && /^[\w$.#-]+$/.test(name) ? sentence(name) : name;
