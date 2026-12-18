/* h-orbit service worker — enables installability + light offline app-shell caching.
   Keep it conservative: only same-origin GET requests are touched so Supabase
   API/auth/storage calls (and any other cross-origin traffic) pass straight through. */

const CACHE = 'horbit-v10';

/* Statische, publieke SEO-pagina's (gegenereerd door scripts/generate-seo.mjs)
   zijn echte HTML-documenten, géén SPA-shell. Ze moeten dus nooit als
   '/index.html' in de cache belanden — dan zou een koudstart van de app die
   marketingpagina serveren in plaats van de shell. We laten ze gewoon langs
   de service worker naar het netwerk gaan. */
const STATIC_PAGES = [
  '/voor-artiesten',
  '/muziek-uploaden',
  '/bandleden-vinden',
  '/optredens-vinden',
  '/muziek-promoten',
  '/over-h-orbit',
  '/veelgestelde-vragen',
  '/podia',
];

function isStaticPage(pathname) {
  return STATIC_PAGES.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

self.addEventListener('install', (event) => {
  // Precache the app shell so navigations have an offline fallback to serve.
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.add('/index.html')).catch(() => {})
  );
  // Activate this worker as soon as it finishes installing.
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Only handle same-origin GET. Everything else (POST, Supabase, etc.) is untouched.
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // SPA navigations: network-first met een korte timeout. Een PWA-koudstart
  // vuurt de navigatie vaak af vóórdat het netwerk wakker is; zonder timeout
  // kan die fetch seconden blijven hangen terwijl de gebruiker naar een leeg
  // scherm kijkt. Na 2,5s serveren we de gecachte shell direct; de netwerk-
  // fetch loopt op de achtergrond door en ververst de cache voor de volgende keer.
  if (request.mode === 'navigate') {
    // Publieke SEO-pagina's: niet aanraken (zie STATIC_PAGES hierboven).
    if (isStaticPage(url.pathname)) return;
    // Bestanden (/demo/…pdf, /sitemap.xml, …) zijn geen app-pagina: gewoon
    // naar het netwerk, nooit via de shell-logica hieronder.
    if (/\.[a-z0-9]{2,5}$/i.test(url.pathname)) return;

    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const networkFetch = fetch(request)
          .then((fresh) => {
            // Alléén een geslaagd antwoord mag de shell worden. Zonder deze
            // controle belandt ook een 404- of foutpagina als '/index.html' in
            // de cache, en serveert een koude start daarna die foutpagina in
            // plaats van de app — precies wat er gebeurde toen een verkeerde
            // vercel.json elke diepe link liet mislukken.
            // En alleen HTML: anders wordt bv. een PDF de "app".
            if (fresh && fresh.ok && fresh.type === 'basic'
                && (fresh.headers.get('content-type') || '').includes('text/html')) {
              cache.put('/index.html', fresh.clone()).catch(() => {});
            }
            return fresh;
          });
        const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 2500));
        try {
          const fresh = await Promise.race([networkFetch, timeout]);
          if (fresh) return fresh;
          // Timeout: cached shell als die er is, anders alsnog op netwerk wachten.
          const cached = (await cache.match(request)) || (await cache.match('/index.html'));
          if (cached) {
            networkFetch.catch(() => {});
            return cached;
          }
          return await networkFetch;
        } catch {
          return (await cache.match(request)) || (await cache.match('/index.html')) || Response.error();
        }
      })()
    );
    return;
  }

  // Static assets: stale-while-revalidate. Always resolve to a real Response —
  // never undefined (which would throw "Failed to convert value to 'Response'").
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);
      if (cached) {
        // Refresh in the background; ignore failures.
        fetch(request)
          .then((res) => {
            if (res && res.ok && res.type === 'basic') cache.put(request, res.clone()).catch(() => {});
          })
          .catch(() => {});
        return cached;
      }
      try {
        const res = await fetch(request);
        if (res && res.ok && res.type === 'basic') cache.put(request, res.clone()).catch(() => {});
        return res;
      } catch {
        return Response.error();
      }
    })()
  );
});

/* ── Web Push ─────────────────────────────────────────────────────────────
   The `notify` Edge Function sends an encrypted JSON payload:
     { title, body, url?, tag? }
   We surface it as an OS notification and, on tap, focus an existing tab
   (navigating it to `url`) or open a new one. */

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }

  const title = data.title || 'h-orbit';
  const options = {
    body: data.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    lang: 'nl',
    data: { url: data.url || '/' },
    // A tag collapses repeat notifications from the same source (e.g. one
    // conversation) instead of stacking; renotify still alerts the user.
    tag: data.tag || undefined,
    renotify: data.tag ? true : undefined,
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/';
  const absolute = new URL(target, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of all) {
        if ('focus' in client) {
          await client.focus();
          if ('navigate' in client) {
            try { await client.navigate(absolute); } catch { /* cross-origin guard */ }
          }
          return;
        }
      }
      if (self.clients.openWindow) await self.clients.openWindow(absolute);
    })()
  );
});
