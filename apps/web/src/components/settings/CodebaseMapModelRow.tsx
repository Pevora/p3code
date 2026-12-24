import { isProviderCheckoutInvestigationCapable } from "@t3tools/contracts";
import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import { resolveCodebaseMapModelSelection } from "@t3tools/shared/serverSettings";
import { T, useGT } from "gt-react";

import {
  getTextGenerationModelOptionsByInstance,
  resolveAppModelSelectionState,
  selectsPlanAgent,
} from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { useEnvironmentProvidersIgnoringCheckedAt } from "../../state/environments";
import { EMPTY_SERVER_PROVIDERS } from "../../state/server";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { TraitsPicker } from "../chat/TraitsPicker";
import { toastManager } from "../ui/toast";
import {
  SETTINGS_PICKER_TRIGGER_CLASSNAME,
  SettingResetButton,
  SettingsRow,
} from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedModelDisabledReason } from "./useScopedModelAvailability";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

export function CodebaseMapModelRow() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const mixed = useScopedSettingsMixed(["codebaseMapModelSelection"]);
  const { environment, connectedEnvironments, target } = useSettingsScope();
  const projectId = target?.projectId ?? null;
  const providersByEnvironment = useEnvironmentProvidersIgnoringCheckedAt();
  const providers = (
    (environment?.serverConfig
      ? providersByEnvironment.get(environment.environmentId)
      : undefined) ?? EMPTY_SERVER_PROVIDERS
  ).filter(
    (provider) =>
      provider.supportsTextGeneration !== false && isProviderCheckoutInvestigationCapable(provider),
  );
  const entries = providerInstanceEntriesFor(providers, settings, projectId);
  const usableProviders = providers.filter((provider) =>
    entries.some(
      (entry) => entry.instanceId === provider.instanceId && entry.enabled && entry.isAvailable,
    ),
  );
  const selection = resolveAppModelSelectionState(
    {
      ...settings,
      textGenerationModelSelection: resolveCodebaseMapModelSelection(
        settings,
        usableProviders,
        projectId,
      ),
    },
    usableProviders,
  );
  const disabledReason = useScopedModelDisabledReason(settings, entries, true, true);
  const instanceEntry = entries.find((entry) => entry.instanceId === selection.instanceId);

  const supported = connectedEnvironments.every(
    ({ serverConfig }) => serverConfig?.environment.capabilities.codebaseMap === true,
  );
  if (!supported) return null;

  return (
    <SettingsRow
      serverScoped
      settingKeys={["codebaseMapModelSelection"]}
      {...setting("codebase-map-model")}
      description={gt`Draws a project's parts on the map. Must be a coding agent. A stronger model or more effort finds clearer parts, but takes longer. Uses the review guide model until you choose one.`}
      resetAction={
        mixed || settings.codebaseMapModelSelection !== null ? (
          <SettingResetButton
            ariaLabel={gt`Reset codebase map model to default`}
            onClick={() => updateSettings({ codebaseMapModelSelection: null })}
          />
        ) : null
      }
      control={
        connectedEnvironments.length === 0 ? (
          <span className="text-sm text-muted-foreground">
            <T>Connect an environment to choose its codebase map model.</T>
          </span>
        ) : usableProviders.length === 0 || instanceEntry === undefined ? (
          <span className="text-sm text-muted-foreground">
            <T>No coding agent that can read a project is ready.</T>
          </span>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <ProviderModelPicker
              environmentId={environment?.environmentId ?? null}
              activeInstanceId={selection.instanceId}
              model={selection.model}
              lockedProvider={null}
              instanceEntries={entries}
              modelOptionsByInstance={getTextGenerationModelOptionsByInstance(
                settings,
                usableProviders,
                selection.instanceId,
                selection.model,
              )}
              triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
              triggerAriaLabel={gt`Codebase map model`}
              {...(mixed ? { triggerLabel: gt`Mixed` } : {})}
              getModelDisabledReason={disabledReason}
              onInstanceModelChange={(instanceId, model) => {
                const reason = disabledReason(instanceId, model);
                if (reason) {
                  toastManager.add({
                    type: "error",
                    title: gt`Codebase map model not saved`,
                    description: reason,
                  });
                  return;
                }
                updateSettings({
                  codebaseMapModelSelection: pickModelSelection(
                    mixed ? null : selection,
                    instanceId,
                    model,
                  ),
                });
              }}
            />
            {mixed ? null : (
              <TraitsPicker
                provider={instanceEntry.driverKind}
                models={instanceEntry.models}
                model={selection.model}
                modelOptions={selection.options ?? []}
                allowPromptInjectedEffort={false}
                includePlanAgent={selectsPlanAgent(selection.options)}
                triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                onModelOptionsChange={(options) =>
                  updateSettings({
                    codebaseMapModelSelection: createModelSelection(
                      selection.instanceId,
                      selection.model,
                      options,
                    ),
                  })
                }
              />
            )}
          </div>
        )
      }
    />
  );
}
