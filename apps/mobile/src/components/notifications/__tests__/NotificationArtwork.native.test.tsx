import { fireEvent, render, screen } from "@testing-library/react-native";
import { expect, it } from "vitest";
import { NativeTestProviders } from "@/test/NativeTestProviders";
import { NotificationArtwork } from "../NotificationArtwork";

const seed = "11111111-1111-4111-8111-111111111111";
const images = () => screen.container.queryAll((node) => node.type === "RCTImageView");

it("uses the native profile fallback for a contact without a photo and keeps it decorative", async () => {
  await render(
    <NativeTestProviders>
      <NotificationArtwork image={{ type: "person", name: "@Robin" }} />
    </NativeTestProviders>,
  );
  expect(screen.getByText("R", { includeHiddenElements: true })).toBeOnTheScreen();
  expect(screen.queryByText("R")).toBeNull();
  expect(images()).toHaveLength(0);
});

it("renders a single contained BGG cover and tolerates a device image failure", async () => {
  const uri = "https://img.test/board-game.png";
  await render(
    <NativeTestProviders>
      <NotificationArtwork image={{ type: "game", url: uri }} />
    </NativeTestProviders>,
  );
  expect(images()).toHaveLength(1);
  expect(images()[0]).toHaveProp(
    "source",
    expect.arrayContaining([expect.objectContaining({ uri })]),
  );
  expect(images()[0]).toHaveProp("resizeMode", "contain");
  await fireEvent(images()[0], "error", { nativeEvent: { error: "Cannot decode cover" } });
  expect(images()).toHaveLength(0);
});

it("renders static resource artwork after a custom group logo fails to decode", async () => {
  const logo = "data:image/webp;base64,ZWQ=";
  await render(
    <NativeTestProviders>
      <NotificationArtwork image={{ type: "artwork", variant: "groups", seed, logo }} />
    </NativeTestProviders>,
  );
  expect(images()).toHaveLength(1);
  await fireEvent(images()[0], "error", { nativeEvent: { error: "Cannot decode logo" } });
  expect(images()).toHaveLength(0);
  expect(
    screen.container.queryAll((node) => typeof node.props.d === "string").length,
  ).toBeGreaterThan(0);
});
