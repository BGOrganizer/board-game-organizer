/** biome-ignore-all lint/suspicious/noThenProperty: MongoDB $switch uses literal then fields. */
import {
  NEW_PROPOSAL_NOTIFICATION_KINDS,
  NOTIFICATION_KINDS,
  type Notification,
  type NotificationAttentionTarget,
  type NotificationChangeReference,
  type NotificationChangeRow,
  type NotificationChangesPage,
  type NotificationChangesQuery,
  type NotificationChangesScope,
  type ReadNotificationChangesInput,
  TABLE_ACTIVITY_NOTIFICATION_KINDS,
} from "@board-game-organizer/schemas";
import {
  GROUP_ACCESS_LOSS_NOTICE_KINDS,
  notificationChangeFieldTabs,
  notificationChangeMessage,
  notificationChangesReadEffect,
  notificationChangeTab,
} from "@board-game-organizer/shared";
import { type ClientSession, type Db, type Document, ObjectId } from "mongodb";
import { COLLECTIONS } from "../db";
import { NotificationAttentionRepository } from "./notification-attention.repository";
import { localizedNotificationText } from "./notification-copy";
import { NotificationImages } from "./notification-images";
import { notificationRequiresResponse } from "./notification-response-protection";

type SourceRow = Notification & {
  _item?: { id: string; revision?: number; sectionId?: string };
  _lists: NotificationAttentionTarget[];
  _legacyItemId?: string;
  _ownerEvents: string[];
  _tableIds: string[];
  _effectiveAt: Date;
  _tab: string;
};

export class NotificationChangesRepository {
  constructor(
    private db: Db,
    private session?: ClientSession,
  ) {}
  private get opts() {
    return this.session ? { session: this.session } : {};
  }
  private async source(
    userId: string,
    scope: NotificationChangesScope,
    asOf: string,
    filter: Document = {},
    eligibilityAt?: string,
    includeTableActivity = false,
  ): Promise<Document[]> {
    const attention = new NotificationAttentionRepository(this.db, this.session);
    const owner = { kind: scope.kind, id: scope.id };
    const pattern = `^\\[\\s*"${scope.kind}"\\s*,\\s*"${scope.id}"\\s*,\\s*"([^"\\\\]+)"`;
    return [
      ...(await attention.authorizedSource(userId, asOf, filter, eligibilityAt)),
      {
        $match: {
          ...attention.sourceMatches(owner),
          kind: {
            $nin: [
              "group_invitation",
              "group_banned",
              "group_membership_rejected",
              "event_group_published",
              ...GROUP_ACCESS_LOSS_NOTICE_KINDS,
            ],
          },
          _kind: { $ne: null },
          $or: [
            { "_items.0": { $exists: true } },
            { attentionItems: { $exists: false }, "_items.0": { $exists: false } },
          ],
        },
      },
      {
        $set: { _changeItems: { $cond: [{ $gt: [{ $size: "$_items" }, 0] }, "$_items", [null]] } },
      },
      { $unwind: "$_changeItems" },
      {
        $set: {
          _item: "$_changeItems",
          _fieldMatch: {
            $regexFind: { input: { $ifNull: ["$_changeItems.id", ""] }, regex: pattern },
          },
          _eventTableActivity:
            scope.kind === "event"
              ? {
                  $and: [
                    "$_tableNotice",
                    { $in: ["$kind", [...TABLE_ACTIVITY_NOTIFICATION_KINDS]] },
                  ],
                }
              : { $literal: false },
        },
      },
      {
        $match: {
          $or: [
            { _fieldMatch: { $ne: null } },
            { _item: null, _kind: scope.kind, _idTarget: scope.id },
            ...(scope.kind === "event" ? [{ _tableNotice: true }] : []),
          ],
          ...(includeTableActivity ? {} : { _eventTableActivity: false }),
        },
      },
      {
        $set: {
          _field: { $arrayElemAt: ["$_fieldMatch.captures", 0] },
          _itemId: { $ifNull: ["$_item.id", ""] },
          _legacyItemId: {
            $cond: [
              { $in: ["$kind", [...NEW_PROPOSAL_NOTIFICATION_KINDS]] },
              "$_item.sectionId",
              "$$REMOVE",
            ],
          },
          _effectiveAt: { $ifNull: ["$_item.changedAt", "$createdAt"] },
        },
      },
      { $match: { _effectiveAt: { $lte: new Date(asOf) } } },
      {
        $set: {
          _tab: {
            $cond: [
              { $ne: ["$_itemId", ""] },
              {
                $switch: {
                  branches: Object.entries(notificationChangeFieldTabs[scope.kind]).map(
                    ([field, tab]) => ({ case: { $eq: ["$_field", field] }, then: tab }),
                  ),
                  default: null,
                },
              },
              {
                $switch: {
                  branches: NOTIFICATION_KINDS.map((kind) => ({
                    case: { $eq: ["$kind", kind] },
                    then: notificationChangeTab(scope, kind),
                  })),
                  default: "details",
                },
              },
            ],
          },
        },
      },
      ...(scope.kind === "event"
        ? [{ $set: { _tab: { $cond: ["$_tableNotice", "tables", "$_tab"] } } }]
        : []),
      ...(scope.kind === "table"
        ? [
            {
              $set: {
                _tab: {
                  $cond: [{ $eq: ["$kind", "event_results_available"] }, "results", "$_tab"],
                },
              },
            },
          ]
        : []),
      {
        $match: {
          _tab: { $ne: null },
          ...(scope.kind === "group"
            ? {
                $or: [{ _tab: { $ne: "members" } }, { "_group.0.memberReadable": true }],
              }
            : scope.kind === "event"
              ? {
                  $or: [
                    { _tab: { $ne: "participants" } },
                    { "_event.0.personalAccessOnly": { $ne: true } },
                  ],
                }
              : {}),
        },
      },
    ];
  }
  private async row(
    note: SourceRow,
    scope: NotificationChangesScope,
    locale?: "en" | "it",
    proposalLinks = false,
  ): Promise<NotificationChangeRow> {
    const itemId = proposalLinks ? note._item?.id : (note._legacyItemId ?? note._item?.id);
    const reference: NotificationChangeReference = {
      notificationId: note._id.toHexString(),
      ...(itemId ? { itemId } : {}),
      ...(note._item?.revision !== undefined ? { revision: note._item.revision } : {}),
      effectiveAt: note._effectiveAt.toISOString(),
    };
    return {
      ...reference,
      ...localizedNotificationText(note, locale),
      messageCode: notificationChangeMessage(scope, note.kind, note._item?.id),
      requiresResponse:
        note.kind !== "table_invitation" &&
        (await notificationRequiresResponse(this.db, note, this.session)),
      readReference: reference,
    };
  }
  async list(
    userId: string,
    query: NotificationChangesQuery,
    at?: string,
  ): Promise<NotificationChangesPage> {
    const asOf = new Date(
      Math.min(Date.parse(at ?? query.cursor?.asOf ?? new Date().toISOString()), Date.now()),
    ).toISOString();
    const after: Document[] = query.cursor
      ? [
          {
            $match: {
              $or: [
                { _effectiveAt: { $lt: new Date(query.cursor.effectiveAt) } },
                {
                  _effectiveAt: new Date(query.cursor.effectiveAt),
                  _id: { $lt: new ObjectId(query.cursor.notificationId) },
                },
                {
                  _effectiveAt: new Date(query.cursor.effectiveAt),
                  _id: new ObjectId(query.cursor.notificationId),
                  _itemId: { $gt: query.cursor.itemId },
                },
              ],
            },
          },
        ]
      : [];
    const [result] = await this.db
      .collection(COLLECTIONS.NOTIFICATIONS)
      .aggregate<{ counts: { _id: string; count: number }[]; rows: SourceRow[] }>(
        [
          ...(await this.source(
            userId,
            query,
            asOf,
            query.tableLinks
              ? {}
              : {
                  kind: { $nin: ["event_table_added", "table_invitation_accepted"] },
                  $nor: [
                    { kind: "event_booking_confirmed", "copy.tableNumber": { $exists: true } },
                  ],
                },
            at,
            true,
          )),
          {
            $facet: {
              counts: [
                {
                  $match: {
                    kind: {
                      $nin: [
                        "event_agreement_ready",
                        "event_agreement_blocked",
                        "event_confirmed",
                        "event_replanning",
                        "event_terminated",
                        "event_planning_mode_changed",
                        "event_player_preference_changed",
                        "event_date_proposals_enabled",
                        "event_date_proposals_disabled",
                        "event_location_proposals_enabled",
                        "event_location_proposals_disabled",
                        "group_member_left",
                        "group_membership_withdrawn",
                        "group_invitation_declined",
                      ],
                    },
                  },
                },
                { $group: { _id: "$_tab", count: { $sum: 1 } } },
              ],
              rows: [
                { $match: { _eventTableActivity: false } },
                ...(query.tab === "all" ? [] : [{ $match: { _tab: query.tab } }]),
                ...after,
                { $sort: { _effectiveAt: -1, _id: -1, _itemId: 1 } },
                { $limit: query.limit + 1 },
                {
                  $project: {
                    recipientUserId: 1,
                    actorUserId: 1,
                    gameId: 1,
                    kind: 1,
                    href: 1,
                    title: 1,
                    description: 1,
                    copy: 1,
                    _item: 1,
                    _legacyItemId: 1,
                    _effectiveAt: 1,
                  },
                },
              ],
            },
          },
        ],
        this.opts,
      )
      .toArray();
    const rows = (result?.rows ?? []).slice(0, query.limit);
    const changes: NotificationChangeRow[] = [];
    const images =
      query.tableLinks === "4" ? new NotificationImages(this.db, this.session) : undefined;
    for (const note of rows) {
      const image = await images?.read(note);
      const row = await this.row(
        note,
        query,
        query.locale,
        query.tableLinks !== "2" && !!query.tableLinks,
      );
      changes.push({ ...row, ...(image ? { image } : {}) });
    }
    const last = changes.at(-1);
    return {
      asOf,
      changes,
      nextCursor:
        (result?.rows.length ?? 0) > query.limit && last
          ? JSON.stringify({
              asOf,
              notificationId: last.notificationId,
              itemId: rows.at(-1)?._item?.id ?? "",
              effectiveAt: last.effectiveAt,
            })
          : null,
      tabCounts: {
        details: 0,
        members: 0,
        tables: 0,
        participants: 0,
        ...Object.fromEntries(
          (result?.counts ?? [])
            .filter((row) => row._id !== "results" || query.tableLinks === "4")
            .map((row) => [row._id, row.count]),
        ),
      },
    };
  }
  /** Exact displayed captures only. Reauthorization and writes run sequentially in the caller's domain transaction. */
  async read(userId: string, input: ReadNotificationChangesInput) {
    const through = new Date(Math.min(Date.parse(input.through), Date.now())).toISOString();
    let updated = 0;
    const targets: NotificationAttentionTarget[] = [{ kind: input.scope.kind, id: input.scope.id }];
    const readReferences: NotificationChangeReference[] = [];
    const selected: { note: SourceRow; reference: NotificationChangeReference }[] = [];
    for (const reference of input.references) {
      const itemId = reference.itemId ?? "";
      const field = itemId ? (JSON.parse(itemId) as string[])[2] : null;
      const itemMatch =
        field && ["dates", "locations", "games"].includes(field)
          ? { $or: [{ _itemId: itemId }, { _legacyItemId: itemId }] }
          : { _itemId: itemId };
      const candidates = await this.db
        .collection(COLLECTIONS.NOTIFICATIONS)
        .aggregate<SourceRow>(
          [
            ...(await this.source(userId, input.scope, through, {
              _id: new ObjectId(reference.notificationId),
            })),
            {
              $match: {
                ...(input.scope.tab === "all" ? {} : { _tab: input.scope.tab }),
                ...itemMatch,
                _effectiveAt: new Date(reference.effectiveAt),
                ...(reference.revision !== undefined
                  ? { "_item.revision": reference.revision }
                  : { "_item.revision": { $exists: false } }),
              },
            },
            { $limit: 1 },
          ],
          this.opts,
        )
        .toArray();
      const note = candidates[0];
      if (
        !note ||
        (note.kind !== "table_invitation" &&
          (await notificationRequiresResponse(this.db, note, this.session)))
      )
        continue;
      readReferences.push(reference);
      if (reference.itemId) targets.push({ kind: "item", id: reference.itemId });
      if (note._item?.sectionId && (JSON.parse(note._item.id) as string[])[2] !== "overview")
        targets.push({ kind: "item", id: note._item.sectionId });
      targets.push(...note._ownerEvents.map((id) => ({ kind: "event" as const, id })));
      targets.push(...note._tableIds.map((id) => ({ kind: "table" as const, id })));
      targets.push(...note._lists);
      selected.push({ note, reference });
    }
    const unique = [
      ...new Map(targets.map((target) => [`${target.kind}:${target.id}`, target])).values(),
    ];
    const attention = new NotificationAttentionRepository(this.db, this.session);
    const at = new Date().toISOString();
    const counts = { ...input.scope, tab: "none" as const, limit: 8 };
    const before = {
      snapshot: (await attention.snapshot(userId, unique, [], at)).snapshot,
      tabCounts: (await this.list(userId, counts, at)).tabCounts,
    };
    for (const { note, reference } of selected) {
      const filter = { _id: note._id, recipientUserId: userId, readAt: { $exists: false } };
      if (!note.attentionItems) {
        const result = await this.db
          .collection(COLLECTIONS.NOTIFICATIONS)
          .updateOne(filter, { $set: { readAt: new Date() } }, this.opts);
        updated += result.modifiedCount;
      } else {
        const result = await this.db.collection(COLLECTIONS.NOTIFICATIONS).updateOne(
          filter,
          [
            {
              $set: {
                attentionItems: {
                  $map: {
                    input: "$attentionItems",
                    as: "item",
                    in: {
                      $cond: [
                        {
                          $and: [
                            { $eq: ["$$item.id", note._item?.id] },
                            {
                              $eq: [
                                { $ifNull: ["$$item.revision", null] },
                                reference.revision ?? null,
                              ],
                            },
                            {
                              $eq: [
                                { $ifNull: ["$$item.changedAt", "$createdAt"] },
                                new Date(reference.effectiveAt),
                              ],
                            },
                            { $eq: [{ $ifNull: ["$$item.readAt", null] }, null] },
                          ],
                        },
                        { $mergeObjects: ["$$item", { readAt: "$$NOW" }] },
                        "$$item",
                      ],
                    },
                  },
                },
              },
            },
            {
              $set: {
                readAt: {
                  $cond: [
                    {
                      $allElementsTrue: {
                        $map: {
                          input: "$attentionItems",
                          as: "item",
                          in: { $ne: [{ $ifNull: ["$$item.readAt", null] }, null] },
                        },
                      },
                    },
                    "$$NOW",
                    "$$REMOVE",
                  ],
                },
              },
            },
          ],
          this.opts,
        );
        updated += result.modifiedCount;
      }
    }
    // Same transaction and eligibility time: only this selected union's effects, not absolute
    // totals that could overwrite a disjoint invitation decision while this response is delayed.
    const after = {
      snapshot: (await attention.snapshot(userId, unique, [], at)).snapshot,
      tabCounts: (await this.list(userId, counts, at)).tabCounts,
    };
    return {
      updated,
      readReferences,
      ...after,
      effects: notificationChangesReadEffect(before, after),
    };
  }
}
