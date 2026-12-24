import { type MapNode, partIdOf } from "@t3tools/client-runtime/codebase-map";
import type { CodebaseMapPartKind } from "@t3tools/contracts";
import { type Msg, msg } from "gt-react";
import {
  AppWindowIcon,
  BlocksIcon,
  CloudIcon,
  CogIcon,
  ComponentIcon,
  DatabaseIcon,
  FlaskConicalIcon,
  MonitorIcon,
  SquareDashedIcon,
  WrenchIcon,
  BoxIcon,
  BracesIcon,
  CodeIcon,
  FilesIcon,
  HeadingIcon,
  ImportIcon,
  LayersIcon,
  type LucideIcon,
  SquareFunctionIcon,
  VariableIcon,
} from "lucide-react";

import type { MessageResolver } from "~/i18n/messages";
import { cn } from "~/lib/utils";

import { PierreEntryIcon } from "../chat/PierreEntryIcon";

const CODE_KINDS = {
  function: {
    icon: SquareFunctionIcon,
    label: msg({ context: "level of the codebase map" })`Function`,
  },
  class: { icon: BoxIcon, label: msg({ context: "level of the codebase map" })`Class` },
  type: { icon: BracesIcon, label: msg({ context: "level of the codebase map" })`Type` },
  value: { icon: VariableIcon, label: msg({ context: "level of the codebase map" })`Value` },
  section: { icon: HeadingIcon, label: msg({ context: "level of the codebase map" })`Section` },
  imports: { icon: ImportIcon, label: msg("Imports") },
  lines: { icon: CodeIcon, label: msg({ context: "level of the codebase map" })`Code` },
} satisfies Record<
  NonNullable<MapNode["code"]>["kind"],
  { readonly icon: LucideIcon; readonly label: string | Msg }
>;

const ROLES = {
  screen: {
    icon: MonitorIcon,
    label: msg({ context: "kind of part on the codebase map" })`Screen`,
  },
  logic: { icon: CogIcon, label: msg({ context: "kind of part on the codebase map" })`Logic` },
  data: { icon: DatabaseIcon, label: msg({ context: "kind of part on the codebase map" })`Data` },
  outside: {
    icon: CloudIcon,
    label: msg({ context: "kind of part on the codebase map" })`Outside service`,
  },
  support: {
    icon: WrenchIcon,
    label: msg({ context: "kind of part on the codebase map" })`Support`,
  },
} satisfies Record<
  CodebaseMapPartKind,
  { readonly icon: LucideIcon; readonly label: string | Msg }
>;

/** The name of a node's level, as in "System" or "Function". */
export function mapLevelLabel(node: MapNode, m: MessageResolver): string {
  if (node.code !== null) return m(CODE_KINDS[node.code.kind].label);
  if (node.role !== null && partIdOf(node) !== null) return m(ROLES[node.role].label);
  switch (node.kind) {
    case "app":
      return m(msg({ context: "level of the codebase map" })`App`);
    case "part":
      return m(msg({ context: "level of the codebase map" })`Part`);
    case "folder":
      return m(msg("Folder"));
    case "file":
      return node.role === null
        ? m(msg("File"))
        : m(msg({ context: "level of the codebase map" })`Piece`);
    case "planned":
      return m(msg({ context: "level of the codebase map" })`New part`);
    case "tests":
    case "hidden":
      return m(msg({ context: "level of the codebase map" })`Group`);
    case "group":
      return node.name === ""
        ? m(msg("Files"))
        : m(msg({ context: "level of the codebase map" })`Group`);
    case "rest":
    case "code":
      return m(msg("Files"));
  }
}

export function mapNodeName(node: MapNode, m: MessageResolver): string {
  if (node.name !== "") return node.name;
  if (node.kind === "rest") return m(msg("Everything else"));
  if (node.kind === "tests") return m(msg("Tests"));
  return node.kind === "hidden" ? m(msg("Hidden folders")) : mapLevelLabel(node, m);
}

export function MapNodeIcon({
  node,
  theme,
  className,
}: {
  node: MapNode;
  theme: "light" | "dark";
  className?: string;
}) {
  const isPart = partIdOf(node) !== null;
  if (
    (node.kind === "file" || node.kind === "folder") &&
    node.path !== null &&
    node.role === null
  ) {
    return (
      <PierreEntryIcon
        pathValue={node.path}
        kind={node.kind === "file" ? "file" : "directory"}
        theme={theme}
        className={cn("shrink-0", className)}
      />
    );
  }
  const Icon =
    node.code !== null
      ? CODE_KINDS[node.code.kind].icon
      : isPart && node.role !== null
        ? ROLES[node.role].icon
        : node.kind === "file"
          ? ComponentIcon
          : node.kind === "planned"
            ? SquareDashedIcon
            : node.kind === "tests"
              ? FlaskConicalIcon
              : node.kind === "app"
                ? AppWindowIcon
                : node.kind === "part"
                  ? BlocksIcon
                  : node.kind === "hidden" || (node.kind === "group" && node.name !== "")
                    ? LayersIcon
                    : FilesIcon;
  return <Icon aria-hidden className={cn("size-4 shrink-0 text-icon-muted", className)} />;
}
