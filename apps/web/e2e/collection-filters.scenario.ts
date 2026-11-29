import type {
  BggAccountResponse,
  BggCollectionResponse,
  ProfileView,
} from "@board-game-organizer/schemas";
import { gameBestPlayersWithPercentage, withProtectionBypass } from "@board-game-organizer/shared";
import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
import { expect, type Page, test } from "@playwright/test";
import { completeMobileNumberIfNeeded } from "./mobile-number";
import { expectDocumentWindowListFits } from "./virtualized-layout";

function required(key: string) {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`${key} required for real shared collection acceptance`);
  return value;
}
if (required("COLLECTION_SHARED_FIXTURE_ACK") !== "owned-synchronized-readonly-profiles")
  throw new Error(
    "Owned read-only Development fixtures required; no provisioning/provider operations",
  );
const locale = required("COLLECTION_LOCALE"),
  theme = required("COLLECTION_THEME"),
  api = new URL(required("COLLECTION_API_URL"));
const p = JSON.parse(required("COLLECTION_SHARED_INPUT")) as {
  subjectId: string;
  subjectName: string;
  unsyncedId: string;
  unsyncedName: string;
  expansionName: string;
  wishlistName: string;
  metadataName: string;
  emptyQuery: string;
  commonName: string;
  viewerSynced: boolean;
};
if (
  !["en", "it"].includes(locale) ||
  !["light", "dark"].includes(theme) ||
  ![p.subjectId, p.unsyncedId].every(
    (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v),
  ) ||
  ![
    p.subjectName,
    p.unsyncedName,
    p.expansionName,
    p.wishlistName,
    p.metadataName,
    p.emptyQuery,
  ].every((v) => typeof v === "string" && v.trim().length > 0 && v.length <= 120) ||
  typeof p.viewerSynced !== "boolean" ||
  (p.viewerSynced && (!p.commonName || p.commonName.length > 120))
)
  throw new Error("Explicit authorized synced/unsynced subjects and known filter titles required");
for (const url of [api, new URL(required("PLAYWRIGHT_BASE_URL"))])
  if (!["localhost", "127.0.0.1"].includes(url.hostname) && !url.hostname.endsWith(".vercel.app"))
    throw new Error("Local/Preview only, never Production");
if (
  process.env.CLERK_SECRET_KEY?.startsWith("sk_live_") ||
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.startsWith("pk_live_")
)
  throw new Error("Development Clerk only");
const it = locale === "it",
  l = {
    collection: it ? "Collezione" : "Collection",
    filter: it ? "Filtra collezione" : "Filter collection",
    games: it ? "Giochi" : "Games",
    expansions: it ? "Espansioni" : "Expansions",
    wishlist: it ? "Lista desideri" : "Wishlist",
    common: it ? "In comune" : "In common",
    clear: it ? "Pulisci ricerca" : "Clear search",
    empty: it ? "Nessun gioco trovato" : "No games found",
    sync: it ? "Sincronizza collezione" : "Sync collection",
    more: it ? "Carica altri giochi" : "Load more games",
    logout: it ? "Esci dall'account" : "Sign out of your account",
    base: it ? "Giochi senza espansioni" : "Games without expansions",
    total: it ? "Giochi incluse le espansioni" : "Games including expansions",
  };
async function read<T>(page: Page, path: string): Promise<T> {
  return page.evaluate(
    async (url) => {
      const token = await (
        window as unknown as { Clerk?: { session?: { getToken(): Promise<string | null> } } }
      ).Clerk?.session?.getToken();
      if (!token) throw new Error("Authenticated fixture required");
      const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error(`Fixture read ${r.status}`);
      return r.json();
    },
    withProtectionBypass(
      `${api.href.replace(/\/$/, "")}/api/${path}`,
      process.env.VERCEL_PROTECTION_BYPASS,
    ),
  );
}
for (const width of [390, 1280])
  test(`shared collection filters, privacy and document windowing ${locale}/${theme}/${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme as "light" | "dark" });
    await setupClerkTestingToken({ page });
    await page.goto("/");
    await clerk.signIn({ page, emailAddress: required("E2E_EMAIL") });
    await page.goto("/");
    await completeMobileNumberIfNeeded(page);
    const subject = await read<ProfileView>(page, `profiles/${p.subjectId}`),
      account = await read<BggAccountResponse>(page, "bgg/account");
    if (!subject.collection || Boolean(account.active) !== p.viewerSynced)
      throw new Error("Published subject/current viewer snapshot fixture mismatch");
    const root = `bgg/collection?subjectId=${encodeURIComponent(p.subjectId)}&snapshot=${encodeURIComponent(subject.collection.snapshot)}`;
    const fixtures: Array<[string, string]> = [
      [p.expansionName, "expansion"],
      [p.wishlistName, "wishlist"],
    ];
    if (p.viewerSynced) fixtures.push([p.commonName, "common"]);
    for (const [query, kind] of fixtures) {
      const params = new URLSearchParams({
        query,
        limit: "1",
        ...(kind === "expansion" ? { types: "expansions" } : {}),
        ...(kind === "wishlist" ? { wishlist: "true" } : {}),
        ...(kind === "common" ? { commonSnapshot: account.active?.snapshot ?? "" } : {}),
      });
      const result = await read<BggCollectionResponse>(page, `${root}&${params}`);
      if (!result.items.some((row) => row.name === query))
        throw new Error(`Missing real ${kind} fixture title`);
    }
    if (
      (await read<BggCollectionResponse>(page, `${root}&query=${encodeURIComponent(p.emptyQuery)}`))
        .items.length
    )
      throw new Error("Unmatched query fixture is not empty");
    const writes: string[] = [];
    page.on("request", (r) => {
      const url = new URL(r.url());
      if (
        url.host === api.host &&
        url.pathname.startsWith("/api/bgg/") &&
        !["GET", "OPTIONS"].includes(r.method())
      )
        writes.push(r.method());
    });
    await page.goto(`/profiles/${p.subjectId}`);
    await expect(page.getByText(p.subjectName, { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: l.collection, exact: true }).click();
    await expect(page.getByRole("button", { name: l.sync, exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: l.logout, exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: l.more, exact: true })).toHaveCount(0);
    const panel = page.getByRole("tabpanel"),
      input = panel.getByRole("searchbox", { name: l.filter, exact: true }),
      button = (name: string) => panel.getByRole("button", { name, exact: true });
    const collectionList = panel.locator('[data-testid="document-window-list"]');
    await expectDocumentWindowListFits(collectionList);
    const cards = await Promise.all(
      [l.base, l.total, l.wishlist].map(async (name) =>
        panel.getByText(name, { exact: true }).and(panel.locator("p")).locator("..").boundingBox(),
      ),
    );
    if (cards.some((b) => !b)) throw new Error("Counter layout not measurable");
    expect(
      Math.max(...cards.map((b) => b!.height)) - Math.min(...cards.map((b) => b!.height)),
    ).toBeLessThan(1);
    const sort = panel.getByRole("button", { name: it ? "Ordina per Nome" : "Sort by Name" });
    await expect(sort).toBeVisible();
    await expect(button(l.expansions)).toHaveCount(0);
    await input.fill(p.emptyQuery);
    await expect(sort).toBeVisible();
    await expect(panel.getByText(l.empty, { exact: true })).toBeVisible();
    await input.blur();
    await expect(input).toHaveValue(p.emptyQuery);
    await expect(input).toBeInViewport();
    await button(l.expansions).click();
    await expect(button(l.expansions)).toHaveAttribute("aria-pressed", "false");
    await button(l.wishlist).click();
    await button(l.clear).click();
    await expect(input).toHaveValue("");
    await expect(button(l.wishlist)).toHaveAttribute("aria-pressed", "true");
    await button(l.wishlist).click();
    await button(l.expansions).click();
    await button(l.games).click();
    await input.fill(p.expansionName);
    const expansionRow = collectionList
      .locator(":scope > li")
      .filter({ has: page.getByText(p.expansionName, { exact: true }) });
    await expect(expansionRow).toBeVisible();
    await expectDocumentWindowListFits(collectionList);
    const expansion = (
      await read<BggCollectionResponse>(
        page,
        `${root}&query=${encodeURIComponent(p.expansionName)}&types=expansions&limit=1`,
      )
    ).items[0];
    if (!expansion) throw new Error("Expansion metadata fixture required");
    if (expansion.imageUrl) {
      const cover = expansionRow.locator("img");
      await expect(cover).toHaveAttribute("src", expansion.imageUrl);
      await expect(cover).toBeVisible();
    }
    await button(l.games).click();
    const metadata = (
      await read<BggCollectionResponse>(
        page,
        `${root}&query=${encodeURIComponent(p.metadataName)}&limit=1`,
      )
    ).items[0];
    const bestPlayers = gameBestPlayersWithPercentage(metadata?.suggestedPlayers);
    if (
      metadata?.name !== p.metadataName ||
      !metadata.year ||
      !metadata.average ||
      !metadata.rank ||
      !metadata.minPlayMinutes ||
      !metadata.maxPlayMinutes ||
      !metadata.averageWeight ||
      !metadata.categories?.length ||
      !bestPlayers.length
    )
      throw new Error("Fully hydrated collection metadata and a BGG Best vote share required");
    await input.fill(p.metadataName);
    const gameRow = collectionList.getByRole("listitem").filter({
      has: page.getByText(p.metadataName, { exact: true }),
    });
    await expect(gameRow.getByText("Best BGG:", { exact: true })).toHaveCount(0);
    await gameRow
      .getByRole("button", {
        name: `${it ? "Informazioni sul gioco" : "Game information"}: ${p.metadataName}`,
        exact: true,
      })
      .click();
    const info = page.getByRole("dialog", { name: p.metadataName, exact: true });
    await expect(info).toBeVisible();
    const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
    const rating = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    const percent = new Intl.NumberFormat(locale, { style: "percent" });
    const duration =
      metadata.minPlayMinutes === metadata.maxPlayMinutes
        ? number.format(metadata.minPlayMinutes)
        : `${number.format(metadata.minPlayMinutes)}–${number.format(metadata.maxPlayMinutes)}`;
    for (const [label, value] of [
      [it ? "Anno" : "Year", String(metadata.year)],
      [it ? "Voto" : "BGG rating", rating.format(metadata.average)],
      ["Ranking", `#${number.format(metadata.rank)}`],
      [it ? "Durata" : "Duration", `${duration} min`],
      [
        "Best BGG",
        bestPlayers
          .map(({ count, fraction }) => `${count} (${percent.format(fraction)})`)
          .join(" – "),
      ],
      [it ? "Difficoltà" : "Difficulty", `${number.format(metadata.averageWeight)}/5`],
    ]) {
      const fact = info.getByRole("term").filter({ hasText: `${label}:` });
      await expect(fact.locator("..").getByRole("definition")).toHaveText(value);
    }
    const categories = info.getByRole("list", { name: it ? "Categorie BGG" : "BGG categories" });
    await expect(categories.getByRole("listitem")).toHaveText(metadata.categories);
    await page.keyboard.press("Escape");
    await expect(info).toBeHidden();
    await input.fill(p.wishlistName);
    await button(l.wishlist).click();
    await expect(panel.getByText(p.wishlistName, { exact: true })).toBeVisible();
    await button(l.wishlist).click();
    if (p.viewerSynced) {
      await button(l.common).click();
      await input.fill(p.commonName);
      await expect(panel.getByText(p.commonName, { exact: true })).toBeVisible();
    } else await expect(button(l.common)).toBeDisabled();
    const noSync = await read<ProfileView>(page, `profiles/${p.unsyncedId}`);
    if (noSync.collection) throw new Error("Unsynchronized subject fixture required");
    await panel.getByRole("button", { name: it ? "Indietro" : "Back", exact: true }).click();
    await expect(input).toBeEmpty();
    await expect(button(l.expansions)).toHaveCount(0);
    await expect(sort).toBeVisible();
    await page.goto(`/profiles/${p.unsyncedId}`);
    await expect(page.getByText(p.unsyncedName, { exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: l.collection, exact: true })).toHaveCount(0);
    expect(writes).toEqual([]);
  });
