import { useGT } from "gt-react";
import { useRef } from "react";

import { Textarea } from "../ui/textarea";
import { SettingsRow, SettingsSection, SettingResetButton } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

// Sent with every thread, and settings go to every client.
const AGENT_INSTRUCTIONS_MAX_LENGTH = 20_000;

export function AgentInstructionsSettings() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const { scope, targets } = useSettingsScope();
  const isProjectScope = scope.kind === "project" || scope.kind === "checkout";
  const scopeKey = targets.map((target) => `${target.environmentId}:${target.projectId}`).join(",");
  const edited = useRef(false);
  const updateSettings = useUpdateScopedSettings();
  const mixed = useScopedSettingsMixed(["agentInstructions"]);

  return (
    <SettingsSection title={gt`Instructions`}>
      <SettingsRow
        serverScoped
        settingKeys={["agentInstructions"]}
        {...searchableSetting("agent-instructions")}
        description={
          isProjectScope
            ? gt`Sent to every agent working in this project, in addition to files like AGENTS.md. Edits apply from the next message.`
            : gt`Sent to every agent, in addition to files like AGENTS.md. A project can replace these with its own. Edits apply from the next message.`
        }
        resetAction={
          mixed || settings.agentInstructions !== "" ? (
            <SettingResetButton
              ariaLabel={gt`Reset agent instructions to default`}
              onClick={() => updateSettings({ agentInstructions: "" })}
            />
          ) : null
        }
      >
        <div className="mt-3 max-w-2xl pb-3.5">
          <Textarea
            key={`${scopeKey}:${mixed}:${settings.agentInstructions}`}
            aria-label={gt`Agent instructions`}
            onChange={() => {
              edited.current = true;
            }}
            rows={4}
            maxLength={AGENT_INSTRUCTIONS_MAX_LENGTH}
            defaultValue={mixed ? "" : settings.agentInstructions}
            placeholder={
              mixed
                ? gt`Mixed. Enter instructions to apply to all selected targets.`
                : gt`Use pnpm, not npm. Run the linter before you finish.`
            }
            onBlur={(event) => {
              const value = event.target.value.trim();
              if (edited.current && (mixed || value !== settings.agentInstructions))
                updateSettings({ agentInstructions: value });
              edited.current = false;
            }}
          />
        </div>
      </SettingsRow>
    </SettingsSection>
  );
}
