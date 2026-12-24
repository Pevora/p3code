import {
  type MapMark,
  type MapNode,
  partIdOf,
  type PlanEdit,
  type SketchedLink,
} from "@t3tools/client-runtime/codebase-map";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  ArrowRightIcon,
  BotIcon,
  CableIcon,
  EllipsisIcon,
  FileTextIcon,
  MessageSquarePlusIcon,
  MessageSquareXIcon,
  PencilIcon,
  PlusIcon,
  SplitIcon,
  Trash2Icon,
  Undo2Icon,
  XIcon,
  ZoomInIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { DraftInput } from "~/components/ui/draft-input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { ScrollArea } from "~/components/ui/scroll-area";
import { cn } from "~/lib/utils";

import { THREAD_DETAILS_PANEL_HALF_HOVER_SURFACE_CLASS } from "../chat/threadDetailsPanelStyles";
import { MapNodeIcon, mapNodeName } from "./mapNodePresentation";
import { MapNoteField } from "./MapNoteField";

const LONGEST_LIST = 40;

interface PartAction {
  readonly key: string;
  readonly icon: ReactNode;
  readonly label: string;
  readonly onClick: () => void;
  readonly variant?: "default" | "destructive";
  readonly disabled?: boolean;
}

/** The part of the thread details card that is about the map. */
function Part({
  label,
  header,
  children,
  actions,
}: {
  label: string;
  header: {
    readonly level: string;
    readonly title: ReactNode;
    readonly onClose: () => void;
  } | null;
  children: ReactNode;
  /** The first two are buttons, the rest are in a menu. */
  actions: ReadonlyArray<PartAction>;
}) {
  const gt = useGT();
  const shown = actions.slice(0, 2);
  const more = actions.slice(2);
  return (
    <section
      aria-label={label}
      className={cn("flex min-h-0 flex-col", header === null && "pt-1.5")}
    >
      {header !== null ? (
        <div className="flex shrink-0 items-start gap-0.5 ps-4.5 pe-2.5 pt-3">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-2xs text-muted-foreground">{header.level}</span>
            {header.title}
          </div>
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Clear selection`}
            onClick={header.onClose}
          >
            <XIcon />
          </Button>
        </div>
      ) : null}
      <ScrollArea scrollFade className="min-h-0">
        {children}
      </ScrollArea>
      {shown.length > 0 ? (
        <div className="flex shrink-0 flex-wrap gap-1.5 px-4.5 pt-1.5 pb-3">
          {shown.map((action) => (
            <Button
              key={action.key}
              size="xs"
              variant={action.variant === "destructive" ? "destructive-outline" : "outline"}
              disabled={action.disabled ?? false}
              onClick={action.onClick}
            >
              {action.icon}
              {action.label}
            </Button>
          ))}
          {more.length > 0 ? (
            <Menu>
              <MenuTrigger
                render={
                  <Button size="icon-xs" variant="ghost-muted" aria-label={gt`More actions`} />
                }
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end">
                {more.map((action) => (
                  <MenuItem
                    key={action.key}
                    variant={action.variant ?? "default"}
                    disabled={action.disabled ?? false}
                    onClick={action.onClick}
                  >
                    {action.icon}
                    {action.label}
                  </MenuItem>
                ))}
              </MenuPopup>
            </Menu>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

interface Row {
  readonly key: string;
  readonly node: MapNode;
  readonly detail: string;
  readonly link: SketchedLink;
}

function NodeList({
  title,
  rows,
  theme,
  onEnter,
  onToggleLink,
}: {
  title: string;
  rows: ReadonlyArray<Row>;
  theme: "light" | "dark";
  onEnter: (node: MapNode) => void;
  /** Takes a connection away, or puts it back. */
  onToggleLink: ((link: SketchedLink) => void) | null;
}) {
  const gt = useGT();
  const m = useMessages();
  if (rows.length === 0) return null;
  return (
    <section className="flex min-w-0 flex-col px-2 pb-1">
      <h3 className="flex gap-1.5 px-2.5 pt-2 pb-1 text-2xs font-medium text-muted-foreground">
        {title}
        <span className="tabular-nums opacity-70">{rows.length}</span>
      </h3>
      {rows.slice(0, LONGEST_LIST).map(({ key, node, detail, link }) => {
        const isGone = link.edit?.type === "disconnect";
        const name = mapNodeName(node, m);
        return (
          <div
            key={key}
            className={cn(
              "group/row flex min-w-0 items-center rounded-lg pe-1.5",
              THREAD_DETAILS_PANEL_HALF_HOVER_SURFACE_CLASS,
            )}
          >
            <button
              type="button"
              className="flex min-h-7 min-w-0 flex-1 items-center gap-2.5 rounded-lg py-1 ps-2.5 text-start text-xs text-foreground/80 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              onClick={() => onEnter(node)}
            >
              <MapNodeIcon node={node} theme={theme} className="size-4" />
              <span className={cn("flex min-w-0 flex-col", isGone && "line-through opacity-60")}>
                <span dir="auto" className="truncate">
                  {name}
                </span>
                {detail !== "" ? (
                  <span dir="auto" className="truncate text-2xs text-muted-foreground">
                    {detail}
                  </span>
                ) : null}
              </span>
            </button>
            {onToggleLink !== null ? (
              <span
                className={cn(
                  !isGone && "opacity-0 group-hover/row:opacity-100 focus-within:opacity-100",
                )}
              >
                <Button
                  size="icon-micro"
                  variant="ghost-muted"
                  aria-label={
                    isGone ? gt`Keep connection to ${{ name }}` : gt`Disconnect ${{ name }}`
                  }
                  onClick={() => onToggleLink(link)}
                >
                  {isGone ? <Undo2Icon /> : <XIcon />}
                </Button>
              </span>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}

const linkRow = (link: SketchedLink, end: "from" | "to"): Row => ({
  key: `${link.edit?.id ?? ""}${link[end].id}`,
  node: link[end],
  detail: link.labels.join(", "),
  link,
});

/** What a node touches, and what can be done with it. */
export function MapInspector({
  node,
  mark,
  threads,
  links,
  theme,
  isEntered,
  isTold,
  onExplain,
  locked,
  splitting,
  onEnter,
  onToggleLink,
  onDescribe,
  onAdd,
  onConnect,
  onRemove,
  onTakeBack,
  onSplit,
  inChat,
  onToggleInChat,
  onOpenFile,
  onEdit,
}: {
  node: MapNode;
  mark: MapMark | undefined;
  /** The threads about it, or about anything in it. Null when there are none. */
  threads: ReactNode;
  links: {
    readonly uses: ReadonlyArray<SketchedLink>;
    readonly usedBy: ReadonlyArray<SketchedLink>;
  };
  /** The view is at this node already. */
  isEntered: boolean;
  /** The map itself says how it works at the moment. */
  isTold: boolean;
  onExplain: ((node: MapNode) => void) | null;
  theme: "light" | "dark";
  locked: boolean;
  splitting: boolean;
  onEnter: (node: MapNode) => void;
  onToggleLink: (link: SketchedLink) => void;
  /** Names an added part, or says what it does. */
  onDescribe: (node: MapNode, patch: { readonly name?: string; readonly summary?: string }) => void;
  onAdd: (node: MapNode) => void;
  onConnect: ((node: MapNode) => void) | null;
  onRemove: ((node: MapNode) => void) | null;
  onTakeBack: (edit: PlanEdit) => void;
  onSplit: ((node: MapNode) => void) | null;
  /** The message being written has it as context. */
  inChat: boolean;
  onToggleInChat: ((node: MapNode) => void) | null;
  onOpenFile: ((node: MapNode) => void) | null;
  onEdit: ((node: MapNode) => void) | null;
}) {
  const gt = useGT();
  const isPlanned = node.kind === "planned";
  const removal = mark?.removal ?? null;
  const canChange = removal === null && !locked;
  const candidates: ReadonlyArray<PartAction | false> = [
    removal !== null &&
      !locked && {
        key: "keep",
        icon: <Undo2Icon />,
        label: gt`Keep it`,
        onClick: () => onTakeBack(removal),
      },
    !isEntered &&
      !isPlanned && {
        key: "enter",
        icon: <ZoomInIcon />,
        label: gt`Zoom in`,
        onClick: () => onEnter(node),
      },
    onToggleInChat !== null && {
      key: "chat",
      icon: inChat ? <MessageSquareXIcon /> : <MessageSquarePlusIcon />,
      label: inChat ? gt`Remove from chat` : gt`Add to chat`,
      onClick: () => onToggleInChat(node),
    },
    onEdit !== null && {
      key: "edit",
      icon: <PencilIcon />,
      label: gt`Edit code`,
      onClick: () => onEdit(node),
    },
    onOpenFile !== null && {
      key: "open",
      icon: <FileTextIcon />,
      label: gt`Open file`,
      onClick: () => onOpenFile(node),
    },
    onExplain !== null &&
      !isTold &&
      node.howItWorks.length === 0 &&
      partIdOf(node) !== null && {
        key: "explain",
        icon: <BotIcon />,
        label: gt`Explain how it works`,
        disabled: splitting,
        onClick: () => onExplain(node),
      },
    onSplit !== null && {
      key: "split",
      icon: <SplitIcon />,
      label: gt`Show smaller parts`,
      disabled: splitting,
      onClick: () => onSplit(node),
    },
    canChange && {
      key: "add",
      icon: <PlusIcon />,
      label: gt`Add a part`,
      onClick: () => onAdd(node),
    },
    canChange &&
      onConnect !== null && {
        key: "connect",
        icon: <CableIcon />,
        label: gt`Connect to…`,
        onClick: () => onConnect(node),
      },
    canChange &&
      onRemove !== null && {
        key: "remove",
        icon: <Trash2Icon />,
        label: gt`Remove`,
        variant: "destructive",
        onClick: () => onRemove(node),
      },
  ];
  const actions = candidates.filter((action) => action !== false);
  // The card hides while its slot is empty, so with nothing to show this must draw nothing.
  if (
    actions.length === 0 &&
    threads === null &&
    links.uses.length === 0 &&
    links.usedBy.length === 0 &&
    !isPlanned &&
    node.path === null &&
    node.howItWorks.length === 0 &&
    mark?.move == null
  ) {
    return null;
  }
  return (
    <Part label={gt`About this part`} header={null} actions={actions}>
      <div className="flex flex-col gap-1.5 px-4.5 not-empty:pt-1.5 not-empty:pb-2">
        {isPlanned ? (
          <>
            <DraftInput
              size="sm"
              autoFocus={node.name === ""}
              aria-label={gt`Name of the new part`}
              placeholder={gt`Name, like “Retry timer”`}
              value={node.name}
              disabled={locked}
              onCommit={(name) => onDescribe(node, { name })}
            />
            <MapNoteField
              label={gt`What the new part does`}
              placeholder={gt`What should it do?`}
              value={node.summary}
              disabled={locked}
              onCommit={(summary) => onDescribe(node, { summary })}
            />
          </>
        ) : (
          node.path !== null && (
            <code className="text-2xs break-all text-muted-foreground">
              {node.code === null
                ? node.path
                : `${node.path}:${node.code.start + 1}-${node.code.end}`}
            </code>
          )
        )}
        {mark?.move != null ? (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span dir="auto" className="min-w-0 flex-1 truncate">
              <T>
                Moved from <Var>{mark.move.from.name}</Var>
              </T>
            </span>
            {locked ? null : (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  if (mark.move !== null) onTakeBack(mark.move);
                }}
              >
                <Undo2Icon />
                <T>Move back</T>
              </Button>
            )}
          </div>
        ) : null}
      </div>
      {!isTold && node.howItWorks.length > 0 ? (
        <section className="flex min-w-0 flex-col gap-2 px-4.5 pb-2">
          <h3 className="pt-1 text-2xs font-medium text-muted-foreground">
            <T>How it works</T>
          </h3>
          {node.howItWorks.map(({ text }) => (
            <p
              key={text}
              dir="auto"
              className="text-xs leading-relaxed text-pretty text-foreground/80"
            >
              {text}
            </p>
          ))}
        </section>
      ) : null}
      {threads}
      <NodeList
        title={gt`Uses`}
        rows={links.uses.map((link) => linkRow(link, "to"))}
        theme={theme}
        onEnter={onEnter}
        onToggleLink={locked ? null : onToggleLink}
      />
      <NodeList
        title={gt`Used by`}
        rows={links.usedBy.map((link) => linkRow(link, "from"))}
        theme={theme}
        onEnter={onEnter}
        onToggleLink={locked ? null : onToggleLink}
      />
    </Part>
  );
}

/** One connection: what happens in it, and ways to change that. */
export function MapLinkInspector({
  link,
  theme,
  locked,
  onEnter,
  onToggle,
  onLabel,
  onClose,
}: {
  link: SketchedLink;
  theme: "light" | "dark";
  locked: boolean;
  onEnter: (node: MapNode) => void;
  onToggle: (link: SketchedLink) => void;
  onLabel: (link: SketchedLink, label: string) => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const isGone = link.edit?.type === "disconnect";
  const end = (node: MapNode) => (
    <Button
      size="xs"
      variant="outline"
      className="min-w-0 max-w-full"
      onClick={() => onEnter(node)}
    >
      <MapNodeIcon node={node} theme={theme} />
      <span dir="auto" className="min-w-0 truncate">
        {mapNodeName(node, m)}
      </span>
    </Button>
  );
  return (
    <Part
      label={gt`About this connection`}
      header={{
        level: link.edit?.type === "connect" ? gt`New connection` : gt`Connection`,
        title: (
          <h2 dir="auto" className={cn("text-sm font-bold break-words", isGone && "line-through")}>
            {mapNodeName(link.from, m)} → {mapNodeName(link.to, m)}
          </h2>
        ),
        onClose,
      }}
      actions={
        locked
          ? []
          : [
              {
                key: "toggle",
                icon: isGone ? <Undo2Icon /> : <Trash2Icon />,
                label: isGone ? gt`Keep it` : gt`Remove`,
                variant: isGone ? "default" : "destructive",
                onClick: () => onToggle(link),
              },
            ]
      }
    >
      <div className="flex flex-col gap-2 px-4.5 pt-1 pb-2 text-xs">
        <div className="flex min-w-0 flex-col items-start gap-1">
          {end(link.from)}
          {link.edit?.type === "connect" ? (
            <DraftInput
              size="sm"
              autoFocus={link.labels.length === 0}
              aria-label={gt`What the first part does with the second`}
              placeholder={gt`does what? Like “saves orders in”`}
              value={link.labels[0] ?? ""}
              disabled={locked}
              onCommit={(label) => onLabel(link, label)}
            />
          ) : link.labels.length > 0 ? (
            <ul className="ps-2 text-muted-foreground">
              {link.labels.map((label) => (
                <li key={label} dir="auto">
                  {label}
                </li>
              ))}
            </ul>
          ) : (
            <span className="flex items-center gap-1 ps-2 text-muted-foreground">
              <ArrowRightIcon aria-hidden className="size-3.5" />
              <T>uses code from</T>
            </span>
          )}
          {end(link.to)}
        </div>
        {locked || isGone ? null : (
          <p className="text-2xs text-muted-foreground">
            <T>Drag either end of the arrow to connect something else.</T>
          </p>
        )}
      </div>
    </Part>
  );
}
