import type { PlanEdits } from "@t3tools/client-runtime/codebase-map";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "./lib/storage";

/** `building` waits for the thread that was asked to, and `mapping` for the map to catch up. */
export type MapPlanPhase =
  | { readonly type: "sketching" }
  | { readonly type: "building"; readonly thread: ScopedThreadRef }
  | { readonly type: "mapping" };

export interface MapPlan {
  readonly edits: PlanEdits;
  readonly phase: MapPlanPhase;
}

interface CodebaseMapPlanStore {
  readonly planByProjectKey: Readonly<Record<string, MapPlan>>;
  /** Null, or a plan without edits, forgets the project's plan. */
  readonly setPlan: (projectKey: string, plan: MapPlan | null) => void;
}

const MOST_PLANS = 30;
const MOST_UNDO_STEPS = 100;

export const EMPTY_MAP_PLAN: MapPlan = { edits: [], phase: { type: "sketching" } };

export const useCodebaseMapPlanStore = create<CodebaseMapPlanStore>()(
  persist(
    (set) => ({
      planByProjectKey: {},
      setPlan: (projectKey, plan) =>
        set((state) => {
          const { [projectKey]: _, ...others } = state.planByProjectKey;
          if (plan === null || plan.edits.length === 0) return { planByProjectKey: others };
          const kept = Object.entries(others).slice(1 - MOST_PLANS);
          return { planByProjectKey: { ...Object.fromEntries(kept), [projectKey]: plan } };
        }),
    }),
    {
      name: "t3code:codebase-map-plans:v2",
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
    },
  ),
);

const undoSteps = new Map<string, Array<PlanEdits>>();

export function changeMapPlan(projectKey: string, change: (edits: PlanEdits) => PlanEdits): void {
  const { planByProjectKey, setPlan } = useCodebaseMapPlanStore.getState();
  const { edits, phase } = planByProjectKey[projectKey] ?? EMPTY_MAP_PLAN;
  if (phase.type !== "sketching") return;
  const next = change(edits);
  if (next === edits) return;
  undoSteps.set(projectKey, [...(undoSteps.get(projectKey) ?? []), edits].slice(-MOST_UNDO_STEPS));
  setPlan(projectKey, { edits: next, phase });
}

export function undoMapPlan(projectKey: string): boolean {
  const { planByProjectKey, setPlan } = useCodebaseMapPlanStore.getState();
  const phase = planByProjectKey[projectKey]?.phase ?? EMPTY_MAP_PLAN.phase;
  const edits = undoSteps.get(projectKey)?.pop();
  if (edits === undefined || phase.type !== "sketching") return false;
  setPlan(projectKey, { edits, phase });
  return true;
}

export function setMapPlanPhase(projectKey: string, phase: MapPlanPhase): void {
  const { planByProjectKey, setPlan } = useCodebaseMapPlanStore.getState();
  const plan = planByProjectKey[projectKey];
  if (plan !== undefined) setPlan(projectKey, { ...plan, phase });
}

export function finishMapPlan(projectKey: string): void {
  undoSteps.delete(projectKey);
  useCodebaseMapPlanStore.getState().setPlan(projectKey, null);
}
