"use client";

import type { ClientEventRecord } from "@board-game-organizer/shared";
import { Tabs } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { Dices, Info, MessagesSquare, UsersRound } from "lucide-react";
import type { ReactNode } from "react";
import { TabBar } from "@/components/common/ui/TabBar";
import { TabTrigger } from "@/components/common/ui/TabTrigger";
import { EventDetailsCard } from "./EventDetailsCard";
import { EventSectionHeader } from "./EventSectionHeader";

export function EventDetailView({
  event,
  selectedKey,
  onSelectionChange,
  titleAction,
  detailsBadge,
  participantsBadge,
  tablesBadge,
  details,
  participants,
  tables,
  wall,
  tableSearchActive,
}: {
  event: ClientEventRecord;
  selectedKey: string;
  onSelectionChange: (key: string) => void;
  titleAction?: ReactNode;
  detailsBadge?: ReactNode;
  participantsBadge?: ReactNode;
  tablesBadge?: ReactNode;
  details: ReactNode;
  participants: ReactNode;
  tables: ReactNode;
  wall?: ReactNode;
  tableSearchActive?: boolean;
}) {
  const { t } = useLingui();
  const showParticipants = !event.sharedResultsOnly && !event.personalAccessOnly;
  const tab =
    selectedKey === "tables" ||
    (showParticipants && selectedKey === "participants") ||
    (wall && selectedKey === "wall")
      ? selectedKey
      : "details";
  return (
    <>
      {!tableSearchActive ? <EventDetailsCard event={event} titleAction={titleAction} /> : null}
      <Tabs
        selectedKey={tab}
        onSelectionChange={(value) => onSelectionChange(String(value))}
        className="flex flex-col"
      >
        <div className={tableSearchActive ? "hidden" : "flex flex-col"} hidden={tableSearchActive}>
          <TabBar label={t`Event details`}>
            <TabTrigger icon={Info} id="details">
              {t`Details`}
              {detailsBadge}
            </TabTrigger>
            {showParticipants ? (
              <TabTrigger icon={UsersRound} id="participants">
                {t`Participants`}
                {participantsBadge}
              </TabTrigger>
            ) : null}
            <TabTrigger icon={Dices} id="tables">
              {t`Tables`}
              {tablesBadge}
            </TabTrigger>
            {wall ? <TabTrigger icon={MessagesSquare} id="wall">{t`Wall`}</TabTrigger> : null}
          </TabBar>
        </div>
        <Tabs.Panel id="details" className="space-y-4 pt-4">
          {details}
        </Tabs.Panel>
        {showParticipants ? (
          <Tabs.Panel id="participants" className="space-y-4 pt-4">
            <EventSectionHeader event={event} section="participants" />
            {participants}
          </Tabs.Panel>
        ) : null}
        <Tabs.Panel id="tables" className={tableSearchActive ? undefined : "pt-4"}>
          <section className="space-y-3" aria-label={t`Table list`}>
            {!tableSearchActive ? <EventSectionHeader event={event} section="tables" /> : null}
            {tables}
          </section>
        </Tabs.Panel>
        {wall ? (
          <Tabs.Panel id="wall" className="space-y-4 pt-4">
            {wall}
          </Tabs.Panel>
        ) : null}
      </Tabs>
    </>
  );
}
