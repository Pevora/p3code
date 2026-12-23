import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { runningVirtualDevices } from "@t3tools/client-runtime/state/device";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  type DeviceSummary,
  type EnvironmentId,
  LOCAL_DEVICE_HOST_ID,
  type ThreadId,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { SmartphoneIcon, SquareIcon } from "lucide-react";
import { useState } from "react";

import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import { useRightPanelStore } from "../../rightPanelStore";
import { deviceEnvironment, useDeviceState } from "../../state/device";
import { useAtomCommand } from "../../state/use-atom-command";
import { trackUserDeviceOpen } from "../preview/agentOpenedPreviews";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import { THREAD_DETAILS_PANEL_ICON_CLASS } from "./threadDetailsPanelStyles";

const SIMULATOR_REFRESH_INTERVAL_MS = 30_000;

const simulatorKey = (device: Pick<DeviceSummary, "hostId" | "id">) =>
  `${device.hostId}\u0000${device.id}`;

/** Polls, because nothing announces a simulator booted outside the app, such as by Xcode. */
export function useRunningSimulators(environmentId: EnvironmentId): ReadonlyArray<DeviceSummary> {
  const { state, loaded } = useDeviceState(environmentId);
  const refresh = useAtomCommand(deviceEnvironment.refresh, { reportFailure: false });
  useLiveRefresh(() => void refresh({ environmentId, input: { background: true } }), {
    enabled: loaded && state.hostStatus !== "disabled" && state.onboardingCompleted,
    key: `running-simulators:${environmentId}`,
    intervalMs: SIMULATOR_REFRESH_INTERVAL_MS,
    refreshOnShow: true,
  });
  return runningVirtualDevices(state);
}

export function ThreadSimulatorRows(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly simulators: ReadonlyArray<DeviceSummary>;
}) {
  const { environmentId, threadId } = props;
  const gt = useGT();
  const m = useMessages();
  const { state } = useDeviceState(environmentId);
  const canOpen = useAtomValue(deviceEnvironment.open.permissionAtom(environmentId));
  const canStop = useAtomValue(deviceEnvironment.shutdown.permissionAtom(environmentId));
  const openDevice = useAtomCommand(deviceEnvironment.open, { reportFailure: false });
  const shutdown = useAtomCommand(deviceEnvironment.shutdown, { reportFailure: false });
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const [stoppingKeys, setStoppingKeys] = useState<ReadonlySet<string>>(() => new Set());

  const reportFailure = (title: string, error: unknown) => {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title,
        description: thrownErrorMessage(error, m) ?? String(error),
      }),
    );
  };

  const open = async (device: DeviceSummary) => {
    if (openingKey !== null) return;
    setOpeningKey(simulatorKey(device));
    const untrack = trackUserDeviceOpen(environmentId, threadId, {
      hostId: device.hostId,
      deviceId: device.id,
    });
    const result = await openDevice({
      environmentId,
      input: {
        threadId,
        hostId: device.hostId,
        deviceId: device.id,
        platform: device.platform,
      },
    }).finally(untrack);
    setOpeningKey(null);
    if (result._tag === "Success") {
      useRightPanelStore.getState().openDevice(scopeThreadRef(environmentId, threadId), {
        hostId: result.value.hostId,
        deviceId: result.value.deviceId,
        platform: device.platform,
        name: device.name,
      });
    } else if (!isAtomCommandInterrupted(result)) {
      reportFailure(gt`Could not open ${{ name: device.name }}`, squashAtomCommandFailure(result));
    }
  };

  const stop = async (device: DeviceSummary) => {
    const key = simulatorKey(device);
    setStoppingKeys((current) => new Set(current).add(key));
    const result = await shutdown({
      environmentId,
      input: { hostId: device.hostId, deviceId: device.id, platform: device.platform },
    });
    setStoppingKeys((current) => {
      const next = new Set(current);
      next.delete(key);
      return next;
    });
    if (result._tag === "Success") {
      useRightPanelStore
        .getState()
        .closeStoppedDevice(environmentId, { hostId: device.hostId, deviceId: device.id });
    } else if (!isAtomCommandInterrupted(result)) {
      reportFailure(gt`Could not stop ${{ name: device.name }}`, squashAtomCommandFailure(result));
    }
  };

  return props.simulators.map((device) => {
    const key = simulatorKey(device);
    const stopping = stoppingKeys.has(key);
    const sessions = state.sessions.filter(
      (session) => session.hostId === device.hostId && session.deviceId === device.id,
    );
    const usedElsewhere =
      sessions.length > 0 && !sessions.some((session) => session.threadId === threadId);
    return (
      <li key={key} className="group relative flex items-center rounded-lg">
        <Tooltip>
          <TooltipTrigger
            delay={200}
            render={
              <ThreadDetailsControl
                size="sm"
                variant="ghost"
                part="row"
                multiline
                disabled={!canOpen || stopping || openingKey !== null}
                onClick={() => void open(device)}
              />
            }
          >
            {openingKey === key ? (
              <Spinner aria-hidden size="xs" />
            ) : (
              <SmartphoneIcon aria-hidden className={THREAD_DETAILS_PANEL_ICON_CLASS} />
            )}
            {/* The end padding keeps text clear of the stop button. */}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 pe-6">
              <span
                dir="auto"
                className="truncate text-sm font-medium leading-4 text-foreground/85"
              >
                {device.name}
              </span>
              <span className="truncate text-2xs font-normal leading-4 text-muted-foreground">
                {[
                  usedElsewhere ? gt`In use by another thread` : null,
                  device.version,
                  device.hostId === LOCAL_DEVICE_HOST_ID
                    ? null
                    : state.hosts.find((host) => host.id === device.hostId)?.label,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
          </TooltipTrigger>
          <TooltipPopup side="left">
            <T>Open in the device panel</T>
          </TooltipPopup>
        </Tooltip>
        {canStop ? (
          <div
            className={
              stopping
                ? "absolute right-1 top-1/2 flex -translate-y-1/2 items-center"
                : "pointer-events-none absolute right-1 top-1/2 flex -translate-y-1/2 items-center opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100"
            }
          >
            <SharedTooltipTrigger
              render={
                <ThreadDetailsControl
                  size="icon-xs"
                  variant="ghost"
                  part="icon"
                  tone="destructive"
                  aria-label={gt`Stop ${{ name: device.name }}`}
                  disabled={stopping || openingKey === key}
                  onClick={() => void stop(device)}
                />
              }
              label={device.platform === "ios" ? <T>Stop simulator</T> : <T>Stop emulator</T>}
              side="left"
            >
              {stopping ? (
                <Spinner aria-hidden size="xs" />
              ) : (
                <SquareIcon aria-hidden className="size-3 fill-current" />
              )}
            </SharedTooltipTrigger>
          </div>
        ) : null}
      </li>
    );
  });
}
