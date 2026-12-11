import { runPythonProject } from './pythonRunner';
import { scanProjectSecurity } from './securityScanner';

export interface TerminalCommandResult {
  cmd: string;
  ok: boolean;
  stdout: string;
  stderr: string;
  updatedFiles?: Record<string, string>;
  clearConsole?: boolean;
  refreshPreview?: boolean;
}

const SUPPORTED_EXTERNAL_MODULES = new Set([
  'react',
  'react-dom',
  'react-dom/client',
  'lucide-react',
  'framer-motion',
  'motion/react',
]);

function resolveVirtualPath(specifier: string, fromPath: string, files: Record<string, string>): string | null {
  let raw = specifier.trim();
  if (raw.startsWith('@/')) raw = `src/${raw.slice(2)}`;
  const candidates: string[] = [];

  if (fromPath && raw.startsWith('.')) {
    const baseParts = fromPath.split('/').slice(0, -1);
    for (const part of raw.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') baseParts.pop();
      else baseParts.push(part);
    }
    candidates.push(baseParts.join('/'));
  }
  candidates.push(raw.replace(/^\.\//, '').replace(/^\/+/, ''));

  for (const base of candidates) {
    if (!base) continue;
    const tries = [
      base,
      `${base}.tsx`,
      `${base}.ts`,
      `${base}.jsx`,
      `${base}.js`,
      `${base}.json`,
      `${base}/index.tsx`,
      `${base}/index.ts`,
      `${base}/index.jsx`,
      `${base}/index.js`,
    ];
    for (const t of tries) {
      if (Object.prototype.hasOwnProperty.call(files, t)) return t;
    }
  }
  return null;
}

/**
 * Vérification statique rapide : valide tous les imports, JSON et modules externes
 * avant affichage afin d'attraper immédiatement tout fichier ou package manquant.
 */
export function runStaticProjectCheck(files: Record<string, string>): { ok: boolean; errors: string[]; summary: string } {
  const errors: string[] = [];
  const keys = Object.keys(files);

  if (keys.length === 0) {
    return { ok: false, errors: ['Le projet ne contient aucun fichier.'], summary: 'Projet vide' };
  }

  for (const [filePath, content] of Object.entries(files)) {
    const text = String(content || '');
    if (filePath.endsWith('.json')) {
      try {
        JSON.parse(text || '{}');
      } catch (e: any) {
        errors.push(`${filePath}: JSON invalide (${e?.message || 'erreur syntaxe'})`);
      }
      continue;
    }

    if (/\.(tsx|ts|jsx|js)$/i.test(filePath)) {
      const importRegex = /(?:import\s+(?:[\s\S]*?\s+from\s+)?|require\s*\(\s*)["']([^"']+)["']/g;
      let m: RegExpExecArray | null;
      while ((m = importRegex.exec(text)) !== null) {
        const spec = m[1];
        if (!spec || /\.css$/i.test(spec)) continue;
        if (spec.startsWith('.') || spec.startsWith('@/')) {
          const resolved = resolveVirtualPath(spec, filePath, files);
          if (!resolved) {
            errors.push(`${filePath}: module local introuvable "${spec}"`);
          }
        } else if (!SUPPORTED_EXTERNAL_MODULES.has(spec)) {
          errors.push(
            `${filePath}: dépendance externe non installée "${spec}" (utilisez uniquement react, lucide-react ou des modules locaux ./)`
          );
        }
      }
    }
  }

  if (errors.length === 0) {
    return {
      ok: true,
      errors: [],
      summary: `Vérification réussie : ${keys.length} fichier(s) valide(s), 0 erreur d'import.`,
    };
  }
  return {
    ok: false,
    errors,
    summary: `${errors.length} erreur(s) détectée(s) lors de la vérification.`,
  };
}

export async function executeStudioTerminalCommand(params: {
  rawCmd: string;
  files: Record<string, string>;
  activeFile?: string;
  onPythonStream?: (level: 'system' | 'python' | 'error', text: string) => void;
}): Promise<TerminalCommandResult> {
  const { rawCmd, files, activeFile, onPythonStream } = params;
  const cmd = rawCmd.trim();
  const parts = cmd.split(/\s+/);
  const bin = (parts[0] || '').toLowerCase();
  const arg = parts.slice(1).join(' ').trim();

  if (bin === 'clear' || bin === 'cls') {
    return { cmd, ok: true, stdout: '', stderr: '', clearConsole: true };
  }

  if (bin === 'help') {
    return {
      cmd,
      ok: true,
      stdout: [
        'Commandes disponibles :',
        '  ls                  Lister les fichiers du projet',
        '  cat <fichier>       Afficher le contenu d’un fichier',
        '  touch <fichier>     Créer un nouveau fichier',
        '  rm <fichier>        Supprimer un fichier',
        '  check / build       Vérifier la compilation et les imports',
        '  python <fichier>    Exécuter un script Python 3 (Pyodide)',
        '  audit               Analyser la sécurité du projet',
        '  run                 Relancer l’aperçu ou Python',
        '  clear               Effacer le terminal',
      ].join('\n'),
      stderr: '',
    };
  }

  if (bin === 'ls' || bin === 'tree') {
    const list = Object.keys(files).sort();
    return {
      cmd,
      ok: true,
      stdout: list.length ? list.join('\n') : '(dossier vide)',
      stderr: '',
    };
  }

  if (bin === 'cat') {
    if (!arg || files[arg] === undefined) {
      return { cmd, ok: false, stdout: '', stderr: `cat: fichier introuvable « ${arg} »` };
    }
    return { cmd, ok: true, stdout: files[arg].slice(0, 4000), stderr: '' };
  }

  if (bin === 'touch') {
    const clean = arg.replace(/^\/+/, '').replace(/\.\./g, '').trim();
    if (!clean) {
      return { cmd, ok: false, stdout: '', stderr: 'Usage : touch src/composant.tsx' };
    }
    return {
      cmd,
      ok: true,
      stdout: `Fichier créé : ${clean}`,
      stderr: '',
      updatedFiles: { ...files, [clean]: files[clean] ?? '' },
    };
  }

  if (bin === 'rm') {
    if (!arg || files[arg] === undefined) {
      return { cmd, ok: false, stdout: '', stderr: `rm: fichier introuvable « ${arg} »` };
    }
    const next = { ...files };
    delete next[arg];
    return {
      cmd,
      ok: true,
      stdout: `Fichier supprimé : ${arg}`,
      stderr: '',
      updatedFiles: next,
    };
  }

  if (bin === 'audit') {
    const findings = scanProjectSecurity(files);
    if (findings.length === 0) {
      return { cmd, ok: true, stdout: 'Audit sécurité : 0 vulnérabilité détectée.', stderr: '' };
    }
    const lines = findings.map((f) => `[${f.severity.toUpperCase()}] ${f.file}: ${f.title}`);
    return { cmd, ok: false, stdout: '', stderr: lines.join('\n') };
  }

  if (bin === 'check' || bin === 'build' || bin === 'test' || (bin === 'npm' && /build|test|check/.test(arg))) {
    const res = runStaticProjectCheck(files);
    return {
      cmd,
      ok: res.ok,
      stdout: res.ok ? res.summary : '',
      stderr: res.ok ? '' : res.errors.join('\n'),
      refreshPreview: res.ok,
    };
  }

  if (bin === 'python' || bin === 'python3') {
    const pyFiles = Object.keys(files).filter((k) => k.endsWith('.py'));
    const entry =
      (arg && files[arg] !== undefined ? arg : null) ||
      (activeFile && activeFile.endsWith('.py') ? activeFile : null) ||
      pyFiles.find((k) => k === 'main.py') ||
      pyFiles[0];

    if (!entry) {
      return { cmd, ok: false, stdout: '', stderr: 'Aucun fichier .py trouvé dans le projet.' };
    }

    return new Promise<TerminalCommandResult>((resolve) => {
      const outLines: string[] = [];
      const errLines: string[] = [];
      runPythonProject(files, entry, {
        onStatus: (m) => onPythonStream?.('system', m),
        onStdout: (line) => {
          outLines.push(line);
          onPythonStream?.('python', line);
        },
        onStderr: (line) => {
          errLines.push(line);
          onPythonStream?.('error', line);
        },
        onDone: (ok, durationMs) => {
          const footer = ok
            ? `Programme Python terminé (${durationMs} ms)`
            : `Erreur Python (${durationMs} ms)`;
          onPythonStream?.(ok ? 'system' : 'error', footer);
          resolve({
            cmd: `python ${entry}`,
            ok,
            stdout: outLines.join('\n') || (ok ? footer : ''),
            stderr: errLines.join('\n'),
          });
        },
      });
    });
  }

  if (bin === 'run' || bin === 'dev') {
    const hasWeb = Object.keys(files).some((k) => /\.(html|tsx|jsx)$/i.test(k));
    if (!hasWeb && Object.keys(files).some((k) => k.endsWith('.py'))) {
      return executeStudioTerminalCommand({
        rawCmd: 'python main.py',
        files,
        activeFile,
        onPythonStream,
      });
    }
    const res = runStaticProjectCheck(files);
    return {
      cmd,
      ok: res.ok,
      stdout: res.ok ? `Aperçu rechargé — ${res.summary}` : '',
      stderr: res.ok ? '' : res.errors.join('\n'),
      refreshPreview: true,
    };
  }

  return {
    cmd,
    ok: false,
    stdout: '',
    stderr: `Commande inconnue : « ${bin} ». Tapez help pour voir les commandes disponibles.`,
  };
}
