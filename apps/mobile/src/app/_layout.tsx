import { useAppStore } from "@board-game-organizer/store";
import { ClerkProvider } from "@clerk/expo";
import { tokenCache } from "@clerk/expo/token-cache";
import { I18nProvider } from "@lingui/react";
import * as Sentry from "@sentry/react-native";
import Constants from "expo-constants";
import { Stack } from "expo-router";
import { HeroUINativeProvider } from "heroui-native";
import {
  Bell,
  CalendarDays,
  Dices,
  LogIn,
  type LucideIcon,
  MessageCircle,
  Phone,
  Trophy,
  UserRound,
  UsersRound,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { Uniwind } from "uniwind";
import "../../global.css";

import { headerBackOptions } from "@/components/common/layout/HeaderBackButton";
import { HeaderTitle } from "@/components/common/layout/HeaderTitle";
import { MobileQueryProvider } from "@/components/common/providers/MobileQueryProvider";
import { NavigationTheme } from "@/components/common/providers/NavigationTheme";
import { Startup } from "@/components/common/startup/Startup";
import { RuntimeError } from "@/components/common/ui/RuntimeError";
import { PushNotificationRouter } from "@/components/notifications/PushNotificationRouter";
import { defaultI18n, useT } from "@/lib/i18n";
import { configureNotificationHandler } from "@/lib/notifications/push-notifications";
import { startupStartedAt } from "@/lib/splash";

const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "";
const sentryDsn = process.env.EXPO_PUBLIC_SENTRY_DSN ?? "";

// Session Replay (mobileReplayIntegration) e Feedback solo in dev:
// crash noti all'avvio nelle build Android Release con New Architecture/Fabric
// (getsentry/sentry-react-native#3990, #6154, #6122)
const sentryIntegrations = __DEV__
  ? [Sentry.mobileReplayIntegration(), Sentry.feedbackIntegration()]
  : [];

Sentry.init({
  dsn: sentryDsn,
  environment: Constants.expoConfig?.extra?.sentryEnvironment ?? "development",

  // Adds more context data to events (IP address, cookies, user, etc.)
  // For more information, visit: https://docs.sentry.io/platforms/react-native/data-management/data-collected/
  sendDefaultPii: true,

  // Enable Logs
  enableLogs: true,

  // Configure Session Replay
  replaysSessionSampleRate: 0.1,
  replaysOnErrorSampleRate: 1,
  integrations: sentryIntegrations,

  // uncomment the line below to enable Spotlight (https://spotlightjs.com)
  // spotlight: __DEV__,
});
configureNotificationHandler();

if (!publishableKey) {
  console.error("[Clerk] Missing EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY");
}

// Forward console.error to Sentry: render loops and React warnings (e.g.
// "Maximum update depth exceeded") are only logged, never thrown — this
// bridge makes them visible in Sentry for diagnostics.
if (__DEV__ === false) {
  const originalConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    originalConsoleError(...args);
    try {
      const message = args.map((a) => (a instanceof Error ? a.message : String(a))).join(" ");
      Sentry.captureMessage(message, "error");
    } catch {
      // never let the bridge break the app
    }
  };
}

function sentryFallback({ error, componentStack }: { error: unknown; componentStack: string }) {
  Sentry.captureException(error);
  return (
    <RuntimeError
      message={error instanceof Error ? error.message : String(error)}
      componentStack={componentStack}
    />
  );
}

/**
 * Syncs the Zustand theme preference with the uniwind runtime theme.
 * "system" (the default) lets uniwind follow the device Appearance
 * automatically; a manual light/dark override is applied explicitly.
 */
function ThemeSync() {
  const themePreference = useAppStore((s) => s.themePreference);
  useEffect(() => {
    Uniwind.setTheme(themePreference);
  }, [themePreference]);
  return null;
}

function titleOptions(title: string, icon: LucideIcon) {
  return {
    title,
    headerTitle: ({ children }: { children: string }) => (
      <HeaderTitle title={children} icon={icon} />
    ),
  };
}

function RootNavigator() {
  const t = useT();
  const [initialNotificationHref, setInitialNotificationHref] = useState<
    string | null | undefined
  >();
  return (
    <HeroUINativeProvider>
      <NavigationTheme>
        <ThemeSync />
        <PushNotificationRouter onInitialResponse={setInitialNotificationHref} />
        <Stack screenOptions={({ navigation }) => headerBackOptions(() => navigation.goBack())}>
          <Stack.Screen name="index" options={titleOptions("Board Game Organizer", Dices)} />
          <Stack.Screen
            name="sign-in"
            options={{ ...titleOptions(t("Sign in"), LogIn), presentation: "modal" }}
          />
          <Stack.Screen
            name="mobile-number"
            options={titleOptions(t("Complete your profile"), Phone)}
          />
          <Stack.Screen
            name="invite/[token]"
            options={titleOptions(t("Review table invitation"), Dices)}
          />
          <Stack.Screen name="notifications" options={titleOptions(t("Notifications"), Bell)} />
          <Stack.Screen name="profile" options={titleOptions(t("Profile"), UserRound)} />
          <Stack.Screen
            name="user/[userId]/index"
            options={titleOptions(t("Profile"), UserRound)}
          />
          <Stack.Screen
            name="user/[userId]/activities"
            options={titleOptions(t("Activities"), UsersRound)}
          />
          <Stack.Screen name="group/wizard" options={titleOptions(t("New group"), UsersRound)} />
          <Stack.Screen
            name="group/[groupId]"
            options={titleOptions(t("Group details"), UsersRound)}
          />
          <Stack.Screen
            name="event/[eventId]"
            options={titleOptions(t("Event details"), CalendarDays)}
          />
          <Stack.Screen
            name="event/wizard"
            options={titleOptions(t("Configure event"), CalendarDays)}
          />
          <Stack.Screen
            name="event/results"
            options={titleOptions(t("Register event results"), Trophy)}
          />
          <Stack.Screen name="event/chat" options={titleOptions(t("Event chat"), MessageCircle)} />
          <Stack.Screen name="event/table" options={titleOptions(t("Table details"), Dices)} />
          <Stack.Screen
            name="event/invite"
            options={titleOptions(t("Invite players"), UsersRound)}
          />
          <Stack.Screen
            name="group/search-user"
            options={titleOptions(t("Invite friends"), UsersRound)}
          />
          <Stack.Screen
            name="group/invite"
            options={titleOptions(t("Invite friends"), UsersRound)}
          />
          <Stack.Screen name="group/ban" options={titleOptions(t("Exclude a user"), UsersRound)} />
          <Stack.Screen
            name="moderation/index"
            options={titleOptions(t("Group moderation"), UsersRound)}
          />
          <Stack.Screen
            name="moderation/[groupId]"
            options={titleOptions(t("Group review"), UsersRound)}
          />
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        </Stack>
        <Startup startedAt={startupStartedAt} initialNotificationHref={initialNotificationHref} />
      </NavigationTheme>
    </HeroUINativeProvider>
  );
}

export default function RootLayout() {
  return (
    <Sentry.ErrorBoundary fallback={sentryFallback}>
      <GestureHandlerRootView className="flex-1 bg-background">
        <I18nProvider i18n={defaultI18n}>
          <ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache}>
            <MobileQueryProvider startedAt={startupStartedAt}>
              <RootNavigator />
            </MobileQueryProvider>
          </ClerkProvider>
        </I18nProvider>
      </GestureHandlerRootView>
    </Sentry.ErrorBoundary>
  );
}
