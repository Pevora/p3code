import { placeName, type PlanEdit, type PlanEdits } from "@t3tools/client-runtime/codebase-map";
import { part, plural, T, useGT, Var } from "gt-react";
import {
  CableIcon,
  ChevronUpIcon,
  HammerIcon,
  MoveIcon,
  PlusIcon,
  Trash2Icon,
  UnplugIcon,
  XIcon,
} from "lucide-react";

import type { MapPlanPhase } from "~/codebaseMapPlanStore";
import { Button } from "~/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { Spinner } from "~/components/ui/spinner";

const EDIT_ICONS = {
  add: PlusIcon,
  remove: Trash2Icon,
  connect: CableIcon,
  disconnect: UnplugIcon,
  move: MoveIcon,
} satisfies Record<PlanEdit["type"], typeof PlusIcon>;

function EditText({ edit, edits }: { edit: PlanEdit; edits: PlanEdits }) {
  const gt = useGT();
  switch (edit.type) {
    case "add":
      return (
        <T>
          Add <Var>{edit.name || gt`a new part`}</Var> to <Var>{placeName(edits, edit.parent)}</Var>
        </T>
      );
    case "remove":
      return (
        <T>
          Remove <Var>{edit.target.name}</Var>
        </T>
      );
    case "connect":
      return (
        <T>
          Connect <Var>{placeName(edits, edit.from)}</Var> to <Var>{placeName(edits, edit.to)}</Var>
        </T>
      );
    case "disconnect":
      return (
        <T>
          Disconnect <Var>{edit.from.name}</Var> from <Var>{edit.to.name}</Var>
        </T>
      );
    case "move":
      return (
        <T>
          Move <Var>{edit.target.name}</Var> to <Var>{placeName(edits, edit.to)}</Var>
        </T>
      );
  }
}

/** The sketched changes, waiting to be built or being built. */
export function MapPlanBar({
  edits,
  phase,
  onShow,
  onUndo,
  onDiscard,
  onBuild,
  onReopen,
  onShowThread,
}: {
  edits: PlanEdits;
  phase: MapPlanPhase;
  onShow: (edit: PlanEdit) => void;
  onUndo: (edit: PlanEdit) => void;
  onDiscard: () => void;
  onBuild: () => void;
  /** Back to sketching with everything still in place. */
  onReopen: () => void;
  onShowThread: () => void;
}) {
  const gt = useGT();
  const count = edits.length;
  return (
    <div
      role="group"
      aria-label={gt`Sketched changes`}
      className="flex items-center gap-1 rounded-full border bg-popover p-1 text-popover-foreground shadow-md"
    >
      <Popover>
        <PopoverTrigger render={<Button size="sm" variant="ghost" />}>
          {phase.type === "sketching" ? <ChevronUpIcon /> : <Spinner />}
          {phase.type === "sketching" ? (
            gt`${plural(
              { count },
              { one: part`${{ count }} change`, other: part`${{ count }} changes` },
            )}`
          ) : phase.type === "building" ? (
            <T>Building your changes…</T>
          ) : (
            <T>Updating the map…</T>
          )}
        </PopoverTrigger>
        <PopoverPopup side="top" align="center" width="md" padding="compact">
          <ul className="flex flex-col gap-0.5">
            {edits.map((edit) => {
              const Icon = EDIT_ICONS[edit.type];
              return (
                <li key={edit.id} className="flex items-start gap-1 text-xs">
                  <Icon aria-hidden className="mt-1.5 size-3.5 shrink-0 text-icon-muted" />
                  <button
                    type="button"
                    dir="auto"
                    className="line-clamp-3 min-w-0 flex-1 rounded-sm px-1.5 py-1 text-start outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                    onClick={() => onShow(edit)}
                  >
                    <EditText edit={edit} edits={edits} />
                  </button>
                  {phase.type === "sketching" ? (
                    <Button
                      size="icon-xs"
                      variant="ghost-muted"
                      aria-label={gt`Take this change back`}
                      onClick={() => onUndo(edit)}
                    >
                      <XIcon />
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </PopoverPopup>
      </Popover>
      {phase.type === "sketching" ? (
        <>
          <Button size="sm" variant="ghost-muted" onClick={onDiscard}>
            <T>Discard</T>
          </Button>
          <Button size="sm" onClick={onBuild}>
            <HammerIcon />
            <T context="verb, has an agent make the sketched changes">Build</T>
          </Button>
        </>
      ) : phase.type === "building" ? (
        <>
          <Button size="sm" variant="ghost-muted" onClick={onReopen}>
            <T>Keep sketching</T>
          </Button>
          <Button size="sm" variant="outline" onClick={onShowThread}>
            <T>Open thread</T>
          </Button>
        </>
      ) : null}
    </div>
  );
}
