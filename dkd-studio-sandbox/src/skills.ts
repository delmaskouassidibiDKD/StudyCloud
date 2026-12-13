/**
 * ============================================================================
 * DKD STUDIO — MOTEUR DE SKILLS INTERNES (ECOSYSTEME SKILL.md OFFICIEL)
 * ============================================================================
 * Charge les vrais fichiers Markdown SKILL.md stockés dans `skills/` :
 *  1. frontend-design (Anthropic anti-AI-slop, direction artistique, micro-copy)
 *  2. ui-ux-pro-max   (styles visuels, 12 palettes WCAG AA, paires de polices)
 *  3. senior-frontend (états loading/empty/error, a11y clavier, responsive)
 *  4. code-reviewer   (seconde passe d'audit qualité, bugs, cohérence design)
 * + 5 skills métiers ciblés (e-commerce, SaaS, vitrine, webapp, Python).
 * ============================================================================
 */

import frontendDesignMd from "../skills/frontend-design/SKILL.md";
import uiUxProMaxMd from "../skills/ui-ux-pro-max/SKILL.md";
import seniorFrontendMd from "../skills/senior-frontend/SKILL.md";
import codeReviewerMd from "../skills/code-reviewer/SKILL.md";

export interface InternalSkill {
  id: string;
  title: string;
  category: "design" | "engineering" | "review" | "domain";
  source: string;
  instructions: string;
}

function stripFrontmatter(md: string): string {
  return String(md || "")
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/m, "")
    .trim();
}

export const INTERNAL_SKILLS: Record<string, InternalSkill> = {
  "frontend-design": {
    id: "frontend-design",
    title: "Frontend Design (Anti AI-Slop & Direction Artistique)",
    category: "design",
    source: "skills/frontend-design/SKILL.md",
    instructions: stripFrontmatter(frontendDesignMd),
  },

  "ui-ux-pro-max": {
    id: "ui-ux-pro-max",
    title: "UI/UX Pro Max (Styles, Palettes WCAG AA & Typographies)",
    category: "design",
    source: "skills/ui-ux-pro-max/SKILL.md",
    instructions: stripFrontmatter(uiUxProMaxMd),
  },

  "senior-frontend": {
    id: "senior-frontend",
    title: "Senior Frontend (États Réels, Accessibilité & Responsive)",
    category: "engineering",
    source: "skills/senior-frontend/SKILL.md",
    instructions: stripFrontmatter(seniorFrontendMd),
  },

  "code-reviewer": {
    id: "code-reviewer",
    title: "Code Reviewer (Seconde Passe Audit & Zéro Bug)",
    category: "review",
    source: "skills/code-reviewer/SKILL.md",
    instructions: stripFrontmatter(codeReviewerMd),
  },

  "ecommerce-boutique": {
    id: "ecommerce-boutique",
    title: "E-Commerce, Boutique, Restaurant & Réservation",
    category: "domain",
    source: "builtin:domain",
    instructions: `### SKILL MÉTIER : E-COMMERCE & BOUTIQUE HAUTE CONVERSION
1. **Navbar sticky vitrée** (\`.glass-surface\`) : logo marque + liens catégories + barre de recherche live (\`<Input />\`) + compteur favoris + bouton **Panier animé** qui ouvre le \`<Drawer />\`.
2. **Hero éditorial immersif** : mise en page asymétrique avec **vraie photo générée par \`generate_image\`**, \`<GradientText />\`, 2 boutons CTA fonctionnels (*Découvrir la collection* + *Offres du moment*), et bandeau \`<Marquee />\` de réassurance (Livraison express, Paiement sécurisé, Retour 30j).
3. **Catalogue complet (8+ produits réalistes)** dans \`src/data/mockData.ts\` :
   - Onglets/pills catégories (\`<Tabs />\`), tri (Populaire, Prix croissant/décroissant, Nouveautés), recherche live et \`<EmptyState />\` avec bouton *Réinitialiser* si 0 résultat.
   - Cartes produits (\`<HoverLiftCard />\`) : photo \`aspect-[4/3] object-cover\`, \`<Badge />\`, note clients, prix barré si promo, bouton cœur Favori, bouton **Ajouter au panier** + clic pour ouvrir la \`<Modal />\` Détail Produit (taille/couleur/quantité + avis).
4. **Tiroir Panier latéral (\`<Drawer />\`)** : ajout/retrait/quantité \`+\`/\`-\`, sous-total + livraison + code promo fonctionnel (\`BIENVENUE10\` -10 %), formulaire commande avec validation, \`<ToastBanner />\` et persistance \`localStorage\`.
5. **Avis clients + Newsletter fonctionnelle + Footer multi-colonnes**.`,
  },

  "saas-dashboard": {
    id: "saas-dashboard",
    title: "Tableau de Bord SaaS, Analytics, Finance & Gestion",
    category: "domain",
    source: "builtin:domain",
    instructions: `### SKILL MÉTIER : TABLEAU DE BORD SAAS PRO (STYLE LINEAR / STRIPE)
1. **App Shell complet** :
   - **Sidebar gauche** (accessible en \`<Drawer />\` sur mobile) avec logo, 4 à 5 vues cliquables réelles (*Vue d'ensemble*, *Opérations/Projets*, *Analytiques*, *Clients/Équipe*, *Paramètres*), profil en bas.
   - **Topbar** : titre dynamique de la vue, recherche globale live (\`<Input />\`), sélecteur de période (\`<Tabs />\` *7j / 30j / 12 mois*) qui recalcule réellement KPIs et graphiques, bouton **+ Nouveau** ouvrant une \`<Modal />\` de création.
2. **4 Cartes KPI (\`<StatCard />\` + \`<NumberTicker />\`)** : valeur animée, badge de variation coloré (\`+18.4 %\`), icône teintée, sous-texte comparatif.
3. **2 Vrais Graphiques interactifs \`Recharts\`** (\`ResponsiveContainer\`) dans des \`<SpotlightCard />\` : \`AreaChart\` dégradé aux couleurs \`var(--brand-primary)\` + \`BarChart\`/\`PieChart\` qui réagissent au filtre de période.
4. **Table métier interactive** : recherche, filtre par statut (\`<Badge />\`), tri par colonne, action Voir détail / Changer statut / Supprimer, \`<EmptyState />\` si 0 résultat, création réelle avec \`<ToastBanner />\` et persistance \`localStorage\`.`,
  },

  "landing-vitrine-portfolio": {
    id: "landing-vitrine-portfolio",
    title: "Site Vitrine, Agence, Portfolio & Marque",
    category: "domain",
    source: "builtin:domain",
    instructions: `### SKILL MÉTIER : SITE VITRINE & PORTFOLIO D'AGENCE
Minimum 6 sections riches au rythme visuel alterné :
1. **Navbar sticky vitrée** (\`.glass-surface\`) : marque, liens d'ancrage fluides, CTA principal coloré et menu mobile \`<Drawer />\`.
2. **Hero cinématique asymétrique** sur \`<GridPatternBackground />\` : \`<Badge />\`, titre \`h1\` impactant en \`font-display\` avec \`<GradientText />\`, 2 CTA fonctionnels, chiffres clés (\`<NumberTicker />\`), et **vrai visuel Flux** dans une \`<BorderBeamCard />\`.
3. **Bandeau \`<Marquee />\`** de partenaires, domaines d'expertise ou réalisations.
4. **\`<BentoGrid />\` Services / Portfolio** : grille asymétrique (\`md:grid-cols-12\` avec \`<BentoCard colSpan={7} />\` et \`<BentoCard colSpan={5} />\`, jamais 3 boîtes identiques !) avec visuels Flux et détail au clic en \`<Modal />\`.
5. **Grille Tarifs / Offres interactive** avec \`<Tabs />\` **Mensuel / Annuel (-20 %)** qui recalcule les prix en direct + bouton qui pré-remplit la section contact.
6. **FAQ interactive (\`<Accordion />\`)** + **Formulaire de Contact / Devis validé avec \`<ToastBanner />\`** + **Footer complet**.`,
  },

  "webapp-interactive": {
    id: "webapp-interactive",
    title: "Application Web Interactive (Productivité, Tâches, Quiz, Outils)",
    category: "domain",
    source: "builtin:domain",
    instructions: `### SKILL MÉTIER : APPLICATION WEB INTERACTIVE PRODUIT
1. **Workspace fluide** : barre latérale de filtres/catégories avec compteurs live + barre d'outils (\`<Input />\` recherche, tri, \`<Tabs />\` de vue **Liste / Kanban / Statistiques**).
2. **Interactions 100 % câblées** :
   - Création via \`<Modal />\` ou saisie rapide (priorité, catégorie, échéance, tags).
   - Changement d'état en 1 clic, édition, suppression avec \`<ToastBanner />\` de confirmation, et \`<EmptyState />\` si un filtre ne retourne rien.
   - Cartes \`<StatCard />\` + graphique \`Recharts\` d'avancement.
   - Persistance \`localStorage\` (protégée \`try/catch\`) + 6 à 8 éléments réalistes pré-remplis dès le démarrage.`,
  },

  "python-engineering": {
    id: "python-engineering",
    title: "Ingénierie Python 3 Propre & Exécutable",
    category: "engineering",
    source: "builtin:domain",
    instructions: `### SKILL PYTHON 3
- Écris un code Python 3 propre, typé, modulaire (\`main.py\` + modules dédiés), sans dépendances externes manquantes (ou installe via \`pip install\`).
- Formate clairement la sortie console (tableaux alignés, résumés lisibles) et exécute \`python3 main.py\` via \`run_command\` pour vérifier \`exitCode: 0\`.`,
  },
};

/**
 * Résout un skill par son identifiant (gère aussi l'alias historique 'frontend-design-elite').
 */
export function resolveSkillById(skillId: string): InternalSkill | null {
  const clean = String(skillId || "").trim().toLowerCase();
  if (clean === "frontend-design-elite") return INTERNAL_SKILLS["frontend-design"];
  return INTERNAL_SKILLS[clean] || null;
}

/**
 * Sélectionne automatiquement les skills internes adaptés à la demande utilisateur.
 */
export function selectSkillsForPrompt(prompt: string, isPurePython: boolean): InternalSkill[] {
  if (isPurePython) {
    return [INTERNAL_SKILLS["python-engineering"]];
  }

  const p = String(prompt || "").toLowerCase();
  const selected: InternalSkill[] = [
    INTERNAL_SKILLS["frontend-design"],
    INTERNAL_SKILLS["senior-frontend"],
  ];

  if (
    /\b(boutique|e-?commerce|shop|magasin|panier|produit|vendre|vente|restaurant|menu|plat|livraison|h[oô]tel|r[eé]servation|mode|v[eê]tement|bijou|immobilier|voiture)\b/i.test(
      p
    )
  ) {
    selected.push(INTERNAL_SKILLS["ecommerce-boutique"]);
  } else if (
    /\b(tableau de bord|dashboard|analytique|analytics|crm|erp|finance|comptabilit[eé]|budget|facture|gestion d'[eé]cole|notes|statistique|kpi|admin|suivi des ventes|stock)\b/i.test(
      p
    )
  ) {
    selected.push(INTERNAL_SKILLS["saas-dashboard"]);
  } else if (
    /\b(t[aâ]che|todo|kanban|calendrier|agenda|quiz|jeu|calculatrice|pomodoro|note|chat|messagerie|r[eé]seau social|forum|outil|convertisseur|planning|emploi du temps)\b/i.test(
      p
    )
  ) {
    selected.push(INTERNAL_SKILLS["webapp-interactive"]);
  } else {
    selected.push(INTERNAL_SKILLS["landing-vitrine-portfolio"]);
  }

  return selected;
}

/**
 * Base de connaissances complète pour la Passe 1 (Directeur Artistique).
 */
export function getArtDirectorKnowledgeBase(): string {
  return [
    INTERNAL_SKILLS["frontend-design"].instructions,
    INTERNAL_SKILLS["ui-ux-pro-max"].instructions,
  ].join("\n\n---\n\n");
}

/**
 * Assemble un brief design & ingénierie compact mais complet à partir des vrais fichiers
 * `skills/frontend-design/SKILL.md`, `skills/ui-ux-pro-max/SKILL.md`, `skills/senior-frontend/SKILL.md`
 * et du skill métier actif — garantit que 100 % des directives design sont réellement injectées
 * sans gonfler inutilement le budget de tokens.
 */
function truncateAtLineBoundary(text: string, maxChars: number): string {
  const s = String(text || "").trim();
  if (s.length <= maxChars) return s;
  const cut = s.slice(0, maxChars);
  const lastNl = cut.lastIndexOf("\n");
  return (lastNl > Math.floor(maxChars * 0.55) ? cut.slice(0, lastNl) : cut).trim();
}

export function buildCompactDesignSkillsBrief(activeSkills: InternalSkill[], isDarkTheme: boolean): string {
  const sections: string[] = [];

  const fd = INTERNAL_SKILLS["frontend-design"]?.instructions || "";
  if (fd) {
    sections.push(
      `### FRONTEND DESIGN & DIRECTION ARTISTIQUE (skills/frontend-design/SKILL.md)\n${truncateAtLineBoundary(fd, 1150)}`
    );
  }

  const ux = INTERNAL_SKILLS["ui-ux-pro-max"]?.instructions || "";
  if (ux) {
    const uxExcerpt = truncateAtLineBoundary(
      ux
        .split(/\r?\n/)
        .filter((l) => l.trim() && !l.startsWith("---"))
        .slice(0, 14)
        .join("\n"),
      800
    );
    sections.push(
      `### UI/UX PRO MAX — COULEURS & CONTRASTE (${isDarkTheme ? "THÈME SOMBRE" : "THÈME CLAIR / MULTICOLORE"})\n` +
        `- Exploite toute la palette multi-couleurs : \`bg-brand-primary\`, \`bg-brand-accent\`, \`bg-brand-secondary\`, \`bg-brand-tertiary\`, \`bg-brand-surfaceTint\` et \`var(--chart-1)..var(--chart-5)\`.\n` +
        `- ${isDarkTheme ? "Thème sombre : surfaces profondes, bordures subtiles `border-brand-border`, textes contrastés `text-brand-ink`, zéro `bg-white` en dur." : "Thème lumineux/coloré : surfaces claires nettes, aplats colorés harmonisés, zéro fond noir/glassmorphism sombre imposé."}\n` +
        uxExcerpt
    );
  }

  const sf = INTERNAL_SKILLS["senior-frontend"]?.instructions || "";
  if (sf) {
    const sfExcerpt = truncateAtLineBoundary(
      sf
        .split(/\r?\n/)
        .filter((l) => l.trim() && !l.startsWith("---"))
        .slice(0, 10)
        .join("\n"),
      700
    );
    sections.push(`### SENIOR FRONTEND — FINITION & ACCESSIBILITÉ (skills/senior-frontend/SKILL.md)\n${sfExcerpt}`);
  }

  for (const s of activeSkills) {
    if (s.category === "domain" && s.instructions) {
      sections.push(truncateAtLineBoundary(s.instructions, 1300));
    }
  }

  return truncateAtLineBoundary(sections.join("\n\n"), 4000);
}

/**
 * Manuel complet pour la Passe 3 silencieuse (Code Reviewer).
 */
export function getCodeReviewerKnowledgeBase(): string {
  return INTERNAL_SKILLS["code-reviewer"].instructions;
}

export function listAvailableSkillsSummary(): string {
  return Object.values(INTERNAL_SKILLS)
    .map((s) => `- \`${s.id}\` (${s.source}) : ${s.title}`)
    .join("\n");
}
