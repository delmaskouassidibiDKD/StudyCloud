import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {
  mergeSyncedFiles,
  isSnapshotSafeForRollback,
  shouldSkipDestructiveSave,
  filterValidStudioFiles,
} from '../src/components/dkd-studio/fileSyncGuard';
import { bundleProjectToHtml } from '../src/components/dkd-studio/previewBundler';

function buildSample28FileProject(): Record<string, string> {
  const files: Record<string, string> = {
    'package.json': JSON.stringify({
      name: 'alibaba-clone',
      dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1', 'lucide-react': '^0.469.0' },
      devDependencies: { vite: '^6.0.0' },
    }),
    'index.html': '<!DOCTYPE html><html><body><div id="root"></div></body></html>',
    'vite.config.ts': 'export default {};',
    'tsconfig.json': '{}',
    'DESIGN.md': '# Marketplace Alibaba',
    'src/main.tsx': 'import App from "./App"; export default App;',
    'src/App.tsx': 'import React from "react"; export default function App() { return <div>V1</div>; }',
    'src/index.css': '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n@layer base { :root { --brand-primary: #FF4801; } }',
    'src/lib/cn.ts': 'export const cn = (...a: string[]) => a.filter(Boolean).join(" ");',
    'src/components/ui/index.ts': 'export * from "./Button";',
    'src/components/ui/Button.tsx': 'export const Button = () => null;',
    'src/components/ui/MagicEffects.tsx': 'export const MagicCard = () => null;',
    'src/components/ui/Motion.tsx': 'export const FadeIn = () => null;',
    'src/data/mockData.ts': 'export const products = [{ id: 1, name: "Phone" }];',
  };
  for (let i = 1; i <= 14; i++) {
    files[`src/components/Section${i}.tsx`] = `export const Section${i} = () => null;`;
  }
  return files;
}

test('fileSyncGuard: ne perd JAMAIS 28 fichiers quand le conteneur redémarre et ne renvoie que 2 fichiers', () => {
  const current28 = buildSample28FileProject();
  assert.equal(Object.keys(current28).length, 28);

  const partialContainerSnapshot = {
    'src/App.tsx': 'export default function App() { return <div>V2 Updated</div>; }',
    'src/index.css': '@tailwind base; :root { --brand-primary: #FF6A00; }',
  };

  const merged = mergeSyncedFiles(current28, partialContainerSnapshot);
  assert.equal(Object.keys(merged).length, 28, 'Tous les 28 fichiers doivent être préservés');
  assert.ok(merged['package.json'], 'package.json doit survivre');
  assert.ok(merged['src/components/ui/MagicEffects.tsx'], 'MagicEffects.tsx doit survivre');
  assert.ok(merged['src/App.tsx'].includes('V2 Updated'), 'Le contenu mis à jour de src/App.tsx doit être appliqué');
  assert.ok(merged['src/index.css'].includes('#FF6A00'), 'Le contenu mis à jour de src/index.css doit être appliqué');
});

test('fileSyncGuard: un snapshot vide {} ne peut JAMAIS effacer un projet existant', () => {
  const current28 = buildSample28FileProject();
  const merged = mergeSyncedFiles(current28, {});
  assert.equal(Object.keys(merged).length, 28);
  assert.equal(shouldSkipDestructiveSave(28, {}), true);
  assert.equal(shouldSkipDestructiveSave(0, {}), false);
});

test('fileSyncGuard: respecte uniquement les suppressions explicites et filtre package-lock.json', () => {
  const current = {
    ...buildSample28FileProject(),
    'package-lock.json': '{"lockfileVersion":3}',
    'src/obsolete.ts': 'export const old = 1;',
  };
  const filtered = filterValidStudioFiles(current);
  assert.equal(filtered['package-lock.json'], undefined, 'package-lock.json doit être filtré');

  const merged = mergeSyncedFiles(filtered, { 'src/App.tsx': '// v3' }, {
    deletedPaths: ['src/obsolete.ts'],
  });
  assert.equal(merged['src/obsolete.ts'], undefined, 'Le fichier explicitement supprimé doit disparaître');
  assert.ok(merged['src/components/ui/Motion.tsx'], 'Les autres fichiers restent intacts');
});

test('fileSyncGuard: "Restaurer avant" refuse un snapshot vide pour éviter le bug 0 fichier', () => {
  assert.equal(isSnapshotSafeForRollback({}), false);
  assert.equal(isSnapshotSafeForRollback(null), false);
  assert.equal(isSnapshotSafeForRollback({ 'src/App.tsx': 'export default () => null;' }), true);
});

test('previewBundler: épingle Babel 7.26.10 avec secours jsDelivr, supporte Tailwind @layer et génère un JS valide', () => {
  const files = {
    'src/App.tsx': `import React from 'react';
import { ShoppingBag } from 'lucide-react';
import './index.css';
export default function App() {
  return <main className="p-6"><ShoppingBag /><h1>Boutique</h1></main>;
}`,
    'src/index.css': `@tailwind base;
@tailwind components;
@tailwind utilities;
@layer base {
  :root { --brand-primary: #FF4801; }
}`,
  };

  const html = bundleProjectToHtml({
    files,
    projectName: 'Boutique Alibaba',
    includeConsoleBridge: true,
  });

  assert.ok(
    html.includes('https://unpkg.com/@babel/standalone@7.26.10/babel.min.js'),
    'Doit épingler Babel 7.26.10 (jamais @babel/standalone non épinglé)'
  );
  assert.ok(
    html.includes('https://cdn.jsdelivr.net/npm/@babel/standalone@7.26.10/babel.min.js'),
    'Doit fournir un CDN de secours jsDelivr'
  );
  assert.ok(
    html.includes('<style type="text/tailwindcss">'),
    'Doit utiliser text/tailwindcss quand @tailwind/@layer est présent'
  );

  // Extraire le dernier bloc <script> (runtime bundler) et vérifier sa syntaxe JS
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(scripts.length >= 1, 'Le script runtime doit exister');
  const runtimeScript = scripts[scripts.length - 1];
  assert.doesNotThrow(() => new Function(runtimeScript), 'Le script du bundler ne doit contenir aucune erreur de syntaxe');

  // Exécuter réellement le script avec un mock Babel 8 pour prouver que .allExtensions et .isTSX ne sont JAMAIS passés à Babel 8 !
  const babelCalls: Array<{ filename: string; opts: any }> = [];
  const createMockEnv = (babelVersion: string) => {
    const rendered: any[] = [];
    const sandbox: any = {
      console,
      setTimeout,
      clearTimeout,
      document: {
        getElementById: () => ({ innerHTML: '' }),
      },
      window: {
        React: {
          Component: class {},
          createElement: (...args: any[]) => ({ args }),
          forwardRef: (fn: any) => fn,
        },
        ReactDOM: {
          createRoot: () => ({ render: (node: any) => rendered.push(node) }),
        },
        Babel: {
          version: babelVersion,
          transform: (_code: string, opts: any) => {
            babelCalls.push({ filename: opts.filename, opts });
            const tsPreset = opts.presets.find((p: any) => Array.isArray(p) && p[0] === 'typescript');
            if (babelVersion.startsWith('8.')) {
              if (tsPreset?.[1]?.allExtensions || tsPreset?.[1]?.isTSX !== undefined) {
                throw new Error('@babel/preset-typescript: The .allExtensions and .isTSX options have been removed.');
              }
            }
            return { code: 'exports.default = function App() { return React.createElement("div", null, "OK"); };' };
          },
        },
        lucide: { icons: {} },
      },
    };
    sandbox.React = sandbox.window.React;
    sandbox.ReactDOM = sandbox.window.ReactDOM;
    vm.runInNewContext(runtimeScript, sandbox);
    return { rendered };
  };

  // Test sous Babel 8.0.0 (cause exacte de la capture d'écran #3)
  babelCalls.length = 0;
  const resV8 = createMockEnv('8.0.0');
  assert.equal(babelCalls.length, 1, 'Babel 8 doit compiler src/App.tsx');
  assert.equal(resV8.rendered.length, 1, 'Le composant React doit être monté sans erreur sous Babel 8');

  // Test sous Babel 7.26.10
  babelCalls.length = 0;
  const resV7 = createMockEnv('7.26.10');
  assert.equal(babelCalls.length, 1, 'Babel 7 doit compiler src/App.tsx');
  assert.equal(resV7.rendered.length, 1, 'Le composant React doit être monté sans erreur sous Babel 7');
});

test('security PoC: verifyPreviewToken rejette tout jeton forgé, expiré, cross-project ou cross-user', async () => {
  const { createPreviewToken, verifyPreviewToken, constantTimeEqual } = await import('../dkd-studio-sandbox/src/auth');
  const mockEnv: any = { PREVIEW_SIGNING_SECRET: 'test-ephemeral-secret-for-unit-tests-only-987654321' };

  const validToken = await createPreviewToken(mockEnv, 'proj_alpha', 'user_alice');
  const ok = await verifyPreviewToken(mockEnv, 'proj_alpha', validToken);
  assert.equal(ok.valid, true, 'Un jeton HMAC authentique doit être accepté');
  assert.equal(ok.userId, 'user_alice', 'Le userId authentifié doit être extrait du jeton');

  // Ancien vecteur d'attaque CRITIQUE : jeton forgé "9999999999.anything"
  const forged2Part = await verifyPreviewToken(mockEnv, 'proj_alpha', '9999999999.forgedsig');
  assert.equal(forged2Part.valid, false, 'Un jeton forgé à 2 segments doit être rejeté');

  const forged3Part = await verifyPreviewToken(mockEnv, 'proj_alpha', '9999999999.dXNlcl9hbGljZQ.forgedsig');
  assert.equal(forged3Part.valid, false, 'Un jeton avec fausse signature HMAC doit être rejeté');

  // Cross-project replay attack : jeton de proj_alpha rejoué sur proj_beta
  const crossProject = await verifyPreviewToken(mockEnv, 'proj_beta', validToken);
  assert.equal(crossProject.valid, false, 'Un jeton ne doit jamais fonctionner sur un autre projet');

  // Cross-user mismatch
  const crossUser = await verifyPreviewToken(mockEnv, 'proj_alpha', validToken, 'user_bob');
  assert.equal(crossUser.valid, false, 'Un jeton ne doit jamais valider un autre utilisateur');

  // Constant-time compare
  assert.equal(constantTimeEqual('abc123', 'abc123'), true);
  assert.equal(constantTimeEqual('abc123', 'abc124'), false);
  assert.equal(constantTimeEqual('abc', 'abcdef'), false);
});

test('storageStore: cloisonnement strict des clés R2 par utilisateur et projet (anti path-traversal)', async () => {
  const { buildUserWorkspaceR2Keys } = await import('../dkd-studio-sandbox/src/storageStore');
  const keys = buildUserWorkspaceR2Keys('user_123/../../admin', 'proj_456/../other');
  assert.ok(keys.workspaceKey.startsWith('dkd-studio-workspaces/'), 'Doit rester dans le préfixe workspaces');
  assert.ok(!keys.workspaceKey.includes('..'), 'Ne doit jamais contenir de traversée de dossier');
  assert.ok(keys.workspaceKey.endsWith('/files.json'));
  assert.ok(keys.chatKey.endsWith('/chat.json'));
  assert.ok(keys.plannerKey.endsWith('/planner.html'));
  assert.ok(keys.binariesPrefix.endsWith('/binaries/'));
});

test('storageStore: un projet > 2,5 Mo est intégralement préservé sans troncature et comptabilisé', async () => {
  const bigFiles: Record<string, string> = {};
  const chunk = 'x'.repeat(260_000); // 260 Ko par fichier
  for (let i = 1; i <= 11; i++) {
    bigFiles[`src/data/catalog_${i}.ts`] = `export const data${i} = "${chunk}";`;
  }
  const totalBytes = new TextEncoder().encode(JSON.stringify(bigFiles)).byteLength;
  assert.ok(totalBytes > 2_500_000, 'Le jeu de test doit dépasser 2,5 Mo (> limite D1 1 Mo)');

  const merged = mergeSyncedFiles(bigFiles, { 'src/App.tsx': 'export default () => null;' });
  assert.equal(Object.keys(merged).length, 12, 'Les 11 gros fichiers + App.tsx doivent tous survivre sans troncature');
  assert.equal(merged['src/data/catalog_11.ts'].length, bigFiles['src/data/catalog_11.ts'].length);
});

test('computeDkdStudioStorageUsage: comptabilise 100 % des octets R2 (projets, chats IA, sites publiés) et D1', async () => {
  const { computeDkdStudioStorageUsage } = await import('../worker/src/dkdStudioRoutes');
  const mockDb = {
    prepare: (sql: string) => ({
      bind: () => ({
        first: async () => {
          if (sql.includes('FROM dkd_studio_projects')) {
            return { cnt: 2, r2Bytes: 3_200_000, chatBytes: 420_000, filesCount: 44, d1TextBytes: 1200 };
          }
          if (sql.includes('FROM dkd_studio_published_sites')) {
            return { cnt: 1, r2Bytes: 850_000, d1TextBytes: 200 };
          }
          if (sql.includes('FROM dkd_studio_agent_jobs')) {
            return { cnt: 3, d1TextBytes: 18_500 };
          }
          return null;
        },
      }),
    }),
  };
  const mockBucket = {
    list: async ({ prefix }: { prefix: string }) => {
      if (prefix.includes('dkd-studio-workspaces/')) {
        return {
          truncated: false,
          objects: [
            { key: `${prefix}p1/files.json`, size: 2_500_000 },
            { key: `${prefix}p1/chat.json`, size: 420_000 },
            { key: `${prefix}p1/binaries/public/images/hero.jpg`, size: 580_000 },
          ],
        };
      }
      if (prefix.includes('dkd-studio-sites/')) {
        return {
          truncated: false,
          objects: [{ key: `${prefix}mon-site/index.html`, size: 850_000 }],
        };
      }
      return { truncated: false, objects: [] };
    },
  };

  const usage = await computeDkdStudioStorageUsage(mockDb, 'user_delmas', { BUCKET: mockBucket });
  assert.equal(usage.projectsCount, 2);
  assert.equal(usage.publishedSitesCount, 1);
  assert.equal(usage.agentJobsCount, 3);
  assert.equal(usage.workspacesR2Bytes, 3_500_000, 'Doit prendre la mesure R2 réelle incluant binaires + chats');
  assert.equal(usage.publishedSitesR2Bytes, 850_000);
  assert.equal(usage.r2Bytes, 4_350_000);
  assert.equal(usage.chatBytes, 420_000);
  assert.equal(usage.d1RowsCount, 6);
  assert.ok(usage.d1EstimatedBytes > 19_900, 'Doit inclure les lignes D1 projets + sites + agent jobs');
  assert.equal(usage.totalBytes, usage.r2Bytes + usage.d1EstimatedBytes);
});

