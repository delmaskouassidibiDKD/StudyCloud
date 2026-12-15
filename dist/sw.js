// ============================================================================
// SERVICE WORKER STUDYCLOUD (PWA 100 % HORS-LIGNE & NOTIFICATIONS PUSH)
// Conçu par DKD Technologies pour StudyCloud
// ============================================================================

const CACHE_NAME = 'studycloud-pwa-vmxpazfse';
const SHELL_BACKUP_CACHE = 'studycloud-shell-backup';
const IS_DEV_PREVIEW_HOST =
  self.location.hostname === 'localhost' ||
  self.location.hostname === '127.0.0.1' ||
  self.location.hostname.endsWith('.run.app');

// Listes injectées automatiquement à chaque build Vite :
// - BUILD_APP_ASSETS : cœur critique (index-*.js, vendor-react, vendor-icons, index-*.css) pré-caché dès l'installation
// - BUILD_SECONDARY_ASSETS : tous les menus UI lazy (Crédits IA, Explorer, Stockage, Calculatrice, Horloge, Notes...) pré-cachés en arrière-plan
const BUILD_APP_ASSETS = ["/assets/index-Cs2knwMd.js","/assets/vendor-react-ku8NPoP3.js","/assets/vendor-agents-B2c33b8v.js","/assets/vendor-icons-CcPsGeT8.js","/assets/vendor-pdf-DyF6_B0i.js","/assets/vendor-math-fJ6PKPLJ.js","/assets/vendor-math-BOvhZl6_.css","/assets/index-B2SR8gcH.css","/assets/RightMenu-Bl6KNgu8.css"];
const BUILD_SECONDARY_ASSETS = ["/assets/AdBannerTemplateCard-BcFnKPvD.js","/assets/aiCreationGenerator-4T6KA9MD.js","/assets/AiPedagogyRenderer-BtVvqyc5.js","/assets/AiSubscriptionsView-C8ZVynIz.js","/assets/AudioRenderer-Bmt51XTr.js","/assets/AuthenticPowerPointViewer-CBWH5mvi.js","/assets/browser-BJHrPGdA.js","/assets/CalculatorMenuView-DQ5V_p33.js","/assets/CalendarMenuView-DDngQEAE.js","/assets/CenterMenu-y7mmsjW0.js","/assets/ChartRenderer-AQQkvKBD.js","/assets/ClockMenuView-Cq8BrW7V.js","/assets/CodeEditor-D6e6wVF_.js","/assets/DelmasChat-DmY6iBle.js","/assets/DiagramRenderer-C0zV9-4r.js","/assets/DkdReplitStudio-B1nPBUdc.js","/assets/DkdStoreView-CYM9jIX0.js","/assets/documentTextExtractor-Bml21ftr.js","/assets/downloadsManager-BDTs1wmY.js","/assets/EnvSecretsModal-CmZUuGTN.js","/assets/fileCompressor-UD7hwSUk.js","/assets/FilesMenuView-BTJKfz7n.js","/assets/GitHubExportModal-D36lME0g.js","/assets/GoogleSecuritySetupPage-CztWHbwq.js","/assets/GradesMenuView-DkDhcZ21.js","/assets/HomeFavoritesMenuView-qUvoku8z.js","/assets/imageUtils-B7QSTwJP.js","/assets/jszip.min-DEf0N9iv.js","/assets/LeftMenu-DP_3MkYn.js","/assets/LevelMenuView-8ihoQYCQ.js","/assets/LibraryView-RerTz9-u.js","/assets/MaintProApp-DCl6JVVN.js","/assets/MathText-D84e4meq.js","/assets/MySubscriptionsView-Dy2jU2rl.js","/assets/NotesMenuView-aBBRb71y.js","/assets/NotificationsView-CiapAYCX.js","/assets/OnboardingPage-DNYqZxUE.js","/assets/PdfRenderer-CBQRUakE.js","/assets/piper-o91UDS6e-DchrM4kQ.js","/assets/piper-tts-web-BYCEIzsB.js","/assets/PlannerModal-MX7NKVio.js","/assets/PricingView-CV_AegUs.js","/assets/projectSearch-50-_l79m.js","/assets/ProjectSearchModal-DdLi2D-M.js","/assets/PromotionView-DDBL0vNE.js","/assets/PublishFileView-D1_WvYwA.js","/assets/PublishModal-CvoKBbrp.js","/assets/RedRobotMenuView-QmYWo-c0.js","/assets/RightMenu-BK1TjNt3.js","/assets/sandboxClient-Bi9VvYPX.js","/assets/sanitizeHtml-DacnJjAL.js","/assets/ScheduleMenuView-ZT9KGaSl.js","/assets/sessionDocumentService-CwpXeSHX.js","/assets/SettingsPricingView-C0O3WqTx.js","/assets/SharePortalView-CuGR5x4N.js","/assets/spellingCorrector-15ok4Nkp.js","/assets/StorageMenuView-DgEo93E5.js","/assets/teacherDelmasActionEngine-DY18WqEs.js","/assets/TerminalConsole-whFjNYFx.js","/assets/TextCodeRenderer-BrhWaZmy.js","/assets/ThreeDRenderer-DxAGEfdn.js","/assets/ToolsModal-wPxLkHWP.js","/assets/UserSettingsView-HR4J8Y6Z.js","/assets/vendor-calendar-BCK4a8S2.js","/assets/VideoRenderer-9xSunQ7z.js","/assets/ViewerHeaderActionsMenu-CiiB2MsZ.js","/assets/ViewerSuperExpandButton-D7Drk_VV.js","/assets/voices_static-D_OtJDHM-Paf1G-qN.js"];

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

// Purge uniquement l'enveloppe HTML des caches actifs lorsque l'utilisateur est EN LIGNE (jamais hors-ligne ni SHELL_BACKUP_CACHE)
async function purgeShellHtmlFromAllCaches() {
  if (typeof self.navigator !== 'undefined' && self.navigator.onLine === false) return;
  try {
    const names = await caches.keys();
    await Promise.all(
      names.map(async (name) => {
        if (name === SHELL_BACKUP_CACHE) return;
        try {
          const c = await caches.open(name);
          await c.delete('/');
          await c.delete('/index.html');
        } catch {}
      })
    );
  } catch {}
}

// Notifie les fenêtres ouvertes qu'un ancien hash JS vient d'être remplacé par un nouveau déploiement
async function notifyClientsStaleChunk(assetUrl) {
  try {
    const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windowClients) {
      try {
        client.postMessage({ type: 'STALE_CHUNK_DETECTED', url: assetUrl });
      } catch {}
    }
  } catch {}
}

// Pré-cache en arrière-plan tous les menus UI (par petits lots de 6 pour ménager la RAM mobile)
// Garantit un affichage instantané (0 ms) et 100 % fonctionnel hors connexion sur tous les menus !
async function warmSecondaryAssets() {
  if (IS_DEV_PREVIEW_HOST || !Array.isArray(BUILD_SECONDARY_ASSETS) || BUILD_SECONDARY_ASSETS.length === 0) {
    return;
  }
  if (typeof self.navigator !== 'undefined' && self.navigator.onLine === false) return;
  try {
    const cache = await caches.open(CACHE_NAME);
    const BATCH_SIZE = 6;
    for (let i = 0; i < BUILD_SECONDARY_ASSETS.length; i += BATCH_SIZE) {
      if (typeof self.navigator !== 'undefined' && self.navigator.onLine === false) break;
      const batch = BUILD_SECONDARY_ASSETS.slice(i, i + BATCH_SIZE);
      await Promise.allSettled(
        batch.map(async (assetUrl) => {
          try {
            const existing = await cache.match(assetUrl);
            if (existing && isValidAssetResponse(String(assetUrl).toLowerCase(), existing)) return;
            const res = await fetch(new Request(assetUrl, { cache: 'default', credentials: 'same-origin' }));
            if (isValidAssetResponse(String(assetUrl).toLowerCase(), res)) {
              await cache.put(assetUrl, await cleanResponse(res));
            }
          } catch {}
        })
      );
    }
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
      // Sauvegarde atomique dans le cache de secours permanent (garantit l'ouverture hors-ligne à 100 %)
      try {
        const backup = await caches.open(SHELL_BACKUP_CACHE);
        await backup.put('/', res.clone());
      } catch {}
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
  // IMPORTANT : Ne faire skipWaiting() automatiquement QUE lors de la toute première installation !
  // Si un ancien Service Worker contrôle déjà des onglets ouverts, on attend le clic "Mettre à jour"
  // (SKIP_WAITING) pour ne JAMAIS supprimer les anciens chunks JS sous les pieds de l'utilisateur
  // et pour garantir que la notification "Mise à jour disponible" s'affiche systématiquement !
  if (IS_DEV_PREVIEW_HOST || !self.registration || !self.registration.active) {
    self.skipWaiting();
  }
  if (IS_DEV_PREVIEW_HOST) {
    return;
  }
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      const backupCache = await caches.open(SHELL_BACKUP_CACHE).catch(() => null);
      // Pré-cacher chaque ressource cœur en parallèle avec validation MIME stricte (sans réponse redirigée)
      await Promise.allSettled(
        PRECACHE_ASSETS.map(async (assetUrl) => {
          try {
            const req = new Request(assetUrl, { cache: 'reload' });
            const res = await fetch(req);
            const pathLower = String(assetUrl || '').split('?')[0].toLowerCase();
            if (isValidAssetResponse(pathLower, res)) {
              const safeRes = await cleanResponse(res);
              await cache.put(assetUrl, safeRes.clone());
              if (backupCache && (assetUrl === '/' || pathLower.startsWith('/assets/'))) {
                await backupCache.put(assetUrl, safeRes.clone()).catch(() => {});
              }
            }
          } catch (err) {
            console.warn('[PWA Precache Warning] Impossible de pré-cacher:', assetUrl, err);
          }
        })
      );
    })
  );
});

// Écouter les signaux envoyés lors d'une mise à jour, d'un pré-chauffage offline ou d'une auto-réparation
self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (event.data.type === 'WARM_OFFLINE_CACHE') {
    event.waitUntil(warmSecondaryAssets());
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
// 2. ACTIVATION (Nettoyage des anciens caches, pré-cache silencieux des menus & contrôle)
// ─────────────────────────────────────────────────────────────────────────────
self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((cacheNames) =>
        Promise.all(
          cacheNames.map((name) => {
            if (IS_DEV_PREVIEW_HOST) {
              return caches.delete(name);
            }
            // Toujours conserver CACHE_NAME + SHELL_BACKUP_CACHE (garantie hors-ligne 100 %)
            if (name !== CACHE_NAME && name !== SHELL_BACKUP_CACHE) {
              return caches.delete(name);
            }
            return Promise.resolve();
          })
        )
      )
    ]).then(() => {
      // Pré-chauffer silencieusement tous les chunks de menus UI sans bloquer l'activation
      if (!IS_DEV_PREVIEW_HOST) {
        warmSecondaryAssets().catch(() => {});
      }
    })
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
  // Stratégie :
  // - Ouverture instantanée (<15 ms) depuis le cache disque vérifié (jamais de blocage hors connexion)
  // - Revalidation silencieuse en arrière-plan quand en ligne + sauvegarde atomique dans SHELL_BACKUP_CACHE
  // - Hors connexion : renvoie TOUJOURS l'application en cache (CACHE_NAME -> caches globaux -> SHELL_BACKUP_CACHE)
  //   sans JAMAIS bloquer l'utilisateur avec un écran bleu « Hors connexion » !
  if (request.mode === 'navigate') {
    const forceNetworkFresh = url.searchParams.has('_sc_r');
    const isOfflineNow = typeof self.navigator !== 'undefined' && self.navigator.onLine === false;
    event.respondWith(
      (async () => {
        const findAnyCachedShell = async () => {
          try {
            const activeCache = await caches.open(CACHE_NAME);
            const activeHit = await activeCache.match('/', { ignoreSearch: true });
            if (activeHit && isValidAssetResponse('/', activeHit)) {
              return await cleanResponse(activeHit);
            }
          } catch {}
          try {
            const anyHit =
              (await caches.match('/', { ignoreSearch: true })) ||
              (await caches.match(request, { ignoreSearch: true }));
            if (anyHit && isValidAssetResponse('/', anyHit)) {
              return await cleanResponse(anyHit);
            }
          } catch {}
          try {
            const backup = await caches.open(SHELL_BACKUP_CACHE);
            const backupHit = await backup.match('/', { ignoreSearch: true });
            if (backupHit && isValidAssetResponse('/', backupHit)) {
              return await cleanResponse(backupHit);
            }
          } catch {}
          return null;
        };

        // 1. Hors connexion avéré : entrer IMMÉDIATEMENT dans l'application en cache (0 ms, zéro écran bloquant)
        if (isOfflineNow) {
          const offlineShell = await findAnyCachedShell();
          if (offlineShell) return offlineShell;
        }

        // 2. Navigation normale : shell instantané depuis le cache actif si tous ses assets cœur sont en cache
        if (!forceNetworkFresh) {
          try {
            const cache = await caches.open(CACHE_NAME);
            const cachedHtml = await cache.match('/');
            if (cachedHtml && isValidAssetResponse('/', cachedHtml)) {
              const safeCached = await cleanResponse(cachedHtml);
              const htmlText = await safeCached.clone().text();
              const assetsOk = await hasHtmlAssetsCached(cache, htmlText);
              if (assetsOk) {
                if (!isOfflineNow) {
                  event.waitUntil(revalidateShellAndAssets());
                  event.waitUntil(warmSecondaryAssets());
                }
                return safeCached;
              }
            }
          } catch {}
        }

        // 3. Récupération fraîche depuis le réseau (avec timeout court 3.5s pour ne jamais figer l'ouverture)
        try {
          const freshNavRequest = new Request(request.url, {
            method: 'GET',
            cache: 'no-cache',
            credentials: 'same-origin',
            redirect: 'follow',
          });
          const networkResponse = await fetchWithTimeout(freshNavRequest, 3500);
          const safeNetwork = await cleanResponse(networkResponse);
          if (isValidAssetResponse('/', safeNetwork)) {
            event.waitUntil(
              (async () => {
                try {
                  const cache = await caches.open(CACHE_NAME);
                  await cache.put('/', safeNetwork.clone());
                  const backup = await caches.open(SHELL_BACKUP_CACHE);
                  await backup.put('/', safeNetwork.clone());
                } catch {}
                await revalidateShellAndAssets();
                await warmSecondaryAssets();
              })()
            );
            return safeNetwork;
          }
          // Si le serveur renvoie une erreur (5xx), ouvrir l'app en cache avant d'échouer
          const fallbackCached = await findAnyCachedShell();
          if (fallbackCached) return fallbackCached;
          return safeNetwork;
        } catch {
          // Hors-ligne ou réseau lent -> entrer directement dans l'application depuis le cache !
          const cachedApp = await findAnyCachedShell();
          if (cachedApp) return cachedApp;

          // Dernier recours absolu (premier chargement jamais mis en cache sur cet appareil)
          return new Response(
            `<!doctype html>
            <html lang="fr">
              <head>
                <meta charset="utf-8">
                <meta name="viewport" content="width=device-width, initial-scale=1">
                <title>StudyCloud</title>
                <style>
                  body { margin:0; padding:24px; background:#0f1117; color:#f8fafc; font-family:system-ui,-apple-system,sans-serif; display:flex; align-items:center; justify-content:center; min-height:100vh; text-align:center; box-sizing:border-box; }
                  .card { max-width:360px; width:100%; padding:28px 24px; background:#181b24; border-radius:24px; border:1px solid #2d3342; box-shadow:0 18px 45px rgba(0,0,0,0.45); }
                  .logo { width:48px; height:48px; margin:0 auto 14px; border-radius:14px; background:linear-gradient(135deg,#f97316,#ea580c); display:flex; align-items:center; justify-content:center; font-weight:900; font-size:18px; color:#fff; }
                  h1 { font-size:18px; margin:0 0 8px; color:#ffffff; font-weight:800; }
                  p { font-size:13px; color:#94a3b8; line-height:1.5; margin:0 0 18px; }
                  button { width:100%; background:linear-gradient(90deg,#ea580c,#f97316); color:#fff; border:none; padding:12px 20px; border-radius:14px; font-weight:800; font-size:14px; cursor:pointer; }
                </style>
              </head>
              <body>
                <div class="card">
                  <div class="logo">SC</div>
                  <h1>Premier lancement requis</h1>
                  <p>Connectez-vous à Internet une seule fois pour enregistrer StudyCloud sur votre appareil. Ensuite, l'application s'ouvrira même sans connexion.</p>
                  <button onclick="window.location.reload()">Ouvrir StudyCloud</button>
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

  // B. REQUÊTES API / WORKERS EXTERNES (Network Only sans faux messages « hors connexion » !)
  // IMPORTANT : ne jamais intercepter les assets same-origin lorsque le site tourne sur *.workers.dev !
  const isSameOrigin = url.origin === self.location.origin;
  if (
    url.pathname.startsWith('/api') ||
    (!isSameOrigin && url.hostname.includes('workers.dev')) ||
    url.hostname.includes('googleapis.com') ||
    url.hostname.includes('api-worker.dkd-technologies.com')
  ) {
    event.respondWith(
      (async () => {
        try {
          return await fetch(request);
        } catch (firstErr) {
          // Si le navigateur est en ligne, tenter 1 micro-retry transparent (évite les faux « pas de connexion » sur micro-coupure Wi-Fi/4G)
          const trulyOffline = typeof self.navigator !== 'undefined' && self.navigator.onLine === false;
          if (!trulyOffline) {
            try {
              await new Promise((r) => setTimeout(r, 300));
              return await fetch(request);
            } catch {}
          }
          return new Response(
            JSON.stringify({
              success: false,
              offline: trulyOffline,
              networkError: !trulyOffline,
              error: trulyOffline
                ? 'Mode hors connexion actif.'
                : 'Le serveur est momentanément injoignable. Veuillez réessayer.',
            }),
            { headers: { 'Content-Type': 'application/json' }, status: 503 }
          );
        }
      })()
    );
    return;
  }

  // C. ASSETS IMMUTABLES HACHÉS DE L'APPLICATION (/assets/*.js, /assets/*.css, /assets/*.woff2, etc.)
  // Stratégie Cache-First stricte avec garde anti-HTML (empêche tout écran blanc ou spinner infini après déploiement)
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
              // Cloudflare SPA a renvoyé index.html pour un ancien hash JS/CSS remplacé par un nouveau déploiement !
              // Notifier immédiatement l'application pour afficher la mise à jour sans jamais rester figé sur un spinner.
              event.waitUntil(notifyClientsStaleChunk(request.url));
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
  const msgType =
    payload.type === 'OPEN_CLIPTOK'
      ? 'OPEN_CLIPTOK'
      : payload.type === 'OPEN_CREATION'
      ? 'OPEN_CREATION'
      : 'OPEN_NOTIFICATIONS';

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

// BUILD_DEPLOY_VERSION_mxpazfse
