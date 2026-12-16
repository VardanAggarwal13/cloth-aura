/* Pop-up reminders (Web Push). Served from the site root so it can show notifications for every page.
 * The browser itself shows the pop-up (labelled with this site's name) from the "push" event below, and the
 * "notificationclick" event opens the matching page of THIS site, so it always lands on the official site. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* not JSON: show the defaults */ }
  event.waitUntil(
    self.registration.showNotification(data.title || "Reminder", {
      body: data.body || "",
      tag: data.tag, // the same tag replaces the older pop-up instead of stacking
      renotify: !!data.tag, // ...and still alerts again when it is replaced
      icon: "/icons/notification-192.png",
      badge: "/icons/badge-96.png",
      data: { url: data.url || "/dashboard" },
      actions: [{ action: "open", title: "Open" }],
      requireInteraction: true, // stays until clicked, so a reminder is not missed while away from the screen
      timestamp: Date.now(),
    }),
  );
});

// Clicking the pop-up itself or its "Open" button both go to the page the reminder is about.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Only pages of this site: anything else falls back to the dashboard.
  let url = new URL((event.notification.data && event.notification.data.url) || "/dashboard", self.location.origin);
  if (url.origin !== self.location.origin) url = new URL("/dashboard", self.location.origin);
  const target = url.href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.startsWith(self.location.origin));
      if (open) return open.focus().then((c) => ("navigate" in c ? c.navigate(target) : c));
      return self.clients.openWindow(target);
    }),
  );
});

function keyBytes(base64Url) {
  const padded = base64Url + "=".repeat((4 - (base64Url.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

// The browser can replace or expire its push subscription on its own; sign the new one up so reminders keep arriving.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const res = await fetch("/api/v1/push/key", { credentials: "same-origin" });
        const body = res.ok ? await res.json() : null;
        const key = body && body.data && body.data.publicKey;
        if (!key) return;
        const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
        await fetch("/api/v1/push/subscription", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
      } catch { /* signed out or offline: the page signs up again on the next visit */ }
    })(),
  );
});
