import type { MapNode, MapTree } from "@t3tools/client-runtime/codebase-map";
import { scoreQueryMatch } from "@t3tools/shared/searchRanking";
import { T, useGT, useMessages } from "gt-react";
import { SearchIcon } from "lucide-react";
import { useState } from "react";

import {
  Autocomplete,
  AutocompleteEmpty,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
  AutocompletePopup,
} from "~/components/ui/autocomplete";

import { MapNodeIcon, mapNodeName } from "./mapNodePresentation";

const MOST_RESULTS = 30;

function search(tree: MapTree, query: string): ReadonlyArray<MapNode> {
  const wanted = query.trim().toLowerCase();
  if (wanted === "") return [];
  const matches: Array<{ readonly node: MapNode; readonly score: number }> = [];
  const visit = (node: MapNode) => {
    if (node.kind !== "group" && node.kind !== "rest") {
      const inName = scoreQueryMatch({
        value: node.name.toLowerCase(),
        query: wanted,
        exactBase: 0,
        prefixBase: 10,
        boundaryBase: 20,
        includesBase: 40,
      });
      const inPath = node.path?.toLowerCase().includes(wanted) === true ? 200 : null;
      const score = inName ?? inPath;
      if (score !== null) matches.push({ node, score: score + node.depth });
    }
    node.children.forEach(visit);
  };
  visit(tree.root);
  return matches
    .toSorted((left, right) => left.score - right.score)
    .slice(0, MOST_RESULTS)
    .map(({ node }) => node);
}

export function MapSearch({
  tree,
  theme,
  onFound,
}: {
  tree: MapTree;
  theme: "light" | "dark";
  onFound: (node: MapNode) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [query, setQuery] = useState("");
  const results = search(tree, query);
  return (
    <Autocomplete
      items={results}
      itemToStringValue={(node: MapNode) => node.id}
      mode="none"
      autoHighlight
      value={query}
      onValueChange={(value, details) => {
        if (details.reason !== "item-press") {
          setQuery(value);
          return;
        }
        const found = results.find((node) => node.id === value);
        setQuery("");
        if (found !== undefined) onFound(found);
      }}
    >
      <AutocompleteInput
        size="sm"
        startAddon={<SearchIcon />}
        placeholder={gt`Find a part or file`}
        aria-label={gt`Find a part or file`}
        spellCheck={false}
      />
      {query.trim() === "" ? null : (
        <AutocompletePopup>
          <AutocompleteEmpty>
            <T>Nothing matches.</T>
          </AutocompleteEmpty>
          <AutocompleteList>
            {results.map((node) => (
              <AutocompleteItem key={node.id} value={node}>
                <span className="flex min-w-0 items-center gap-2">
                  <MapNodeIcon node={node} theme={theme} />
                  <span className="flex min-w-0 flex-col">
                    <span dir="auto" className="truncate">
                      {mapNodeName(node, m)}
                    </span>
                    {node.parent !== null ? (
                      <span dir="auto" className="truncate text-2xs text-muted-foreground">
                        {node.path ?? mapNodeName(node.parent, m)}
                      </span>
                    ) : null}
                  </span>
                </span>
              </AutocompleteItem>
            ))}
          </AutocompleteList>
        </AutocompletePopup>
      )}
    </Autocomplete>
  );
}
