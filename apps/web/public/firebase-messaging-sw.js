function notificationImageUrl(value) {
  if (typeof value !== "string") return;
  try {
    const url = new URL(value);
    if (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      /^\/api\/notifications\/image\/[a-f\d]{24}\.png$/i.test(url.pathname)
    )
      return url.href;
  } catch {
    // Missing or malformed optional artwork leaves the normal push usable.
  }
}

self.addEventListener("push", (event) => {
  if (!event.data) return;
  const payload = event.data.json();
  const data = payload.data ?? payload;
  if (!data.title) return;
  const image = notificationImageUrl(data.image);
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.description,
      data: {
        href: data.href ?? "/notifications",
        attentionItemId: data.attentionItemId,
        ...(data.tab ? { tab: data.tab } : {}),
      },
      icon: "/branding/notification-icon.png",
      badge: "/branding/notification-badge.png",
      ...(image ? { image } : {}),
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = event.notification.data?.href ?? "/notifications";
  const url = new URL(href, self.location.origin);
  if (url.origin !== self.location.origin) return;
  const tab = event.notification.data?.tab;
  if (tab === "mine" && url.pathname === "/events") url.searchParams.set("section", tab);
  else if (
    [
      "private",
      "public",
      "connections",
      "requests",
      "info",
      "members",
      "details",
      "tables",
      "participants",
      "results",
    ].includes(tab)
  )
    url.searchParams.set("tab", tab);
  const itemId = event.notification.data?.attentionItemId;
  if (typeof itemId === "string" && itemId.length <= 1000) {
    try {
      const point = JSON.parse(itemId);
      if (
        Array.isArray(point) &&
        point.length === 4 &&
        typeof point[1] === "string" &&
        url.pathname.endsWith(`/${point[1]}`)
      ) {
        if (
          point[0] === "group" &&
          ["member", "members"].includes(point[2]) &&
          url.pathname === `/groups/${point[1]}`
        )
          url.searchParams.set("tab", "members");
        url.searchParams.set("attention", itemId);
        url.hash = `attention-${encodeURIComponent(itemId)}`;
      }
    } catch {
      /* Historical pushes have no item hint. */
    }
  }
  event.waitUntil(clients.openWindow(url.href));
});
