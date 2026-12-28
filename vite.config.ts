import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';
import { defineConfig } from 'vite';

function swVersionPlugin(currentBuildId: string) {
  const mermaidDistSrc = path.resolve(__dirname, 'node_modules/mermaid/dist/mermaid.min.js');
  return {
    name: 'sw-version-plugin',
    configureServer(server: any) {
      server.middlewares.use('/vendor/mermaid.min.js', (_req: any, res: any, next: any) => {
        if (fs.existsSync(mermaidDistSrc)) {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'public, max-age=3600');
          fs.createReadStream(mermaidDistSrc).pipe(res);
          return;
        }
        next();
      });
    },
    closeBundle() {
      // 0. Copier le moteur pré-compilé officiel Mermaid vers dist/vendor/mermaid.min.js (chargé à la demande, 100 % same-origin)
      const distDir = path.resolve(__dirname, 'dist');
      if (!fs.existsSync(distDir)) return;
      try {
        if (fs.existsSync(mermaidDistSrc)) {
          const vendorDir = path.resolve(distDir, 'vendor');
          if (!fs.existsSync(vendorDir)) fs.mkdirSync(vendorDir, { recursive: true });
          fs.copyFileSync(mermaidDistSrc, path.resolve(vendorDir, 'mermaid.min.js'));
        }
      } catch (err) {
        console.warn('[Mermaid] Copie vendor/mermaid.min.js ignorée:', err);
      }

      // 1. Extraire automatiquement les assets critiques (JS/CSS/polices) de dist/index.html
      // pour que le Service Worker les pré-cache DÈS l'installation -> ouverture 100 % hors-ligne garantie !
      const indexHtmlPath = path.resolve(distDir, 'index.html');
      const precacheBundleAssets = new Set<string>();

      if (fs.existsSync(indexHtmlPath)) {
        const html = fs.readFileSync(indexHtmlPath, 'utf-8');
        const assetRegex = /(?:src|href)=["'](\/assets\/[^"']+)["']/g;
        let match: RegExpExecArray | null;
        while ((match = assetRegex.exec(html)) !== null) {
          precacheBundleAssets.add(match[1]);
        }
      }

      // Inclure aussi les chunks critiques core dans dist/assets (index-*.js, vendor-react-*.js, vendor-icons-*.js, index-*.css)
      // ET lister tous les autres chunks UI menus dans BUILD_SECONDARY_ASSETS pour pré-cache silencieux hors-ligne (ouverture 0 ms) !
      const secondaryBundleAssets = new Set<string>();
      const assetsDir = path.resolve(distDir, 'assets');
      if (fs.existsSync(assetsDir)) {
        try {
          for (const file of fs.readdirSync(assetsDir)) {
            if (
              /^index-.*\.(js|css)$/.test(file) ||
              /^vendor-react-.*\.js$/.test(file) ||
              /^vendor-icons-.*\.js$/.test(file) ||
              /^RightMenu-.*\.css$/.test(file)
            ) {
              precacheBundleAssets.add(`/assets/${file}`);
            } else if (/\.(js|css)$/.test(file)) {
              const fullPath = path.join(assetsDir, file);
              const sizeBytes = fs.statSync(fullPath).size;
              // Ne PAS pré-cacher en arrière-plan sur mobile les gros moteurs à la demande (CodeMirror, xterm, Agents SDK, Silero VAD, PDF, Office, Math, Charts, Diagrams, Mermaid)
              const isHeavyOnDemandVendor = /^vendor-(?:codemirror|xterm|agents|vad|pdf|office|math|charts|diagrams|mermaid)-/.test(file);
              if (!isHeavyOnDemandVendor && sizeBytes < 650 * 1024 && !precacheBundleAssets.has(`/assets/${file}`)) {
                secondaryBundleAssets.add(`/assets/${file}`);
              }
            }
          }
        } catch {}
      }

      // 2. Mettre à jour dist/sw.js avec le numéro de version ET la liste exacte des assets à pré-cacher
      const swDistPath = path.resolve(distDir, 'sw.js');
      if (fs.existsSync(swDistPath)) {
        let content = fs.readFileSync(swDistPath, 'utf-8');
        content = content.replace(
          /const CACHE_NAME = 'studycloud-pwa-[^']*';/,
          `const CACHE_NAME = 'studycloud-pwa-v${currentBuildId}';`
        );
        const injectedAssetsJson = JSON.stringify(Array.from(precacheBundleAssets));
        content = content.replace(
          /const BUILD_APP_ASSETS = \[[^\]]*\];/,
          `const BUILD_APP_ASSETS = ${injectedAssetsJson};`
        );
        const injectedSecondaryJson = JSON.stringify(Array.from(secondaryBundleAssets));
        content = content.replace(
          /const BUILD_SECONDARY_ASSETS = \[[^\]]*\];/,
          `const BUILD_SECONDARY_ASSETS = ${injectedSecondaryJson};`
        );
        content += `\n// BUILD_DEPLOY_VERSION_${currentBuildId}\n`;
        for (let attempt = 0; attempt < 5; attempt++) {
          try {
            try { if (fs.existsSync(swDistPath)) fs.unlinkSync(swDistPath); } catch {}
            fs.writeFileSync(swDistPath, content);
            break;
          } catch (swErr) {
            if (attempt === 4) throw swErr;
            const until = Date.now() + 250;
            while (Date.now() < until) {}
          }
        }
        console.log(
          `[PWA] dist/sw.js versionné : v${currentBuildId} (${precacheBundleAssets.size} assets cœur + ${secondaryBundleAssets.size} menus pré-cachés pour le hors-ligne)`
        );
      }

      // 3. Générer dist/version.json pour détection universelle 100% appareils / comptes
      const versionDistPath = path.resolve(distDir, 'version.json');
      try {
        fs.writeFileSync(versionDistPath, JSON.stringify({
          buildId: currentBuildId,
          timestamp: Date.now(),
          version: '1.0.0'
        }, null, 2));
        console.log(`[PWA] dist/version.json généré : buildId = ${currentBuildId}`);
      } catch (err) {
        console.warn(`[PWA] Avertissement écriture dist/version.json :`, err);
      }

      // 4. Également dans public/version.json
      const versionPublicPath = path.resolve(__dirname, 'public', 'version.json');
      try {
        fs.writeFileSync(versionPublicPath, JSON.stringify({
          buildId: currentBuildId,
          timestamp: Date.now(),
          version: '1.0.0'
        }, null, 2));
      } catch (e) {}
    }
  };
}

export default defineConfig(({ command }) => {
  const currentBuildId = command === 'build' ? Date.now().toString(36) : 'dev';
  return {
    define: {
      '__STUDYCLOUD_BUILD_ID__': JSON.stringify(currentBuildId),
    },
    plugins: [react(), tailwindcss(), swVersionPlugin(currentBuildId)],
    resolve: {
      dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      entries: [],
      holdUntilCrawlEnd: false,
      exclude: [
        '@ricky0123/vad-web',
        'onnxruntime-web',
        '@mintplex-labs/piper-tts-web',
      ],
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'motion/react',
        'lucide-react',
        '@tanstack/react-query',
      ],
    },
    esbuild: {
      legalComments: 'none',
    },
    build: {
      chunkSizeWarningLimit: 1000,
      outDir: 'dist',
      assetsDir: 'assets',
      sourcemap: false,
      reportCompressedSize: false,
      emptyOutDir: true,
      rollupOptions: {
        cache: false,
        maxParallelFileOps: 2,
        output: {
          manualChunks(id) {
            if (id.includes('vite/preload-helper') || id.includes('commonjsHelpers')) {
              return 'vendor-react';
            }
            if (id.includes('node_modules/pdfjs-dist') || id.includes('node_modules/pdf-lib')) {
              return 'vendor-pdf';
            }
            if (id.includes('node_modules/xlsx') || id.includes('node_modules/mammoth')) {
              return 'vendor-office';
            }
            if (
              id.includes('node_modules/@xyflow') ||
              id.includes('node_modules/@dagrejs') ||
              id.includes('node_modules/markmap-')
            ) {
              return 'vendor-diagrams';
            }
            if (
              id.includes('node_modules/mermaid') ||
              id.includes('node_modules/cytoscape') ||
              id.includes('node_modules/dagre-d3-es') ||
              id.includes('node_modules/elkjs') ||
              id.includes('node_modules/khroma') ||
              id.includes('node_modules/chevrotain') ||
              id.includes('node_modules/langium')
            ) {
              return 'vendor-mermaid';
            }
            if (id.includes('node_modules/recharts') || id.includes('node_modules/d3')) {
              return 'vendor-charts';
            }
            if (id.includes('node_modules/@fullcalendar')) {
              return 'vendor-calendar';
            }
            if (
              id.includes('node_modules/katex') ||
              id.includes('node_modules/mathjs') ||
              id.includes('node_modules/react-markdown') ||
              id.includes('node_modules/remark-') ||
              id.includes('node_modules/rehype-') ||
              id.includes('node_modules/unified') ||
              id.includes('node_modules/micromark') ||
              id.includes('node_modules/mdast-') ||
              id.includes('node_modules/hast-')
            ) {
              return 'vendor-math';
            }
            if (id.includes('node_modules/@codemirror') || id.includes('node_modules/@uiw/react-codemirror') || id.includes('node_modules/@replit/codemirror-indentation-markers') || id.includes('node_modules/@lezer')) {
              return 'vendor-codemirror';
            }
            if (id.includes('node_modules/@xterm')) {
              return 'vendor-xterm';
            }
            if (
              id.includes('node_modules/@ricky0123/vad-web/') ||
              id.includes('node_modules/onnxruntime-web/')
            ) {
              return 'vendor-vad';
            }
            if (
              id.includes('node_modules/agents/') ||
              id.includes('node_modules/@cloudflare/ai-chat/') ||
              id.includes('node_modules/partysocket/') ||
              id.includes('node_modules/@ai-sdk/') ||
              id.includes('node_modules/ai/')
            ) {
              return 'vendor-agents';
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'vendor-icons';
            }
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true'
        ? null
        : {
            ignored: [
              '**/worker/**',
              '**/dkd-studio-sandbox/**',
              '**/cloudflare-os/**',
              '**/studycloud-agent/**',
              '**/dkd-legal-worker/**',
              '**/workers agent ia/**',
              '**/dist/**',
            ],
          },
    },
  };
});
