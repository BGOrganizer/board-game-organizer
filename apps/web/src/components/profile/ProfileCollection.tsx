"use client";
import {
  type BggCollectionCounts,
  type BggCollectionItem,
  type BggGameOrder,
  bggGameDefaultOrder,
  bggGameSortFields,
} from "@board-game-organizer/schemas";
import {
  communityAccessDenied,
  personalRatingColor,
  useBggCollection,
  useBggCollectionFilters,
} from "@board-game-organizer/shared";
import { Button, Chip, Skeleton } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { Gamepad2, Heart, LibraryBig, Puzzle, UsersRound } from "lucide-react";
import { memo, useCallback, useMemo, useRef, useState } from "react";
import { EmptyList } from "@/components/common/ui/EmptyList";
import { ListOrdering } from "@/components/common/ui/ListOrdering";
import { ListSearch } from "@/components/common/ui/ListSearch";
import { WindowedList } from "@/components/common/ui/WindowedList";
import { GameListCard } from "@/components/games/GameListCard";
import { useCommunityApi } from "@/lib/useCommunityApi";
import { useListSearchHeader } from "@/lib/useListSearchHeader";
import { ProfileStats } from "./ProfileStats";

export function ProfileCollection({
  snapshot,
  counts: knownCounts,
  subjectId,
  viewerSnapshot,
  onSearchActiveChange,
}: {
  snapshot: string;
  counts?: BggCollectionCounts;
  subjectId?: string;
  viewerSnapshot?: string;
  onSearchActiveChange?: (active: boolean) => void;
}) {
  const { t, i18n } = useLingui(),
    o = useCommunityApi();
  const other = Boolean(subjectId && subjectId !== o.userId);
  const filter = useBggCollectionFilters(viewerSnapshot);
  const [order, setOrder] = useState<BggGameOrder>(bggGameDefaultOrder);
  const headerSearch = useListSearchHeader(filter.reset, onSearchActiveChange);
  const q = useBggCollection({
    ...o,
    subjectId,
    snapshot,
    query: filter.search,
    order,
    types: filter.types,
    wishlist: filter.wishlist,
    commonSnapshot: other ? filter.commonSnapshot : undefined,
  });
  const scope = JSON.stringify([
    o.apiUrl,
    o.userId,
    subjectId,
    snapshot,
    filter.search,
    filter.types,
    filter.wishlist,
    filter.commonSnapshot,
    order,
  ]);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const [window, setWindow] = useState({ scope, pages: 1 });
  if (window.scope !== scope) setWindow({ scope, pages: 1 });
  const count = window.scope === scope ? window.pages : 1;
  const pages = communityAccessDenied(q.error) ? undefined : q.data?.pages;
  const items = useMemo(
    () => pages?.slice(0, count).flatMap((page) => page.items) ?? [],
    [pages, count],
  );
  const cachedMore = (pages?.length ?? 0) > count;
  const hasMore = cachedMore || q.hasNextPage;
  const loadMore = useCallback(() => {
    if (
      scopeRef.current !== scope ||
      (!cachedMore && (!q.hasNextPage || q.isFetching || q.isError))
    )
      return;
    setWindow((old) =>
      old.scope === scope && old.pages < count + 1 ? { scope, pages: count + 1 } : old,
    );
    if (!cachedMore) void q.fetchNextPage({ cancelRefetch: false });
  }, [scope, cachedMore, q.hasNextPage, q.isFetching, q.isError, q.fetchNextPage, count]);
  const counts = communityAccessDenied(q.error) ? undefined : (pages?.[0]?.counts ?? knownCounts);
  const number = useMemo(
    () => new Intl.NumberFormat(i18n.locale, { maximumFractionDigits: 2 }),
    [i18n.locale],
  );
  const ratingLabel = t`Personal BGG rating`;
  const unavailable = t`N/A`;
  const renderItem = useCallback(
    (item: BggCollectionItem) => (
      <CollectionRow item={item} number={number} label={ratingLabel} unavailable={unavailable} />
    ),
    [number, ratingLabel, unavailable],
  );
  return (
    <section data-input-scope className="space-y-4" aria-label={t`Collection`}>
      <div hidden={headerSearch.active} className={headerSearch.active ? "hidden" : "contents"}>
        {q.isPending && !counts ? (
          <Skeleton className="h-20 w-full rounded-xl" />
        ) : (
          <ProfileStats
            items={[
              {
                label: t`Games without expansions`,
                value: counts ? number.format(counts.withoutExpansions) : t`N/A`,
              },
              {
                label: t`Games including expansions`,
                value: counts ? number.format(counts.withExpansions) : t`N/A`,
              },
              { label: t`Wishlist`, value: counts ? number.format(counts.wishlist) : t`N/A` },
            ]}
          />
        )}
        {pages?.[0]?.counts === null && !knownCounts && !other ? (
          <p className="text-sm text-muted">{t`Synchronize again to include expansions and collection counts.`}</p>
        ) : null}
      </div>
      <div data-collection-filters className="space-y-2">
        <ListSearch
          query={filter.query}
          onQueryChange={filter.setQuery}
          label={t`Filter collection`}
          placeholder={t`Filter collection games`}
          showSearchGuidance={false}
          headerSearch={headerSearch}
          selected={filter.selected}
          onToggle={filter.toggle}
          options={[
            { key: "games", label: t`Games`, icon: Gamepad2 },
            { key: "expansions", label: t`Expansions`, icon: Puzzle },
            { key: "wishlist", label: t`Wishlist`, icon: Heart },
            ...(other
              ? [
                  {
                    key: "common" as const,
                    label: t`In common`,
                    icon: UsersRound,
                    disabled: !viewerSnapshot,
                  },
                ]
              : []),
          ]}
        />
        <ListOrdering fields={bggGameSortFields} order={order} onChange={setOrder} />
        {headerSearch.active && other && !viewerSnapshot ? (
          <p className="text-sm text-muted">{t`Synchronize your BGG collection to find games in common.`}</p>
        ) : null}
      </div>
      <div>
        {q.isError ? (
          <div role="alert" className="space-y-2">
            <p className="text-danger">{t`Could not load collection`}</p>
            <Button variant="secondary" onPress={() => void q.refetch()}>{t`Try again`}</Button>
          </div>
        ) : null}
        {q.isPending && !pages ? <Skeleton className="h-24 w-full rounded-xl" /> : null}
        {!q.isPending && !q.isError && !hasMore && items.length === 0 ? (
          <EmptyList icon={<LibraryBig className="size-7" />}>{t`No games found`}</EmptyList>
        ) : null}
        {items.length ? (
          <WindowedList
            key={scope}
            items={items}
            itemKey={collectionGameKey}
            label={t`Collection games`}
            estimatedRowHeight={76}
            onEndReached={loadMore}
            renderItem={renderItem}
          />
        ) : null}
        {q.isFetchingNextPage ? <Skeleton className="h-12 w-full rounded-xl" /> : null}
      </div>
    </section>
  );
}

const collectionGameKey = (item: BggCollectionItem) => String(item.id);

const CollectionRow = memo(function CollectionRow({
  item,
  number,
  label,
  unavailable,
}: {
  item: BggCollectionItem;
  number: Intl.NumberFormat;
  label: string;
  unavailable: string;
}) {
  const rating = item.userRating === null ? unavailable : number.format(item.userRating);
  return (
    <GameListCard
      game={item}
      name={item.name}
      imageUrl={item.imageUrl}
      actions={
        <Chip
          size="sm"
          variant="soft"
          color={personalRatingColor(item.userRating)}
          aria-label={`${label}: ${rating}`}
          className="min-w-11 justify-center font-semibold tabular-nums"
        >
          <Chip.Label>{rating}</Chip.Label>
        </Chip>
      }
    />
  );
});
