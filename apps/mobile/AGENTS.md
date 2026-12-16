# Mobile instructions

Read the [root instructions](../../AGENTS.md) first. These rules apply to `apps/mobile`.

`apps/mobile` is native-only Expo Router. `src/app/_layout.tsx` initializes Sentry before rendering.
Its provider nesting is:

```text
Sentry.ErrorBoundary
  GestureHandlerRootView
    I18nProvider
      ClerkProvider
        MobileQueryProvider
          HeroUINativeProvider
            NavigationTheme
              Expo Router Stack and startup/push coordinators
```

Keep `index.tsx` authentication navigation declarative with `<Redirect>`; an effect-driven
`router.replace` raced cold-start navigation.

HeroUI's sibling portal host inherits Lingui, Clerk and Query context. Preserve those providers when
changing the nesting so portal content can display translated data for the active account.

Use `heroui-native` and Uniwind classes; icons use `lucide-react-native` only. Use explicit React Native style
objects for structural layout (`flex`, row direction, gaps, dimensions) because generated utility
availability is not reliable at runtime. Use classes for theme-aware visual styling. Every text
element needs a visible theme-aware color or heroui-native's Typography default.

`global.css` must retain `@source "./src"` and the hoisted HeroUI library source; otherwise required
utilities are not generated.

`ThemeSync` maps Zustand `system | light | dark` to `Uniwind.setTheme`. `NavigationTheme` maps
resolved HeroUI tokens into Expo Router's navigation theme and system status-bar mode; headers,
scene backgrounds and bottom tabs must not fall back to a separate navigation palette. Inactive
tab icons use `muted`; selected mobile chips and tabs must visibly reflect active state. Resolve
native icon/style colors with `useThemeColor`, never captured palette constants.

Address-book suggestions require explicit `expo-contacts` permission. Sync emails and phone numbers
to `POST /api/contacts/sync`; persist only unambiguous registered matches in `contactLinks` and
discard unmatched address-book values. Repeated denials lead to an open-settings path, not silent
permission loops. After every native permission action and whenever the app returns active from
system settings, re-read the native permission and refresh permission-gated UI immediately; never
rely on stale local permission state. Revoking the address-book grant retires the pending sync and
restores the consent action. When mobile notification permission is askable, pressing the
notification bell requests it directly; do not add a second enable button.

HeroUI Native Skeleton has no intrinsic size. Give each skeleton explicit width, height, and border
radius, and keep parent rows stretched to full width.

Linked cover cards put the navigation hit area above the artwork and below the action strip.
Keep the native horizontal scroll viewport right-aligned and limited to the controls' width.
Its surrounding space stays touch-transparent so the rest of the card opens the detail.

A restored public event draft can have a day without a start time. Keep the native date control
usable while the form still requires a valid time before submission.

Keep the Expo-managed mobile Babel configuration. Mobile localization uses Lingui runtime helpers.

## State, environment and native builds

[State, cache and startup](../../docs/state-and-cache.md) defines native persistence eligibility,
restore/purge behavior, startup workers and the five-second total splash budget. Apply that policy
when changing reads; no new permission prompt belongs in ordinary startup. An already granted
contacts permission may enable bounded address-book warmup as described there.

Public environment comes from `app.config.js` and `Constants.expoConfig.extra`.
FCM may use the private `GOOGLE_SERVICES_JSON` file-secret path; never commit the generated file.
MapLibre, MMKV/Nitro and permission/dependency changes require a fresh native build, not Expo Go or OTA alone.
Expo web is not a product target even though the package exposes a web script.

## Development and verification

`bun run --filter mobile dev` starts Metro for a development client, not a native build.
Use `bun run --filter mobile android` for local Android builds, or `bun run --filter mobile ios` on macOS.
The [shared validation commands](../../AGENTS.md#3-workspace-and-commands) cover Vitest logic and
native component checks. `bun run --filter mobile test:components` runs actual React Native and
HeroUI component implementations through React Native Testing Library and `vitest-native`.
Native runtime/device boundaries remain controlled adapters, not Android frame-timing evidence.
Use [React benchmarks](../../docs/render-performance.md) for Reassure render/update contracts and
[native profiling](../../docs/native-performance.md) for project-pinned Perfetto with Maestro.
Use [Maestro](.maestro/README.md) for actual device UI acceptance, covering permissions, keyboard,
Settings-return, startup and error paths. Preserve the root coverage and evidence requirements.
