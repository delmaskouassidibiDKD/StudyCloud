import type { ProjectCategory } from '../types/studio';

import imgRapportBts from '../assets/images/idea_rapport_bts_1798581908790.jpg';
import imgRapportMemoire from '../assets/images/idea_rapport_memoire_1798581908223.jpg';
import imgRapportAnnuel from '../assets/images/idea_rapport_annuel_1798581908922.jpg';
import imgRapportAudit from '../assets/images/idea_rapport_audit_1798581910708.jpg';
import imgRapportMission from '../assets/images/idea_rapport_mission_1798581910626.jpg';

import imgEbookBusiness from '../assets/images/idea_ebook_business_1798581928471.jpg';
import imgEbookFinances from '../assets/images/idea_ebook_finances_1798581928511.jpg';
import imgEbookEcommerce from '../assets/images/idea_ebook_ecommerce_1798581929794.jpg';
import imgEbookRecettes from '../assets/images/idea_ebook_recettes_1798581929373.jpg';
import imgEbookFormation from '../assets/images/idea_ebook_formation_1798581928874.jpg';

import imgCvIngenieur from '../assets/images/idea_cv_ingenieur_1798581946080.jpg';
import imgCvManager from '../assets/images/idea_cv_manager_1798581947467.jpg';
import imgCvEtudiant from '../assets/images/idea_cv_etudiant_1798581946817.jpg';
import imgCertExcellence from '../assets/images/idea_cert_excellence_1798581947065.jpg';
import imgCertAttestation from '../assets/images/idea_cert_attestation_1798581948599.jpg';

import imgFictionRoman from '../assets/images/idea_fiction_roman_1798581965680.jpg';
import imgFictionTheatre from '../assets/images/idea_fiction_theatre_1798581967775.jpg';
import imgFictionConte from '../assets/images/idea_fiction_conte_1798581967325.jpg';
import imgFictionPolicier from '../assets/images/idea_fiction_policier_1798581967051.jpg';
import imgFictionBiographie from '../assets/images/idea_fiction_biographie_1798581968585.jpg';

import imgDevisTravaux from '../assets/images/idea_devis_travaux_1798581987986.jpg';
import imgDevisSiteweb from '../assets/images/idea_devis_siteweb_1798581988093.jpg';
import imgDevisBusinessplan from '../assets/images/idea_devis_businessplan_1798581988895.jpg';
import imgDevisSponsoring from '../assets/images/idea_devis_sponsoring_1798581989722.jpg';
import imgDevisAppeldoffres from '../assets/images/idea_devis_appeldoffres_1798581988868.jpg';

export type PromptIdeaGroup = 'rapport' | 'ebook' | 'cv' | 'fiction' | 'devis';

export interface PromptIdea {
  id: string;
  title: string;
  category: Exclude<ProjectCategory, 'pdf'>;
  group: PromptIdeaGroup;
  groupLabel: string;
  tag: string;
  image: string;
  prompt: string;
}

export const PROMPT_IDEAS: PromptIdea[] = [
  // ========================
  // 1. RAPPORTS & MÉMOIRES (5 idées)
  // ========================
  {
    id: 'idea-rapport-bts',
    title: 'Rapport de stage BTS complet (Soutenance)',
    category: 'rapport',
    group: 'rapport',
    groupLabel: 'Rapports & Mémoires',
    tag: 'Soutenance BTS',
    image: imgRapportBts,
    prompt:
      'Rédige un rapport de stage BTS complet et prêt pour la soutenance intitulé « Maintenance préventive et fiabilisation des équipements industriels », avec présentation de l’entreprise, diagnostic terrain, tableau des anomalies et recommandations chiffrées.',
  },
  {
    id: 'idea-rapport-memoire',
    title: 'Mémoire de Licence ou Master universitaire',
    category: 'rapport',
    group: 'rapport',
    groupLabel: 'Rapports & Mémoires',
    tag: 'Mémoire Académique',
    image: imgRapportMemoire,
    prompt:
      'Structure un mémoire académique complet sur « L’impact de la transformation digitale sur la performance des PME en Afrique de l’Ouest », incluant problématique, méthodologie d’enquête, analyse de résultats en tableau et conclusion.',
  },
  {
    id: 'idea-rapport-annuel',
    title: 'Rapport annuel d’activité & bilan direction',
    category: 'rapport',
    group: 'rapport',
    groupLabel: 'Rapports & Mémoires',
    tag: 'Direction Générale',
    image: imgRapportAnnuel,
    prompt:
      'Crée un rapport annuel d’activité 2025 pour une entreprise de services numériques, avec mot du directeur, faits marquants, tableau des indicateurs financiers clés (CA, marge, croissance) et feuille de route 2026.',
  },
  {
    id: 'idea-rapport-audit',
    title: 'Rapport d’audit technique & sécurité',
    category: 'rapport',
    group: 'rapport',
    groupLabel: 'Rapports & Mémoires',
    tag: 'Audit & Conformité',
    image: imgRapportAudit,
    prompt:
      'Écris un rapport d’audit technique et sécurité pour un atelier de production, avec grille d’évaluation des risques, liste des non-conformités prioritaires, mesures correctives et calendrier de mise en conformité.',
  },
  {
    id: 'idea-rapport-mission',
    title: 'Compte-rendu de mission terrain ou projet ONG',
    category: 'rapport',
    group: 'rapport',
    groupLabel: 'Rapports & Mémoires',
    tag: 'Mission & Projet',
    image: imgRapportMission,
    prompt:
      'Rédige un rapport de mission terrain sur un programme d’accès à l’eau potable en zone rurale, avec contexte, activités réalisées, tableau des bénéficiaires par localité, difficultés rencontrées et perspectives.',
  },

  // ========================
  // 2. E-BOOKS & GUIDES PDF À VENDRE (5 idées)
  // ========================
  {
    id: 'idea-ebook-business',
    title: 'E-book business prêt à vendre en PDF',
    category: 'ebook',
    group: 'ebook',
    groupLabel: 'E-books & Guides',
    tag: 'Produit Digital',
    image: imgEbookBusiness,
    prompt:
      'Écris un e-book complet et professionnel prêt à vendre intitulé « Lancer et monétiser son activité en ligne en 30 jours », avec 4 chapitres concrets, études de cas, checklists actionnables et plan d’action semaine par semaine.',
  },
  {
    id: 'idea-ebook-finances',
    title: 'Guide pratique Finances personnelles & Épargne',
    category: 'ebook',
    group: 'ebook',
    groupLabel: 'E-books & Guides',
    tag: 'Finances & Budget',
    image: imgEbookFinances,
    prompt:
      'Crée un guide pratique illustré et structuré intitulé « Maîtriser son budget et bâtir une épargne solide », avec méthode 50/30/20, tableau de suivi mensuel en FCFA, erreurs à éviter et exercices pratiques.',
  },
  {
    id: 'idea-ebook-ecommerce',
    title: 'Manuel complet E-commerce & Vente sur WhatsApp',
    category: 'ebook',
    group: 'ebook',
    groupLabel: 'E-books & Guides',
    tag: 'Vente & Marketing',
    image: imgEbookEcommerce,
    prompt:
      'Rédige un guide pratique vendable en PDF sur « Vendre efficacement sur WhatsApp Business et Facebook sans gros budget », avec scripts de messages clients, organisation du catalogue, gestion des commandes et tableau de suivi des ventes.',
  },
  {
    id: 'idea-ebook-recettes',
    title: 'Livre de recettes & nutrition saine illustré',
    category: 'ebook',
    group: 'ebook',
    groupLabel: 'E-books & Guides',
    tag: 'Cuisine & Bien-être',
    image: imgEbookRecettes,
    prompt:
      'Crée un mini-livre PDF élégant intitulé « 10 recettes rapides, saines et gourmandes pour la semaine », avec liste des ingrédients, temps de préparation, étapes détaillées, astuces du chef et tableau de menu hebdomadaire.',
  },
  {
    id: 'idea-ebook-formation',
    title: 'Cahier de formation & workbook interactif',
    category: 'ebook',
    group: 'ebook',
    groupLabel: 'E-books & Guides',
    tag: 'Formation Pro',
    image: imgEbookFormation,
    prompt:
      'Élabore un manuel de formation complet sur « La prise de parole en public et l’art de convaincre », découpé en modules pédagogiques avec exercices d’application, grille d’auto-évaluation et fiche mémo finale.',
  },

  // ========================
  // 3. CV & CERTIFICATS / DIPLÔMES (5 idées)
  // ========================
  {
    id: 'idea-cv-ingenieur',
    title: 'CV Moderne Ingénieur / Technicien Supérieur',
    category: 'cv',
    group: 'cv',
    groupLabel: 'CV & Certificats',
    tag: 'CV Technique',
    image: imgCvIngenieur,
    prompt:
      'Crée un CV moderne, clair et percutant pour un Technicien Supérieur en Électrotechnique et Maintenance Industrielle avec 4 ans d’expérience, incluant profil résumé, réalisations chiffrées, compétences techniques et formations.',
  },
  {
    id: 'idea-cv-manager',
    title: 'CV Cadre Commercial / Chef de Projet',
    category: 'cv',
    group: 'cv',
    groupLabel: 'CV & Certificats',
    tag: 'CV Cadre',
    image: imgCvManager,
    prompt:
      'Rédige un CV exécutif élégant pour un Responsable Commercial & Développement B2B, mettant en valeur la croissance du chiffre d’affaires, la gestion d’équipe, le portefeuille grands comptes et les certifications clés.',
  },
  {
    id: 'idea-cv-etudiant',
    title: 'CV Étudiant / Jeune Diplômé pour stage ou 1er emploi',
    category: 'cv',
    group: 'cv',
    groupLabel: 'CV & Certificats',
    tag: 'Premier Emploi',
    image: imgCvEtudiant,
    prompt:
      'Compose un CV structuré et dynamique pour un jeune diplômé en Informatique & Développement Web recherchant un premier poste, mettant en avant ses projets réalisés, stages, outils maîtrisés et qualités relationnelles.',
  },
  {
    id: 'idea-cert-excellence',
    title: 'Certificat officiel d’excellence & réussite',
    category: 'certificat',
    group: 'cv',
    groupLabel: 'CV & Certificats',
    tag: 'Certificat Paysage',
    image: imgCertExcellence,
    prompt:
      'Crée un certificat officiel d’excellence et de réussite au format paysage encadré pour une formation intensive en Gestion de Projet & Leadership, avec mention Très Bien, numéro de registre, lieu, date et double signature.',
  },
  {
    id: 'idea-cert-attestation',
    title: 'Attestation de fin de formation professionnelle',
    category: 'certificat',
    group: 'cv',
    groupLabel: 'CV & Certificats',
    tag: 'Diplôme & Attestation',
    image: imgCertAttestation,
    prompt:
      'Rédige une attestation solennelle de fin de formation professionnelle en Bureautique Avancée & Analyse de Données (120 heures), comportant les modules validés, la note finale, le cachet de l’institut et les signatures officielles.',
  },

  // ========================
  // 4. ROMANS, CONTES & PIÈCES DE THÉÂTRE (5 idées)
  // ========================
  {
    id: 'idea-fiction-roman',
    title: 'Chapitres d’ouverture d’un roman captivant',
    category: 'fiction',
    group: 'fiction',
    groupLabel: 'Romans & Théâtre',
    tag: 'Roman Littéraire',
    image: imgFictionRoman,
    prompt:
      'Écris le prologue et les 3 premiers chapitres d’un roman contemporain émouvant intitulé « Les Lettres d’Abidjan », mêlant secret de famille, retour aux sources et destin croisé, dans un style littéraire soigné et immersif.',
  },
  {
    id: 'idea-fiction-theatre',
    title: 'Pièce de théâtre complète en actes et scènes',
    category: 'fiction',
    group: 'fiction',
    groupLabel: 'Romans & Théâtre',
    tag: 'Théâtre Classique',
    image: imgFictionTheatre,
    prompt:
      'Écris une pièce de théâtre en 2 actes intitulée « Le Verdict du Quartier », comédie dramatique moderne sur l’ambition et la solidarité, avec liste détaillée des personnages, didascalies précises et dialogues vivants.',
  },
  {
    id: 'idea-fiction-conte',
    title: 'Conte africain illustré avec morale intemporelle',
    category: 'fiction',
    group: 'fiction',
    groupLabel: 'Romans & Théâtre',
    tag: 'Conte & Jeunesse',
    image: imgFictionConte,
    prompt:
      'Invente un beau conte philosophique intitulé « L’Enfant qui parlait au Baobab », découpé en 4 tableaux poétiques riches en images, dialogues et sagesse traditionnelle, adapté aussi bien aux enfants qu’aux adultes.',
  },
  {
    id: 'idea-fiction-policier',
    title: 'Nouvelle policière & thriller à suspense',
    category: 'fiction',
    group: 'fiction',
    groupLabel: 'Romans & Théâtre',
    tag: 'Thriller & Enquête',
    image: imgFictionPolicier,
    prompt:
      'Rédige une nouvelle policière haletante intitulée « Le Dernier Ferry de Minuit », avec une scène d’ouverture intrigante, un inspecteur méthodique, des indices subtils et un dénouement inattendu.',
  },
  {
    id: 'idea-fiction-biographie',
    title: 'Récit de vie & biographie inspirante',
    category: 'fiction',
    group: 'fiction',
    groupLabel: 'Romans & Théâtre',
    tag: 'Biographie',
    image: imgFictionBiographie,
    prompt:
      'Écris les premiers chapitres d’un récit autobiographique inspirant sur le parcours d’un entrepreneur parti de zéro, structuré avec des repères chronologiques, des anecdotes marquantes et des leçons de vie.',
  },

  // ========================
  // 5. DEVIS & DOSSIERS COMMERCIAUX (5 idées)
  // ========================
  {
    id: 'idea-devis-travaux',
    title: 'Devis technique & travaux chiffré en FCFA',
    category: 'devis',
    group: 'devis',
    groupLabel: 'Devis & Dossiers',
    tag: 'Devis Chiffré',
    image: imgDevisTravaux,
    prompt:
      'Prépare un devis technique détaillé en FCFA pour des travaux de rénovation électrique et d’éclairage LED d’un immeuble de bureaux, avec tableau des prestations, quantités, prix unitaires, TVA, délais et conditions de règlement.',
  },
  {
    id: 'idea-devis-siteweb',
    title: 'Proposition commerciale création site web & branding',
    category: 'devis',
    group: 'devis',
    groupLabel: 'Devis & Dossiers',
    tag: 'Agence & Digital',
    image: imgDevisSiteweb,
    prompt:
      'Rédige une proposition commerciale professionnelle pour la création d’un site vitrine moderne et de l’identité visuelle d’une PME, comprenant compréhension du besoin, livrables, planning sur 4 semaines et devis détaillé.',
  },
  {
    id: 'idea-devis-businessplan',
    title: 'Business Plan complet pour banque ou investisseurs',
    category: 'devis',
    group: 'devis',
    groupLabel: 'Devis & Dossiers',
    tag: 'Business Plan',
    image: imgDevisBusinessplan,
    prompt:
      'Élabore un business plan structuré pour lancer une entreprise de transformation agroalimentaire locale, avec résumé exécutif, étude de marché, stratégie commerciale, besoin d’investissement et prévisionnel financier sur 3 ans.',
  },
  {
    id: 'idea-devis-sponsoring',
    title: 'Dossier de sponsoring & partenariat événementiel',
    category: 'devis',
    group: 'devis',
    groupLabel: 'Devis & Dossiers',
    tag: 'Partenariat',
    image: imgDevisSponsoring,
    prompt:
      'Crée un dossier de sponsoring convaincant pour un forum annuel sur l’entrepreneuriat jeunesse réunissant 500 participants, avec présentation de l’événement, visibilité offerte et tableau comparatif des packs Bronze, Argent et Or.',
  },
  {
    id: 'idea-devis-appeldoffres',
    title: 'Mémoire technique pour réponse à appel d’offres',
    category: 'devis',
    group: 'devis',
    groupLabel: 'Devis & Dossiers',
    tag: 'Appel d’Offres',
    image: imgDevisAppeldoffres,
    prompt:
      'Rédige un mémoire technique complet de réponse à un appel d’offres de maintenance informatique pour un organisme public, incluant méthodologie d’intervention, SLA garantis, moyens humains et matériels, et engagements qualité.',
  },
];
