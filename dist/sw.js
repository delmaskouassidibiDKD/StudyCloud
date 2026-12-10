// ============================================================================
// SERVICE WORKER STUDYCLOUD (PWA 100 % HORS-LIGNE & NOTIFICATIONS PUSH)
// Conçu par DKD Technologies pour StudyCloud
// ============================================================================

const CACHE_NAME = 'studycloud-pwa-vmxhbj4xl';
const IS_DEV_PREVIEW_HOST =
  self.location.hostname === 'localhost' ||
  self.location.hostname === '127.0.0.1' ||
  self.location.hostname.endsWith('.run.app');

// Liste injectée automatiquement à chaque build Vite (contient index-*.js, vendor-react-*.js, index-*.css...)
const BUILD_APP_ASSETS = ["/assets/index-DONtElId.js","/assets/vendor-react-DQyCuIb2.js","/assets/vendor-icons-DGLlYG5w.js","/assets/vendor-pdf-Dhy4g1cn.js","/assets/vendor-math-DNOcQa6O.js","/assets/vendor-math-BOvhZl6_.css","/assets/index-BKks_MCg.css"];

// Ressources fondamentales du "Shell" de l'application pré-mises en cache dès l'installation
// IMPORTANT : ne jamais pré-cacher '/index.html' car Cloudflare Workers Assets répond 307 -> '/'
// et Chrome bloque tout Response avec redirected=true sur une navigation (ERR_FAILED).
const CORE_SHELL_ASSETS = [
  '/',
  '/manifest.json',
  '/apple-touch-icon.png',
  '/icon-192x192.png',
  '/icon-512x512.png',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/icon-maskable-192x192.png',
  '/icons/icon-maskable-512x512.png'
];

const PRECACHE_ASSETS = Array.from(new Set([...CORE_SHELL_ASSETS, ...BUILD_APP_ASSETS]));

// Garde anti-empoisonnement de cache : empêche de cacher une page HTML (fallback SPA Cloudflare)
// à la place d'un fichier JS, CSS, JSON ou média (cause principale d'écran blanc après mise à jour).
function isValidAssetResponse(pathnameLower, response) {
  if (!response || response.status !== 200) return false;
  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  if (pathnameLower === '/' || pathnameLower.endsWith('.html')) {
    return contentType.includes('text/html');
  }
  if (pathnameLower.endsWith('.js') || pathnameLower.endsWith('.mjs')) {
    if (contentType.includes('text/html')) return false;
    return !contentType || contentType.includes('javascript') || contentType.includes('ecmascript');
  }
  if (pathnameLower.endsWith('.css')) {
    if (contentType.includes('text/html')) return false;
    return !contentType || contentType.includes('text/css');
  }
  if (pathnameLower.endsWith('.json') || pathnameLower.endsWith('.webmanifest')) {
    if (contentType.includes('text/html')) return false;
    return !contentType || contentType.includes('json') || contentType.includes('manifest');
  }
  if (pathnameLower.startsWith('/assets/')) {
    return !contentType.includes('text/html');
  }
  return true;
}

// Purge uniquement l'enveloppe HTML (jamais les données utilisateur IndexedDB / localStorage)
async function purgeShellHtmlFromAllCaches() {
  try {
    const names = await caches.keys();
    await Promise.all(
      names.map(async (name) => {
        try {
          const c = await caches.open(name);
          await c.delete('/');
          await c.delete('/index.html');
        } catch {}
      })
    );
  } catch {}
}

// Garantit qu'une Response renvoyée à une navigation n'a JAMAIS redirected=true (évite ERR_FAILED sur Chrome/Cloudflare)
async function cleanResponse(response) {
  if (!response || !response.redirected) return response;
  const body = await response.clone().arrayBuffer();
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers),
  });
}

// Vérifie que tous les bundles /assets/* référencés dans un HTML sont bien présents en cache (zéro écran blanc)
async function hasHtmlAssetsCached(cache, htmlText) {
  try {
    const assetMatches = htmlText.match(/(?:src|href)=["'](\/assets\/[^"']+)["']/g) || [];
    for (const attr of assetMatches) {
      const m = /["'](\/assets\/[^"']+)["']/.exec(attr);
      if (!m) continue;
      const hit = await cache.match(m[1]);
      if (!hit) return false;
    }
    return true;
  } catch {
    return false;
  }
}

// Revalidation silencieuse du shell HTML ('/') + pré-téléchargement atomique des nouveaux bundles en arrière-plan
async function revalidateShellAndAssets() {
  try {
    const rawRes = await fetchWithTimeout(
      new Request('/', { method: 'GET', cache: 'no-cache', credentials: 'same-origin' }),
      4500
    );
    if (!isValidAssetResponse('/', rawRes)) return;
    const res = await cleanResponse(rawRes);
    const htmlText = await res.clone().text();
    const cache = await caches.open(CACHE_NAME);
    const assetMatches = htmlText.match(/(?:src|href)=["'](\/assets\/[^"']+)["']/g) || [];
    const assetPaths = [];
    for (const attr of assetMatches) {
      const m = /["'](\/assets\/[^"']+)["']/.exec(attr);
      if (m) assetPaths.push(m[1]);
    }
    await Promise.allSettled(
      assetPaths.map(async (assetPath) => {
        const existing = await cache.match(assetPath);
        if (existing) return;
        const assetRes = await fetch(assetPath);
        if (isValidAssetResponse(assetPath.toLowerCase(), assetRes)) {
          await cache.put(assetPath, await cleanResponse(assetRes));
        }
      })
    );
    const ready = await hasHtmlAssetsCached(cache, htmlText);
    if (ready) {
      await cache.put('/', res.clone());
    }
  } catch {}
}

// Helper : fetch réseau avec timeout strict pour ne jamais bloquer l'ouverture hors-ligne sur mobile
function fetchWithTimeout(request, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('NETWORK_TIMEOUT')), timeoutMs);
    fetch(request)
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. INSTALLATION DU SERVICE WORKER (Pré-cache complet du shell + bundles JS/CSS)
// ─────────────────────────────────────────────────────────────────────────────
self.addEventListener('install', (event) => {
  // Activation immédiate du nouveau Service Worker pour servir les derniers bundles sans blocage de cache
  self.skipWaiting();
  if (IS_DEV_PREVIEW_HOST) {
    return;
  }
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Pré-cacher chaque ressource en parallèle avec validation MIME stricte (sans jamais stocker de réponse redirigée)
      await Promise.allSettled(
        PRECACHE_ASSETS.map(async (assetUrl) => {
          try {
            const req = new Request(assetUrl, { cache: 'reload' });
            const res = await fetch(req);
            const pathLower = String(assetUrl || '').split('?')[0].toLowerCase();
            if (isValidAssetResponse(pathLower, res)) {
              const safeRes = await cleanResponse(res);
              await cache.put(assetUrl, safeRes.clone());
            }
          } catch (err) {
            console.warn('[PWA Precache Warning] Impossible de pré-cacher:', assetUrl, err);
          }
        })
      );
    })
  );
});

// Écouter les signaux envoyés lors d'une mise à jour ou d'une auto-réparation
self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (event.data.type === 'PURGE_SHELL_CACHE') {
    event.waitUntil(
      purgeShellHtmlFromAllCaches().finally(() => {
        try {
          if (event.ports && event.ports[0]) {
            event.ports[0].postMessage({ ok: true });
          }
        } catch {}
      })
    );
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. ACTIVATION (Nettoyage des anciens caches et prise de contrôle immédiate)
// ─────────────────────────────────────────────────────────────────────────────
self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((cacheNames) =>
        Promise.all(
          cacheNames.map((name) => {
            if (IS_DEV_PREVIEW_HOST || name !== CACHE_NAME) {
              return caches.delete(name);
            }
            return Promise.resolve();
          })
        )
      )
    ])
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. STRATÉGIE DE REQUÊTES (OUVERTURE HORS-LIGNE INSTANTANÉE & PROTECTION RAM)
// ─────────────────────────────────────────────────────────────────────────────
self.addEventListener('fetch', (event) => {
  if (IS_DEV_PREVIEW_HOST) {
    return;
  }

  const { request } = event;
  const url = new URL(request.url);

  // Ne jamais intercepter les modules Vite dev ni les routes internes
  if (
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/__aistudio')
  ) {
    return;
  }

  // Ignorer les requêtes non-GET
  if (request.method !== 'GET') {
    return;
  }

  // Ignorer extensions navigateur (chrome-extension://, etc.)
  if (!url.protocol.startsWith('http')) {
    return;
  }

  // Ne JAMAIS intercepter les flux Range (streaming vidéo/audio HTML5)
  if (request.headers && request.headers.has('range')) {
    return;
  }

  // Ne JAMAIS mettre en cache les fichiers médias volumineux ou archives
  const pathnameLower = url.pathname.toLowerCase();
  const mediaExtensions = ['.mp4', '.webm', '.ogv', '.mp3', '.wav', '.ogg', '.m4a', '.flac', '.zip', '.tar', '.gz', '.7z'];
  if (mediaExtensions.some((ext) => pathnameLower.endsWith(ext))) {
    return;
  }

  // Ne pas cacher /version.json (toujours frais)
  if (url.origin === self.location.origin && pathnameLower === '/version.json') {
    return;
  }

  // A. REQUÊTES DE NAVIGATION (Ouverture de l'application / retour de veille mobile / démarrage PWA)
  // Stratégie : Shell instantané (<15 ms) depuis cache disque vérifié (jamais redirigé) + revalidation en arrière-plan.
  // Si ?_sc_r= est présent (mise à jour explicite), on force le réseau frais en priorité.
  if (request.mode === 'navigate') {
    const forceNetworkFresh = url.searchParams.has('_sc_r');
    event.respondWith(
      (async () => {
        if (!forceNetworkFresh) {
          try {
            const cache = await caches.open(CACHE_NAME);
            const cachedHtml = await cache.match('/');
            if (cachedHtml && isValidAssetResponse('/', cachedHtml)) {
              const safeCached = await cleanResponse(cachedHtml);
              const htmlText = await safeCached.clone().text();
              const assetsOk = await hasHtmlAssetsCached(cache, htmlText);
              if (assetsOk) {
                event.waitUntil(revalidateShellAndAssets());
                return safeCached;
              }
            }
          } catch {}
        }

        try {
          const freshNavRequest = new Request(request.url, {
            method: 'GET',
            cache: 'no-cache',
            credentials: 'same-origin',
            redirect: 'follow',
          });
          const networkResponse = await fetchWithTimeout(freshNavRequest, 4500);
          const safeNetwork = await cleanResponse(networkResponse);
          if (isValidAssetResponse('/', safeNetwork)) {
            event.waitUntil(revalidateShellAndAssets());
            return safeNetwork;
          }
          // Si le serveur renvoie une erreur (5xx), essayer le cache avant d'échouer
          const fallbackCached = await caches.match('/', { ignoreSearch: true });
          if (fallbackCached && isValidAssetResponse('/', fallbackCached)) {
            return await cleanResponse(fallbackCached);
          }
          return safeNetwork;
        } catch {
          // Hors-ligne ou réseau injoignable -> ouvrir instantanément l'app depuis le cache !
          const cachedApp =
            (await caches.match('/', { ignoreSearch: true })) ||
            (await caches.match(request, { ignoreSearch: true }));
          if (cachedApp && isValidAssetResponse('/', cachedApp)) {
            return await cleanResponse(cachedApp);
          }

          return new Response(
            `<!doctype html>
            <html lang="fr">
              <head>
                <meta charset="utf-8">
                <meta name="viewport" content="width=device-width, initial-scale=1">
                <title>StudyCloud - Hors connexion</title>
                <style>
                  body { margin:0; padding:0; background:#0f1117; color:#fff; font-family:system-ui,-apple-system,sans-serif; display:flex; align-items:center; justify-content:center; min-height:100vh; text-align:center; }
                  .card { max-width:360px; padding:24px; background:#1a1d24; border-radius:20px; border:1px solid #2d3342; }
                  h1 { font-size:19px; margin-bottom:8px; color:#60a5fa; }
                  p { font-size:13px; color:#9ca3af; line-height:1.5; margin-bottom:16px; }
                  button { background:#2563eb; color:#fff; border:none; padding:10px 20px; border-radius:12px; font-weight:bold; cursor:pointer; }
                </style>
              </head>
              <body>
                <div class="card">
                  <h1>StudyCloud - Hors connexion</h1>
                  <p>Ouvrez StudyCloud une première fois avec Internet pour activer le mode hors connexion complet.</p>
                  <button onclick="window.location.reload()">Réessayer</button>
                </div>
              </body>
            </html>`,
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        }
      })()
    );
    return;
  }

  // B. REQUÊTES API / WORKERS EXTERNES (Network Only avec réponse JSON propre hors-ligne)
  // IMPORTANT : ne jamais intercepter les assets same-origin lorsque le site tourne sur *.workers.dev !
  const isSameOrigin = url.origin === self.location.origin;
  if (
    url.pathname.startsWith('/api') ||
    (!isSameOrigin && url.hostname.includes('workers.dev')) ||
    url.hostname.includes('googleapis.com') ||
    url.hostname.includes('api-worker.dkd-technologies.com')
  ) {
    event.respondWith(
      fetch(request).catch(() => {
        return new Response(
          JSON.stringify({
            success: false,
            offline: true,
            error: 'Vous êtes actuellement hors connexion internet.',
          }),
          { headers: { 'Content-Type': 'application/json' }, status: 503 }
        );
      })
    );
    return;
  }

  // C. ASSETS IMMUTABLES HACHÉS DE L'APPLICATION (/assets/*.js, /assets/*.css, /assets/*.woff2, etc.)
  // Stratégie Cache-First stricte avec garde anti-HTML (empêche tout écran blanc après un déploiement)
  if (isSameOrigin && url.pathname.startsWith('/assets/')) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) {
          if (isValidAssetResponse(pathnameLower, cached)) {
            return cached;
          }
          // Cache empoisonné (ex: ancien HTML SPA mis en cache sous une URL .js) -> supprimer immédiatement
          try {
            const c = await caches.open(CACHE_NAME);
            await c.delete(request);
          } catch {}
        }

        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.status === 200) {
            if (!isValidAssetResponse(pathnameLower, networkResponse)) {
              // Cloudflare SPA a renvoyé index.html pour un ancien hash JS/CSS supprimé !
              // Ne JAMAIS le mettre en cache ; purger le shell HTML périmé et signaler 404
              // pour déclencher l'auto-réparation immédiate de index.html.
              event.waitUntil(purgeShellHtmlFromAllCaches());
              return new Response('', { status: 404, statusText: 'Stale Bundle Hash' });
            }
            const contentType = networkResponse.headers.get('content-type') || '';
            const contentLength = Number(networkResponse.headers.get('content-length') || 0);
            const isMedia = contentType.startsWith('video/') || contentType.startsWith('audio/');
            const isTooLarge = contentLength > 15 * 1024 * 1024;
            if (!isMedia && !isTooLarge) {
              const copy = networkResponse.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy).catch(() => {}));
            }
          }
          return networkResponse;
        } catch {
          return new Response('', { status: 504, statusText: 'Offline Asset Unavailable' });
        }
      })()
    );
    return;
  }

  // D. AUTRES RESSOURCES STATIQUES DU SITE (Icônes, fonds d'écran, manifeste, polices)
  const isStaticAsset =
    isSameOrigin ||
    url.hostname.includes('fonts.googleapis.com') ||
    url.hostname.includes('fonts.gstatic.com') ||
    url.hostname.includes('cdn.jsdelivr.net');

  if (!isStaticAsset) {
    return;
  }

  // Stale-While-Revalidate sécurisé (validation MIME + ne retourne JAMAIS undefined en hors-ligne)
  event.respondWith(
    (async () => {
      const cachedResponse = await caches.match(request);
      const validCached = cachedResponse && isValidAssetResponse(pathnameLower, cachedResponse) ? cachedResponse : null;
      const networkPromise = fetch(request)
        .then((networkResponse) => {
          if (isValidAssetResponse(pathnameLower, networkResponse)) {
            const contentType = networkResponse.headers.get('content-type') || '';
            const contentLength = Number(networkResponse.headers.get('content-length') || 0);
            const isMedia = contentType.startsWith('video/') || contentType.startsWith('audio/');
            const isTooLarge = contentLength > 10 * 1024 * 1024;
            if (!isMedia && !isTooLarge) {
              const copy = networkResponse.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy).catch(() => {}));
            }
          }
          return networkResponse;
        })
        .catch(() => null);

      if (validCached) {
        event.waitUntil(networkPromise);
        return validCached;
      }

      const fresh = await networkPromise;
      return fresh || new Response('', { status: 504, statusText: 'Offline' });
    })()
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. GESTION DES NOTIFICATIONS PUSH EN ARRIÈRE-PLAN
// ─────────────────────────────────────────────────────────────────────────────
self.addEventListener('push', (event) => {
  let data = {
    title: 'StudyCloud',
    body: 'Vous avez reçu une nouvelle notification.',
    icon: '/icons/icon-192x192.png',
    badge: '/icons/icon-72x72.png',
    tag: 'studycloud-notification',
    data: { url: '/?view=notifications' },
  };

  try {
    if (event.data) {
      const payload = event.data.json();
      data = { ...data, ...payload };
    }
  } catch (e) {
    if (event.data) {
      data.body = event.data.text();
    }
  }

  event.waitUntil(
    (async () => {
      const tag = data.tag || (data.data && data.data.convId ? `cliptok-${data.data.convId}` : 'studycloud-notification');
      let lines = Array.isArray(data.lines) ? data.lines.filter(Boolean).map(String) : [];
      if (lines.length === 0) {
        try {
          const existing = await self.registration.getNotifications({ tag });
          if (existing && existing.length > 0 && Array.isArray(existing[0].data && existing[0].data.lines)) {
            lines = existing[0].data.lines.map(String);
          }
        } catch {}
        if (data.body) lines.push(String(data.body));
      }
      const lastFive = lines.slice(-5);
      const groupedBody = lastFive.length > 0 ? lastFive.join('\n') : data.body;
      const totalUnread = Number(data.totalUnread || (data.data && data.data.totalUnread) || 0);
      if (totalUnread > 0 && self.navigator && typeof self.navigator.setAppBadge === 'function') {
        try { await self.navigator.setAppBadge(totalUnread); } catch {}
      }
      const isClipChatPush = Boolean(data.data && data.data.type === 'OPEN_CLIPTOK');
      const cleanTitle = String(data.title || (isClipChatPush ? 'ClipChat' : 'StudyCloud'))
        .replace(/\s*[—–-]\s*StudyCloud\s*$/i, '')
        .replace(/^StudyCloud\s*[•·—–-]\s*/i, '')
        .trim() || (isClipChatPush ? 'ClipChat' : 'StudyCloud');
      await self.registration.showNotification(cleanTitle, {
        body: groupedBody,
        icon: data.icon || '/icons/clipchat-logo.png',
        badge: data.badge || '/icons/icon-72x72.png',
        vibrate: [200, 100, 200],
        tag,
        renotify: true,
        data: { ...(data.data || { url: '/?view=notifications' }), lines: lastFive, totalUnread },
      });
    })()
  );
});

self.addEventListener('notificationclose', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const remaining = await self.registration.getNotifications();
        if (!remaining || remaining.length === 0) {
          if (self.navigator && typeof self.navigator.clearAppBadge === 'function') {
            try { await self.navigator.clearAppBadge(); } catch {}
          }
          const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
          for (const client of windowClients) {
            try { client.postMessage({ type: 'CLIPCHAT_NOTIFS_CLEARED' }); } catch {}
          }
        }
      } catch {}
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const payload = (event.notification && event.notification.data) || {};
  const targetUrl = payload.url || '/?view=notifications';
  const msgType = payload.type === 'OPEN_CLIPTOK' ? 'OPEN_CLIPTOK' : 'OPEN_NOTIFICATIONS';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.postMessage({ type: msgType, payload });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});

self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'CLIPCHAT_SET_BADGE' && self.navigator && typeof self.navigator.setAppBadge === 'function') {
    const c = Math.max(0, Math.floor(Number(event.data.count) || 0));
    if (c > 0) self.navigator.setAppBadge(c).catch(() => {});
    else if (typeof self.navigator.clearAppBadge === 'function') self.navigator.clearAppBadge().catch(() => {});
  } else if (event.data.type === 'CLIPCHAT_CLEAR_BADGE' && self.navigator && typeof self.navigator.clearAppBadge === 'function') {
    self.navigator.clearAppBadge().catch(() => {});
  }
});

// BUILD_DEPLOY_VERSION_mxhbj4xl
