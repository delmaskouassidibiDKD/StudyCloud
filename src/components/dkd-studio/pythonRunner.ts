/**
 * ============================================================================
 * DKD STUDIO — EXÉCUTION PYTHON 3 RÉELLE DANS LE NAVIGATEUR (PYODIDE WASM)
 * ============================================================================
 * Exécute les fichiers .py du projet dans un Web Worker isolé (non-bloquant,
 * interrompable en 1 clic si boucle infinie) et renvoie stdout/stderr en direct.
 * ============================================================================
 */

export interface PythonRunCallbacks {
  onStatus?: (msg: string) => void;
  onStdout: (line: string) => void;
  onStderr: (line: string) => void;
  onDone: (ok: boolean, durationMs: number) => void;
}

const PYODIDE_WORKER_SOURCE = `
let pyodideReadyPromise = null;

async function ensurePyodide() {
  if (!pyodideReadyPromise) {
    self.postMessage({ type: 'status', text: 'Chargement du moteur Python 3 (Pyodide WebAssembly)...' });
    importScripts('https://cdn.jsdelivr.net/pyodide/v0.27.4/full/pyodide.js');
    pyodideReadyPromise = loadPyodide({
      indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.27.4/full/',
    });
  }
  return pyodideReadyPromise;
}

self.onmessage = async (event) => {
  const { files, entryFile } = event.data || {};
  const startedAt = Date.now();
  try {
    const pyodide = await ensurePyodide();

    // Préparer le répertoire virtuel /workspace avec tous les fichiers du projet
    try { pyodide.FS.mkdir('/workspace'); } catch (e) {}

    for (const [rawPath, content] of Object.entries(files || {})) {
      const cleanPath = String(rawPath).replace(/^\\/+/, '').replace(/\\.\\./g, '');
      if (!cleanPath) continue;
      const parts = cleanPath.split('/');
      let cur = '/workspace';
      for (let i = 0; i < parts.length - 1; i++) {
        cur += '/' + parts[i];
        try { pyodide.FS.mkdir(cur); } catch (e) {}
      }
      pyodide.FS.writeFile('/workspace/' + cleanPath, String(content ?? ''), { encoding: 'utf8' });
    }

    pyodide.setStdout({
      batched: (msg) => self.postMessage({ type: 'stdout', text: String(msg) }),
    });
    pyodide.setStderr({
      batched: (msg) => self.postMessage({ type: 'stderr', text: String(msg) }),
    });

    const target = String(entryFile || 'main.py').replace(/^\\/+/, '');
    self.postMessage({ type: 'status', text: 'Exécution de python ' + target + '...' });

    await pyodide.runPythonAsync(\`
import os, sys, runpy
os.chdir('/workspace')
if '/workspace' not in sys.path:
    sys.path.insert(0, '/workspace')
# Invalider les caches d'imports locaux entre deux exécutions
for mod_name in list(sys.modules.keys()):
    mod = sys.modules.get(mod_name)
    mod_file = getattr(mod, '__file__', '') or ''
    if mod_file.startswith('/workspace'):
        del sys.modules[mod_name]
runpy.run_path('/workspace/\${target.replace(/'/g, "\\\\'")}', run_name='__main__')
\`);

    self.postMessage({ type: 'done', ok: true, durationMs: Date.now() - startedAt });
  } catch (err) {
    self.postMessage({ type: 'stderr', text: String(err && err.message ? err.message : err) });
    self.postMessage({ type: 'done', ok: false, durationMs: Date.now() - startedAt });
  }
};
`;

let sharedWorker: Worker | null = null;
let sharedWorkerUrl: string | null = null;
let activeTimer: ReturnType<typeof setTimeout> | null = null;

function ensureWorker(): Worker {
  if (!sharedWorker) {
    const blob = new Blob([PYODIDE_WORKER_SOURCE], { type: 'application/javascript' });
    sharedWorkerUrl = URL.createObjectURL(blob);
    sharedWorker = new Worker(sharedWorkerUrl);
  }
  return sharedWorker;
}

export function stopPythonExecution(): void {
  if (activeTimer) {
    clearTimeout(activeTimer);
    activeTimer = null;
  }
  if (sharedWorker) {
    sharedWorker.terminate();
    sharedWorker = null;
  }
  if (sharedWorkerUrl) {
    URL.revokeObjectURL(sharedWorkerUrl);
    sharedWorkerUrl = null;
  }
}

export function runPythonProject(
  files: Record<string, string>,
  entryFile: string,
  callbacks: PythonRunCallbacks,
  timeoutMs: number = 30_000
): void {
  const worker = ensureWorker();

  if (activeTimer) {
    clearTimeout(activeTimer);
    activeTimer = null;
  }

  activeTimer = setTimeout(() => {
    stopPythonExecution();
    callbacks.onStderr(`Temps maximal dépassé (${Math.round(timeoutMs / 1000)}s). Exécution interrompue.`);
    callbacks.onDone(false, timeoutMs);
  }, timeoutMs);

  worker.onmessage = (event) => {
    const data = event.data || {};
    if (data.type === 'status') {
      callbacks.onStatus?.(String(data.text || ''));
    } else if (data.type === 'stdout') {
      callbacks.onStdout(String(data.text || ''));
    } else if (data.type === 'stderr') {
      callbacks.onStderr(String(data.text || ''));
    } else if (data.type === 'done') {
      if (activeTimer) {
        clearTimeout(activeTimer);
        activeTimer = null;
      }
      callbacks.onDone(Boolean(data.ok), Number(data.durationMs || 0));
    }
  };

  worker.onerror = (err) => {
    if (activeTimer) {
      clearTimeout(activeTimer);
      activeTimer = null;
    }
    callbacks.onStderr(err.message || 'Erreur Worker Python');
    callbacks.onDone(false, 0);
  };

  worker.postMessage({ files, entryFile });
}
