/* SkillTrack Rwanda offline application shell.
 * Authenticated API, administration, teacher workspaces, exams, uploads and submissions
 * are never cached. Previously visited student/syllabus page shells and static assets
 * are retained so the app can reopen offline; student data is read from local storage.
 */
const CACHE_NAME = "skilltrack-static-v4";
const OFFLINE_URL = "/offline/";
const CACHEABLE_PAGE = (path) => path === "/" || path.startsWith("/syllabus/") || path.startsWith("/student/");
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});
self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try { await cache.add(OFFLINE_URL); } catch {}
    self.skipWaiting();
  })());
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith("skilltrack-static-") && key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  // Never store private API responses or privileged application pages.
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/admin/") ||
      url.pathname.startsWith("/teacher/") || url.pathname.startsWith("/auth/") ||
      url.pathname.startsWith("/login")) return;
  if (request.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response.ok && CACHEABLE_PAGE(url.pathname)) await cache.put(request, response.clone());
        return response;
      } catch {
        if (CACHEABLE_PAGE(url.pathname)) {
          const cached = await cache.match(request);
          if (cached) return cached;
        }
        return (await cache.match(OFFLINE_URL)) || Response.error();
      }
    })());
    return;
  }
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok && response.type === "basic") await cache.put(request, response.clone());
      return response;
    })());
  }
});
