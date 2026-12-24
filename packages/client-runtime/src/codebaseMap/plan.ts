import { serializeComposerFileLink } from "@t3tools/shared/composerTrigger";

/** A node as it was when an edit named it, so the edit still makes sense without the map. */
export interface PlanPlace {
  readonly id: string;
  readonly path: string | null;
  readonly name: string;
  /** What it sits in, from the outside in, without the app itself. */
  readonly trail: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly files: ReadonlyArray<string>;
  readonly moreFiles: number;
  /** For a piece of code: how it is declared, and its first and last line. */
  readonly code: {
    readonly declared: string;
    readonly firstLine: number;
    readonly lastLine: number;
  } | null;
}

interface PlanLink {
  readonly id: string;
  readonly from: PlanPlace;
  readonly to: PlanPlace;
  readonly label: string;
}

export type PlanEdit =
  | {
      readonly type: "add";
      readonly id: string;
      readonly name: string;
      readonly summary: string;
      readonly parent: PlanPlace;
    }
  | { readonly type: "remove"; readonly id: string; readonly target: PlanPlace }
  | ({ readonly type: "connect" } & PlanLink)
  | ({ readonly type: "disconnect" } & PlanLink)
  | {
      readonly type: "move";
      readonly id: string;
      readonly target: PlanPlace;
      readonly from: PlanPlace;
      readonly to: PlanPlace;
    };

export type PlanEdits = ReadonlyArray<PlanEdit>;

/** The id of the box an added part has on the map. */
export const plannedPartId = (editId: string) => `planned:${editId}`;

const placesIn = (edit: PlanEdit): ReadonlyArray<PlanPlace> => {
  switch (edit.type) {
    case "add":
      return [edit.parent];
    case "connect":
    case "disconnect":
      return [edit.from, edit.to];
    case "move":
      return [edit.target, edit.to];
    case "remove":
      return [edit.target];
  }
};

/** Takes an edit back. Whatever was planned around a part that is then never added goes too. */
export function undoEdit(edits: PlanEdits, editId: string): PlanEdits {
  const undone = edits.find(({ id }) => id === editId);
  let left = edits.filter((edit) => edit !== undone);
  if (undone?.type !== "add") return left;
  const partId = plannedPartId(editId);
  for (const edit of left) {
    if (placesIn(edit).some(({ id }) => id === partId)) left = [...undoEdit(left, edit.id)];
  }
  return left;
}

export function planAdd(edits: PlanEdits, id: string, parent: PlanPlace, name = ""): PlanEdits {
  return [...edits, { type: "add", id, name, summary: "", parent }];
}

export function planRemoval(edits: PlanEdits, id: string, target: PlanPlace): PlanEdits {
  const added = edits.find((edit) => edit.type === "add" && plannedPartId(edit.id) === target.id);
  if (added !== undefined) return undoEdit(edits, added.id);
  if (edits.some((edit) => edit.type === "remove" && edit.target.id === target.id)) return edits;
  // Nothing else planned for it can matter any more.
  const others = edits.filter(
    (edit) => edit.type === "add" || !placesIn(edit).some((place) => place.id === target.id),
  );
  return [...others, { type: "remove", id, target }];
}

const isBetween = (edit: PlanEdit, type: "connect" | "disconnect", from: string, to: string) =>
  edit.type === type && edit.from.id === from && edit.to.id === to;

export function planConnection(
  edits: PlanEdits,
  id: string,
  { from, to, label }: { readonly from: PlanPlace; readonly to: PlanPlace; readonly label: string },
): PlanEdits {
  if (from.id === to.id || edits.some((edit) => isBetween(edit, "connect", from.id, to.id))) {
    return edits;
  }
  const kept = edits.filter((edit) => !isBetween(edit, "disconnect", from.id, to.id));
  if (kept.length < edits.length) return kept;
  return [...edits, { type: "connect", id, from, to, label }];
}

export function planDisconnection(
  edits: PlanEdits,
  id: string,
  { from, to, label }: { readonly from: PlanPlace; readonly to: PlanPlace; readonly label: string },
): PlanEdits {
  const kept = edits.filter((edit) => !isBetween(edit, "connect", from.id, to.id));
  if (kept.length < edits.length) return kept;
  if (edits.some((edit) => isBetween(edit, "disconnect", from.id, to.id))) return edits;
  return [...edits, { type: "disconnect", id, from, to, label }];
}

/** Points one end of a connection at another part and keeps what it does. */
export function planReconnection(
  edits: PlanEdits,
  ids: readonly [disconnect: string, connect: string],
  before: { readonly from: PlanPlace; readonly to: PlanPlace; readonly label: string },
  after: { readonly from: PlanPlace; readonly to: PlanPlace },
): PlanEdits {
  if (after.from.id === after.to.id) return edits;
  return planConnection(planDisconnection(edits, ids[0], before), ids[1], {
    ...after,
    label: before.label,
  });
}

export function planMove(
  edits: PlanEdits,
  id: string,
  target: PlanPlace,
  from: PlanPlace,
  to: PlanPlace,
): PlanEdits {
  const added = edits.find((edit) => edit.type === "add" && plannedPartId(edit.id) === target.id);
  if (added !== undefined) {
    return edits.map((edit) =>
      edit === added && edit.type === "add" ? { ...edit, parent: to } : edit,
    );
  }
  const earlier = edits.find((edit) => edit.type === "move" && edit.target.id === target.id);
  const origin = earlier?.type === "move" ? earlier.from : from;
  const others = edits.filter((edit) => edit !== earlier);
  return origin.id === to.id ? others : [...others, { type: "move", id, target, from: origin, to }];
}

export function updateEdit(
  edits: PlanEdits,
  editId: string,
  patch: { readonly name?: string; readonly summary?: string; readonly label?: string },
): PlanEdits {
  return edits.map((edit) => {
    if (edit.id !== editId) return edit;
    if (edit.type === "add") {
      return { ...edit, name: patch.name ?? edit.name, summary: patch.summary ?? edit.summary };
    }
    return edit.type === "connect" ? { ...edit, label: patch.label ?? edit.label } : edit;
  });
}

/** What an edit calls a place now. Added parts may have been named after the edit was made. */
export function placeName(edits: PlanEdits, place: { readonly id: string; readonly name: string }) {
  const added = edits.find((edit) => edit.type === "add" && plannedPartId(edit.id) === place.id);
  return added?.type === "add" && added.name !== "" ? added.name : place.name;
}

/** The boxes a sketch changes that are on the map already. */
export function placesOfPlan(
  edits: PlanEdits,
): ReadonlyArray<{ readonly id: string; readonly name: string }> {
  const places = new Map<string, { readonly id: string; readonly name: string }>();
  for (const { id, name, trail } of edits.flatMap(placesIn)) {
    const existing = [...trail, { id, name }].findLast((place) => !place.id.startsWith("planned:"));
    if (existing !== undefined && existing.id !== "app") {
      places.set(existing.id, { id: existing.id, name: existing.name });
    }
  }
  return [...places.values()];
}

const oneLine = (text: string) => text.trim().replaceAll(/\s*\n\s*/g, " ");

/* oxlint-disable t3code/no-untranslated-copy -- messages to agents stay English */

const linksTo = (place: PlanPlace): ReadonlyArray<string> => {
  const links = place.files.map(serializeComposerFileLink);
  return place.moreFiles > 0 ? [...links, `and ${place.moreFiles} more files`] : links;
};

const codeOf = ({ code }: PlanPlace): ReadonlyArray<string> =>
  code === null ? [] : [`\`${code.declared}\`, lines ${code.firstLine}-${code.lastLine}`];

/** A box as context for a message about it. Its name goes beside this. */
export function describePlace(place: PlanPlace, summary: string): string {
  const links = linksTo(place);
  return [
    ...(summary.trim() === "" ? [] : [oneLine(summary)]),
    ...(place.trail.length === 0
      ? []
      : [`Part of: ${place.trail.map(({ name }) => oneLine(name)).join(" › ")}`]),
    ...(links.length === 0 ? [] : [`Files: ${links.join(", ")}`]),
    ...codeOf(place).map((code) => `Code: ${code}`),
  ].join("\n");
}

/** The sketch as a message to the agent that builds it. */
export function describePlan(edits: PlanEdits): string {
  const name = (place: { readonly id: string; readonly name: string }) =>
    `"${oneLine(placeName(edits, place))}"`;
  const where = (place: PlanPlace) => {
    const trail = place.trail.map((above) => oneLine(placeName(edits, above))).join(" › ");
    const details = [
      ...(place.id.startsWith("planned:") ? ["new in this sketch"] : []),
      ...(trail === "" ? [] : [`in ${trail}`]),
      ...linksTo(place),
      ...codeOf(place),
    ];
    return details.length === 0 ? name(place) : `${name(place)} (${details.join(", ")})`;
  };
  const describe = (edit: PlanEdit): string => {
    switch (edit.type) {
      case "add": {
        const label = edit.name === "" ? "a new part" : `a new part called "${oneLine(edit.name)}"`;
        const place =
          edit.parent.id === "app" ? "at the top level" : `inside ${where(edit.parent)}`;
        const purpose = edit.summary.trim() === "" ? "" : ` What it does: ${oneLine(edit.summary)}`;
        return `Add ${label} ${place}.${purpose}`;
      }
      case "remove":
        return `Remove ${where(edit.target)}, and clean up what only served it.`;
      case "connect": {
        const purpose =
          edit.label.trim() === ""
            ? ""
            : ` What happens between them: ${name(edit.from)} ${oneLine(edit.label)} ${name(edit.to)}.`;
        return `Connect ${where(edit.from)} to ${where(edit.to)}, so that the first uses the second.${purpose}`;
      }
      case "disconnect": {
        const purpose = edit.label.trim() === "" ? "" : ` (it now "${oneLine(edit.label)}")`;
        return `Disconnect ${where(edit.from)} from ${where(edit.to)}: the first should no longer use the second${purpose}.`;
      }
      case "move":
        return `Move ${where(edit.target)} out of ${name(edit.from)} and into ${where(edit.to)}, in how the code is organized and in what it belongs to.`;
    }
  };
  return [
    "Change the software the way I sketched it on its map. Boxes on the map are parts of the software, with their files in parentheses:",
    "",
    ...edits.map((edit, index) => `${index + 1}. ${describe(edit)}`),
    "",
    "Make these changes work together as one. Keep everything else working as it does now, and where the sketch leaves something open, choose what fits the existing code best.",
  ].join("\n");
}
