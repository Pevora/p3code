import type { MapNode } from "@t3tools/client-runtime/codebase-map";
import type { EnvironmentId } from "@t3tools/contracts";
import { type FileContents, uniformLineEndings } from "@pierre/diffs";
import { type EditorChangeEvent, type EditorFactory, Editor } from "@pierre/diffs/edit";
import { EditProvider, File, Virtualizer } from "@pierre/diffs/react";
import { T } from "gt-react";
import { useState } from "react";
import { flushSync } from "react-dom";

import { Button } from "~/components/ui/button";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useDiffThemeName } from "~/lib/diffRendering";
import { PREFERRED_HIGHLIGHTER } from "~/lib/syntaxHighlighting";

import {
  changeFileSaveSession,
  dropFileDraft,
  saveOverChangedFile,
  useFileSaveSession,
} from "../files/fileSaveSessions";
import { projectFileCacheKey } from "../files/fileContentRevision";
import {
  getProjectFileContents,
  setProjectFileQueryData,
  useProjectFileQuery,
} from "../files/projectFilesQueryState";
import { useEditableAfterHighlight } from "../files/useEditableAfterHighlight";
import { CodePreview } from "./MapCard";

/** The virtualizer takes on-screen sizes for layout sizes, so scaled code goes without it. */
const MOST_UNVIRTUALIZED_LINES = 300;

interface CodeSlice {
  readonly before: string;
  readonly text: string;
  readonly after: string;
}

/** The node's lines, and what surrounds them in the file. The three always add up to it. */
function sliceOf(node: MapNode, contents: string): CodeSlice {
  if (node.code === null) return { before: "", text: contents, after: "" };
  const lines = contents.split("\n");
  const before = lines.slice(0, node.code.start).join("\n");
  const text = lines.slice(node.code.start, node.code.end).join("\n");
  const start = node.code.start === 0 ? 0 : before.length + 1;
  // The last line's break belongs to the file, so the slice cannot end in half of one.
  const end = start + text.length - (text.endsWith("\r") ? 1 : 0);
  return {
    before: contents.slice(0, start),
    text: contents.slice(start, end),
    after: contents.slice(end),
  };
}

const createEditor: EditorFactory<undefined, undefined> = (type, options, editStateKey) =>
  new Editor(type, options, editStateKey);

interface MapCodeProps {
  environmentId: EnvironmentId;
  cwd: string;
  node: MapNode;
  contents: string;
  theme: "light" | "dark";
}

function MapCodeFile({
  file,
  theme,
  virtualized,
  onEditChange,
}: {
  file: FileContents;
  virtualized: boolean;
  theme: "light" | "dark";
  /** Given only while the code can be edited. */
  onEditChange?: (event: EditorChangeEvent<"file", undefined, undefined>) => void;
}) {
  const themeName = useDiffThemeName(theme);
  const { ready, onPostRender } = useEditableAfterHighlight(file);
  const code = (
    <File<undefined>
      file={file}
      edit={onEditChange !== undefined && ready}
      {...(onEditChange === undefined ? {} : { onEditChange })}
      options={{
        disableFileHeader: true,
        // A slice would count from 1 whatever its place in the file.
        disableLineNumbers: true,
        overflow: "wrap",
        theme: themeName,
        themeType: theme,
        preferredHighlighter: PREFERRED_HIGHLIGHTER,
        onPostRender: (_, instance, phase) => onPostRender(instance.file, phase),
      }}
      className="min-h-full"
    />
  );
  return (
    <EditProvider createEditor={createEditor}>
      {/* Around what scrolls, since the virtualizer passes on no attributes. */}
      <div className="flex min-h-0 flex-1 flex-col" data-map-scroll>
        {virtualized ? (
          <Virtualizer className="min-h-0 flex-1 overflow-auto">{code}</Virtualizer>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">{code}</div>
        )}
      </div>
    </EditProvider>
  );
}

const fileOf = (
  { environmentId, cwd, node }: Pick<MapCodeProps, "environmentId" | "cwd" | "node">,
  text: string,
): FileContents => ({
  name: node.path ?? "",
  contents: text,
  cacheKey: `map:${environmentId}:${node.id}:${projectFileCacheKey(cwd, node.path ?? "", text)}`,
});

export function MapCode({
  height,
  isAtRest,
  ...props
}: MapCodeProps & {
  height: number;
  /** Drawn at its own size. */
  isAtRest: boolean;
}) {
  const { text } = sliceOf(props.node, props.contents);
  const isLong = text.split("\n", MOST_UNVIRTUALIZED_LINES + 1).length > MOST_UNVIRTUALIZED_LINES;
  if (isLong && !isAtRest) {
    return (
      <div className="min-h-0 flex-1 overflow-hidden pt-2">
        <CodePreview contents={text} height={height} />
      </div>
    );
  }
  return <MapCodeFile file={fileOf(props, text)} theme={props.theme} virtualized={isLong} />;
}

/** Edits one node's lines in place. The file saves as it does in the file panel. */
export function MapCodeEditor({
  onFileReplaced,
  ...props
}: MapCodeProps & {
  /** The file no longer holds the text around these lines, so their place in it is unknown. */
  onFileReplaced: () => void;
}) {
  const { environmentId, cwd, node, theme } = props;
  const relativePath = node.path ?? "";
  const target = { environmentId, cwd, relativePath };
  const [original] = useState(() => ({
    slice: sliceOf(node, props.contents),
    file: fileOf(props, sliceOf(node, props.contents).text),
  }));
  // Texts this editor put in the file, or found there. Any other came from somewhere else.
  const [own, setOwn] = useState<ReadonlyArray<string>>([props.contents]);
  const query = useProjectFileQuery(environmentId, cwd, relativePath);
  const ignorePending = useStableCallback(() => {});
  useFileSaveSession(target, ignorePending);

  const replaced = query.data !== null && !own.includes(query.data.contents);

  const onEditChange = useStableCallback(
    ({ file }: EditorChangeEvent<"file", undefined, undefined>) => {
      // The editor uses one line ending throughout, so undoing everything restores the original.
      const text =
        file.contents === uniformLineEndings(original.slice.text)
          ? original.slice.text
          : file.contents;
      const next = original.slice.before + text + original.slice.after;
      const shown = getProjectFileContents(environmentId, cwd, relativePath);
      if (next === shown || shown === undefined || !own.includes(shown)) return;
      // Committed before the file changes, or this edit would look like somebody else's.
      flushSync(() => setOwn([shown, next]));
      setProjectFileQueryData(environmentId, cwd, relativePath, next, shown);
      changeFileSaveSession(target, next);
    },
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {query.changedOnDisk || replaced ? (
        <div
          role="status"
          className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-1.5 text-xs"
        >
          <span className="min-w-48 flex-1 text-muted-foreground">
            {query.changedOnDisk ? (
              <T>The file changed on disk while you were editing. Saving replaces that change.</T>
            ) : (
              <T>The file changed while you were editing it.</T>
            )}
          </span>
          {query.changedOnDisk ? (
            <Button
              size="xs"
              variant="outline"
              disabled={query.isOverwriting}
              onClick={() => saveOverChangedFile(target, ignorePending)}
            >
              <T>Save</T>
            </Button>
          ) : null}
          <Button
            size="xs"
            variant="outline"
            disabled={query.isOverwriting}
            onClick={() => {
              if (query.changedOnDisk) dropFileDraft(target);
              query.refresh();
              onFileReplaced();
            }}
          >
            {query.changedOnDisk ? (
              <T>Load the file and drop my changes</T>
            ) : (
              <T>Show the new version</T>
            )}
          </Button>
        </div>
      ) : null}
      <MapCodeFile
        file={original.file}
        theme={theme}
        virtualized
        {...(replaced ? {} : { onEditChange })}
      />
    </div>
  );
}
