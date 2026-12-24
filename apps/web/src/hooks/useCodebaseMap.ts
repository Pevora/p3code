import type { ScopedProjectRef } from "@t3tools/contracts";
import { useRouter } from "@tanstack/react-router";

import { findMapDraft, useCodebaseMapStore } from "../codebaseMapStore";
import { useComposerDraftStore } from "../composerDraftStore";
import { readThreadShell } from "../state/entities";
import { buildThreadRouteParams, resolveThreadRouteTarget } from "../threadRoutes";
import { useNewThreadHandler } from "./useHandleNewThread";

/** Opens a project's map on a new-thread draft, and leaves it for the thread it was opened from. */
export function useCodebaseMapNavigation() {
  const router = useRouter();
  const handleNewThread = useNewThreadHandler();
  const routeTarget = () => resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});

  const openMap = async (projectRef: ScopedProjectRef): Promise<void> => {
    const { mapByDraftId, setMap } = useCodebaseMapStore.getState();
    const target = routeTarget();
    const shown =
      target?.kind === "draft"
        ? useComposerDraftStore.getState().getDraftSession(target.draftId)
        : null;
    if (
      target?.kind === "draft" &&
      shown?.promotedTo == null &&
      shown?.environmentId === projectRef.environmentId &&
      shown.projectId === projectRef.projectId
    ) {
      if (mapByDraftId[target.draftId] === undefined) setMap(target.draftId, { returnTo: null });
      return;
    }
    const returnTo = target?.kind === "server" ? target.threadRef : null;
    // What was already written on the map stays with it.
    const draftId = findMapDraft(projectRef);
    if (draftId === null) {
      await handleNewThread(projectRef, { map: { returnTo } });
      return;
    }
    setMap(draftId, { returnTo });
    await router.navigate({ to: "/draft/$draftId", params: { draftId } });
  };

  const closeMap = (): void => {
    const target = routeTarget();
    if (target?.kind !== "draft") return;
    const { mapByDraftId, setMap } = useCodebaseMapStore.getState();
    const returnTo = mapByDraftId[target.draftId]?.returnTo ?? null;
    if (returnTo === null || readThreadShell(returnTo) === null) {
      setMap(target.draftId, null);
      return;
    }
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(returnTo),
    });
  };

  const toggleMap = (projectRef: ScopedProjectRef): void => {
    const target = routeTarget();
    const isOpen =
      target?.kind === "draft" &&
      useCodebaseMapStore.getState().mapByDraftId[target.draftId] !== undefined;
    if (isOpen) closeMap();
    else void openMap(projectRef);
  };

  return { openMap, closeMap, toggleMap };
}
