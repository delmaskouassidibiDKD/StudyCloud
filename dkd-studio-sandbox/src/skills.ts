/**
 * ============================================================================
 * DKD STUDIO — MOTEUR DE SKILLS INTERNES (NIVEAU CLAUDE FRONTEND-DESIGN)
 * ============================================================================
 * Injecte dynamiquement le savoir-faire d'agence design & d'ingénierie métier
 * selon la demande utilisateur (sans alourdir inutilement le contexte).
 * ============================================================================
 */

export interface InternalSkill {
  id: string;
  title: string;
  category: "design" | "domain" | "engineering";
  instructions: string;
}

export const INTERNAL_SKILLS: Record<string, InternalSkill> = {
  "frontend-design-elite": {
    id: "frontend-design-elite",
    title: "Direction Artistique Moderne & Design UI (Anti Noir-et-Blanc)",
    category: "design",
    instructions: `### SKILL ACTIF : DIRECTION ARTISTIQUE MODERNE (STYLE CLAUDE / LINEAR / STRIPE / AIRBNB)

**RÈGLE ABSOLUE ANTI NOIR-ET-BLANC** :
Ne livre JAMAIS un site plat, gris ou strictement noir et blanc (sauf si l'utilisateur demande explicitement "noir et blanc"). Dès la première étape de code, tu DOIS personnaliser les variables CSS \`:root\` dans \`src/index.css\` en choisissant UNE des 8 directions artistiques curatées ci-dessous (ou une harmonie sur mesure adaptée au métier) :

1. **Émeraude & Crème Éditorial** *(Food, Bio, Santé, Hôtellerie, Éducation)* :
   \`--brand-bg: #FBF9F4; --brand-surface: #FFFFFF; --brand-ink: #102A23; --brand-muted: #4B635C; --brand-primary: #0F766E; --brand-primary-fg: #FFFFFF; --brand-accent: #D97706; --brand-border: #E2E8E4;\` — Police titres : \`Playfair Display\` + corps \`Plus Jakarta Sans\`.
2. **Indigo Nuit & Cyan Lumineux** *(SaaS, Tech, Fintech, IA, Agence Digitale)* :
   \`--brand-bg: #070B14; --brand-surface: #0F172A; --brand-ink: #F8FAFC; --brand-muted: #94A3B8; --brand-primary: #3B82F6; --brand-primary-fg: #FFFFFF; --brand-accent: #06B6D4; --brand-border: #1E293B;\` — Police titres : \`Space Grotesk\` + corps \`DM Sans\`.
3. **Terre Cuite & Sable Chaleureux** *(Restaurant, Artisanat, Architecture, Immobilier, Mode)* :
   \`--brand-bg: #FAF6F0; --brand-surface: #FFFFFF; --brand-ink: #291D16; --brand-muted: #6E5A4F; --brand-primary: #C2410C; --brand-primary-fg: #FFFFFF; --brand-accent: #0D9488; --brand-border: #E8DFD5;\` — Police titres : \`Playfair Display\` + corps \`Plus Jakarta Sans\`.
4. **Bleu Saphir & Corail Dynamique** *(E-Commerce, Marketplace, Sport, Voyage, Jeunesse)* :
   \`--brand-bg: #F6F8FC; --brand-surface: #FFFFFF; --brand-ink: #0F172A; --brand-muted: #475569; --brand-primary: #1D4ED8; --brand-primary-fg: #FFFFFF; --brand-accent: #F43F5E; --brand-border: #E2E8F0;\` — Police titres : \`Space Grotesk\` + corps \`Plus Jakarta Sans\`.
5. **Bordeaux Luxe & Or Doux** *(Mode, Bijouterie, Beauté, Événementiel, Vin)* :
   \`--brand-bg: #140D10; --brand-surface: #1F1519; --brand-ink: #FDF8F6; --brand-muted: #BCA8AE; --brand-primary: #BE123C; --brand-primary-fg: #FFFFFF; --brand-accent: #EAB308; --brand-border: #36242B;\` — Police titres : \`Playfair Display\` + corps \`DM Sans\`.
6. **Forêt Moderne & Menthe Tech** *(Finance personnelle, Écologie, Agriculture, Énergie)* :
   \`--brand-bg: #06130E; --brand-surface: #0C2119; --brand-ink: #ECFDF5; --brand-muted: #86B3A0; --brand-primary: #10B981; --brand-primary-fg: #042F2E; --brand-accent: #F59E0B; --brand-border: #1B3B2E;\` — Police titres : \`Space Grotesk\` + corps \`DM Sans\`.
7. **Bleu Cobalt & Ambre Chaleureux** *(École, Université, Formation, Coaching, Bibliothèque)* :
   \`--brand-bg: #F8FAFF; --brand-surface: #FFFFFF; --brand-ink: #0B1933; --brand-muted: #475569; --brand-primary: #2563EB; --brand-primary-fg: #FFFFFF; --brand-accent: #F59E0B; --brand-border: #DCE5F5;\` — Police titres : \`Plus Jakarta Sans\` + corps \`DM Sans\`.
8. **Ardoise Profonde & Violet Électrique** *(Musique, Gaming, Créateurs, Studio Vidéo)* :
   \`--brand-bg: #0A0914; --brand-surface: #131126; --brand-ink: #F5F3FF; --brand-muted: #A5A1C2; --brand-primary: #7C3AED; --brand-primary-fg: #FFFFFF; --brand-accent: #EC4899; --brand-border: #262246;\` — Police titres : \`Space Grotesk\` + corps \`DM Sans\`.

**ARCHITECTURE VISUELLE OBLIGATOIRE (POUR QUE LE SITE SOIT BLUFFANT)** :
1. **Profondeur atmosphérique** : ajoute des halos radiaux subtils en fond de hero (\`bg-[radial-gradient(...)]\`), des surfaces vitrées (\`backdrop-blur-md\`), des ombres douces colorées, et alterne le rythme des sections (Hero immersif → Bandeau chiffres clés coloré → Bento Grid asymétrique → Section mise en avant contrastée → Footer riche).
2. **Vrais visuels obligatoires** : utilise \`generate_image\` pour créer **2 à 3 vraies images haute définition** (\`hero-banner\`, \`card-1\`, \`card-2\`) et intègre-les avec \`src="./images/<nom>.jpg"\` et \`object-cover\`. Ne mets JAMAIS de boîtes vides grises ni d'URL Unsplash cassées !
3. **Animations fluides \`framer-motion\`** : importe \`FadeInSection\`, \`StaggerGrid\`, \`StaggerItem\`, \`HoverLiftCard\` depuis \`./components/ui/MotionPrimitives\` (ou \`motion\` de \`framer-motion\`) pour animer l'entrée du Hero, des cartes et des transitions d'onglets.
4. **Typographie expressive** : applique \`font-display\` (\`Space Grotesk\` ou \`Playfair Display\`) sur les \`h1\`/\`h2\` avec de vraies échelles (\`text-4xl sm:text-6xl font-bold tracking-tight leading-[1.08]\`) et un contraste parfait sur chaque surface.
5. **Interdit** : zéro icône \`Sparkles\` générique, zéro « Lorem ipsum », zéro bouton non câblé.`,
  },

  "ecommerce-boutique": {
    id: "ecommerce-boutique",
    title: "E-Commerce, Boutique, Restaurant & Réservation",
    category: "domain",
    instructions: `### SKILL MÉTIER : E-COMMERCE & BOUTIQUE MODERNE
Structure attendue d'une vraie boutique professionnelle :
1. **Navbar sticky vitrée** : logo marque + liens catégories + barre de recherche live + badge favoris + bouton **Panier avec compteur animé**.
2. **Hero éditorial immersif** : mise en page 2 colonnes ou plein écran avec **vraie photo générée par \`generate_image\`**, accroche forte, 2 boutons CTA fonctionnels (*Découvrir la collection* qui scroll/filtre + *Offres du moment*), et bandeau de réassurance (Livraison rapide, Paiement sécurisé, Retour 30j).
3. **Catalogue complet (8+ produits réalistes)** dans \`src/data/products.ts\` :
   - Catégories cliquables (pills colorées avec compteur), tri (Populaire, Prix croissant/décroissant, Nouveautés), recherche en temps réel.
   - Cartes produits élégantes : photo \`aspect-[4/3] object-cover\`, badge promo/nouveau, note clients, prix barré si promo, bouton cœur Favori, bouton **Ajouter au panier** + clic pour ouvrir la **Modale Détail Produit** (choix taille/couleur/quantité + avis).
4. **Tiroir Panier coulissant latéral (Drawer)** : ajout/retrait/quantité \`+\`/\`-\`, calcul sous-total + livraison + code promo fonctionnel (ex: \`BIENVENUE10\` -10 %), bouton **Valider la commande** avec formulaire client + écran de confirmation + persistance \`localStorage\`.
5. **Section Avis clients + Newsletter fonctionnelle (avec Toast) + Footer complet multi-colonnes**.`,
  },

  "saas-dashboard": {
    id: "saas-dashboard",
    title: "Tableau de Bord SaaS, Analytics, Finance & Gestion",
    category: "domain",
    instructions: `### SKILL MÉTIER : TABLEAU DE BORD & APPLICATION DE GESTION PRO
Structure attendue d'un vrai SaaS moderne :
1. **Layout App Shell complet** :
   - **Sidebar gauche** (repliable sur mobile) avec logo, 4 à 5 vues réelles cliquables (ex: *Vue d'ensemble*, *Transactions/Projets*, *Analytiques*, *Clients/Équipe*, *Paramètres*), profil utilisateur en bas.
   - **Topbar** : titre dynamique de la vue, recherche globale live, sélecteur de période (*7j / 30j / 12 mois*) qui met réellement à jour les KPIs et graphiques, bouton **+ Nouveau** (ouvre une vraie Modale de création), et bascule **Clair / Sombre** fonctionnelle.
2. **Cartes KPI expressives (4 cartes)** : valeur formatée, badge de variation coloré (\`+18.4 %\`, \`-2.1 %\`), icône colorée dans un conteneur teinté, sous-texte comparatif.
3. **Vrais graphiques interactifs \`Recharts\`** (\`ResponsiveContainer\`) :
   - Au moins **2 graphiques riches** (ex. \`AreaChart\` dégradé avec tooltip personnalisé + \`BarChart\` ou \`PieChart\` de répartition par catégorie) qui réagissent au filtre de période !
4. **Table métier interactive** : recherche, filtre par statut (badges colorés), tri par colonne, action Voir détail / Changer statut / Supprimer, et création réelle persistée dans \`localStorage\`.`,
  },

  "landing-vitrine-portfolio": {
    id: "landing-vitrine-portfolio",
    title: "Site Vitrine, Agence, Portfolio & Marque",
    category: "domain",
    instructions: `### SKILL MÉTIER : SITE VITRINE & PORTFOLIO HAUT DE GAMME
Structure éditoriale complète (minimum 6 sections riches au rythme visuel alterné) :
1. **Navbar sticky translucide** : marque, liens d'ancrage fluides, CTA principal coloré et menu mobile fonctionnel.
2. **Hero cinématique asymétrique** : badge contexte subtil, titre \`h1\` impactant en \`font-display\`, sous-titre clair, 2 CTA fonctionnels, métriques chiffrées (ex: *98 % satisfaction · 120+ projets*), et **vrai visuel généré via \`generate_image\`** mis en scène dans un cadre élégant avec carte flottante.
3. **Bento Grid Services / Réalisations** : grille asymétrique (\`md:grid-cols-12\` avec grandes et petites cartes variées, PAS 3 boîtes identiques ennuyeuses !) avec visuels Flux, tags et détails au clic dans une Modale.
4. **Section Processus / Méthodologie** en étapes numérotées + **Témoignages clients crédibles** (avec noms réalistes, postes et entreprises).
5. **Grille Tarifs ou Offres interactive** avec toggle **Mensuel / Annuel (-20 %)** qui recalcule les prix en direct + bouton qui pré-remplit le formulaire de contact.
6. **FAQ Accordéon interactive** + **Formulaire de Contact / Devis fonctionnel** (validation, confirmation visuelle Toast) + **Footer complet**.`,
  },

  "webapp-interactive": {
    id: "webapp-interactive",
    title: "Application Web Interactive (Productivité, Tâches, Quiz, Outils)",
    category: "domain",
    instructions: `### SKILL MÉTIER : APPLICATION WEB INTERACTIVE PRODUIT
Architecture fluide et réactive (style Linear / Notion / Trello) :
1. **Workspace épuré et coloré** : barre latérale de filtres/catégories avec badges colorés et compteurs en temps réel + barre d'outils rapide (recherche, tri, sélecteur de vue **Liste / Kanban / Statistiques**).
2. **Interactions complètes 100 % câblées** :
   - Création via modale ou saisie rapide (avec priorité, catégorie, échéance, tags).
   - Changement d'état en 1 clic (À faire → En cours → Terminé), édition, suppression avec confirmation/undo Toast.
   - Barre de progression visuelle et mini-graphique \`Recharts\` d'avancement.
   - Sauvegarde automatique dans \`localStorage\` + données de démonstration réalistes pré-remplies dès l'ouverture (6–8 éléments) pour que l'app soit immédiatement vivante et convaincante.`,
  },

  "python-engineering": {
    id: "python-engineering",
    title: "Ingénierie Python 3 Propre & Exécutable",
    category: "engineering",
    instructions: `### SKILL PYTHON 3
- Écris un code Python 3 propre, typé, modulaire (\`main.py\` + modules si utile), sans dépendances externes non installées (ou installe via \`pip install\`).
- Formate clairement la sortie console (tableaux alignés, résumés lisibles) et exécute \`python3 main.py\` via \`run_command\` pour vérifier \`exitCode: 0\`.`,
  },
};

/**
 * Sélectionne automatiquement les skills internes adaptés à la demande utilisateur.
 */
export function selectSkillsForPrompt(prompt: string, isPurePython: boolean): InternalSkill[] {
  if (isPurePython) {
    return [INTERNAL_SKILLS["python-engineering"]];
  }

  const p = String(prompt || "").toLowerCase();
  const selected: InternalSkill[] = [INTERNAL_SKILLS["frontend-design-elite"]];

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

export function listAvailableSkillsSummary(): string {
  return Object.values(INTERNAL_SKILLS)
    .map((s) => `- ${s.id} : ${s.title}`)
    .join("\n");
}
