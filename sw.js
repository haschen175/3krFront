const CACHE_NAME = "todo-cache-v7";
const APP_SHELL = [
  "./",
  "./index.html",
  "./about.html",
  "./styles.css",
  "./app.js",
  "./manifest.json",
  "./icons/favicon.ico",
  "./icons/favicon-16x16.png",
  "./icons/favicon-32x32.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-128x128.png",
  "./icons/favicon-256x256.png",
  "./icons/favicon-512x512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() =>
          caches.match(request).then((cached) => cached || caches.match("./index.html"))
        )
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        return response;
      });
    })
  );
});

self.addEventListener("push", (event) => {
  const data = event.data ? event.data.json() : {};
  const title = data.title || "Напоминание";
  const options = {
    body: data.body || "Откройте приложение, чтобы посмотреть.",
    icon: "icons/favicon-256x256.png",
    badge: "icons/favicon-128x128.png",
    data: { taskId: data.taskId },
    tag: data.taskId || "reminder",
    actions: [{ action: "snooze-5", title: "Отложить на 5 минут" }]
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  if (event.action === "snooze-5") {
    const taskId = event.notification.data?.taskId;
    if (taskId) {
      event.waitUntil(
        fetch("/snooze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: taskId, minutes: 5 })
        })
      );
      return;
    }
  }

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (client.url.includes("index.html")) return client.focus();
      }
      return clients.openWindow("./index.html");
    })
  );
});
