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
    label: 'Site Web Moderne (React + Tailwind)',
    shortLabel: 'React + Tailwind',
    description: 'Interface moderne interactive avec composants React, Tailwind CSS et icônes Lucide.',
    badge: 'Recommandé',
    defaultFile: 'src/App.tsx',
    files: {
      'src/App.tsx': `import React, { useState } from 'react';
import { Sparkles, Rocket, Layers, CheckCircle2, ArrowRight, Code2, Smartphone } from 'lucide-react';

const FEATURES = [
  {
    icon: Sparkles,
    title: 'Design Moderne Instantané',
    desc: 'Composants soignés avec Tailwind CSS, typographie fluide et mise en page responsive.',
  },
  {
    icon: Smartphone,
    title: 'Mobile & Ordinateur',
    desc: 'Testez votre création sur plus de 60 écrans smartphones ou en plein écran bureau.',
  },
  {
    icon: Rocket,
    title: 'Publication en 1 Clic',
    desc: 'Mettez votre site en ligne avec un lien partageable sécurisé depuis StudyCloud.',
  },
];

export default function App() {
  const [count, setCount] = useState(0);
  const [selectedTab, setSelectedTab] = useState<'apercu' | 'stack'>('apercu');

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 selection:bg-orange-500/30">
      {/* Barre supérieure */}
      <header className="sticky top-0 z-20 border-b border-white/10 bg-slate-950/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 font-black text-white shadow-lg shadow-orange-500/25">
              D
            </div>
            <span className="text-base font-bold tracking-tight">Mon Projet DKD</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSelectedTab('apercu')}
              className={\`rounded-lg px-3 py-1.5 text-xs font-semibold transition \${
                selectedTab === 'apercu'
                  ? 'bg-white/10 text-white'
                  : 'text-slate-400 hover:text-white'
              }\`}
            >
              Aperçu
            </button>
            <button
              onClick={() => setSelectedTab('stack')}
              className={\`rounded-lg px-3 py-1.5 text-xs font-semibold transition \${
                selectedTab === 'stack'
                  ? 'bg-white/10 text-white'
                  : 'text-slate-400 hover:text-white'
              }\`}
            >
              Architecture
            </button>
          </div>
        </div>
      </header>

      {/* Section Hero */}
      <main className="mx-auto max-w-5xl px-5 py-12 sm:py-16">
        <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-slate-900 via-slate-900 to-orange-950/40 p-7 sm:p-12 shadow-2xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-orange-500/30 bg-orange-500/10 px-3.5 py-1 text-xs font-semibold text-orange-300">
            <Sparkles className="h-3.5 w-3.5" />
            Prêt à personnaliser avec Agent Delmas
          </div>
          <h1 className="mt-5 max-w-2xl text-3xl font-extrabold tracking-tight text-white sm:text-5xl leading-tight">
            Créez des sites &amp; applications qui impressionnent.
          </h1>
          <p className="mt-4 max-w-xl text-sm sm:text-base text-slate-300 leading-relaxed">
            Décrivez simplement votre idée dans le chat à gauche (portfolio, boutique, tableau de bord, application étudiante…) et regardez l'interface se transformer en direct.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              onClick={() => setCount((c) => c + 1)}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-5 py-3 text-sm font-bold text-white shadow-lg shadow-orange-500/25 transition hover:brightness-110 active:scale-95 cursor-pointer"
            >
              Tester l'interactivité ({count})
              <ArrowRight className="h-4 w-4" />
            </button>
            <span className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-xs font-medium text-slate-300">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              React + Tailwind + Lucide actifs
            </span>
          </div>
        </div>

        {/* Cartes */}
        {selectedTab === 'apercu' ? (
          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            {FEATURES.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-2xl border border-white/10 bg-slate-900/70 p-6 transition hover:border-orange-500/40"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-500/15 text-orange-400">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h2 className="mt-4 text-base font-bold text-white">{item.title}</h2>
                  <p className="mt-2 text-xs sm:text-sm text-slate-400 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mt-8 rounded-2xl border border-white/10 bg-slate-900/70 p-6">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Code2 className="h-4 w-4 text-orange-400" />
              Structure de votre espace DKD Studio
            </div>
            <ul className="mt-4 space-y-2 text-xs sm:text-sm text-slate-300">
              <li className="flex items-center gap-2"><Layers className="h-4 w-4 text-sky-400" /> <code>src/App.tsx</code> — Point d'entrée React TypeScript</li>
              <li className="flex items-center gap-2"><Layers className="h-4 w-4 text-sky-400" /> <code>src/styles.css</code> — Styles personnalisés complémentaires</li>
            </ul>
          </div>
        )}
      </main>
    </div>
  );
}
`,
      'src/styles.css': `/* Styles personnalisés complémentaires à Tailwind CSS */
html {
  scroll-behavior: smooth;
}
`,
      'README.md': `# Mon Projet DKD Studio

Créé avec **DKD Studio** (React + TypeScript + Tailwind CSS + Lucide Icons).
Demandez à **Agent Delmas** de modifier le design, ajouter des pages ou intégrer de nouvelles fonctionnalités !
`,
    },
  },
  {
    id: 'web-html',
    label: 'Page Web Classique (HTML / CSS / JS)',
    shortLabel: 'HTML / CSS / JS',
    description: 'Idéal pour apprendre le développement web pur ou créer une landing page ultra-légère.',
    badge: 'Web Pur',
    defaultFile: 'index.html',
    files: {
      'index.html': `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Mon Site Web — DKD Studio</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link rel="stylesheet" href="style.css" />
</head>
<body class="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
  <main class="max-w-lg w-full rounded-3xl border border-white/10 bg-slate-900/80 p-8 shadow-2xl text-center">
    <span class="inline-block rounded-full bg-indigo-500/15 border border-indigo-400/30 px-3 py-1 text-xs font-semibold text-indigo-300">
      HTML5 • CSS3 • JavaScript
    </span>
    <h1 class="mt-4 text-3xl font-extrabold tracking-tight text-white">Bienvenue sur votre site</h1>
    <p class="mt-3 text-sm text-slate-400 leading-relaxed">
      Modifiez <code>index.html</code>, <code>style.css</code> et <code>script.js</code> ou demandez à Agent Delmas de concevoir votre page complète.
    </p>
    <button id="actionBtn" class="mt-6 rounded-xl bg-indigo-500 hover:bg-indigo-400 px-5 py-2.5 text-sm font-bold text-white transition cursor-pointer">
      Cliquer ici (<span id="clicks">0</span>)
    </button>
  </main>
  <script src="script.js"></script>
</body>
</html>
`,
      'style.css': `body {
  font-family: 'Inter', system-ui, -apple-system, sans-serif;
}
`,
      'script.js': `let clicks = 0;
const btn = document.getElementById('actionBtn');
const counter = document.getElementById('clicks');

if (btn && counter) {
  btn.addEventListener('click', () => {
    clicks += 1;
    counter.textContent = String(clicks);
    console.log('Clic enregistré :', clicks);
  });
}
`,
    },
  },
  {
    id: 'python',
    label: 'Projet Python 3 (Exécution réelle)',
    shortLabel: 'Python 3',
    description: 'Écrivez et exécutez du vrai Python 3 directement dans votre navigateur (algorithmes, maths, analyse).',
    badge: 'Python',
    defaultFile: 'main.py',
    files: {
      'main.py': `# Projet Python 3 — DKD Studio (Exécution réelle via Pyodide)
from utils import calculer_moyenne, mention

notes = [14.5, 16.0, 12.75, 18.0, 15.25]
moy = calculer_moyenne(notes)

print("=== Rapport Étudiant StudyCloud ===")
print(f"Notes enregistrées : {notes}")
print(f"Moyenne générale   : {moy:.2f} / 20")
print(f"Mention obtenue    : {mention(moy)}")
`,
      'utils.py': `def calculer_moyenne(valeurs):
    if not valeurs:
        return 0.0
    return sum(valeurs) / len(valeurs)


def mention(moyenne):
    if moyenne >= 16:
        return "Très Bien 🏆"
    if moyenne >= 14:
        return "Bien ⭐"
    if moyenne >= 12:
        return "Assez Bien 👍"
    if moyenne >= 10:
        return "Passable"
    return "À renforcer"
`,
      'README.md': `# Projet Python 3

Cliquez sur **Exécuter ▶** (ou tapez \`python main.py\` dans le terminal) pour lancer votre programme Python directement dans le navigateur.
`,
    },
  },
  {
    id: 'dashboard',
    label: 'Tableau de Bord Interactif',
    shortLabel: 'Dashboard',
    description: 'Application de suivi de KPIs, filtres et graphiques interactifs prêts à l’emploi.',
    badge: 'App SaaS',
    defaultFile: 'src/App.tsx',
    files: {
      'src/App.tsx': `import React, { useState } from 'react';
import { BarChart3, TrendingUp, Users, Wallet, Search, Plus } from 'lucide-react';

const INITIAL_ITEMS = [
  { id: 1, title: 'Projet Maths Appliquées', category: 'Études', progress: 85, status: 'En cours' },
  { id: 2, title: 'Site Portfolio Personnel', category: 'Web', progress: 100, status: 'Terminé' },
  { id: 3, title: 'Rapport de Stage Génie Élec', category: 'Études', progress: 60, status: 'En cours' },
  { id: 4, title: 'Mini-Boutique StudyMarket', category: 'Business', progress: 40, status: 'Planifié' },
];

export default function App() {
  const [items, setItems] = useState(INITIAL_ITEMS);
  const [query, setQuery] = useState('');
  const [newTitle, setNewTitle] = useState('');

  const filtered = items.filter((it) =>
    it.title.toLowerCase().includes(query.toLowerCase()) ||
    it.category.toLowerCase().includes(query.toLowerCase())
  );

  const avgProgress = Math.round(items.reduce((acc, i) => acc + i.progress, 0) / Math.max(1, items.length));

  const addItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setItems((prev) => [
      { id: Date.now(), title: newTitle.trim(), category: 'Nouveau', progress: 15, status: 'En cours' },
      ...prev,
    ]);
    setNewTitle('');
  };

  return (
    <div className="min-h-screen bg-[#0a0d14] text-slate-100 p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white">Tableau de Bord Projets</h1>
            <p className="text-xs sm:text-sm text-slate-400">Suivi en temps réel de vos objectifs et livrables</p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher un projet..."
              className="w-full rounded-xl border border-white/10 bg-slate-900 pl-9 pr-3 py-2 text-xs text-white focus:border-orange-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Projets suivis</span>
              <BarChart3 className="h-4 w-4 text-orange-400" />
            </div>
            <div className="mt-2 text-3xl font-black text-white">{items.length}</div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Progression moyenne</span>
              <TrendingUp className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 text-3xl font-black text-emerald-400">{avgProgress}%</div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Terminés</span>
              <Users className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-2 text-3xl font-black text-sky-400">
              {items.filter((i) => i.progress >= 100).length}
            </div>
          </div>
        </div>

        <form onSubmit={addItem} className="flex gap-2">
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Ajouter un nouvel objectif..."
            className="flex-1 rounded-xl border border-white/10 bg-slate-900 px-4 py-2.5 text-sm text-white focus:border-orange-500 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 px-4 py-2.5 text-xs font-bold text-white cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Ajouter
          </button>
        </form>

        <div className="rounded-2xl border border-white/10 bg-slate-900/80 divide-y divide-white/5">
          {filtered.map((item) => (
            <div key={item.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-white">{item.title}</p>
                <span className="text-[11px] text-slate-400">{item.category} • {item.status}</span>
              </div>
              <div className="flex items-center gap-3 w-full sm:w-52">
                <div className="flex-1 h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-orange-500 to-amber-400"
                    style={{ width: \`\${item.progress}%\` }}
                  />
                </div>
                <span className="text-xs font-bold text-slate-300 w-9 text-right">{item.progress}%</span>
              </div>
            </div>
          ))}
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
