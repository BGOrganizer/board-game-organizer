import {
  type BoardGame,
  type Notification,
  type NotificationImage,
  notificationImageSchema,
} from "@board-game-organizer/schemas";
import type { ClientSession, Db } from "mongodb";
import { RelationshipRepository } from "../contacts/relationship.repository";
import { COLLECTIONS } from "../db";
import { publicUserName } from "../users/public-user-name";
import { UsersRepository } from "../users/users.repository";

type ImageSource = Pick<Notification, "href" | "kind" | "actorUserId" | "recipientUserId"> & {
  gameId?: number;
};

const uuid = "[a-f\\d]{8}-[a-f\\d]{4}-[a-f\\d]{4}-[a-f\\d]{4}-[a-f\\d]{12}";
const groupPath = new RegExp(`^/(groups|moderation)/(${uuid})$`, "i");
const eventPath = new RegExp(`^/events/(${uuid})(?:/tables/(${uuid}))?$`, "i");
const contactKinds = new Set<string>([
  "follow",
  "friend_request",
  "friend_request_accepted",
  "friend_invitation_accepted",
]);
const gameKinds = new Set<string>([
  "table_game_proposal_created",
  "table_game_proposal_accepted",
  "table_game_proposal_rejected",
  "table_game_added",
]);

export function hasNotificationImageSource(note: Pick<ImageSource, "href" | "kind">) {
  return contactKinds.has(note.kind) || groupPath.test(note.href) || eventPath.test(note.href);
}

function httpsImage(value?: string | null) {
  if (!value || value.length > 2048) return undefined;
  const url = URL.parse(value);
  return url?.protocol === "https:" && !url.username && !url.password ? url.href : undefined;
}

/** Reuse current detail access for art and logo display, including previously read notices. */
export class NotificationImages {
  private readonly cache = new Map<string, Promise<NotificationImage | undefined>>();
  constructor(
    private db: Db,
    private session?: ClientSession,
  ) {}

  read(note: ImageSource): Promise<NotificationImage | undefined> {
    const key = JSON.stringify([
      note.recipientUserId,
      note.href,
      contactKinds.has(note.kind) ? note.actorUserId : null,
      gameKinds.has(note.kind) ? (note.gameId ?? 0) : null,
    ]);
    const cached = this.cache.get(key);
    if (cached) return cached;
    const value = this.resolve(note)
      .then((image) => notificationImageSchema.safeParse(image).data)
      .catch(() => undefined);
    this.cache.set(key, value);
    return value;
  }

  private async resolve(note: ImageSource): Promise<NotificationImage | undefined> {
    const viewer = note.recipientUserId;
    if (contactKinds.has(note.kind)) {
      const relationships = new RelationshipRepository(this.db, this.session);
      if (await relationships.isBlocked(viewer, note.actorUserId)) return;
      const user = await new UsersRepository(this.db, this.session).findById(note.actorUserId);
      if (!user) return;
      const url = httpsImage(user.avatarUrl);
      return { type: "person", name: publicUserName(user).slice(0, 512), ...(url ? { url } : {}) };
    }

    const group = groupPath.exec(note.href);
    const event = eventPath.exec(note.href);
    if (!group && !event) return;
    // Load only for a resource notice. Record services already own event and group access.
    const { recordServices } = await import("../community/record-services");
    const services = recordServices(this.db, this.session);
    if (group) {
      const record = await (group[1] === "moderation"
        ? services.groups.moderationDetail(viewer, group[2])
        : services.groups.detail(viewer, group[2]));
      return {
        type: "artwork",
        variant: "groups",
        seed: record.id,
        ...(record.logo && record.logo.length <= 128_000 ? { logo: record.logo } : {}),
      };
    }

    if (!event) return;
    const [, eventId, tableId] = event;
    await services.events.activityResource(viewer, eventId, tableId);
    if (gameKinds.has(note.kind)) {
      if (!note.gameId) return;
      const game = await this.db
        .collection<BoardGame>(COLLECTIONS.BOARD_GAMES)
        .findOne({ id: note.gameId }, { session: this.session, projection: { image: 1 } });
      const url = httpsImage(game?.image);
      return url ? { type: "game", url } : undefined;
    }
    return { type: "artwork", variant: tableId ? "tables" : "events", seed: tableId ?? eventId };
  }
}
