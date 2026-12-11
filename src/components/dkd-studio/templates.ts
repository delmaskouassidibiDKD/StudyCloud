import { StudioTemplateId } from './types';

export interface StudioTemplateDefinition {
  id: StudioTemplateId;
  label: string;
  shortLabel: string;
  description: string;
  badge: string;
  defaultFile: string;
  files: Record<string, string>;
}

export const STUDIO_TEMPLATES: StudioTemplateDefinition[] = [
  {
    id: 'web-react',
    label: 'Application Web (React + Tailwind)',
    shortLabel: 'React + Tailwind',
    description: 'Espace vierge et structuré prêt pour créer un site web ou une application interactive.',
    badge: 'Web',
    defaultFile: 'src/App.tsx',
    files: {
      'src/App.tsx': `import React from 'react';

export default function App() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-lg p-8 shadow-xs">
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
          Nouveau projet
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
          Espace de travail prêt
        </h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          Décrivez l&apos;application ou le site à créer dans le panneau Assistant, ou éditez directement <code className="px-1.5 py-0.5 bg-slate-100 rounded text-xs">src/App.tsx</code>.
        </p>
      </div>
    </div>
  );
}
`,
      'src/styles.css': `/* Feuille de styles du projet */
html {
  scroll-behavior: smooth;
}
`,
    },
  },
  {
    id: 'web-html',
    label: 'Page Web (HTML / CSS / JS)',
    shortLabel: 'HTML / CSS / JS',
    description: 'Structure classique HTML5, CSS3 et JavaScript pur.',
    badge: 'HTML',
    defaultFile: 'index.html',
    files: {
      'index.html': `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Nouveau projet Web</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  <main class="container">
    <h1>Projet HTML prêt</h1>
    <p>Modifiez <code>index.html</code>, <code>style.css</code> et <code>script.js</code>.</p>
  </main>
  <script src="script.js"></script>
</body>
</html>
`,
      'style.css': `* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #f8fafc;
  color: #0f172a;
  font-family: Inter, system-ui, -apple-system, sans-serif;
  padding: 24px;
}
.container {
  max-width: 460px;
  width: 100%;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 28px;
}
h1 { font-size: 20px; margin-bottom: 8px; }
p { font-size: 14px; color: #475569; line-height: 1.6; }
code { background: #f1f5f9; padding: 2px 5px; border-radius: 4px; font-size: 12px; }
`,
      'script.js': `console.log('Projet HTML initialisé.');
`,
    },
  },
  {
    id: 'python',
    label: 'Programme Python 3',
    shortLabel: 'Python 3',
    description: 'Exécution Python 3 réelle dans le Terminal (Pyodide WebAssembly).',
    badge: 'Python',
    defaultFile: 'main.py',
    files: {
      'main.py': `# Programme Python 3 — DKD Studio
from utils import calculer_moyenne

notes = [14.5, 16.0, 12.5, 17.0]
moyenne = calculer_moyenne(notes)
print(f"Notes   : {notes}")
print(f"Moyenne : {moyenne:.2f} / 20")
`,
      'utils.py': `def calculer_moyenne(valeurs):
    if not valeurs:
        return 0.0
    return sum(valeurs) / len(valeurs)
`,
    },
  },
  {
    id: 'dashboard',
    label: 'Tableau de bord métier',
    shortLabel: 'Dashboard',
    description: 'Structure d’application avec barre latérale, recherche et tableau de données.',
    badge: 'App',
    defaultFile: 'src/App.tsx',
    files: {
      'src/App.tsx': `import React, { useState } from 'react';
import { Search, Plus } from 'lucide-react';

interface TaskRow {
  id: number;
  name: string;
  category: string;
  status: 'En cours' | 'Terminé' | 'Planifié';
}

const INITIAL_ROWS: TaskRow[] = [
  { id: 1, name: 'Maquette page d’accueil', category: 'Interface', status: 'Terminé' },
  { id: 2, name: 'Validation base de données', category: 'Backend', status: 'En cours' },
  { id: 3, name: 'Tests sur mobile', category: 'Qualité', status: 'Planifié' },
];

export default function App() {
  const [rows, setRows] = useState<TaskRow[]>(INITIAL_ROWS);
  const [query, setQuery] = useState('');
  const [label, setLabel] = useState('');

  const filtered = rows.filter((r) => r.name.toLowerCase().includes(query.toLowerCase()));

  const addRow = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    setRows((prev) => [{ id: Date.now(), name: label.trim(), category: 'Général', status: 'Planifié' }, ...prev]);
    setLabel('');
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 p-6">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Suivi de projet</h1>
            <p className="text-xs text-slate-500">{rows.length} éléments enregistrés</p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrer..."
              className="w-full bg-white border border-slate-300 rounded-md pl-9 pr-3 py-1.5 text-sm focus:border-indigo-600 focus:outline-none"
            />
          </div>
        </div>

        <form onSubmit={addRow} className="flex gap-2">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Nouvelle tâche..."
            className="flex-1 bg-white border border-slate-300 rounded-md px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-md text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Ajouter
          </button>
        </form>

        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-100 text-slate-600 text-xs uppercase border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Élément</th>
                <th className="px-4 py-2.5 font-semibold">Catégorie</th>
                <th className="px-4 py-2.5 font-semibold text-right">Statut</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filtered.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-900">{row.name}</td>
                  <td className="px-4 py-3 text-slate-600 text-xs">{row.category}</td>
                  <td className="px-4 py-3 text-right">
                    <span className="inline-block px-2 py-0.5 text-xs font-medium rounded bg-slate-100 text-slate-700 border border-slate-200">
                      {row.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
`,
    },
  },
];

export function getTemplateById(id: string): StudioTemplateDefinition {
  return STUDIO_TEMPLATES.find((t) => t.id === id) || STUDIO_TEMPLATES[0];
}
