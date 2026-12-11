"use client";

import type { GroupRecordResponse } from "@board-game-organizer/schemas";
import {
  communityAccessDenied,
  useGroupRecords,
  useListSearch,
} from "@board-game-organizer/shared";
import { Button, Label, ListBox, Select, Skeleton } from "@heroui/react";
import { Collection, ListLayout, Virtualizer } from "@heroui/react/rac";
import { useLingui } from "@lingui/react/macro";
import { CircleOff } from "lucide-react";
import { useRef, useState } from "react";
import { HeaderBackButton } from "@/components/common/layout/HeaderBackButton";
import { SearchInput } from "@/components/common/ui/SearchInput";
import { GroupArtwork } from "@/components/groups/GroupArtwork";
import { useCommunityApi } from "@/lib/useCommunityApi";
import { usePickerSearchDock } from "@/lib/usePickerSearchDock";

export function EventGroupSelect({
  groupId,
  group,
  locked,
  busy,
  onChange,
}: {
  groupId: string | null;
  group?: GroupRecordResponse;
  locked: boolean;
  busy: boolean;
  onChange: (id: string | null, type: "PRIVATE" | "PUBLIC" | null) => void;
}) {
  const { t } = useLingui(),
    options = useCommunityApi();
  const [open, setOpen] = useState(false);
  const search = useListSearch<never>([]);
  const list = useRef<HTMLDivElement>(null);
  const dock = usePickerSearchDock();
  const restoreSearch = () => {
    dock.reset();
    search.reset();
  };
  const backFromSearch = () => {
    list.current?.focus();
    restoreSearch();
  };
  const groups = useGroupRecords(
    { ...options, enabled: options.enabled !== false && !locked },
    "mine",
    search.search,
    ["admin"],
  );
  const loadMore = () => groups.fetchNextPage({ cancelRefetch: false });
  const denied = communityAccessDenied(groups.error);
  const rows = denied ? [] : groups.items.filter((row) => row.canInvite);
  if (group && !denied && !rows.some((row) => row.id === group.id)) rows.unshift(group);
  return (
    <Select
      aria-label={t`Group`}
      name="groupId"
      className="w-full"
      isDisabled={busy || locked}
      value={groupId ?? "none"}
      isOpen={open}
      onOpenChange={(value) => {
        setOpen(value);
        if (!value) restoreSearch();
      }}
      onChange={(value) => {
        if (locked || busy || value === null) return;
        if (value === "none") onChange(null, null);
        else {
          const selected = rows.find((row) => row.id === String(value));
          if (selected?.canInvite) onChange(selected.id, selected.type);
        }
      }}
    >
      <Select.Trigger data-form-control className="w-full">
        <Select.Value className="min-w-0 flex-1 truncate text-left">
          {() => (group && !denied ? group.name : groupId ? t`Group` : t`No group`)}
        </Select.Value>
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover
        data-input-scope
        data-input-overlay
        data-event-group-search-docked={dock.active || undefined}
        className="flex w-(--trigger-width) max-w-[calc(100vw-2rem)] flex-col overflow-hidden"
        style={dock.style}
      >
        <div
          className="flex min-h-0 flex-col overflow-hidden"
          onFocusCapture={dock.onFocus}
          onBlurCapture={dock.onBlur}
        >
          <div className="flex items-center gap-1">
            {dock.active ? <HeaderBackButton onPress={backFromSearch} /> : null}
            <div className="min-w-0 flex-1">
              <SearchInput
                value={search.query}
                onChange={search.setQuery}
                placeholder={t`Search groups`}
                label={<Label className="sr-only">{t`Search groups`}</Label>}
              />
            </div>
          </div>
          <Virtualizer layout={ListLayout} shouldObserveItemSize>
            <ListBox
              ref={list}
              data-input-results
              aria-label={t`Groups`}
              className="h-[var(--input-results-height,12rem)] max-h-48 min-w-0 max-w-full overflow-y-auto p-0"
              onScroll={({ currentTarget }) => {
                if (
                  currentTarget.scrollHeight -
                    currentTarget.scrollTop -
                    currentTarget.clientHeight <
                    160 &&
                  groups.hasNextPage &&
                  !groups.isFetchingNextPage &&
                  !groups.isFetchNextPageError
                )
                  void loadMore();
              }}
            >
              <ListBox.Item id="none" textValue={t`No group`}>
                <CircleOff aria-hidden className="size-5" />
                <span>{t`No group`}</span>
                <ListBox.ItemIndicator />
              </ListBox.Item>
              <Collection items={rows}>
                {(row) => (
                  <ListBox.Item id={row.id} textValue={row.name} isDisabled={!row.canInvite}>
                    <GroupArtwork group={row} size={40} status="none" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{row.name}</span>
                      <span className="text-xs text-muted">
                        {row.type === "PUBLIC" ? t`Public` : t`Private`}
                      </span>
                    </span>
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                )}
              </Collection>
            </ListBox>
          </Virtualizer>
          {groups.isPending || groups.isFetchingNextPage ? (
            <Skeleton className="h-16 w-full rounded-xl" />
          ) : null}
          {groups.isError ? (
            <div role="alert">
              <p className="text-danger">{t`Could not load groups`}</p>
              <Button
                variant="outline"
                onPress={() => void (groups.isFetchNextPageError ? loadMore() : groups.refetch())}
              >{t`Try again`}</Button>
            </div>
          ) : !groups.isPending && !rows.length ? (
            <p className="text-sm text-muted">{t`No groups found`}</p>
          ) : null}
          {groups.hasNextPage ? (
            <Button
              variant="outline"
              isDisabled={groups.isFetchingNextPage}
              onPress={() => void loadMore()}
            >{t`Load more groups`}</Button>
          ) : null}
        </div>
      </Select.Popover>
    </Select>
  );
}
