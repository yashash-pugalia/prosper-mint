/// <reference lib="webworker" />
import { version } from "$app/env";
import { immutable } from "$app/manifest";

const sw = self as unknown as ServiceWorkerGlobalScope;
const CACHE = `app-${version}`;
const OFFLINE = "/offline.html";
const ASSETS = [
  ...immutable.map((f) => `/${f.path}`),
  OFFLINE,
  "/icon-192.png",
];

sw.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => sw.skipWaiting()),
  );
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => sw.clients.claim()),
  );
});

// Only app shell is cached: pages and data always hit the network (financial data must not go stale).
sw.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(
        async () => (await caches.match(OFFLINE)) as Response,
      ),
    );
  } else if (
    url.origin === sw.location.origin &&
    ASSETS.includes(url.pathname)
  ) {
    event.respondWith(
      caches.match(request).then((hit) => hit ?? fetch(request)),
    );
  }
});
