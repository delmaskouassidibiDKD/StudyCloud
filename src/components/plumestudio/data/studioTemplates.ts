import type {
  CoverDesignStyle,
  CreativeDocument,
  DocSection,
  DocumentTheme,
  PageOrientation,
  ProjectCategory,
} from '../types/studio';

export interface StudioTemplate {
  id: string;
  title: string;
  shortLabel: string;
  category: Exclude<ProjectCategory, 'pdf'>;
  summary: string;
  formatTag: string;
  pageBadge: string;
  accentColor: string;
  secondaryColor: string;
  orientation: PageOrientation;
  hasDoubleBorder: boolean;
  coverStyle: CoverDesignStyle;
  previewHeader: string;
  previewTitle: string;
  previewSubtitle: string;
  leftLogoLabel: string;
  rightLogoLabel: string;
  badgeText: string;
  createDocument: () => CreativeDocument;
}

interface TemplateBlueprint {
  id: string;
  title: string;
  shortLabel: string;
  category: Exclude<ProjectCategory, 'pdf'>;
  theme: DocumentTheme;
  summary: string;
  formatTag: string;
  pageBadge: string;
  accentColor: string;
  secondaryColor: string;
  orientation?: PageOrientation;
  hasDoubleBorder?: boolean;
  showCover?: boolean;
  coverStyle: CoverDesignStyle;
  previewHeader: string;
  previewTitle: string;
  previewSubtitle: string;
  leftLogoLabel: string;
  rightLogoLabel: string;
  badgeText: string;
  docTitle: string;
  docSubtitle: string;
  author: string;
  organization: string;
  dateLabel: string;
  sections: () => DocSection[];
}

function defineTemplate(bp: TemplateBlueprint): StudioTemplate {
  const orientation = bp.orientation ?? 'portrait';
  const hasDoubleBorder = bp.hasDoubleBorder ?? false;
  const showCover = bp.showCover ?? (bp.category !== 'certificat' && bp.category !== 'cv');
  return {
    id: bp.id,
    title: bp.title,
    shortLabel: bp.shortLabel,
    category: bp.category,
    summary: bp.summary,
    formatTag: bp.formatTag,
    pageBadge: bp.pageBadge,
    accentColor: bp.accentColor,
    secondaryColor: bp.secondaryColor,
    orientation,
    hasDoubleBorder,
    coverStyle: bp.coverStyle,
    previewHeader: bp.previewHeader,
    previewTitle: bp.previewTitle,
    previewSubtitle: bp.previewSubtitle,
    leftLogoLabel: bp.leftLogoLabel,
    rightLogoLabel: bp.rightLogoLabel,
    badgeText: bp.badgeText,
    createDocument: () => ({
      title: bp.docTitle,
      subtitle: bp.docSubtitle,
      author: bp.author,
      organization: bp.organization,
      dateLabel: bp.dateLabel,
      category: bp.category,
      theme: bp.theme,
      orientation,
      showBorder: hasDoubleBorder,
      showCover,
      accentColor: bp.accentColor,
      secondaryColor: bp.secondaryColor,
      coverStyle: bp.coverStyle,
      leftLogoLabel: bp.leftLogoLabel,
      rightLogoLabel: bp.rightLogoLabel,
      badgeText: bp.badgeText,
      sections: bp.sections(),
    }),
  };
}

export const STUDIO_TEMPLATES: StudioTemplate[] = [
  // ===========================================================================
  // 1. RAPPORTS & MÉMOIRES — 10 MODÈLES AUX MISES EN PAGE TOTALEMENT DIFFÉRENTES
  // ===========================================================================
  defineTemplate({
    id: 'tpl-rap-bts-tricolore',
    title: 'Rapport de Stage BTS Officiel',
    shortLabel: 'BTS Ruban & Logos',
    category: 'rapport',
    theme: 'moderne',
    summary:
      'Page de garde officielle avec ruban tricolore diagonal, armoiries, double logo entreprise/école et cadre de thème centré.',
    formatTag: 'Ruban Tricolore · Double Logo',
    pageBadge: '4 pages',
    accentColor: '#1E3A8A',
    secondaryColor: '#EA580C',
    hasDoubleBorder: true,
    coverStyle: 'rapport-bts-tricolore',
    previewHeader: 'RÉPUBLIQUE · MINISTÈRE',
    previewTitle: 'Rapport de Stage BTS · Soutenance',
    previewSubtitle: 'Étude technique, diagnostic terrain & plan de remise en état',
    leftLogoLabel: 'ENTREPRISE',
    rightLogoLabel: 'INSTITUT BTS',
    badgeText: '2025–2026',
    docTitle: 'RAPPORT DE STAGE POUR LA SOUTENANCE DU BTS',
    docSubtitle: 'Diagnostic technique des installations, plan de remise en état et devis estimatif',
    author: 'Présenté par : Nom & Prénoms du Candidat',
    organization: 'RÉPUBLIQUE DE CÔTE D’IVOIRE · MINISTÈRE DE L’ENSEIGNEMENT SUPÉRIEUR',
    dateLabel: 'Session 2025 – 2026',
    sections: () => [
      {
        id: 'bts-1',
        title: 'Introduction & Présentation de la structure d’accueil',
        subtitle: 'Historique, missions et organisation du service technique',
        blocks: [
          {
            id: 'bts-b1',
            type: 'paragraph',
            text: 'Effectué dans le cadre de l’obtention du Brevet de Technicien Supérieur, ce stage pratique a permis d’analyser en profondeur les installations de production et de proposer des améliorations durables.',
          },
          {
            id: 'bts-b2',
            type: 'bullets',
            items: [
              'Recensement complet des équipements et repérage des zones critiques.',
              'Contrôle normatif, mesures électriques et relevé des écarts sécurité.',
              'Proposition d’un plan de maintenance préventive accompagné d’un chiffrage détaillé.',
            ],
          },
        ],
      },
      {
        id: 'bts-2',
        title: 'Tableau synoptique des constats & actions',
        blocks: [
          {
            id: 'bts-b3',
            type: 'table',
            table: {
              headers: ['Zone / Équipement', 'Anomalie constatée', 'Criticité', 'Action recommandée'],
              rows: [
                ['Coffrets de distribution', 'Étanchéité IP altérée & repérage manquant', 'Critique', 'Remplacement IP65 & gravure'],
                ['Protections DDR', 'Calibrage non conforme 30 mA', 'Critique', 'Installation DDR certifiés'],
                ['Borniers de puissance', 'Échauffement détecté à la caméra', 'Élevée', 'Resserrage au couple & cosses'],
                ['Dossier technique', 'Schémas unifilaires obsolètes', 'Moyenne', 'Mise à jour et plastification'],
              ],
            },
          },
        ],
      },
      {
        id: 'bts-3',
        title: 'Conclusion & Perspectives',
        blocks: [
          {
            id: 'bts-b4',
            type: 'paragraph',
            text: 'Cette mission a renforcé nos compétences pratiques tout en livrant à l’entreprise un plan d’action concret immédiatement déployable par les équipes maintenance.',
          },
          {
            id: 'bts-b5',
            type: 'signature',
            signature: {
              placeAndDate: 'Soutenu publiquement · Session 2025 – 2026',
              leftLabel: 'Maître de Stage',
              leftName: 'Responsable Technique',
              rightLabel: 'Encadrant Pédagogique',
              rightName: 'Professeur Référent',
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-rap-memoire-acad',
    title: 'Mémoire Universitaire Licence & Master',
    shortLabel: 'Mémoire Académique',
    category: 'rapport',
    theme: 'editorial',
    summary:
      'Couverture universitaire solennelle à symétrie classique, blason académique, filets horizontaux et encart jury.',
    formatTag: 'Classique · Blason Universitaire',
    pageBadge: '4 pages',
    accentColor: '#7F1D1D',
    secondaryColor: '#B45309',
    hasDoubleBorder: true,
    coverStyle: 'rapport-memoire-academique',
    previewHeader: 'UNIVERSITÉ & FACULTÉ',
    previewTitle: 'Mémoire de Fin de Cycle Master II',
    previewSubtitle: 'Problématique, méthodologie empirique & recommandations',
    leftLogoLabel: 'FACULTÉ DES SCIENCES',
    rightLogoLabel: 'MASTER II',
    badgeText: '2026',
    docTitle: 'MÉMOIRE DE FIN D’ÉTUDES DE MASTER II',
    docSubtitle: 'Transformation numérique et compétitivité opérationnelle des PME : étude empirique',
    author: 'Présenté par : Nom du Candidat · Directeur : Pr. Encadrant',
    organization: 'UNIVERSITÉ · ÉCOLE DOCTORALE & FACULTÉ DE GESTION',
    dateLabel: 'Année Académique 2025 – 2026',
    sections: () => [
      {
        id: 'mem-1',
        title: 'Problématique & Revue de littérature',
        blocks: [
          {
            id: 'mem-b1',
            type: 'paragraph',
            text: 'L’accélération des usages numériques redéfinit la chaîne de valeur des entreprises. Ce mémoire interroge les leviers organisationnels qui conditionnent le retour sur investissement digital.',
          },
          {
            id: 'mem-b2',
            type: 'quote',
            text: '« La maturité numérique repose autant sur la formation des équipes que sur le choix des outils métiers. »',
          },
        ],
      },
      {
        id: 'mem-2',
        title: 'Méthodologie & Résultats d’enquête',
        blocks: [
          {
            id: 'mem-b3',
            type: 'table',
            table: {
              headers: ['Dimension étudiée', 'Échantillon', 'Score moyen', 'Impact observé'],
              rows: [
                ['Facturation digitale', '48 PME', '82 %', 'Gain de trésorerie +18 jours'],
                ['Relation client CRM', '48 PME', '64 %', 'Fidélisation en hausse de 27 %'],
                ['Pilotage des stocks', '48 PME', '59 %', 'Ruptures réduites de 34 %'],
              ],
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-rap-split-ing',
    title: 'Rapport d’Ingénierie & Maintenance',
    shortLabel: 'Colonne Latérale',
    category: 'rapport',
    theme: 'moderne',
    summary:
      'Mise en page asymétrique avec colonne latérale graphique pleine hauteur, année verticale géante et repères techniques.',
    formatTag: 'Asymétrique · Colonne Latérale',
    pageBadge: '4 pages',
    accentColor: '#0F4C5C',
    secondaryColor: '#06B6D4',
    coverStyle: 'rapport-split-vertical',
    previewHeader: 'INGÉNIERIE INDUSTRIELLE',
    previewTitle: 'Rapport d’Audit & Fiabilité Équipements',
    previewSubtitle: 'Indicateurs MTBF, disponibilité machine et plan préventif',
    leftLogoLabel: 'BUREAU D’ÉTUDES',
    rightLogoLabel: 'ISO 9001',
    badgeText: '2026',
    docTitle: 'RAPPORT D’INGÉNIERIE ET FIABILITÉ INDUSTRIELLE',
    docSubtitle: 'Analyse de disponibilité des lignes de production et optimisation de la maintenance préventive',
    author: 'Direction Technique & Maintenance',
    organization: 'BUREAU D’ÉTUDES INDUSTRIELLES · DIVISION FIABILITÉ',
    dateLabel: 'Édition 2026',
    sections: () => [
      {
        id: 'ing-1',
        title: 'Synthèse des indicateurs de performance',
        blocks: [
          {
            id: 'ing-b1',
            type: 'table',
            table: {
              headers: ['Ligne', 'Disponibilité', 'MTBF (h)', 'MTTR (h)'],
              rows: [
                ['Ligne A · Conditionnement', '96,4 %', '184 h', '1,8 h'],
                ['Ligne B · Assemblage', '91,2 %', '112 h', '3,1 h'],
                ['Utilités & Air comprimé', '98,9 %', '420 h', '0,9 h'],
              ],
            },
          },
        ],
      },
      {
        id: 'ing-2',
        title: 'Plan d’actions correctives prioritaires',
        blocks: [
          {
            id: 'ing-b2',
            type: 'bullets',
            items: [
              'Déploiement de rondes thermographiques mensuelles sur les armoires motrices.',
              'Standardisation du stock de pièces critiques (capteurs, variateurs, roulements).',
              'Digitalisation des bons d’intervention sous GMAO.',
            ],
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-rap-audit-diag',
    title: 'Rapport d’Audit & Conformité',
    shortLabel: 'En-tête Diagonal',
    category: 'rapport',
    theme: 'moderne',
    summary:
      'En-tête polygonal bicolore dynamique avec pastilles d’évaluation Audit / Risques / Plan directement sur la couverture.',
    formatTag: 'Géométrique · En-tête Diagonal',
    pageBadge: '4 pages',
    accentColor: '#1E293B',
    secondaryColor: '#0284C7',
    coverStyle: 'rapport-geometrique-diagonale',
    previewHeader: 'AUDIT & CONFORMITÉ',
    previewTitle: 'Audit Qualité, Sécurité & Environnement',
    previewSubtitle: 'Cartographie des risques et feuille de route de mise en conformité',
    leftLogoLabel: 'CABINET AUDIT',
    rightLogoLabel: 'QSE',
    badgeText: 'AUDIT 2026',
    docTitle: 'RAPPORT D’AUDIT QUALITÉ, SÉCURITÉ & CONFORMITÉ',
    docSubtitle: 'Évaluation complète du site, hiérarchisation des risques et calendrier correctif',
    author: 'Cabinet d’Audit Indépendant',
    organization: 'DIRECTION AUDIT INTERNE & MAÎTRISE DES RISQUES',
    dateLabel: 'Mars 2026',
    sections: () => [
      {
        id: 'aud-1',
        title: 'Matrice des risques & conformité',
        blocks: [
          {
            id: 'aud-b1',
            type: 'table',
            table: {
              headers: ['Domaine', 'Conformité', 'Écarts majeurs', 'Échéance'],
              rows: [
                ['Sécurité incendie', '88 %', '1 point', '30 jours'],
                ['Habilitations personnel', '94 %', '0 point', 'Maintenu'],
                ['Gestion des déchets', '76 %', '2 points', '60 jours'],
              ],
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-rap-dark-exec',
    title: 'Rapport Annuel Direction Générale',
    shortLabel: 'Prestige Sombre & Or',
    category: 'rapport',
    theme: 'editorial',
    summary:
      'Couverture exécutive sombre avec encadrement doré, arcs architecturaux et bandeau de chiffres clés en façade.',
    formatTag: 'Direction · Sombre & Or',
    pageBadge: '4 pages',
    accentColor: '#0F172A',
    secondaryColor: '#D4AF37',
    coverStyle: 'rapport-dark-executif',
    previewHeader: 'RAPPORT ANNUEL',
    previewTitle: 'Bilan d’Activité & Perspectives Stratégiques',
    previewSubtitle: 'Croissance, performance opérationnelle et gouvernance du groupe',
    leftLogoLabel: 'GROUPE HORIZON',
    rightLogoLabel: 'BOARD',
    badgeText: '2025–2026',
    docTitle: 'RAPPORT ANNUEL D’ACTIVITÉ & PERFORMANCE',
    docSubtitle: 'Faits marquants, résultats financiers consolidés et cap stratégique 2026–2028',
    author: 'Direction Générale · Conseil d’Administration',
    organization: 'GROUPE HORIZON INTERNATIONAL',
    dateLabel: 'Exercice 2025 – 2026',
    sections: () => [
      {
        id: 'exe-1',
        title: 'Mot de la Direction Générale',
        blocks: [
          {
            id: 'exe-b1',
            type: 'quote',
            text: '« Grâce à l’engagement de nos équipes et à une discipline d’exécution constante, notre chiffre d’affaires progresse de 24 % cette année. »',
          },
          {
            id: 'exe-b2',
            type: 'table',
            table: {
              headers: ['Indicateur', '2024', '2025', 'Évolution'],
              rows: [
                ['Chiffre d’affaires', '420 M FCFA', '521 M FCFA', '+24,0 %'],
                ['Marge opérationnelle', '16,5 %', '19,8 %', '+3,3 pts'],
                ['Satisfaction client', '93 %', '98 %', '+5 pts'],
              ],
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-rap-vague-ong',
    title: 'Rapport de Mission ONG & Impact Social',
    shortLabel: 'Vagues Organiques',
    category: 'rapport',
    theme: 'moderne',
    summary:
      'Vagues fluides en haut et en bas de page, macaron blason central et cartouche de partenaires institutionnels.',
    formatTag: 'ONG & Impact · Vagues',
    pageBadge: '4 pages',
    accentColor: '#15803D',
    secondaryColor: '#34D399',
    coverStyle: 'rapport-vague-institutionnelle',
    previewHeader: 'PROGRAMME TERRAIN',
    previewTitle: 'Rapport d’Impact & Mission Communautaire',
    previewSubtitle: 'Accès à l’eau potable, formation locale et indicateurs bénéficiaires',
    leftLogoLabel: 'ONG ESPOIR',
    rightLogoLabel: 'BAILLEURS',
    badgeText: 'IMPACT 2026',
    docTitle: 'RAPPORT DE MISSION TERRAIN & IMPACT SOCIAL',
    docSubtitle: 'Bilan des réalisations communautaires, bénéficiaires touchés et pérennité du projet',
    author: 'Coordination des Programmes',
    organization: 'ALLIANCE DÉVELOPPEMENT DURABLE',
    dateLabel: 'Rapport Semestriel 2026',
    sections: () => [
      {
        id: 'ong-1',
        title: 'Résultats atteints par localité',
        blocks: [
          {
            id: 'ong-b1',
            type: 'table',
            table: {
              headers: ['Zone d’intervention', 'Ouvrages livrés', 'Ménages bénéficiaires', 'Comités formés'],
              rows: [
                ['Secteur Nord', '4 forages solaires', '1 250 ménages', '4 comités'],
                ['Secteur Centre', '3 châteaux d’eau', '980 ménages', '3 comités'],
                ['Secteur Est', '5 bornes fontaines', '1 420 ménages', '5 comités'],
              ],
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-rap-suisse-fin',
    title: 'Rapport Financier (Grille Suisse)',
    shortLabel: 'Grille Suisse',
    category: 'rapport',
    theme: 'moderne',
    summary:
      'Architecture suisse ultra-rigoureuse en grille modulaire, millésime géant et pastille géométrique de direction financière.',
    formatTag: 'Finance · Grille Modulaire',
    pageBadge: '4 pages',
    accentColor: '#111827',
    secondaryColor: '#DC2626',
    coverStyle: 'rapport-suisse-grille',
    previewHeader: 'RAPPORT FINANCIER',
    previewTitle: 'Bilan Comptable & Analyse de Trésorerie',
    previewSubtitle: 'Compte de résultat, ratios clés et prévisions budgétaires',
    leftLogoLabel: 'DIRECTION FINANCIÈRE',
    rightLogoLabel: 'CONFIDENTIEL',
    badgeText: 'FY26',
    docTitle: 'RAPPORT FINANCIER & ANALYSE DE PERFORMANCE',
    docSubtitle: 'Synthèse des états financiers, structure bilancielle et trajectoire de trésorerie',
    author: 'Direction Administrative et Financière',
    organization: 'COMITÉ FINANCIER & CONTRÔLE DE GESTION',
    dateLabel: 'Clôture Exercice 2026',
    sections: () => [
      {
        id: 'fin-1',
        title: 'Synthèse du compte de résultat',
        blocks: [
          {
            id: 'fin-b1',
            type: 'table',
            table: {
              headers: ['Poste', 'Budget', 'Réalisé', 'Écart'],
              rows: [
                ['Produits d’exploitation', '310 M', '334 M', '+7,7 %'],
                ['Charges d’exploitation', '245 M', '248 M', '+1,2 %'],
                ['Excédent Brut (EBE)', '65 M', '86 M', '+32,3 %'],
              ],
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-rap-chevron-btp',
    title: 'Rapport de Chantier & Génie Civil',
    shortLabel: 'Bandes Chantier BTP',
    category: 'rapport',
    theme: 'moderne',
    summary:
      'Frise industrielle à chevrons en bordure gauche, encadré technique accentué et cartouches Maître d’Œuvre / Chantier.',
    formatTag: 'BTP · Chevrons Techniques',
    pageBadge: '4 pages',
    accentColor: '#1E293B',
    secondaryColor: '#F59E0B',
    coverStyle: 'rapport-cadre-chevron',
    previewHeader: 'SUIVI DE CHANTIER',
    previewTitle: 'Rapport d’Avancement Travaux & Génie Civil',
    previewSubtitle: 'Avancement physique par lot, contrôles béton et sécurité site',
    leftLogoLabel: 'MAÎTRE D’ŒUVRE',
    rightLogoLabel: 'LOT GROS ŒUVRE',
    badgeText: 'MOIS 06',
    docTitle: 'RAPPORT MENSUEL D’AVANCEMENT DE CHANTIER',
    docSubtitle: 'Suivi physique et financier des lots, contrôles qualité et sécurité HSE',
    author: 'Ingénieur Conducteur de Travaux',
    organization: 'BUREAU DE CONTRÔLE & MAÎTRISE D’ŒUVRE BTP',
    dateLabel: 'Rapport N° 06 · 2026',
    sections: () => [
      {
        id: 'btp-1',
        title: 'Avancement physique par lot',
        blocks: [
          {
            id: 'btp-b1',
            type: 'table',
            table: {
              headers: ['Lot technique', 'Prévu', 'Réalisé', 'Statut'],
              rows: [
                ['Terrassement & Fondations', '100 %', '100 %', 'Réceptionné'],
                ['Élévation Gros Œuvre', '85 %', '88 %', 'En avance'],
                ['Réseaux Électricité / Plomberie', '40 %', '42 %', 'Conforme'],
              ],
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-rap-bandeau-marche',
    title: 'Étude de Marché & Dossier Stratégique',
    shortLabel: 'Bandeau Central',
    category: 'rapport',
    theme: 'moderne',
    summary:
      'Large ruban horizontal coloré traversant le centre d’une couverture blanche épurée pour un impact éditorial immédiat.',
    formatTag: 'Stratégie · Bandeau Central',
    pageBadge: '4 pages',
    accentColor: '#312E81',
    secondaryColor: '#F43F5E',
    coverStyle: 'rapport-bandeau-central',
    previewHeader: 'ÉTUDE SECTORIELLE',
    previewTitle: 'Étude de Marché & Positionnement Commercial',
    previewSubtitle: 'Analyse concurrence, segments porteurs et stratégie d’entrée',
    leftLogoLabel: 'MARKETING LAB',
    rightLogoLabel: 'SYNTHÈSE',
    badgeText: 'Q2 2026',
    docTitle: 'ÉTUDE DE MARCHÉ & POSITIONNEMENT CONCURRENTIEL',
    docSubtitle: 'Cartographie de la demande, benchmark des acteurs clés et recommandations go-to-market',
    author: 'Pôle Études & Stratégie',
    organization: 'OBSERVATOIRE DES MARCHÉS',
    dateLabel: 'Deuxième Trimestre 2026',
    sections: () => [
      {
        id: 'mar-1',
        title: 'Segmentation & potentiel de marché',
        blocks: [
          {
            id: 'mar-b1',
            type: 'bullets',
            items: [
              'Croissance annuelle estimée du secteur à +14 % sur les trois prochaines années.',
              'Forte attente clients sur la rapidité de livraison et la transparence tarifaire.',
              'Opportunité de différenciation par une offre hybride digitale + proximité.',
            ],
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-rap-these-science',
    title: 'Thèse & Publication Scientifique',
    shortLabel: 'Publication & Résumé',
    category: 'rapport',
    theme: 'editorial',
    summary:
      'Présentation académique internationale avec filet d’en-tête, encadré Résumé / Abstract dès la couverture et double métadonnée.',
    formatTag: 'Recherche · Encadré Abstract',
    pageBadge: '4 pages',
    accentColor: '#0F766E',
    secondaryColor: '#14B8A6',
    coverStyle: 'rapport-scientifique-double',
    previewHeader: 'REVUE & LABORATOIRE',
    previewTitle: 'Modélisation Énergétique des Micro-Réseaux Solaires',
    previewSubtitle: 'Approche expérimentale, simulations et validation terrain',
    leftLogoLabel: 'LABO ÉNERGIE',
    rightLogoLabel: 'VOL. 12',
    badgeText: 'ISSN 2026',
    docTitle: 'MODÉLISATION ET OPTIMISATION DES MICRO-RÉSEAUX SOLAIRES',
    docSubtitle: 'Contribution scientifique à l’hybridation solaire-stockage en zone périurbaine',
    author: 'Équipe de Recherche · Laboratoire Énergie & Systèmes',
    organization: 'CENTRE DE RECHERCHE SCIENTIFIQUE',
    dateLabel: 'Publication 2026',
    sections: () => [
      {
        id: 'sci-1',
        title: 'Protocole expérimental & résultats clés',
        blocks: [
          {
            id: 'sci-b1',
            type: 'paragraph',
            text: 'Les mesures relevées sur douze mois démontrent une réduction de 38 % des coupures grâce à l’algorithme de pilotage prédictif des batteries lithium-fer-phosphate.',
          },
        ],
      },
    ],
  }),

  // ===========================================================================
  // 2. E-BOOKS & GUIDES PDF À VENDRE — 10 COUVERTURES TOTALEMENT DIFFÉRENTES
  // ===========================================================================
  defineTemplate({
    id: 'tpl-ebk-luxe-or',
    title: 'E-book Business Prestige (Noir & Or)',
    shortLabel: 'Luxe Art Déco',
    category: 'ebook',
    theme: 'editorial',
    summary:
      'Couverture sombre haut de gamme à cadre doré Art Déco et losange lumineux — idéale pour vendre un e-book business premium.',
    formatTag: 'Luxe Noir & Or · À Vendre',
    pageBadge: '5 pages',
    accentColor: '#0D111A',
    secondaryColor: '#D4AF37',
    coverStyle: 'ebook-luxe-or',
    previewHeader: 'ÉDITION PREMIUM',
    previewTitle: 'L’Art de Bâtir une Entreprise Rentable',
    previewSubtitle: 'Stratégies éprouvées pour vendre et croître durablement',
    leftLogoLabel: 'COLLECTION BUSINESS',
    rightLogoLabel: 'PDF',
    badgeText: 'BEST-SELLER',
    docTitle: 'L’ART DE BÂTIR UNE ENTREPRISE RENTABLE',
    docSubtitle: 'La méthode complète en 4 étapes pour créer une offre irrésistible et générer vos ventes',
    author: 'Par Votre Nom d’Auteur',
    organization: 'ÉDITION PREMIUM · GUIDE NUMÉRIQUE',
    dateLabel: 'Édition 2026',
    sections: () => [
      {
        id: 'ebl-1',
        title: 'Chapitre 1 : Concevoir une offre que vos clients attendent',
        blocks: [
          {
            id: 'ebl-b1',
            type: 'paragraph',
            text: 'Un produit digital se vend avant tout par la clarté de la transformation qu’il promet. Avant d’écrire la moindre page, identifiez un problème urgent et précis.',
          },
          {
            id: 'ebl-b2',
            type: 'bullets',
            items: [
              'Formulez une promesse mesurable compréhensible en cinq secondes.',
              'Intégrez des modèles prêts à l’emploi et des checklists actionnables.',
              'Positionnez votre prix sur la valeur obtenue plutôt que sur le nombre de pages.',
            ],
          },
        ],
      },
      {
        id: 'ebl-2',
        title: 'Chapitre 2 : Plan de lancement sur 14 jours',
        blocks: [
          {
            id: 'ebl-b3',
            type: 'table',
            table: {
              headers: ['Phase', 'Action prioritaire', 'Objectif'],
              rows: [
                ['Jours 1–4', 'Teasing coulisses & liste d’attente', 'Créer l’intérêt'],
                ['Jours 5–9', 'Extraits gratuits & témoignages', 'Bâtir la confiance'],
                ['Jours 10–14', 'Ouverture des ventes & bonus limité', 'Convertir'],
              ],
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-ebk-magazine',
    title: 'Guide Pratique Style Magazine',
    shortLabel: 'Style Magazine',
    category: 'ebook',
    theme: 'editorial',
    summary:
      'Têtière éditoriale façon grand magazine avec bloc de titre coloré et grand numéro d’édition en filigrane.',
    formatTag: 'Magazine · Numéro Géant',
    pageBadge: '5 pages',
    accentColor: '#BE123C',
    secondaryColor: '#FDA4AF',
    coverStyle: 'ebook-magazine-editorial',
    previewHeader: 'MAGAZINE PRO',
    previewTitle: 'Créer une Marque Personnelle Mémorable',
    previewSubtitle: 'Identité visuelle, storytelling et présence sur les réseaux',
    leftLogoLabel: 'ÉDITION N°01',
    rightLogoLabel: 'PDF',
    badgeText: 'N° 01',
    docTitle: 'CRÉER UNE MARQUE PERSONNELLE MÉMORABLE',
    docSubtitle: 'Le guide éditorial complet pour affirmer votre expertise et attirer vos clients idéaux',
    author: 'Rédaction & Direction Créative',
    organization: 'MAGAZINE CRÉATEURS · HORS-SÉRIE',
    dateLabel: 'Numéro 01 · 2026',
    sections: () => [
      {
        id: 'mag-1',
        title: 'Dossier 01 : Clarifier votre signature éditoriale',
        blocks: [
          {
            id: 'mag-b1',
            type: 'paragraph',
            text: 'Une marque personnelle forte repose sur trois piliers : une voix reconnaissable, des preuves concrètes de savoir-faire et une régularité de publication.',
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-ebk-diagonale',
    title: 'Playbook Vente & Marketing Digital',
    shortLabel: 'Split Diagonal',
    category: 'ebook',
    theme: 'moderne',
    summary:
      'Couverture ultra-dynamique coupée en diagonale avec pastille ronde flottante « 30 JOURS » — parfaite pour guides marketing.',
    formatTag: 'Diagonale · Pastille Ronde',
    pageBadge: '5 pages',
    accentColor: '#1D4ED8',
    secondaryColor: '#FACC15',
    coverStyle: 'ebook-diagonale-impact',
    previewHeader: 'PLAYBOOK VENTE',
    previewTitle: 'Vendre sur WhatsApp & Réseaux Sociaux',
    previewSubtitle: 'Scripts de messages, tunnels courts et relances efficaces',
    leftLogoLabel: 'ACADÉMIE DIGITALE',
    rightLogoLabel: 'GUIDE',
    badgeText: '30 JOURS',
    docTitle: 'VENDRE SUR WHATSAPP & RÉSEAUX SOCIAUX',
    docSubtitle: 'Scripts de vente prêts à copier, catalogue optimisé et méthode quotidienne sur 30 jours',
    author: 'Par Votre Nom d’Auteur',
    organization: 'PLAYBOOK CROISSANCE DIGITALE',
    dateLabel: 'Édition 2026',
    sections: () => [
      {
        id: 'dia-1',
        title: 'Transformer chaque message entrant en commande',
        blocks: [
          {
            id: 'dia-b1',
            type: 'bullets',
            items: [
              'Répondez en moins de 5 minutes avec un message d’accueil chaleureux et structuré.',
              'Présentez toujours 2 options claires (Offre Essentielle et Offre Complète).',
              'Relancez avec tact à J+2 en partageant un avis client vérifié.',
            ],
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-ebk-botanique',
    title: 'Livre de Recettes & Bien-Être',
    shortLabel: 'Arche Botanique',
    category: 'ebook',
    theme: 'editorial',
    summary:
      'Papier crème chaleureux avec fenêtre arquée élégante et illustration botanique — conçu pour la cuisine, nutrition et lifestyle.',
    formatTag: 'Arche · Illustration Botanique',
    pageBadge: '5 pages',
    accentColor: '#9A3412',
    secondaryColor: '#65A30D',
    coverStyle: 'ebook-botanique-cuisine',
    previewHeader: 'CUISINE & SANTÉ',
    previewTitle: '15 Recettes Saines & Savoureuses',
    previewSubtitle: 'Menus équilibrés, astuces fraîcheur et courses de la semaine',
    leftLogoLabel: 'ATELIER SAVEURS',
    rightLogoLabel: 'RECETTES',
    badgeText: '15 RECETTES',
    docTitle: '15 RECETTES SAINES & SAVOUREUSES DU QUOTIDIEN',
    docSubtitle: 'Des plats rapides, nutritifs et gourmands avec fiches ingrédients et planning hebdomadaire',
    author: 'Chef & Nutritionniste',
    organization: 'ÉDITIONS TABLE & BIEN-ÊTRE',
    dateLabel: 'Collection Cuisine 2026',
    sections: () => [
      {
        id: 'bot-1',
        title: 'Recette 01 : Bol vitalité avocat, patate douce & sésame',
        blocks: [
          {
            id: 'bot-b1',
            type: 'bullets',
            items: [
              'Préparation : 15 min · Cuisson : 20 min · Pour 2 personnes.',
              'Ingrédients : 1 patate douce, 1 avocat mûr, pois chiches rôtis, citron vert, huile d’olive.',
              'Astuce : ajoutez une pincée de gingembre frais râpé dans la vinaigrette.',
            ],
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-ebk-bauhaus',
    title: 'Manuel Productivité & Mindset (Bauhaus)',
    shortLabel: 'Affiche Bauhaus',
    category: 'ebook',
    theme: 'moderne',
    summary:
      'Couverture graphique inspirée du Bauhaus avec formes géométriques audacieuses sur fond crème — look librairie design.',
    formatTag: 'Bauhaus · Formes Géométriques',
    pageBadge: '5 pages',
    accentColor: '#EA580C',
    secondaryColor: '#1D4ED8',
    coverStyle: 'ebook-bauhaus-geometrique',
    previewHeader: 'MÉTHODE FOCUS',
    previewTitle: 'Doubler sa Productivité Sans S’épuiser',
    previewSubtitle: 'Systèmes simples, blocs de travail profond et clarté mentale',
    leftLogoLabel: 'ÉDITIONS PRATIQUE',
    rightLogoLabel: 'GUIDE',
    badgeText: '2026',
    docTitle: 'DOUBLER SA PRODUCTIVITÉ SANS S’ÉPUISER',
    docSubtitle: 'La méthode visuelle en 5 habitudes pour reprendre le contrôle de votre emploi du temps',
    author: 'Auteur & Coach Organisation',
    organization: 'COLLECTION ESPRIT CLAIR',
    dateLabel: 'Édition 2026',
    sections: () => [
      {
        id: 'bau-1',
        title: 'La règle des 3 priorités quotidiennes',
        blocks: [
          {
            id: 'bau-b1',
            type: 'paragraph',
            text: 'Chaque matin, identifiez trois tâches à fort levier et protégez un bloc de 90 minutes sans notification pour avancer sur la plus importante.',
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-ebk-finances-dos',
    title: 'Guide Finances Personnelles (Relié)',
    shortLabel: 'Tranche Reliée',
    category: 'ebook',
    theme: 'editorial',
    summary:
      'Allure de livre relié avec tranche verticale vert émeraude filetée or et médaillon central — idéal finance et patrimoine.',
    formatTag: 'Livre Relié · Médaillon',
    pageBadge: '5 pages',
    accentColor: '#065F46',
    secondaryColor: '#D97706',
    coverStyle: 'ebook-colonne-dos',
    previewHeader: 'FINANCES & ÉPARGNE',
    previewTitle: 'Maîtriser Son Budget & Épargner Chaque Mois',
    previewSubtitle: 'Méthode 50/30/20, fonds d’urgence et tableaux de suivi',
    leftLogoLabel: 'PATRIMOINE PRATIQUE',
    rightLogoLabel: 'PDF',
    badgeText: 'FINANCES',
    docTitle: 'MAÎTRISER SON BUDGET ET ÉPARGNER CHAQUE MOIS',
    docSubtitle: 'Guide concret pour organiser ses revenus, éliminer les fuites financières et investir sereinement',
    author: 'Conseiller en Éducation Financière',
    organization: 'COLLECTION PATRIMOINE & LIBERTÉ',
    dateLabel: 'Édition 2026',
    sections: () => [
      {
        id: 'ebd-1',
        title: 'Répartition mensuelle selon la méthode 50 / 30 / 20',
        blocks: [
          {
            id: 'ebd-b1',
            type: 'table',
            table: {
              headers: ['Catégorie', 'Part recommandée', 'Exemples de postes'],
              rows: [
                ['Besoins essentiels', '50 %', 'Loyer, alimentation, transport, factures'],
                ['Plaisirs & projets', '30 %', 'Sorties, formations, équipement'],
                ['Épargne & investissement', '20 %', 'Fonds de sécurité, épargne projet'],
              ],
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-ebk-tech-ia',
    title: 'Guide IA, Code & Métiers Tech',
    shortLabel: 'Tech & Matrice',
    category: 'ebook',
    theme: 'moderne',
    summary:
      'Couverture nocturne bleu-indigo avec matrice de points lumineuse, circuit vectoriel et filet vertical cyan moderne.',
    formatTag: 'Tech · Matrice Lumineuse',
    pageBadge: '5 pages',
    accentColor: '#1E1B4B',
    secondaryColor: '#38BDF8',
    coverStyle: 'ebook-tech-futur',
    previewHeader: 'TECH & IA',
    previewTitle: 'Guide Pratique de l’Automatisation & IA',
    previewSubtitle: 'Outils modernes, workflows no-code et cas d’usage métiers',
    leftLogoLabel: 'TECH STUDIO',
    rightLogoLabel: 'v2.0',
    badgeText: 'GUIDE 2026',
    docTitle: 'GUIDE PRATIQUE DE L’AUTOMATISATION & DES OUTILS IA',
    docSubtitle: 'Gagnez 10 heures par semaine grâce aux workflows intelligents appliqués aux entreprises',
    author: 'Consultant Transformation Digitale',
    organization: 'ÉDITIONS TECH & INNOVATION',
    dateLabel: 'Version 2.0 · 2026',
    sections: () => [
      {
        id: 'tec-1',
        title: 'Cartographier vos tâches répétitives automatisables',
        blocks: [
          {
            id: 'tec-b1',
            type: 'bullets',
            items: [
              'Automatisation des comptes-rendus et suivis clients.',
              'Génération assistée de propositions, e-mails et fiches produits.',
              'Tableaux de bord automatiques mis à jour sans saisie manuelle.',
            ],
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-ebk-workbook',
    title: 'Cahier de Formation & Workbook',
    shortLabel: 'Cahier Spirale',
    category: 'ebook',
    theme: 'moderne',
    summary:
      'Vrai design de cahier d’exercices à spirale avec fond pointillé, étiquette titre vive et bloc checklist interactif.',
    formatTag: 'Workbook · Reliure Spirale',
    pageBadge: '5 pages',
    accentColor: '#0284C7',
    secondaryColor: '#FACC15',
    coverStyle: 'ebook-cahier-workbook',
    previewHeader: 'CAHIER PRATIQUE',
    previewTitle: 'Workbook : Réussir sa Prise de Parole',
    previewSubtitle: 'Exercices guidés, grilles d’auto-évaluation et fiches mémo',
    leftLogoLabel: 'FORMATION PRO',
    rightLogoLabel: 'EXERCICES',
    badgeText: 'WORKBOOK',
    docTitle: 'CAHIER DE FORMATION : RÉUSSIR SA PRISE DE PAROLE',
    docSubtitle: 'Exercices pratiques, préparation mentale et fiches d’entraînement progressives',
    author: 'Formateur & Conférencier',
    organization: 'ATELIER PÉDAGOGIQUE',
    dateLabel: 'Cahier Participant 2026',
    sections: () => [
      {
        id: 'wrk-1',
        title: 'Exercice 1 : Structurer votre accroche en 30 secondes',
        blocks: [
          {
            id: 'wrk-b1',
            type: 'bullets',
            items: [
              '[ ] Ouvrir par une question directe ou un chiffre marquant.',
              '[ ] Annoncer clairement le bénéfice pour votre auditoire.',
              '[ ] Conclure par un appel à l’action simple et mémorable.',
            ],
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-ebk-whitepaper',
    title: 'Livre Blanc & Étude B2B',
    shortLabel: 'Livre Blanc Graphique',
    category: 'ebook',
    theme: 'moderne',
    summary:
      'Monographie blanche architecturale à typographie massive et histogramme vectoriel — parfaite pour générer des prospects B2B.',
    formatTag: 'B2B · Graphique Vectoriel',
    pageBadge: '5 pages',
    accentColor: '#0F172A',
    secondaryColor: '#10B981',
    coverStyle: 'ebook-catalogue-minimal',
    previewHeader: 'LIVRE BLANC B2B',
    previewTitle: 'Tendances & Performance Commerciale 2026',
    previewSubtitle: 'Benchmarks sectoriels, chiffres clés et feuille de route',
    leftLogoLabel: 'INSIGHTS B2B',
    rightLogoLabel: 'ÉTUDE',
    badgeText: 'WHITE PAPER',
    docTitle: 'LIVRE BLANC : PERFORMANCE COMMERCIALE B2B 2026',
    docSubtitle: 'Étude des meilleures pratiques d’acquisition, fidélisation et pilotage des équipes',
    author: 'Cabinet Stratégie & Croissance',
    organization: 'ÉTUDES & LIVRES BLANCS',
    dateLabel: 'Édition 2026',
    sections: () => [
      {
        id: 'wbp-1',
        title: 'Chiffres clés de l’étude',
        blocks: [
          {
            id: 'wbp-b1',
            type: 'paragraph',
            text: 'Les organisations qui unifient leurs données marketing et commerciales réduisent leur cycle de vente moyen de 28 % dès le premier semestre.',
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-ebk-horizon',
    title: 'Guide Voyage, Culture & Immobilier',
    shortLabel: 'Bandeau Panoramique',
    category: 'ebook',
    theme: 'editorial',
    summary:
      'Couverture illustrée avec paysage panoramique géométrique en bandeau central et typographie éditoriale raffinée.',
    formatTag: 'Éditorial · Bandeau Paysage',
    pageBadge: '5 pages',
    accentColor: '#0369A1',
    secondaryColor: '#F59E0B',
    coverStyle: 'ebook-bandeau-photo',
    previewHeader: 'GUIDE IMMOBILIER',
    previewTitle: 'Investir dans l’Immobilier en Toute Sécurité',
    previewSubtitle: 'Vérifications foncières, financement et rentabilité locative',
    leftLogoLabel: 'COLLECTION HORIZONS',
    rightLogoLabel: 'GUIDE',
    badgeText: 'GUIDE PRATIQUE',
    docTitle: 'INVESTIR DANS L’IMMOBILIER EN TOUTE SÉCURITÉ',
    docSubtitle: 'Du choix du terrain au titre foncier : les étapes clés pour sécuriser votre projet',
    author: 'Expert Conseil Immobilier',
    organization: 'ÉDITIONS HORIZONS',
    dateLabel: 'Édition 2026',
    sections: () => [
      {
        id: 'hor-1',
        title: 'Les 7 vérifications juridiques avant de signer',
        blocks: [
          {
            id: 'hor-b1',
            type: 'bullets',
            items: [
              'Vérifier l’authenticité de l’arrêté de concession ou du titre foncier auprès du cadastre.',
              'Confirmer l’identité du vendeur et l’absence de litige ou d’hypothèque.',
              'Passer impérativement par un acte notarié enregistré.',
            ],
          },
        ],
      },
    ],
  }),

  // ===========================================================================
  // 3. CV & CERTIFICATS / DIPLÔMES — 10 MODÈLES (5 CV + 5 CERTIFICATS UNIQUES)
  // ===========================================================================
  defineTemplate({
    id: 'tpl-cv-sidebar',
    title: 'CV Exécutif (Colonne Sombre)',
    shortLabel: 'CV Colonne Gauche',
    category: 'cv',
    theme: 'moderne',
    summary:
      'Colonne latérale anthracite avec médaillon photo et jauges de compétences, face à un parcours clair et structuré.',
    formatTag: 'CV · Colonne Latérale',
    pageBadge: '1 page',
    accentColor: '#0F172A',
    secondaryColor: '#38BDF8',
    showCover: false,
    coverStyle: 'cv-sidebar-sombre',
    previewHeader: 'CURRICULUM VITAE',
    previewTitle: 'KOUASSI JEAN-MARC',
    previewSubtitle: 'Ingénieur Maintenance & Électrotechnique',
    leftLogoLabel: 'CV PRO',
    rightLogoLabel: 'A4',
    badgeText: 'CV',
    docTitle: 'KOUASSI JEAN-MARC — INGÉNIEUR MAINTENANCE & ÉLECTROTECHNIQUE',
    docSubtitle: 'Abidjan · +225 07 00 00 00 00 · jeanmarc.kouassi@email.com · 5 ans d’expérience',
    author: 'Kouassi Jean-Marc',
    organization: 'CURRICULUM VITAE',
    dateLabel: '2026',
    sections: () => [
      {
        id: 'cv1-1',
        title: 'Profil & Parcours Professionnel',
        blocks: [
          {
            id: 'cv1-b1',
            type: 'paragraph',
            text: 'Ingénieur en Électrotechnique et Maintenance Industrielle spécialisé dans la fiabilisation des installations BT/HTA, la conformité NF C 15-100 et le pilotage d’équipes terrain.',
          },
          {
            id: 'cv1-b2',
            type: 'heading',
            text: 'Expériences professionnelles',
          },
          {
            id: 'cv1-b3',
            type: 'bullets',
            items: [
              'Responsable Maintenance Adjoint — Industrie Agroalimentaire (2023 – Présent) : disponibilité machine portée à 96,5 %, supervision de 8 techniciens.',
              'Technicien Supérieur Électrotechnique — Bureau Technique (2021 – 2023) : remise en état de 22 coffrets industriels et schémas unifilaires.',
            ],
          },
          {
            id: 'cv1-b4',
            type: 'table',
            table: {
              headers: ['Compétences Techniques', 'Outils & Normes', 'Formations & Langues'],
              rows: [
                ['Électricité BT / HTA · Automatismes', 'AutoCAD, GMAO, NF C 15-100', 'BTS & Licence Électrotechnique'],
                ['Maintenance préventive & sécurité', 'Excel avancé, PLC Siemens', 'Français (natif) · Anglais technique'],
              ],
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-cv-banniere',
    title: 'CV Ingénieur & Tech (Bannière Haute)',
    shortLabel: 'CV Bannière & Timeline',
    category: 'cv',
    theme: 'moderne',
    summary:
      'Large bannière bleu marine en en-tête avec photo et coordonnées, suivie d’une frise chronologique nette en 2 colonnes.',
    formatTag: 'CV · Bannière + 2 Colonnes',
    pageBadge: '1 page',
    accentColor: '#1E3A8A',
    secondaryColor: '#F59E0B',
    showCover: false,
    coverStyle: 'cv-banniere-geometrique',
    previewHeader: 'CV INGÉNIEUR',
    previewTitle: 'AMINA TRAORÉ',
    previewSubtitle: 'Développeuse Full-Stack & Cloud',
    leftLogoLabel: 'TECH CV',
    rightLogoLabel: 'A4',
    badgeText: 'DEV',
    docTitle: 'AMINA TRAORÉ — DÉVELOPPEUSE FULL-STACK & ARCHITECTURE WEB',
    docSubtitle: 'Dakar / Remote · +221 77 000 00 00 · amina.traore@email.com · Portfolio en ligne',
    author: 'Amina Traoré',
    organization: 'CURRICULUM VITAE · INGÉNIERIE LOGICIELLE',
    dateLabel: '2026',
    sections: () => [
      {
        id: 'cv2-1',
        title: 'Expériences & Stack Technique',
        blocks: [
          {
            id: 'cv2-b1',
            type: 'bullets',
            items: [
              'Lead Frontend — FinTech Pay (2024 – 2026) : refonte complète de l’application web (+42 % de conversion).',
              'Développeuse Web — Agence Digitale Nova (2022 – 2024) : conception de 12 plateformes e-commerce et SaaS.',
            ],
          },
          {
            id: 'cv2-b2',
            type: 'table',
            table: {
              headers: ['Langages & Frameworks', 'Bases de données & Cloud', 'Diplômes'],
              rows: [
                ['TypeScript, React, Node.js, Python', 'PostgreSQL, Firebase, Docker', 'Master Génie Logiciel (Mention TB)'],
              ],
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-cv-droite',
    title: 'CV Commercial & Manager (Panneau Droit)',
    shortLabel: 'CV Colonne Droite',
    category: 'cv',
    theme: 'moderne',
    summary:
      'Mise en page inversée originale : large colonne principale à gauche et panneau chiffré d’impact commercial à droite.',
    formatTag: 'CV · Panneau Accent Droit',
    pageBadge: '1 page',
    accentColor: '#0F766E',
    secondaryColor: '#14B8A6',
    showCover: false,
    coverStyle: 'cv-colonne-droite',
    previewHeader: 'MANAGER B2B',
    previewTitle: 'MARC-ANTOINE KONÉ',
    previewSubtitle: 'Responsable Développement Commercial',
    leftLogoLabel: 'B2B',
    rightLogoLabel: 'KPI',
    badgeText: '+140%',
    docTitle: 'MARC-ANTOINE KONÉ — RESPONSABLE DÉVELOPPEMENT COMMERCIAL B2B',
    docSubtitle: 'Abidjan · +225 05 00 00 00 00 · ma.kone@email.com · Permis B',
    author: 'Marc-Antoine Koné',
    organization: 'CURRICULUM VITAE COMMERCIAL',
    dateLabel: '2026',
    sections: () => [
      {
        id: 'cv3-1',
        title: 'Réalisations chiffrées & Parcours',
        blocks: [
          {
            id: 'cv3-b1',
            type: 'quote',
            text: '+140 % de croissance du portefeuille Grands Comptes en 24 mois · Management d’une équipe de 6 commerciaux terrain.',
          },
          {
            id: 'cv3-b2',
            type: 'bullets',
            items: [
              'Responsable Commercial Régional — Groupe Distribution Plus (2023 – 2026) : négociation de 18 contrats cadres annuels.',
              'Chargé d’Affaires B2B — Solutions Pro (2020 – 2023) : dépassement des objectifs trimestriels à 118 % en moyenne.',
            ],
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-cv-suisse',
    title: 'CV Cadre & Finance (Minimaliste Suisse)',
    shortLabel: 'CV Minimaliste Suisse',
    category: 'cv',
    theme: 'editorial',
    summary:
      'Élégance internationale sans fioritures : en-tête serif centré, grille chronologique date/poste ultra-lisible pour finance et conseil.',
    formatTag: 'CV · Typographie Suisse',
    pageBadge: '1 page',
    accentColor: '#111827',
    secondaryColor: '#64748B',
    showCover: false,
    coverStyle: 'cv-suisse-minimal',
    previewHeader: 'FINANCE & AUDIT',
    previewTitle: 'CLAIRE DIALLO',
    previewSubtitle: 'Contrôleuse de Gestion & Audit Financier',
    leftLogoLabel: 'FINANCE',
    rightLogoLabel: 'A4',
    badgeText: 'EXÉCUTIF',
    docTitle: 'CLAIRE DIALLO — CONTRÔLEUSE DE GESTION & AUDIT FINANCIER',
    docSubtitle: 'Paris / Abidjan · claire.diallo@email.com · +33 6 00 00 00 00',
    author: 'Claire Diallo',
    organization: 'CURRICULUM VITAE · DIRECTION FINANCIÈRE',
    dateLabel: '2026',
    sections: () => [
      {
        id: 'cv4-1',
        title: 'Expérience Professionnelle & Formation',
        blocks: [
          {
            id: 'cv4-b1',
            type: 'table',
            table: {
              headers: ['Période', 'Poste & Organisation', 'Missions & Impacts'],
              rows: [
                ['2023 – 2026', 'Contrôleuse de Gestion Senior · Groupe Atlas', 'Pilotage budget 18 M€, clôtures mensuelles et tableaux Power BI.'],
                ['2020 – 2023', 'Auditrice Financière · Cabinet Conseil & Audit', 'Missions de commissariat aux comptes et due diligence PME.'],
                ['2018 – 2020', 'Master Finance & Contrôle · École de Commerce', 'Mention Bien · Spécialisation Audit & IFRS.'],
              ],
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-cv-creatif',
    title: 'CV Créatif, Design & Communication',
    shortLabel: 'CV Vague & Jauges',
    category: 'cv',
    theme: 'moderne',
    summary:
      'En-tête courbe audacieux, jauges circulaires de compétences et encarts portfolio — pensé pour designers, marketeurs et créatifs.',
    formatTag: 'CV · Courbe & Jauges',
    pageBadge: '1 page',
    accentColor: '#6D28D9',
    secondaryColor: '#F59E0B',
    showCover: false,
    coverStyle: 'cv-creatif-portfolio',
    previewHeader: 'DESIGN & BRAND',
    previewTitle: 'YANNICK MENSAH',
    previewSubtitle: 'Directeur Artistique & UI/UX Designer',
    leftLogoLabel: 'PORTFOLIO',
    rightLogoLabel: 'UI/UX',
    badgeText: 'CRÉATIF',
    docTitle: 'YANNICK MENSAH — DIRECTEUR ARTISTIQUE & UI/UX DESIGNER',
    docSubtitle: 'yannick.mensah@email.com · Behance / Dribbble · Branding, Motion & Design Produit',
    author: 'Yannick Mensah',
    organization: 'CURRICULUM VITAE CRÉATIF',
    dateLabel: '2026',
    sections: () => [
      {
        id: 'cv5-1',
        title: 'Projets phares & Compétences créatives',
        blocks: [
          {
            id: 'cv5-b1',
            type: 'bullets',
            items: [
              'Identité visuelle complète & Design System pour 15 marques africaines et européennes.',
              'Maîtrise avancée : Figma (95 %), Adobe Illustrator & Photoshop (92 %), After Effects (82 %).',
            ],
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-cert-royal',
    title: 'Certificat Royal (Double Cadre & Sceau Or)',
    shortLabel: 'Certificat Royal Or',
    category: 'certificat',
    theme: 'certificat',
    summary:
      'Diplôme paysage sur papier ivoire à double encadrement marine et or, coins gravés et sceau officiel à rubans.',
    formatTag: 'Paysage · Double Cadre Or',
    pageBadge: '1 page',
    accentColor: '#1E3A8A',
    secondaryColor: '#C59B38',
    orientation: 'landscape',
    hasDoubleBorder: true,
    showCover: false,
    coverStyle: 'cert-royal-or',
    previewHeader: 'INSTITUT D’EXCELLENCE',
    previewTitle: 'CERTIFICAT D’EXCELLENCE',
    previewSubtitle: 'Décerné avec les félicitations du jury',
    leftLogoLabel: 'INSTITUT',
    rightLogoLabel: 'JURY',
    badgeText: '2026',
    docTitle: 'CERTIFICAT D’EXCELLENCE ET DE RÉUSSITE',
    docSubtitle: 'Décerné solennellement pour l’accomplissement remarquable du programme de formation',
    author: 'Direction Académique',
    organization: 'INSTITUT SUPÉRIEUR DE FORMATION PROFESSIONNELLE',
    dateLabel: 'Promotion 2026',
    sections: () => [
      {
        id: 'cr1-1',
        title: 'Nom et Prénoms du Lauréat',
        subtitle: 'A validé avec succès et la mention « Très Bien » l’ensemble des épreuves théoriques et pratiques',
        blocks: [
          {
            id: 'cr1-b1',
            type: 'paragraph',
            text: 'En témoignage de son assiduité, de sa maîtrise professionnelle et de la qualité exemplaire de son projet final en Électrotechnique et Maintenance Industrielle, le présent certificat lui est délivré pour servir et valoir ce que de droit.',
          },
          {
            id: 'cr1-b2',
            type: 'signature',
            signature: {
              placeAndDate: 'Fait à Abidjan, le 28 Juin 2026 · Registre N° 2026-0148',
              leftLabel: 'Le Directeur Général',
              leftName: 'M. le Directeur',
              rightLabel: 'Le Président du Jury',
              rightName: 'Pr. Responsable',
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-cert-ruban',
    title: 'Diplôme Officiel (Rubans Diagonaux)',
    shortLabel: 'Diplôme Rubans Coins',
    category: 'certificat',
    theme: 'certificat',
    summary:
      'Rubans géométriques bleu royal et or dans les deux coins opposés, blason institutionnel central et numéro de registre.',
    formatTag: 'Paysage · Rubans Diagonaux',
    pageBadge: '1 page',
    accentColor: '#1D4ED8',
    secondaryColor: '#D97706',
    orientation: 'landscape',
    hasDoubleBorder: false,
    showCover: false,
    coverStyle: 'cert-ruban-coin',
    previewHeader: 'CENTRE DE FORMATION',
    previewTitle: 'DIPLÔME DE FIN DE FORMATION',
    previewSubtitle: 'Validation complète du parcours certifiant',
    leftLogoLabel: 'CENTRE PRO',
    rightLogoLabel: 'REGISTRE',
    badgeText: '2026-089',
    docTitle: 'DIPLÔME DE FIN DE FORMATION PROFESSIONNELLE',
    docSubtitle: 'Certifie que le titulaire a satisfait à toutes les exigences du cursus qualifiant',
    author: 'Direction des Études',
    organization: 'CENTRE SUPÉRIEUR DES MÉTIERS & TECHNOLOGIES',
    dateLabel: 'N° 2026-089',
    sections: () => [
      {
        id: 'cr2-1',
        title: 'Nom et Prénoms du Titulaire',
        subtitle: 'Spécialité : Gestion de Projet, Bureautique Avancée & Pilotage d’Équipe (180 heures)',
        blocks: [
          {
            id: 'cr2-b1',
            type: 'paragraph',
            text: 'Ayant accompli avec rigueur l’intégralité des modules pratiques et soutenu avec succès son mémoire d’application devant le jury, le présent diplôme lui est officiellement décerné.',
          },
          {
            id: 'cr2-b2',
            type: 'signature',
            signature: {
              placeAndDate: 'Délivré le 15 Juillet 2026 · N° 2026-089',
              leftLabel: 'Le Directeur du Centre',
              leftName: 'Direction Générale',
              rightLabel: 'Le Formateur Principal',
              rightName: 'Coordination Pédagogique',
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-cert-gala',
    title: 'Trophée & Prix d’Honneur (Noir & Or)',
    shortLabel: 'Gala Noir & Or',
    category: 'certificat',
    theme: 'certificat',
    summary:
      'Édition de gala prestige sur fond noir profond encadré de double filet doré — idéale pour prix, distinctions et trophées.',
    formatTag: 'Paysage · Gala Noir & Or',
    pageBadge: '1 page',
    accentColor: '#0D111A',
    secondaryColor: '#EAB308',
    orientation: 'landscape',
    hasDoubleBorder: true,
    showCover: false,
    coverStyle: 'cert-gala-noir-or',
    previewHeader: 'SOIRÉE DE GALA',
    previewTitle: 'PRIX D’HONNEUR & MÉRITE',
    previewSubtitle: 'Reconnaissance exceptionnelle de leadership et d’innovation',
    leftLogoLabel: 'COMITÉ GALA',
    rightLogoLabel: 'PRIX',
    badgeText: 'GALA 2026',
    docTitle: 'PRIX D’HONNEUR ET DISTINCTION D’EXCELLENCE',
    docSubtitle: 'Attribué en reconnaissance d’une contribution remarquable et d’un leadership inspirant',
    author: 'Comité d’Honneur',
    organization: 'GALA ANNUEL DES ENTREPRENEURS & INNOVATEURS',
    dateLabel: 'Édition 2026',
    sections: () => [
      {
        id: 'cr3-1',
        title: 'Nom du Lauréat / Entreprise Distinguée',
        subtitle: 'Catégorie : Innovation, Excellence Opérationnelle & Impact Positif',
        blocks: [
          {
            id: 'cr3-b1',
            type: 'paragraph',
            text: 'Le comité de sélection salue l’engagement exemplaire, la créativité et l’impact mesurable démontrés tout au long de l’année et décerne ce prix d’honneur avec ses plus vives félicitations.',
          },
          {
            id: 'cr3-b2',
            type: 'signature',
            signature: {
              placeAndDate: 'Cérémonie officielle · Décembre 2026',
              leftLabel: 'Présidence du Comité',
              leftName: 'Président du Jury',
              rightLabel: 'Secrétariat Général',
              rightName: 'Direction du Gala',
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-cert-bande',
    title: 'Attestation Officielle (Bande Latérale)',
    shortLabel: 'Bande Verticale & Sceau',
    category: 'certificat',
    theme: 'certificat',
    summary:
      'Large colonne bordeaux à gauche portant le sceau officiel, face à une attestation solennelle alignée à gauche très lisible.',
    formatTag: 'Paysage · Bande Latérale',
    pageBadge: '1 page',
    accentColor: '#7F1D1D',
    secondaryColor: '#D4AF37',
    orientation: 'landscape',
    hasDoubleBorder: false,
    showCover: false,
    coverStyle: 'cert-bande-gauche',
    previewHeader: 'ATTESTATION OFFICIELLE',
    previewTitle: 'ATTESTATION DE STAGE & COMPÉTENCES',
    previewSubtitle: 'Valide la réalisation complète de la mission en entreprise',
    leftLogoLabel: 'DIRECTION RH',
    rightLogoLabel: 'SCEAU',
    badgeText: 'RH-2026',
    docTitle: 'ATTESTATION OFFICIELLE DE STAGE ET DE COMPÉTENCES',
    docSubtitle: 'Délivrée par la Direction des Ressources Humaines',
    author: 'Direction des Ressources Humaines',
    organization: 'ENTREPRISE D’ACCUEIL · DIRECTION RH',
    dateLabel: 'Réf. RH-2026',
    sections: () => [
      {
        id: 'cr4-1',
        title: 'Nom et Prénoms du Stagiaire',
        subtitle: 'Période du stage : Du 01 Mars 2026 au 30 Juin 2026 · Service Technique',
        blocks: [
          {
            id: 'cr4-b1',
            type: 'paragraph',
            text: 'Nous attestons que le bénéficiaire a effectué son stage de perfectionnement au sein de notre entreprise avec sérieux, autonomie et esprit d’équipe, en contribuant activement aux projets confiés.',
          },
          {
            id: 'cr4-b2',
            type: 'signature',
            signature: {
              placeAndDate: 'Fait pour valoir ce que de droit · Juin 2026',
              leftLabel: 'Responsable RH',
              leftName: 'Cachet de l’Entreprise',
              rightLabel: 'Maître de Stage',
              rightName: 'Chef de Service',
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-cert-moderne-qr',
    title: 'Certificat Digital & Tech (Badge QR)',
    shortLabel: 'Moderne + Code QR',
    category: 'certificat',
    theme: 'moderne',
    summary:
      'Style contemporain épuré avec badge « Vérifié », motif géométrique léger et bloc QR d’authentification numérique.',
    formatTag: 'Paysage · Moderne & QR',
    pageBadge: '1 page',
    accentColor: '#0284C7',
    secondaryColor: '#10B981',
    orientation: 'landscape',
    hasDoubleBorder: false,
    showCover: false,
    coverStyle: 'cert-moderne-qr',
    previewHeader: 'CERTIFICATION DIGITALE',
    previewTitle: 'CERTIFICAT DE COMPÉTENCES NUMÉRIQUES',
    previewSubtitle: 'Parcours intensif Data, Web & Productivité Cloud',
    leftLogoLabel: 'ACADÉMIE TECH',
    rightLogoLabel: 'VÉRIFIÉ',
    badgeText: '8492',
    docTitle: 'CERTIFICAT DE COMPÉTENCES NUMÉRIQUES',
    docSubtitle: 'Attestation vérifiée de réussite au parcours intensif Digital & Cloud',
    author: 'Direction Pédagogique Tech',
    organization: 'ACADÉMIE NUMÉRIQUE INTERNATIONALE',
    dateLabel: 'ID PLUME-8492',
    sections: () => [
      {
        id: 'cr5-1',
        title: 'Nom du Participant Certifié',
        subtitle: 'Score final : 94 / 100 · Compétences validées : Analyse Data, Outils Collaboratifs & IA',
        blocks: [
          {
            id: 'cr5-b1',
            type: 'paragraph',
            text: 'Ce certificat atteste la validation complète des évaluations pratiques et du projet de synthèse réalisés dans le cadre du programme certifiant.',
          },
          {
            id: 'cr5-b2',
            type: 'signature',
            signature: {
              placeAndDate: 'Certificat vérifié · ID PLUME-8492 · 2026',
              leftLabel: 'Directeur Académique',
              leftName: 'Académie Numérique',
              rightLabel: 'Lead Formateur',
              rightName: 'Certification Officielle',
            },
          },
        ],
      },
    ],
  }),

  // ===========================================================================
  // 4. ROMANS, CONTES & PIÈCES DE THÉÂTRE — 10 COUVERTURES TOTALEMENT DIFFÉRENTES
  // ===========================================================================
  defineTemplate({
    id: 'tpl-fic-gallimard',
    title: 'Roman Littéraire (Collection Classique)',
    shortLabel: 'Collection Blanche',
    category: 'fiction',
    theme: 'livre',
    summary:
      'Inspiration des grandes collections littéraires françaises : papier ivoire, double filet rouge/noir et monogramme éditeur.',
    formatTag: 'Roman · Double Filet Classique',
    pageBadge: '4 pages',
    accentColor: '#991B1B',
    secondaryColor: '#1E293B',
    coverStyle: 'fiction-classique-gal',
    previewHeader: 'ROMAN',
    previewTitle: 'Les Lettres d’Abidjan',
    previewSubtitle: 'Un récit de mémoire, de retour aux sources et de destins croisés',
    leftLogoLabel: 'NOM DE L’AUTEUR',
    rightLogoLabel: 'ÉDITIONS',
    badgeText: 'ROMAN',
    docTitle: 'LES LETTRES D’ABIDJAN',
    docSubtitle: 'Roman',
    author: 'Nom de l’Auteur',
    organization: 'COLLECTION LITTÉRAIRE · ÉDITIONS PLUME',
    dateLabel: 'Première Édition',
    sections: () => [
      {
        id: 'gal-1',
        title: 'Chapitre I — La valise oubliée',
        blocks: [
          {
            id: 'gal-b1',
            type: 'paragraph',
            text: 'La pluie de juin venait tout juste de cesser lorsque Salif poussa le portail de la maison familiale. L’odeur des manguiers mouillés lui revint d’un seul coup, intacte malgré dix années d’absence.',
          },
          {
            id: 'gal-b2',
            type: 'quote',
            text: '« Il existe des lettres que l’on n’envoie jamais, mais qui continuent d’écrire nos vies en silence. »',
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-fic-thriller',
    title: 'Roman Policier & Thriller (Noir & Rouge)',
    shortLabel: 'Thriller Noir',
    category: 'fiction',
    theme: 'livre',
    summary:
      'Couverture nocturne dramatique tranchée par une balafre rouge sang et une silhouette urbaine nocturne.',
    formatTag: 'Thriller · Noir & Rouge',
    pageBadge: '4 pages',
    accentColor: '#DC2626',
    secondaryColor: '#991B1B',
    coverStyle: 'fiction-thriller-noir',
    previewHeader: 'THRILLER',
    previewTitle: 'Le Dernier Ferry de Minuit',
    previewSubtitle: 'Une disparition, sept passagers, aucun alibi.',
    leftLogoLabel: 'AUTEUR POLAR',
    rightLogoLabel: 'NOIR',
    badgeText: 'SUSPENSE',
    docTitle: 'LE DERNIER FERRY DE MINUIT',
    docSubtitle: 'Une disparition, sept passagers, une seule nuit pour découvrir la vérité.',
    author: 'Par Votre Nom d’Auteur',
    organization: 'COLLECTION NOIR & SUSPENSE',
    dateLabel: 'Thriller',
    sections: () => [
      {
        id: 'thr-1',
        title: 'Prologue — 23h58, Quai Nord',
        blocks: [
          {
            id: 'thr-b1',
            type: 'paragraph',
            text: 'La corne de brume déchira le silence de la lagune. Lorsque le bateau accosta sur l’autre rive, la cabine numéro 4 était verrouillée de l’intérieur — et complètement vide.',
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-fic-theatre',
    title: 'Pièce de Théâtre (Masques & Rideau)',
    shortLabel: 'Théâtre Classique',
    category: 'fiction',
    theme: 'livre',
    summary:
      'Couverture bordeaux et or en arche de scène avec masques de théâtre vectoriels et mise en forme authentique des dialogues.',
    formatTag: 'Théâtre · Arche & Masques',
    pageBadge: '4 pages',
    accentColor: '#6B1225',
    secondaryColor: '#D4AF37',
    coverStyle: 'fiction-theatre-classique',
    previewHeader: 'PIÈCE EN 3 ACTES',
    previewTitle: 'Le Verdict du Quartier',
    previewSubtitle: 'Comédie dramatique sur la solidarité et les secrets de famille',
    leftLogoLabel: 'DRAMATURGE',
    rightLogoLabel: 'THÉÂTRE',
    badgeText: '3 ACTES',
    docTitle: 'LE VERDICT DU QUARTIER',
    docSubtitle: 'Comédie dramatique en trois actes',
    author: 'Écrit par Votre Nom d’Auteur',
    organization: 'RÉPERTOIRE THÉÂTRAL',
    dateLabel: 'Acte I – Acte III',
    sections: () => [
      {
        id: 'the-1',
        title: 'Personnages & Acte I, Scène 1',
        subtitle: 'Une grande cour familiale animée, en fin d’après-midi',
        blocks: [
          {
            id: 'the-b1',
            type: 'dialogue',
            speaker: 'TANTE CLARISSE',
            stageDirection: 'posant sa tasse avec fermeté',
            text: 'Si personne ne dit la vérité avant le dîner, c’est moi qui ouvre l’enveloppe devant tout le monde.',
          },
          {
            id: 'the-b2',
            type: 'dialogue',
            speaker: 'KOFFI',
            stageDirection: 'esquissant un sourire nerveux',
            text: 'On respire, ma tante… Une lettre qui a attendu quinze ans peut bien patienter cinq minutes de plus.',
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-fic-conte',
    title: 'Conte Africain & Jeunesse (Soleil & Frise)',
    shortLabel: 'Conte Motifs & Soleil',
    category: 'fiction',
    theme: 'livre',
    summary:
      'Frises géométriques traditionnelles en haut et en bas, médaillon soleil levant et baobab — parfait pour contes illustrés.',
    formatTag: 'Conte · Frise Géométrique',
    pageBadge: '4 pages',
    accentColor: '#9A3412',
    secondaryColor: '#F59E0B',
    coverStyle: 'fiction-conte-africain',
    previewHeader: 'CONTE ILLUSTRÉ',
    previewTitle: 'L’Enfant qui Parlait au Baobab',
    previewSubtitle: 'Un conte poétique sur la sagesse, le courage et la nature',
    leftLogoLabel: 'CONTEUR',
    rightLogoLabel: 'JEUNESSE',
    badgeText: 'CONTE',
    docTitle: 'L’ENFANT QUI PARLAIT AU BAOBAB',
    docSubtitle: 'Conte philosophique pour petits et grands',
    author: 'Conté par Votre Nom',
    organization: 'COLLECTION CONTES & LÉGENDES',
    dateLabel: 'Édition Illustrée',
    sections: () => [
      {
        id: 'cnt-1',
        title: 'Tableau I — Sous l’ombre du grand arbre',
        blocks: [
          {
            id: 'cnt-b1',
            type: 'paragraph',
            text: 'À l’orée du village, là où le vent rouge vient saluer les premiers rayons du soleil, se dressait un baobab plus ancien que la mémoire des anciens. Seul le petit Ayo prenait le temps de l’écouter.',
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-fic-poesie',
    title: 'Recueil de Poésie & Nouvelles (Plume)',
    shortLabel: 'Poésie Épurée',
    category: 'fiction',
    theme: 'livre',
    summary:
      'Papier albâtre d’une grande pureté centré autour d’une fine plume calligraphique — idéal poésie, aphorismes et nouvelles.',
    formatTag: 'Poésie · Plume Fine',
    pageBadge: '4 pages',
    accentColor: '#334155',
    secondaryColor: '#94A3B8',
    coverStyle: 'fiction-poesie-epuree',
    previewHeader: 'POÉSIE',
    previewTitle: 'Murmures d’Aube et de Pluie',
    previewSubtitle: 'Poèmes courts et fragments choisis',
    leftLogoLabel: 'NOM DU POÈTE',
    rightLogoLabel: 'RECUEIL',
    badgeText: 'VERS',
    docTitle: 'MURMURES D’AUBE ET DE PLUIE',
    docSubtitle: 'Recueil de poèmes et fragments lyriques',
    author: 'Nom du Poète',
    organization: 'CAHIERS DE POÉSIE',
    dateLabel: 'Édition 2026',
    sections: () => [
      {
        id: 'poe-1',
        title: 'I. L’Encre du Matin',
        blocks: [
          {
            id: 'poe-b1',
            type: 'quote',
            text: 'Sur le papier encore frais de la nuit,\nune ligne fragile réveille la lumière,\net le silence apprend à chanter.',
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-fic-chronique',
    title: 'Roman Historique & Chronique (Sceau Cire)',
    shortLabel: 'Parchemin & Sceau',
    category: 'fiction',
    theme: 'livre',
    summary:
      'Effet parchemin ancien bordé d’un filet gravé et cacheté d’un sceau de cire rouge — idéal fresques historiques et sagas.',
    formatTag: 'Historique · Sceau de Cire',
    pageBadge: '4 pages',
    accentColor: '#991B1B',
    secondaryColor: '#927042',
    coverStyle: 'fiction-chronique-parchemin',
    previewHeader: 'CHRONIQUE HISTORIQUE',
    previewTitle: 'Les Royaumes du Fleuve d’Or',
    previewSubtitle: 'Saga historique, caravanes anciennes et destins royaux',
    leftLogoLabel: 'CHRONIQUEUR',
    rightLogoLabel: 'SAGA',
    badgeText: 'TOME I',
    docTitle: 'LES ROYAUMES DU FLEUVE D’OR',
    docSubtitle: 'Chronique historique · Tome I',
    author: 'Par Votre Nom d’Auteur',
    organization: 'COLLECTION MÉMOIRES & CHRONIQUES',
    dateLabel: 'Tome I',
    sections: () => [
      {
        id: 'chr-1',
        title: 'Livre Premier — La Route des Caravanes',
        blocks: [
          {
            id: 'chr-b1',
            type: 'paragraph',
            text: 'Au lever de la saison sèche, les tambours annoncèrent l’arrivée des messagers venus du fleuve. Personne ne se doutait encore que cet hiver changerait la carte des royaumes.',
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-fic-scifi',
    title: 'Roman Science-Fiction & Fantastique',
    shortLabel: 'Cosmique & Anneaux',
    category: 'fiction',
    theme: 'livre',
    summary:
      'Couverture spatiale bleu nuit ornée d’une planète à anneaux lumineux et d’étoiles — parfaite pour SF et fantasy.',
    formatTag: 'Sci-Fi · Planète & Anneaux',
    pageBadge: '4 pages',
    accentColor: '#4338CA',
    secondaryColor: '#38BDF8',
    coverStyle: 'fiction-scifi-horizon',
    previewHeader: 'SCIENCE-FICTION',
    previewTitle: 'Horizon Solaris 2099',
    previewSubtitle: 'Odyssée stellaire aux confins de la nouvelle frontière',
    leftLogoLabel: 'AUTEUR SF',
    rightLogoLabel: 'COSMOS',
    badgeText: 'CYCLE I',
    docTitle: 'HORIZON SOLARIS 2099',
    docSubtitle: 'Roman d’anticipation et d’exploration spatiale',
    author: 'Par Votre Nom d’Auteur',
    organization: 'COLLECTION IMAGINAIRE & FUTURS',
    dateLabel: 'Cycle I',
    sections: () => [
      {
        id: 'sfi-1',
        title: 'Chapitre 1 — Signal en provenance d’Orbital-9',
        blocks: [
          {
            id: 'sfi-b1',
            type: 'paragraph',
            text: 'Les capteurs du vaisseau enregistrèrent une pulsation régulière à trois millions de kilomètres : la signature n’était ni naturelle, ni répertoriée dans les archives de la Terre.',
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-fic-romance',
    title: 'Roman Contemporain & Biographie',
    shortLabel: 'Médaillon Pastel',
    category: 'fiction',
    theme: 'livre',
    summary:
      'Couverture douce pastel avec médaillon ovale encadré au centre — idéale pour romances, témoignages et biographies.',
    formatTag: 'Contemporain · Médaillon Ovale',
    pageBadge: '4 pages',
    accentColor: '#9D174D',
    secondaryColor: '#F472B6',
    coverStyle: 'fiction-romance-medaillon',
    previewHeader: 'ROMAN & RÉCIT',
    previewTitle: 'Un Été à Grand-Bassam',
    previewSubtitle: 'Rencontres inattendues, seconde chance et promesses d’avenir',
    leftLogoLabel: 'NOM DE L’AUTEUR',
    rightLogoLabel: 'RÉCIT',
    badgeText: 'ROMAN',
    docTitle: 'UN ÉTÉ À GRAND-BASSAM',
    docSubtitle: 'Roman contemporain',
    author: 'Par Votre Nom d’Auteur',
    organization: 'ÉDITIONS PASSERELLES',
    dateLabel: 'Édition 2026',
    sections: () => [
      {
        id: 'rom-1',
        title: 'Chapitre 1 — La librairie face à l’océan',
        blocks: [
          {
            id: 'rom-b1',
            type: 'paragraph',
            text: 'Les volets bleus claquaient doucement sous la brise marine. Nadia rangeait les derniers romans en vitrine lorsqu’un inconnu entra pour chercher un livre introuvable.',
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-fic-polar-dossier',
    title: 'Récit d’Enquête (Dossier Confidentiel)',
    shortLabel: 'Dossier Tamponné',
    category: 'fiction',
    theme: 'moderne',
    summary:
      'Couverture façon chemise kraft d’enquête avec titre sur bandeau noir et tampon rouge incliné « CONFIDENTIEL ».',
    formatTag: 'Enquête · Tampon Confidentiel',
    pageBadge: '4 pages',
    accentColor: '#B91C1C',
    secondaryColor: '#1E293B',
    coverStyle: 'fiction-polar-dossier',
    previewHeader: 'ENQUÊTE',
    previewTitle: 'Affaire du Port Autonome',
    previewSubtitle: 'Pièces à conviction, témoignages et filature minute par minute',
    leftLogoLabel: 'ARCHIVES POLAR',
    rightLogoLabel: 'DOSSIER',
    badgeText: '04',
    docTitle: 'DOSSIER N°04 : L’AFFAIRE DU PORT AUTONOME',
    docSubtitle: 'Récit d’investigation et pièces reconstituées',
    author: 'Par Votre Nom d’Auteur',
    organization: 'COLLECTION DOSSIERS & ENQUÊTES',
    dateLabel: 'Dossier N° 04',
    sections: () => [
      {
        id: 'pol-1',
        title: 'Pièce n°1 — Déposition du témoin principal',
        blocks: [
          {
            id: 'pol-b1',
            type: 'paragraph',
            text: 'À 02h15 précises, le conteneur immatriculé CT-409 a quitté le hangar sans bordereau de sortie. Le gardien de nuit affirme n’avoir entendu aucun moteur.',
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-fic-poche',
    title: 'Collection Poche & Essai Moderne',
    shortLabel: 'Poche Bicolore',
    category: 'fiction',
    theme: 'editorial',
    summary:
      'Style livre de poche contemporain coupé en deux blocs harmonieux crème et couleur profonde avec graphisme minimal.',
    formatTag: 'Poche · Double Bloc',
    pageBadge: '4 pages',
    accentColor: '#0F4C81',
    secondaryColor: '#F59E0B',
    coverStyle: 'fiction-poche-bicolore',
    previewHeader: 'ESSAI & RÉCIT',
    previewTitle: 'Demain Commence Maintenant',
    previewSubtitle: 'Réflexions modernes sur le travail, la jeunesse et l’audace',
    leftLogoLabel: 'AUTEUR ESSAI',
    rightLogoLabel: 'POCHE',
    badgeText: 'ESSAI',
    docTitle: 'DEMAIN COMMENCE MAINTENANT',
    docSubtitle: 'Essai contemporain sur la créativité et l’esprit d’initiative',
    author: 'Par Votre Nom d’Auteur',
    organization: 'COLLECTION POCHE IDÉES',
    dateLabel: 'Édition Poche',
    sections: () => [
      {
        id: 'poc-1',
        title: 'Introduction — Choisir d’agir',
        blocks: [
          {
            id: 'poc-b1',
            type: 'paragraph',
            text: 'Attendre les conditions parfaites est la manière la plus élégante de ne jamais commencer. Les grandes transformations naissent presque toujours d’un premier pas imparfait.',
          },
        ],
      },
    ],
  }),

  // ===========================================================================
  // 5. DEVIS & DOSSIERS COMMERCIAUX — 10 LAYOUTS TOTALEMENT DIFFÉRENTS
  // ===========================================================================
  defineTemplate({
    id: 'tpl-dev-technique',
    title: 'Devis Technique & Industriel (FCFA)',
    shortLabel: 'Devis Tableau Pro',
    category: 'devis',
    theme: 'moderne',
    summary:
      'En-tête vert profond avec numéro de devis, double encart Prestataire / Client, tableau chiffré 4 colonnes et bloc TOTAL TTC.',
    formatTag: 'Devis · Double Encart + Tableau',
    pageBadge: '3 pages',
    accentColor: '#14532D',
    secondaryColor: '#22C55E',
    hasDoubleBorder: true,
    coverStyle: 'devis-technique-tableau',
    previewHeader: 'DEVIS TECHNIQUE',
    previewTitle: 'Remise aux Normes Électriques Atelier',
    previewSubtitle: 'Fourniture coffrets IP65, DDR 30 mA, câblage et essais',
    leftLogoLabel: 'PRESTATAIRE PRO',
    rightLogoLabel: 'CLIENT',
    badgeText: 'DEV-041',
    docTitle: 'DEVIS TECHNIQUE N° 2026-041',
    docSubtitle: 'Remise aux normes des coffrets électriques d’atelier et mise en service certifiée',
    author: 'Service Commercial & Technique',
    organization: 'ENTREPRISE PRESTATAIRE · INGÉNIERIE ÉLECTRIQUE',
    dateLabel: 'Validité 30 jours · FCFA',
    sections: () => [
      {
        id: 'dt-1',
        title: 'Détail quantitatif et estimatif (FCFA)',
        blocks: [
          {
            id: 'dt-b1',
            type: 'table',
            table: {
              headers: ['Désignation des prestations', 'Qté', 'Prix unitaire', 'Montant HT'],
              rows: [
                ['Coffrets étanches IP65 équipés + borniers', '10', '95 000 FCFA', '950 000 FCFA'],
                ['Disjoncteurs différentiels DDR 30 mA', '10', '42 000 FCFA', '420 000 FCFA'],
                ['Main-d’œuvre, câblage & essais normatifs', '1', '380 000 FCFA', '380 000 FCFA'],
                ['TOTAL HT', '', '', '1 750 000 FCFA'],
                ['TVA (18 %)', '', '', '315 000 FCFA'],
                ['NET À PAYER TTC', '', '', '2 065 000 FCFA'],
              ],
            },
          },
          {
            id: 'dt-b2',
            type: 'signature',
            signature: {
              placeAndDate: 'Bon pour accord · Acompte 40 % à la commande, solde à la réception',
              leftLabel: 'Le Prestataire',
              leftName: 'Direction Commerciale',
              rightLabel: 'Le Client (Lu et approuvé)',
              rightName: 'Cachet & Signature',
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-dev-agence',
    title: 'Proposition Commerciale Agence',
    shortLabel: 'Bande Latérale & Étapes',
    category: 'devis',
    theme: 'moderne',
    summary:
      'Bande verticale indigo moderne sur la gauche, présentation de l’offre et frise visuelle en 3 étapes clés.',
    formatTag: 'Agence · Bande & Roadmap',
    pageBadge: '4 pages',
    accentColor: '#4338CA',
    secondaryColor: '#EC4899',
    coverStyle: 'devis-agence-bande',
    previewHeader: 'PROPOSITION AGENCE',
    previewTitle: 'Refonte Identité Visuelle & Site Web',
    previewSubtitle: 'Stratégie de marque, design sur mesure et déploiement',
    leftLogoLabel: 'STUDIO CRÉATIF',
    rightLogoLabel: 'CLIENT',
    badgeText: 'PROP-26',
    docTitle: 'PROPOSITION COMMERCIALE : IDENTITÉ & SITE WEB',
    docSubtitle: 'Accompagnement complet de la direction artistique jusqu’à la mise en ligne',
    author: 'Direction Conseil · Studio Créatif',
    organization: 'AGENCE DIGITALE & BRANDING',
    dateLabel: 'Offre valable 30 jours',
    sections: () => [
      {
        id: 'ag-1',
        title: 'Livrables & Budget',
        blocks: [
          {
            id: 'ag-b1',
            type: 'table',
            table: {
              headers: ['Phase', 'Livrables inclus', 'Délai', 'Budget'],
              rows: [
                ['01 · Identité', 'Logo, charte graphique & kit réseaux', '10 jours', '450 000 FCFA'],
                ['02 · Site Web', 'Design responsive, SEO & formulaire', '15 jours', '750 000 FCFA'],
                ['03 · Lancement', 'Formation prise en main & suivi 30 j', '5 jours', 'Inclus'],
              ],
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-dev-businessplan',
    title: 'Business Plan Investisseurs & Banque',
    shortLabel: 'Graphique Croissance',
    category: 'devis',
    theme: 'moderne',
    summary:
      'Moitié supérieure sombre avec courbe financière ascendante et 3 encarts de projection An 1 / An 2 / An 3 en façade.',
    formatTag: 'Business Plan · Courbe + 3 Ans',
    pageBadge: '4 pages',
    accentColor: '#0F172A',
    secondaryColor: '#10B981',
    coverStyle: 'devis-businessplan-sombre',
    previewHeader: 'BUSINESS PLAN',
    previewTitle: 'Plan d’Affaires & Prévisionnel 3 Ans',
    previewSubtitle: 'Modèle économique, marché cible et besoin de financement',
    leftLogoLabel: 'PROJET ENTREPRISE',
    rightLogoLabel: 'BANQUE',
    badgeText: '2026–2028',
    docTitle: 'BUSINESS PLAN & PRÉVISIONNEL FINANCIER 2026–2028',
    docSubtitle: 'Dossier de présentation pour partenaires bancaires et investisseurs',
    author: 'Direction Fondatrice',
    organization: 'DOSSIER DE FINANCEMENT',
    dateLabel: 'Horizon 3 Ans',
    sections: () => [
      {
        id: 'bp-1',
        title: 'Prévisionnel financier synthétique (FCFA)',
        blocks: [
          {
            id: 'bp-b1',
            type: 'table',
            table: {
              headers: ['Indicateur', 'Année 1', 'Année 2', 'Année 3'],
              rows: [
                ['Chiffre d’affaires', '45 000 000', '78 000 000', '126 000 000'],
                ['Charges d’exploitation', '34 000 000', '54 000 000', '82 000 000'],
                ['Résultat net prévisionnel', '11 000 000', '24 000 000', '44 000 000'],
              ],
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-dev-btp',
    title: 'Devis BTP, Construction & Rénovation',
    shortLabel: 'Devis Lots BTP',
    category: 'devis',
    theme: 'moderne',
    summary:
      'En-tête bicolore anthracite et ambre BTP, découpage clair par lots techniques et encadré « Bon pour accord ».',
    formatTag: 'BTP · Lots & Bon pour Accord',
    pageBadge: '3 pages',
    accentColor: '#1E293B',
    secondaryColor: '#F59E0B',
    coverStyle: 'devis-btp-chantier',
    previewHeader: 'DEVIS TRAVAUX BTP',
    previewTitle: 'Rénovation & Aménagement Immeuble R+2',
    previewSubtitle: 'Gros œuvre, plomberie, électricité et peinture complète',
    leftLogoLabel: 'ENTREPRISE BTP',
    rightLogoLabel: 'CHANTIER',
    badgeText: 'LOT-01',
    docTitle: 'DEVIS TRAVAUX BTP & RÉNOVATION COMPLÈTE',
    docSubtitle: 'Détail estimatif par corps d’état et planning prévisionnel de chantier',
    author: 'Service Études de Prix BTP',
    organization: 'ENTREPRISE GÉNÉRALE DE CONSTRUCTION',
    dateLabel: 'Devis valable 45 jours',
    sections: () => [
      {
        id: 'dbtp-1',
        title: 'Récapitulatif par corps d’état',
        blocks: [
          {
            id: 'dbtp-b1',
            type: 'table',
            table: {
              headers: ['Lot', 'Description', 'Délai', 'Montant HT'],
              rows: [
                ['Lot 1', 'Maçonnerie, enduits & carrelage', '3 semaines', '4 200 000 FCFA'],
                ['Lot 2', 'Électricité & éclairage LED complet', '2 semaines', '1 850 000 FCFA'],
                ['Lot 3', 'Peinture intérieure et façade', '10 jours', '1 150 000 FCFA'],
              ],
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-dev-sponsoring',
    title: 'Dossier de Sponsoring (3 Packs Visuels)',
    shortLabel: '3 Packs Partenaires',
    category: 'devis',
    theme: 'moderne',
    summary:
      'Couverture événementielle sombre mettant en scène les 3 cartes comparatives Bronze, Argent et Or dès la première page.',
    formatTag: 'Événement · Packs Bronze/Or',
    pageBadge: '4 pages',
    accentColor: '#0F172A',
    secondaryColor: '#EAB308',
    coverStyle: 'devis-sponsoring-packs',
    previewHeader: 'DOSSIER SPONSORING',
    previewTitle: 'Forum Innovation & Entrepreneuriat 2026',
    previewSubtitle: 'Visibilité premium auprès de 500 décideurs et jeunes dirigeants',
    leftLogoLabel: 'COMITÉ FORUM',
    rightLogoLabel: 'PARTENAIRES',
    badgeText: '500+ INVITÉS',
    docTitle: 'DOSSIER DE SPONSORING & PARTENARIAT',
    docSubtitle: 'Associez votre marque au rendez-vous annuel des entrepreneurs et innovateurs',
    author: 'Comité d’Organisation · Pôle Partenariats',
    organization: 'FORUM INNOVATION & CROISSANCE 2026',
    dateLabel: 'Édition 2026',
    sections: () => [
      {
        id: 'spo-1',
        title: 'Grille comparative des packs partenaires',
        blocks: [
          {
            id: 'spo-b1',
            type: 'table',
            table: {
              headers: ['Avantages offerts', 'Pack Bronze', 'Pack Argent', 'Pack Or'],
              rows: [
                ['Logo sur affiches & réseaux', 'Oui', 'Oui', 'Emplacement principal'],
                ['Stand d’exposition dédié', '—', '6 m²', '12 m² premium'],
                ['Prise de parole plénière', '—', '—', 'Keynote 15 min'],
                ['Contribution', '500 000 FCFA', '1 200 000 FCFA', '2 500 000 FCFA'],
              ],
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-dev-appel-offres',
    title: 'Mémoire Technique Appel d’Offres Public',
    shortLabel: 'Appel d’Offres Officiel',
    category: 'devis',
    theme: 'moderne',
    summary:
      'Présentation officielle d’appel d’offres : ruban d’angle, numéro AO, encadrés Maître d’Ouvrage et Soumissionnaire.',
    formatTag: 'Marché Public · Officiel',
    pageBadge: '4 pages',
    accentColor: '#1E3A8A',
    secondaryColor: '#0284C7',
    hasDoubleBorder: true,
    coverStyle: 'devis-appel-offres',
    previewHeader: 'MARCHÉ PUBLIC',
    previewTitle: 'Mémoire Technique & Offre Financière',
    previewSubtitle: 'Réponse conforme au dossier de consultation des entreprises',
    leftLogoLabel: 'SOUMISSIONNAIRE',
    rightLogoLabel: 'MAÎTRE D’OUVRAGE',
    badgeText: '014/2026',
    docTitle: 'MÉMOIRE TECHNIQUE — RÉPONSE À APPEL D’OFFRES',
    docSubtitle: 'Méthodologie d’exécution, moyens humains et matériels, engagements qualité et délais',
    author: 'Direction des Marchés Publics',
    organization: 'DOSSIER DE SOUMISSION OFFICIEL',
    dateLabel: 'AO N° 014/2026',
    sections: () => [
      {
        id: 'ao-1',
        title: 'Engagements de niveau de service (SLA)',
        blocks: [
          {
            id: 'ao-b1',
            type: 'bullets',
            items: [
              'Temps de prise en charge garanti sous 2 heures ouvrées pour tout incident critique.',
              'Équipe dédiée certifiée et matériel de secours disponible sur site.',
              'Reporting mensuel détaillé et comité de pilotage trimestriel.',
            ],
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-dev-saas',
    title: 'Offre Digitale, Site Web & Application',
    shortLabel: 'Offre Web & App',
    category: 'devis',
    theme: 'moderne',
    summary:
      'Carte produit digitale façon fenêtre navigateur, grille modulaire 2×2 des livrables (UI/UX, Dev, SEO, Support) et forfait clair.',
    formatTag: 'Digital · Grille Modules',
    pageBadge: '3 pages',
    accentColor: '#0284C7',
    secondaryColor: '#6366F1',
    coverStyle: 'devis-saas-digital',
    previewHeader: 'OFFRE DIGITALE',
    previewTitle: 'Développement Plateforme Web & Mobile',
    previewSubtitle: 'Architecture moderne, paiement mobile et tableau de bord',
    leftLogoLabel: 'DIGITAL LAB',
    rightLogoLabel: 'TECH',
    badgeText: 'CLÉ EN MAIN',
    docTitle: 'OFFRE DE DÉVELOPPEMENT WEB & APPLICATION MOBILE',
    docSubtitle: 'Solution clé en main incluant design produit, développement et hébergement sécurisé',
    author: 'Équipe Produit & Ingénierie',
    organization: 'DIGITAL LAB SOLUTIONS',
    dateLabel: 'Proposition 2026',
    sections: () => [
      {
        id: 'sas-1',
        title: 'Périmètre fonctionnel & chiffrage',
        blocks: [
          {
            id: 'sas-b1',
            type: 'table',
            table: {
              headers: ['Module', 'Fonctionnalités clés', 'Forfait'],
              rows: [
                ['Design UI/UX', 'Maquettes interactives mobile & desktop', '350 000 FCFA'],
                ['Développement', 'Application web + paiement Mobile Money', '950 000 FCFA'],
                ['SEO & Maintenance', 'Optimisation vitesse + 3 mois support', '200 000 FCFA'],
              ],
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-dev-architecte',
    title: 'Devis Architecture & Design Intérieur',
    shortLabel: 'Monogramme Épuré',
    category: 'devis',
    theme: 'editorial',
    summary:
      'Esthétique galerie minimaliste à monogramme carré, typographie serif élégante et tableau d’honoraires ultra-épuré.',
    formatTag: 'Architecture · Minimaliste',
    pageBadge: '3 pages',
    accentColor: '#18181B',
    secondaryColor: '#A1A1AA',
    coverStyle: 'devis-architecte-minimal',
    previewHeader: 'ATELIER ARCHITECTURE',
    previewTitle: 'Mission d’Architecture & Décoration Intérieure',
    previewSubtitle: 'Esquisses 3D, plans d’exécution et suivi esthétique',
    leftLogoLabel: 'ATELIER ARCHI',
    rightLogoLabel: 'DESIGN',
    badgeText: '2026',
    docTitle: 'PROPOSITION D’HONORAIRES — ARCHITECTURE D’INTÉRIEUR',
    docSubtitle: 'Conception spatiale, vues 3D photoréalistes et accompagnement chantier',
    author: 'Architecte d’Intérieur',
    organization: 'ATELIER D’ARCHITECTURE & DESIGN',
    dateLabel: 'Devis N° AR-2026',
    sections: () => [
      {
        id: 'arc-1',
        title: 'Décomposition des missions',
        blocks: [
          {
            id: 'arc-b1',
            type: 'table',
            table: {
              headers: ['Mission', 'Contenu livré', 'Honoraires'],
              rows: [
                ['Phase 1 · Esquisse', 'Relevé, planches d’ambiance & plan 2D', '400 000 FCFA'],
                ['Phase 2 · Projet 3D', 'Rendus photoréalistes & liste mobilier', '650 000 FCFA'],
                ['Phase 3 · Suivi', 'Visites chantier & réception finale', '450 000 FCFA'],
              ],
            },
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-dev-consulting',
    title: 'Proposition Conseil & Audit Stratégique',
    shortLabel: '3 Piliers Conseil',
    category: 'devis',
    theme: 'moderne',
    summary:
      'Bannière supérieure marine sobre et schéma stratégique 3 piliers (Diagnostic / Feuille de route / Impact) en couverture.',
    formatTag: 'Conseil · Schéma 3 Piliers',
    pageBadge: '4 pages',
    accentColor: '#1E3A8A',
    secondaryColor: '#0EA5E9',
    coverStyle: 'devis-consulting-suisse',
    previewHeader: 'CONSEIL STRATÉGIQUE',
    previewTitle: 'Accompagnement Organisation & Croissance',
    previewSubtitle: 'Diagnostic 360°, structuration interne et pilotage KPI',
    leftLogoLabel: 'CABINET CONSEIL',
    rightLogoLabel: 'DIRECTION',
    badgeText: 'MISSION 2026',
    docTitle: 'PROPOSITION DE MISSION — CONSEIL EN ORGANISATION',
    docSubtitle: 'Diagnostic opérationnel, plan de transformation et transfert de compétences',
    author: 'Associé Directeur de Mission',
    organization: 'CABINET CONSEIL & STRATÉGIE',
    dateLabel: 'Confidentiel · 2026',
    sections: () => [
      {
        id: 'con-1',
        title: 'Approche en trois piliers',
        blocks: [
          {
            id: 'con-b1',
            type: 'bullets',
            items: [
              'Pilier 1 — Diagnostic 360° : entretiens dirigeants et cartographie des processus clés.',
              'Pilier 2 — Feuille de route : priorisation des chantiers à gains rapides (90 jours).',
              'Pilier 3 — Impact mesuré : mise en place d’un tableau de bord hebdomadaire.',
            ],
          },
        ],
      },
    ],
  }),

  defineTemplate({
    id: 'tpl-dev-pitch',
    title: 'Dossier Levée de Fonds & Pitch Startup',
    shortLabel: 'Pitch & Histogramme',
    category: 'devis',
    theme: 'moderne',
    summary:
      'Design moderne orienté investisseurs mettant en avant votre traction (3× croissance) et un histogramme visuel percutant.',
    formatTag: 'Startup · Traction & Graphique',
    pageBadge: '4 pages',
    accentColor: '#312E81',
    secondaryColor: '#34D399',
    coverStyle: 'devis-startup-pitch',
    previewHeader: 'INVESTOR PITCH',
    previewTitle: 'Dossier de Levée de Fonds — Seed Round',
    previewSubtitle: 'Traction commerciale, avantage produit et allocation des fonds',
    leftLogoLabel: 'STARTUP LAB',
    rightLogoLabel: 'SEED',
    badgeText: 'SEED 2026',
    docTitle: 'DOSSIER INVESTISSEURS — LEVÉE DE FONDS SEED',
    docSubtitle: 'Problème, solution technologique, traction vérifiée et plan d’accélération',
    author: 'Équipe Fondatrice',
    organization: 'PITCH DECK & MÉMO INVESTISSEURS',
    dateLabel: 'Seed Round · 2026',
    sections: () => [
      {
        id: 'pit-1',
        title: 'Utilisation des fonds levés',
        blocks: [
          {
            id: 'pit-b1',
            type: 'table',
            table: {
              headers: ['Poste d’allocation', 'Part', 'Objectif à 18 mois'],
              rows: [
                ['Produit & Ingénierie', '45 %', 'Lancement version 2 & application mobile'],
                ['Acquisition & Ventes', '35 %', 'Tripler la base clients actifs (3×)'],
                ['Opérations & Trésorerie', '20 %', 'Recrutement support et réserve sécurité'],
              ],
            },
          },
        ],
      },
    ],
  }),
];
