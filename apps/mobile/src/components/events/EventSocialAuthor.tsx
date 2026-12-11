import type { EventSocialUser } from "@board-game-organizer/schemas";
import { Avatar } from "heroui-native/avatar";
import { Chip } from "heroui-native/chip";
import { Typography } from "heroui-native/text";
import { View } from "react-native";
import { useT } from "@/lib/i18n";

export function EventSocialAuthor({
  author,
  mine,
  time,
}: {
  author: EventSocialUser;
  mine?: boolean;
  time: string;
}) {
  const t = useT();
  const username = `@${author.username.replace(/^@/, "")}`;
  const role =
    author.role === "admin"
      ? t("Administrator")
      : author.role === "moderator"
        ? t("Moderator")
        : author.role === "demonstrator"
          ? t("Demonstrator")
          : undefined;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
      {mine ? null : (
        <Avatar alt={username} size="sm">
          {author.avatarUrl ? <Avatar.Image source={{ uri: author.avatarUrl }} /> : null}
          <Avatar.Fallback>{author.username[0]?.toUpperCase() ?? "?"}</Avatar.Fallback>
        </Avatar>
      )}
      <Typography className="font-semibold text-foreground">
        {mine ? t("You") : username}
      </Typography>
      {role ? (
        <Chip size="sm" color="accent" variant="soft">
          <Chip.Label>{role}</Chip.Label>
        </Chip>
      ) : null}
      <Typography className="text-xs text-muted">{time}</Typography>
    </View>
  );
}
