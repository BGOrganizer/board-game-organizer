"use client";

import { EVENT_WALL_COMMENT_INTERVAL_MS } from "@board-game-organizer/schemas";
import { useEffect, useState } from "react";

export function useWallCommentCooldown() {
  const [until, setUntil] = useState(0);
  useEffect(() => {
    if (!until) return;
    const timer = setTimeout(() => setUntil(0), Math.max(0, until - Date.now()));
    return () => clearTimeout(timer);
  }, [until]);

  return {
    coolingDown: until !== 0,
    startCooldown: () => setUntil(Date.now() + EVENT_WALL_COMMENT_INTERVAL_MS),
  };
}
