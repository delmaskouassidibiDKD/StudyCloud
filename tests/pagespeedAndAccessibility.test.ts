import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import edgeWorker from '../worker-edge';

const ROOT = path.resolve(process.cwd());
const readText = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('index.html: mobile zoom is enabled (no maximum-scale/minimum-scale/user-scalable=no) and pinch blockers removed', () => {
  const html = readText('index.html');
  const viewportMatch = html.match(/<meta\s+name="viewport"\s+content="([^"]+)"/i);
  assert.ok(viewportMatch, 'viewport meta tag must exist');
  const content = viewportMatch[1].toLowerCase();
  assert.ok(content.includes('width=device-width'), 'viewport must include width=device-width');
  assert.ok(content.includes('initial-scale=1.0'), 'viewport must include initial-scale=1.0');
  assert.equal(content.includes('maximum-scale'), false, 'viewport must NOT lock maximum-scale');
  assert.equal(content.includes('minimum-scale'), false, 'viewport must NOT lock minimum-scale');
  assert.equal(content.includes('user-scalable=no'), false, 'viewport must NOT disable user-scalable');
  assert.equal(html.includes('gesturestart'), false, 'iOS pinch-zoom blocker must be removed');
});

test('index.html: removes unused cliptok preconnect and defers Google Translate on demand', () => {
  const html = readText('index.html');
  assert.equal(
    html.includes('rel="preconnect" href="https://cliptok.dkd-technologies.com"'),
    false,
    'unused cliptok preconnect must be removed'
  );
  assert.ok(
    html.includes('window.__loadStudyCloudGoogleTranslate'),
    'Google Translate must expose an on-demand loader'
  );
  assert.equal(
    html.includes('setTimeout(loadGoogleTranslate, 1200)'),
    false,
    'Google Translate must not unconditionally auto-load after 1200ms on French default visits'
  );
});

test('src/index.css: avoids non-composited background-color transition on html/body', () => {
  const css = readText('src/index.css');
  const htmlBodyBlock = css.match(/html,\s*body\s*\{[\s\S]*?\}/);
  assert.ok(htmlBodyBlock, 'html, body rule should exist');
  assert.equal(
    /transition\s*:[^;]*background-color/i.test(htmlBodyBlock[0]),
    false,
    'html, body must not animate background-color directly'
  );
});

test('AuthPage.tsx: WCAG AA contrast and >= 44x44px password visibility touch target', () => {
  const auth = readText('src/components/auth/AuthPage.tsx');
  assert.ok(auth.includes('min-w-11 min-h-11'), 'password toggle button must be at least 44x44px (min-w-11 min-h-11)');
  assert.ok(
    auth.includes("aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}"),
    'password toggle button must keep accessible aria-label'
  );
  assert.ok(auth.includes('bg-[#C2410C]'), 'primary submit button must use WCAG AA orange (#C2410C >= 4.5:1)');
  assert.equal(auth.includes('bg-[#EA580C]'), false, 'low-contrast #EA580C button must be replaced');
  assert.equal(auth.includes('text-white/40'), false, 'low-contrast text-white/40 must be removed from AuthPage');
  assert.equal(auth.includes('text-white/45'), false, 'low-contrast text-white/45 must be removed from AuthPage');
  assert.equal(auth.includes('placeholder-white/40'), false, 'low-contrast placeholder-white/40 must be removed from AuthPage');
});

test('Code splitting: main.tsx routes via RootEntry and defers heavy modules (App, KaTeX, PDF.js, AI generators)', () => {
  const mainTsx = readText('src/main.tsx');
  const rootEntry = readText('src/RootEntry.tsx');
  const mediaPreview = readText('src/services/mediaPreviewService.ts');
  const apiTs = readText('src/services/api.ts');

  assert.ok(mainTsx.includes("from './RootEntry'"), 'main.tsx must boot through RootEntry');
  assert.equal(mainTsx.includes("import App from './App'"), false, 'main.tsx must NOT statically import App');
  assert.equal(mainTsx.includes("katex/dist/katex.min.css"), false, 'main.tsx must NOT eagerly load katex.min.css');
  assert.ok(rootEntry.includes("import('./AuthenticatedAppShell')"), 'RootEntry must lazy-load AuthenticatedAppShell');
  assert.equal(
    /^\s*import\s+\*\s+as\s+pdfjsLib\s+from\s+['"]pdfjs-dist['"]/m.test(mediaPreview),
    false,
    'mediaPreviewService must lazy-load pdfjs-dist'
  );
  assert.equal(
    /^\s*import\s+\{\s*parseOrBuildAiCreation\s*\}\s+from\s+['"]\.\/aiCreationGenerator['"]/m.test(apiTs),
    false,
    'api.ts must lazy-load aiCreationGenerator'
  );
});

test('Security headers & Agentic Browsing: public/_headers, public/llms.txt, wrangler.jsonc, worker-edge.ts', async () => {
  const headers = readText('public/_headers');
  assert.ok(headers.includes("object-src 'none'"), 'CSP must include object-src none');
  assert.ok(headers.includes("script-src 'self'"), 'CSP must include script-src');
  assert.ok(headers.includes('https://cse.google.com'), 'CSP script-src must allow Google CSE');
  assert.ok(headers.includes('https://js.paystack.co'), 'CSP script-src must allow Paystack');
  assert.ok(headers.includes('/llms.txt'), '_headers must configure /llms.txt');

  const llms = readText('public/llms.txt');
  assert.ok(llms.startsWith('# StudyCloud'), 'public/llms.txt must start with H1 StudyCloud heading');
  assert.ok(llms.includes('https://studycloud.dkd-technologies.com/'), 'public/llms.txt must link to production URL');

  const wrangler = JSON.parse(readText('wrangler.jsonc'));
  assert.equal(wrangler.main, './worker-edge.ts');
  assert.deepEqual(wrangler.assets?.run_worker_first, ['/.well-known/*']);

  // Simulate SPA fallback returning HTML for missing /.well-known/ard.json -> must return 404 text/plain
  const spaHtmlEnv = {
    ASSETS: {
      async fetch() {
        return new Response('<!doctype html><html></html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      },
    },
  };
  const missingArd = await edgeWorker.fetch(
    new Request('https://studycloud.dkd-technologies.com/.well-known/ard.json'),
    spaHtmlEnv
  );
  assert.equal(missingArd.status, 404);
  assert.ok((missingArd.headers.get('content-type') || '').includes('text/plain'));

  // Simulate a real JSON asset existing under /.well-known/assetlinks.json -> must pass through 200 JSON
  const realAssetEnv = {
    ASSETS: {
      async fetch() {
        return new Response('[{"relation":["delegate_permission/common.handle_all_urls"]}]', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      },
    },
  };
  const assetLinks = await edgeWorker.fetch(
    new Request('https://studycloud.dkd-technologies.com/.well-known/assetlinks.json'),
    realAssetEnv
  );
  assert.equal(assetLinks.status, 200);
  assert.ok((assetLinks.headers.get('content-type') || '').includes('application/json'));
});
