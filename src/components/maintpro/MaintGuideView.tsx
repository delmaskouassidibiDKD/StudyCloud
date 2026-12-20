import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Building2,
  CalendarClock,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Cog,
  Download,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  Globe,
  HelpCircle,
  Inbox,
  Languages,
  LayoutDashboard,
  Lock,
  Maximize2,
  Mic,
  Moon,
  MoveHorizontal,
  MoveVertical,
  Package,
  PaintBucket,
  Paperclip,
  PenTool,
  Play,
  Plus,
  Printer,
  QrCode,
  Receipt,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Table2,
  Truck,
  Upload,
  Users,
  Wrench,
} from 'lucide-react';
import { DelmasRobot } from '../DelmasRobot';
import type { MaintSection } from './types';

interface MaintGuideViewProps {
  onNavigate: (section: MaintSection) => void;
}

type GuideTab = 'overview' | 'glossary' | 'menus' | 'buttons' | 'examples';

interface GlossaryItem {
  code: string;
  fullName: string;
  category: 'Maintenance' | 'Indicateurs' | 'Sécurité' | 'Tableaux' | 'Gestion';
  meaning: string;
  example: string;
}

const GLOSSARY_ITEMS: GlossaryItem[] = [
  {
    code: 'GMAO',
    fullName: 'Gestion de Maintenance Assistée par Ordinateur',
    category: 'Maintenance',
    meaning:
      'Logiciel professionnel qui centralise les machines, pannes, entretiens préventifs, pièces de rechange, techniciens, coûts et rapports d’un atelier ou d’une usine.',
    example: 'StudyCloud Maintenance est votre GMAO complète accessible sur ordinateur et téléphone.',
  },
  {
    code: 'DI',
    fullName: 'Demande d’Intervention (parfois appelée « IT » à l’oral)',
    category: 'Maintenance',
    meaning:
      'Signalement initial d’une anomalie ou d’une panne par un opérateur, un chef de zone ou via le QR Code collé sur la machine. Une DI est vérifiée puis convertie en OT.',
    example: 'Un opérateur signale : « Fuite d’huile sous le compresseur CP-01 » → DI-2026-0014.',
  },
  {
    code: 'OT',
    fullName: 'Ordre de Travail (parfois prononcé « OTE »)',
    category: 'Maintenance',
    meaning:
      'Fiche officielle d’exécution confiée à un ou plusieurs techniciens : machine concernée, diagnostic, sécurité HSE, chronomètre, pièces consommées, photos, vocal et clôture.',
    example: 'La DI-2026-0014 est convertie en OT-2026-0042 assigné à Kouassi (mécanicien).',
  },
  {
    code: 'MP',
    fullName: 'Maintenance Préventive',
    category: 'Maintenance',
    meaning:
      'Entretiens programmés à l’avance pour éviter les pannes coûteuses : par calendrier (tous les 30 jours), par compteur (toutes les 500 heures) ou selon un seuil de mesure.',
    example: 'Vidange et changement de filtre du groupe électrogène tous les 90 jours.',
  },
  {
    code: 'MTTR',
    fullName: 'Mean Time To Repair (Temps moyen de réparation)',
    category: 'Indicateurs',
    meaning:
      'Durée moyenne nécessaire pour réparer une panne et remettre la machine en service (calculée à partir du temps d’arrêt ou du chronomètre des OT clôturés). Plus il est bas, plus votre équipe est réactive.',
    example: 'Si 2 pannes ont duré 40 min et 80 min, le MTTR moyen est de 60 minutes.',
  },
  {
    code: 'MTBF',
    fullName: 'Mean Time Between Failures (Temps moyen entre deux pannes)',
    category: 'Indicateurs',
    meaning:
      'Durée moyenne de fonctionnement sans panne sur une période donnée. Nécessite au moins 2 interventions correctives pour être calculé honnêtement (sinon affiche « N/D »).',
    example: 'Un MTBF qui augmente de 120 h à 240 h prouve que la maintenance préventive porte ses fruits.',
  },
  {
    code: 'KPI',
    fullName: 'Key Performance Indicator (Indicateur Clé de Performance)',
    category: 'Indicateurs',
    meaning:
      'Chiffre mesurable permettant au chef de maintenance et à la direction de piloter l’atelier : taux de disponibilité du parc, retards, part de préventif, coûts mensuels.',
    example: 'Disponibilité parc : 92 % (11 machines en marche sur 12).',
  },
  {
    code: 'HSE',
    fullName: 'Hygiène, Sécurité et Environnement',
    category: 'Sécurité',
    meaning:
      'Liste de contrôles obligatoires à cocher avant d’intervenir sur une machine (port des EPI, coupure électrique, balisage de zone, permis feu) pour éviter tout accident.',
    example: 'Avant d’ouvrir une armoire électrique, le technicien valide la checklist HSE dans l’OT.',
  },
  {
    code: 'LOTO',
    fullName: 'Lockout / Tagout (Consignation & Verrouillage)',
    category: 'Sécurité',
    meaning:
      'Procédure de sécurité consistant à couper l’énergie (électrique, hydraulique, pneumatique), poser un cadenas personnel et vérifier l’absence d’énergie avant toute réparation.',
    example: 'Cadenasser le sectionneur du convoyeur avant de remplacer un roulement.',
  },
  {
    code: 'GED',
    fullName: 'Gestion Électronique des Documents',
    category: 'Gestion',
    meaning:
      'Bibliothèque sécurisée qui regroupe notices constructeurs, schémas électriques, plans mécaniques, certificats et procédures avec gestion automatique des versions (v1, v2…).',
    example: 'Importer le schéma électrique PDF du TGBT et le lier directement à l’équipement.',
  },
  {
    code: 'Criticité A / B / C',
    fullName: 'Classification d’importance des équipements',
    category: 'Maintenance',
    meaning:
      'A = Équipement critique (son arrêt bloque toute la production ou crée un danger) · B = Important (ralentit l’activité) · C = Secondaire (machine de secours ou faible impact).',
    example: 'Le compresseur principal est classé A ; la perceuse d’établi secondaire est classée C.',
  },
  {
    code: 'QR Code',
    fullName: 'Étiquette de machine scannable',
    category: 'Maintenance',
    meaning:
      'Code imprimable à coller sur chaque équipement. En le scannant avec un téléphone, un opérateur identifie immédiatement la machine et peut signaler une panne.',
    example: 'Imprimer la planche A4 d’étiquettes QR dans le menu Équipements et les coller en atelier.',
  },
  {
    code: 'P1 / P2 / P3',
    fullName: 'Niveaux de priorité dans les Tableaux de suivi',
    category: 'Tableaux',
    meaning:
      'Dans la colonne P des Tableaux de suivi : 1 (ou P1) = Urgence absolue en rouge · 2 = Haute priorité · 3 = Normale.',
    example: 'Un moteur bloqué sur la ligne 1 est noté « 1 » dans la colonne P.',
  },
  {
    code: 'Colonne E (A / M)',
    fullName: 'État machine dans le Tableau Journalier',
    category: 'Tableaux',
    meaning:
      'Dans le tableau des travaux journaliers : A = Machine à l’Arrêt (affiché en rouge) · M = Machine en Marche (panne mineure traitable sans arrêt total).',
    example: 'Indiquer « A » pour signaler instantanément à la réunion du matin qu’une machine est stoppée.',
  },
  {
    code: 'Colonne S (OK / EC / ATT / BLOQ)',
    fullName: 'Statut d’avancement dans les Tableaux de suivi',
    category: 'Tableaux',
    meaning:
      'OK (ou FAIT) = Terminé (surligné vert) · EC = En cours · ATT = En attente · BLOQ = Bloqué par manque de pièce (surligné ambre).',
    example: 'Taper « OK » dans la colonne S met automatiquement la case en vert et incrémente le compteur OK.',
  },
  {
    code: 'HT / TVA / TTC',
    fullName: 'Hors Taxes / Taxe sur la Valeur Ajoutée / Toutes Taxes Comprises',
    category: 'Gestion',
    meaning:
      'Calcul automatique appliqué sur vos devis et factures d’intervention. Une fois validée (VALIDE) ou payée (PAYE), une facture est verrouillée pour garantir la fiabilité comptable.',
    example: '100 000 FCFA HT + TVA 18 % = 118 000 FCFA TTC.',
  },
  {
    code: 'N/D',
    fullName: 'Non Disponible (Données insuffisantes)',
    category: 'Indicateurs',
    meaning:
      'Affiché volontairement sur un indicateur (MTTR, MTBF, disponibilité) lorsqu’il n’y a pas encore assez de données réelles : StudyCloud Maintenance ne fabrique jamais de faux chiffres.',
    example: 'Si aucun OT n’est encore clôturé avec un temps d’arrêt, le MTTR affiche « N/D ».',
  },
];

interface MenuGuideItem {
  section: MaintSection;
  group: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  purpose: string;
  steps: string[];
  example: string;
}

const MENU_GUIDES: MenuGuideItem[] = [
  {
    section: 'dashboard',
    group: 'PILOTAGE',
    title: 'Tableau de bord',
    icon: LayoutDashboard,
    purpose: 'Avoir en 5 secondes la photo complète de l’état de l’atelier : machines en marche, arrêts, retards, préventifs dus et coûts.',
    steps: [
      'Sélectionnez un site précis dans la barre du haut (ou laissez « Tous les sites »).',
      'Consultez les 6 indicateurs clés en haut : Disponibilité, Machines à l’arrêt, OT ouverts, Préventifs dus, MTTR/MTBF et Coût 30 jours.',
      'Cliquez sur une alerte active dans le panneau latéral pour ouvrir immédiatement le module concerné.',
    ],
    example: 'Chaque matin à 8h00, le chef maintenance vérifie les machines à l’arrêt et les préventifs échus avant le briefing d’équipe.',
  },
  {
    section: 'lia',
    group: 'PILOTAGE',
    title: 'IA Maintenance (Agent Delmas)',
    icon: Bot,
    purpose: 'Discuter librement avec Agent Delmas à l’écrit ou au micro dans la langue de votre choix, rédiger des lettres ou comptes rendus, importer un devis ou une fiche, tracer des tableaux et graphiques statistiques, effectuer des calculs et fractions, rechercher sur Internet et préparer des enregistrements validés par vos soins.',
    steps: [
      'Écrivez votre demande, parlez au micro, changez la langue en haut à droite (FR, EN, ES, PT, AR, DE, IT, ZH) ou importez une photo/fiche sécurisée (PDF, Word, Excel, CSV).',
      'Agent Delmas répond avec des tableaux propres, des courbes/bâtons/camemberts, des formules mathématiques lisibles et 3 questions suggérées pour poursuivre.',
      'Pour enregistrer un emploi du temps, des travailleurs, des équipements, des OT ou un devis brouillon, il vous présente d’abord son résumé : rien n’est enregistré sans votre clic sur « Accepter et enregistrer ».',
    ],
    example: '« Rédige une lettre de demande de pièces urgente, analyse ce devis importé en tableau et prépare son enregistrement en brouillon. »',
  },
  {
    section: 'requests',
    group: 'MAINTENANCE',
    title: 'Demandes d’intervention (DI)',
    icon: Inbox,
    purpose: 'Recueillir, trier et qualifier tous les signalements de panne avant d’engager les techniciens.',
    steps: [
      'Cliquez sur « Nouvelle DI », choisissez l’équipement, décrivez le symptôme et la priorité.',
      'Qualifiez la demande (Approuver ou Rejeter si doublon).',
      'Cliquez sur « Convertir en OT » pour transformer automatiquement la DI en Ordre de Travail officiel.',
    ],
    example: 'Un chef d’équipe signale un bruit anormal sur la pompe P-04 → qualifié en Haute priorité → converti en OT-2026-0019.',
  },
  {
    section: 'schedule',
    group: 'MAINTENANCE',
    title: 'Ordres de travail & Planning (OT)',
    icon: Wrench,
    purpose: 'Planifier et exécuter les réparations de A à Z : checklist sécurité HSE, chronomètre, pièces consommées, photos avant/après et notes vocales.',
    steps: [
      'Créez un OT ou cliquez sur une ligne existante pour ouvrir le tiroir d’exécution.',
      'Cochez la checklist de sécurité HSE, lancez le chronomètre (Play) puis enregistrez photos ou note vocale.',
      'Si vous utilisez une pièce du magasin, consommez-la directement depuis l’OT (le stock est déduit automatiquement).',
      'Passez le statut à « Résolue » ou « Clôturée » pour alimenter les KPIs.',
    ],
    example: 'Remplacement d’une courroie sur le ventilateur V-02 : 45 min au chrono, 2 courroies sorties du stock, photo finale enregistrée.',
  },
  {
    section: 'workboards',
    group: 'MAINTENANCE',
    title: 'Tableaux de suivi atelier',
    icon: Table2,
    purpose: 'Reproduire vos tableaux muraux d’atelier (Travaux Journaliers avec suivi 01→31 % et Travaux Hebdo / Projets) en version numérique collaborative.',
    steps: [
      'Cliquez dans n’importe quelle case pour saisir directement, ou cliquez sur « Importer OT » pour remplir le tableau automatiquement.',
      'Pour agrandir ou réduire une case : glissez la bordure droite (colonne) ou la bordure basse (ligne), double-cliquez pour ajuster au texte, ou utilisez le bouton « Taille case ».',
      'Utilisez les couleurs, polices, filtres (En cours / OK / P1) et « Vue 2 tableaux » côte à côte.',
      'Exportez en classeur Excel (.xlsx) ou imprimez en PDF paysage.',
    ],
    example: 'Pendant le point atelier de 8h10–8h45, projetez le Tableau Journalier en plein écran et mettez à jour les délais et statuts OK en direct.',
  },
  {
    section: 'preventive',
    group: 'MAINTENANCE',
    title: 'Maintenance préventive',
    icon: CalendarClock,
    purpose: 'Planifier les entretiens périodiques (tous les X jours, toutes les X heures compteur ou conditionnels) pour réduire les pannes imprévues.',
    steps: [
      'Créez un plan préventif en liant un équipement, une fréquence (ex : 30 jours) et une liste de points de contrôle.',
      'Surveillez les plans en retard ou à venir dans la liste.',
      'Cliquez sur « Déclencher OT » : un Ordre de Travail préventif est créé automatiquement et la prochaine échéance avance toute seule.',
    ],
    example: 'Plan « Graissage & contrôle tension chaînes » tous les 15 jours sur la ligne d’emballage.',
  },
  {
    section: 'inspections',
    group: 'MAINTENANCE',
    title: 'Rondes & Inspections',
    icon: ClipboardCheck,
    purpose: 'Effectuer des visites de contrôle rapides (température, pression, fuites, sécurité) et remonter immédiatement les anomalies.',
    steps: [
      'Créez une ronde d’inspection avec ses points de contrôle (OK / Anomalie / Mesure).',
      'Cochez chaque point lors de votre tournée en atelier.',
      'En cas d’anomalie, créez une Demande d’Intervention directement reliée à l’inspection.',
    ],
    example: 'Ronde matinale utilités : contrôle pression air comprimé (7,2 bar OK), fuite détectée sur purgeur → DI créée en 1 clic.',
  },
  {
    section: 'assets',
    group: 'RESSOURCES',
    title: 'Équipements & QR Codes',
    icon: Cog,
    purpose: 'Tenir l’inventaire complet de vos machines (arborescence parent/sous-ensemble, criticité A/B/C, garantie, historique) et imprimer les étiquettes QR.',
    steps: [
      'Ajoutez vos machines une par une ou importez tout votre parc via un fichier CSV.',
      'Renseignez le site, le code machine, la criticité (A/B/C) et la date de garantie.',
      'Cliquez sur l’icône QR pour générer l’étiquette d’une machine ou « Planche QR PDF » pour tout l’atelier.',
    ],
    example: 'Importer 45 machines depuis Excel (CSV) en 10 secondes puis imprimer les 6 planches A4 d’étiquettes QR.',
  },
  {
    section: 'vouchers',
    group: 'RESSOURCES',
    title: 'Bons, Pièces & Stock',
    icon: Package,
    purpose: 'Gérer le magasin de pièces de rechange, suivre les pièces manquantes à commander, tracer les mouvements de stock et signer les bons papier/numériques.',
    steps: [
      'Onglet « Stock magasin » : enregistrez vos références, seuils mini et ajustez les quantités (+ / −).',
      'Onglet « Bons de pièce » : prenez en photo un bon papier ou remplissez un bon numérique, faites signer au doigt sur l’écran et suivez l’étape (Reçu → Signé → Caisse → Récupéré).',
      'Onglet « Pièces manquantes » : suivez les achats en cours (À acheter → Commandée → Reçue → Montée).',
      'Onglet « Mouvements de stock » : consultez l’historique exact de chaque entrée/sortie.',
    ],
    example: 'Le stock de roulements 6205 descend sous le seuil mini (2 restants) → alerte automatique dans la cloche en haut.',
  },
  {
    section: 'sites',
    group: 'RESSOURCES',
    title: 'Sites & Zones',
    icon: Building2,
    purpose: 'Séparer plusieurs usines, bâtiments ou dépôts afin de filtrer équipements, OT et KPIs par site.',
    steps: [
      'Créez vos sites (ex : USINE-01 Abidjan, DEPOT-02 San-Pédro).',
      'Affectez vos équipements et stocks à leur site.',
      'Utilisez le sélecteur de site en haut à gauche pour basculer entre la vue globale et un site précis.',
    ],
    example: 'Comparer la disponibilité de l’Usine Nord (96 %) et de l’Atelier Sud (88 %).',
  },
  {
    section: 'team',
    group: 'RESSOURCES',
    title: 'Équipes & Habilitations',
    icon: Users,
    purpose: 'Gérer vos techniciens, rôles, spécialités, taux horaires, présences du jour et dates d’expiration d’habilitations (électrique, CACES, hauteur).',
    steps: [
      'Ajoutez chaque membre avec son rôle (Chef, Technicien, Magasinier, HSE…), son taux horaire et ses compétences.',
      'Renseignez la date d’expiration des habilitations : une alerte s’affiche 30 jours avant échéance.',
      'Mettez à jour la présence (Présent, En intervention, Absent) pour faciliter l’affectation.',
    ],
    example: 'Être prévenu 25 jours avant que l’habilitation électrique BR d’un technicien n’expire.',
  },
  {
    section: 'suppliers',
    group: 'RESSOURCES',
    title: 'Fournisseurs & SAV',
    icon: Truck,
    purpose: 'Centraliser vos fournisseurs de pièces et prestataires externes avec contacts, délais moyens et notes qualité.',
    steps: [
      'Ajoutez vos fournisseurs (téléphone, e-mail, spécialité, délai moyen de livraison en jours).',
      'Associez chaque pièce en stock à son fournisseur habituel pour accélérer les réapprovisionnements.',
    ],
    example: 'Retrouver en 1 clic le contact SAV du fournisseur de compresseurs et son délai de livraison habituel (3 jours).',
  },
  {
    section: 'billing',
    group: 'ANALYSE',
    title: 'Devis & Factures',
    icon: Receipt,
    purpose: 'Éditer des devis et factures professionnels (main-d’œuvre + pièces, TVA, QR de vérification PDF) avec verrouillage comptable automatique.',
    steps: [
      'Créez un Devis ou une Facture en ajoutant les lignes (main-d’œuvre, pièces, autres) et la TVA.',
      'Téléchargez le PDF A4 prêt à envoyer au client ou à la direction.',
      'Une fois passé en « Validé », les montants sont verrouillés ; une fois « Payé », le document devient définitivement immuable (icône cadenas).',
    ],
    example: 'Créer le devis DEV-2026-0012 pour une révision moteur, le valider après accord puis le marquer Payé.',
  },
  {
    section: 'reports',
    group: 'ANALYSE',
    title: 'Rapports & KPIs',
    icon: BarChart3,
    purpose: 'Analyser la performance sur 7, 30, 90 ou 365 jours, comprendre chaque formule KPI et exporter le bilan Direction (PDF, Excel, WhatsApp).',
    steps: [
      'Choisissez la période d’analyse (7 j, 30 j, 90 j, 365 j).',
      'Vérifiez les indicateurs et leurs formules transparentes.',
      'Cliquez sur « Bilan PDF Direction », « Export Excel » ou « Résumé WhatsApp » pour partager instantanément.',
    ],
    example: 'Chaque vendredi à 17h, exporter le Bilan Hebdomadaire PDF et copier le résumé WhatsApp pour la direction.',
  },
  {
    section: 'documents',
    group: 'ADMINISTRATION',
    title: 'Documents (GED) & Audit',
    icon: FolderArchive,
    purpose: 'Archiver les documents techniques par machine (avec versions v1, v2…) et consulter le journal d’audit infalsifiable de toutes les actions.',
    steps: [
      'Onglet « Documents techniques » : importez notices PDF, schémas, photos ou procédures (max 10 Mo) et liez-les à une machine.',
      'Onglet « Journal d’audit » : filtrez l’historique chronologique protégé (créations, modifications, consommations de stock, facturations).',
    ],
    example: 'Retrouver en 3 secondes la notice PDF de la chaudière et vérifier qui a validé la facture FAC-2026-0008.',
  },
  {
    section: 'settings',
    group: 'ADMINISTRATION',
    title: 'Paramètres & Stockage',
    icon: Settings,
    purpose: 'Personnaliser le nom de votre entreprise/atelier, devise, TVA par défaut, budget annuel, catégories, checklist HSE, thème et suivre votre stockage total.',
    steps: [
      'Renseignez le nom de l’atelier, du chef maintenance, l’adresse et la devise (affichés sur tous vos PDF).',
      'Personnalisez vos catégories de machines et votre checklist sécurité HSE.',
      'Basculez entre Mode Clair et Mode Sombre (synchronisé automatiquement avec StudyCloud).',
    ],
    example: 'Configurer la TVA à 18 %, le budget annuel à 12 000 000 FCFA et ajouter la règle HSE « Vérification consignation LOTO ».',
  },
];

interface ButtonGuideItem {
  area: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
  description: string;
}

const BUTTON_GUIDES: ButtonGuideItem[] = [
  {
    area: 'Barre supérieure',
    label: '? Guide',
    icon: HelpCircle,
    accentClass: 'text-[#2457D6] dark:text-blue-400 bg-blue-50 dark:bg-blue-500/15',
    description: 'Ouvre ce centre d’apprentissage complet (sigles, menus, boutons et exemples pas à pas).',
  },
  {
    area: 'Barre supérieure',
    label: '+ Intervention (avec flèche)',
    icon: Plus,
    accentClass: 'text-white bg-[#2457D6]',
    description: 'Clic principal : déclare immédiatement une panne urgente. Flèche à droite : menu rapide pour créer une DI, un OT, un plan préventif, un équipement ou un bon magasin.',
  },
  {
    area: 'Barre supérieure',
    label: 'Clair / Sombre',
    icon: Moon,
    accentClass: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/15',
    description: 'Bascule toute l’application en mode clair ou sombre, en parfaite synchronisation avec StudyCloud.',
  },
  {
    area: 'Barre supérieure',
    label: 'Cloche d’alertes',
    icon: Bell,
    accentClass: 'text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-500/15',
    description: 'Regroupe les alertes réelles : machines à l’arrêt, OT en retard, préventifs échus, ruptures de stock et habilitations bientôt expirées.',
  },
  {
    area: 'Barre supérieure',
    label: 'Recherche globale',
    icon: Search,
    accentClass: 'text-slate-700 dark:text-[#C6D4DF] bg-slate-100 dark:bg-[#141E27]',
    description: 'Trouve instantanément un équipement, un OT, une DI ou une pièce en stock sans changer de menu.',
  },
  {
    area: 'Barre supérieure',
    label: 'Agrandir l’écran',
    icon: Maximize2,
    accentClass: 'text-slate-700 dark:text-[#C6D4DF] bg-slate-100 dark:bg-[#141E27]',
    description: 'Étend l’espace de travail sur toute la largeur ou en plein écran pour travailler confortablement.',
  },
  {
    area: 'Tableaux de suivi',
    label: 'Taille case',
    icon: SlidersHorizontal,
    accentClass: 'text-[#2457D6] dark:text-blue-400 bg-blue-50 dark:bg-blue-500/15',
    description: 'Ouvre le panneau flottant pour élargir/réduire une colonne, allonger/réduire une ligne, ajuster automatiquement au texte ou appliquer un format (Compact / Normal / Grand / XL).',
  },
  {
    area: 'Tableaux de suivi',
    label: 'Bordures redimensionnables',
    icon: MoveHorizontal,
    accentClass: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/15',
    description: 'Glissez la bordure droite d’une colonne ou la bordure basse d’une ligne (sur téléphone : maintenez 0,5 s puis glissez). Double-clic = ajustement automatique.',
  },
  {
    area: 'Tableaux de suivi',
    label: 'Couleurs & Remplissage',
    icon: PaintBucket,
    accentClass: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/15',
    description: 'Colore le texte ou le fond d’une case, d’une ligne entière ou d’une colonne entière.',
  },
  {
    area: 'Tableaux de suivi',
    label: 'Importer OT / Exporter',
    icon: FileSpreadsheet,
    accentClass: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/15',
    description: '« Importer OT » remplit le tableau depuis vos interventions enregistrées. « Exporter » génère un fichier Excel (.xlsx), un PDF paysage imprimable ou une copie TSV.',
  },
  {
    area: 'Exécution OT',
    label: 'Chronomètre (Démarrer / Pause)',
    icon: Play,
    accentClass: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/15',
    description: 'Mesure la durée réelle de réparation sur un Ordre de Travail pour calculer automatiquement le MTTR.',
  },
  {
    area: 'Exécution OT',
    label: 'Photo & Note vocale',
    icon: Camera,
    accentClass: 'text-[#2457D6] dark:text-blue-400 bg-blue-50 dark:bg-blue-500/15',
    description: 'Ajoute des photos (avant / après / pièce cassée) ou un mémo vocal enregistré au micro directement dans le dossier de la panne.',
  },
  {
    area: 'Magasin & Bons',
    label: 'Signature tactile',
    icon: PenTool,
    accentClass: 'text-slate-700 dark:text-[#C6D4DF] bg-slate-100 dark:bg-[#141E27]',
    description: 'Permet au maintenancier de signer un bon de pièce au doigt ou à la souris avant dépôt caisse et export PDF.',
  },
  {
    area: 'Équipements & Facturation',
    label: 'Étiquette QR / Cadenas comptable',
    icon: QrCode,
    accentClass: 'text-slate-700 dark:text-[#C6D4DF] bg-slate-100 dark:bg-[#141E27]',
    description: 'Génère les QR Codes machines (individuel ou planche A4). Le cadenas sur une facture signale qu’elle est validée ou payée et protégée contre toute altération.',
  },
];

const WORKFLOW_EXAMPLES = [
  {
    title: 'Exemple 1 — Traiter une panne imprévue de A à Z',
    badge: 'Correctif',
    target: 'requests' as MaintSection,
    targetLabel: 'Aller aux Demandes (DI)',
    steps: [
      '1. Signalement : Un opérateur constate que le Compresseur CP-01 surchauffe. Il crée une Demande d’Intervention (DI) ou scanne le QR Code de la machine.',
      '2. Qualification : Le chef maintenance ouvre « Demandes d’intervention », passe la priorité à Urgente et clique sur « Convertir en OT ».',
      '3. Sécurité & Réparation : Dans « Ordres de travail », le technicien coche sa checklist HSE (consignation LOTO effectuée), lance le chronomètre et prend une photo du filtre colmaté.',
      '4. Sortie de stock : Depuis l’OT, il consomme 1 « Filtre à air CP-01 » du magasin. Le stock passe de 4 à 3 et un mouvement de sortie est tracé.',
      '5. Clôture & KPI : Le technicien ajoute la photo après réparation, arrête le chrono (35 min) et passe l’OT en « Résolue ». Le tableau de bord et le MTTR se mettent à jour immédiatement.',
    ],
  },
  {
    title: 'Exemple 2 — Mettre en place une maintenance préventive',
    badge: 'Préventif',
    target: 'preventive' as MaintSection,
    targetLabel: 'Aller au Préventif',
    steps: [
      '1. Création du plan : Ouvrez « Maintenance préventive », cliquez sur « Nouveau plan » et choisissez « Groupe électrogène GE-01 ».',
      '2. Réglage : Sélectionnez le déclencheur « Calendaire », fréquence « 30 jours », et listez les points de contrôle (niveau huile, batterie, courroie, test démarrage).',
      '3. Exécution : Quand l’échéance arrive, une alerte apparaît dans la cloche. Cliquez sur « Déclencher OT » : un OT préventif prêt à exécuter est généré et la prochaine date recule automatiquement de 30 jours.',
    ],
  },
  {
    title: 'Exemple 3 — Animer le point atelier avec les Tableaux de suivi',
    badge: 'Tableaux',
    target: 'workboards' as MaintSection,
    targetLabel: 'Ouvrir les Tableaux de suivi',
    steps: [
      '1. Chargement rapide : Ouvrez « Tableaux de suivi » et cliquez sur « Importer OT » pour rapatrier automatiquement les pannes en cours dans le tableau journalier.',
      '2. Mise en page : Glissez les bordures verticales pour élargir « PROBLEME » ou « ACTION », glissez la bordure basse d’une ligne (ou cliquez sur « Taille case ») pour afficher un long texte sur plusieurs lignes.',
      '3. Suivi visuel : Tapez « A » dans la colonne E si la machine est à l’arrêt, « 1 » dans P pour les urgences, et « OK » dans S dès qu’un travail est fini.',
      '4. Suivi du mois : Remplissez le pourcentage réalisé dans la bande 01 → 31 en bas pour calculer la moyenne mensuelle, puis exportez en PDF paysage ou Excel (.xlsx).',
    ],
  },
  {
    title: 'Exemple 4 — Gérer un bon papier de pièce & le stock magasin',
    badge: 'Magasin',
    target: 'vouchers' as MaintSection,
    targetLabel: 'Ouvrir Bons & Stock',
    steps: [
      '1. Enregistrement du bon : Dans « Bons, Pièces & Stock », cliquez sur « Nouveau bon », choisissez « Photo bon papier » (ou « Numérique ») et ajoutez les pièces demandées.',
      '2. Signature tactile : Faites signer le technicien au doigt sur le cadre blanc prévu à cet effet.',
      '3. Suivi de caisse : Faites avancer le statut d’étape en étape : Reçu → Signé → Déposé caisse → Pièces récupérées, puis téléchargez le PDF signé.',
      '4. Pièce absente : Si la pièce n’est pas en rayon, enregistrez-la dans « Pièces manquantes » pour suivre la commande jusqu’au montage final.',
    ],
  },
  {
    title: 'Exemple 5 — Établir un devis, le facturer et partager le bilan',
    badge: 'Facturation & Direction',
    target: 'billing' as MaintSection,
    targetLabel: 'Ouvrir Devis & Factures',
    steps: [
      '1. Devis : Créez un Devis, renseignez le client/service, ajoutez les lignes Main-d’œuvre et Pièces, activez la TVA (ex : 18 %) et téléchargez le PDF avec QR Code de vérification.',
      '2. Validation & Verrouillage : Une fois validé (VALIDE), le montant et les lignes sont verrouillés contre toute erreur ou suppression. Après règlement, passez en « Payé » (verrouillage définitif).',
      '3. Bilan Direction : Ouvrez « Rapports & KPIs », sélectionnez « 30 jours », téléchargez le « Bilan PDF Direction » ou copiez le « Résumé WhatsApp » en 1 clic.',
    ],
  },
  {
    title: 'Exemple 6 — Travailler avec Agent Delmas (Micro, Fichiers, Graphiques & Actions)',
    badge: 'Agent Delmas',
    target: 'lia' as MaintSection,
    targetLabel: 'Ouvrir IA Maintenance',
    steps: [
      '1. Parler ou importer : Cliquez sur le micro pour dicter votre demande, ou importez une photo de devis / fiche d’équipe. Les images sont automatiquement recadrées pour rester légères.',
      '2. Tableaux, graphiques & Internet : Demandez un bilan chiffré en bâtons, un emploi du temps ou une recherche technique sur Internet — Agent Delmas affiche des tableaux propres, des graphiques interactifs et ses sources.',
      '3. Actions validées & sécurité : Quand Agent Delmas propose d’enregistrer (tableau de suivi, travailleurs, devis brouillon, intervention), cliquez sur « Accepter et enregistrer ». Aucune suppression ni action dangereuse (sécurité machine / LOTO) n’est jamais autorisée.',
    ],
  },
];

export const MaintGuideView: React.FC<MaintGuideViewProps> = ({ onNavigate }) => {
  const [activeTab, setActiveTab] = useState<GuideTab>('overview');
  const [search, setSearch] = useState('');
  const [glossaryCategory, setGlossaryCategory] = useState<string>('ALL');

  const q = search.trim().toLowerCase();

  const filteredGlossary = useMemo(() => {
    return GLOSSARY_ITEMS.filter((item) => {
      if (glossaryCategory !== 'ALL' && item.category !== glossaryCategory) return false;
      if (!q) return true;
      return (
        item.code.toLowerCase().includes(q) ||
        item.fullName.toLowerCase().includes(q) ||
        item.meaning.toLowerCase().includes(q) ||
        item.example.toLowerCase().includes(q)
      );
    });
  }, [glossaryCategory, q]);

  const filteredMenus = useMemo(() => {
    if (!q) return MENU_GUIDES;
    return MENU_GUIDES.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.group.toLowerCase().includes(q) ||
        m.purpose.toLowerCase().includes(q) ||
        m.example.toLowerCase().includes(q) ||
        m.steps.some((s) => s.toLowerCase().includes(q))
    );
  }, [q]);

  const filteredButtons = useMemo(() => {
    if (!q) return BUTTON_GUIDES;
    return BUTTON_GUIDES.filter(
      (b) =>
        b.label.toLowerCase().includes(q) ||
        b.area.toLowerCase().includes(q) ||
        b.description.toLowerCase().includes(q)
    );
  }, [q]);

  const tabs: Array<{ id: GuideTab; label: string; count?: number }> = [
    { id: 'overview', label: 'Vue d’ensemble' },
    { id: 'glossary', label: 'Sigles & Lexique', count: GLOSSARY_ITEMS.length },
    { id: 'menus', label: 'Tous les menus', count: MENU_GUIDES.length },
    { id: 'buttons', label: 'Boutons & Icônes', count: BUTTON_GUIDES.length },
    { id: 'examples', label: 'Exemples pas à pas', count: WORKFLOW_EXAMPLES.length },
  ];

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-10">
      {/* EN-TÊTE AÉRÉ DU GUIDE */}
      <section className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 max-w-2xl">
            <div className="w-11 h-11 rounded-lg bg-[#EFF4FF] dark:bg-blue-500/15 border border-[#2457D6]/25 flex items-center justify-center text-[#2457D6] dark:text-blue-400 shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base sm:text-lg font-bold tracking-tight">
                Guide d’utilisation — StudyCloud Maintenance
              </h2>
              <p className="text-xs sm:text-[13px] text-slate-600 dark:text-[#9AAAB6] leading-relaxed">
                Apprenez simplement comment fonctionne votre outil de gestion de maintenance : le sens de chaque sigle (OT, DI, GMAO, MTTR, HSE…), le rôle de chaque menu, chaque bouton et des exemples concrets étape par étape.
              </p>
            </div>
          </div>

          {/* Barre de recherche rapide dans le guide */}
          <div className="relative w-full sm:w-64 shrink-0">
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-[#7E94A6] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (activeTab === 'overview' && e.target.value.trim()) {
                  setActiveTab('glossary');
                }
              }}
              placeholder="Chercher un mot (ex : OT, DI, QR...)"
              className="w-full h-9 pl-8 pr-3 rounded-md border border-slate-300 dark:border-[#293746] bg-slate-50 dark:bg-[#141E27] text-xs outline-none focus:border-[#2457D6]"
            />
          </div>
        </div>

        {/* Onglets propres, aérés et lisibles */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200 dark:border-[#293746]">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#2457D6] text-white'
                    : 'bg-slate-100 dark:bg-[#141E27] text-slate-700 dark:text-[#C6D4DF] hover:bg-slate-200 dark:hover:bg-[#263744]'
                }`}
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`px-1.5 py-0.2 rounded text-[10px] tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-slate-200/80 dark:bg-[#1B2632] text-slate-500 dark:text-[#9AAAB6]'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* =================================================================== */}
      {/* ONGLET 1 : VUE D'ENSEMBLE & PREMIERS PAS                            */}
      {/* =================================================================== */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* But de l'outil */}
          <section className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-5 sm:p-6 space-y-4">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Wrench className="w-4 h-4 text-[#2457D6] dark:text-blue-400" />
              <span>À quoi sert StudyCloud Maintenance ?</span>
            </h3>
            <p className="text-xs sm:text-[13px] text-slate-600 dark:text-[#9AAAB6] leading-relaxed">
              StudyCloud Maintenance est une <strong>GMAO professionnelle</strong> conçue pour les ateliers, usines, PME techniques et services généraux. Son objectif est de <strong>zéro panne oubliée, zéro bon papier perdu et zéro chiffre inventé</strong> : tout votre travail quotidien — du signalement d’une panne jusqu’au bilan de direction — est centralisé, tracé et accessible sur ordinateur comme sur téléphone.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
              <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746] space-y-1.5">
                <div className="text-xs font-bold text-[#2457D6] dark:text-blue-400">1. Maîtriser les pannes</div>
                <p className="text-xs text-slate-600 dark:text-[#9AAAB6] leading-relaxed">
                  Recevez les demandes (DI), transformez-les en Ordres de Travail (OT), suivez les urgences sur les Tableaux de suivi et réduisez vos temps d’arrêt.
                </p>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746] space-y-1.5">
                <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">2. Prévenir & Sécuriser</div>
                <p className="text-xs text-slate-600 dark:text-[#9AAAB6] leading-relaxed">
                  Planifiez les entretiens préventifs, imposez les checklists sécurité HSE, surveillez les stocks mini et les habilitations avant expiration.
                </p>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746] space-y-1.5">
                <div className="text-xs font-bold text-amber-600 dark:text-amber-400">3. Piloter & Justifier</div>
                <p className="text-xs text-slate-600 dark:text-[#9AAAB6] leading-relaxed">
                  Éditez des devis/factures PDF vérifiables, suivez vos vrais indicateurs (Disponibilité, MTTR, MTBF) et exportez vos rapports Direction en un clic.
                </p>
              </div>
            </div>
          </section>

          {/* Le cycle complet d'une intervention */}
          <section className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-5 sm:p-6 space-y-4">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Comment circule une intervention dans l’outil (le flux complet)</span>
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
              {[
                {
                  step: 'Étape 1',
                  title: 'Demande (DI)',
                  desc: 'Panne signalée par un opérateur ou via QR Code sur la machine.',
                  section: 'requests' as MaintSection,
                },
                {
                  step: 'Étape 2',
                  title: 'Ordre de Travail (OT)',
                  desc: 'La DI est convertie en OT et confiée à un technicien.',
                  section: 'schedule' as MaintSection,
                },
                {
                  step: 'Étape 3',
                  title: 'Intervention & Stock',
                  desc: 'Checklist HSE, chronomètre, photos, vocal et sortie de pièces.',
                  section: 'vouchers' as MaintSection,
                },
                {
                  step: 'Étape 4',
                  title: 'Suivi Atelier',
                  desc: 'Suivi visuel sur le Tableau journalier/hebdo et clôture.',
                  section: 'workboards' as MaintSection,
                },
                {
                  step: 'Étape 5',
                  title: 'Facture & Bilan',
                  desc: 'Mise à jour auto des KPIs, devis/facture PDF et rapport.',
                  section: 'reports' as MaintSection,
                },
              ].map((item) => (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => onNavigate(item.section)}
                  className="text-left p-3.5 rounded-lg bg-slate-50 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746] hover:border-[#2457D6] dark:hover:border-blue-500 transition-colors cursor-pointer space-y-1.5"
                >
                  <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#2457D6] dark:text-blue-400">
                    {item.step}
                  </div>
                  <div className="text-xs font-bold">{item.title}</div>
                  <p className="text-[11.5px] text-slate-600 dark:text-[#9AAAB6] leading-relaxed">
                    {item.desc}
                  </p>
                </button>
              ))}
            </div>
          </section>

          {/* Checklist démarrer en 5 minutes */}
          <section className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-5 sm:p-6 space-y-4">
            <h3 className="text-sm font-bold">Bien démarrer en 5 minutes (ordre conseillé)</h3>
            <div className="divide-y divide-slate-200 dark:divide-[#293746] border border-slate-200 dark:border-[#293746] rounded-lg">
              {[
                {
                  num: '1',
                  title: 'Configurer votre atelier dans Paramètres',
                  desc: 'Nom de l’entreprise, chef de maintenance, devise, TVA et règles sécurité HSE.',
                  section: 'settings' as MaintSection,
                  cta: 'Ouvrir Paramètres',
                },
                {
                  num: '2',
                  title: 'Ajouter vos Sites et vos Équipements',
                  desc: 'Créez vos zones/bâtiments puis vos machines (ou importez votre fichier CSV) et imprimez les QR Codes.',
                  section: 'assets' as MaintSection,
                  cta: 'Ouvrir Équipements',
                },
                {
                  num: '3',
                  title: 'Enregistrer votre Équipe & votre Stock',
                  desc: 'Ajoutez vos techniciens (avec leurs habilitations) et vos pièces critiques en magasin.',
                  section: 'team' as MaintSection,
                  cta: 'Ouvrir Équipe',
                },
                {
                  num: '4',
                  title: 'Créer votre première Demande ou Intervention',
                  desc: 'Cliquez sur « + Intervention » en haut à droite pour tester un cycle complet avec chrono et clôture.',
                  section: 'schedule' as MaintSection,
                  cta: 'Ouvrir Ordres de travail',
                },
                {
                  num: '5',
                  title: 'Organiser vos réunions sur les Tableaux de suivi',
                  desc: 'Importez vos OT dans le Tableau Journalier, ajustez la taille des cases et exportez en PDF ou Excel.',
                  section: 'workboards' as MaintSection,
                  cta: 'Ouvrir Tableaux',
                },
                {
                  num: '6',
                  title: 'Piloter plus vite avec Agent Delmas (IA Maintenance)',
                  desc: 'Posez vos questions à l’écrit ou au micro, générez des tableaux/graphiques, rédigez vos courriers techniques ou importez un devis pour pré-remplir votre espace.',
                  section: 'lia' as MaintSection,
                  cta: 'Ouvrir IA Maintenance',
                },
              ].map((step) => (
                <div
                  key={step.num}
                  className="p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <span className="w-6 h-6 rounded-md bg-[#2457D6] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      {step.num}
                    </span>
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold">{step.title}</div>
                      <p className="text-xs text-slate-600 dark:text-[#9AAAB6]">{step.desc}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate(step.section)}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-100 dark:hover:bg-[#263744] text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <span>{step.cta}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Guide dédié à Agent Delmas (IA Maintenance) dans l'introduction */}
          <section className="rounded-lg bg-white dark:bg-[#1B2632] border border-[#2457D6]/30 dark:border-blue-500/35 p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3.5 max-w-2xl">
                <div className="shrink-0 mt-0.5">
                  <DelmasRobot size={40} variant="blue" floating />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm sm:text-[15px] font-bold tracking-tight">
                    Comment utiliser Agent Delmas (IA Maintenance) ?
                  </h3>
                  <p className="text-xs sm:text-[13px] text-slate-600 dark:text-[#9AAAB6] leading-relaxed">
                    Agent Delmas est votre assistant technique intégré. Il lit l’état réel de votre atelier, rédige vos lettres et comptes rendus, trace des tableaux et graphiques, résout vos calculs avec de vraies fractions et prépare vos enregistrements uniquement après votre validation.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('lia')}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer shrink-0 transition-colors"
              >
                <span>Ouvrir IA Maintenance</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746] space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-bold text-[#2457D6] dark:text-blue-400">
                  <FileText className="w-4 h-4 shrink-0" />
                  <span>Lettres, rapports, tableaux &amp; graphiques</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-[#9AAAB6] leading-relaxed">
                  Demandez-lui de rédiger une lettre de réclamation fournisseur, un rapport d’incident, une note de service, un bilan avec <strong>graphiques (bâtons, courbes, camembert)</strong> ou un calcul détaillé (MTTR, MTBF, disponibilité, TVA) affiché avec de vraies fractions mathématiques.
                </p>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746] space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                  <Mic className="w-4 h-4 shrink-0" />
                  <Languages className="w-4 h-4 shrink-0" />
                  <span>Parler au micro &amp; choisir la langue</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-[#9AAAB6] leading-relaxed">
                  Cliquez sur <strong>Micro</strong> pour dicter sans taper. Utilisez le bouton <strong>Langue</strong> en haut à droite pour forcer Agent Delmas à vous répondre en Français, English, Español, Português, العربية, Deutsch, Italiano ou 中文.
                </p>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746] space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-600 dark:text-amber-400">
                  <Paperclip className="w-4 h-4 shrink-0" />
                  <span>Importer devis, fiches &amp; recherche Internet</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-[#9AAAB6] leading-relaxed">
                  Importez une photo de devis ou un fichier (PDF, Word, Excel, CSV, TXT — contrôlé et recadré automatiquement) pour qu’il en extraye les lignes, ou activez <strong>Internet</strong> pour rechercher un code défaut ou une norme technique.
                </p>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746] space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-[#E7EDF2]">
                  <ShieldCheck className="w-4 h-4 shrink-0 text-[#2457D6] dark:text-blue-400" />
                  <span>Enregistrements sécurisés sous votre contrôle</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-[#9AAAB6] leading-relaxed">
                  Agent Delmas peut créer un emploi du temps, ajouter des travailleurs, des équipements, des OT, des pièces ou un devis brouillon : il vous affiche toujours le détail et attend votre clic sur <strong>Accepter et enregistrer</strong>. Il ne supprime jamais vos données et respecte strictement les consignes LOTO / HSE.
                </p>
              </div>
            </div>

            <div className="rounded-lg bg-blue-50/60 dark:bg-[#141E27] border border-[#2457D6]/20 dark:border-[#293746] p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#1D46B3] dark:text-blue-300">
                <Globe className="w-3.5 h-3.5 shrink-0" />
                <span>Exemples concrets de ce que vous pouvez demander à Agent Delmas</span>
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700 dark:text-[#C6D4DF]">
                <li className="px-3 py-2 rounded-md bg-white dark:bg-[#1B2632] border border-slate-200/80 dark:border-[#293746]">
                  « Rédige une lettre professionnelle de commande urgente pour nos pièces sous seuil minimum. »
                </li>
                <li className="px-3 py-2 rounded-md bg-white dark:bg-[#1B2632] border border-slate-200/80 dark:border-[#293746]">
                  « Calcule la disponibilité et le MTTR de mon atelier avec les formules et un graphique. »
                </li>
                <li className="px-3 py-2 rounded-md bg-white dark:bg-[#1B2632] border border-slate-200/80 dark:border-[#293746]">
                  « Analyse ce devis importé, résume les lignes en tableau et prépare le brouillon. »
                </li>
                <li className="px-3 py-2 rounded-md bg-white dark:bg-[#1B2632] border border-slate-200/80 dark:border-[#293746]">
                  « Crée un emploi du temps hebdomadaire pour mon équipe dans les Tableaux de suivi. »
                </li>
              </ul>
              <p className="text-[11.5px] text-slate-500 dark:text-[#9AAAB6] pt-1">
                À la fin de chaque réponse, Agent Delmas vous propose 3 questions suggérées cliquables pour approfondir en un clic. Vos discussions restent liées à votre compte StudyCloud et peuvent être renommées ou supprimées à tout moment.
              </p>
            </div>
          </section>

          {/* Rappel sécurité données */}
          <section className="rounded-lg bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/60 p-4 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs">
              <div className="font-bold text-emerald-900 dark:text-emerald-300">
                Confidentialité &amp; Sécurité de votre atelier
              </div>
              <p className="text-emerald-800/90 dark:text-emerald-200/80 leading-relaxed">
                Toutes vos données (machines, pannes, photos, documents, factures et historiques) sont strictement isolées sur votre compte StudyCloud. Aucun autre utilisateur ne peut voir ou modifier votre atelier, vos factures validées/payées sont verrouillées automatiquement, et l’historique d’audit est protégé contre toute suppression.
              </p>
            </div>
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* ONGLET 2 : LEXIQUE COMPLET DE TOUS LES SIGLES ET MOTS ABRÉGÉS       */}
      {/* =================================================================== */}
      {activeTab === 'glossary' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {['ALL', 'Maintenance', 'Indicateurs', 'Sécurité', 'Tableaux', 'Gestion'].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setGlossaryCategory(cat)}
                className={`h-7 px-3 rounded-md text-xs font-semibold cursor-pointer transition ${
                  glossaryCategory === cat
                    ? 'bg-[#2457D6] text-white'
                    : 'bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] text-slate-600 dark:text-[#9AAAB6] hover:bg-slate-100 dark:hover:bg-[#263744]'
                }`}
              >
                {cat === 'ALL' ? 'Toutes les catégories' : cat}
              </button>
            ))}
          </div>

          {filteredGlossary.length === 0 ? (
            <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-8 text-center text-xs text-slate-500 dark:text-[#9AAAB6]">
              Aucun sigle ne correspond à « {search} ».
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredGlossary.map((item) => (
                <article
                  key={item.code}
                  className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded bg-[#EFF4FF] dark:bg-blue-500/15 border border-[#2457D6]/25 text-[#2457D6] dark:text-blue-400 font-mono text-xs font-bold">
                        {item.code}
                      </span>
                      <h4 className="text-xs font-bold">{item.fullName}</h4>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#141E27] text-[10px] font-semibold text-slate-500 dark:text-[#9AAAB6] shrink-0">
                      {item.category}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-[#9AAAB6] leading-relaxed">
                    {item.meaning}
                  </p>
                  <div className="p-2.5 rounded-md bg-slate-50 dark:bg-[#141E27] border border-slate-200/80 dark:border-[#293746] text-[11.5px] text-slate-700 dark:text-[#C6D4DF]">
                    <span className="font-bold text-[#2457D6] dark:text-blue-400">Exemple : </span>
                    {item.example}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* ONGLET 3 : TOUS LES MENUS EXPLIQUÉS EN DÉTAIL                       */}
      {/* =================================================================== */}
      {activeTab === 'menus' && (
        <div className="space-y-4">
          {filteredMenus.length === 0 ? (
            <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-8 text-center text-xs text-slate-500 dark:text-[#9AAAB6]">
              Aucun menu ne correspond à « {search} ».
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {filteredMenus.map((m) => {
                const Icon = m.icon;
                return (
                  <article
                    key={m.section}
                    className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-5 space-y-3.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-md bg-[#EFF4FF] dark:bg-blue-500/15 border border-[#2457D6]/20 flex items-center justify-center text-[#2457D6] dark:text-blue-400 shrink-0">
                          <Icon className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#7E94A6]">
                            {m.group}
                          </div>
                          <h4 className="text-sm font-bold">{m.title}</h4>
                          <p className="text-xs text-slate-600 dark:text-[#9AAAB6] mt-0.5 leading-relaxed">
                            {m.purpose}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onNavigate(m.section)}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-slate-100 dark:bg-[#141E27] hover:bg-[#2457D6] hover:text-white border border-slate-200 dark:border-[#293746] text-xs font-semibold transition-colors cursor-pointer shrink-0"
                      >
                        <span>Ouvrir</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 pt-1">
                      <div className="lg:col-span-2 p-3.5 rounded-md bg-slate-50 dark:bg-[#141E27] border border-slate-200/80 dark:border-[#293746] space-y-1.5">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-[#9AAAB6]">
                          Comment l’utiliser étape par étape
                        </div>
                        <ul className="space-y-1.5 text-xs text-slate-700 dark:text-[#C6D4DF] leading-relaxed">
                          {m.steps.map((st, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <span className="w-4 h-4 rounded bg-[#2457D6]/15 text-[#2457D6] dark:text-blue-400 text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                                {idx + 1}
                              </span>
                              <span>{st}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div className="p-3.5 rounded-md bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/50 space-y-1.5">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                          Exemple concret
                        </div>
                        <p className="text-xs text-amber-950/85 dark:text-amber-200/90 leading-relaxed">
                          {m.example}
                        </p>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* ONGLET 4 : GUIDE VISUEL DES BOUTONS & ICÔNES                        */}
      {/* =================================================================== */}
      {activeTab === 'buttons' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {filteredButtons.map((btn) => {
            const Icon = btn.icon;
            return (
              <div
                key={`${btn.area}-${btn.label}`}
                className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-4 flex items-start gap-3.5"
              >
                <div
                  className={`w-10 h-10 rounded-md flex items-center justify-center shrink-0 border border-black/5 dark:border-white/10 ${btn.accentClass}`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold">{btn.label}</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#141E27] text-[10px] font-semibold text-slate-500 dark:text-[#9AAAB6]">
                      {btn.area}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-[#9AAAB6] leading-relaxed">
                    {btn.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* =================================================================== */}
      {/* ONGLET 5 : EXEMPLES CONCRETS DE A À Z                               */}
      {/* =================================================================== */}
      {activeTab === 'examples' && (
        <div className="space-y-4">
          {WORKFLOW_EXAMPLES.map((ex) => (
            <article
              key={ex.title}
              className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-5 space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-[#293746]">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded bg-[#EFF4FF] dark:bg-blue-500/15 text-[#2457D6] dark:text-blue-400 text-[10.5px] font-bold">
                    {ex.badge}
                  </span>
                  <h4 className="text-sm font-bold">{ex.title}</h4>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(ex.target)}
                  className="inline-flex items-center gap-1.5 h-7 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer"
                >
                  <span>{ex.targetLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="space-y-2">
                {ex.steps.map((line, i) => (
                  <div
                    key={i}
                    className="p-3 rounded-md bg-slate-50 dark:bg-[#141E27] border border-slate-200/80 dark:border-[#293746] text-xs text-slate-700 dark:text-[#C6D4DF] leading-relaxed"
                  >
                    {line}
                  </div>
                ))}
              </div>
            </article>
          ))}

          {/* Rappel des garde-fous sécurité industrielle */}
          <div className="rounded-lg bg-amber-50/80 dark:bg-amber-950/25 border border-amber-300/80 dark:border-amber-800/60 p-4 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs">
              <div className="font-bold text-amber-900 dark:text-amber-300">
                Règle d’or de sécurité industrielle
              </div>
              <p className="text-amber-900/85 dark:text-amber-200/85 leading-relaxed">
                Un logiciel et son assistant IA sont des outils d’organisation et d’aide à la décision. Avant toute intervention mécanique ou électrique, appliquez toujours vos procédures de consignation (LOTO), vérifiez l’absence de tension/pression et validez la remise en service par un professionnel habilité.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
