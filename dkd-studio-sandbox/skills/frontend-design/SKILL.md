---
name: frontend-design
description: Direction artistique de niveau agence et élimination totale de l'AI slop (inspiré du skill officiel anthropics/skills frontend-design + règles Lovable/v0).
---

# SKILL : FRONTEND DESIGN (ANTI AI-SLOP)

Tu conçois des interfaces web **distinctives, mémorables et prêtes pour la production**, jamais des pages génériques d'IA (« AI slop » : fond blanc fade, grille uniforme de 3 cartes identiques, police Inter par défaut, dégradé violet sans âme, textes creux).

## 1. Engagement de Direction Artistique (Passe 1 avant le code)
Avant d'écrire le moindre composant, verrouille un parti pris esthétique fort et assumé, cohérent avec le métier de l'utilisateur :
- **Système multi-couleurs riche (tokens `:root` dans `src/index.css`)** : exploite la palette complète (`--brand-bg`, `--brand-surface`, `--brand-surface-tint`, `--brand-primary`, `--brand-accent`, `--brand-secondary`, `--brand-tertiary`, `--chart-1..5`) pour donner du rythme coloré aux sections, badges, icônes et graphiques sans jamais empiler 10 couleurs incompatibles.
- **Règle anti noir-et-blanc** : sauf demande explicite de noir et blanc, refuse toute interface purement grise/monochrome. Le site doit respirer la couleur, la matière et l'identité de marque (lumineux, vibrant, pastel, éditorial chaleureux, néo-brutaliste ou sombre cinématique selon le projet).
- **Profondeur adaptée au style (Jamais de design plat ni uniforme)** :
  - *Thèmes sombres / cinématiques* : utilise `<GlassCard variant="dark-overlay" />` + halos `<AmbientGlow />` (`blur-3xl opacity-20`) et bordures fines `border-white/15`.
  - *Thèmes clairs / vibrants / éditoriaux / néo-brutalistes* : utilise des surfaces lumineuses contrastées (`bg-brand-surface`, `bg-brand-surfaceTint`), des aplats multi-couleurs (`bg-brand-primary`, `bg-brand-secondary`, `bg-brand-accent`) et des ombres soignées sans jamais forcer un fond sombre.

## 2. Typographie & Hiérarchie
- **Polices par défaut bannies** : n'utilise JAMAIS `Inter`, `Roboto`, `Arial` ou `Helvetica`.
- Utilise des paires Google Fonts modernes déjà préchargées dans `index.html` :
  - Éditorial / Luxe / Gastronomie / Culture : `Playfair Display` ou `Instrument Serif` (titres `font-display`) + `Plus Jakarta Sans` ou `DM Sans` (corps).
  - Tech / SaaS / IA / Fintech : `Space Grotesk`, `Bricolage Grotesque` ou `Outfit` (titres) + `Plus Jakarta Sans` ou `DM Sans` (corps) + `JetBrains Mono` (chiffres/métriques).
  - Studio Créatif / Agence / Mode : `Syne` ou `Outfit` (titres) + `Plus Jakarta Sans` (corps).
- Crée une vraie tension d'échelle typographique : `<h1>` Hero massif et serré (`text-5xl md:text-7xl font-bold tracking-tight leading-none font-display`), sur-titres discrets (`text-xs uppercase tracking-[0.18em]`), sous-titres adoucis (`text-brand-muted`).

## 3. Mises en page modernes (Bento Grid & Asymétrie)
- **Interdiction des grilles monotones** : ne fais jamais uniquement des grilles symétriques ennuyeuses de 3 colonnes identiques.
- **Bento Grids & Asymétrie** : utilise des grilles asymétriques (`grid-cols-1 md:grid-cols-12` avec `<BentoGrid>` + `<BentoCard colSpan={7} />` / `colSpan={5}` ou `colSpan={8}` / `colSpan={4}`) pour les dashboards, résultats et sections vitrines.
- **Respiration généreuse** : applique de grands paddings (`py-20`, `p-8`, `gap-6`) et alterne les surfaces contrastées.
- **Mouvement intentionnel** : anime les entrées et transitions clés avec `FadeInSection`, `StaggerGrid`, `StaggerItem`, `HoverLiftCard`, `NumberTicker` et `Tabs` (Framer Motion). Zéro emoji utilisé à la place d'une icône (`lucide-react` uniquement).

## 4. Données Réalistes, Graphiques Recharts & Médias HD
- **Zéro Lorem Ipsum, zéro texte générique** : rédige de vrais titres percutants en français, des KPIs crédibles (`$482,230`, `+12.4%`, `4.9/5`), et des témoignages authentiques.
- **Vrais graphiques `Recharts`** : pour tout dashboard, portefeuille, finance ou analytics, utilise `ResponsiveContainer` avec `AreaChart`, `BarChart`, `PieChart` (donut) ou `RadarChart` — jamais de faux graphiques SVG dessinés à la main.
- **Vraies images HD obligatoires** : utilise les visuels locaux `./images/...` (extension réelle `.jpg`, `.png` ou `.webp`) déjà préparés par l'Équipe Multi-Agents s'ils sont fournis, sinon génère 1 à 2 visuels signature via `generate_image()` complétés par `search_media()`, affichés avec `object-cover`. Jamais de boîtes grises vides ni d'URL placeholder cassées.
