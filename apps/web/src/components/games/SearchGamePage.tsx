"use client";

import {
  type BggGameOrder,
  type BggPickerItem,
  type BggSearchItem,
  bggGameDefaultOrder,
  bggGameSortFields,
} from "@board-game-organizer/schemas";
import {
  type BggPickerTableScope,
  bggGameMetadataQuery,
  bggPickerQuery,
  bggPickerUnavailable,
  mergeBggGameMetadata,
  useBggAccount,
  useBggPicker,
  useGameListWindow,
} from "@board-game-organizer/shared";
import { Button, Skeleton } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { hashKey, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Gamepad2, LibraryBig, Plus, UsersRound } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EmptyList } from "@/components/common/ui/EmptyList";
import { ListOrdering } from "@/components/common/ui/ListOrdering";
import { ListSearch } from "@/components/common/ui/ListSearch";
import { WindowedList } from "@/components/common/ui/WindowedList";
import { GameListCard } from "@/components/games/GameListCard";
import { useListSearchHeader } from "@/lib/useListSearchHeader";

interface Props {
  apiUrl: string;
  token: string | null;
  getToken?: () => Promise<string | null>;
  userId?: string | null;
  protectionBypass?: string | null;
  excludeIds?: number[];
  proposalScope?: { eventId: string; tableId: string };
  tableScope?: BggPickerTableScope;
  onSelect: (game: BggSearchItem) => void;
  onClose: () => void;
}

export function SearchGamePage({
  apiUrl,
  token,
  getToken,
  userId,
  protectionBypass,
  excludeIds = [],
  proposalScope,
  tableScope,
  onSelect,
  onClose,
}: Props) {
  const { t } = useLingui();
  const client = useQueryClient();
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<BggGameOrder>(bggGameDefaultOrder);
  const [debounced, setDebounced] = useState("");
  const [collection, setCollection] = useState(true);
  const [participantSource, setParticipants] = useState(false);
  const reset = useCallback(() => {
    setQuery("");
    setDebounced("");
    setCollection(true);
    setParticipants(false);
  }, []);
  const headerSearch = useListSearchHeader(reset);
  const selected = useRef(false);
  const excludeSet = useMemo(() => new Set(excludeIds), [excludeIds]);
  const freshToken = useCallback(
    async () => (getToken ? await getToken() : token),
    [getToken, token],
  );
  const account = useBggAccount({ apiUrl, getToken: freshToken, userId, protectionBypass });
  const hasCollection = Boolean(account.account.data?.active);
  const participants = participantSource && Boolean(tableScope);
  const search = !(collection && hasCollection) && !participants;
  const pickerOptions = {
    apiUrl,
    getToken: freshToken,
    userId,
    query: debounced,
    order,
    search,
    collection: collection && hasCollection,
    snapshot: account.account.data?.active?.snapshot,
    protectionBypass,
    proposalScope,
    participants,
    tableScope,
  };
  const picker = useBggPicker(pickerOptions);
  const denied = bggPickerUnavailable(picker.error);
  const scope = hashKey([
    ...bggPickerQuery(pickerOptions).queryKey,
    picker.data?.pages[0]?.sourceEpoch,
    denied,
  ]);
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const { items, hasMore, beginScroll, endReached } = useGameListWindow({
    scope,
    pages: denied ? undefined : picker.data?.pages,
    excludedIds: excludeSet,
    ...picker,
  });
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const select = (item: BggPickerItem) => {
    if (scopeRef.current !== scope || denied || selected.current || excludeSet.has(item.id)) return;
    selected.current = true;
    // Preserve supplied catalog metadata; scheduling applies its own duration convention.
    const details = client.getQueryData(
      bggGameMetadataQuery(client, pickerOptions, item, false).queryKey,
    );
    onSelect(mergeBggGameMetadata(item, details));
  };

  const active = (search && debounced.length >= 4) || (collection && hasCollection) || participants;
  return (
    <div data-input-scope className="mx-auto w-full max-w-5xl pb-8">
      {!headerSearch.active ? (
        <div className="mb-4 flex items-center gap-2">
          <Button isIconOnly variant="ghost" aria-label={t`Back`} onPress={onClose}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <h2 className="text-lg font-semibold">{t`Select a board game`}</h2>
        </div>
      ) : null}
      <div className="space-y-2">
        <ListSearch
          query={query}
          onQueryChange={setQuery}
          label={t`Search board games`}
          placeholder={t`Search board games`}
          showSearchGuidance={!headerSearch.active}
          searchHelp={t`Choose collections to filter, or turn all collection filters off to search the catalog (at least 4 characters).`}
          headerSearch={headerSearch}
          options={[
            ...(hasCollection
              ? [{ key: "collection" as const, label: t`Collection`, icon: LibraryBig }]
              : []),
            ...(tableScope
              ? [
                  {
                    key: "participants" as const,
                    label: t`Participants' collections`,
                    icon: UsersRound,
                  },
                ]
              : []),
          ]}
          selected={[
            ...(collection && hasCollection ? ["collection" as const] : []),
            ...(participants ? ["participants" as const] : []),
          ]}
          onToggle={(key) => {
            if (key === "participants") setParticipants((value) => !value);
            else setCollection((value) => !value);
          }}
        />
        <ListOrdering fields={bggGameSortFields} order={order} onChange={setOrder} />
      </div>
      {picker.isError || account.account.isError ? (
        <Button
          className="mt-3"
          variant="outline"
          onPress={() => {
            if (account.account.isError) void account.account.refetch();
            if (picker.isError)
              void (picker.isFetchNextPageError
                ? picker.fetchNextPage({ cancelRefetch: false })
                : picker.refetch());
          }}
        >
          {t`Search failed. Retry`}
        </Button>
      ) : null}
      {picker.isPending &&
      ((search && debounced.length >= 4) || (collection && hasCollection) || participants) ? (
        <div className="mt-3 space-y-2">
          <Skeleton className="h-12 w-full rounded-lg" />
          <Skeleton className="h-12 w-full rounded-lg" />
        </div>
      ) : null}
      {!picker.isPending && !picker.isError && !hasMore && items.length === 0 && active ? (
        <EmptyList icon={<Gamepad2 className="size-7" />}>{t`No games found`}</EmptyList>
      ) : null}
      {active && (items.length || hasMore) ? (
        <div className="mt-3">
          <WindowedList
            key={scope}
            items={items}
            itemKey={(item) => String(item.id)}
            label={t`Board games`}
            estimatedRowHeight={76}
            onBeginScroll={beginScroll}
            onEndReached={endReached}
            renderItem={(item) => (
              <GameListCard
                game={item}
                name={item.name}
                imageUrl={item.imageUrl}
                onPress={() => select(item)}
                actions={
                  <Button
                    isIconOnly
                    variant="primary"
                    aria-label={`${t`Select`}: ${item.name}`}
                    onPress={() => select(item)}
                  >
                    <Plus className="size-5" aria-hidden />
                  </Button>
                }
              />
            )}
          />
          {picker.isFetchingNextPage ? <Skeleton className="h-12 w-full rounded-xl" /> : null}
        </div>
      ) : null}
    </div>
  );
}
