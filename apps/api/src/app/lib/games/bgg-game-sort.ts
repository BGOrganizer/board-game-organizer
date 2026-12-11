import type { BggGameSortField } from "@board-game-organizer/schemas";
import type { Document } from "mongodb";
import { COLLECTIONS } from "../db";

type NumericField = Exclude<BggGameSortField, "name">;

export function bggGameSortDirection(direction?: "asc" | "desc") {
  return direction === "desc" ? -1 : 1;
}

export function bggNumericSortKeys(
  sort: NumericField,
  source: { id: string; year: string; collection: boolean },
): Document[] {
  const fromCatalog = source.collection && sort !== "year";
  const stages: Document[] = fromCatalog
    ? [
        {
          $lookup: {
            from: COLLECTIONS.BOARD_GAMES,
            localField: source.id,
            foreignField: "id",
            as: "_sortGame",
          },
        },
        { $set: { _sortGame: { $first: "$_sortGame" } } },
      ]
    : [];
  const field = (name: string) => (fromCatalog ? `$_sortGame.${name}` : `$${name}`);
  const positive = (value: string) => ({
    $cond: [{ $and: [{ $isNumber: value }, { $gt: [value, 0] }] }, value, null],
  });
  const value = {
    rank: positive(field("rank")),
    rating: positive(field("average")),
    duration: { $ifNull: [positive(field("maxPlayMinutes")), positive(field("minPlayMinutes"))] },
    difficulty: positive(field("averageWeight")),
    year: {
      $cond: [
        { $and: [{ $isNumber: `$${source.year}` }, { $ne: [`$${source.year}`, 0] }] },
        `$${source.year}`,
        null,
      ],
    },
  }[sort];
  stages.push(
    { $set: { _sortValue: value } },
    { $set: { _sortMissing: { $eq: ["$_sortValue", null] } } },
  );
  if (fromCatalog) stages.push({ $unset: "_sortGame" });
  return stages;
}

export type BggNumericCursor = { value: number | null; gameId: number };

export function bggNumericAfter(cursor: BggNumericCursor, direction: 1 | -1, id: string): Document {
  const tie = { _sortValue: cursor.value, [id]: { $gt: cursor.gameId } };
  const comparison = direction === 1 ? "$gt" : "$lt";
  return {
    $match:
      cursor.value === null
        ? tie
        : { $or: [tie, { _sortValue: { [comparison]: cursor.value } }, { _sortValue: null }] },
  };
}
