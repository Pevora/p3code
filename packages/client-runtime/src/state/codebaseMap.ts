import { WS_METHODS } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

export function createCodebaseMapEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  const threads = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "environment-data:codebase-map:threads",
    tag: WS_METHODS.codebaseMapThreads,
    staleTimeMs: 15_000,
    idleTtlMs: 5 * 60_000,
  });
  return {
    threads,
    addThread: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:codebase-map:add-thread",
      tag: WS_METHODS.codebaseMapAddThread,
      onSuccess: ({ environmentId, input: { projectId } }, registry) =>
        Effect.sync(() => registry.refresh(threads({ environmentId, input: { projectId } }))),
    }),
    routeMessage: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:codebase-map:route-message",
      tag: WS_METHODS.codebaseMapRouteMessage,
    }),
    files: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:codebase-map:files",
      tag: WS_METHODS.codebaseMapRead,
      staleTimeMs: 60_000,
      idleTtlMs: 5 * 60_000,
    }),
    outline: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:codebase-map:outline",
      tag: WS_METHODS.codebaseMapSubscribeOutline,
    }),
    writeOutline: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:codebase-map:write-outline",
      tag: WS_METHODS.codebaseMapWriteOutline,
    }),
  };
}
