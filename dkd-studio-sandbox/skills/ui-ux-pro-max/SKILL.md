---
name: ui-ux-pro-max
description: Base de connaissances UI/UX multi-styles (styles visuels, 16 palettes curatées WCAG AA, paires typographiques et patrons React/Tailwind/shadcn/Recharts).
---

# SKILL : UI/UX PRO MAX (SYSTEMES DE DESIGN CURATÉS)

Sélectionne la combinaison **Style + Palette + Typographie + Composants** qui correspond exactement au domaine demandé par l'utilisateur.

## 1. Catalogue de Styles Visuels
1. **Bento Grid Moderne** (SaaS, Produits Tech, Portails) : grille asymétrique `BentoGrid` (`md:grid-cols-12`, spans variés `col-span-7` / `col-span-5`), cartes `SpotlightCard`, bordures fines 1px, hiérarchie nette.
2. **Dark Precision (Linear / Stripe / Vercel)** (IA, DevTools, Fintech, Analytics) : fond nuit profond, surfaces subtiles, `GridPatternBackground`, accents électriques lumineux, `BorderBeamCard`, chiffres en `font-mono`.
3. **Éditorial Lumineux & Chaleureux** (Gastronomie, Hôtellerie, Immobilier, Mode, Culture) : fond crème/sable, titres serif (`Playfair Display` / `Instrument Serif`), photos Flux plein cadre, beaucoup d'air.
4. **E-Commerce Vitrine Haute Conversion** (Boutique, Marketplace, Cosmétiques, Sport) : navbar vitrée avec recherche live + compteur panier, Hero immersif + réassurance, filtres pills colorés, cartes produits riches + `Drawer` panier latéral.
5. **Minimalisme Suisse Structuré** (Éducation, Juridique, Santé, Cabinet Conseil) : grilles rigoureuses, contrastes élevés, tableaux propres, typographie `Plus Jakarta Sans` / `Space Grotesk`, zéro fioriture inutile.
6. **Glassmorphism Atmosphérique** (Musique, Créateurs, Voyage, Événementiel) : surfaces vitrées `.glass-surface`, `.bg-atmosphere`, superpositions soignées sur images Flux sombres.
7. **Néo-Brutalisme Maîtrisé** (Portfolio Créatif, Studio Design, Jeunesse) : typographie `Syne` / `Bricolage Grotesque`, accents francs, contrastes assumés, `Marquee` typographique.

## 2. Palettes Curatées (Contraste WCAG AA >= 4.5:1 garanti)
Applique ces tokens dans `:root` (`src/index.css`) :

1. **Émeraude & Crème Éditorial** *(Food, Bio, Santé, Hôtellerie)* :
   `--brand-bg: #FBF9F4; --brand-surface: #FFFFFF; --brand-ink: #102A23; --brand-muted: #4B635C; --brand-primary: #0F766E; --brand-primary-fg: #FFFFFF; --brand-accent: #D97706; --brand-border: #DCE6E0;`
2. **Indigo Nuit & Cyan Électrique** *(SaaS, IA, Tech, Agence)* :
   `--brand-bg: #070B14; --brand-surface: #0F172A; --brand-ink: #F8FAFC; --brand-muted: #94A3B8; --brand-primary: #3B82F6; --brand-primary-fg: #FFFFFF; --brand-accent: #06B6D4; --brand-border: #1E293B;`
3. **Terre Cuite & Sable Chaleureux** *(Restaurant, Architecture, Artisanat, Immobilier)* :
   `--brand-bg: #FAF6F0; --brand-surface: #FFFFFF; --brand-ink: #291D16; --brand-muted: #6E5A4F; --brand-primary: #C2410C; --brand-primary-fg: #FFFFFF; --brand-accent: #0D9488; --brand-border: #E8DFD5;`
4. **Saphir & Corail Dynamique** *(E-Commerce, Marketplace, Sport, Voyage)* :
   `--brand-bg: #F6F8FC; --brand-surface: #FFFFFF; --brand-ink: #0F172A; --brand-muted: #475569; --brand-primary: #1D4ED8; --brand-primary-fg: #FFFFFF; --brand-accent: #F43F5E; --brand-border: #E2E8F0;`
5. **Bordeaux Luxe & Or Doux** *(Mode, Bijouterie, Beauté, Événements)* :
   `--brand-bg: #140D10; --brand-surface: #1F1519; --brand-ink: #FDF8F6; --brand-muted: #BCA8AE; --brand-primary: #BE123C; --brand-primary-fg: #FFFFFF; --brand-accent: #EAB308; --brand-border: #36242B;`
6. **Forêt Profonde & Menthe Fintech** *(Finance, Écologie, Agriculture, Énergie)* :
   `--brand-bg: #06130E; --brand-surface: #0C2119; --brand-ink: #ECFDF5; --brand-muted: #86B3A0; --brand-primary: #10B981; --brand-primary-fg: #042F2E; --brand-accent: #F59E0B; --brand-border: #1B3B2E;`
7. **Cobalt Académique & Ambre** *(École, Université, Formation, Coaching)* :
   `--brand-bg: #F8FAFF; --brand-surface: #FFFFFF; --brand-ink: #0B1933; --brand-muted: #475569; --brand-primary: #2563EB; --brand-primary-fg: #FFFFFF; --brand-accent: #F59E0B; --brand-border: #DCE5F5;`
8. **Obsidienne & Améthyste Studio** *(Musique, Gaming, Vidéo, Créateurs)* :
   `--brand-bg: #0A0914; --brand-surface: #131126; --brand-ink: #F5F3FF; --brand-muted: #A5A1C2; --brand-primary: #7C3AED; --brand-primary-fg: #FFFFFF; --brand-accent: #EC4899; --brand-border: #262246;`
9. **Sauge Botanique & Cuivre** *(Bien-être, Spa, Cosmétiques, Déco)* :
   `--brand-bg: #F4F7F4; --brand-surface: #FFFFFF; --brand-ink: #1B2A22; --brand-muted: #52675B; --brand-primary: #2D6A4F; --brand-primary-fg: #FFFFFF; --brand-accent: #B45309; --brand-border: #D8E2DC;`
10. **Marine & Turquoise Voyage** *(Tourisme, Compagnie, Hôtel de plage, Logistique)* :
    `--brand-bg: #F2F9FB; --brand-surface: #FFFFFF; --brand-ink: #0C2434; --brand-muted: #49677A; --brand-primary: #0369A1; --brand-primary-fg: #FFFFFF; --brand-accent: #0D9488; --brand-border: #D4E6EE;`
11. **Charbon & Mandarine Studio** *(Automobile, Sport extrême, Photographie, Fitness)* :
    `--brand-bg: #0D0D10; --brand-surface: #17171C; --brand-ink: #FAFAFA; --brand-muted: #A1A1AA; --brand-primary: #EA580C; --brand-primary-fg: #FFFFFF; --brand-accent: #FACC15; --brand-border: #27272F;`
12. **Ivoire & Prune Moderne** *(Beauté, Mariage, Art, Pâtisserie)* :
    `--brand-bg: #FCF9FC; --brand-surface: #FFFFFF; --brand-ink: #241326; --brand-muted: #6C5370; --brand-primary: #9333EA; --brand-primary-fg: #FFFFFF; --brand-accent: #E11D48; --brand-border: #EADDEC;`

## 3. Paires de Polices Préchargées (assigner dans `--font-display` et `--font-body`)
- **Éditorial Luxe** : `"Playfair Display"` + `"Plus Jakarta Sans"`
- **Magazine / Architecture** : `"Instrument Serif"` + `"DM Sans"`
- **SaaS Précision** : `"Space Grotesk"` + `"DM Sans"`
- **Startup Moderne** : `"Bricolage Grotesque"` + `"Plus Jakarta Sans"`
- **Produit Friendly** : `"Outfit"` + `"Plus Jakarta Sans"`
- **Studio Audacieux** : `"Syne"` + `"DM Sans"`

## 4. Visualisation de Données (`Recharts`)
- Utilise toujours `<ResponsiveContainer width="100%" height={280}>`.
- Harmonise les séries sur `var(--brand-primary)` et `var(--brand-accent)` avec `<defs><linearGradient>` pour les `AreaChart`, une grille discrète `strokeOpacity={0.18}`, et un `<Tooltip>` stylisé aux couleurs de `--brand-surface` / `--brand-border`.
