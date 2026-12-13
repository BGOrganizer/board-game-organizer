import { type EventSocialDisplayAuthor, formatUsername } from "@board-game-organizer/shared";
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
  author: EventSocialDisplayAuthor;
  mine?: boolean;
  time: string;
}) {
  const t = useT();
  const username = formatUsername(author.username, t("Username unavailable"));
  const role =
    author.role === "admin"
      ? t("Administrator")
      : author.role === "moderator"
        ? t("Moderator")
        : author.role === "demonstrator"
          ? t("Demonstrator")
          : author.role === "participant"
            ? t("Participant")
            : undefined;
  const name = (
    <Typography className="font-semibold text-foreground">{mine ? t("You") : username}</Typography>
  );
  const badge = role ? (
    <Chip size="sm" color="accent" variant="soft">
      <Chip.Label>{role}</Chip.Label>
    </Chip>
  ) : null;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
      {mine ? null : (
        <Avatar alt={username} size="sm">
          {author.avatarUrl ? <Avatar.Image source={{ uri: author.avatarUrl }} /> : null}
          <Avatar.Fallback>{author.username[0]?.toUpperCase() ?? "?"}</Avatar.Fallback>
        </Avatar>
      )}
      <View style={{ alignItems: "flex-start", gap: 4 }}>
        {name}
        {badge}
      </View>
      <Typography className="text-xs text-muted">{time}</Typography>
    </View>
  );
}
