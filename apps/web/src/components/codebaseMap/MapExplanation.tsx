import type { MapNode } from "@t3tools/client-runtime/codebase-map";
import type { CodebaseMapSnippet, EnvironmentId } from "@t3tools/contracts";
import { locateSnippet } from "@t3tools/shared/codebaseMap";
import type { FileContents } from "@pierre/diffs";
import { File } from "@pierre/diffs/react";
import { T, useGT } from "gt-react";
import { BotIcon, CodeIcon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { useDiffThemeName } from "~/lib/diffRendering";
import { PREFERRED_HIGHLIGHTER } from "~/lib/syntaxHighlighting";

import { projectFileCacheKey } from "../files/fileContentRevision";
import { useMapFileContents } from "./mapFileContents";

const MOST_FILES = 12;

/** Without the indentation all of its lines share. */
function dedent(lines: ReadonlyArray<string>): string {
  const indents = lines.flatMap((line) => (line.trim() === "" ? [] : [line.search(/\S/)]));
  const shared = Math.min(...indents);
  return lines.map((line) => line.slice(shared).trimEnd()).join("\n");
}

function MapSnippet({
  cwd,
  snippet,
  contents,
  theme,
  onOpenFile,
}: {
  cwd: string;
  snippet: CodebaseMapSnippet;
  /** Undefined while the file is read, and when it cannot be. */
  contents: string | undefined;
  theme: "light" | "dark";
  onOpenFile: ((path: string, line: number | undefined) => void) | null;
}) {
  const gt = useGT();
  const themeName = useDiffThemeName(theme);
  const { path } = snippet;
  const found = contents === undefined ? null : locateSnippet(contents, snippet);
  const line = found === null ? undefined : found.start + 1;
  const text =
    contents === undefined || found === null
      ? null
      : dedent(contents.split("\n").slice(found.start, found.end));
  const file: FileContents | null =
    text === null
      ? null
      : {
          name: path,
          contents: text,
          cacheKey: `map-snippet:${projectFileCacheKey(cwd, path, text)}`,
        };
  return (
    <figure className="min-w-0 overflow-hidden rounded-lg border">
      <figcaption className="flex min-w-0 px-1 py-0.5">
        <Button
          size="xs"
          variant="ghost-muted"
          className="min-w-0 max-w-full"
          disabled={onOpenFile === null}
          aria-label={gt`Open ${{ path }}`}
          onClick={() => onOpenFile?.(path, line)}
        >
          <CodeIcon />
          <span dir="ltr" className="truncate font-mono text-2xs">
            {line === undefined ? path : `${path}:${line}`}
          </span>
        </Button>
      </figcaption>
      {file !== null ? (
        <div className="border-t [--diffs-font-size:12px] [--diffs-line-height:18px]">
          <File<undefined>
            file={file}
            options={{
              disableFileHeader: true,
              // It would count from 1 whatever its place in the file.
              disableLineNumbers: true,
              overflow: "wrap",
              theme: themeName,
              themeType: theme,
              preferredHighlighter: PREFERRED_HIGHLIGHTER,
            }}
          />
        </div>
      ) : null}
    </figure>
  );
}

/** What an innermost part shows when it opens: how it works, with the code as evidence. */
export function MapExplanation({
  environmentId,
  cwd,
  revision,
  node,
  files,
  theme,
  isAtRest,
  running,
  onExplain,
  onOpenFile,
  onEnterFile,
}: {
  environmentId: EnvironmentId;
  cwd: string;
  revision: string | null;
  node: MapNode;
  /** Its code, one node for each file. */
  files: ReadonlyArray<MapNode>;
  theme: "light" | "dark";
  /** Drawn at its own size. */
  isAtRest: boolean;
  /** An agent is working on the map. */
  running: boolean;
  onExplain: ((node: MapNode) => void) | null;
  onOpenFile: ((path: string, line: number | undefined) => void) | null;
  onEnterFile: (file: MapNode) => void;
}) {
  const paths = new Set(node.howItWorks.flatMap(({ snippet }) => snippet?.path ?? []));
  const { contents } = useMapFileContents({ environmentId, cwd, paths: [...paths], revision });
  const more = files.length - MOST_FILES;
  return (
    <div
      className="flex min-h-0 flex-1 flex-col select-text"
      data-map-scroll
      data-map-words={isAtRest ? "" : undefined}
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-gutter-both">
        <article className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-6 py-6">
          {node.summary !== "" ? (
            <p dir="auto" className="text-base font-medium text-pretty text-foreground">
              {node.summary}
            </p>
          ) : null}
          {node.howItWorks.length > 0 ? (
            <section className="flex flex-col gap-4">
              <h3 className="text-xs font-medium text-muted-foreground">
                <T>How it works</T>
              </h3>
              <ol className="flex flex-col gap-5">
                {node.howItWorks.map(({ text, snippet }, index) => (
                  <li key={text} className="flex min-w-0 gap-3">
                    <span
                      aria-hidden
                      className="w-4 shrink-0 text-end text-sm leading-relaxed text-muted-foreground tabular-nums"
                    >
                      {index + 1}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      <p dir="auto" className="text-sm leading-relaxed text-pretty text-foreground">
                        {text}
                      </p>
                      {snippet !== null ? (
                        <MapSnippet
                          cwd={cwd}
                          snippet={snippet}
                          contents={contents.get(snippet.path)}
                          theme={theme}
                          onOpenFile={onOpenFile}
                        />
                      ) : null}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ) : (
            <section className="flex flex-col items-start gap-3 text-sm text-muted-foreground">
              <p>
                {running ? (
                  <T>
                    An agent is working on the map. If it explains this part, that shows up here.
                  </T>
                ) : (
                  <T>
                    How this part works has not been written down yet. An agent can read the code
                    and explain every part that is missing this, starting here.
                  </T>
                )}
              </p>
              {onExplain !== null && !running ? (
                <Button size="sm" variant="outline" onClick={() => onExplain(node)}>
                  <BotIcon />
                  <T>Explain how it works</T>
                </Button>
              ) : null}
            </section>
          )}
          {files.length > 0 ? (
            <section className="flex min-w-0 flex-col gap-1 border-t pt-4">
              <h3 className="text-xs font-medium text-muted-foreground">
                <T>Where the code is</T>
              </h3>
              <ul className="-ms-2 flex min-w-0 flex-col items-start">
                {files.slice(0, MOST_FILES).map((file) => (
                  <li key={file.id} className="max-w-full">
                    <Button
                      size="xs"
                      variant="ghost-muted"
                      className="max-w-full"
                      onClick={() => onEnterFile(file)}
                    >
                      <span dir="ltr" className="truncate font-mono text-2xs">
                        {file.path}
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
              {more > 0 ? (
                <p className="text-2xs text-muted-foreground">
                  <T>Show the code to see the rest.</T>
                </p>
              ) : null}
            </section>
          ) : node.role === "outside" ? (
            <p className="text-xs text-muted-foreground">
              <T>Runs outside this project, so there is nothing further inside.</T>
            </p>
          ) : null}
        </article>
      </div>
    </div>
  );
}
