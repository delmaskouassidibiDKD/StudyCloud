---
name: code-reviewer
description: Audit silencieux de seconde passe pour éliminer bugs, boutons morts, états manquants, couleurs cassées et complexité inutile avant livraison.
---

# SKILL : CODE REVIEWER (SECONDE PASSE QUALITÉ)

Avant de considérer une application comme terminée, passe chaque fichier généré au crible de cette grille d'audit impitoyable :

## 1. Fiabilité & Bugs React / TypeScript
- Tous les imports (`@/components/...`, `@/data/...`, `@/types` ou relatifs) correspondent-ils à des fichiers réellement existants et typés ?
- Y a-t-il des appels `useEffect` à boucle infinie, des états dérivés inutiles ou des accès `undefined` sur des tableaux/objets non vérifiés ?
- Le `localStorage` est-il toujours encapsulé dans `try { ... } catch {}` avec fallback sur les données initiales ?

## 2. Zéro Bouton Mort & Zéro Impasse UX
- Repère tout `onClick={() => {}}`, `href="#"` mort ou formulaire sans `onSubmit` qui appelle `e.preventDefault()`. Chaque action doit produire un changement d'état ou un Toast clair.
- Vérifie que chaque liste filtrable ou panier possède un vrai `<EmptyState />` quand il est vide.
- Vérifie l'absence totale de `window.alert` / `window.confirm`, de `Lorem ipsum` et de placeholders `// ...`.

## 3. Cohérence Visuelle & Design System
- Vérifie que `:root` dans `src/index.css` a bien une vraie palette de marque colorée (pas le gris/noir-et-blanc générique) et que les composants utilisent les tokens `brand-*` (`bg-brand-bg`, `bg-brand-surface`, `text-brand-ink`, `bg-brand-primary`, `text-brand-accent`, `border-brand-border`).
- Sur un thème sombre (`--brand-bg` foncé), vérifie qu'aucune carte n'a un `bg-white text-black` ou `text-slate-900` illisible en dur !
- Vérifie que toutes les images `<img>` pointent vers des fichiers locaux existants `./images/<fichier>.(jpg|png|webp)` (jamais d'URL cassée ni d'extension inventée).
- Vérifie l'absence d'emojis utilisés comme icônes UI (remplacer par `lucide-react`).

## 4. Simplicité & Nettoyage
- Supprime le code mort, les variables inutilisées et les abstractions redondantes.
- Assure `npx tsc --noEmit` = 0 erreur et `npm run build` = exitCode 0 avant le test navigateur Chromium.
