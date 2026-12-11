import { createResourceArtwork } from "@board-game-organizer/shared/artwork";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { renderWithI18n } from "@/test-utils";
import { NotificationArtwork } from "../NotificationArtwork";

const seed = "11111111-1111-4111-8111-111111111111";

it("uses the profile initials when the contact notification has no profile picture", () => {
  renderWithI18n(<NotificationArtwork image={{ type: "person", name: "@Robin" }} />);
  const initials = screen.getByText("Ro");
  expect(initials.closest('[aria-hidden="true"]')).toBeTruthy();
});

it("renders only the cover for a game notice and falls back when loading fails", () => {
  const { container } = render(
    <NotificationArtwork image={{ type: "game", url: "https://img.test/game.png" }} />,
  );
  const cover = container.querySelector("img");
  expect(cover?.src).toBe("https://img.test/game.png");
  expect(container.querySelectorAll("img")).toHaveLength(1);
  if (!cover) throw new Error("Missing game cover");
  fireEvent.error(cover);
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector("svg")).not.toBeNull();
});

it("uses the stable nonanimated group artwork when a custom logo fails", () => {
  const logo = "data:image/webp;base64,ZWQ=";
  const { container } = render(
    <NotificationArtwork image={{ type: "artwork", variant: "groups", seed, logo }} />,
  );
  const image = container.querySelector("img");
  expect(image?.src).toBe(logo);
  if (!image) throw new Error("Missing group logo");
  fireEvent.error(image);
  expect(container.querySelector("img")?.src).toBe(
    `data:image/svg+xml,${encodeURIComponent(createResourceArtwork("groups", seed, "none").svg)}`,
  );
});
