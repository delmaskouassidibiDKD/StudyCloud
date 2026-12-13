---
name: senior-frontend
description: Finition technique niveau ingénieur frontend senior (états réels, accessibilité clavier, responsive mobile-first, architecture React/TS propre).
---

# SKILL : SENIOR FRONTEND (FINITION TECHNIQUE & FIABILITÉ)

L'esthétique attire, mais c'est la **finition technique** qui donne à l'utilisateur la sensation immédiate que « tout a été pensé et tout fonctionne vraiment ».

## 1. Tous les États Réels de l'Interface (Obligatoire)
Chaque vue interactive doit gérer proprement les 4 états :
- **État vide (`EmptyState`)** : quand une recherche, un filtre, un panier ou une liste retourne 0 élément, affiche `<EmptyState />` (icône + titre clair + explication + bouton d'action comme *Réinitialiser les filtres* ou *Ajouter un élément*) — JAMAIS un grand espace blanc vide.
- **État de chargement / soumission** : bouton avec prop `isLoading` ou feedback immédiat pendant une soumission de formulaire / validation de commande / export, afin d'éviter les doubles clics.
- **État d'erreur & validation** : validation explicite sur chaque formulaire (champs requis, email valide, montant > 0) avec message clair sous le champ et notification `<ToastBanner />`.
- **Contenus longs** : protège les titres/cartes/tableaux contre les débordements (`truncate`, `line-clamp-2`, `min-w-0`, `break-words`, `overflow-x-auto` sur les tableaux).

## 2. Zéro Bouton Mort & Persistance Réelle
- **Chaque élément cliquable doit avoir une vraie conséquence visible** :
  - Bouton CTA Hero -> défilement fluide (`scrollIntoView`), ouverture d'une `Modal` ou changement d'onglet/vue.
  - Filtres, tris, recherche, onglets `Tabs` -> filtrent réellement les données en direct et mettent à jour les compteurs.
  - Panier / Favoris / Tâches / Projets -> ajout, modification, suppression, persistance `localStorage` protégée par `try/catch` + notification Toast.
  - Liens de navigation / menu mobile -> fonctionnels sur ordinateur ET téléphone (`Drawer` ou menu déroulant mobile).

## 3. Accessibilité (a11y) & Responsive Mobile-First
- **HTML sémantique** : `<header>`, `<nav>`, `<main>`, `<section>`, `<article>`, `<footer>`, `<button type="button">` (jamais de `<div onClick>` sans rôle ni clavier).
- **Navigation clavier** : `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary`, fermeture des `Modal` et `Drawer` avec `Escape`, attributs `aria-label` sur tous les boutons icônes seuls.
- **Responsive impeccable (390px → 1440px)** : zéro débordement horizontal (`overflow-x-hidden` sur le conteneur racine), grilles adaptatives (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`), espacements équilibrés sur mobile.

## 4. Discipline d'Architecture & Réutilisation
- **Réutilise systématiquement** les exports pré-installés depuis `@/components/ui` (`Button`, `Card`, `Badge`, `Input`, `Textarea`, `Select`, `Tabs`, `Modal`, `Drawer`, `Accordion`, `ToastBanner`, `useToastState`, `EmptyState`, `StatCard`, `BentoGrid`, `BentoCard`, `SpotlightCard`, `BorderBeamCard`, `GlassCard`, `AmbientGlow`, `Marquee`, `NumberTicker`, `FadeInSection`, `StaggerGrid`, `HoverLiftCard`) plutôt que de recoder des primitives fragiles.
- Découpe proprement : `src/types.ts`, `src/data/*.ts`, `src/components/*.tsx`, `src/App.tsx`.
- **Interdit** : `any` abusif, emojis à la place d'icônes `lucide-react`, clés React instables (`key={index}` sur listes mutables), `window.alert()` ou `window.confirm()` natifs (utilise `Modal` et `Toast`).
