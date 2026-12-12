"use client";

import { EVENT_WALL_TEXT_LIMIT } from "@board-game-organizer/schemas";

import { type CommunityApiOptions, useEventWallComments } from "@board-game-organizer/shared";
import { Button, Skeleton, TextArea, TextField } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { Send } from "lucide-react";
import { useState } from "react";
import { WindowedList } from "@/components/common/ui/WindowedList";
import { EventSocialIdentity } from "./EventSocialIdentity";

export function EventWallComments({
  options,
  eventId,
  postId,
}: {
  options: CommunityApiOptions;
  eventId: string;
  postId: string;
}) {
  const { t } = useLingui();
  const { comments, list, addComment, coolingDown } = useEventWallComments(
    options,
    eventId,
    postId,
    true,
  );
  const [draft, setDraft] = useState("");
  return (
    <section className="space-y-3 border-t border-border pt-3" aria-label={t`Comments`}>
      {list.isPending ? <Skeleton className="h-14 w-full rounded-lg" /> : null}
      {list.isError && !comments.length ? (
        <div role="alert" className="space-y-2">
          <p>{t`Could not load comments`}</p>
          <Button
            size="sm"
            variant="outline"
            onPress={() => void list.refetch()}
          >{t`Try again`}</Button>
        </div>
      ) : null}
      {!list.isPending && !list.isError && !comments.length ? (
        <p className="text-sm text-muted">{t`No comments yet`}</p>
      ) : null}
      {comments.length ? (
        <WindowedList
          items={comments}
          itemKey={(comment) => comment.id}
          label={t`Comments`}
          estimatedRowHeight={72}
          onEndReached={() => {}}
          renderItem={(comment) => (
            <div className="space-y-1">
              <EventSocialIdentity
                author={comment.author}
                createdAt={comment.createdAt}
                stackRole
              />
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-sm">{comment.text}</p>
            </div>
          )}
        />
      ) : null}
      {list.hasNextPage ? (
        <Button
          size="sm"
          variant="outline"
          isDisabled={list.isFetchingNextPage}
          onPress={() => void list.fetchNextPage()}
        >
          {list.isFetchNextPageError ? t`Try again` : t`Load more comments`}
        </Button>
      ) : null}
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const text = draft.trim();
          if (!text || addComment.isPending || coolingDown) return;
          const submittedDraft = draft;
          setDraft("");
          addComment.mutate(text, {
            onError: () => setDraft((current) => current || submittedDraft),
          });
        }}
      >
        <TextField fullWidth aria-label={t`Write a comment`} value={draft} onChange={setDraft}>
          <TextArea rows={1} placeholder={t`Write a comment`} maxLength={EVENT_WALL_TEXT_LIMIT} />
        </TextField>
        <Button
          type="submit"
          isIconOnly
          aria-label={t`Send comment`}
          isDisabled={!draft.trim() || addComment.isPending || coolingDown}
        >
          <Send className="size-4" aria-hidden />
        </Button>
      </form>
      {coolingDown ? (
        <p
          role="status"
          className="text-sm text-muted"
        >{t`Wait a moment before commenting again.`}</p>
      ) : null}
      {addComment.isError ? (
        <p role="alert" className="text-sm text-danger">{t`Could not send comment. Try again.`}</p>
      ) : null}
    </section>
  );
}
