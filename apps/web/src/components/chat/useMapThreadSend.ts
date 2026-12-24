import type {
  CodebaseMapThreadPlace,
  EnvironmentId,
  ProjectId,
  RuntimeMode,
  ThreadId,
} from "@t3tools/contracts";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { settlePromise, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { mapNodeIdOfSection } from "@t3tools/shared/codebaseMap";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { useNavigate } from "@tanstack/react-router";
import { msg, useMessages } from "gt-react";

import { newMessageId } from "~/lib/utils";
import { type ComposerThreadTarget, useComposerDraftStore } from "../../composerDraftStore";
import { releaseDraftAttachments } from "../../lib/attachmentUploadQueue";
import type { buildMessageContext } from "../../lib/composerContextRecords";
import type { ReviewCommentContext } from "../../reviewCommentContext";
import { codebaseMapEnvironment } from "../../state/codebaseMap";
import { readThreadShell } from "../../state/entities";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { DEFAULT_INTERACTION_MODE } from "../../types";
import {
  boundAttachmentIds,
  type ComposerSendSnapshot,
  withMessageContext,
} from "../ChatView.logic";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { prepareTurnAttachments, restoreComposerDraft } from "./chatViewSend";

const MOST_ROUTED_CHARS = 20_000;
const MOST_PLACES = 100;

/** The boxes of the map that a message has as context. */
export const mapPlacesOf = (
  comments: ReadonlyArray<ReviewCommentContext>,
): ReadonlyArray<CodebaseMapThreadPlace> =>
  comments.flatMap(({ sectionId, filePath }) => {
    const id = mapNodeIdOfSection(sectionId);
    return id === null ? [] : [{ id, name: filePath }];
  });

/** Sends what follows up on a thread of the map to that thread, and keeps track of new ones. */
export function useMapThreadSend({
  environmentId,
  composerDraftTarget,
  runtimeMode,
}: {
  readonly environmentId: EnvironmentId;
  readonly composerDraftTarget: ComposerThreadTarget;
  readonly runtimeMode: RuntimeMode;
}) {
  const m = useMessages();
  const navigate = useNavigate();
  const startThreadTurn = useOrchestrationCommand(threadEnvironment.startTurn, {
    reportFailure: false,
  });
  const route = useAtomCommand(codebaseMapEnvironment.routeMessage, { reportFailure: false });
  const add = useAtomCommand(codebaseMapEnvironment.addThread, { reportFailure: false });
  const clearComposerContent = useComposerDraftStore((store) => store.clearComposerContent);

  const addMapThread = async (
    projectId: ProjectId,
    threadId: ThreadId,
    places: ReadonlyArray<CodebaseMapThreadPlace>,
  ): Promise<void> => {
    await add({
      environmentId,
      input: { projectId, threadId, places: places.slice(0, MOST_PLACES) },
    });
  };

  /** Null when the message is new work, or when nothing could tell. */
  const findMapThread = async (
    projectId: ProjectId,
    messageText: string,
    places: ReadonlyArray<CodebaseMapThreadPlace>,
  ): Promise<ThreadId | null> => {
    const text = replaceComposerContextReferences(messageText, ({ label }) => label).trim();
    const isOnlyPlaces =
      replaceComposerContextReferences(messageText, () => "").trim().length === 0;
    if (isOnlyPlaces) return null;
    const result = await route({
      environmentId,
      input: {
        projectId,
        text: text.slice(0, MOST_ROUTED_CHARS),
        places: places.slice(0, MOST_PLACES),
      },
    });
    return result._tag === "Success" ? result.value.threadId : null;
  };

  /** False when the message did not go out, and is back in the composer. */
  const sendToMapThread = async ({
    threadId,
    projectId,
    places,
    text,
    snapshot,
    usesAttachmentUploads,
    buildContext,
    draftChanged,
    writeToEditor,
  }: {
    readonly threadId: ThreadId;
    readonly projectId: ProjectId;
    readonly places: ReadonlyArray<CodebaseMapThreadPlace>;
    readonly text: string;
    readonly snapshot: ComposerSendSnapshot;
    readonly usesAttachmentUploads: boolean;
    readonly buildContext: (
      attachmentIds: ReadonlyArray<string>,
    ) => ReturnType<typeof buildMessageContext>;
    readonly draftChanged: () => boolean;
    readonly writeToEditor: (prompt: string) => void;
  }): Promise<boolean> => {
    const threadRef = scopeThreadRef(environmentId, threadId);
    let cleared = false;
    const sent = await settlePromise(async () => {
      const attachments = await prepareTurnAttachments({
        environmentId,
        attachments: snapshot.attachments,
        usesAttachmentUploads,
        draftTarget: composerDraftTarget,
      });
      if (draftChanged()) {
        throw new Error(
          m(msg("Draft changed while preparing this message. Review it and send again.")),
        );
      }
      clearComposerContent(composerDraftTarget);
      writeToEditor("");
      cleared = true;
      const started = await startThreadTurn({
        environmentId,
        input: {
          threadId,
          message: {
            messageId: newMessageId(),
            role: "user",
            attachments,
            ...withMessageContext({
              text,
              context: buildContext(boundAttachmentIds(attachments, snapshot.attachments)),
            }),
          },
          // The thread keeps the model and permissions it was started with.
          runtimeMode: readThreadShell(threadRef)?.runtimeMode ?? runtimeMode,
          interactionMode: DEFAULT_INTERACTION_MODE,
          dispatchMode: "auto",
          createdAt: new Date().toISOString(),
        },
      });
      if (started._tag === "Failure") throw squashAtomCommandFailure(started);
    });
    if (sent._tag === "Failure") {
      if (cleared) {
        restoreComposerDraft(composerDraftTarget, snapshot);
        writeToEditor(
          useComposerDraftStore.getState().getComposerDraft(composerDraftTarget)?.prompt ??
            snapshot.draftText,
        );
      }
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("Message not sent")),
          description: thrownErrorMessage(squashAtomCommandFailure(sent), m) ?? undefined,
        }),
      );
    } else {
      if (usesAttachmentUploads) releaseDraftAttachments(snapshot.attachments);
      void addMapThread(projectId, threadId, places);
      toastManager.add({
        type: "success",
        title: m(msg`Sent to “${{ title: readThreadShell(threadRef)?.title ?? "" }}”`),
        actionProps: {
          children: m(msg({ context: "verb, opens the background thread" })`Open`),
          onClick: () => {
            void navigate({
              to: "/$environmentId/$threadId",
              params: buildThreadRouteParams(threadRef),
            });
          },
        },
      });
    }
    if (cleared) {
      for (const { previewUrl } of snapshot.images) {
        if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
      }
    }
    return sent._tag === "Success";
  };

  return { addMapThread, findMapThread, sendToMapThread };
}
