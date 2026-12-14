import { locationFavoriteKey, type MatchLocation } from "@board-game-organizer/schemas";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderWithI18n as renderI18n } from "../../../test-utils";
import { SearchLocationPage } from "../SearchLocationPage";

function renderWithI18n(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderI18n(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const mapMocks = vi.hoisted(() => ({
  created: vi.fn(),
  remove: vi.fn(),
  flyTo: vi.fn(),
  setStyle: vi.fn(),
  marker: vi.fn(),
}));
vi.mock("@maptiler/sdk", () => ({
  config: { apiKey: "" },
  MapStyle: { STREETS: { name: "streets", DARK: "streets-dark" } },
  Map: class {
    constructor(options: unknown) {
      mapMocks.created(options);
    }
    on(_event: string, callback: () => void) {
      queueMicrotask(callback);
    }
    remove = mapMocks.remove;
    flyTo = mapMocks.flyTo;
    setStyle = mapMocks.setStyle;
  },
  Marker: class {
    constructor(options: unknown) {
      mapMocks.marker(options);
    }
    setLngLat() {
      return this;
    }
    addTo() {
      return this;
    }
    remove() {}
  },
}));
const originalKey = process.env.NEXT_PUBLIC_MAPTILER_API_KEY;
const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, "geolocation");
const location: MatchLocation = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Game cafe",
  address: "123 Main St, Rome",
  longitude: 12.5,
  latitude: 41.9,
};
const favorites = (locations: MatchLocation[] = [], isError = false) => ({
  items: locations.map((location) => ({ key: locationFavoriteKey(location), location })),
  list: {
    isPending: false,
    isError,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
  },
});
beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_MAPTILER_API_KEY = "test-key";
});
afterEach(() => {
  cleanup();
  document.documentElement.classList.remove("dark", "unrelated-theme-test");
  vi.unstubAllGlobals();
  if (originalGeolocation) Object.defineProperty(navigator, "geolocation", originalGeolocation);
  else Reflect.deleteProperty(navigator, "geolocation");
  if (originalKey === undefined) delete process.env.NEXT_PUBLIC_MAPTILER_API_KEY;
  else process.env.NEXT_PUBLIC_MAPTILER_API_KEY = originalKey;
});

it("switches map theme in place while preserving its verified selection and unsaved name, then disconnects on unmount", async () => {
  document.documentElement.classList.add("dark");
  const select = vi.fn();
  const view = renderWithI18n(
    <SearchLocationPage
      apiUrl="https://api.example.com"
      getToken={async () => "fresh"}
      initial={location}
      favorites={favorites()}
      onSelect={select}
      onClose={vi.fn()}
    />,
  );
  await waitFor(() => expect(mapMocks.created).toHaveBeenCalledOnce());
  expect(mapMocks.created).toHaveBeenCalledWith(expect.objectContaining({ style: "streets-dark" }));
  expect(mapMocks.marker).toHaveBeenCalledWith({ color: "var(--accent)" });
  const name = screen.getByRole("textbox", { name: "Location name" });
  fireEvent.change(name, { target: { value: "Preserved draft" } });
  act(() => document.documentElement.classList.remove("dark"));
  await waitFor(() =>
    expect(mapMocks.setStyle).toHaveBeenCalledWith({ name: "streets", DARK: "streets-dark" }),
  );
  act(() => document.documentElement.classList.add("unrelated-theme-test"));
  await act(async () => {
    await Promise.resolve();
  });
  expect(mapMocks.setStyle).toHaveBeenCalledOnce();
  expect((name as HTMLInputElement).value).toBe("Preserved draft");
  fireEvent.click(screen.getByRole("button", { name: "Confirm Location" }));
  expect(select).toHaveBeenCalledWith({ ...location, name: "Preserved draft" });
  expect(mapMocks.created).toHaveBeenCalledOnce();
  view.unmount();
  act(() => document.documentElement.classList.add("dark"));
  await act(async () => {
    await Promise.resolve();
  });
  expect(mapMocks.setStyle).toHaveBeenCalledOnce();
  expect(mapMocks.remove).toHaveBeenCalledOnce();
});

it("centers a successful empty address search but not startup, pending requests or failures", async () => {
  let complete: ((value: Response) => void) | undefined;
  const fetch = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        complete = resolve;
      }),
  );
  vi.stubGlobal("fetch", fetch);
  renderWithI18n(
    <SearchLocationPage
      apiUrl="https://api.example.com"
      getToken={async () => "fresh-token"}
      favorites={favorites()}
      onSelect={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(screen.queryByText("No addresses found")).toBeNull();
  fireEvent.change(screen.getByRole("searchbox", { name: "Search address/place" }), {
    target: { value: "Missing road" },
  });
  await waitFor(() => expect(complete).toBeDefined());
  expect(screen.queryByText("No addresses found")).toBeNull();
  complete?.(Response.json({ items: [] }));
  const empty = await screen.findByText("No addresses found");
  expect(empty.parentElement?.className).toContain("items-center");
  fetch.mockImplementation(async () => Response.json({ error: "UNAVAILABLE" }, { status: 503 }));
  fireEvent.change(screen.getByRole("searchbox", { name: "Search address/place" }), {
    target: { value: "Another road" },
  });
  await screen.findByText("Could not search addresses");
  expect(screen.queryByText("No addresses found")).toBeNull();
});

it("requires a chosen address and four-character name, caps results and hides the selected summary", async () => {
  const getToken = vi.fn().mockResolvedValue("fresh-token");
  const fetchMock = vi.fn().mockResolvedValue(
    Response.json({
      items: Array.from({ length: 6 }, (_, index) => ({
        id: `address.${index}`,
        address: `Main Street ${index}, Italy`,
        longitude: 12.5,
        latitude: 41.9,
      })),
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const onSelect = vi.fn();
  renderWithI18n(
    <SearchLocationPage
      apiUrl="https://api.example.com"
      getToken={getToken}
      favorites={favorites()}
      onSelect={onSelect}
      onClose={vi.fn()}
    />,
  );
  const confirm = screen.getByRole("button", { name: "Confirm Location" });
  expect(confirm.hasAttribute("disabled")).toBe(false);
  fireEvent.click(confirm);
  expect(screen.getByText("Enter a location name between 4 and 120 characters.")).toBeTruthy();
  expect(screen.getByText("Choose a verified address.")).toBeTruthy();
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole("textbox", { name: "Location name" }), {
    target: { value: "Gam" },
  });
  fireEvent.change(screen.getByRole("searchbox", { name: "Search address/place" }), {
    target: { value: "Main St" },
  });
  const results = await screen.findByRole("list", { name: "Address results" });
  expect(results).toHaveAttribute("data-input-results");
  expect(results).not.toHaveClass("border");
  expect(results).not.toHaveClass("overflow-y-auto");
  expect(results.className).not.toContain("max-h-");
  expect(within(results).getAllByRole("listitem")).toHaveLength(5);
  expect(results.querySelector("li li")).toBeNull();
  for (const row of within(results).getAllByRole("listitem")) {
    expect(row.querySelector("svg.lucide-map-pin")).not.toBeNull();
    expect(row.querySelectorAll("p")).toHaveLength(1);
  }
  expect(within(results).getAllByText("Main Street 0", { exact: true })).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "Main Street 5, Italy" })).toBeNull();
  expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer fresh-token");
  fireEvent.click(screen.getByRole("button", { name: "Main Street 0, Italy" }));
  expect(confirm.hasAttribute("disabled")).toBe(false);
  fireEvent.click(confirm);
  expect(screen.getByText("Enter a location name between 4 and 120 characters.")).toBeTruthy();
  expect(onSelect).not.toHaveBeenCalled();
  expect(screen.queryByText("Main Street 0")).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: "Location name" }), {
    target: { value: "Game cafe" },
  });
  fireEvent.click(confirm);
  expect(onSelect).toHaveBeenCalledWith(
    expect.objectContaining({
      name: "Game cafe",
      address: "Main Street 0, Italy",
      longitude: 12.5,
      latitude: 41.9,
    }),
  );
});

it("preserves edited slot ID, puts map before fields and reuses a favorite", async () => {
  const onSelect = vi.fn();
  const edited = { ...location, id: "22222222-2222-4222-8222-222222222222" };
  const { container } = renderWithI18n(
    <SearchLocationPage
      apiUrl="https://api.example.com"
      getToken={async () => "fresh"}
      initial={edited}
      favorites={favorites([location])}
      onSelect={onSelect}
      onClose={vi.fn()}
    />,
  );
  const name = screen.getByRole("textbox", { name: "Location name" });
  expect(container.querySelector('[role="img"]')?.compareDocumentPosition(name)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
  const confirm = screen.getByRole("button", { name: "Confirm Location" });
  expect(container.querySelector("[data-location-picker]")?.lastElementChild).toBe(confirm);
  fireEvent.click(screen.getByRole("button", { name: /Favorite locations/ }));
  fireEvent.click(await screen.findByRole("option", { name: /Game cafe/ }));
  expect((name as HTMLInputElement).value).toBe(location.name);
  expect(mapMocks.flyTo).toHaveBeenCalledWith(expect.objectContaining({ center: [12.5, 41.9] }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm Location" }));
  expect(onSelect).toHaveBeenCalledWith({ ...location, id: edited.id });
});

it("keeps the existing choice if a favorite starts saving while its menu is open", async () => {
  const onSelect = vi.fn();
  const initial = { ...location, name: "Existing choice" };
  let busy = false;
  renderWithI18n(
    <SearchLocationPage
      apiUrl="https://api.example.com"
      getToken={async () => "fresh"}
      initial={initial}
      favorites={{ ...favorites([location]), isBusy: () => busy }}
      onSelect={onSelect}
      onClose={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Favorite locations/ }));
  const option = await screen.findByRole("option", { name: /Game cafe/ });
  busy = true;
  fireEvent.click(option);
  expect(screen.getByRole("textbox", { name: "Location name" })).toHaveValue(initial.name);
  fireEvent.click(screen.getByRole("button", { name: "Confirm Location" }));
  expect(onSelect).toHaveBeenCalledWith(initial);
});

it("shows empty, loading and failed favorites without hiding search", () => {
  const state = favorites([], true);
  const { unmount } = renderWithI18n(
    <SearchLocationPage
      apiUrl="https://api.example.com"
      getToken={async () => "fresh"}
      favorites={state}
      onSelect={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(screen.getByRole("alert").textContent).toContain("Could not load favorite locations");
  expect(screen.getByRole("searchbox", { name: "Search address/place" })).toBeTruthy();
  unmount();
  const { unmount: unmountEmpty } = renderWithI18n(
    <SearchLocationPage
      apiUrl="https://api.example.com"
      getToken={async () => "fresh"}
      favorites={favorites()}
      onSelect={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(
    screen.getByRole("button", { name: /No favorite locations/ }).hasAttribute("disabled"),
  ).toBe(true);
  unmountEmpty();
  state.list.isPending = true;
  renderWithI18n(
    <SearchLocationPage
      apiUrl="https://api.example.com"
      getToken={async () => "fresh"}
      favorites={state}
      onSelect={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(screen.queryByRole("button", { name: /No favorite locations/ })).toBeNull();
});

it("pages favorites and fills the search field with the verified current-position address", async () => {
  const fetchMock = vi.fn().mockResolvedValue(
    Response.json({
      items: [
        { id: "address.gps", address: "Verified current address", longitude: 13, latitude: 42 },
      ],
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const state = favorites([location], true);
  state.list.hasNextPage = true;
  const position = vi.fn((success: PositionCallback) =>
    success({ coords: { longitude: 13, latitude: 42 } } as GeolocationPosition),
  );
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition: position },
  });
  const onSelect = vi.fn();
  renderWithI18n(
    <SearchLocationPage
      apiUrl="https://api.example.com"
      getToken={async () => "fresh"}
      favorites={state}
      onSelect={onSelect}
      onClose={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Load more favorite locations" }));
  expect(state.list.fetchNextPage).toHaveBeenCalledOnce();
  await waitFor(() => expect(mapMocks.created).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole("button", { name: "Center map on my location" }));
  expect(position).toHaveBeenCalledOnce();
  expect(mapMocks.flyTo).toHaveBeenCalledWith(expect.objectContaining({ center: [13, 42] }));
  await waitFor(() =>
    expect(
      (screen.getByRole("searchbox", { name: "Search address/place" }) as HTMLInputElement).value,
    ).toBe("Verified current address"),
  );
  expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get("query")).toBe(
    "13.0000000,42.0000000",
  );
  expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer fresh");
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Confirm Location" }));
  expect(screen.getByText("Enter a location name between 4 and 120 characters.")).toBeTruthy();
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole("textbox", { name: "Location name" }), {
    target: { value: "Game cafe" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Confirm Location" }));
  expect(onSelect).toHaveBeenCalledWith(
    expect.objectContaining({
      name: "Game cafe",
      address: "Verified current address",
      longitude: 13,
      latitude: 42,
    }),
  );
});

it.each([502, 200])(
  "keeps an unavailable or empty GPS address unconfirmed (%i)",
  async (status) => {
    const onSelect = vi.fn();
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        status === 200 ? Response.json({ items: [] }) : new Response(null, { status }),
      );
    vi.stubGlobal("fetch", fetchMock);
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (success: PositionCallback) =>
          success({ coords: { longitude: 12.5, latitude: 41.9 } } as GeolocationPosition),
      },
    });
    renderWithI18n(
      <SearchLocationPage
        apiUrl="https://api.example.com"
        getToken={async () => "fresh"}
        favorites={favorites()}
        initial={location}
        onSelect={onSelect}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Center map on my location" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("Could not search addresses"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm Location" }));
    expect(screen.getByText("Choose a verified address.")).toBeTruthy();
    expect(onSelect).not.toHaveBeenCalled();
    expect(
      (screen.getByRole("searchbox", { name: "Search address/place" }) as HTMLInputElement).value,
    ).toBe("");
    expect(
      screen.getByRole("button", { name: "Center map on my location" }).hasAttribute("disabled"),
    ).toBe(false);
  },
);

it("does not overwrite manual input with a late GPS lookup", async () => {
  let finishLookup: (value: Response) => void = () => {};
  const fetchMock = vi.fn((url: string) => {
    if (new URL(url).searchParams.get("query")?.includes(","))
      return new Promise<Response>((resolve) => {
        finishLookup = resolve;
      });
    return Promise.resolve(Response.json({ items: [] }));
  });
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      getCurrentPosition: (success: PositionCallback) =>
        success({ coords: { longitude: 12.5, latitude: 41.9 } } as GeolocationPosition),
    },
  });
  renderWithI18n(
    <SearchLocationPage
      apiUrl="https://api.example.com"
      getToken={async () => "fresh"}
      favorites={favorites()}
      onSelect={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Center map on my location" }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  const input = screen.getByRole("searchbox", { name: "Search address/place" }) as HTMLInputElement;
  fireEvent.change(input, { target: { value: "Manual address" } });
  finishLookup(
    Response.json({
      items: [{ id: "late", address: "Old GPS address", longitude: 12.5, latitude: 41.9 }],
    }),
  );
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(input.value).toBe("Manual address");
  fireEvent.click(screen.getByRole("button", { name: "Confirm Location" }));
  expect(screen.getByText("Choose a verified address.")).toBeTruthy();
  expect(input.getAttribute("aria-invalid")).toBe("true");
});

it("ignores a GPS callback after leaving the picker", async () => {
  let position: PositionCallback = () => {};
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: {
      getCurrentPosition: (callback: PositionCallback) => {
        position = callback;
      },
    },
  });
  const { unmount } = renderWithI18n(
    <SearchLocationPage
      apiUrl="https://api.example.com"
      getToken={async () => "fresh"}
      favorites={favorites()}
      onSelect={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Center map on my location" }));
  unmount();
  position({ coords: { longitude: 12.5, latitude: 41.9 } } as GeolocationPosition);
  await Promise.resolve();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("does not search short queries and surfaces network failures", async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response("", { status: 502 }));
  vi.stubGlobal("fetch", fetchMock);
  renderWithI18n(
    <SearchLocationPage
      apiUrl="https://api.example.com"
      getToken={async () => "fresh"}
      favorites={favorites()}
      onSelect={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  const input = screen.getByRole("searchbox", { name: "Search address/place" });
  fireEvent.change(input, { target: { value: "Mai" } });
  await new Promise((resolve) => setTimeout(resolve, 350));
  expect(fetchMock).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "Main Street" } });
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain("Could not search addresses"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect((input as HTMLInputElement).value).toBe("");
});

it("keeps address search usable when map key is missing", () => {
  delete process.env.NEXT_PUBLIC_MAPTILER_API_KEY;
  renderWithI18n(
    <SearchLocationPage
      apiUrl="https://api.example.com"
      getToken={async () => "fresh"}
      favorites={favorites()}
      onSelect={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(screen.getByText("Map unavailable")).toBeTruthy();
  expect(screen.getByRole("searchbox", { name: "Search address/place" })).toBeTruthy();
});

it("replaces the picker header with focused search and restores the verified location on Back", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        items: [{ ...location, id: "other-address", address: "Via Nuova 10, Rome" }],
      }),
    ),
  );
  const onSelect = vi.fn();
  const onClose = vi.fn();
  renderWithI18n(
    <SearchLocationPage
      apiUrl="https://api.example.com"
      getToken={async () => "fresh"}
      initial={location}
      favorites={favorites()}
      onSelect={onSelect}
      onClose={onClose}
    />,
  );
  const input = screen.getByRole("searchbox", { name: "Search address/place" });
  fireEvent.focus(input);
  expect(screen.queryByRole("heading", { name: "Select location" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Confirm Location" })).toBeNull();
  fireEvent.change(input, { target: { value: "Via Nuova" } });
  expect(await screen.findByRole("button", { name: "Via Nuova 10, Rome" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(screen.getByRole("searchbox", { name: "Search address/place" })).toBe(input);
  expect(input).toHaveValue("");
  expect(screen.queryByRole("list", { name: "Address results" })).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Confirm Location" }));
  expect(onSelect).toHaveBeenCalledWith(location);
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "Via Nuova" } });
  fireEvent.click(await screen.findByRole("button", { name: "Via Nuova 10, Rome" }));
  expect(screen.getByRole("heading", { name: "Select location" })).toBeVisible();
  expect(input).toHaveValue("Via Nuova 10, Rome");
  fireEvent.focus(input);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.getByRole("button", { name: "Confirm Location" })).toBeVisible();
});
