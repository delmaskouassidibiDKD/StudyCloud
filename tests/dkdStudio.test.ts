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
