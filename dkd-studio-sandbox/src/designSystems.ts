/**
 * ============================================================================
 * DKD STUDIO — BIBLIOTHÈQUE OPEN DESIGN (16 DESIGN SYSTEMS : DESIGN.md + TOKENS)
 * ============================================================================
 * Inspiré directement du standard `nexu-io/open-design` (`DESIGN.md` + `tokens.css`) :
 *  - Verrouille une architecture visuelle, une palette WCAG AA, une typographie
 *    et une anatomie de composants de niveau mondial selon la demande utilisateur
 *    ("comme Alibaba", "style Stripe", "style Airbnb", "style Linear", etc.).
 *  - Écrit automatiquement `DESIGN.md` et `src/index.css` dans `/workspace`.
 * ============================================================================
 */

import { BrandThemeTokens } from "./goldenTemplate";

export interface DesignSystemPreset {
  id: string;
  name: string;
  inspiredBy: string;
  category: "commerce" | "saas" | "editorial" | "media" | "workspace" | "services";
  theme: BrandThemeTokens;
  recommendedComponents: string[];
  designMd: string;
}

export const DESIGN_SYSTEMS: Record<string, DesignSystemPreset> = {
  "marketplace-alibaba": {
    id: "marketplace-alibaba",
    name: "Marketplace B2B/B2C Haute Densité",
    inspiredBy: "Alibaba / Amazon / Jumia",
    category: "commerce",
    theme: {
      displayFont: "Space Grotesk",
      bodyFont: "Plus Jakarta Sans",
      bg: "#F4F5F7",
      surface: "#FFFFFF",
      ink: "#111827",
      muted: "#4B5563",
      primary: "#FF6A00",
      primaryFg: "#FFFFFF",
      accent: "#0F172A",
      border: "#E5E7EB",
    },
    recommendedComponents: ["Input", "Tabs", "Badge", "Drawer", "Modal", "Button", "Marquee", "EmptyState", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : MARKETPLACE HAUTE DENSITÉ (STYLE ALIBABA / AMAZON)

## 1. Atmosphère & Identité
- **Fond clair structuré** (\`#F4F5F7\`) faisant ressortir des cartes produits blanches nettes (\`#FFFFFF\`) avec bordures fines \`border-brand-border\`.
- **Couleur signature vibrante** : Orange Marketplace \`#FF6A00\` (CTA, badges promos, barre de recherche active) + encre profonde \`#0F172A\` (confiance commerciale & lisibilité).

## 2. Anatomie Obligatoire (Haute Conversion)
1. **Topbar Commerce Dense (sticky)** :
   - Logo marque + **grande barre de recherche centrale** avec bouton orange *Rechercher* + filtre catégorie rapide + sélecteur devise/langue + bouton **Panier avec compteur** ouvrant le \`<Drawer />\` + bouton **Devis / RFQ** ouvrant une \`<Modal />\`.
2. **Bandeau Catégories & Hero Marketplace (2 colonnes)** :
   - À gauche : menu vertical des catégories (Électronique, Mode, Maison, Machines, Beauté, Sport...) cliquables pour filtrer le catalogue en direct.
   - À droite : **Hero promotionnel impactant** avec photo Flux plein cadre + badges *Fournisseurs Vérifiés*, *Protection Trade Assurance*, *Livraison Mondiale* + 2 CTA fonctionnels.
3. **Bandeau Offres Flash / Fournisseurs Vérifiés (\`<Marquee />\`)** : réassurance et catégories tendances.
4. **Grille Catalogue Dense (4 colonnes desktop : \`grid-cols-1 sm:grid-cols-2 lg:grid-cols-4\`)** :
   - **12 produits réalistes** avec **vraies photos** (\`search_media\` + \`generate_image\`), prix dégressif / MOQ (ex: *« 18,50 € / unité · Min. 5 pièces »*), badge \`Vérifié\`, note étoiles + nombre de commandes, bouton **Ajouter au panier** + clic pour **Modale Détail & Demande de devis**.
   - Barre de filtres active : catégorie (\`<Tabs />\`), tri (Populaire, Prix croissant/décroissant, Mieux notés), filtre *Fournisseurs vérifiés uniquement*, et \`<EmptyState />\` si 0 résultat.
5. **Tiroir Panier (\`<Drawer />\`) complet** : quantités, sous-total, code promo (\`PRO10\`), validation commande + \`localStorage\` + \`<ToastBanner />\`.`,
  },

  "shopify-boutique": {
    id: "shopify-boutique",
    name: "Boutique D2C Éditoriale Premium",
    inspiredBy: "Shopify Plus / Aesop / Glossier",
    category: "commerce",
    theme: {
      displayFont: "Playfair Display",
      bodyFont: "Plus Jakarta Sans",
      bg: "#FBF9F4",
      surface: "#FFFFFF",
      ink: "#102A23",
      muted: "#4B635C",
      primary: "#0F766E",
      primaryFg: "#FFFFFF",
      accent: "#D97706",
      border: "#DCE6E0",
    },
    recommendedComponents: ["HoverLiftCard", "Tabs", "Drawer", "Modal", "Badge", "Marquee", "Accordion", "EmptyState", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : BOUTIQUE D2C ÉDITORIALE (STYLE SHOPIFY PLUS)
- **Atmosphère** : Crème éditorial \`#FBF9F4\`, titres \`Playfair Display\`, émeraude profond \`#0F766E\` et ambre doré \`#D97706\`.
- **Anatomie** : Navbar vitrée épurée (catégories + recherche + favoris + panier \`<Drawer />\`) → Hero 2 colonnes asymétrique avec photo Flux → Marquee engagements marque → Catalogue filtrable 8–10 produits avec variantes taille/couleur en \`<Modal />\` → Avis clients → FAQ \`<Accordion />\` → Newsletter + Footer.`,
  },

  "saas-stripe": {
    id: "saas-stripe",
    name: "SaaS Fintech & Analytics Précision",
    inspiredBy: "Stripe / Mercury / Plaid",
    category: "saas",
    theme: {
      displayFont: "Space Grotesk",
      bodyFont: "DM Sans",
      bg: "#F6F9FC",
      surface: "#FFFFFF",
      ink: "#0A2540",
      muted: "#425466",
      primary: "#635BFF",
      primaryFg: "#FFFFFF",
      accent: "#00B4D8",
      border: "#E3E8EE",
    },
    recommendedComponents: ["GridPatternBackground", "StatCard", "NumberTicker", "BentoGrid", "SpotlightCard", "Tabs", "Modal", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : SAAS FINTECH PRÉCISION (STYLE STRIPE)
- **Atmosphère** : Fond clair cristallin \`#F6F9FC\`, encre bleu nuit \`#0A2540\`, indigo Stripe \`#635BFF\` + cyan \`#00B4D8\`, chiffres en \`font-mono\`.
- **Anatomie** : App Shell (Sidebar ou Topbar) + 4 \`<StatCard />\` KPIs animés (\`<NumberTicker />\`) + sélecteur de période \`<Tabs />\` (*7j / 30j / 12 mois*) mettant à jour 2 graphiques \`Recharts\` (\`AreaChart\` dégradé + \`BarChart\`) + tableau métier filtrable/triable + création en \`<Modal />\` + persistance \`localStorage\`.`,
  },

  "dark-linear": {
    id: "dark-linear",
    name: "Dark Precision Tech & IA",
    inspiredBy: "Linear / Vercel / Raycast",
    category: "saas",
    theme: {
      displayFont: "Space Grotesk",
      bodyFont: "DM Sans",
      bg: "#09090B",
      surface: "#121216",
      ink: "#FAFAFA",
      muted: "#A1A1AA",
      primary: "#6366F1",
      primaryFg: "#FFFFFF",
      accent: "#22D3EE",
      border: "#27272A",
    },
    recommendedComponents: ["GridPatternBackground", "SpotlightCard", "BorderBeamCard", "BentoGrid", "Tabs", "StatCard", "Modal", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : DARK PRECISION (STYLE LINEAR / VERCEL)
- **Atmosphère** : Noir obsidienne \`#09090B\`, surfaces \`#121216\`, bordures 1px \`#27272A\`, indigo lumineux \`#6366F1\` + cyan \`#22D3EE\`. JAMAIS de \`bg-white\` en dur !
- **Anatomie** : \`<GridPatternBackground />\` en Hero + \`<GradientText />\` + \`<BorderBeamCard />\` aperçu produit + \`<BentoGrid />\` asymétrique avec \`<SpotlightCard />\` + démo interactive ou dashboard live + tarifs Mensuel/Annuel + FAQ \`<Accordion />\`.`,
  },

  "travel-airbnb": {
    id: "travel-airbnb",
    name: "Réservation, Voyage & Séjours",
    inspiredBy: "Airbnb / Booking",
    category: "commerce",
    theme: {
      displayFont: "Plus Jakarta Sans",
      bodyFont: "DM Sans",
      bg: "#FFFFFF",
      surface: "#F8FAFC",
      ink: "#1E293B",
      muted: "#64748B",
      primary: "#FF385C",
      primaryFg: "#FFFFFF",
      accent: "#0D9488",
      border: "#E2E8F0",
    },
    recommendedComponents: ["Input", "Tabs", "HoverLiftCard", "Modal", "Drawer", "Badge", "EmptyState", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : RÉSERVATION & SÉJOURS (STYLE AIRBNB)
- **Atmosphère** : Blanc lumineux ultra-aéré, corail iconique \`#FF385C\`, accent turquoise \`#0D9488\`, grandes photos immersives \`aspect-[4/3] rounded-2xl\`.
- **Anatomie** : Barre de recherche pill (Destination / Dates / Voyageurs) + ruban de catégories horizontales cliquables + grille de 9–12 lieux/offres avec photos réelles (\`search_media\`), note étoiles, bouton favoris cœur, prix/nuit + **Modale Réservation** avec calculateur de nuits & total en direct.`,
  },

  "apple-minimal": {
    id: "apple-minimal",
    name: "Vitrine Produit Haute Précision",
    inspiredBy: "Apple / Nothing / Teenage Engineering",
    category: "editorial",
    theme: {
      displayFont: "Outfit",
      bodyFont: "Plus Jakarta Sans",
      bg: "#FBFBFD",
      surface: "#FFFFFF",
      ink: "#1D1D1F",
      muted: "#6E6E73",
      primary: "#0071E3",
      primaryFg: "#FFFFFF",
      accent: "#0EA5E9",
      border: "#E5E5EA",
    },
    recommendedComponents: ["FadeInSection", "BentoGrid", "BorderBeamCard", "Tabs", "NumberTicker", "Modal", "Accordion", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : VITRINE PRODUIT MINIMALE (STYLE APPLE)
- **Atmosphère** : Blanc pur \`#FBFBFD\`, graphite profond \`#1D1D1F\`, bleu cobalt \`#0071E3\`, typographie massive \`text-5xl sm:text-7xl font-display font-bold tracking-tight\`, grands espaces respirants.
- **Anatomie** : Navbar fine translucide → Hero plein impact centré avec visuel Flux HD → Comparateur / sélecteur de finition en \`<Tabs />\` → \`<BentoGrid />\` caractéristiques techniques + \`<NumberTicker />\` performances → Configurateur/Commande en \`<Modal />\` → FAQ.`,
  },

  "luxury-editorial": {
    id: "luxury-editorial",
    name: "Luxe, Mode, Bijouterie & Beauté",
    inspiredBy: "Dior / Cartier / Net-a-Porter",
    category: "editorial",
    theme: {
      displayFont: "Playfair Display",
      bodyFont: "DM Sans",
      bg: "#140D10",
      surface: "#1F1519",
      ink: "#FDF8F6",
      muted: "#BCA8AE",
      primary: "#BE123C",
      primaryFg: "#FFFFFF",
      accent: "#EAB308",
      border: "#36242B",
    },
    recommendedComponents: ["FadeInSection", "HoverLiftCard", "BentoGrid", "Drawer", "Modal", "Marquee", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : LUXE & MODE ÉDITORIAL (STYLE MAISON DE COUTURE)
- **Atmosphère** : Sombre velouté \`#140D10\`, bordeaux profond \`#BE123C\`, or doux \`#EAB308\`, serif éditorial \`Playfair Display\`. Zéro \`bg-white\` en dur !
- **Anatomie** : Navbar raffinée + Hero magazine plein cadre avec photo Flux + Lookbook asymétrique \`<BentoGrid />\` + Collection filtrable avec tiroir Panier \`<Drawer />\` + Prise de rendez-vous privé en \`<Modal />\`.`,
  },

  "gastronomy-warm": {
    id: "gastronomy-warm",
    name: "Gastronomie, Restaurant & Café",
    inspiredBy: "Table Michelin / Traiteur Artisanal",
    category: "commerce",
    theme: {
      displayFont: "Playfair Display",
      bodyFont: "Plus Jakarta Sans",
      bg: "#FAF6F0",
      surface: "#FFFFFF",
      ink: "#291D16",
      muted: "#6E5A4F",
      primary: "#C2410C",
      primaryFg: "#FFFFFF",
      accent: "#0D9488",
      border: "#E8DFD5",
    },
    recommendedComponents: ["Tabs", "HoverLiftCard", "Drawer", "Modal", "Badge", "Marquee", "Accordion", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : GASTRONOMIE & RESTAURANT CHALEUREUX
- **Atmosphère** : Sable chaleureux \`#FAF6F0\`, terre cuite \`#C2410C\`, sauge \`#0D9488\`, serif \`Playfair Display\`.
- **Anatomie** : Hero culinaire appétissant (photo Flux) + bouton **Réserver une table** (\`<Modal />\` date/heure/couverts) + Carte interactive en \`<Tabs />\` (*Entrées / Plats / Desserts / Boissons*) avec photos réelles (\`search_media\`), filtres végétarien/épicé, ajout au panier livraison (\`<Drawer />\`) + Horaires & Avis.`,
  },

  "fintech-revolut": {
    id: "fintech-revolut",
    name: "Fintech, Banque & Gestion Financière",
    inspiredBy: "Revolut / Wise / Qonto",
    category: "saas",
    theme: {
      displayFont: "Space Grotesk",
      bodyFont: "DM Sans",
      bg: "#06130E",
      surface: "#0C2119",
      ink: "#ECFDF5",
      muted: "#86B3A0",
      primary: "#10B981",
      primaryFg: "#042F2E",
      accent: "#F59E0B",
      border: "#1B3B2E",
    },
    recommendedComponents: ["StatCard", "NumberTicker", "SpotlightCard", "Tabs", "Modal", "Input", "Badge", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : FINTECH & FINANCE (STYLE REVOLUT / QONTO)
- **Atmosphère** : Forêt nuit \`#06130E\`, surfaces \`#0C2119\`, menthe émeraude \`#10B981\`, accent or \`#F59E0B\`, chiffres alignés \`font-mono\`.
- **Anatomie** : Sidebar + 4 \`<StatCard />\` (Solde, Revenus, Dépenses, Épargne) + 2 graphiques \`Recharts\` (Flux mensuel + Répartition catégories) + Convertisseur de devises / Ajout transaction en \`<Modal />\` + Historique filtrable + persistance \`localStorage\`.`,
  },

  "spotify-media": {
    id: "spotify-media",
    name: "Musique, Streaming, Podcast & Médias",
    inspiredBy: "Spotify / Apple Music / YouTube",
    category: "media",
    theme: {
      displayFont: "Syne",
      bodyFont: "DM Sans",
      bg: "#0A0914",
      surface: "#141226",
      ink: "#F5F3FF",
      muted: "#A5A1C2",
      primary: "#8B5CF6",
      primaryFg: "#FFFFFF",
      accent: "#10B981",
      border: "#262246",
    },
    recommendedComponents: ["SpotlightCard", "HoverLiftCard", "Tabs", "Input", "Badge", "Modal", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : STREAMING & MÉDIAS (STYLE SPOTIFY)
- **Atmosphère** : Nuit profonde \`#0A0914\`, surfaces \`#141226\`, violet électrique \`#8B5CF6\` + vert lecture \`#10B981\`, titres \`Syne\`.
- **Anatomie** : Sidebar Playlists/Bibliothèque + Recherche instantanée + Grille pochettes carrées (\`search_media\`) avec bouton Play au survol + **Lecteur sticky en bas** (Play/Pause, piste précédente/suivante, barre de progression animée, favoris, volume).`,
  },

  "notion-workspace": {
    id: "notion-workspace",
    name: "Workspace Productivité, Kanban & Notes",
    inspiredBy: "Notion / Trello / Linear Tasks",
    category: "workspace",
    theme: {
      displayFont: "Bricolage Grotesque",
      bodyFont: "Plus Jakarta Sans",
      bg: "#F8F9FA",
      surface: "#FFFFFF",
      ink: "#18181B",
      muted: "#52525B",
      primary: "#2563EB",
      primaryFg: "#FFFFFF",
      accent: "#F59E0B",
      border: "#E4E4E7",
    },
    recommendedComponents: ["Tabs", "StatCard", "Card", "Badge", "Modal", "Input", "EmptyState", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : WORKSPACE PRODUCTIVITÉ (STYLE NOTION / TRELLO)
- **Atmosphère** : Papier moderne \`#F8F9FA\`, surfaces blanches nettes, bleu action \`#2563EB\`, priorités colorées lisibles.
- **Anatomie** : Sidebar filtres & compteurs live + Topbar recherche & bouton **+ Nouveau** + \`<Tabs />\` de vue (**Kanban / Liste / Statistiques Recharts**) + changement de statut en 1 clic + édition/suppression + \`<EmptyState />\` + persistance \`localStorage\`.`,
  },

  "edtech-university": {
    id: "edtech-university",
    name: "Éducation, École, Université & E-Learning",
    inspiredBy: "Coursera / Duolingo Pro / Université Moderne",
    category: "services",
    theme: {
      displayFont: "Bricolage Grotesque",
      bodyFont: "Plus Jakarta Sans",
      bg: "#F8FAFF",
      surface: "#FFFFFF",
      ink: "#0B1933",
      muted: "#475569",
      primary: "#2563EB",
      primaryFg: "#FFFFFF",
      accent: "#F59E0B",
      border: "#DCE5F5",
    },
    recommendedComponents: ["StatCard", "Tabs", "BentoGrid", "Modal", "Accordion", "Badge", "EmptyState", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : ÉDUCATION & FORMATION (STYLE EDTECH MODERNE)
- **Atmosphère** : Bleu glacier \`#F8FAFF\`, encre académique \`#0B1933\`, cobalt \`#2563EB\` + ambre réussite \`#F59E0B\`.
- **Anatomie** : Hero clair + Catalogue de cours/matières filtrable par niveau/domaine + Barre de progression par cours + Quiz/Inscription interactif en \`<Modal />\` + Statistiques d'apprentissage + FAQ \`<Accordion />\`.`,
  },

  "health-wellness": {
    id: "health-wellness",
    name: "Santé, Clinique, Pharmacie & Bien-être",
    inspiredBy: "Doctolib / Clinique Moderne / Spa",
    category: "services",
    theme: {
      displayFont: "Plus Jakarta Sans",
      bodyFont: "DM Sans",
      bg: "#F4F7F4",
      surface: "#FFFFFF",
      ink: "#1B2A22",
      muted: "#52675B",
      primary: "#2D6A4F",
      primaryFg: "#FFFFFF",
      accent: "#0284C7",
      border: "#D8E2DC",
    },
    recommendedComponents: ["Input", "Tabs", "HoverLiftCard", "Modal", "Accordion", "Badge", "EmptyState", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : SANTÉ & BIEN-ÊTRE (STYLE DOCTOLIB / CLINIQUE)
- **Atmosphère** : Sauge apaisante \`#F4F7F4\`, vert forêt confiance \`#2D6A4F\`, bleu médical \`#0284C7\`, contraste irréprochable.
- **Anatomie** : Recherche praticien/spécialité + Cartes spécialistes avec créneaux cliquables en direct + Modale confirmation rendez-vous (\`localStorage\`) + Services & FAQ \`<Accordion />\`.`,
  },

  "real-estate-pro": {
    id: "real-estate-pro",
    name: "Immobilier, Architecture & Construction",
    inspiredBy: "Zillow / Sotheby's Realty",
    category: "commerce",
    theme: {
      displayFont: "Instrument Serif",
      bodyFont: "Plus Jakarta Sans",
      bg: "#F8F6F2",
      surface: "#FFFFFF",
      ink: "#1A2230",
      muted: "#5C6675",
      primary: "#1E3A5F",
      primaryFg: "#FFFFFF",
      accent: "#D97706",
      border: "#E5E0D8",
    },
    recommendedComponents: ["Input", "Tabs", "HoverLiftCard", "Modal", "Badge", "NumberTicker", "EmptyState", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : IMMOBILIER & ARCHITECTURE (STYLE PRESTIGE)
- **Atmosphère** : Pierre chaude \`#F8F6F2\`, marine architectural \`#1E3A5F\`, ocre doré \`#D97706\`, titres \`Instrument Serif\`.
- **Anatomie** : Barre de recherche (Ville, Achat/Location, Budget max, Pièces) + Grille de biens avec vraies photos (\`search_media\`), surface m², chambres, prix + Modale Fiche Bien & Planification de visite + Simulateur de mensualité interactif.`,
  },

  "gaming-creator": {
    id: "gaming-creator",
    name: "Gaming, Esport, Sport & Studio Vidéo",
    inspiredBy: "Razer / Nike Sport / Studio Créateur",
    category: "media",
    theme: {
      displayFont: "Syne",
      bodyFont: "DM Sans",
      bg: "#0D0D10",
      surface: "#17171C",
      ink: "#FAFAFA",
      muted: "#A1A1AA",
      primary: "#EA580C",
      primaryFg: "#FFFFFF",
      accent: "#FACC15",
      border: "#27272F",
    },
    recommendedComponents: ["GridPatternBackground", "BorderBeamCard", "SpotlightCard", "BentoGrid", "Marquee", "NumberTicker", "Modal", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : GAMING, SPORT & CRÉATEURS (HIGH ENERGY)
- **Atmosphère** : Carbone \`#0D0D10\`, mandarine électrique \`#EA580C\`, jaune vif \`#FACC15\`, titres audacieux \`Syne\`.
- **Anatomie** : Hero cinématique plein impact + \`<Marquee />\` temps forts/classements + \`<BentoGrid />\` contenus/tournois/produits avec \`<SpotlightCard />\` + Modale inscription/détail.`,
  },

  "agency-portfolio": {
    id: "agency-portfolio",
    name: "Agence Digitale, Startup & Portfolio",
    inspiredBy: "Studio Design / Framer / Webflow Award",
    category: "editorial",
    theme: {
      displayFont: "Bricolage Grotesque",
      bodyFont: "Plus Jakarta Sans",
      bg: "#070B14",
      surface: "#0F172A",
      ink: "#F8FAFC",
      muted: "#94A3B8",
      primary: "#3B82F6",
      primaryFg: "#FFFFFF",
      accent: "#06B6D4",
      border: "#1E293B",
    },
    recommendedComponents: ["GridPatternBackground", "GradientText", "BorderBeamCard", "BentoGrid", "SpotlightCard", "Marquee", "NumberTicker", "Accordion", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : AGENCE DIGITALE & PORTFOLIO AWARD
- **Atmosphère** : Nuit marine \`#070B14\`, surfaces \`#0F172A\`, bleu électrique \`#3B82F6\` + cyan \`#06B6D4\`, titres \`Bricolage Grotesque\`.
- **Anatomie** : Hero asymétrique sur \`<GridPatternBackground />\` avec \`<GradientText />\` + \`<Marquee />\` clients/stack + \`<BentoGrid />\` réalisations (détail en \`<Modal />\`) + Tarifs Mensuel/Annuel + FAQ \`<Accordion />\` + Devis validé avec \`<ToastBanner />\`.`,
  },
};

export function resolveDesignSystemById(id: string): DesignSystemPreset | null {
  return DESIGN_SYSTEMS[String(id || "").trim().toLowerCase()] || null;
}

/**
 * Sélectionne automatiquement le Design System Open Design le plus pertinent pour la demande.
 */
export function matchDesignSystemForPrompt(prompt: string): DesignSystemPreset {
  const p = String(prompt || "").toLowerCase();

  // Correspondances explicites marques / styles majeurs
  if (/\b(alibaba|amazon|jumia|aliexpress|cdiscount|marketplace|place de march[eé]|grossiste|fournisseur|multi-?vendeur|e-?commerce)\b/i.test(p)) {
    // Distinguer grosse marketplace (Alibaba/Amazon/Jumia) vs petite boutique D2C
    if (/\b(alibaba|amazon|jumia|aliexpress|marketplace|place de march[eé]|grossiste|fournisseur|multi-?vendeur)\b/i.test(p)) {
      return DESIGN_SYSTEMS["marketplace-alibaba"];
    }
    return DESIGN_SYSTEMS["shopify-boutique"];
  }
  if (/\b(airbnb|booking|h[oô]tel|voyage|s[eé]jour|tourisme|vol|location de vacances)\b/i.test(p)) {
    return DESIGN_SYSTEMS["travel-airbnb"];
  }
  if (/\b(stripe|factur|paiement|abonnement|saas|crm|erp|analytics|analytique|tableau de bord|dashboard)\b/i.test(p)) {
    if (/\b(sombre|dark|linear|vercel|ia\b|ai\b|dev|code)\b/i.test(p)) {
      return DESIGN_SYSTEMS["dark-linear"];
    }
    return DESIGN_SYSTEMS["saas-stripe"];
  }
  if (/\b(linear|vercel|raycast|outil ia|plateforme ia|dark saas)\b/i.test(p)) {
    return DESIGN_SYSTEMS["dark-linear"];
  }
  if (/\b(apple|iphone|macbook|tech minimal|hardware|gadget|smartphone)\b/i.test(p)) {
    return DESIGN_SYSTEMS["apple-minimal"];
  }
  if (/\b(luxe|mode|v[eê]tement|bijou|parfum|beaut[eé]|cosm[eé]tique|dior|chanel|mariage|haute couture)\b/i.test(p)) {
    return DESIGN_SYSTEMS["luxury-editorial"];
  }
  if (/\b(restaurant|caf[eé]|boulangerie|p[aâ]tisserie|pizza|burger|cuisine|traiteur|menu|plat|gastronomie|food)\b/i.test(p)) {
    return DESIGN_SYSTEMS["gastronomy-warm"];
  }
  if (/\b(finance|banque|revolut|budget|comptab|crypto|bourse|investissement|portefeuille|d[eé]pense|devise)\b/i.test(p)) {
    return DESIGN_SYSTEMS["fintech-revolut"];
  }
  if (/\b(spotify|musique|audio|podcast|streaming|vid[eé]o|youtube|netflix|radio|playlist)\b/i.test(p)) {
    return DESIGN_SYSTEMS["spotify-media"];
  }
  if (/\b(notion|trello|kanban|t[aâ]che|todo|notes?|planning|agenda|calendrier|pomodoro|productivit[eé]|gestion de projet)\b/i.test(p)) {
    return DESIGN_SYSTEMS["notion-workspace"];
  }
  if (/\b([eé]cole|universit[eé]|formation|cours|e-?learning|[eé]tudiant|lyc[eé]e|coll[eè]ge|quiz|examen|professeur|académie)\b/i.test(p)) {
    return DESIGN_SYSTEMS["edtech-university"];
  }
  if (/\b(sant[eé]|clinique|h[oô]pital|m[eé]decin|docteur|pharmacie|spa|bien-[eê]tre|dentiste|m[eé]dical)\b/i.test(p)) {
    return DESIGN_SYSTEMS["health-wellness"];
  }
  if (/\b(immobilier|maison|appartement|villa|architecte|construction|location|agence immobili[eè]re)\b/i.test(p)) {
    return DESIGN_SYSTEMS["real-estate-pro"];
  }
  if (/\b(gaming|jeu|esport|sport|fitness|salle de sport|musculation|auto|voiture|moto)\b/i.test(p)) {
    return DESIGN_SYSTEMS["gaming-creator"];
  }
  if (/\b(boutique|shop|magasin|panier|produit|vendre|vente)\b/i.test(p)) {
    return DESIGN_SYSTEMS["shopify-boutique"];
  }

  return DESIGN_SYSTEMS["agency-portfolio"];
}

export function listDesignSystemsSummary(): string {
  return Object.values(DESIGN_SYSTEMS)
    .map((d) => `- \`${d.id}\` (${d.inspiredBy}) : ${d.name}`)
    .join("\n");
}
