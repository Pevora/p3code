import { describePlace, type PlanPlace } from "@t3tools/client-runtime/codebase-map";
import { mapSectionId } from "@t3tools/shared/codebaseMap";

import { MAP_SECTION_TITLE } from "~/lib/composerContextRecords";
import type { ReviewCommentContext } from "~/reviewCommentContext";

/** One record per box, so adding it twice is adding it once. */
export const mapPartContextId = (nodeId: string) => `map:${nodeId}`;

export function buildMapPartContext(place: PlanPlace, summary: string): ReviewCommentContext {
  return {
    id: mapPartContextId(place.id),
    sectionId: mapSectionId(place.id),
    sectionTitle: MAP_SECTION_TITLE,
    filePath: place.name,
    startIndex: 0,
    endIndex: 0,
    rangeLabel: "",
    text: describePlace(place, summary),
    diff: "",
  };
}
