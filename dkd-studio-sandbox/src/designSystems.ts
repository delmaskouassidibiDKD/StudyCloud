/**
 * ============================================================================
 * DKD STUDIO — BIBLIOTHÈQUE OPEN DESIGN (29 DESIGN SYSTEMS : DESIGN.md + TOKENS)
 * ============================================================================
 * Inspiré directement du standard `nexu-io/open-design` (`DESIGN.md` + `tokens.css`) :
 *  - Verrouille une architecture visuelle, une palette multi-couleurs WCAG AA, une typographie
 *    et une anatomie de composants de niveau mondial (clair, vibrant, pastel, éditorial,
 *    néo-brutaliste, afro-tech solaire, sombre premium).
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
    recommendedComponents: ["GridPatternBackground", "GradientText", "BorderBeamCard", "BentoGrid", "SpotlightCard", "GlassCard", "AmbientGlow", "Marquee", "NumberTicker", "Accordion", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : AGENCE DIGITALE & PORTFOLIO AWARD
- **Atmosphère** : Nuit marine \`#070B14\`, surfaces \`#0F172A\`, bleu électrique \`#3B82F6\` + cyan \`#06B6D4\`, halos radiaux \`<AmbientGlow />\`, titres \`Bricolage Grotesque\`.
- **Anatomie** : Hero asymétrique sur \`<GridPatternBackground />\` avec \`<GradientText />\` + carte flottante \`<GlassCard />\` + \`<Marquee />\` clients/stack + \`<BentoGrid />\` réalisations (\`col-span-2\` / \`row-span-2\`) + Tarifs Mensuel/Annuel + FAQ \`<Accordion />\` + Devis validé avec \`<ToastBanner />\`.`,
  },

  "wealth-novara": {
    id: "wealth-novara",
    name: "Conseil Patrimonial & Fintech Éditoriale",
    inspiredBy: "Novara Wealth Advisory / Private Banking",
    category: "saas",
    theme: {
      displayFont: "Plus Jakarta Sans",
      bodyFont: "DM Sans",
      bg: "#F3F8F9",
      surface: "#FFFFFF",
      ink: "#09212C",
      muted: "#4A6673",
      primary: "#0E7490",
      primaryFg: "#FFFFFF",
      accent: "#5EEAD4",
      border: "#D5E6EA",
    },
    recommendedComponents: ["GlassCard", "AmbientGlow", "BentoGrid", "StatCard", "NumberTicker", "Tabs", "Modal", "Accordion", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : PATRIMOINE & FINANCE ÉDITORIALE (STYLE NOVARA)
- **Atmosphère Hybride Haute Couture** : Hero plein cadre sombre océanique (\`#071A24\`) avec photo montagne/paysage en arrière-plan (\`object-cover\`) + voile dégradé sombre + **carte Glassmorphism flottante** (\`bg-white/10 backdrop-blur-md border border-white/15\`) contenant un **vrai graphique \`Recharts\` \`AreaChart\`** (portefeuille \`$482,230\`, \`+12.4%\`, sélecteur 12 mois + 3 mini-KPIs verre), puis transition fluide vers des sections claires aérées \`#F3F8F9\`.
- **Anatomie Obligatoire** :
  1. **Navbar vitrée** sur le Hero sombre : logo minimal + 5 liens texte nets + CTA pill turquoise clair (\`#A5F3FC\` texte \`#071A24\`).
  2. **Hero 2 colonnes sur fond photo immersif** : à gauche sur-titre discret + titre massif \`text-5xl md:text-7xl font-bold tracking-tight leading-none\` + 2 CTA (*Réserver un appel* + *Voir la démo*) + 3 piliers confiance ; à droite la **GlassCard Portefeuille interactive avec \`Recharts\` \`AreaChart\`**.
  3. **Bandeau Services asymétrique** (5 cartes aérées \`bg-[#EAF3F5]/80\` avec icônes Lucide fines et flèche action ouvrant une \`<Modal />\` détail).
  4. **Bento Split Éditorial** (\`col-span-8\` bannière photo plein cadre \`./images/feature-showcase.jpg\` avec texte & CTA + \`col-span-4\` carte témoignage carrousel interactif).
  5. **Bandeau Preuve Sociale 4 KPIs** (\`1 200+ Clients\`, \`4.9/5 Note\`, \`750 M€ Gérés\`, \`15+ Ans\`) + Footer minimaliste.`,
  },

  "finance-cockpit": {
    id: "finance-cockpit",
    name: "Cockpit Finances Personnelles (Bento Glass Dark/Light)",
    inspiredBy: "Personal Finance Cockpit / Monarch / Copilot",
    category: "saas",
    theme: {
      displayFont: "Plus Jakarta Sans",
      bodyFont: "DM Sans",
      bg: "#07131E",
      surface: "#0D1E2E",
      ink: "#F0F9FF",
      muted: "#8BA7BC",
      primary: "#22D3EE",
      primaryFg: "#042F2E",
      accent: "#38BDF8",
      border: "#1A3347",
    },
    recommendedComponents: ["GlassCard", "AmbientGlow", "BentoGrid", "StatCard", "NumberTicker", "Tabs", "Modal", "Input", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : COCKPIT FINANCES PERSONNELLES (BENTO GLASS)
- **Atmosphère** : Océan nocturne \`#07131E\` avec halos radiaux cyan/turquoise (\`<AmbientGlow />\`, \`blur-3xl opacity-20\`), cartes verre \`bg-white/[0.06] backdrop-blur-md border border-white/10\` ET bouton fonctionnel **Thème Sombre / Clair** en haut à droite !
- **Anatomie Bento Grid Obligatoire (\`grid-cols-1 lg:grid-cols-12 gap-6\`)** :
  1. **Topbar Cockpit** : logo + navigation \`<Tabs />\` (*Tableau de bord / Structure / Coûts / Budget*) + sélecteur d'année (*2025 / 2026 / 2027*) qui recalcule les graphiques + bouton **+ Opération** (\`<Modal />\`) + toggle Clair/Sombre.
  2. **Ligne 1 Bento (3 blocs asymétriques)** :
     - \`lg:col-span-4\` : Carte **Solde & Flux total** (\`$2,102\` / \`$19,948\`) avec mini \`Recharts\` \`AreaChart\` + bloc **Objectifs (Goals)** avec barres de progression colorées (%).
     - \`lg:col-span-5\` : Carte **Entrées (Inflow)** avec \`Recharts\` \`BarChart\` 12 mois (mois actifs surlignés en cyan lumineux).
     - \`lg:col-span-3\` : Carte **Structure** avec \`Recharts\` \`RadarChart\` (5 axes : Épargne, Investissement, Quotidien, Loisirs, Réserve).
  3. **Ligne 2 Bento** :
     - \`lg:col-span-5\` : **Budget** avec donut \`Recharts\` \`PieChart\` (\`innerRadius\`) + barres de répartition.
     - \`lg:col-span-4\` : **Coûts par catégorie** avec donut \`PieChart\` + légende chiffrée \`tabular-nums\`.
     - \`lg:col-span-3\` : **Plans Annuels** avec \`BarChart\` comparatif + ajout transaction persisté \`localStorage\`.`,
  },

  "fashion-veora": {
    id: "fashion-veora",
    name: "Boutique Mode & Streetwear Éditoriale",
    inspiredBy: "Véora / Gymshark / Minimal Lavender D2C",
    category: "commerce",
    theme: {
      displayFont: "Outfit",
      bodyFont: "Plus Jakarta Sans",
      bg: "#FAF9FE",
      surface: "#FFFFFF",
      ink: "#151226",
      muted: "#64617A",
      primary: "#7C3AED",
      primaryFg: "#FFFFFF",
      accent: "#A78BFA",
      border: "#EAE6F7",
    },
    recommendedComponents: ["HoverLiftCard", "GlassCard", "Tabs", "Drawer", "Modal", "Badge", "NumberTicker", "EmptyState", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : MODE & STREETWEAR ÉDITORIAL (STYLE VÉORA)
- **Atmosphère** : Porcelaine ultra-pure \`#FAF9FE\`, cartes blanches nettes \`#FFFFFF\`, lavande-violet signature \`#7C3AED\` + accent pastel \`#A78BFA\`, typographie massive \`Outfit\`.
- **Anatomie Obligatoire** :
  1. **Navbar épurée** : logo géométrique + 5 liens centrés + icônes recherche live, favoris et panier avec badge compteur ouvrant le \`<Drawer />\`.
  2. **Hero Éditorial 2 colonnes (\`py-16 lg:py-24\`)** : à gauche sur-titre discret + titre massif \`text-5xl md:text-7xl font-bold tracking-tight leading-none\` avec mot-clé accentué en \`text-brand-primary\` + 2 CTA (*Découvrir la boutique* pill violet + *Voir la collection*) + 4 engagements en bas (Livraison, Paiement sécurisé, Retours, Support 24/7) ; à droite visuel mode HD plein cadre (\`./images/hero-main.jpg\`) sur forme lavande douce.
  3. **Section Catégories visuelles (4 cartes carrées cliquables)** qui filtrent instantanément le catalogue (*Femme / Homme / Accessoires / Chaussures*).
  4. **Grille Best Sellers (4 colonnes)** : cartes aérées avec fond studio clair, badge promo \`-20 %\`, cœur favori, prix + prix barré, étoiles + nombre d'avis, bouton **Ajouter** + clic pour \`<Modal />\` choix taille (S/M/L/XL).
  5. **Bannière Éditoriale Sombre (\`bg-[#241547] text-white rounded-3xl\`)** : visuel \`./images/feature-showcase.jpg\` + promesse marque + 3 KPIs alignés à droite (\`10K+ Clients\`, \`500+ Pièces\`, \`Livraison Mondiale\`) + Footer structuré avec newsletter.`,
  },

  "agency-bili": {
    id: "agency-bili",
    name: "Agence Croissance Digitale Cinématique (Dark Amber)",
    inspiredBy: "Bili. Digital Agency / Awwwards Dark Editorial",
    category: "editorial",
    theme: {
      displayFont: "Outfit",
      bodyFont: "Plus Jakarta Sans",
      bg: "#0B0908",
      surface: "#161210",
      ink: "#FAF7F5",
      muted: "#A89B93",
      primary: "#F97316",
      primaryFg: "#09090B",
      accent: "#FB923C",
      accentFg: "#09090B",
      border: "#2B221D",
    },
    recommendedComponents: ["GlassCard", "AmbientGlow", "BentoGrid", "SpotlightCard", "Marquee", "NumberTicker", "Modal", "Accordion", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : AGENCE CROISSANCE CINÉMATIQUE (STYLE BILI.)
- **Atmosphère** : Obsidienne chaude \`#0B0908\` + halos lumineux ambre/orange brûlé (\`<AmbientGlow />\`, \`blur-3xl opacity-20\`) + cartes contraste élevé crème \`#FAF6F2\` et verre fumé \`bg-white/10 backdrop-blur-md border border-white/15\`.
- **Anatomie Obligatoire** :
  1. **Hero Cinématique Plein Cadre (\`rounded-3xl overflow-hidden\`)** : photo éditoriale sombre/ambrée en fond (\`./images/hero-main.*\`) avec dégradé lisible, navbar pilule flottante en haut, titre monumental \`text-5xl md:text-7xl font-bold tracking-tight leading-none\` à gauche, **carte contact Glassmorphism flottante** à droite, et **2 tuiles KPI en bas à gauche** (1 crème \`500+ Projets\`, 1 verre \`98 % Rétention\`) + 2 CTA (*Démarrer un projet* + *Nos réalisations*).
  2. **Ruban Partenaires (\`<Marquee />\`)** discret sur fond noir.
  3. **Section À Propos en Bento Grid Asymétrique (\`grid-cols-1 lg:grid-cols-12 gap-6\`)** : grande image verticale \`lg:col-span-5\` (\`./images/feature-showcase.*\`) + \`lg:col-span-7\` texte stratégique + 2 blocs métriques contrastés (\`350+\` sur surface crème \`#FAF6F2\` texte sombre + \`400+\` sur visuel doré).
  4. **Section Services (3 blocs asymétriques)** : 1 bloc crème, 1 bloc orange signature \`bg-brand-primary text-brand-primaryFg\`, 1 bloc crème + clic ouvrant \`<Modal />\` étude de cas / devis + Footer.`,
  },

  "agency-cambased": {
    id: "agency-cambased",
    name: "Studio Produits Digitaux (Crisp White & Vermilion)",
    inspiredBy: "Cambased / Product Studio / Clean Orange Agency",
    category: "editorial",
    theme: {
      displayFont: "Plus Jakarta Sans",
      bodyFont: "DM Sans",
      bg: "#FFFFFF",
      surface: "#F9FAFB",
      ink: "#111827",
      muted: "#4B5563",
      primary: "#FF5C00",
      primaryFg: "#09090B",
      accent: "#FB923C",
      accentFg: "#09090B",
      secondary: "#2563EB",
      tertiary: "#10B981",
      border: "#E5E7EB",
    },
    recommendedComponents: ["BentoGrid", "HoverLiftCard", "StatCard", "NumberTicker", "Tabs", "Modal", "Accordion", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : STUDIO PRODUITS DIGITAUX (STYLE CAMBASED)
- **Atmosphère** : Blanc pur lumineux \`#FFFFFF\`, noir typographique net \`#111827\`, vermillon énergique \`#FF5C00\` en accent chirurgical (mot-clé du titre, CTA pill, formes géométriques douces, bandeau final).
- **Anatomie Obligatoire** :
  1. **Navbar blanche ultra-propre** : logo géométrique orange + liens simples + CTA orange *Nous contacter* (\`<Modal />\`).
  2. **Hero Split Asymétrique (\`py-20\`)** : à gauche titre massif \`text-5xl md:text-7xl font-bold tracking-tight leading-none\` avec ligne centrale en \`text-brand-primary\` + sous-titre aéré + bouton pill orange avec flèche circulaire ; à droite visuel produit/3D HD (\`./images/hero-main.jpg\`) sur forme courbe orange signature.
  3. **Bandeau 3 Piliers Horizontaux** (Web / Mobile / UI-UX) séparés par filets fins \`divide-x\`.
  4. **Section Équipe & Valeurs (2 colonnes)** : checklist 4 points orange + photo équipe (\`./images/feature-showcase.jpg\`) avec **badge flottant orange \`8+ Ans d'expérience\`**.
  5. **Portfolio « Projets Sélectionnés »** filtrable par \`<Tabs />\` (3–6 études de cas cliquables en \`<Modal />\`) + **Bannière CTA plein cadre orange \`#FF5C00\`** + **Bandeau 4 KPIs en bas** (\`120+ Clients\`, \`250+ Projets\`, \`8+ Ans\`, \`25+ Experts\`).`,
  },

  "vibrant-pop-studio": {
    id: "vibrant-pop-studio",
    name: "Pop Vibrant & Multicolore (Joyeux & Expressif)",
    inspiredBy: "Figma / Framer / Duolingo Pop",
    category: "editorial",
    theme: {
      displayFont: "Bricolage Grotesque",
      bodyFont: "Plus Jakarta Sans",
      bg: "#FFFBF5",
      surface: "#FFFFFF",
      surfaceTint: "#FFF1F2",
      ink: "#18181B",
      muted: "#52525B",
      primary: "#FF4D6D",
      primaryFg: "#FFFFFF",
      accent: "#F59E0B",
      accentFg: "#09090B",
      secondary: "#2563EB",
      secondaryFg: "#FFFFFF",
      tertiary: "#10B981",
      chartColors: ["#FF4D6D", "#2563EB", "#F59E0B", "#10B981", "#8B5CF6"],
      border: "#F1E6D8",
    },
    recommendedComponents: ["BentoGrid", "HoverLiftCard", "Badge", "Tabs", "Marquee", "StatCard", "Modal", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : POP VIBRANT & MULTICOLORE
- **Atmosphère** : Fond crème chaud \`#FFFBF5\`, blocs de couleurs joyeux et harmonisés (Corail \`#FF4D6D\`, Cobalt \`#2563EB\`, Ambre \`#F59E0B\`, Émeraude \`#10B981\`). ZÉRO fond noir ou gris triste !
- **Règles Visuelles** :
  - Alterne les sections entre fond crème, surfaces blanches nettes et bandeaux colorés \`bg-brand-surfaceTint\`, \`bg-brand-primary text-brand-primaryFg\` et \`bg-brand-secondary text-brand-secondaryFg\`.
  - Donne à chaque catégorie / carte Bento sa propre pastille colorée (\`primary\`, \`secondary\`, \`accent\`, \`tertiary\`).
  - Cartes généreusement arrondies (\`rounded-3xl\`), ombres colorées légères, typographie expressive \`Bricolage Grotesque\`.`,
  },

  "pastel-creative": {
    id: "pastel-creative",
    name: "Pastel Moderne & Aérien (Créatif & Doux)",
    inspiredBy: "Arc / Craft / Pitch",
    category: "workspace",
    theme: {
      displayFont: "Outfit",
      bodyFont: "Plus Jakarta Sans",
      bg: "#FAF8FF",
      surface: "#FFFFFF",
      surfaceTint: "#F3EEFF",
      ink: "#1E1B4B",
      muted: "#5B5478",
      primary: "#7C3AED",
      primaryFg: "#FFFFFF",
      accent: "#FB7185",
      accentFg: "#09090B",
      secondary: "#06B6D4",
      secondaryFg: "#09090B",
      tertiary: "#10B981",
      chartColors: ["#7C3AED", "#FB7185", "#06B6D4", "#10B981", "#F59E0B"],
      border: "#E9E1FA",
    },
    recommendedComponents: ["BentoGrid", "Card", "Badge", "Tabs", "StatCard", "HoverLiftCard", "Modal", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : PASTEL MODERNE & AÉRIEN
- **Atmosphère** : Lavande ivoire ultra-douce \`#FAF8FF\`, cartes blanches flottantes à ombres diffuses, accents vibrants harmonisés (Violet \`#7C3AED\`, Pêche-Corail \`#FB7185\`, Cyan \`#06B6D4\`, Menthe \`#10B981\`).
- **Règles Visuelles** :
  - Utilise des halos pastel doux en haut de page (\`.bg-atmosphere\`) et des badges pastel multi-teintes (\`primary\`, \`accent\`, \`secondary\`, \`tertiary\`).
  - Évite tout fond noir : conserve la légèreté, la clarté et un contraste texte \`#1E1B4B\` irréprochable.`,
  },

  "editorial-warm": {
    id: "editorial-warm",
    name: "Éditorial Chaleureux & Magazine",
    inspiredBy: "Monocle / Kinfolk / Substack",
    category: "editorial",
    theme: {
      displayFont: "Playfair Display",
      bodyFont: "DM Sans",
      bg: "#FBF8F3",
      surface: "#FFFFFF",
      surfaceTint: "#F4EDE1",
      ink: "#1C1917",
      muted: "#57534E",
      primary: "#C2410C",
      primaryFg: "#FFFFFF",
      accent: "#15803D",
      accentFg: "#FFFFFF",
      secondary: "#3730A3",
      secondaryFg: "#FFFFFF",
      tertiary: "#D97706",
      chartColors: ["#C2410C", "#15803D", "#3730A3", "#D97706", "#0F766E"],
      border: "#E7DDD0",
    },
    recommendedComponents: ["Card", "BentoGrid", "Badge", "Tabs", "Accordion", "Modal", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : ÉDITORIAL CHALEUREUX & MAGAZINE
- **Atmosphère** : Papier crème \`#FBF8F3\`, encre charbon \`#1C1917\`, terracotta riche \`#C2410C\`, vert forêt \`#15803D\` et indigo profond \`#3730A3\`.
- **Règles Visuelles** :
  - Titres éditoriaux en \`Playfair Display\` (grands contrastes de taille), filets horizontaux fins \`border-brand-border\`, photos plein cadre non recouvertes de néons.
  - Ne mets PAS de Glassmorphism sombre : privilégie les surfaces papier, les encarts \`bg-brand-surfaceTint\` et une mise en page magazine asymétrique.`,
  },

  "neo-brutalist-bold": {
    id: "neo-brutalist-bold",
    name: "Néo-Brutaliste Coloré & Audacieux",
    inspiredBy: "Gumroad / Figma Config / Poolsuite",
    category: "editorial",
    theme: {
      displayFont: "Syne",
      bodyFont: "Space Grotesk",
      bg: "#FFFDF0",
      surface: "#FFFFFF",
      surfaceTint: "#FEF08A",
      ink: "#0F172A",
      muted: "#334155",
      primary: "#FF2E93",
      primaryFg: "#FFFFFF",
      accent: "#FACC15",
      accentFg: "#09090B",
      secondary: "#06B6D4",
      secondaryFg: "#09090B",
      tertiary: "#84CC16",
      chartColors: ["#FF2E93", "#06B6D4", "#FACC15", "#84CC16", "#7C3AED"],
      border: "#0F172A",
    },
    recommendedComponents: ["BentoGrid", "Card", "Badge", "Button", "Tabs", "Marquee", "Modal", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : NÉO-BRUTALISTE COLORÉ (STYLE GUMROAD / CONFIG)
- **Atmosphère** : Crème solaire \`#FFFDF0\`, bordures noires franches \`border-2 border-brand-ink\`, ombres nettes décalées \`shadow-[4px_4px_0_#0F172A]\`, color-blocking vif (Rose Pop \`#FF2E93\`, Jaune Électrique \`#FACC15\`, Cyan \`#06B6D4\`, Lime \`#84CC16\`).
- **Règles Visuelles** :
  - Jamais de flou glassmorphism : privilégie des aplats de couleurs franches, des badges contrastés texte noir sur jaune/cyan et une typographie géométrique percutante (\`Syne\`).`,
  },

  "saas-multi-accent": {
    id: "saas-multi-accent",
    name: "SaaS Clair Multi-Couleurs & Structuré",
    inspiredBy: "Attio / Cal.com / Stripe Crisp",
    category: "saas",
    theme: {
      displayFont: "Space Grotesk",
      bodyFont: "Plus Jakarta Sans",
      bg: "#F8FAFC",
      surface: "#FFFFFF",
      surfaceTint: "#EFF6FF",
      ink: "#0F172A",
      muted: "#475569",
      primary: "#2563EB",
      primaryFg: "#FFFFFF",
      accent: "#059669",
      accentFg: "#FFFFFF",
      secondary: "#7C3AED",
      secondaryFg: "#FFFFFF",
      tertiary: "#F59E0B",
      chartColors: ["#2563EB", "#059669", "#7C3AED", "#F59E0B", "#EC4899"],
      border: "#E2E8F0",
    },
    recommendedComponents: ["StatCard", "BentoGrid", "Card", "Tabs", "Badge", "Input", "Modal", "Drawer", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : SAAS CLAIR MULTI-COULEURS (ATTIO / STRIPE CRISP)
- **Atmosphère** : Fond lumineux \`#F8FAFC\`, cartes blanches nettes, bordures fines \`#E2E8F0\`, palette riche 4 couleurs (Cobalt \`#2563EB\`, Émeraude \`#059669\`, Violet \`#7C3AED\`, Ambre \`#F59E0B\`) pour différencier visuellement chaque KPI, statut et série graphique.
- **Règles Visuelles** :
  - Exploite \`--chart-1\` à \`--chart-5\` dans Recharts et des pastilles d'icônes colorées distinctes par section.
  - Ultra-lisible, professionnel, moderne et lumineux par défaut.`,
  },

  "campus-edtech-bright": {
    id: "campus-edtech-bright",
    name: "Campus & Éducation Dynamique",
    inspiredBy: "Duolingo / Brilliant / StudyCloud",
    category: "services",
    theme: {
      displayFont: "Bricolage Grotesque",
      bodyFont: "Plus Jakarta Sans",
      bg: "#F7FAFF",
      surface: "#FFFFFF",
      surfaceTint: "#EEF2FF",
      ink: "#0F172A",
      muted: "#475569",
      primary: "#4F46E5",
      primaryFg: "#FFFFFF",
      accent: "#10B981",
      accentFg: "#09090B",
      secondary: "#F97316",
      secondaryFg: "#09090B",
      tertiary: "#EC4899",
      chartColors: ["#4F46E5", "#10B981", "#F97316", "#EC4899", "#06B6D4"],
      border: "#DCE6F7",
    },
    recommendedComponents: ["StatCard", "BentoGrid", "Tabs", "Badge", "HoverLiftCard", "Modal", "EmptyState", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : CAMPUS & ÉDUCATION DYNAMIQUE
- **Atmosphère** : Bleu glacé ultra-clair \`#F7FAFF\`, couleurs motivantes par matière/module (Indigo \`#4F46E5\`, Succès Émeraude \`#10B981\`, Énergie Orange \`#F97316\`, Rose \`#EC4899\`).
- **Règles Visuelles** :
  - Barres de progression colorées, badges de réussite, cartes matières différenciées par teinte et graphiques Recharts vivants.`,
  },

  "beauty-atelier-rose": {
    id: "beauty-atelier-rose",
    name: "Atelier Beauté, Cosmétique & Bien-Être Lumineux",
    inspiredBy: "Glossier / Rhode / Aesop Bright",
    category: "commerce",
    theme: {
      displayFont: "Instrument Serif",
      bodyFont: "Plus Jakarta Sans",
      bg: "#FFF8F6",
      surface: "#FFFFFF",
      surfaceTint: "#FCE7F3",
      ink: "#27171D",
      muted: "#6B555D",
      primary: "#BE185D",
      primaryFg: "#FFFFFF",
      accent: "#EA580C",
      accentFg: "#FFFFFF",
      secondary: "#15803D",
      secondaryFg: "#FFFFFF",
      tertiary: "#D97706",
      chartColors: ["#BE185D", "#EA580C", "#15803D", "#D97706", "#7C3AED"],
      border: "#F3DDE2",
    },
    recommendedComponents: ["HoverLiftCard", "BentoGrid", "Drawer", "Modal", "Badge", "Tabs", "Marquee", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : ATELIER BEAUTÉ & COSMÉTIQUE LUMINEUX
- **Atmosphère** : Ivoire rosé \`#FFF8F6\`, rose framboise profond \`#BE185D\`, corail chaleureux \`#EA580C\`, vert botanique \`#15803D\` et typographie éditoriale \`Instrument Serif\`.
- **Règles Visuelles** :
  - Grandes photographies produits lumineuses, cartes douces arrondies, badges ingrédients botaniques colorés et tiroir panier fluide.`,
  },

  "afrotech-solar": {
    id: "afrotech-solar",
    name: "Afro-Tech Solaire & Contemporain",
    inspiredBy: "Paystack / Flutterwave / Wave Modern",
    category: "services",
    theme: {
      displayFont: "Space Grotesk",
      bodyFont: "Plus Jakarta Sans",
      bg: "#FFFDF8",
      surface: "#FFFFFF",
      surfaceTint: "#ECFDF5",
      ink: "#0F172A",
      muted: "#475569",
      primary: "#047857",
      primaryFg: "#FFFFFF",
      accent: "#EA580C",
      accentFg: "#FFFFFF",
      secondary: "#1D4ED8",
      secondaryFg: "#FFFFFF",
      tertiary: "#EAB308",
      chartColors: ["#047857", "#EA580C", "#1D4ED8", "#EAB308", "#7C3AED"],
      border: "#E5E7EB",
    },
    recommendedComponents: ["StatCard", "BentoGrid", "HoverLiftCard", "Badge", "Tabs", "Modal", "Marquee", "ToastBanner"],
    designMd: `# DESIGN SYSTEM : AFRO-TECH SOLAIRE & CONTEMPORAIN
- **Atmosphère** : Ivoire ensoleillé \`#FFFDF8\`, émeraude profonde \`#047857\`, ocre solaire \`#EA580C\`, bleu royal \`#1D4ED8\` et or chaleureux \`#EAB308\`.
- **Règles Visuelles** :
  - Alliance de rigueur fintech/mobile-money (FCFA / EUR / USD) et de chaleur solaire : cartes KPI colorées, graphiques Recharts multi-séries, confiance immédiate et responsive mobile-first irréprochable.`,
  },
};

export function resolveDesignSystemById(id: string): DesignSystemPreset | null {
  return DESIGN_SYSTEMS[String(id || "").trim().toLowerCase()] || null;
}

/**
 * Sélectionne automatiquement le Design System Open Design le plus pertinent pour la demande
 * (ou respecte le preset explicitement choisi par l'utilisateur depuis l'écran d'accueil).
 */
export function matchDesignSystemForPrompt(prompt: string, explicitPresetId?: string | null): DesignSystemPreset {
  if (explicitPresetId && explicitPresetId !== "auto") {
    const chosen = resolveDesignSystemById(explicitPresetId);
    if (chosen) return chosen;
  }

  const p = String(prompt || "").toLowerCase();
  const pWithoutUiMode = p.replace(
    /\b(?:dark|light|night)\s+mode\b|\bmode\s+(?:sombre|clair|nuit|dark|light|offline|hors-?ligne|plan|rapide|complet|[eé]dition)\b/gi,
    " "
  );

  // Styles expressifs / colorés explicitement demandés par l'utilisateur
  if (/\b(n[eé]o-?brutalis|brutalis|gumroad|pop art|comic|color-?block)\b/i.test(p)) {
    return DESIGN_SYSTEMS["neo-brutalist-bold"];
  }
  if (/\b(pastel|doux|lavande|kawaii|a[eé]rien|r[eê]veur)\b/i.test(p)) {
    return DESIGN_SYSTEMS["pastel-creative"];
  }
  if (/\b(multicolore|tr[eè]s color[eé]|beaucoup de couleurs?|pop vibrant|festif|joyeux|fun|ludique|[eé]v[eé]nementiel|festival)\b/i.test(p)) {
    return DESIGN_SYSTEMS["vibrant-pop-studio"];
  }
  if (/\b(afro-?tech|africain|abidjan|dakar|lagos|c[oô]te d'ivoire|fcfa|mobile money|wave|orange money|mtn momo)\b/i.test(p)) {
    return DESIGN_SYSTEMS["afrotech-solar"];
  }
  if (/\b(magazine|blog|journal|m[eé]dia|[eé]ditorial|litt[eé]raire|livre|librairie|newsletter|podcast culturel)\b/i.test(p)) {
    return DESIGN_SYSTEMS["editorial-warm"];
  }
  if (/\b(cosm[eé]tique|skincare|maquillage|salon de beaut[eé]|coiffure|institut|onglerie|soins? visage|glossier)\b/i.test(p) && !/\b(sombre|dark|noir)\b/i.test(p)) {
    return DESIGN_SYSTEMS["beauty-atelier-rose"];
  }

  // Correspondances explicites marques / styles majeurs
  if (/\b(novara|patrimoine|wealth|gestion de patrimoine|conseil financier|banque priv[eé]e|private bank|asset management)\b/i.test(p)) {
    return DESIGN_SYSTEMS["wealth-novara"];
  }
  if (/\b(personal finance|finances? personnelles?|suivi des d[eé]penses|cockpit financier|budget mensuel|gestion de budget|finance dashboard)\b/i.test(p)) {
    return DESIGN_SYSTEMS["finance-cockpit"];
  }
  if (/\b(v[eé]ora|streetwear|hoodie|sneaker|pr[eê]t-[aà]-porter|boutique de mode|v[eê]tements? modernes?|fashion store)\b/i.test(p)) {
    return DESIGN_SYSTEMS["fashion-veora"];
  }
  if (/\b(bili|growth agency|agence de croissance|studio cr[eé]atif sombre|dark agency)\b/i.test(p)) {
    return DESIGN_SYSTEMS["agency-bili"];
  }
  if (/\b(cambased|solutions? digitales?|web\s+(?:and|&|et)\s+mobile\s+solutions?|agence produit|product agency|studio digital clair|agence web moderne)\b/i.test(p)) {
    return DESIGN_SYSTEMS["agency-cambased"];
  }
  if (/\b(alibaba|amazon|jumia|aliexpress|cdiscount|marketplace|place de march[eé]|grossiste|fournisseur|multi-?vendeur|e-?commerce)\b/i.test(p)) {
    if (/\b(alibaba|amazon|jumia|aliexpress|marketplace|place de march[eé]|grossiste|fournisseur|multi-?vendeur)\b/i.test(p)) {
      return DESIGN_SYSTEMS["marketplace-alibaba"];
    }
    return DESIGN_SYSTEMS["shopify-boutique"];
  }
  if (/\b(airbnb|booking|h[oô]tel|voyage|s[eé]jour|tourisme|vol|location de vacances)\b/i.test(p)) {
    return DESIGN_SYSTEMS["travel-airbnb"];
  }
  if (/\b(stripe|factur|paiement|abonnement|saas|crm|erp|analytics|analytique|tableau de bord|dashboard)\b/i.test(p)) {
    if (/\b(finance|budget|d[eé]pense|tr[eé]sorerie|portefeuille|cashflow)\b/i.test(p)) {
      return DESIGN_SYSTEMS["finance-cockpit"];
    }
    if (/\b(sombre|dark|linear|vercel|ia\b|ai\b|dev|code)\b/i.test(p)) {
      return DESIGN_SYSTEMS["dark-linear"];
    }
    return DESIGN_SYSTEMS["saas-multi-accent"];
  }
  if (/\b(linear|vercel|raycast|outil ia|plateforme ia|dark saas)\b/i.test(p)) {
    return DESIGN_SYSTEMS["dark-linear"];
  }
  if (/\b(apple|iphone|macbook|tech minimal|hardware|gadget|smartphone)\b/i.test(p)) {
    return DESIGN_SYSTEMS["apple-minimal"];
  }
  if (/\b(luxe|bijou|parfum|dior|chanel|mariage|haute couture)\b/i.test(p)) {
    return DESIGN_SYSTEMS["luxury-editorial"];
  }
  if (/\b(beaut[eé]|soin)\b/i.test(p)) {
    return DESIGN_SYSTEMS["beauty-atelier-rose"];
  }
  if (/\b(mode|v[eê]tements?|fashion|chaussures?|accessoires?)\b/i.test(pWithoutUiMode)) {
    return DESIGN_SYSTEMS["fashion-veora"];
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
  if (/\b([eé]cole|universit[eé]|formation|cours|e-?learning|[eé]tudiant|lyc[eé]e|coll[eè]ge|quiz|examen|professeur|acad[eé]mie|campus)\b/i.test(p)) {
    return DESIGN_SYSTEMS["campus-edtech-bright"];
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
  if (/\b(agence|agency|studio|marketing|branding|portfolio|startup)\b/i.test(p)) {
    if (/\b(sombre|dark|noir|nuit|luxe|cin[eé]matique)\b/i.test(p)) {
      return DESIGN_SYSTEMS["agency-bili"];
    }
    return DESIGN_SYSTEMS["agency-cambased"];
  }

  // Fallback équilibré : thème sombre uniquement si demandé, sinon SaaS clair multi-couleurs lumineux
  if (/\b(sombre|dark|noir|nuit|cyber|n[eé]on)\b/i.test(p)) {
    return DESIGN_SYSTEMS["agency-portfolio"];
  }
  return DESIGN_SYSTEMS["saas-multi-accent"];
}

export function listDesignSystemsSummary(): string {
  return Object.values(DESIGN_SYSTEMS)
    .map((d) => `- \`${d.id}\` (${d.inspiredBy}) : ${d.name}`)
    .join("\n");
}
