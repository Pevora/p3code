export interface ImportLine {
  readonly path: string;
  readonly text: string;
}

/** An npm package or a Rust crate. */
export interface WorkspacePackage {
  readonly name: string;
  /** Workspace-relative folder, "" for the workspace itself. */
  readonly directory: string;
}

const SCRIPT_EXTENSIONS = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs", "vue", "svelte"];
const STYLE_EXTENSIONS = ["css", "scss", "sass", "less"];
const PYTHON_EXTENSIONS = ["py", "pyi"];
const JVM_EXTENSIONS = ["java", "kt", "kts", "scala", "groovy"];
const C_EXTENSIONS = ["c", "h", "cc", "cpp", "cxx", "hpp", "hh", "m", "mm"];

/**
 * POSIX extended patterns for lines that may name another file. One search per pattern: git's
 * matcher takes tens of times longer once a search holds several.
 */
export const IMPORT_SEARCHES: ReadonlyArray<{
  readonly extensions: ReadonlyArray<string>;
  readonly pattern: string;
}> = [
  {
    extensions: [...SCRIPT_EXTENSIONS, ...STYLE_EXTENSIONS, "astro", "dart", "rb"],
    pattern: `(from|import|@use|@forward|require|require_relative)[[:space:]]*\\(?(url\\()?["']`,
  },
  {
    extensions: [...PYTHON_EXTENSIONS, ...JVM_EXTENSIONS],
    pattern: `^[[:space:]]*(from|import)[[:space:]]+[.A-Za-z_]`,
  },
  {
    extensions: ["go"],
    pattern: `^(import)?[[:space:]]+([A-Za-z_.][A-Za-z0-9_]*[[:space:]]+)?"[^"]+/[^"]+"$`,
  },
  { extensions: ["rs", "php"], pattern: `^[[:space:]]*(pub|mod|use)[[:space:](]` },
  { extensions: C_EXTENSIONS, pattern: `^[[:space:]]*#[[:space:]]*(include|import)` },
];

const QUOTED_SPECIFIER =
  /(?:\bfrom|\bimport|@use|@forward|\brequire)\s*\(?\s*(?:url\()?["']([^"']+)["']/g;

const directoryOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const extensionOf = (path: string) => path.slice(path.lastIndexOf(".") + 1).toLowerCase();
const joined = (directory: string, name: string) =>
  directory === "" ? name : `${directory}/${name}`;

function normalizePath(directory: string, relative: string): string | null {
  const segments = directory === "" ? [] : directory.split("/");
  for (const segment of relative.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (segments.length === 0) return null;
      segments.pop();
    } else {
      segments.push(segment);
    }
  }
  return segments.join("/");
}

function ancestorsOf(directory: string): ReadonlyArray<string> {
  const ancestors = [directory];
  while (directory !== "") {
    directory = directoryOf(directory);
    ancestors.push(directory);
  }
  return ancestors;
}

const sharedDepth = (left: string, right: string) => {
  const a = left.split("/");
  const b = right.split("/");
  let depth = 0;
  while (depth < a.length && a[depth] === b[depth]) depth += 1;
  return depth;
};

/** Package subpaths often differ from the file only in case and dashes: `list-format`, `listFormat.ts`. */
const looseKey = (path: string) =>
  path
    .replace(/\.[^./]+$/, "")
    .replace(/[-_]/g, "")
    .toLowerCase();

/** Links each import line to the workspace file it names. External packages resolve to nothing. */
export function resolveImportLinks(
  files: ReadonlyArray<string>,
  lines: Iterable<ImportLine>,
  packages: ReadonlyArray<WorkspacePackage>,
): Array<number> {
  const indexes = new Map(files.map((path, index) => [path, index]));
  const byName = new Map<string, Array<string>>();
  const byDirectory = new Map<string, Array<string>>();
  const byLooseKey = new Map<string, string>();
  const segmentNames = new Set<string>();
  for (const path of files) {
    const name = path.slice(path.lastIndexOf("/") + 1);
    const namesakes = byName.get(name);
    if (namesakes) namesakes.push(path);
    else byName.set(name, [path]);
    const directory = directoryOf(path);
    const siblings = byDirectory.get(directory);
    if (siblings) {
      siblings.push(path);
    } else {
      byDirectory.set(directory, [path]);
      for (const segment of directory.split("/")) segmentNames.add(segment);
    }
    segmentNames.add(name.replace(/\..*$/, ""));
    if (SCRIPT_EXTENSIONS.includes(extensionOf(path)) && !byLooseKey.has(looseKey(path))) {
      byLooseKey.set(looseKey(path), path);
    }
  }
  const packageDirectories = new Map(packages.map((entry) => [entry.name, entry.directory]));
  const crateDirectories = new Map(
    packages.map((entry) => [entry.name.replaceAll("-", "_"), joined(entry.directory, "src")]),
  );

  const firstFile = (candidates: ReadonlyArray<string>) =>
    candidates.find((candidate) => indexes.has(candidate));
  const scriptFile = (base: string | null, extensions: ReadonlyArray<string>) => {
    if (base === null) return undefined;
    const withoutJs = base.replace(/\.[cm]?jsx?$/, "");
    return firstFile([
      base,
      ...extensions.map((extension) => `${base}.${extension}`),
      ...(withoutJs === base ? [] : extensions.map((extension) => `${withoutJs}.${extension}`)),
      ...extensions.map((extension) => joined(base, `index.${extension}`)),
    ]);
  };
  /** The file whose path ends in `suffix`, nearest to the importer when several do. */
  const nearestBySuffix = (importer: string, suffix: string) => {
    let best: string | undefined;
    for (const path of byName.get(suffix.slice(suffix.lastIndexOf("/") + 1)) ?? []) {
      if (path !== suffix && !path.endsWith(`/${suffix}`)) continue;
      if (best === undefined || sharedDepth(importer, path) > sharedDepth(importer, best)) {
        best = path;
      }
    }
    return best;
  };

  const packageFile = (specifier: string) => {
    const segments = specifier.split("/");
    const nameLength = specifier.startsWith("@") ? 2 : 1;
    const directory = packageDirectories.get(segments.slice(0, nameLength).join("/"));
    if (directory === undefined) return undefined;
    const subpath = segments.slice(nameLength).join("/");
    if (subpath === "") {
      return firstFile(
        ["src/index", "index", "src/main", "lib/index", "main"].flatMap((entry) =>
          SCRIPT_EXTENSIONS.map((extension) => joined(directory, `${entry}.${extension}`)),
        ),
      );
    }
    return (
      scriptFile(joined(directory, subpath), SCRIPT_EXTENSIONS) ??
      scriptFile(joined(directory, `src/${subpath}`), SCRIPT_EXTENSIONS) ??
      byLooseKey.get(looseKey(`${joined(directory, `src/${subpath}`)}.ts`)) ??
      byLooseKey.get(looseKey(`${joined(directory, `src/${subpath}/index`)}.ts`))
    );
  };
  const findScript = (importer: string, rawSpecifier: string) => {
    const specifier = rawSpecifier.replace(/[?#].*$/, "") || rawSpecifier;
    const directory = directoryOf(importer);
    const extensions = STYLE_EXTENSIONS.includes(extensionOf(importer))
      ? STYLE_EXTENSIONS
      : SCRIPT_EXTENSIONS;
    if (specifier.startsWith(".")) {
      return scriptFile(normalizePath(directory, specifier), extensions);
    }
    const found = packageFile(specifier);
    if (found !== undefined) return found;
    const aliased = specifier.replace(/^(?:~|@|#|\$lib)\//, "");
    if (aliased === specifier && !specifier.includes("/")) return undefined;
    // Most of these are external packages; skip the walk when nothing here has that name.
    if (!segmentNames.has(aliased.split("/")[0]?.replace(/\..*$/, "") ?? "")) return undefined;
    for (const ancestor of ancestorsOf(directory)) {
      const target =
        scriptFile(joined(ancestor, `src/${aliased}`), extensions) ??
        scriptFile(joined(ancestor, aliased), extensions);
      if (target !== undefined) return target;
    }
    return undefined;
  };

  const scriptTargets = new Map<string, string | undefined>();
  const scriptTarget = (importer: string, specifier: string) => {
    const key = `${directoryOf(importer)}\0${extensionOf(importer)}\0${specifier}`;
    if (!scriptTargets.has(key)) scriptTargets.set(key, findScript(importer, specifier));
    return scriptTargets.get(key);
  };

  const pythonTargets = (importer: string, text: string) => {
    const from = /^\s*from\s+(\.*)([\w.]*)\s+import\s+\(?([\w\s,]*)/.exec(text);
    const moduleFile = (path: string) =>
      nearestBySuffix(importer, `${path}.py`) ?? nearestBySuffix(importer, `${path}/__init__.py`);
    if (from) {
      const [, dots = "", name = "", imported = ""] = from;
      const modulePath = name.replaceAll(".", "/");
      const names = imported.split(",").map((entry) => entry.trim().split(/\s+/)[0] ?? "");
      if (dots === "") {
        const submodules = names.flatMap((entry) =>
          entry === "" ? [] : (moduleFile(`${modulePath}/${entry}`) ?? []),
        );
        return submodules.length > 0 ? submodules : [moduleFile(modulePath)];
      }
      const base = normalizePath(
        directoryOf(importer),
        `${"../".repeat(dots.length - 1)}${modulePath}`,
      );
      if (base === null) return [];
      const submodules = names.flatMap(
        (entry) =>
          firstFile([joined(base, `${entry}.py`), joined(base, `${entry}/__init__.py`)]) ?? [],
      );
      return submodules.length > 0
        ? submodules
        : [firstFile([`${base}.py`, joined(base, "__init__.py")])];
    }
    const plain = /^\s*import\s+([\w.,\s]+)/.exec(text);
    return (plain?.[1] ?? "").split(",").map((entry) => {
      const name = entry.trim().split(/\s+/)[0] ?? "";
      return name === "" ? undefined : moduleFile(name.replaceAll(".", "/"));
    });
  };

  const goTarget = (text: string) => {
    const specifier = /"([^"]+)"/.exec(text)?.[1];
    if (specifier === undefined || !specifier.includes("/")) return undefined;
    const segments = specifier.split("/");
    // The module's own prefix is unknown, so drop leading segments until a folder matches.
    for (let start = 1; start < segments.length; start += 1) {
      const siblings = byDirectory.get(segments.slice(start).join("/"));
      const file = siblings?.find((path) => path.endsWith(".go") && !path.endsWith("_test.go"));
      if (file !== undefined) return file;
    }
    return undefined;
  };

  const rustTarget = (importer: string, text: string) => {
    const directory = directoryOf(importer);
    const stem = importer.slice(importer.lastIndexOf("/") + 1, -3);
    const ownFolder = ["mod", "lib", "main"].includes(stem) ? directory : joined(directory, stem);
    const moduleFile = (base: string | null) =>
      base === null ? undefined : firstFile([`${base}.rs`, joined(base, "mod.rs")]);
    const mod = /\bmod\s+(\w+);/.exec(text)?.[1];
    if (mod !== undefined) return moduleFile(joined(ownFolder, mod));
    const use = /\buse\s+(\w+)::([\w:]*)/.exec(text);
    if (!use) return undefined;
    const segments = (use[2] ?? "").split("::").filter((segment) => segment !== "");
    const crateRoot = ancestorsOf(directory).find((ancestor) =>
      firstFile([joined(ancestor, "lib.rs"), joined(ancestor, "main.rs")]),
    );
    const named = use[1] ?? "";
    const base =
      named === "crate"
        ? crateRoot
        : named === "self"
          ? ownFolder
          : named === "super"
            ? directoryOf(ownFolder)
            : crateDirectories.get(named);
    if (base === undefined) return undefined;
    for (let end = segments.length; end > 0; end -= 1) {
      const target = moduleFile(joined(base, segments.slice(0, end).join("/")));
      if (target !== undefined) return target;
    }
    return ["self", "super"].includes(named)
      ? undefined
      : firstFile([joined(base, "lib.rs"), joined(base, `${named}.rs`), joined(base, "main.rs")]);
  };

  const classTarget = (importer: string, text: string, separator: "." | "\\") => {
    const name = /^\s*(?:import|use)\s+(?:static\s+)?([\w.\\]+)/.exec(text)?.[1];
    if (name === undefined) return undefined;
    const segments = name.split(separator).filter((segment) => segment !== "");
    const extension = extensionOf(importer);
    const extensions = separator === "\\" ? ["php"] : [...new Set([extension, ...JVM_EXTENSIONS])];
    // Static imports end in a member; PHP namespaces start with a prefix that is not a folder.
    const paths =
      separator === "\\"
        ? segments.map((_, start) => segments.slice(start)).slice(0, -1)
        : [segments, segments.slice(0, -1)];
    for (const path of paths) {
      for (const candidate of extensions) {
        const target = nearestBySuffix(importer, `${path.join("/")}.${candidate}`);
        if (target !== undefined) return target;
      }
    }
    return undefined;
  };

  const targetsOf = ({ path, text }: ImportLine): ReadonlyArray<string | undefined> => {
    const extension = extensionOf(path);
    if (PYTHON_EXTENSIONS.includes(extension)) return pythonTargets(path, text);
    if (JVM_EXTENSIONS.includes(extension)) return [classTarget(path, text, ".")];
    if (C_EXTENSIONS.includes(extension)) {
      const included = /#\s*(?:include|import)\s*"([^"]+)"/.exec(text)?.[1];
      if (included === undefined) return [];
      const base = normalizePath(directoryOf(path), included);
      return [(base === null ? undefined : firstFile([base])) ?? nearestBySuffix(path, included)];
    }
    switch (extension) {
      case "go":
        return [goTarget(text)];
      case "rs":
        return [rustTarget(path, text)];
      case "php":
        return [classTarget(path, text, "\\")];
      case "rb": {
        const relative = /require_relative\s+["']([^"']+)["']/.exec(text)?.[1];
        const base = relative && normalizePath(directoryOf(path), relative);
        return base ? [firstFile([base, `${base}.rb`])] : [];
      }
      case "dart": {
        const specifier = /import\s+["']([^"']+)["']/.exec(text)?.[1] ?? "";
        const packaged = /^package:[^/]+\/(.+)$/.exec(specifier)?.[1];
        if (packaged !== undefined) return [nearestBySuffix(path, `lib/${packaged}`)];
        const base = normalizePath(directoryOf(path), specifier);
        return base === null ? [] : [firstFile([base])];
      }
      default:
        return [...text.matchAll(QUOTED_SPECIFIER)].map((match) =>
          scriptTarget(path, match[1] ?? ""),
        );
    }
  };

  const links: Array<number> = [];
  const seen = new Set<number>();
  for (const line of lines) {
    const from = indexes.get(line.path);
    if (from === undefined) continue;
    for (const target of targetsOf(line)) {
      const to = target === undefined ? undefined : indexes.get(target);
      if (to === undefined || to === from) continue;
      const key = from * files.length + to;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push(from, to);
    }
  }
  return links;
}
