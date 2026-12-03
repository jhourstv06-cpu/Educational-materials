self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (_) {
    data = { body: event.data ? event.data.text() : "Una ujumbe mpya." };
  }

  const title = data.title || "EDU CHAT";
  const options = {
    body: data.body || "Una ujumbe mpya.",
    icon: "/Educational-materials/logo-small.jpg",
    badge: "/Educational-materials/logo-small.jpg",
    data: { url: data.url || "/Educational-materials/" },
    tag: data.tag || "edu-chat-message",
    renotify: true
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = new URL(
    event.notification.data?.url || "/Educational-materials/",
    self.location.origin
  ).href;

  event.waitUntil((async () => {
    const clientsList = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true
    });
    for (const client of clientsList) {
      if (client.url.startsWith(self.location.origin) && "focus" in client) {
        await client.focus();
        if ("navigate" in client) await client.navigate(targetUrl);
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(targetUrl);
  })());
});
