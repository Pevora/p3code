export type CodePieceKind =
  | "function"
  | "class"
  | "type"
  | "value"
  | "section"
  | "imports"
  | "lines";

/** A run of whole lines. Lines are counted from 0, and `end` is exclusive. */
export interface CodePiece {
  readonly kind: CodePieceKind;
  readonly name: string;
  /** The first sentence of the comment above it. */
  readonly summary: string;
  readonly start: number;
  readonly end: number;
  readonly children: ReadonlyArray<CodePiece>;
}

type Rule = readonly [kind: CodePieceKind, pattern: RegExp];

interface Language {
  readonly rules: ReadonlyArray<Rule>;
  /** Members of a class, type or object literal. */
  readonly members?: ReadonlyArray<Rule>;
  readonly imports?: RegExp;
  /** Delimiters of strings that can hold unindented lines. */
  readonly longStrings?: ReadonlyArray<string>;
}

const NOT_A_CALL =
  "(?!(?:if|for|while|switch|return|else|new|throw|catch|do|await|yield|case|delete|using|lock)\\b)";
const C_LIKE_FUNCTION = new RegExp(
  `^${NOT_A_CALL}(?:template\\s*<.*>\\s*)?(?:[\\w:<>,.?*&\\[\\]]+\\s+)*[*&]*([\\w:~]+)\\s*\\((?!.*;\\s*$)`,
);

const SCRIPT: Language = {
  rules: [
    [
      "function",
      /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?function\s*\*?\s*(\w+)/,
    ],
    ["class", /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?class\s+(\w+)/],
    [
      "type",
      /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:const\s+)?(?:interface|type|enum|namespace|module|global)\s+["']?([\w.@/-]+)/,
    ],
    [
      "function",
      /^(?:export\s+)?(?:const|let|var)\s+(\w+)\b[^=]*=\s*(?:async\b|function\b|\((?=.*=>|[^)]*$)|<\w|\w+\s*=>|(?:React\.)?(?:memo|forwardRef|lazy)\b|Effect\.fn)/,
    ],
    ["value", /^(?:export\s+)?(?:const|let|var)\s+(\w+|[{[][^=]*[}\]])/],
    ["value", /^export\s+(default)\b/],
    ["section", /^<(script|template|style|main|body|head|header|footer|section|nav)\b/],
    ["function", /^(?:describe|it|test)(?:\.\w+)?\(\s*["'`](.+?)["'`]/],
  ],
  members: [
    [
      "function",
      /^(?:(?:public|private|protected|static|override|async|get|set|abstract|declare)\s+)*\*?\s*(?!(?:if|for|while|switch|return|catch)\b)(#?\w+)\s*(?:<[^>]*>)?\([^;]*$/,
    ],
    [
      "function",
      /^(?:(?:public|private|protected|static|readonly|override)\s+)*["'[]?([\w.#-]+)["'\]]?\s*(?::[^=]*=|[:=])\s*(?:async\b|function\b|\(|Effect\.fn)/,
    ],
    [
      "value",
      /^(?:(?:public|private|protected|static|readonly|override|declare)\s+)*["'[]?([\w.#-]+)["'\]]?\??\s*[:=]/,
    ],
  ],
  imports: /^(?:import\b|export\s+(?:type\s+)?(?:\*|\{).*|["']use \w+["'])/,
  longStrings: ["`"],
};

const PYTHON: Language = {
  rules: [
    ["function", /^(?:async\s+)?def\s+(\w+)/],
    ["class", /^class\s+(\w+)/],
    ["value", /^([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)/],
  ],
  imports: /^(?:import|from)\s/,
  longStrings: ['"""', "'''"],
};

const GO: Language = {
  rules: [
    ["function", /^func\s+(?:\([^)]*\)\s*)?(\w+)/],
    ["type", /^type\s+(\w+)/],
    ["value", /^(?:var|const)\s+(\w+)/],
  ],
  imports: /^(?:package|import)\b/,
  longStrings: ["`"],
};

const RUST: Language = {
  rules: [
    [
      "function",
      /^(?:pub(?:\([^)]*\))?\s+)?(?:default\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?(?:extern\s+"[^"]*"\s+)?fn\s+(\w+)/,
    ],
    ["type", /^(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait|union|type)\s+(\w+)/],
    ["class", /^(?:unsafe\s+)?impl(?:<.*?>)?\s+(.+?)\s*(?:where\b.*)?\{?$/],
    ["class", /^(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*\{/],
    ["function", /^macro_rules!\s*(\w+)/],
    ["value", /^(?:pub(?:\([^)]*\))?\s+)?(?:const|static)\s+(?:mut\s+)?(\w+)/],
  ],
  imports: /^(?:(?:pub(?:\([^)]*\))?\s+)?(?:use\s|mod\s+\w+;)|extern\s+crate)/,
};

const MODIFIERS =
  "(?:(?:public|private|protected|internal|static|final|abstract|sealed|open|override|virtual|async|partial|data|inline|suspend|export|const|readonly|unsafe|extern|fileprivate|mutating|nonisolated|lazy|weak|required|convenience|companion|inner|value|case|implicit|external|factory|late)\\s+)*";

const OBJECT_ORIENTED: Language = {
  rules: [
    [
      "class",
      new RegExp(
        `^${MODIFIERS}(?:enum\\s+class|class|struct|record|object|actor|extension|mixin|trait|namespace)\\s+(\\w+(?:[.:]+\\w+)*)`,
      ),
    ],
    [
      "type",
      new RegExp(`^${MODIFIERS}(?:interface|enum|protocol|typealias|typedef|type)\\s+(\\w+)`),
    ],
    [
      "function",
      new RegExp(`^${MODIFIERS}(?:fun|func|def|function)\\s+(?:<[^>]*>\\s*)?([\\w.?]+)`),
    ],
    ["function", new RegExp(`^${MODIFIERS}(init|deinit|constructor)\\b`)],
    ["function", C_LIKE_FUNCTION],
    ["value", new RegExp(`^${MODIFIERS}(?:val|var|let|const|#define)\\s+(\\w+)`)],
    ["value", new RegExp(`^${MODIFIERS}[\\w<>\\[\\],.?*&:]+\\s+(\\w+)\\s*(?:=|;|\\{)`)],
  ],
  imports:
    /^(?:import|package|using|#\s*(?:include|import|pragma)|use|namespace\s+[\w.\\]+;|<\?php)/,
  longStrings: ['"""'],
};

const RUBY: Language = {
  rules: [
    ["function", /^def\s+([\w.?!=]+)/],
    ["class", /^(?:class|module)\s+([\w:]+)/],
    ["value", /^([A-Z]\w*)\s*=/],
  ],
  imports: /^(?:require|require_relative|include)\b/,
};

const STYLES: Language = {
  rules: [
    ["value", /^([$@][\w-]+)\s*:/],
    ["section", /^([^{};]+?)\s*[{,]\s*$/],
  ],
  imports: /^@(?:import|use|forward|tailwind|plugin|source)\b/,
};

const SHELL: Language = {
  rules: [
    ["function", /^(?:function\s+)?([\w:-]+)\s*\(\)/],
    ["function", /^function\s+([\w:-]+)/],
    ["value", /^(?:export\s+|readonly\s+)?(\w+)=/],
  ],
};

const SETTINGS: Language = {
  rules: [
    ["section", /^\[+\s*([^\]]+?)\s*\]+/],
    ["section", /^["']?([\w./-]+)["']?\s*:(?:\s|$)/],
  ],
};

const LANGUAGES: ReadonlyArray<readonly [extensions: string, language: Language]> = [
  ["ts tsx mts cts js jsx mjs cjs vue svelte astro html", SCRIPT],
  ["py pyi", PYTHON],
  ["go", GO],
  ["rs", RUST],
  [
    "java kt kts swift cs scala groovy dart c h cc cpp cxx hpp hh m mm php metal glsl hlsl shader zig",
    OBJECT_ORIENTED,
  ],
  ["rb rake", RUBY],
  ["css scss sass less", STYLES],
  ["sh bash zsh fish", SHELL],
  ["toml yaml yml ini", SETTINGS],
];

const LANGUAGE_BY_EXTENSION = new Map(
  LANGUAGES.flatMap(([extensions, language]) =>
    extensions.split(" ").map((extension) => [extension, language] as const),
  ),
);

/** Lines this long or shorter stay whole: another level would only hide them. */
const WHOLE_PIECE_LINES = 30;
const SMALL_PIECE_LINES = 4;
const MAX_DEPTH = 4;
const COMMENT =
  /^(?:\/\/|\/\*|\*|#(?!\s*(?:include|import|define|pragma|if|el|end|undef))|--|<!--|"""|@\w|\[\w+.*\]$)/;
/** Lines that finish or carry on the statement above rather than start one. */
const CONTINUATION =
  /^(?:[)}\]>]|\{\s*$|(?:public|private|protected)\s*\w*:$|#\s*(?:else|elif|endif)|(?:end|else|elif|elsif|except|finally|catch|rescue|ensure|fi|done|esac|where)\b)/;

const indentOf = (line: string) => {
  let width = 0;
  for (const char of line) {
    if (char === " ") width += 1;
    else if (char === "\t") width += 4;
    else break;
  }
  return width;
};

/** Which lines start inside a string that spans lines, where indentation says nothing. */
function linesInsideStrings(lines: ReadonlyArray<string>, language: Language): ReadonlySet<number> {
  const delimiters = language.longStrings ?? [];
  const inside = new Set<number>();
  if (delimiters.length === 0) return inside;
  // What encloses the current character: a long string, or `{` for code inside `${}`.
  const stack: Array<string> = [];
  let blockComment = false;
  for (const [index, line] of lines.entries()) {
    const top = stack.at(-1);
    if (top !== undefined && top !== "{") inside.add(index);
    for (let at = 0; at < line.length; at += 1) {
      if (blockComment) {
        const close = line.indexOf("*/", at);
        if (close === -1) break;
        blockComment = false;
        at = close + 1;
        continue;
      }
      const enclosing = stack.at(-1);
      if (enclosing !== undefined && enclosing !== "{") {
        if (line[at] === "\\") at += 1;
        else if (enclosing === "`" && line.startsWith("${", at)) {
          stack.push("{");
          at += 1;
        } else if (line.startsWith(enclosing, at)) {
          stack.pop();
          at += enclosing.length - 1;
        }
        continue;
      }
      const opened = delimiters.find((delimiter) => line.startsWith(delimiter, at));
      if (opened !== undefined) {
        stack.push(opened);
        at += opened.length - 1;
      } else if (line.startsWith("//", at) || (language === PYTHON && line[at] === "#")) {
        break;
      } else if (line.startsWith("/*", at) && language !== PYTHON) {
        blockComment = true;
        at += 1;
      } else if (line[at] === '"' || line[at] === "'") {
        const quote = line[at];
        let close = at + 1;
        while (close < line.length && line[close] !== quote) close += line[close] === "\\" ? 2 : 1;
        // An unmatched quote is an apostrophe or part of a regular expression.
        if (close < line.length) at = close;
      } else if (enclosing === "{" && line[at] === "{") {
        stack.push("{");
      } else if (enclosing === "{" && line[at] === "}") {
        stack.pop();
      }
    }
  }
  // A string that never closes means the scan lost its place, so its answer is worse than none.
  return stack.length > 0 ? new Set() : inside;
}

function commentSummary(lines: ReadonlyArray<string>): string {
  const text = lines
    .map((line) => line.trim())
    .filter((line) => !/^(?:@|#\[|#!|\/\/\s*(?:oxlint|eslint|@ts-|biome|prettier)|\[)/.test(line))
    .map((line) =>
      line
        .replace(/^(?:\/\*\*?|\/\/[/!]?|\*(?!\/)|#+|--|<!--|""")\s?/, "")
        .replace(/\*\/|-->|"""/, ""),
    )
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("@"))
    .join(" ");
  const sentence = /^.*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text;
  return sentence.length > 200 ? `${sentence.slice(0, 199).trimEnd()}…` : sentence;
}

interface Statement {
  readonly start: number;
  readonly kind: CodePieceKind;
  readonly name: string;
  readonly summary: string;
}

const isNamed = (piece: CodePiece) => piece.kind !== "lines" && piece.kind !== "imports";

function splitCode(
  lines: ReadonlyArray<string>,
  start: number,
  end: number,
  language: Language,
  strings: ReadonlySet<number>,
  inside: CodePieceKind | null,
  depth: number,
): ReadonlyArray<CodePiece> {
  let base = Number.POSITIVE_INFINITY;
  for (let index = start; index < end; index += 1) {
    if (strings.has(index) || lines[index]?.trim() === "") continue;
    base = Math.min(base, indentOf(lines[index] ?? ""));
  }
  const rules =
    inside === "class" || inside === "type" || inside === "value"
      ? [...language.rules, ...(language.members ?? [])]
      : language.rules;
  const classify = (index: number): Pick<Statement, "kind" | "name"> => {
    const line = (lines[index] ?? "").trim();
    if (language.imports?.test(line)) return { kind: "imports", name: "" };
    for (const [kind, pattern] of rules) {
      const name = pattern.exec(line)?.[1]?.trim();
      if (name === undefined) continue;
      // A function's own variables are steps in it, not parts of it.
      if (
        kind === "value" &&
        inside !== null &&
        language.rules.some(([, rule]) => rule === pattern)
      ) {
        continue;
      }
      // An arrow function's parameters can push its arrow onto a later line.
      const opening = lines.slice(index, index + 3).join(" ");
      if (
        kind === "value" &&
        inside === null &&
        /^[^=]*=\s*[\w.]*\(?\s*(?:async\s*)?\([^()]*\)\s*(?::[^=]+)?=>/.test(opening)
      ) {
        return { kind: "function", name };
      }
      return { kind, name };
    }
    return { kind: "lines", name: "" };
  };

  const statements: Array<Statement> = [];
  let commentStart: number | null = null;
  for (let index = start; index < end; index += 1) {
    const line = lines[index] ?? "";
    const text = line.trim();
    if (text === "") {
      commentStart = null;
      continue;
    }
    if (strings.has(index)) continue;
    if (indentOf(line) !== base) continue;
    if (COMMENT.test(text)) {
      commentStart ??= index;
      continue;
    }
    if (CONTINUATION.test(text) && statements.length > 0) continue;
    statements.push({
      ...classify(index),
      start: commentStart ?? index,
      summary: commentStart === null ? "" : commentSummary(lines.slice(commentStart, index)),
    });
    commentStart = null;
  }

  const pieces: Array<CodePiece> = [];
  for (const [index, statement] of statements.entries()) {
    const from = index === 0 ? start : statement.start;
    let to = statements[index + 1]?.start ?? end;
    while (to > from + 1 && lines[to - 1]?.trim() === "") to -= 1;
    const previous = pieces.at(-1);
    const small = (kind: CodePieceKind, length: number) =>
      (kind === "value" || kind === "type") && length <= SMALL_PIECE_LINES;
    if (previous !== undefined) {
      // Neighbours with nothing of their own to show share one card.
      if (statement.kind === previous.kind && !isNamed(previous)) {
        pieces[pieces.length - 1] = { ...previous, end: to };
        continue;
      }
      if (
        small(statement.kind, to - from) &&
        previous.kind === statement.kind &&
        (small(previous.kind, previous.end - previous.start) || previous.name.includes(", ")) &&
        previous.name.length < 60
      ) {
        pieces[pieces.length - 1] = {
          ...previous,
          name: `${previous.name}, ${statement.name}`,
          end: to,
        };
        continue;
      }
    }
    pieces.push({
      kind: statement.kind,
      name: statement.name.replaceAll(/\s+/g, " "),
      summary: statement.summary,
      start: from,
      end: to,
      children: [],
    });
  }
  return pieces.map((piece) => ({
    ...piece,
    children: isNamed(piece) ? splitBody(lines, piece, language, strings, depth) : [],
  }));
}

function splitBody(
  lines: ReadonlyArray<string>,
  piece: CodePiece,
  language: Language,
  strings: ReadonlySet<number>,
  depth: number,
): ReadonlyArray<CodePiece> {
  if (piece.end - piece.start <= WHOLE_PIECE_LINES || depth >= MAX_DEPTH) return [];
  const own = Math.min(
    ...lines
      .slice(piece.start, piece.end)
      .flatMap((line, offset) =>
        line.trim() === "" || strings.has(piece.start + offset) ? [] : [indentOf(line)],
      ),
  );
  const outer: Array<number> = [];
  for (let index = piece.start; index < piece.end; index += 1) {
    const line = lines[index] ?? "";
    if (line.trim() !== "" && !strings.has(index) && indentOf(line) === own) outer.push(index);
  }
  // The signature can take several lines, so the body starts after the last of them.
  const closes = outer.at(-1) === piece.end - 1 && outer.length > 1;
  const bodyStart = (outer.at(closes ? -2 : -1) ?? piece.start) + 1;
  const bodyEnd = closes ? piece.end - 1 : piece.end;
  if (bodyEnd - bodyStart < 2) return [];
  const body = splitCode(lines, bodyStart, bodyEnd, language, strings, piece.kind, depth + 1);
  if (body.filter(isNamed).length < 2) return [];
  const [first, ...rest] = body;
  const last = rest.pop();
  if (first === undefined || last === undefined) return [];
  // The signature and closing lines belong to a piece too, so every line can be reached.
  const opening: CodePiece = {
    kind: "lines",
    name: "",
    summary: "",
    start: piece.start,
    end: bodyStart,
    children: [],
  };
  return [
    ...(isNamed(first) ? [opening, first] : [{ ...first, start: piece.start }]),
    ...rest,
    { ...last, end: piece.end },
  ];
}

function splitMarkdown(
  lines: ReadonlyArray<string>,
  start: number,
  end: number,
  level: number,
): ReadonlyArray<CodePiece> {
  const headings: Array<{ readonly line: number; readonly level: number; readonly name: string }> =
    [];
  let fenced = false;
  for (let index = start; index < end; index += 1) {
    const line = lines[index] ?? "";
    if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    if (heading?.[1] !== undefined && heading[2] !== undefined && heading[1].length >= level) {
      headings.push({ line: index, level: heading[1].length, name: heading[2] });
    }
  }
  if (headings.length === 0) return [];
  const top = Math.min(...headings.map((heading) => heading.level));
  const sections = headings.filter((heading) => heading.level === top);
  // A lone title above everything is the document itself, not a section of it.
  if (sections.length === 1 && level === 1 && headings.length > 1) {
    return splitMarkdown(lines, start, end, top + 1);
  }
  const intro = sections[0]?.line ?? start;
  return [
    ...(lines.slice(start, intro).some((line) => line.trim() !== "")
      ? [{ kind: "lines" as const, name: "", summary: "", start, end: intro, children: [] }]
      : []),
    ...sections.map((section, index) => {
      const from = section.line;
      const to = sections[index + 1]?.line ?? end;
      const text = lines.slice(from + 1, to).find((line) => /^[A-Za-z\p{L}]/u.test(line)) ?? "";
      return {
        kind: "section" as const,
        name: section.name.replaceAll(/[*_`]|\[([^\]]*)\]\([^)]*\)/g, "$1"),
        summary: commentSummary([text]),
        start: from,
        end: to,
        children: to - from > WHOLE_PIECE_LINES ? splitMarkdown(lines, from + 1, to, top + 1) : [],
      };
    }),
  ];
}

const MAX_OUTLINED_CHARS = 1_000_000;

/** What a file is made of, read from its layout. Empty when it has no parts worth a level. */
export function outlineCode(path: string, contents: string): ReadonlyArray<CodePiece> {
  if (contents.length > MAX_OUTLINED_CHARS) return [];
  const lines = contents.split("\n");
  if (lines.at(-1) === "") lines.pop();
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  if (["md", "mdx", "markdown"].includes(extension)) {
    const sections = splitMarkdown(lines, 0, lines.length, 1);
    return sections.length > 1 ? sections : [];
  }
  const language = LANGUAGE_BY_EXTENSION.get(extension);
  if (language === undefined) return [];
  const strings = linesInsideStrings(lines, language);
  const pieces = splitCode(lines, 0, lines.length, language, strings, null, 0);
  return pieces.length > 1 && pieces.some(isNamed) ? pieces : [];
}
