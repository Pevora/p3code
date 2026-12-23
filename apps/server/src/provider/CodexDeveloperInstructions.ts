import type { AgentFeedbackMode } from "@t3tools/contracts";
import type { V2TurnStartParams__AdditionalContextEntry } from "effect-codex-app-server/schema";
import {
  buildProjectInstructions,
  buildRuntimeInstructions,
} from "@t3tools/provider-core/server/runtimeInstructions";

import {
  T3_CODE_BROWSER_TOOL_INSTRUCTIONS,
  T3_CODE_DEVICE_TOOL_INSTRUCTIONS,
  t3CodeOrchestrationSections,
} from "@t3tools/provider-core/server/orchestrationInstructions";

/** Codex silently truncates additionalContext values over 1,000 tokens, counted as UTF-8 bytes / 4. */
export const CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES = 4_000;

export interface T3CodeToolAvailability {
  readonly browser: boolean;
  readonly device: boolean;
  readonly nativeSubagents?: boolean;
  readonly homeWidgets?: boolean;
}

const normalizeAvailability = (
  availability: boolean | T3CodeToolAvailability,
): T3CodeToolAvailability =>
  typeof availability === "boolean" ? { browser: availability, device: false } : availability;

/** Instructions for unavailable tools would steer the model away from its remaining automation. */
const toolInstructions = (tools: T3CodeToolAvailability): string =>
  [
    tools.browser ? T3_CODE_BROWSER_TOOL_INSTRUCTIONS : "",
    tools.device ? T3_CODE_DEVICE_TOOL_INSTRUCTIONS : "",
  ]
    .filter(Boolean)
    .join("\n\n");

export interface CodexRuntimeInfo {
  readonly agentFeedback?: AgentFeedbackMode;
  readonly model: string;
  readonly modelName?: string | undefined;
  readonly reasoningEffort?: string | undefined;
}

const PROJECT_INSTRUCTIONS_ENTRY_MAX_BYTES =
  CODEX_ADDITIONAL_CONTEXT_VALUE_MAX_BYTES - Buffer.byteLength(buildProjectInstructions("-"));

/** The project's instructions, split at line breaks where possible so no entry is truncated. */
export function buildCodexProjectInstructionsContext(
  instructions: string | undefined,
): Record<string, V2TurnStartParams__AdditionalContextEntry> {
  const parts: Array<string> = [];
  let part = "";
  let partBytes = 0;
  const flush = () => {
    if (part.trim() !== "") parts.push(part);
    part = "";
    partBytes = 0;
  };
  // Escaping a nested tag turns each bracket into three bytes, so count brackets that way.
  const size = (text: string) => Buffer.byteLength(text.replaceAll(/[<>]/g, "‹"));
  for (const line of (instructions ?? "").split(/(?<=\n)/)) {
    const lineBytes = size(line);
    if (partBytes + lineBytes > PROJECT_INSTRUCTIONS_ENTRY_MAX_BYTES) flush();
    if (lineBytes <= PROJECT_INSTRUCTIONS_ENTRY_MAX_BYTES) {
      part += line;
      partBytes += lineBytes;
      continue;
    }
    for (const character of line) {
      const characterBytes = size(character);
      if (partBytes + characterBytes > PROJECT_INSTRUCTIONS_ENTRY_MAX_BYTES) flush();
      part += character;
      partBytes += characterBytes;
    }
  }
  flush();
  return Object.fromEntries(
    parts.map((text, index) => [
      `t3_code_project_instructions_${String(index + 1).padStart(2, "0")}`,
      { kind: "application" as const, value: buildProjectInstructions(text) },
    ]),
  );
}

/** Keep this outside collaboration mode; model-catalog mode text overrides client developer_instructions. */
export function buildCodexAdditionalContext(
  runtime: CodexRuntimeInfo,
  toolsAvailable: boolean | T3CodeToolAvailability = true,
): Record<string, V2TurnStartParams__AdditionalContextEntry> {
  const availability = normalizeAvailability(toolsAvailable);
  const tools = toolInstructions(availability);
  // Split values to fit per-entry caps; number keys because Codex emits them in key order.
  return {
    ...Object.fromEntries(
      t3CodeOrchestrationSections(availability.nativeSubagents, {
        themeRouting: true,
        widgetRouting: availability.homeWidgets === true,
      }).map((section, index) => [
        `t3_code_orchestration_${String(index + 1).padStart(2, "0")}`,
        { kind: "application" as const, value: section },
      ]),
    ),
    t3_code_runtime: {
      kind: "application",
      value: buildRuntimeInstructions({ harness: "Codex", ...runtime }),
    },
    ...(tools ? { t3_code_tools: { kind: "application", value: tools } } : {}),
  };
}
