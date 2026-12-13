"use client";
import {
  createGroupRecordSchema,
  type GroupRecordResponse,
  type MatchLocation,
} from "@board-game-organizer/schemas";
import type { CreateGroupVariables, EditGroupVariables } from "@board-game-organizer/shared";
import {
  communityAccessDenied,
  creationState,
  formatUsername,
  groupRecordKeys,
  useClientMutationDraft,
  useFavoriteLocations,
  useGroupCreationDraft,
  useGroupRecord,
  useGroupRecordActions,
} from "@board-game-organizer/shared";
import { Button, Skeleton, TextField } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { ArrowLeft, Save, Send, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { HeaderActions } from "@/components/common/layout/HeaderActions";
import { HEADER_ICON_CLASS, headerButtonProps } from "@/components/common/layout/headerStyles";
import { AddUserRow } from "@/components/common/ui/AddUserRow";
import { GroupedList } from "@/components/common/ui/GroupedList";
import { NameInput } from "@/components/common/ui/NameInput";
import { SearchHelpLabel } from "@/components/common/ui/SearchHelpLabel";
import { UserListRow } from "@/components/common/ui/UserListRow";
import { PeoplePicker } from "@/components/contacts/PeoplePicker";
import { LocationFavoriteButton } from "@/components/locations/LocationFavoriteButton";
import { LocationListRow } from "@/components/locations/LocationListRow";
import { SearchLocationPage } from "@/components/locations/SearchLocationPage";
import { useCommunityApi } from "@/lib/useCommunityApi";
import { GroupLogoPicker } from "./GroupLogoPicker";
import { GroupVisibilityPicker } from "./GroupVisibilityPicker";

type Friend = {
  id: string;
  name: string;
  username?: string | null;
  email: string | null;
  avatarUrl: string | null;
};
export function GroupWizard({ groupId, draftId }: { groupId?: string; draftId?: string }) {
  const options = useCommunityApi(),
    { t } = useLingui();
  const detail = useGroupRecord(
    { ...options, enabled: Boolean(groupId) && options.enabled !== false },
    groupId ?? "",
  );
  if (groupId && (communityAccessDenied(detail.error) || !detail.data || !detail.data.canEdit))
    return (
      <UnavailableEditor>
        {detail.isPending ? (
          <Skeleton className="h-40 w-full rounded-xl" />
        ) : (
          <div role="alert">
            <p className="text-danger">{t`Could not load group details`}</p>
            <Button variant="outline" onPress={() => void detail.refetch()}>{t`Try again`}</Button>
          </div>
        )}
      </UnavailableEditor>
    );
  if (draftId) return <RecoveredEditor draftId={draftId} />;
  return (
    <Editor
      key={`${options.apiUrl}/${options.userId}/${groupId ?? "new"}`}
      group={groupId ? detail.data : undefined}
    />
  );
}
function RecoveredEditor({ draftId }: { draftId: string }) {
  const options = useCommunityApi(),
    { t } = useLingui(),
    recovery = useGroupCreationDraft(options, draftId);
  if (!recovery || creationState(recovery).phase !== "failed")
    return (
      <UnavailableEditor>
        <p role="alert" className="text-danger">{t`Could not recover draft`}</p>
      </UnavailableEditor>
    );
  return (
    <Editor key={`${options.apiUrl}/${options.userId}/${draftId}`} recovery={recovery.variables} />
  );
}
function UnavailableEditor({ children }: { children: ReactNode }) {
  const { t } = useLingui(),
    router = useRouter();
  return (
    <div className="space-y-4">
      <HeaderActions
        back={
          <Button
            {...headerButtonProps}
            variant="ghost"
            aria-label={t`Back`}
            onPress={() => router.back()}
          >
            <ArrowLeft className={HEADER_ICON_CLASS} aria-hidden />
          </Button>
        }
      />
      {children}
    </div>
  );
}
function Editor({
  group,
  recovery,
}: {
  group?: GroupRecordResponse;
  recovery?: CreateGroupVariables;
}) {
  const { t } = useLingui(),
    options = useCommunityApi(),
    router = useRouter(),
    actions = useGroupRecordActions(options, group?.id),
    edit = useClientMutationDraft<EditGroupVariables>(
      groupRecordKeys.mutation(options, group?.id ?? "", "update"),
      group?.version,
    ),
    editDraft = group ? edit?.variables : undefined,
    checking = edit?.phase === "saving" || edit?.phase === "verifying";
  const [name, setName] = useState(
      editDraft?.clientDraft?.name ??
        editDraft?.input.name ??
        group?.name ??
        recovery?.clientDraft?.name ??
        recovery?.name ??
        "",
    ),
    [type, setType] = useState<"PRIVATE" | "PUBLIC">(group?.type ?? recovery?.type ?? "PRIVATE"),
    [baseVersion] = useState(group?.version ?? 0);
  const [location, setLocation] = useState<MatchLocation | undefined>(
      editDraft ? editDraft.input.location : (group?.location ?? recovery?.location),
    ),
    [logo, setLogo] = useState<{ id: string; preview: string } | null>(
      editDraft
        ? editDraft.input.logoAssetId
          ? { id: editDraft.input.logoAssetId, preview: editDraft.clientDraft?.logoPreview ?? "" }
          : null
        : group?.logoAssetId
          ? { id: group.logoAssetId, preview: group.logo ?? "" }
          : recovery?.logoAssetId
            ? { id: recovery.logoAssetId, preview: recovery.clientDraft?.logoPreview ?? "" }
            : null,
    );
  const [friends, setFriends] = useState<Friend[]>(
      type === "PRIVATE" ? (recovery?.clientDraft?.friends ?? []) : [],
    ),
    [picking, setPicking] = useState<"location" | "friend" | null>(null),
    [uploading, setUploading] = useState(false),
    [submitting, setSubmitting] = useState(false),
    [attempted, setAttempted] = useState(false);
  const submitted = useRef(false);
  const conflict = Boolean(group && group.version !== baseVersion);
  const favorites = useFavoriteLocations(options, location ? [location] : []);
  const changeVisibility = (value: "PRIVATE" | "PUBLIC") => {
    if (group || submitting || value === type) return;
    setType(value);
    setFriends([]);
    setPicking(null);
  };
  const revision = {
    name,
    ...(location ? { location } : {}),
    ...(logo ? { logoAssetId: logo.id } : {}),
  };
  const valid = createGroupRecordSchema.safeParse({
    type,
    ...revision,
    invitedUserIds: type === "PRIVATE" && !group ? friends.map((user) => user.id) : [],
  });
  const fieldError = (field: string) =>
    attempted && !valid.success && valid.error.issues.some((issue) => issue.path[0] === field);
  const save = () => {
    setAttempted(true);
    if (
      submitted.current ||
      conflict ||
      (group && (actions.busy || checking)) ||
      uploading ||
      !valid.success
    )
      return;
    const {
      type: _type,
      invitedUserIds: _invites,
      clientRequestId: _request,
      ...fields
    } = valid.data;
    submitted.current = true;
    setSubmitting(true);
    const clientDraft = { name, logoPreview: logo?.preview, friends };
    if (group)
      actions.update.mutate({
        id: group.id,
        input: { ...fields, version: baseVersion },
        clientDraft,
      });
    else
      actions.create.mutate({
        ...valid.data,
        clientRequestId: recovery?.clientRequestId,
        clientDraft,
      });
    router.replace(group ? `/groups/${group.id}` : "/groups");
  };
  if (picking === "location")
    return (
      <SearchLocationPage
        {...options}
        protectionBypass={options.protectionBypass ?? undefined}
        favorites={favorites}
        initial={location}
        onSelect={(value) => {
          setLocation(value);
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />
    );
  if (picking === "friend" && type === "PRIVATE" && !group)
    return (
      <PeoplePicker
        friendsOnly
        excludeIds={friends.map((user) => user.id)}
        onSelect={(user) => {
          if (submitting) return;
          setFriends((current) =>
            current.some((item) => item.id === user.id) ? current : [...current, user],
          );
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />
    );
  return (
    <section data-form-scope className="mx-auto flex w-full max-w-3xl flex-col gap-4 pb-28">
      <div className="flex items-center gap-2">
        <Button isIconOnly variant="ghost" aria-label={t`Back`} onPress={() => router.back()}>
          <ArrowLeft className="size-5" aria-hidden />
        </Button>
        <h1 className="text-xl font-semibold">{group ? t`Edit group` : t`New group`}</h1>
      </div>
      <GroupVisibilityPicker
        value={type}
        disabled={submitting || Boolean(group)}
        onChange={changeVisibility}
      />
      {group ? (
        <p className="text-sm text-muted">
          {type === "PUBLIC"
            ? t`Public groups require a logo, verified venue and approval. Group type cannot be changed.`
            : t`Private groups are invitation-only. Logo and verified venue are optional. Group type cannot be changed.`}
        </p>
      ) : null}
      {conflict ? (
        <p
          role="alert"
          className="text-danger"
        >{t`This group changed. Go back and reopen the editor before saving.`}</p>
      ) : null}
      {checking ? <p role="status">{t`Checking saved changes`}</p> : null}
      <TextField
        value={name}
        onChange={setName}
        isRequired
        isDisabled={submitting}
        isInvalid={fieldError("name")}
      >
        <SearchHelpLabel
          required
          label={t`Group name`}
          helpTitle={t`Field help`}
          help={t`Choose a name, from 5 to 30 characters.`}
        />
        <NameInput
          category="gruppo"
          onGenerate={setName}
          isDisabled={submitting}
          name="group-name"
          placeholder={t`Group name`}
          autoComplete="off"
        />
        {fieldError("name") ? (
          <p
            role="alert"
            className="text-sm text-danger"
          >{t`Choose a name, from 5 to 30 characters.`}</p>
        ) : null}
      </TextField>
      <div data-form-error={fieldError("logoAssetId") || undefined}>
        <GroupLogoPicker
          value={logo}
          required={type === "PUBLIC"}
          disabled={submitting}
          onChange={setLogo}
          onBusyChange={setUploading}
        />
        {fieldError("logoAssetId") ? (
          <p role="alert" className="text-sm text-danger">{t`Choose a group logo.`}</p>
        ) : null}
      </div>
      <div data-form-error={fieldError("location") || undefined}>
        <p className="font-bold">
          {t`Location`}
          {type === "PUBLIC" ? (
            <span aria-hidden className="text-danger">
              {" "}
              *
            </span>
          ) : null}
        </p>
        <GroupedList>
          <LocationListRow
            name={location?.name ?? t`Choose a location`}
            address={location?.address}
            pending={Boolean(location && favorites.isBusy?.(location))}
            label={t`Choose a location`}
            onPress={submitting || uploading ? undefined : () => setPicking("location")}
            leading={
              location ? (
                <LocationFavoriteButton location={location} favorites={favorites} />
              ) : undefined
            }
            actions={
              location && type === "PRIVATE" ? (
                <Button
                  isIconOnly
                  variant="danger-soft"
                  size="sm"
                  aria-label={t`Remove location`}
                  isDisabled={submitting || Boolean(location && favorites.isBusy?.(location))}
                  onPress={() => setLocation(undefined)}
                >
                  <X className="size-4" aria-hidden />
                </Button>
              ) : undefined
            }
          />
        </GroupedList>
        {fieldError("location") ? (
          <p role="alert" className="text-sm text-danger">{t`Choose a verified location.`}</p>
        ) : null}
      </div>
      {favorites.status.isError ? (
        <p role="alert" className="text-danger">{t`Could not load favorite locations`}</p>
      ) : null}
      {!group ? (
        <section className="space-y-2" aria-label={t`Invite friends`}>
          <h2 className="text-sm font-semibold">{t`Invite friends`}</h2>
          {type === "PUBLIC" ? (
            <p className="text-sm text-muted">{t`Invitations are only available for private groups.`}</p>
          ) : null}
          <GroupedList>
            {friends.map((user) => (
              <UserListRow
                key={user.id}
                name={user.name}
                avatarUrl={user.avatarUrl}
                secondary={formatUsername(user.username, "")}
                actions={
                  <Button
                    isIconOnly
                    size="sm"
                    variant="danger-soft"
                    aria-label={`${t`Remove invite`}: ${user.name}`}
                    isDisabled={submitting}
                    onPress={() =>
                      setFriends((current) => current.filter((item) => item.id !== user.id))
                    }
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                }
              />
            ))}
          </GroupedList>
          <GroupedList>
            <AddUserRow
              label={t`Add friend`}
              isDisabled={submitting || uploading || type === "PUBLIC"}
              onPress={() => {
                if (type === "PRIVATE") setPicking("friend");
              }}
            />
          </GroupedList>
        </section>
      ) : null}
      <div className="fixed inset-x-0 bottom-0 z-40 bg-background px-4 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <Button
          data-form-submit
          className="mx-auto flex w-full max-w-3xl"
          variant="primary"
          isDisabled={
            submitting || conflict || Boolean(group && (actions.busy || checking)) || uploading
          }
          onPress={() => void save()}
        >
          {type === "PUBLIC" ? (
            <Send className="size-4" aria-hidden />
          ) : (
            <Save className="size-4" aria-hidden />
          )}
          {type === "PUBLIC" ? t`Submit for review` : group ? t`Save changes` : t`Create group`}
        </Button>
      </div>
    </section>
  );
}
