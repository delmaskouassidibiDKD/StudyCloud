/**
 * Edge Worker minimal pour StudyCloud Static Assets.
 * Exécuté uniquement sur `/.well-known/*` (via `run_worker_first`) afin d'éviter
 * que le fallback SPA ne renvoie `index.html` (200 text/html) pour des manifestes
 * machine-readable absents tels que `/.well-known/ard.json` (Lighthouse Agentic Browsing).
 */
export default {
  async fetch(request: Request, env: { ASSETS: { fetch: (req: Request) => Promise<Response> } }): Promise<Response> {
    const url = new URL(request.url);

    // Tenter d'abord un éventuel fichier statique réel dans dist/.well-known/*
    const assetRes = await env.ASSETS.fetch(request);
    const ct = (assetRes.headers.get('content-type') || '').toLowerCase();

    // Si le fallback SPA a répondu avec du HTML sur /.well-known/*, renvoyer une vraie 404 propre
    if (url.pathname.startsWith('/.well-known/') && ct.includes('text/html')) {
      return new Response('Not Found', {
        status: 404,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=300',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    return assetRes;
  },
};
