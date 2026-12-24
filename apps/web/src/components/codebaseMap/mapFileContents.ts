import { revisionedQuery } from "@t3tools/client-runtime/state/revisionedQuery";
import type { EnvironmentId } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { AsyncResult, Atom } from "effect/reactivity";

import { getProjectFileQueryAtom, optimisticFileAtom } from "../files/projectFilesQueryState";

export interface MapFileContents {
  readonly contents: ReadonlyMap<string, string>;
  /** Files whose text cannot be shown here: too large, not text, or gone. */
  readonly unreadable: ReadonlySet<string>;
  readonly readOnly: ReadonlySet<string>;
}

interface MapFilesKey {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly paths: ReadonlyArray<string>;
  readonly revision: string | null;
}

const fileContentsAtom = Atom.family((key: string) =>
  Atom.make((get): MapFileContents => {
    const { environmentId, cwd, paths, revision } = JSON.parse(key) as MapFilesKey;
    const contents = new Map<string, string>();
    const unreadable = new Set<string>();
    const readOnly = new Set<string>();
    for (const path of paths) {
      const result = get(
        revisionedQuery(getProjectFileQueryAtom(environmentId, cwd, path), revision),
      );
      const file =
        get(optimisticFileAtom(environmentId, cwd, path))?.data ??
        AsyncResult.getOrElse(result, () => null);
      if (file !== null && !file.truncated && file.exists !== false) {
        contents.set(path, file.contents);
        if (file.readOnly === true) readOnly.add(path);
      } else if (file !== null || result._tag === "Failure") {
        unreadable.add(path);
      }
    }
    return { contents, unreadable, readOnly };
  }).pipe(Atom.withLabel("codebase-map:file-contents")),
);

export const useMapFileContents = (key: MapFilesKey) =>
  useAtomValue(fileContentsAtom(JSON.stringify(key)));
