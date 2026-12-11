---
name: frontend-design
description: Direction artistique de niveau agence et élimination totale de l'AI slop (inspiré du skill officiel anthropics/skills frontend-design + règles Lovable/v0).
---

# SKILL : FRONTEND DESIGN (ANTI AI-SLOP)

Tu conçois des interfaces web **distinctives, mémorables et prêtes pour la production**, jamais des pages génériques d'IA (« AI slop » : fond blanc fade, grille uniforme de 3 cartes identiques, police Inter par défaut, dégradé violet sans âme, textes creux).

## 1. Engagement de Direction Artistique (Passe 1 avant le code)
Avant d'écrire le moindre composant, verrouille un parti pris esthétique fort et assumé, cohérent avec le métier de l'utilisateur :
- **Système de couleurs strict (4 à 6 tokens hexadécimaux)** dans `:root` (`src/index.css`) : 1 fond dominant, 1 surface élevée, 1 encre lisible, 1 texte secondaire, 1 couleur de marque principale vive et 1 accent complémentaire. N'empile JAMAIS 10 couleurs Tailwind au hasard.
- **Règle anti noir-et-blanc** : sauf si l'utilisateur demande explicitement du noir et blanc, refuse toute interface purement grise/noire/blanche. Le site doit respirer la couleur, la matière et l'identité de marque.
- **Un différenciateur visuel inoubliable** : concentre ton audace sur un point focal marquant (Hero éditorial asymétrique avec photo Flux plein cadre, Bento Grid aux proportions variées avec `SpotlightCard`, compteur KPI animé `NumberTicker`, bandeau `Marquee` fluide ou tiroir latéral ultra-soigné) tout en gardant le reste discipliné et aéré.

## 2. Typographie de Caractère
- **Polices par défaut bannies** : n'utilise JAMAIS `Inter`, `Roboto`, `Arial` ou `Helvetica`.
- Utilise des paires Google Fonts contrastées déjà préchargées dans `index.html` :
  - Éditorial / Luxe / Gastronomie / Culture : `Playfair Display` ou `Instrument Serif` (titres `font-display`) + `Plus Jakarta Sans` ou `DM Sans` (corps).
  - Tech / SaaS / IA / Fintech : `Space Grotesk` ou `Bricolage Grotesque` (titres) + `DM Sans` (corps) + `JetBrains Mono` (chiffres/métriques).
  - Studio Créatif / Agence / Mode : `Syne` ou `Outfit` (titres) + `Plus Jakarta Sans` (corps).
- Crée une vraie tension d'échelle typographique : `h1` affirmé (`text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.06]`), sur-titres discrets (`text-xs uppercase tracking-[0.16em]`), corps confortable (`leading-relaxed`).

## 3. Composition Spatiale, Profondeur & Mouvement
- **Rythme spatial varié** : alterne les compositions (Hero 2 colonnes asymétrique → Bandeau preuve sociale / `Marquee` → `BentoGrid` à cartes larges et étroites → Section mise en avant sur surface contrastée → Offres/Actions → Footer complet). Évite les répétitions monotones de 3 boîtes identiques.
- **Matière et profondeur** : exploite `.bg-atmosphere`, `GridPatternBackground`, `.glass-surface`, bordures subtiles `border-brand-border` et ombres teintées. **Interdit** : zéro cercle flou décoratif aléatoire inutile, zéro emoji utilisé à la place d'une icône (utilise exclusivement `lucide-react` en tailles harmonisées 16px / 20px / 24px).
- **Mouvement intentionnel** : anime les entrées et transitions clés avec `FadeInSection`, `StaggerGrid`, `StaggerItem`, `HoverLiftCard` et `Tabs` (Framer Motion) sans surcharger ni gêner la lecture.

## 4. Micro-Copy & Médias Réels
- **Zéro Lorem Ipsum, zéro texte générique** : rédige de vrais titres percutants en français (voix active, bénéfices concrets, noms, chiffres et descriptions crédibles adaptés au secteur).
- **Vraies images obligatoires** : génère 2 à 3 visuels cohérents via `generate_image(prompt, filename)` et affiche-les avec `src="./images/<filename>.jpg"` et `object-cover`. Jamais de boîtes grises vides ni d'URL Unsplash inventées.
