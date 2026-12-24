import type { MapCamera, MapNodeRef, MapRect } from "@t3tools/client-runtime/codebase-map";
import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts";
import { create } from "zustand";

import { type DraftId, useComposerDraftStore } from "./composerDraftStore";

/** What was on screen, tied to a node so it survives a map that was laid out again. */
export interface MapPosition {
  readonly camera: MapCamera;
  readonly focus: MapNodeRef;
  readonly focusRect: MapRect;
  readonly selected: MapNodeRef | null;
}

interface OpenMap {
  /** The thread the map was opened from, to go back to. */
  readonly returnTo: ScopedThreadRef | null;
}

interface CodebaseMapStore {
  /** New-thread drafts that show the map of their project, so what is sent there starts a thread. */
  readonly mapByDraftId: Readonly<Record<string, OpenMap>>;
  readonly setMap: (draftId: DraftId, map: OpenMap | null) => void;
}

export const useCodebaseMapStore = create<CodebaseMapStore>()((set) => ({
  mapByDraftId: {},
  setMap: (draftId, map) =>
    set((state) => {
      const { [draftId]: current, ...others } = state.mapByDraftId;
      if (map === null) return current === undefined ? state : { mapByDraftId: others };
      return { mapByDraftId: { ...others, [draftId]: map } };
    }),
}));

/** The draft the project's map was last open on, unless that draft was sent or discarded. */
export function findMapDraft({ environmentId, projectId }: ScopedProjectRef): DraftId | null {
  const { getDraftSession } = useComposerDraftStore.getState();
  const draftIds = Object.keys(useCodebaseMapStore.getState().mapByDraftId) as DraftId[];
  return (
    draftIds.findLast((draftId) => {
      const session = getDraftSession(draftId);
      return (
        session?.promotedTo == null &&
        session?.environmentId === environmentId &&
        session.projectId === projectId
      );
    }) ?? null
  );
}

/** By project. Read once when a map opens. Moving the camera must not render anything else. */
export const mapPositions = new Map<string, MapPosition>();
