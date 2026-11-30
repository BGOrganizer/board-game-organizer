"use client";

import type { BggSearchItem } from "@board-game-organizer/schemas";
import { Avatar } from "@heroui/react";
import { Dices } from "lucide-react";
import type { ReactNode } from "react";
import { SectionHeaderCard } from "@/components/common/ui/SectionHeaderCard";

export function EventResultGameCard({
  game,
  metadata,
}: {
  game: BggSearchItem;
  metadata?: ReactNode;
}) {
  return (
    <SectionHeaderCard
      title={game.name}
      leading={
        <div className="relative shrink-0">
          <Avatar size="md" className="rounded-xl">
            <Avatar.Image src={game.imageUrl ?? undefined} alt="" />
            <Avatar.Fallback>
              <Dices aria-hidden className="size-4" />
            </Avatar.Fallback>
          </Avatar>
          {metadata ? <div className="absolute -end-5 -bottom-5 z-10">{metadata}</div> : null}
        </div>
      }
    />
  );
}
