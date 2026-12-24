import {
  buildMapTree,
  canSketch,
  containerAt,
  describePlan,
  fileCount,
  findNode,
  fitRect,
  isSameView,
  focusOf,
  followRect,
  isInnermostPart,
  isInside,
  isToldInWords,
  linkKey,
  linksInside,
  type MapCamera,
  type MapLink,
  type MapNode,
  type MapNodeRef,
  type MapScene,
  type MapTree,
  type MapViewport,
  marksOf,
  neighboursOf,
  openFiles,
  partHiding,
  partIdOf,
  pathTo,
  placeOf,
  placesOfPlan,
  placeThreads,
  planAdd,
  planConnection,
  planDisconnection,
  type PlanEdit,
  type PlanEdits,
  planMove,
  type PlanPlace,
  planReconnection,
  planRemoval,
  plannedInside,
  plannedPartId,
  rectOf,
  ROOT_RECT,
  type SketchedLink,
  sketchedLinks,
  undoEdit,
  unnamedAddition,
  updateEdit,
  zoomAt,
} from "@t3tools/client-runtime/codebase-map";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import { revisionedQuery } from "@t3tools/client-runtime/state/revisionedQuery";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  AuthFilesystemWriteScope,
  type CodebaseMapFiles,
  type CodebaseMapOutline,
  type CodebaseMapThread,
  type CodebaseMapThreadPlace,
  type EnvironmentId,
  type ProjectId,
  type RunId,
  type ThreadId,
} from "@t3tools/contracts";
import { formatInlineContextReference } from "@t3tools/client-runtime/composer-editor/inline-context-references";
import { mapNodeIdOfSection } from "@t3tools/shared/codebaseMap";
import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  BookOpenTextIcon,
  CheckIcon,
  CodeIcon,
  MaximizeIcon,
  MinusIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  BotIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  changeMapPlan,
  EMPTY_MAP_PLAN,
  finishMapPlan,
  type MapPlanPhase,
  setMapPlanPhase,
  undoMapPlan,
  useCodebaseMapPlanStore,
} from "~/codebaseMapPlanStore";
import { type MapPosition, mapPositions } from "~/codebaseMapStore";
import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Group } from "~/components/ui/group";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Spinner } from "~/components/ui/spinner";
import { toastManager } from "~/components/ui/toast";
import { type DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { useStableCallback } from "~/hooks/useStableCallback";
import { observeResize } from "~/lib/observeResize";
import { cn, randomUUID } from "~/lib/utils";
import { reviewCommentContextReference } from "~/lib/composerContextRecords";
import { isLatestRunSettled } from "~/session-logic";
import { codebaseMapEnvironment } from "~/state/codebaseMap";
import { useQuietThreadShell, useSettledThreadKeys } from "~/state/entities";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { vcsEnvironment } from "~/state/vcs";
import { buildThreadRouteParams } from "~/threadRoutes";
import type { ScopedThreadRef } from "@t3tools/contracts";

import { useChatCanvas } from "../chat/ChatCanvasContext";
import { DiffWorkerPoolProvider } from "../DiffWorkerPoolProvider";
import { MapCanvas } from "./MapCanvas";
import { MapCode, MapCodeEditor } from "./MapCode";
import { MapExplanation } from "./MapExplanation";
import { MapInspector, MapLinkInspector } from "./MapInspector";
import { MapPlanBar } from "./MapPlanBar";
import { MapSearch } from "./MapSearch";
import { MapThreadList } from "./MapThreads";
import { useMapFileContents } from "./mapFileContents";
import { buildMapPartContext, mapPartContextId } from "./mapPartContext";
import { mapLevelLabel, mapNodeName } from "./mapNodePresentation";
import { type MapPace, type MapZoomThrow, useMapCamera } from "./useMapCamera";

const MARGIN = 16;
const PLAN_BAR_HEIGHT = 48;

export interface CodebaseMapViewProps {
  projectKey: string;
  /** What the composer below starts when it sends. */
  newThreadRef: ScopedThreadRef;
  environmentId: EnvironmentId;
  projectId: ProjectId;
  cwd: string;
  composerDraftTarget: ScopedThreadRef | DraftId;
  theme: "light" | "dark";
  revision: string | null;
  /** Height the composer covers at the bottom. */
  bottomInset: number;
  /** Where the thread details card shows the selected part. */
  partSlot: HTMLElement | null;
  /** The card is open in room of its own, so the map stays clear of it and it always shows a part. */
  detailsDocked: boolean;
  /** Puts the text at the end of the message being written. False when it cannot. */
  onInsertText: (text: string) => boolean;
  /** Starts a thread about the places with the text and what the composer holds. False when it cannot. */
  onSend: (text: string, places: ReadonlyArray<CodebaseMapThreadPlace>) => boolean;
  onOpenFile: ((path: string, line: number | undefined) => void) | null;
}

/** Changed files before each position in the tree's order, so any node's count is one subtraction. */
function countChanges(tree: MapTree, changed: ReadonlySet<string>): ReadonlyArray<number> {
  const counts = [0];
  for (const file of tree.files) {
    counts.push((counts.at(-1) ?? 0) + (changed.has(file.path ?? "") ? 1 : 0));
  }
  return counts;
}

function linksOf(scene: MapScene, node: MapNode, sketched: ReadonlyArray<SketchedLink>) {
  const { uses, usedBy } =
    node.code === null || node.parent === null
      ? neighboursOf(scene.tree, node)
      : {
          uses: linksInside(scene, node.parent).filter(({ from }) => from.id === node.id),
          usedBy: linksInside(scene, node.parent).filter(({ to }) => to.id === node.id),
        };
  const planned = new Map(sketched.map((link) => [linkKey(link), link]));
  const existing = (links: ReadonlyArray<MapLink>) =>
    links.flatMap((link): ReadonlyArray<SketchedLink> => {
      const edit = planned.get(linkKey(link))?.edit ?? null;
      return edit?.type === "connect" ? [] : [{ ...link, edit }];
    });
  const added = sketched.filter(({ edit }) => edit?.type === "connect");
  return {
    uses: [...added.filter(({ from }) => from.id === node.id), ...existing(uses)],
    usedBy: [...added.filter(({ to }) => to.id === node.id), ...existing(usedBy)],
  };
}

interface LinkRef {
  readonly from: MapNodeRef;
  readonly to: MapNodeRef;
}

function resolveLink(
  scene: MapScene,
  ref: LinkRef | null,
  sketched: ReadonlyArray<SketchedLink>,
): SketchedLink | null {
  const from = resolveExact(scene, ref?.from ?? null);
  const to = resolveExact(scene, ref?.to ?? null);
  if (from === null || to === null) return null;
  const key = linkKey({ from, to });
  const planned = sketched.find((link) => linkKey(link) === key);
  if (planned !== undefined) return planned;
  const known = [
    ...(from.parent === null ? [] : linksInside(scene, from.parent)),
    ...neighboursOf(scene.tree, from).uses,
  ];
  const link = known.find((entry) => linkKey(entry) === key);
  return link === undefined ? null : { ...link, edit: null };
}

const refOf = (node: MapNode): MapNodeRef => ({ id: node.id, path: node.path });

function resolveExact(scene: MapScene, ref: MapNodeRef | null): MapNode | null {
  if (ref === null) return null;
  const node = findNode(scene, ref);
  return node?.id === ref.id ? node : null;
}

function restoredCamera(position: MapPosition | undefined, scene: MapScene): MapCamera | null {
  if (position === undefined) return null;
  const node = findNode(scene, position.focus);
  if (node === null) return null;
  return followRect(position.camera, position.focusRect, rectOf(scene, node));
}

function useChangedPaths(environmentId: EnvironmentId, cwd: string): ReadonlySet<string> {
  const { data } = useEnvironmentQuery(
    vcsEnvironment.status({ environmentId, input: { cwd, omitWorkingTreeFiles: false } }),
  );
  const root = data?.workingTree.rootPath;
  // Git names files from the repository's root, which can be above the project's folder.
  const prefix =
    root !== undefined && cwd.startsWith(`${root}/`) ? `${cwd.slice(root.length + 1)}/` : "";
  return new Set(
    data?.workingTree.files.flatMap(({ path }) =>
      path.startsWith(prefix) ? [path.slice(prefix.length)] : [],
    ),
  );
}

interface WriteInput {
  readonly partId?: string;
  readonly explain?: boolean;
  readonly run?: { readonly threadId: ThreadId; readonly runId: RunId };
}

function useOutline(environmentId: EnvironmentId, projectId: ProjectId, cwd: string) {
  const gt = useGT();
  const m = useMessages();
  const query = useEnvironmentQuery(
    codebaseMapEnvironment.outline({ environmentId, input: { projectId } }),
  );
  const canWrite = useAtomValue(codebaseMapEnvironment.writeOutline.permissionAtom(environmentId));
  const run = useAtomCommand(codebaseMapEnvironment.writeOutline, { reportFailure: false });
  const { outline = null, run: current = null } = query.data ?? {};
  const isRunning = query.error === null && current?._tag === "Running";
  const version = `${outline?.generatedAt} ${current?._tag === "Failed" ? current.failedAt : ""}`;
  // Started here, but not yet in what the server last said.
  const [started, setStarted] = useState<string | null>(null);
  if (started !== null && (isRunning || started !== version)) setStarted(null);
  const running = started !== null || isRunning;
  const write = async (input: WriteInput = {}) => {
    if (running) return;
    setStarted(version);
    const result = await run({ environmentId, input: { projectId, cwd, ...input } });
    // Nothing was left to do, so nothing new will arrive either.
    if (result._tag === "Success" && result.value.run?._tag !== "Running") setStarted(null);
    if (result._tag === "Failure") {
      setStarted(null);
      toastManager.add({
        type: "error",
        title: gt`Could not draw the systems`,
        description: thrownErrorMessage(squashAtomCommandFailure(result), m) ?? undefined,
      });
    }
  };
  return {
    outline,
    loaded: query.data !== null || query.error !== null,
    failure: current?._tag === "Failed" ? current.detail : null,
    running,
    canWrite,
    write: (input?: WriteInput) => void write(input),
  };
}

type Outline = ReturnType<typeof useOutline>;

const SKETCHING: MapPlanPhase = { type: "sketching" };

/** The project's sketch, from the first change to the map that has it built in. */
function useMapPlan(projectKey: string, newThreadRef: ScopedThreadRef, outline: Outline) {
  const plan =
    useCodebaseMapPlanStore((store) => store.planByProjectKey[projectKey]) ?? EMPTY_MAP_PLAN;
  const { edits } = plan;
  // Still on the draft that was to build it, so that message never went out.
  const isUnsent =
    plan.phase.type === "building" && plan.phase.thread.threadId === newThreadRef.threadId;
  const phase = isUnsent ? SKETCHING : plan.phase;
  const builder = phase.type === "building" ? phase.thread : null;
  const thread = useQuietThreadShell(builder);
  const latestRun = thread?.latestRun ?? null;
  const isBuilt = isLatestRunSettled(latestRun, thread?.runtime ?? null);
  const settle = useStableCallback(() => {
    if (builder === null || latestRun?.status !== "completed") {
      setMapPlanPhase(projectKey, { type: "sketching" });
    } else if (outline.outline === null || !outline.canWrite) {
      finishMapPlan(projectKey);
    } else {
      setMapPlanPhase(projectKey, { type: "mapping" });
      outline.write({ run: { threadId: builder.threadId, runId: latestRun.runId } });
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the agent's run ends on the server, and the map has to follow it once
  useEffect(() => {
    if (isBuilt) settle();
  }, [isBuilt, settle]);
  const isMapped = phase.type === "mapping" && outline.loaded && !outline.running;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the new map arrives from the server and replaces the sketch
  useEffect(() => {
    if (isMapped) finishMapPlan(projectKey);
  }, [isMapped, projectKey]);
  return {
    edits,
    phase,
    builder,
    locked: phase.type !== "sketching",
    change: (change: (edits: PlanEdits) => PlanEdits) => {
      if (isUnsent) setMapPlanPhase(projectKey, SKETCHING);
      changeMapPlan(projectKey, change);
    },
  };
}

type Plan = ReturnType<typeof useMapPlan>;

const NO_THREADS: ReadonlyArray<CodebaseMapThread> = [];

/** What was started from the map, leaving out what the server has not created yet. */
function useMapThreads(environmentId: EnvironmentId, projectId: ProjectId) {
  const { data } = useEnvironmentQuery(
    codebaseMapEnvironment.threads({ environmentId, input: { projectId } }),
  );
  return data?.threads.filter(({ title }) => title !== null) ?? NO_THREADS;
}

function useUnsettledThreads(
  environmentId: EnvironmentId,
  threads: ReadonlyArray<CodebaseMapThread>,
) {
  const refOf = ({ threadId }: CodebaseMapThread) => scopeThreadRef(environmentId, threadId);
  const settled = useSettledThreadKeys(threads.map(refOf));
  return threads.filter((thread) => !settled.includes(threadKey(refOf(thread))));
}

export default function CodebaseMapView(props: CodebaseMapViewProps) {
  const { environmentId, cwd, projectId, projectKey, bottomInset } = props;
  const outline = useOutline(environmentId, projectId, cwd);
  const plan = useMapPlan(projectKey, props.newThreadRef, outline);
  // Files change by the second while an agent works. The map catches up once it is done.
  const [revision, setRevision] = useState(props.revision);
  if (plan.builder === null && revision !== props.revision) setRevision(props.revision);
  // Threads elsewhere change files too, and a new outline says that one did.
  const filesRevision = `${revision ?? ""}:${outline.outline?.generatedAt ?? ""}`;
  const files = useEnvironmentQuery(
    outline.loaded
      ? revisionedQuery(
          codebaseMapEnvironment.files({ environmentId, input: { cwd } }),
          filesRevision,
        )
      : null,
  );
  return (
    <div className="absolute inset-0 z-10 bg-background" data-codebase-map>
      {files.data !== null && files.data.files.length > 0 && outline.loaded ? (
        outline.outline === null ? (
          <MapStart outline={outline} bottomInset={bottomInset} />
        ) : (
          <DiffWorkerPoolProvider>
            <LoadedMap
              {...props}
              revision={revision}
              files={files.data}
              drawn={outline.outline}
              outline={outline}
              plan={plan}
            />
          </DiffWorkerPoolProvider>
        )
      ) : (
        <div className="flex size-full flex-col" style={{ paddingBottom: bottomInset }}>
          {files.error !== null ? (
            <Empty size="compact">
              <EmptyHeader>
                <EmptyTitle>
                  <T>The map could not be drawn</T>
                </EmptyTitle>
                <EmptyDescription>{files.error}</EmptyDescription>
              </EmptyHeader>
              <Button size="sm" variant="outline" onClick={files.refresh}>
                <T>Try again</T>
              </Button>
            </Empty>
          ) : files.data !== null && files.data.files.length === 0 ? (
            <Empty size="compact">
              <EmptyHeader>
                <EmptyTitle>
                  <T>Nothing to map yet</T>
                </EmptyTitle>
                <EmptyDescription>
                  <T>Ask for something below. The map fills in as files are added.</T>
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
              <Spinner />
              <T>Drawing the map…</T>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function MapStart({ outline, bottomInset }: { outline: Outline; bottomInset: number }) {
  return (
    <div className="flex size-full flex-col" style={{ paddingBottom: bottomInset }}>
      <Empty size="compact">
        <EmptyHeader>
          <EmptyTitle>
            {outline.running ? <T>Drawing the systems…</T> : <T>See what your app is made of</T>}
          </EmptyTitle>
          <EmptyDescription>
            {outline.running ? (
              <T>
                An agent is reading the project. This can take a few minutes, and you can leave
                meanwhile.
              </T>
            ) : !outline.canWrite ? (
              <T>
                The systems of this project have not been drawn yet, and you do not have permission
                to start that here.
              </T>
            ) : (
              (outline.failure ?? (
                <T>
                  An agent reads the project, draws its working parts and how they connect, and
                  explains how each one works, from whole systems down to things like a retry timer.
                  Then you can add, remove and reconnect them here.
                </T>
              ))
            )}
          </EmptyDescription>
        </EmptyHeader>
        {outline.running ? (
          <Spinner />
        ) : outline.canWrite ? (
          <Button size="sm" onClick={() => outline.write()}>
            <BotIcon />
            {outline.failure === null ? <T>Draw the systems</T> : <T>Try again</T>}
          </Button>
        ) : null}
      </Empty>
    </div>
  );
}

interface EditSession {
  readonly node: MapNode;
  /** The map as it was. Typing changes what the file is made of, which would move the editor. */
  readonly scene: MapScene;
}

function LoadedMap({
  files,
  drawn,
  outline,
  plan,
  projectKey,
  environmentId,
  projectId,
  cwd,
  newThreadRef,
  composerDraftTarget,
  theme,
  revision,
  bottomInset,
  partSlot,
  detailsDocked,
  onInsertText,
  onSend,
  onOpenFile,
}: CodebaseMapViewProps & {
  files: CodebaseMapFiles;
  drawn: CodebaseMapOutline;
  outline: Outline;
  plan: Plan;
}) {
  const gt = useGT();
  const m = useMessages();
  const canWriteFiles = useEnvironmentScope(environmentId, AuthFilesystemWriteScope);
  const navigate = useNavigate();
  const addReviewComment = useComposerDraftStore((store) => store.addReviewComment);
  const removeReviewComment = useComposerDraftStore((store) => store.removeReviewComment);
  const contexts = useComposerDraftStore(
    (store) => store.getComposerDraft(composerDraftTarget)?.reviewComments,
  );
  const inChat = new Set(
    contexts?.flatMap(({ sectionId }) => mapNodeIdOfSection(sectionId) ?? []) ?? [],
  );
  const undoPick = useRef<(() => void) | null>(null);
  const [canvas, setCanvas] = useState({ width: 0, height: 0 });
  const [edit, setEdit] = useState<EditSession | null>(null);

  const liveTree = buildMapTree(files, drawn, plan.edits);
  const tree = edit?.scene.tree ?? liveTree;
  const [opening] = useState(() => {
    const position = mapPositions.get(projectKey);
    const scene: MapScene = { tree: liveTree, contents: new Map(), codeOf: null };
    const focus = position === undefined ? null : findNode(scene, position.focus);
    return {
      camera: restoredCamera(position, scene),
      selected: position?.selected ?? null,
      codeOf: focus === null ? null : (partHiding(focus)?.id ?? null),
    };
  });
  const [codeOf, setCodeOf] = useState(opening.codeOf);
  const [selectedRef, setSelectedRef] = useState(opening.selected);
  const [linkRef, setLinkRef] = useState<LinkRef | null>(null);
  const [connectingRef, setConnectingRef] = useState<MapNodeRef | null>(null);
  const flight = useMapCamera(opening.camera);

  const card = useChatCanvas()?.detailsCardPlacement ?? null;
  const inset = detailsDocked && card !== null ? card.width + card.right + MARGIN : MARGIN;
  const viewport: MapViewport = {
    left: MARGIN,
    top: MARGIN,
    width: Math.max(80, canvas.width - inset - MARGIN),
    height: Math.max(
      80,
      canvas.height -
        bottomInset -
        MARGIN * 2 -
        (plan.edits.length > 0 ? PLAN_BAR_HEIGHT - MARGIN : 0),
    ),
  };
  const camera = flight.camera ?? fitRect(ROOT_RECT, viewport);

  const paths = openFiles({ tree, codeOf }, camera, viewport, canvas);
  const { contents, unreadable, readOnly } = useMapFileContents({
    environmentId,
    cwd,
    paths,
    revision,
  });
  const liveScene: MapScene = { tree, contents, codeOf };
  const scene = edit?.scene ?? liveScene;

  // A map laid out again keeps what was on screen where it was.
  const [shownScene, setShownScene] = useState(scene);
  if (scene.tree !== shownScene.tree || scene.contents !== shownScene.contents) {
    setShownScene(scene);
    if (flight.camera !== null) {
      const focus = focusOf(shownScene, camera, viewport);
      const now = findNode(scene, refOf(focus)) ?? scene.tree.root;
      const from = rectOf(shownScene, focus);
      const to = rectOf(scene, now);
      if (from.x !== to.x || from.y !== to.y || from.width !== to.width) {
        flight.place(followRect(camera, from, to));
      }
    }
  }

  // A box that fills the view keeps filling it when the panel beside the map opens or closes.
  const [shownWidth, setShownWidth] = useState(viewport.width);
  if (viewport.width !== shownWidth) {
    setShownWidth(viewport.width);
    const before = { ...viewport, width: shownWidth };
    const filling = rectOf(scene, focusOf(scene, camera, before));
    if (flight.camera !== null && isSameView(camera, fitRect(filling, before))) {
      flight.place(fitRect(filling, viewport));
    }
  }

  const innermost = focusOf(scene, camera, viewport);
  const focus = edit !== null && isInside(innermost, edit.node) ? edit.node : innermost;
  const sketched = sketchedLinks(scene, plan.edits);
  const marks = marksOf(plan.edits);
  const threads = placeThreads(tree, useMapThreads(environmentId, projectId));
  const openThread = ({ threadId }: Pick<CodebaseMapThread, "threadId">) =>
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(environmentId, threadId)),
    });
  const selectedLink = resolveLink(scene, linkRef, sketched);
  const selected = selectedLink === null ? resolveExact(scene, selectedRef) : null;
  const connecting = resolveExact(scene, connectingRef);
  const changes = countChanges(tree, useChangedPaths(environmentId, cwd));
  const changedIn = (node: MapNode) =>
    node.code === null ? (changes[node.lastFile + 1] ?? 0) - (changes[node.firstFile] ?? 0) : 0;
  const inspected = selected ?? (detailsDocked ? focus : null);
  const isReading =
    inspected !== null && inspected.id === focus.id && isToldInWords(scene, inspected);
  const inspectedThreads = useUnsettledThreads(
    environmentId,
    threads.within.get(inspected?.id ?? "") ?? NO_THREADS,
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- remembers the view for the next map, which can mount before this one is cleaned up
  useEffect(() => {
    mapPositions.set(projectKey, {
      camera,
      focus: refOf(focus),
      focusRect: rectOf(scene, focus),
      selected: selectedRef,
    });
  });

  const [surface, setSurface] = useState<HTMLDivElement | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows the size the browser gives the canvas
  useEffect(() => {
    if (surface === null) return;
    return observeResize(surface, ([entry]) => {
      if (entry) setCanvas({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
  }, [surface]);

  const select = (node: MapNodeRef | null) => {
    setLinkRef(null);
    setSelectedRef(node === null ? null : { id: node.id, path: node.path });
  };
  const enter = (node: MapNode) => {
    if (edit !== null && !isInside(node, edit.node)) setEdit(null);
    setCodeOf(partHiding(node)?.id ?? null);
    flight.fly(rectOf(scene, node), viewport);
  };
  const leave = () => {
    if (connecting !== null) {
      setConnectingRef(null);
      return true;
    }
    if (selectedLink !== null) {
      setLinkRef(null);
      return true;
    }
    if (edit !== null) {
      setEdit(null);
      return true;
    }
    if (focus.id === codeOf) {
      setCodeOf(null);
      return true;
    }
    if (focus.parent === null) {
      if (selectedRef === null) return false;
      setSelectedRef(null);
      return true;
    }
    setSelectedRef(refOf(focus));
    enter(focus.parent);
    return true;
  };
  /** Brings up the part's code, or one of the files it is in. */
  const showCode = (part: MapNode, file: MapNode = part) => {
    select(file);
    enter(file);
    setCodeOf(part.id);
  };
  const move = (
    change: (from: MapCamera) => MapCamera,
    pace: MapPace,
    zoom: MapZoomThrow | null = null,
  ) => {
    if (edit === null) {
      flight.move(change, viewport, pace, zoom);
      return;
    }
    const rect = rectOf(scene, edit.node);
    if (rect.width * change(camera).scale < viewport.width * 0.5) setEdit(null);
    // Nothing can pan back to the file while it is edited, so zooming keeps it in the middle.
    const { x, y } = fitRect(rect, viewport);
    flight.move((from) => ({ ...change(from), x, y }), viewport, pace);
  };
  const zoomBy = (factor: number) => {
    const middle = {
      x: viewport.left + viewport.width / 2,
      y: viewport.top + viewport.height / 2,
    };
    move((from) => zoomAt(from, viewport, middle, factor), "gentle");
  };

  const nameOf = (node: MapNode) => mapNodeName(node, m);
  const place = (node: MapNode) => placeOf(node, nameOf);
  const sketch = (change: (edits: PlanEdits) => PlanEdits) => {
    setEdit(null);
    plan.change(change);
  };
  const selectLink = (link: Pick<SketchedLink, "from" | "to">) => {
    setSelectedRef(null);
    setLinkRef({ from: refOf(link.from), to: refOf(link.to) });
  };
  const add = (container: MapNode, from: MapNode | null) => {
    const id = randomUUID();
    const parent = place(container);
    const added: PlanPlace = {
      id: plannedPartId(id),
      path: null,
      name: gt`New part`,
      trail: container.parent === null ? [] : [...parent.trail, parent],
      files: [],
      moreFiles: 0,
      code: null,
    };
    sketch((edits) => {
      const next = planAdd(edits, id, parent);
      return from === null
        ? next
        : planConnection(next, randomUUID(), { from: place(from), to: added, label: "" });
    });
    select(added);
    if (!isInside(focus, container)) enter(container);
  };
  const connect = (from: MapNode, to: MapNode) => {
    setConnectingRef(null);
    if (!canSketch(to) || isInside(from, to) || isInside(to, from)) return;
    sketch((edits) =>
      planConnection(edits, randomUUID(), { from: place(from), to: place(to), label: "" }),
    );
    selectLink({ from, to });
  };
  const toggleLink = (link: SketchedLink) => {
    const { edit: planned } = link;
    if (planned?.type === "connect") setLinkRef(null);
    sketch((edits) =>
      planned === null
        ? planDisconnection(edits, randomUUID(), {
            from: place(link.from),
            to: place(link.to),
            label: link.labels.join(", "),
          })
        : undoEdit(edits, planned.id),
    );
  };
  const reconnect = (link: SketchedLink, end: "from" | "to", node: MapNode) => {
    const next = { from: link.from, to: link.to, [end]: node };
    const before = {
      from: place(link.from),
      to: place(link.to),
      label: link.labels.join(", "),
    };
    sketch((edits) =>
      planReconnection(edits, [randomUUID(), randomUUID()], before, {
        from: place(next.from),
        to: place(next.to),
      }),
    );
    selectLink(next);
  };
  const remove = (node: MapNode) => {
    if (node.kind === "planned") select(null);
    sketch((edits) => planRemoval(edits, randomUUID(), place(node)));
  };
  const removeSelection = () => {
    if (plan.locked) return false;
    if (selectedLink !== null) {
      if (selectedLink.edit?.type !== "disconnect") toggleLink(selectedLink);
    } else if (selected !== null && canSketch(selected)) {
      if (marks.get(selected.id)?.removal == null) remove(selected);
    } else return false;
    return true;
  };
  const takeBack = (planned: PlanEdit) => sketch((edits) => undoEdit(edits, planned.id));
  const showEdit = (planned: PlanEdit) => {
    if ("label" in planned) {
      const from = findNode(scene, planned.from);
      setSelectedRef(null);
      setLinkRef({ from: planned.from, to: planned.to });
      if (from?.parent != null) enter(from.parent);
      return;
    }
    const ref =
      planned.type === "add" ? { id: plannedPartId(planned.id), path: null } : planned.target;
    const node = findNode(scene, ref);
    if (node === null) return;
    select(node);
    enter(node.parent ?? node);
  };
  const build = () => {
    const unnamed = unnamedAddition(plan.edits);
    if (unnamed !== undefined) {
      showEdit(unnamed);
      toastManager.add({ type: "info", title: gt`Say what the new part is first` });
      return;
    }
    if (!onSend(describePlan(plan.edits), placesOfPlan(plan.edits))) return;
    setMapPlanPhase(projectKey, { type: "building", thread: newThreadRef });
  };
  const discard = () => {
    select(null);
    sketch(() => []);
    toastManager.add({
      type: "info",
      title: gt`Sketch discarded`,
      actionProps: { children: gt`Undo`, onClick: () => undoMapPlan(projectKey) },
    });
  };

  /** The app itself is what every message is about, and a sketched part has no code yet. */
  const canGoInChat = (node: MapNode) => node.parent !== null && node.kind !== "planned";
  const setInChat = (node: MapNode, isIn: boolean) => {
    if (!isIn) {
      removeReviewComment(composerDraftTarget, mapPartContextId(node.id));
      return;
    }
    const context = buildMapPartContext(place(node), node.summary);
    const reference = formatInlineContextReference(reviewCommentContextReference(context));
    if (!onInsertText(`${reference} `)) return;
    addReviewComment(composerDraftTarget, context, { appendReference: false });
  };
  const toggleInChat = (node: MapNode) => setInChat(node, !inChat.has(node.id));
  const pick = (node: MapNode) => {
    undoPick.current = null;
    const isAdded = inChat.has(node.id);
    // Inside the box that fills the view, a click is on its background.
    if (!canGoInChat(node) || node === focus || (isAdded && selected !== node)) {
      select(node);
      return;
    }
    toggleInChat(node);
    select(isAdded ? null : node);
    undoPick.current = () => setInChat(node, isAdded);
  };
  const explain = (node: MapNode) => outline.write({ explain: true, partId: partIdOf(node) ?? "" });
  const openFile = (node: MapNode) => {
    if (node.path !== null) {
      onOpenFile?.(node.path, node.code === null ? undefined : node.code.start + 1);
    }
  };
  const isEditable = (node: MapNode) =>
    canWriteFiles &&
    (node.kind === "file" || node.kind === "code") &&
    scene.contents.has(node.path ?? "") &&
    !readOnly.has(node.path ?? "");
  const beginEdit = (node: MapNode) => {
    enter(node);
    setSelectedRef(refOf(node));
    setCodeOf(codeOf);
    setEdit({ node, scene });
  };

  return (
    <div className="flex size-full flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b ps-3 pe-2">
        <nav aria-label={gt`Levels`} className="min-w-0 flex-1 overflow-hidden">
          <ol className="flex min-w-0 items-center gap-1">
            {pathTo(focus).map((node, index) => {
              const isFocus = node.id === focus.id;
              return (
                <li
                  key={node.id}
                  className={cn("flex min-w-0 items-center gap-1", isFocus && "shrink-0 max-w-2/5")}
                >
                  {index > 0 ? (
                    <span aria-hidden className="text-muted-foreground/50 rtl:-scale-x-100">
                      ›
                    </span>
                  ) : null}
                  <button
                    type="button"
                    aria-current={isFocus ? "location" : undefined}
                    className={cn(
                      "flex min-w-0 flex-col rounded-md px-1.5 py-0.5 text-start outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                      isFocus ? "text-foreground" : "text-muted-foreground",
                    )}
                    onClick={() => {
                      select(null);
                      enter(node);
                    }}
                  >
                    <span className="truncate text-3xs text-muted-foreground">
                      {mapLevelLabel(node, m)}
                    </span>
                    <span dir="auto" className="max-w-full truncate text-xs font-medium">
                      {mapNodeName(node, m)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
        <div className="w-44 shrink-0 max-md:hidden">
          <MapSearch
            tree={tree}
            theme={theme}
            onFound={(node) => {
              select(node);
              enter(node);
            }}
          />
        </div>
        <OutlineControls outline={outline} />
      </div>
      <div ref={setSurface} className="relative min-h-0 flex-1 overflow-hidden">
        {canvas.width > 0 ? (
          <MapCanvas
            scene={scene}
            camera={camera}
            viewport={viewport}
            canvas={canvas}
            theme={theme}
            selected={selected}
            selectedLink={selectedLink}
            marks={marks}
            plannedIn={plannedInside(scene, plan.edits)}
            planned={sketched}
            locked={plan.locked}
            connecting={connecting}
            whole={edit?.node ?? null}
            changedIn={changedIn}
            environmentId={environmentId}
            threads={threads}
            onOpenThread={openThread}
            onSelect={select}
            inChat={inChat}
            onPick={pick}
            onToggleInChat={(node) => {
              if (canGoInChat(node)) toggleInChat(node);
            }}
            onOpen={(node) => {
              undoPick.current?.();
              undoPick.current = null;
              select(node);
              enter(node);
            }}
            onEnter={(node) => {
              select(node);
              enter(node);
            }}
            onSelectLink={selectLink}
            onConnect={connect}
            onExtend={(from, container) => add(container, from)}
            onReconnect={reconnect}
            onMoveInto={(node, container) => {
              const { parent } = node;
              if (parent === null) return;
              sketch((edits) =>
                planMove(edits, randomUUID(), place(node), place(parent), place(container)),
              );
              select(node);
            }}
            onRemove={removeSelection}
            onUndo={() => undoMapPlan(projectKey)}
            onLeave={leave}
            onEndEdit={() => setEdit(null)}
            onMove={move}
            onGrab={flight.grab}
            onRelease={(velocity, zoom) => flight.release(velocity, viewport, zoom)}
            renderLeaf={(node, height, isAtRest) => {
              if (isToldInWords(scene, node)) {
                return (
                  <MapExplanation
                    environmentId={environmentId}
                    cwd={cwd}
                    revision={revision}
                    node={node}
                    files={tree.files.slice(node.firstFile, node.lastFile + 1)}
                    theme={theme}
                    isAtRest={isAtRest}
                    running={outline.running}
                    onExplain={outline.canWrite ? explain : null}
                    onOpenFile={onOpenFile}
                    onEnterFile={(file) => showCode(node, file)}
                  />
                );
              }
              if (node.path === null) {
                return (
                  <div className="flex flex-1 items-center justify-center p-4 text-center text-xs text-balance text-muted-foreground">
                    <span dir="auto">
                      {node.role === "outside" ? (
                        <T>Runs outside this project, so there is nothing further inside.</T>
                      ) : (
                        <T>Nothing inside yet.</T>
                      )}
                    </span>
                  </div>
                );
              }
              const { path } = node;
              const text = scene.contents.get(path);
              if (text === undefined) {
                return (
                  <div className="flex flex-1 items-center justify-center gap-2 p-4 text-center text-xs text-muted-foreground">
                    {unreadable.has(path) ? (
                      <T>This file has no text to show here.</T>
                    ) : (
                      <Spinner />
                    )}
                  </div>
                );
              }
              const code = { environmentId, cwd, node, theme, contents: text };
              return (
                <div className="flex min-h-0 flex-1 flex-col select-text">
                  {edit?.node.id === node.id ? (
                    <MapCodeEditor {...code} onFileReplaced={() => setEdit(null)} />
                  ) : (
                    <MapCode {...code} height={height} isAtRest={isAtRest} />
                  )}
                </div>
              );
            }}
            renderActions={(node) =>
              edit?.node.id === node.id ? (
                <Button size="xs" onClick={() => setEdit(null)}>
                  <CheckIcon />
                  <T>Done</T>
                </Button>
              ) : (
                <>
                  {isInnermostPart(node) && fileCount(node) > 0 ? (
                    isToldInWords(scene, node) ? (
                      <Button size="xs" variant="outline" onClick={() => showCode(node)}>
                        <CodeIcon />
                        <T>Show code</T>
                      </Button>
                    ) : (
                      <Button size="xs" variant="outline" onClick={() => setCodeOf(null)}>
                        <BookOpenTextIcon />
                        <T>How it works</T>
                      </Button>
                    )
                  ) : null}
                  {!plan.locked && edit === null && containerAt(scene, node) === node ? (
                    <Button size="xs" variant="outline" onClick={() => add(node, null)}>
                      <PlusIcon />
                      <T context="verb, adds a part to the map">Add</T>
                    </Button>
                  ) : null}
                  {isEditable(node) ? (
                    <Button size="xs" variant="outline" onClick={() => beginEdit(node)}>
                      <PencilIcon />
                      <T context="verb, edits code">Edit</T>
                    </Button>
                  ) : null}
                </>
              )
            }
          />
        ) : null}
        {connecting !== null ? (
          <div
            className="pointer-events-none absolute top-4 flex justify-center"
            style={{ left: viewport.left, width: viewport.width }}
          >
            <div
              role="status"
              className="pointer-events-auto flex items-center gap-2 rounded-full border bg-popover py-1 ps-3 pe-1 text-xs text-popover-foreground shadow-md"
            >
              <span dir="auto">
                <T>
                  Click the part that <Var>{mapNodeName(connecting, m)}</Var> should use
                </T>
              </span>
              <Button size="xs" variant="ghost" onClick={() => setConnectingRef(null)}>
                <T>Cancel</T>
              </Button>
            </div>
          </div>
        ) : null}
        {partSlot !== null
          ? createPortal(
              selectedLink !== null ? (
                <MapLinkInspector
                  key={linkKey(selectedLink)}
                  link={selectedLink}
                  theme={theme}
                  locked={plan.locked}
                  onEnter={(node) => {
                    select(node);
                    enter(node);
                  }}
                  onToggle={toggleLink}
                  onLabel={(link, label) =>
                    sketch((edits) => updateEdit(edits, link.edit?.id ?? "", { label }))
                  }
                  onClose={() => setLinkRef(null)}
                />
              ) : inspected !== null && (detailsDocked || !isReading) ? (
                <MapInspector
                  key={inspected.id}
                  node={inspected}
                  threads={
                    inspectedThreads.length > 0 ? (
                      <MapThreadList
                        environmentId={environmentId}
                        nodeId={inspected.id}
                        threads={inspectedThreads}
                        onOpen={openThread}
                      />
                    ) : null
                  }
                  mark={marks.get(inspected.id)}
                  links={linksOf(scene, inspected, sketched)}
                  isEntered={inspected.id === focus.id}
                  isTold={isReading}
                  onExplain={outline.canWrite ? explain : null}
                  theme={theme}
                  locked={plan.locked}
                  splitting={outline.running}
                  onEnter={(node) => {
                    select(node);
                    enter(node);
                  }}
                  onToggleLink={toggleLink}
                  onDescribe={(node, patch) =>
                    sketch((edits) =>
                      updateEdit(edits, node.id.slice(plannedPartId("").length), patch),
                    )
                  }
                  onAdd={(node) => add(containerAt(scene, node), null)}
                  onConnect={canSketch(inspected) ? (node) => setConnectingRef(refOf(node)) : null}
                  onRemove={canSketch(inspected) ? remove : null}
                  onTakeBack={takeBack}
                  onSplit={
                    partIdOf(inspected) !== null &&
                    !inspected.children.some((child) => partIdOf(child) !== null) &&
                    outline.canWrite &&
                    fileCount(inspected) > 0
                      ? (node) => outline.write({ partId: partIdOf(node) ?? "" })
                      : null
                  }
                  inChat={inChat.has(inspected.id)}
                  onToggleInChat={canGoInChat(inspected) ? toggleInChat : null}
                  onOpenFile={
                    onOpenFile !== null && inspected.path !== null && inspected.kind !== "folder"
                      ? openFile
                      : null
                  }
                  onEdit={
                    edit?.node.id !== inspected.id && isEditable(inspected) ? beginEdit : null
                  }
                />
              ) : null,
              partSlot,
            )
          : null}
        <div
          className="pointer-events-none absolute flex items-end justify-between gap-2 *:pointer-events-auto"
          style={{ left: viewport.left, width: viewport.width, bottom: bottomInset + 8 }}
        >
          <Group orientation="vertical">
            <Button
              size="icon-sm"
              variant="outline"
              aria-label={gt`Zoom in`}
              onClick={() => zoomBy(1.6)}
            >
              <PlusIcon />
            </Button>
            <Button
              size="icon-sm"
              variant="outline"
              aria-label={gt`Zoom out`}
              onClick={() => zoomBy(1 / 1.6)}
            >
              <MinusIcon />
            </Button>
            <Button
              size="icon-sm"
              variant="outline"
              aria-label={gt`Show the whole app`}
              onClick={() => {
                select(null);
                enter(tree.root);
              }}
            >
              <MaximizeIcon />
            </Button>
          </Group>
          {plan.edits.length > 0 ? (
            <MapPlanBar
              edits={plan.edits}
              phase={plan.phase}
              onShow={showEdit}
              onUndo={takeBack}
              onDiscard={discard}
              onBuild={build}
              onShowThread={() => {
                if (plan.builder !== null) openThread(plan.builder);
              }}
              onReopen={() => setMapPlanPhase(projectKey, { type: "sketching" })}
            />
          ) : null}
          <span />
        </div>
      </div>
    </div>
  );
}

function OutlineControls({ outline }: { outline: Outline }) {
  const gt = useGT();
  if (outline.running) {
    return (
      <span
        role="status"
        className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground"
      >
        <Spinner />
        <T>Updating the map…</T>
      </span>
    );
  }
  if (!outline.canWrite) return null;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          size="icon-xs"
          variant={outline.failure === null ? "ghost" : "warning-outline"}
          aria-label={gt`Draw the systems again`}
          onClick={() => outline.write()}
        />
      }
      label={outline.failure ?? gt`Draw the systems again`}
    >
      <RefreshCwIcon />
    </SharedTooltipTrigger>
  );
}
