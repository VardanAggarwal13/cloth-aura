/* Pop-up reminders (Web Push). Served from the site root so it can show notifications for every page. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* not JSON: show the defaults */ }
  event.waitUntil(
    self.registration.showNotification(data.title || "Reminder", {
      body: data.body || "",
      tag: data.tag, // the same tag replaces the older pop-up instead of stacking
      icon: "/icon.svg",
      badge: "/icon.svg",
      data: { url: data.url || "/dashboard" },
      requireInteraction: true, // stays until clicked, so a reminder is not missed while away from the screen
    }),
  );
});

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
