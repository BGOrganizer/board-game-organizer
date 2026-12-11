import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Header } from "@/components/common/layout/Header";
import { renderWithI18n } from "@/test-utils";

const { useUserMock } = vi.hoisted(() => ({
  useUserMock: vi.fn<
    () => {
      user: {
        firstName: string;
        username?: string | null;
        publicMetadata?: Record<string, unknown>;
        emailAddresses: { emailAddress: string }[];
      } | null;
    }
  >(() => ({
    user: { firstName: "Alessandro", emailAddresses: [{ emailAddress: "a@b.it" }] },
  })),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/tables",
}));

vi.mock("@/components/notifications/NotificationBell", () => ({
  NotificationBell: () => <button type="button" aria-label="Notifications" />,
}));

vi.mock("@clerk/nextjs", () => ({
  Show: ({
    when,
    fallback,
    children,
  }: {
    when: string;
    fallback: React.ReactNode;
    children: React.ReactNode;
  }) => {
    const { user } = useUserMock();
    const signedIn = Boolean(user);
    return (when === "signed-in") === signedIn ? children : fallback;
  },
  useUser: () => useUserMock(),
  useAuth: () => ({
    userId: "user_1",
    getToken: async () => "fresh",
    isLoaded: true,
    isSignedIn: true,
  }),
  SignInButton: ({ children }: { children: React.ReactNode }) => (
    <button type="button">{children}</button>
  ),
  SignUpButton: ({ children }: { children: React.ReactNode }) => (
    <button type="button">{children}</button>
  ),
  UserButton: () => (
    <button type="button" aria-label="User menu">
      user
    </button>
  ),
}));

afterEach(() => vi.unstubAllGlobals());

describe("Header", () => {
  it("orders Events before Groups in both desktop links and the mobile menu", () => {
    useUserMock.mockReturnValue({ user: { firstName: "Alessandro", emailAddresses: [] } });
    renderWithI18n(<Header />);
    const expected = ["/tables", "/events", "/groups", "/contacts"];
    const paths = () =>
      screen
        .getAllByRole("link")
        .map((link) => link.getAttribute("href"))
        .filter((href) => expected.includes(href ?? ""));
    expect(paths()).toEqual(expected);
    fireEvent.click(screen.getByRole("button", { name: "Toggle menu" }));
    expect(paths()).toEqual([...expected, ...expected]);
  });
  it("shows the brand and the main navigation for signed-in users", () => {
    renderWithI18n(<Header />);
    expect(screen.getByText("Board Game Organizer")).toBeTruthy();
    const activeLink = screen.getByRole("link", { name: "History" });
    expect(activeLink.getAttribute("aria-current")).toBe("page");
    expect(activeLink.querySelector('a, [role="link"]')).toBeNull();
    for (const [label, icon] of [
      ["History", "lucide-dices"],
      ["Groups", "lucide-users-round"],
      ["Events", "lucide-calendar-days"],
      ["Contacts", "lucide-contact-round"],
    ]) {
      expect(
        screen.getAllByText(label)[0]?.closest("a")?.querySelector(`svg.${icon}`),
      ).toBeTruthy();
    }
    expect(screen.getByText("Alessandro")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Group moderation" })).toBeNull();
    expect(screen.getByRole("link", { name: "Profile" }).getAttribute("href")).toBe("/profile");
    // Signed-in: no Sign In / Sign Up CTAs in the desktop bar.
    expect(screen.queryByText("Sign In")).toBeNull();
  });

  it("shows moderator link between notifications and profile only for server-owned ADMIN role", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 503 })),
    );
    useUserMock.mockReturnValue({
      user: { firstName: "Moderator", publicMetadata: { bgoRole: "ADMIN" }, emailAddresses: [] },
    });
    renderWithI18n(<Header />);
    const link = screen.getByRole("link", { name: "Group moderation" });
    expect(link.getAttribute("href")).toBe("/moderation");
    expect(
      screen.getByRole("button", { name: "Notifications" }).compareDocumentPosition(link) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      link.compareDocumentPosition(screen.getByRole("link", { name: "Profile" })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "User menu" })).toBeNull();
  });
  it("shows auth CTAs for signed-out users", () => {
    useUserMock.mockReturnValue({ user: null });
    renderWithI18n(<Header />);
    expect(screen.getByText("Sign In")).toBeTruthy();
    expect(screen.getByText("Sign Up")).toBeTruthy();
    expect(screen.queryByText("Alessandro")).toBeNull();
  });

  it.each(["player-handle", null])(
    "never falls back to email when first name is absent (username=%s)",
    (username) => {
      useUserMock.mockReturnValue({
        user: {
          firstName: "",
          username,
          emailAddresses: [{ emailAddress: "hidden@example.test" }],
        },
      });
      renderWithI18n(<Header />);
      expect(screen.queryByText("hidden@example.test")).toBeNull();
      if (username) expect(screen.getByText(username)).toBeTruthy();
    },
  );
  it("toggles the mobile menu", () => {
    useUserMock.mockReturnValue({ user: null });
    renderWithI18n(<Header />);
    const toggle = screen.getByRole("button", { name: "Toggle menu" });
    // Desktop CTA is always in the DOM (hidden below md) → exactly 1 when the
    // mobile menu is closed, 2 once the menu renders its own CTA.
    expect(screen.getAllByText("Sign In")).toHaveLength(1);
    fireEvent.click(toggle);
    expect(screen.getAllByText("Sign In")).toHaveLength(2);
    fireEvent.click(toggle);
    expect(screen.getAllByText("Sign In")).toHaveLength(1);
  });
});
