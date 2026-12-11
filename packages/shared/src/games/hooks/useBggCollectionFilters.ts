"use client";
import { useCallback, useState } from "react";
import { useListSearch } from "../../common/hooks/useListSearch";

export type CollectionFilter = "games" | "expansions" | "wishlist" | "common";
const noTextFilters: readonly never[] = [];
const initial: readonly CollectionFilter[] = ["games", "expansions"];
export function useBggCollectionFilters(viewerSnapshot?: string) {
  const search = useListSearch(noTextFilters, 0);
  const resetSearch = search.reset;
  const [selected, setSelected] = useState(initial);
  const reset = useCallback(() => {
    resetSearch();
    setSelected(initial);
  }, [resetSearch]);
  const games = selected.includes("games"),
    expansions = selected.includes("expansions"),
    wishlist = selected.includes("wishlist");
  return {
    ...search,
    reset,
    selected: viewerSnapshot ? selected : selected.filter((key) => key !== "common"),
    toggle: (key: CollectionFilter) => {
      if (key === "common" && !viewerSnapshot) return;
      setSelected((old) =>
        old.includes(key) ? old.filter((value) => value !== key) : [...old, key],
      );
    },
    types: wishlist
      ? ("all" as const)
      : games
        ? expansions
          ? ("all" as const)
          : ("games" as const)
        : expansions
          ? ("expansions" as const)
          : ("none" as const),
    wishlist,
    commonSnapshot: selected.includes("common") ? viewerSnapshot : undefined,
  };
}
