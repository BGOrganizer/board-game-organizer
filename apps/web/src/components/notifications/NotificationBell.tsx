"use client";

import type { NotificationDto } from "@board-game-organizer/schemas";
import {
  notificationWebHref,
  resolveApiUrl,
  shouldReadOnNotificationOpen,
  useNotifications,
  usePreferredLanguageSync,
} from "@board-game-organizer/shared";
import { useAuth } from "@clerk/nextjs";
import { Badge, Button, Dropdown, Skeleton } from "@heroui/react";
import { useLingui } from "@lingui/react/macro";
import { Bell, CheckCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { HEADER_ICON_CLASS, headerButtonProps } from "@/components/common/layout/headerStyles";
import { EmptyList } from "@/components/common/ui/EmptyList";
import { NotificationCountBadge } from "@/components/common/ui/NotificationCountBadge";
import { NotificationKindIcon } from "@/components/notifications/NotificationKindIcon";
import { getWebPushToken, isWebPushConfigured } from "@/lib/notifications/webPush";
import { NotificationArtwork } from "./NotificationArtwork";

function apiUrl(): string {
  return resolveApiUrl(process.env.NEXT_PUBLIC_API_URL);
}

function protectionBypass(): string | undefined {
  return process.env.NEXT_PUBLIC_VERCEL_PROTECTION_BYPASS;
}

export function NotificationBell() {
  const { getToken, isLoaded, isSignedIn, userId } = useAuth();
  const { i18n, t } = useLingui();
  const router = useRouter();
  const locale = i18n.locale.startsWith("it") ? "it" : "en";
  usePreferredLanguageSync(
    {
      apiUrl: apiUrl(),
      getToken,
      userId,
      enabled: isLoaded && Boolean(isSignedIn),
      protectionBypass: protectionBypass(),
    },
    locale,
  );
  const registrationKey = JSON.stringify([apiUrl(), userId, locale]);
  const activeRegistration = useRef(registrationKey);
  activeRegistration.current = registrationKey;
  const registeredRef = useRef<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(() =>
    typeof Notification === "undefined" ? "unsupported" : Notification.permission,
  );
  const [pushError, setPushError] = useState(false);
  const notifications = useNotifications(
    {
      apiUrl: apiUrl(),
      getToken,
      userId,
      enabled: isLoaded && Boolean(isSignedIn),
      protectionBypass: protectionBypass(),
      locale,
    },
    3,
  );
  const registerPushSubscription = notifications.registerPush.mutateAsync;
  const registrationPromiseRef = useRef<{ key: string; promise: Promise<void> } | null>(null);

  const registerPush = useCallback(() => {
    if (registrationPromiseRef.current?.key === registrationKey)
      return registrationPromiseRef.current.promise;
    const previous = registrationPromiseRef.current?.promise;
    const promise = (async () => {
      await previous?.catch(() => undefined);
      if (activeRegistration.current !== registrationKey) return;
      const token = await getWebPushToken();
      if (activeRegistration.current !== registrationKey) return;
      if (!token) throw new Error("Web push unavailable");
      await registerPushSubscription({
        token,
        platform: "web",
        locale,
      });
      if (activeRegistration.current !== registrationKey) return;
      registeredRef.current = registrationKey;
      setPushError(false);
    })().finally(() => {
      if (registrationPromiseRef.current?.key === registrationKey)
        registrationPromiseRef.current = null;
    });
    registrationPromiseRef.current = { key: registrationKey, promise };
    return promise;
  }, [registrationKey, locale, registerPushSubscription]);

  useEffect(() => {
    if (
      permission !== "granted" ||
      registeredRef.current === registrationKey ||
      !isSignedIn ||
      !isWebPushConfigured()
    ) {
      return;
    }
    registerPush().catch(() => setPushError(true));
  }, [isSignedIn, permission, registerPush, registrationKey]);

  const enablePush = async () => {
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result === "granted") {
      await registerPush().catch(() => {
        setPushError(true);
        setIsOpen(true);
      });
    }
  };

  const openNotification = (notification: NotificationDto) => {
    if (notifications.isBusy(notification.id)) return;
    if (shouldReadOnNotificationOpen(notification)) notifications.markRead.mutate(notification.id);
    router.push(notificationWebHref(notification));
  };
  const disabledKeys = [
    "heading",
    ...(notifications.list.isPending ? ["loading"] : []),
    ...(notifications.list.isError ? ["error"] : []),
    ...(!notifications.list.isPending &&
    !notifications.list.isError &&
    notifications.notifications.length === 0
      ? ["empty"]
      : []),
    ...(pushError ? ["push-error"] : []),
    ...(notifications.busy ? ["mark-all"] : []),
    ...notifications.notifications
      .slice(0, 3)
      .filter(({ id }) => notifications.isBusy(id))
      .map(({ id }) => id),
  ];

  return (
    <Dropdown isOpen={isOpen} onOpenChange={setIsOpen}>
      <Button {...headerButtonProps} variant="ghost" aria-label={t`Notifications`}>
        <Badge.Anchor>
          <Bell className={HEADER_ICON_CLASS} aria-hidden />
          <NotificationCountBadge count={notifications.unreadCount} corner counted />
        </Badge.Anchor>
      </Button>
      <Dropdown.Popover placement="bottom end" className="w-80 bg-surface sm:w-96">
        <Dropdown.Menu aria-label={t`Notifications`} disabledKeys={disabledKeys}>
          <Dropdown.Item id="heading" textValue={t`Notifications`}>
            <span className="font-semibold">{t`Notifications`}</span>
          </Dropdown.Item>
          {notifications.list.isPending && (
            <Dropdown.Item id="loading" textValue={t`Loading notifications`}>
              <span className="flex w-full flex-col gap-2 py-1">
                <span className="sr-only">{t`Loading notifications`}</span>
                <Skeleton className="h-4 w-32 rounded" />
                <Skeleton className="h-3 w-full rounded" />
              </span>
            </Dropdown.Item>
          )}
          {notifications.list.isError && (
            <Dropdown.Item id="error" textValue={t`Could not load notifications`}>
              <span className="text-sm text-danger">{t`Could not load notifications`}</span>
            </Dropdown.Item>
          )}
          {!notifications.list.isPending &&
            !notifications.list.isError &&
            notifications.notifications.length === 0 && (
              <Dropdown.Item id="empty" textValue={t`No notifications yet`}>
                <EmptyList icon={<Bell className="size-7" />}>{t`No notifications yet`}</EmptyList>
              </Dropdown.Item>
            )}
          {notifications.notifications.slice(0, 3).map((notification) => (
            <Dropdown.Item
              key={notification.id}
              id={notification.id}
              className={notifications.isBusy(notification.id) ? "opacity-55" : undefined}
              textValue={`${notification.title} ${notification.description}`}
              onAction={() => openNotification(notification)}
            >
              <span className="flex min-w-0 items-start gap-2 py-1">
                {notification.image ? <NotificationArtwork image={notification.image} /> : null}
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex items-center gap-2">
                    <NotificationKindIcon
                      kind={notification.kind}
                      className="size-4 shrink-0 text-muted"
                    />
                    <span className="truncate text-sm font-medium">{notification.title}</span>
                    {!notification.readAt && (
                      <span
                        className="h-2 w-2 shrink-0 rounded-full bg-danger"
                        aria-hidden="true"
                      />
                    )}
                  </span>
                  <span className="line-clamp-2 text-xs text-muted">
                    {notification.description}
                  </span>
                  <span className="text-[11px] text-muted">
                    {new Intl.DateTimeFormat(i18n.locale, {
                      dateStyle: "short",
                      timeStyle: "short",
                    }).format(new Date(notification.createdAt))}
                  </span>
                </span>
              </span>
            </Dropdown.Item>
          ))}
          {notifications.unreadCount > 0 && (
            <Dropdown.Item id="mark-all" onAction={() => notifications.markAllRead.mutate()}>
              <span className="flex items-center gap-2 text-sm">
                <CheckCheck className="h-4 w-4" />
                {t`Mark all as read`}
              </span>
            </Dropdown.Item>
          )}
          {permission === "default" && isWebPushConfigured() && (
            <Dropdown.Item id="enable-push" onAction={() => void enablePush()}>
              {t`Enable push notifications`}
            </Dropdown.Item>
          )}
          {pushError && (
            <Dropdown.Item id="push-error" textValue={t`Could not enable push notifications`}>
              <span className="text-sm text-danger">{t`Could not enable push notifications`}</span>
            </Dropdown.Item>
          )}
          <Dropdown.Item id="view-all" onAction={() => router.push("/notifications")}>
            <span className="font-medium text-link">{t`View all notifications`}</span>
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}
