self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    const fallbackText = event.data ? event.data.text() : "";
    payload = { body: fallbackText };
  }

  const title =
    typeof payload.title === "string" && payload.title.trim()
      ? payload.title.trim()
      : "User menunggu balasan operator";
  const body =
    typeof payload.body === "string" && payload.body.trim()
      ? payload.body.trim()
      : "Ada percakapan baru yang membutuhkan bantuan operator.";
  const tag =
    typeof payload.tag === "string" && payload.tag.trim()
      ? payload.tag.trim()
      : "pintasend-waiting";
  const url =
    typeof payload.url === "string" && payload.url.startsWith("/")
      ? payload.url
      : "/inbox";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      icon: "/pintasend.png",
      badge: "/pintasend.png",
      data: { url },
      renotify: true,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl =
    event.notification.data && typeof event.notification.data.url === "string"
      ? event.notification.data.url
      : "/inbox";
  const resolvedUrl = new URL(targetUrl, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          try {
            if (new URL(client.url).origin === self.location.origin) {
              if ("navigate" in client) {
                return client.navigate(resolvedUrl).then(() => client.focus());
              }
              return client.focus();
            }
          } catch {
            // Abaikan URL client yang tidak valid.
          }
        }
        return self.clients.openWindow(resolvedUrl);
      }),
  );
});
