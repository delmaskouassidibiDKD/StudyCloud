import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Compass,
  Layers,
  Search,
  Share2,
  X,
} from 'lucide-react';
import {
  AiCredits3DIcon,
  MySubscriptions3DIcon,
  NoteFlow3DIcon,
  Notifications3DIcon,
  Subscriptions3DIcon,
} from './HomeApp3DIcons';
import { MaintPro3DIcon } from './maintpro/MaintPro3DIcon';
import { StudyHr3DIcon } from './studyhr/StudyHr3DIcon';
import { DriveProAppIcon } from './drive-pro/DriveProAppIcon';
import { DkdStore3DIcon } from './DkdStore3DIcon';
import { CreationMenuBookIcon } from './CreationMenuBookIcon';
import { DelmasRobot } from './DelmasRobot';

interface AppsGuideViewProps {
  onBack: () => void;
}

type GuideCategory = 'all' | 'pro' | 'etudes' | 'ia' | 'cloud';

interface AppGuideItem {
  id: string;
  name: string;
  tagline: string;
  category: Exclude<GuideCategory, 'all'>;
  categoryLabel: string;
  summary: string;
  highlights: string[];
  icon: React.ReactNode;
  launchDetail: Record<string, any>;
}

const EspaceCloudFolderIcon: React.FC = () => (
  <svg className="w-full h-full" viewBox="0 0 100 90" fill="none" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="agP1Back" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#38BDF8" />
        <stop offset="100%" stopColor="#0284C7" />
      </linearGradient>
      <linearGradient id="agP1Front" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#BAE6FD" />
        <stop offset="45%" stopColor="#60A5FA" />
        <stop offset="100%" stopColor="#0284C7" />
      </linearGradient>
      <linearGradient id="agP1Cloud" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#FED7AA" />
        <stop offset="25%" stopColor="#FB923C" />
        <stop offset="70%" stopColor="#EA580C" />
        <stop offset="100%" stopColor="#C2410C" />
      </linearGradient>
    </defs>
    <path d="M 14 18 C 14 14 17 12 21 12 L 42 12 C 45 12 48 15 50 18 L 54 22 L 86 22 C 90 22 93 25 93 29 L 93 42 L 14 42 Z" fill="url(#agP1Back)" stroke="#18181B" strokeWidth="1.3" strokeLinejoin="round" />
    <rect x="22" y="16" width="56" height="30" rx="3.5" fill="#FFFFFF" stroke="#BAE6FD" strokeWidth="1" />
    <path d="M 14 26 L 44 26 C 48 26 50 28 52 31 C 54 34 56 36 60 36 L 86 36 C 91 36 94 39 94 44 L 94 77 C 94 82 91 85 86 85 L 14 85 C 9 85 6 82 6 77 L 6 32 C 6 28 9 26 14 26 Z" fill="url(#agP1Front)" stroke="#18181B" strokeWidth="1.3" strokeLinejoin="round" />
    <path d="M 38 67 C 30 67 24 61.5 24 55 C 24 49 28.5 44.5 34.5 44 C 37 36.5 44 34 51 37 C 55.5 33.5 62.5 35 66 39.5 C 72 40.5 76 45.5 76 52 C 76 59.5 71 67 62 67 Z" fill="url(#agP1Cloud)" stroke="#7C2D12" strokeWidth="1.3" strokeLinejoin="round" />
  </svg>
);

const MesFichiersFolderIcon: React.FC = () => (
  <svg className="w-full h-full" viewBox="0 0 100 90" fill="none" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="agP2Back" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#38BDF8" />
        <stop offset="100%" stopColor="#1D4ED8" />
      </linearGradient>
      <linearGradient id="agP2Front" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#FED7AA" />
        <stop offset="30%" stopColor="#FB923C" />
        <stop offset="100%" stopColor="#C2410C" />
      </linearGradient>
    </defs>
    <path d="M 14 20 C 14 16 17 13 21 13 L 42 13 C 45 13 48 16 50 19 L 54 24 L 84 24 C 88 24 91 27 91 31 L 91 46 L 14 46 Z" fill="url(#agP2Back)" stroke="#18181B" strokeWidth="1.3" />
    <rect x="22" y="18" width="56" height="34" rx="4" fill="#FFFFFF" stroke="#BAE6FD" strokeWidth="1" />
    <path d="M 14 34 L 44 34 C 48 34 50 36 52 38 C 54 40 56 42 60 42 L 86 42 C 91 42 94 45 94 49 L 92 78 C 92 82 88 85 84 85 L 16 85 C 11 85 8 82 8 78 L 8 40 C 8 36 10 34 14 34 Z" fill="url(#agP2Front)" stroke="#18181B" strokeWidth="1.3" />
  </svg>
);

const ScheduleIcon: React.FC = () => (
  <svg className="w-full h-full" viewBox="0 0 100 100" fill="none">
    <rect x="12" y="18" width="76" height="72" rx="14" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.5" />
    <path d="M 12 32 C 12 24 18 18 26 18 L 74 18 C 82 18 88 24 88 32 L 88 38 L 12 38 Z" fill="#DC2626" stroke="#18181B" strokeWidth="1.5" />
    <text x="50" y="31" fill="#FFFFFF" fontSize="10" fontWeight="900" textAnchor="middle" letterSpacing="2">EDT</text>
    <rect x="28" y="10" width="7" height="15" rx="3.5" fill="#E2E8F0" stroke="#18181B" strokeWidth="1.2" />
    <rect x="65" y="10" width="7" height="15" rx="3.5" fill="#E2E8F0" stroke="#18181B" strokeWidth="1.2" />
    <text x="50" y="66" fill="#1E293B" fontSize="26" fontWeight="900" textAnchor="middle">17</text>
    <rect x="28" y="72" width="44" height="4" rx="2" fill="#38BDF8" />
    <rect x="34" y="79" width="32" height="3" rx="1.5" fill="#34D399" />
  </svg>
);

const NotesIcon: React.FC = () => (
  <svg className="w-full h-full" viewBox="0 0 100 100" fill="none">
    <rect x="12" y="12" width="72" height="76" rx="8" fill="#0284C7" stroke="#18181B" strokeWidth="1.5" />
    <rect x="16" y="15" width="64" height="70" rx="5" fill="#FFFFFF" />
    <line x1="26" y1="28" x2="70" y2="28" stroke="#93C5FD" strokeWidth="2.5" strokeLinecap="round" />
    <line x1="26" y1="40" x2="70" y2="40" stroke="#E2E8F0" strokeWidth="2.5" strokeLinecap="round" />
    <line x1="26" y1="52" x2="58" y2="52" stroke="#E2E8F0" strokeWidth="2.5" strokeLinecap="round" />
    <g transform="translate(60, 34) rotate(32)">
      <rect x="0" y="0" width="10" height="46" rx="2" fill="#F97316" stroke="#18181B" strokeWidth="1" />
      <path d="M 0 46 L 5 56 L 10 46 Z" fill="#FED7AA" stroke="#18181B" strokeWidth="1" />
      <rect x="0" y="0" width="10" height="8" rx="2" fill="#F43F5E" />
    </g>
  </svg>
);

const GradesIcon: React.FC = () => (
  <svg className="w-full h-full" viewBox="0 0 100 100" fill="none">
    <rect x="12" y="14" width="76" height="78" rx="12" fill="#D97706" stroke="#18181B" strokeWidth="1.5" />
    <rect x="18" y="20" width="64" height="68" rx="6" fill="#FFFFFF" />
    <rect x="34" y="8" width="32" height="14" rx="4" fill="#CBD5E1" stroke="#18181B" strokeWidth="1.2" />
    <rect x="24" y="34" width="10" height="10" rx="3" fill="#10B981" />
    <rect x="38" y="36" width="32" height="4" rx="2" fill="#1E293B" />
    <rect x="24" y="50" width="10" height="10" rx="3" fill="#10B981" />
    <rect x="38" y="52" width="24" height="4" rx="2" fill="#1E293B" />
    <circle cx="72" cy="74" r="11" fill="#F59E0B" stroke="#B45309" strokeWidth="1.2" />
    <text x="72" y="78" fill="#FFFFFF" fontSize="10" fontWeight="900" textAnchor="middle">A+</text>
  </svg>
);

const StatsIcon: React.FC = () => (
  <svg className="w-full h-full" viewBox="0 0 100 100" fill="none">
    <ellipse cx="50" cy="85" rx="40" ry="8" fill="#1E293B" />
    <rect x="18" y="55" width="12" height="28" rx="4" fill="#0284C7" stroke="#18181B" strokeWidth="1" />
    <rect x="34" y="43" width="12" height="40" rx="4" fill="#4F46E5" stroke="#18181B" strokeWidth="1" />
    <rect x="50" y="31" width="12" height="52" rx="4" fill="#059669" stroke="#18181B" strokeWidth="1" />
    <rect x="66" y="17" width="12" height="66" rx="4" fill="#D97706" stroke="#18181B" strokeWidth="1" />
    <path d="M 20 52 Q 46 36 74 13" stroke="#EF4444" strokeWidth="4" strokeLinecap="round" />
    <path d="M 64 13 L 76 13 L 76 25 Z" fill="#EF4444" />
  </svg>
);

const CalendarAppIcon: React.FC = () => (
  <svg className="w-full h-full" viewBox="0 0 100 100" fill="none">
    <rect x="12" y="16" width="76" height="74" rx="14" fill="#FFFFFF" stroke="#18181B" strokeWidth="1.5" />
    <path d="M 12 30 C 12 22 18 16 26 16 L 74 16 C 82 16 88 22 88 30 L 88 36 L 12 36 Z" fill="#EC4899" stroke="#18181B" strokeWidth="1.5" />
    <text x="50" y="29" fill="#FFFFFF" fontSize="9.5" fontWeight="900" textAnchor="middle">CAL</text>
    <circle cx="34" cy="54" r="4" fill="#CBD5E1" />
    <circle cx="50" cy="54" r="6" fill="#EC4899" />
    <circle cx="66" cy="54" r="4" fill="#CBD5E1" />
    <circle cx="34" cy="70" r="4" fill="#CBD5E1" />
    <circle cx="50" cy="70" r="4" fill="#CBD5E1" />
    <circle cx="66" cy="70" r="4" fill="#CBD5E1" />
  </svg>
);

const FavoritesHeartIcon: React.FC = () => (
  <svg className="w-full h-full" viewBox="0 0 100 100" fill="none">
    <path d="M 50 84 C 50 84 14 58 14 33 C 14 18 26 10 38 10 C 45 10 50 15 50 15 C 50 15 55 10 62 10 C 74 10 86 18 86 33 C 86 58 50 84 50 84 Z" fill="#E11D48" stroke="#18181B" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M 23 30 C 23 20 29 14 38 14 C 43 14 47 17 48 19 C 42 20 30 24 25 36 Z" fill="#FFFFFF" fillOpacity="0.55" />
  </svg>
);

const ClockAppIcon: React.FC = () => (
  <svg className="w-full h-full" viewBox="0 0 100 100" fill="none">
    <circle cx="50" cy="52" r="36" fill="#EF4444" stroke="#18181B" strokeWidth="1.5" />
    <circle cx="50" cy="52" r="28" fill="#FFFFFF" />
    <path d="M 50 52 L 50 35" stroke="#1E293B" strokeWidth="4.5" strokeLinecap="round" />
    <path d="M 50 52 L 66 52" stroke="#1E293B" strokeWidth="3.5" strokeLinecap="round" />
    <circle cx="50" cy="52" r="4" fill="#EF4444" />
  </svg>
);

const CalculatorAppIcon: React.FC = () => (
  <svg className="w-full h-full" viewBox="0 0 100 100" fill="none">
    <rect x="16" y="8" width="68" height="84" rx="14" fill="#1E293B" stroke="#18181B" strokeWidth="1.5" />
    <rect x="23" y="15" width="54" height="20" rx="6" fill="#0F172A" stroke="#0284C7" strokeWidth="1" />
    <text x="72" y="30" fill="#38BDF8" fontFamily="monospace" fontSize="14" fontWeight="900" textAnchor="end">397</text>
    <rect x="23" y="42" width="12" height="10" rx="3" fill="#EF4444" />
    <rect x="38" y="42" width="12" height="10" rx="3" fill="#64748B" />
    <rect x="53" y="42" width="12" height="10" rx="3" fill="#64748B" />
    <rect x="68" y="42" width="9" height="10" rx="3" fill="#F97316" />
    <rect x="23" y="56" width="12" height="10" rx="3" fill="#475569" />
    <rect x="38" y="56" width="12" height="10" rx="3" fill="#475569" />
    <rect x="53" y="56" width="12" height="10" rx="3" fill="#475569" />
    <rect x="68" y="56" width="9" height="10" rx="3" fill="#F97316" />
    <rect x="23" y="70" width="42" height="10" rx="3" fill="#475569" />
    <rect x="68" y="70" width="9" height="10" rx="3" fill="#10B981" />
  </svg>
);

const StorageCloudIcon: React.FC = () => (
  <svg className="w-full h-full" viewBox="0 0 100 100" fill="none">
    <path d="M 32 44 C 22 44 14 36 14 26 C 14 17 21 9 30 8 C 35 2 48 0 58 6 C 64 2 74 4 78 11 C 86 12 92 20 92 29 C 92 38 84 44 74 44 Z" fill="#0284C7" stroke="#18181B" strokeWidth="1.5" />
    <path d="M 22 48 v 10 c 0 4.5 12.5 8 28 8 s 28 -3.5 28 -8 v -10" fill="#0284C7" stroke="#18181B" strokeWidth="1.2" />
    <ellipse cx="50" cy="48" rx="28" ry="8" fill="#E2E8F0" stroke="#18181B" strokeWidth="1.2" />
    <path d="M 22 62 v 10 c 0 4.5 12.5 8 28 8 s 28 -3.5 28 -8 v -10" fill="#0369A1" stroke="#18181B" strokeWidth="1.2" />
    <ellipse cx="50" cy="62" rx="28" ry="8" fill="#38BDF8" stroke="#18181B" strokeWidth="1.2" />
    <path d="M 22 76 v 10 c 0 4.5 12.5 8 28 8 s 28 -3.5 28 -8 v -10" fill="#0F172A" stroke="#18181B" strokeWidth="1.2" />
    <ellipse cx="50" cy="76" rx="28" ry="8" fill="#0284C7" stroke="#18181B" strokeWidth="1.2" />
  </svg>
);

const CATEGORY_TABS: { id: GuideCategory; label: string }[] = [
  { id: 'all', label: 'Toutes' },
  { id: 'pro', label: 'Entreprise & Pro' },
  { id: 'ia', label: 'IA & Création' },
  { id: 'etudes', label: 'Études & Outils' },
  { id: 'cloud', label: 'Cloud & Compte' },
];

export const AppsGuideView: React.FC<AppsGuideViewProps> = ({ onBack }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<GuideCategory>('all');
  const [expandedId, setExpandedId] = useState<string | null>('axio');

  const appsCatalog = useMemo<AppGuideItem[]>(
    () => [
      {
        id: 'axio',
        name: 'Axio',
        tagline: "Tableau de bord complet de gestion d'entreprise",
        category: 'pro',
        categoryLabel: 'Entreprise & Pro',
        summary:
          "Axio est l'espace interne pensé pour le dirigeant et la gestion quotidienne d'une société : centralisez vos employés, leurs fiches détaillées, leurs salaires, la caisse, les dépenses, les clients/fournisseurs, les documents et vos rappels d'échéances dans un seul endroit.",
        highlights: [
          'Enregistrez vos employés avec photo de profil, poste, service, salaire et documents personnels liés.',
          'Suivez la paie mensuelle, les absences/congés, la caisse, les reçus et les factures clients/fournisseurs.',
          'Organisez votre planning de visites et vos checklists avec un assistant IA intégré capable d’agir directement sur vos données.',
        ],
        icon: <StudyHr3DIcon className="w-full h-full" />,
        launchDetail: { viewMode: 'studyhr-menu' },
      },
      {
        id: 'maintpro',
        name: 'MaintPro',
        tagline: 'Gestion de maintenance industrielle & atelier (GMAO)',
        category: 'pro',
        categoryLabel: 'Entreprise & Pro',
        summary:
          "MaintPro aide les équipes techniques, ateliers et industries à suivre l'état de leurs machines, planifier les interventions préventives et gérer leur stock de pièces détachées sans perdre de temps.",
        highlights: [
          'Recensez chaque équipement avec sa fiche technique et son QR code dédiés.',
          'Créez et suivez vos demandes d’intervention (DI), ordres de travail (OT) et maintenances préventives.',
          'Pilotez votre magasin de pièces, vos tableaux analytiques et consultez l’IA Maintenance pour diagnostiquer les pannes.',
        ],
        icon: <MaintPro3DIcon className="w-full h-full" />,
        launchDetail: { viewMode: 'maintpro-menu' },
      },
      {
        id: 'noteflow',
        name: 'NoteFlow',
        tagline: 'Gestion scolaire, classes, notes et bulletins',
        category: 'pro',
        categoryLabel: 'Entreprise & Pro',
        summary:
          "NoteFlow est conçu pour les enseignants et établissements scolaires afin de gérer leurs classes, calculer automatiquement les moyennes et éditer des relevés propres en quelques clics.",
        highlights: [
          'Organisez vos écoles, classes, matières, coefficients et listes d’élèves.',
          'Calculez automatiquement les moyennes trimestrielles, annuelles et les classements.',
          'Exportez vos tableaux et bulletins en PDF, Word ou Excel avec l’aide de l’assistant IA intégré.',
        ],
        icon: <NoteFlow3DIcon className="w-full h-full" />,
        launchDetail: { viewMode: 'teacher-classes-menu' },
      },
      {
        id: 'drive-pro',
        name: 'Espace Cloud Pro',
        tagline: 'Stockage cloud avancé et partage professionnel',
        category: 'cloud',
        categoryLabel: 'Cloud & Compte',
        summary:
          "Espace Cloud Pro offre un véritable espace de travail cloud structuré en dossiers et sous-dossiers, pensé pour archiver, prévisualiser et partager vos fichiers lourds en toute sécurité.",
        highlights: [
          'Classez vos fichiers professionnels ou personnels dans des dossiers hiérarchisés.',
          'Visualisez vos documents, images, vidéos et archives sans quitter StudyCloud.',
          'Partagez facilement des dossiers ou fichiers avec contrôle d’accès et corbeille de récupération.',
        ],
        icon: <DriveProAppIcon className="w-full h-full" />,
        launchDetail: { viewMode: 'cloud-pro-menu' },
      },
      {
        id: 'espace-cloud',
        name: 'Espace Cloud',
        tagline: 'Votre espace rapide de fichiers synchronisés',
        category: 'cloud',
        categoryLabel: 'Cloud & Compte',
        summary:
          "Espace Cloud regroupe rapidement tous vos documents importés et dossiers de travail sur le cloud pour les ouvrir instantanément sur téléphone comme sur ordinateur.",
        highlights: [
          'Importez vos PDF, photos, cours et dossiers en quelques secondes.',
          'Ouvrez directement un fichier dans StudySpace pour l’étudier avec l’IA.',
          'Créez un lien de partage sécurisé pour envoyer un ou plusieurs fichiers.',
        ],
        icon: <EspaceCloudFolderIcon />,
        launchDetail: { viewMode: 'page1-files-menu' },
      },
      {
        id: 'red-robot',
        name: 'Robot Rouge (Studio & Apps IA)',
        tagline: 'Hub d’outils d’intelligence artificielle et création',
        category: 'ia',
        categoryLabel: 'IA & Création',
        summary:
          "Robot Rouge rassemble les applications IA spécialisées de StudyCloud ainsi que le Studio de création pour concevoir, tester et utiliser des outils intelligents sur mesure.",
        highlights: [
          'Accédez à la bibliothèque d’outils IA thématiques prêts à l’emploi.',
          'Créez et prévisualisez des mini-applications web directement dans le studio intégré.',
          'Connecté automatiquement à vos crédits IA et à votre stockage cloud.',
        ],
        icon: <DelmasRobot size={40} variant="red" />,
        launchDetail: { viewMode: 'red-robot-menu' },
      },
      {
        id: 'creation',
        name: 'Menu de création (StudySpace)',
        tagline: 'Lecture active, résumés, fiches et quiz IA',
        category: 'ia',
        categoryLabel: 'IA & Création',
        summary:
          "Le Menu de création transforme n’importe quel cours, PDF ou image en espace d’apprentissage interactif pour comprendre plus vite et réviser efficacement.",
        highlights: [
          'Générez automatiquement des résumés clairs, fiches de révision et quiz d’entraînement.',
          'Posez des questions sur un passage précis de votre document.',
          'Exportez vos synthèses et entraînements en PDF prêt à imprimer.',
        ],
        icon: <CreationMenuBookIcon className="w-full h-full" />,
        launchDetail: { openStudySpace: true },
      },
      {
        id: 'delmas-ia',
        name: 'Delmas IA',
        tagline: 'Assistant intelligent polyvalent accessible partout',
        category: 'ia',
        categoryLabel: 'IA & Création',
        summary:
          "Delmas IA est votre assistant personnel disponible directement depuis la barre supérieure pour répondre à vos questions, rédiger, traduire, analyser des images ou vous aider dans vos recherches.",
        highlights: [
          'Discutez librement par texte ou envoyez des fichiers et photos à analyser.',
          'Choisissez votre modèle IA préféré et personnalisez l’assistant selon vos besoins.',
          'Retrouvez l’historique de vos conversations synchronisé sur votre compte.',
        ],
        icon: <DelmasRobot size={40} />,
        launchDetail: { openDelmas: true },
      },
      {
        id: 'dkd-store',
        name: 'DKD store',
        tagline: 'Kiosque d’applications et ressources web utiles',
        category: 'pro',
        categoryLabel: 'Entreprise & Pro',
        summary:
          "DKD store vous permet de découvrir des sites, outils et plateformes utiles sélectionnés, puis de les épingler directement comme applications sur votre écran d'accueil StudyCloud.",
        highlights: [
          'Parcourez des ressources web et outils triés par catégories.',
          'Ajoutez en un clic vos sites préférés à votre écran d’accueil.',
          'Ouvrez vos applications épinglées directement sans quitter votre espace StudyCloud.',
        ],
        icon: <DkdStore3DIcon className="w-full h-full" />,
        launchDetail: { viewMode: 'dkd-store' },
      },
      {
        id: 'files',
        name: 'Mes fichiers',
        tagline: 'Classement de vos documents par matière',
        category: 'etudes',
        categoryLabel: 'Études & Outils',
        summary:
          "Mes fichiers organise proprement tous vos documents, cours et devoirs par matière pour retrouver immédiatement ce dont vous avez besoin.",
        highlights: [
          'Créez vos dossiers de matières avec couleurs et coefficients.',
          'Importez, prévisualisez, renommez ou publiez vos documents en un clic.',
          'Synchronisé automatiquement avec votre espace de stockage cloud.',
        ],
        icon: <MesFichiersFolderIcon />,
        launchDetail: { viewMode: 'files-menu' },
      },
      {
        id: 'schedule',
        name: 'Mon emploi du temps',
        tagline: 'Organisation claire de votre semaine',
        category: 'etudes',
        categoryLabel: 'Études & Outils',
        summary:
          "Planifiez vos cours, séances de révision ou créneaux de travail jour par jour afin de garder une vision limpide de votre semaine.",
        highlights: [
          'Ajoutez facilement vos horaires, matières et salles.',
          'Modifiez ou mettez à jour votre programme hebdomadaire à tout moment.',
          'Accessible hors ligne comme en ligne sur tous vos appareils.',
        ],
        icon: <ScheduleIcon />,
        launchDetail: { viewMode: 'schedule-menu' },
      },
      {
        id: 'notes',
        name: 'Bloc-notes',
        tagline: 'Prise de notes rapide et mémos sauvegardés',
        category: 'etudes',
        categoryLabel: 'Études & Outils',
        summary:
          "Notez vos idées, résumés de cours, listes de tâches ou informations importantes dans un carnet numérique simple et toujours à portée de main.",
        highlights: [
          'Créez et organisez autant de notes texte que nécessaire.',
          'Modifiez vos mémos instantanément sans perdre vos brouillons.',
          'Retrouvez toutes vos notes sauvegardées sur votre compte StudyCloud.',
        ],
        icon: <NotesIcon />,
        launchDetail: { viewMode: 'notes-menu' },
      },
      {
        id: 'grades',
        name: "Mes notes d'évaluation",
        tagline: 'Suivi personnel de vos notes et moyennes',
        category: 'etudes',
        categoryLabel: 'Études & Outils',
        summary:
          "Enregistrez vos notes de devoirs et examens avec leurs coefficients pour calculer automatiquement votre moyenne générale et repérer les matières à renforcer.",
        highlights: [
          'Saisissez vos notes par matière avec leurs coefficients exacts.',
          'Visualisez instantanément votre moyenne globale.',
          'Suivez votre progression tout au long du trimestre ou de l’année.',
        ],
        icon: <GradesIcon />,
        launchDetail: { viewMode: 'grades-menu' },
      },
      {
        id: 'stats',
        name: 'Évolution & Stats',
        tagline: 'Graphiques de progression et statistiques',
        category: 'etudes',
        categoryLabel: 'Études & Outils',
        summary:
          "Consultez vos courbes de résultats, votre activité et vos progrès pour mieux piloter votre rythme de travail et atteindre vos objectifs.",
        highlights: [
          'Visualisez vos performances sous forme de graphiques lisibles.',
          'Identifiez vos points forts et les matières qui méritent plus d’attention.',
          'Suivez l’évolution de votre régularité au fil des semaines.',
        ],
        icon: <StatsIcon />,
        launchDetail: { viewMode: 'level-menu' },
      },
      {
        id: 'calendar',
        name: 'Calendrier',
        tagline: 'Agenda mensuel des examens et événements',
        category: 'etudes',
        categoryLabel: 'Études & Outils',
        summary:
          "Le Calendrier vous permet de marquer toutes vos dates clés : examens, soutenances, réunions, remises de projets et événements personnels.",
        highlights: [
          'Vue mensuelle, hebdomadaire ou quotidienne claire.',
          'Ajoutez des événements colorés en un clic sur n’importe quelle date.',
          'Gardez une longueur d’avance sur vos échéances importantes.',
        ],
        icon: <CalendarAppIcon />,
        launchDetail: { viewMode: 'calendar-menu' },
      },
      {
        id: 'favorites',
        name: 'Favoris',
        tagline: 'Accès direct à vos fichiers les plus importants',
        category: 'etudes',
        categoryLabel: 'Études & Outils',
        summary:
          "Épinglez vos documents essentiels en favoris afin de les rouvrir immédiatement sans fouiller dans vos dossiers.",
        highlights: [
          'Regroupe tous vos documents marqués d’un cœur en un seul endroit.',
          'Prévisualisation instantanée depuis votre écran d’accueil.',
          'Idéal pour vos fiches de révision ou documents de travail quotidiens.',
        ],
        icon: <FavoritesHeartIcon />,
        launchDetail: { viewMode: 'favorites-menu' },
      },
      {
        id: 'clock',
        name: 'Horloge',
        tagline: 'Minuteur de concentration, chronomètre et heure',
        category: 'etudes',
        categoryLabel: 'Études & Outils',
        summary:
          "Utilisez l'Horloge intégrée pour chronométrer vos séances de révision, lancer des sessions de travail minutées et garder le rythme sans distraction.",
        highlights: [
          'Affichage précis de l’heure et outils de gestion du temps.',
          'Chronomètre et minuteur adaptés aux sessions d’étude ou d’examens blancs.',
          'Fonctionne directement dans votre espace sans changer d’application.',
        ],
        icon: <ClockAppIcon />,
        launchDetail: { viewMode: 'clock-menu' },
      },
      {
        id: 'calculator',
        name: 'Calculatrice',
        tagline: 'Calculatrice scientifique toujours disponible',
        category: 'etudes',
        categoryLabel: 'Études & Outils',
        summary:
          "Effectuez rapidement vos opérations courantes ou calculs scientifiques sans quitter vos documents ou exercices.",
        highlights: [
          'Opérations standards et fonctions scientifiques avancées.',
          'Historique immédiat de vos résultats pour vérifier vos calculs.',
          'Confortable sur écran mobile comme sur ordinateur.',
        ],
        icon: <CalculatorAppIcon />,
        launchDetail: { viewMode: 'calculator-menu' },
      },
      {
        id: 'storage',
        name: 'Mon stockage',
        tagline: 'Suivi détaillé de votre espace cloud',
        category: 'cloud',
        categoryLabel: 'Cloud & Compte',
        summary:
          "Mon stockage vous montre exactement l'espace utilisé par vos fichiers, images, documents et données d'applications, et vous aide à garder de la place disponible.",
        highlights: [
          'Suivez en temps réel votre quota utilisé et votre espace restant.',
          'Identifiez facilement les fichiers volumineux à trier ou nettoyer.',
          'Augmentez votre capacité de stockage à tout moment si vos besoins grandissent.',
        ],
        icon: <StorageCloudIcon />,
        launchDetail: { tab: 'storage-menu' },
      },
      {
        id: 'ai-credits',
        name: 'Crédits IA',
        tagline: 'Gestion de votre solde et consommation IA',
        category: 'ia',
        categoryLabel: 'IA & Création',
        summary:
          "Crédits IA vous permet de consulter votre solde disponible pour utiliser Delmas IA, StudySpace, Robot Rouge et les assistants intelligents intégrés aux applications.",
        highlights: [
          'Consultez votre solde de crédits IA en direct et votre historique d’utilisation.',
          'Rechargez rapidement vos crédits lorsque vous avez besoin de plus de puissance IA.',
          'Un seul solde unifié valable dans toutes les applications IA de StudyCloud.',
        ],
        icon: <AiCredits3DIcon className="w-full h-full" />,
        launchDetail: { tab: 'ai-subscriptions' },
      },
      {
        id: 'subscriptions',
        name: 'Abonnements',
        tagline: 'Catalogue des forfaits Stockage, IA et Applications',
        category: 'cloud',
        categoryLabel: 'Cloud & Compte',
        summary:
          "L'espace Abonnements rassemble toutes les offres disponibles sur StudyCloud : augmentation de stockage, packs de crédits IA et accès aux applications avancées.",
        highlights: [
          'Comparez clairement les forfaits Stockage, Assistante IA et Applications.',
          'Payez facilement par Mobile Money (Wave, Orange, MTN) ou carte bancaire.',
          'Activation rapide et transparente directement reliée à votre compte.',
        ],
        icon: <Subscriptions3DIcon className="w-full h-full" />,
        launchDetail: { tab: 'subscriptions' },
      },
      {
        id: 'my-subscriptions',
        name: 'Mes abonnements',
        tagline: 'Suivi et gestion de vos abonnements actifs',
        category: 'cloud',
        categoryLabel: 'Cloud & Compte',
        summary:
          "Retrouvez dans Mes abonnements tous vos forfaits en cours, leurs dates d'échéance, vos reçus et vos options de renouvellement.",
        highlights: [
          'Consultez en un coup d’œil vos abonnements actifs et dates d’expiration.',
          'Gérez le renouvellement ou ajustez votre capacité de stockage.',
          'Gardez l’historique clair de vos paiements et demandes.',
        ],
        icon: <MySubscriptions3DIcon className="w-full h-full" />,
        launchDetail: { tab: 'my-subscriptions' },
      },
      {
        id: 'notifications',
        name: 'Notifications',
        tagline: 'Alertes, messages importants et suivi support',
        category: 'cloud',
        categoryLabel: 'Cloud & Compte',
        summary:
          "Le centre Notifications centralise toutes les informations importantes liées à votre compte : alertes de stockage, confirmations d'abonnement et réponses du support.",
        highlights: [
          'Recevez en temps réel les alertes importantes sur votre compte.',
          'Suivez les réponses à vos signalements ou demandes au service client.',
          'Ne manquez aucune information liée à vos partages ou abonnements.',
        ],
        icon: <Notifications3DIcon className="w-full h-full" />,
        launchDetail: { openNotifications: true },
      },
      {
        id: 'explorer',
        name: 'Explorer (StudyMarket & Ressources)',
        tagline: 'Marketplace, ressources partagées et liens publics',
        category: 'cloud',
        categoryLabel: 'Cloud & Compte',
        summary:
          "Explorer réunit la communauté StudyCloud : découvrez des documents publiés, parcourez la marketplace StudyMarket et explorez les ressources partagées publiquement.",
        highlights: [
          'Recherchez des cours, sujets d’examens et documents partagés par la communauté.',
          'Découvrez des boutiques et produits sur StudyMarket.',
          'Téléchargez ou enregistrez facilement les ressources utiles.',
        ],
        icon: (
          <div className="w-full h-full rounded-[22%] bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white shadow-inner">
            <Compass className="w-6 h-6" />
          </div>
        ),
        launchDetail: { tab: 'library' },
      },
      {
        id: 'partager',
        name: 'Partager & Liens Actifs',
        tagline: 'Envoi rapide de fichiers par lien et QR code',
        category: 'cloud',
        categoryLabel: 'Cloud & Compte',
        summary:
          "Transférez vos fichiers ou dossiers à vos camarades, clients ou collègues grâce à des liens de partage sécurisés et faciles à gérer.",
        highlights: [
          'Créez un lien de partage ou un QR code en quelques secondes.',
          'Protégez vos partages par mot de passe ou date d’expiration si nécessaire.',
          'Suivez et désactivez vos liens actifs à tout moment.',
        ],
        icon: (
          <div className="w-full h-full rounded-[22%] bg-gradient-to-br from-orange-500 to-amber-600 flex items-center justify-center text-white shadow-inner">
            <Share2 className="w-6 h-6" />
          </div>
        ),
        launchDetail: { tab: 'upload' },
      },
    ],
    []
  );

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return appsCatalog.filter((app) => {
      if (selectedCategory !== 'all' && app.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.tagline.toLowerCase().includes(q) ||
        app.summary.toLowerCase().includes(q) ||
        app.categoryLabel.toLowerCase().includes(q)
      );
    });
  }, [appsCatalog, searchQuery, selectedCategory]);

  const handleLaunchApp = (launchDetail: Record<string, any>) => {
    onBack();
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('studycloud_open_home_app', { detail: launchDetail }));
    }, 30);
  };

  return (
    <div className="fixed inset-x-0 top-0 bottom-0 left-0 md:left-64 z-40 w-full md:w-[calc(100%-16rem)] bg-[#F8FAFC] dark:bg-[#0B0F19] text-slate-900 dark:text-slate-100 flex flex-col overflow-hidden">
      {/* En-tête fixe propre — pleine largeur sur ordinateur, respecte le safe-area mobile */}
      <header className="shrink-0 bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 lg:px-8 pt-[calc(0.875rem+env(safe-area-inset-top,0px))] pb-3.5 md:py-3.5">
        <div className="w-full flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              aria-label="Retour au profil"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />
                <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                  Comprendre les applications
                </h1>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Cliquez sur n&apos;importe quelle application pour découvrir son rôle et l&apos;ouvrir directement.
              </p>
            </div>
          </div>

          <span className="hidden sm:inline-flex items-center px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">
            {filteredApps.length} / {appsCatalog.length} apps
          </span>
        </div>
      </header>

      {/* Contenu défilant — occupe toute la largeur sur ordinateur, 1 colonne fluide sur téléphone */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain touch-pan-y px-4 sm:px-6 lg:px-8 py-4 sm:py-5 pb-[calc(7.5rem+env(safe-area-inset-bottom,0px))] md:pb-10">
        <div className="w-full space-y-4">
          {/* Barre de recherche + filtres par catégorie */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="relative flex-1 lg:max-w-xl">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher une application (ex : Axio, MaintPro, NoteFlow, Stockage, IA...)"
                className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-orange-500 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  aria-label="Effacer la recherche"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
              {CATEGORY_TABS.map((cat) => {
                const active = selectedCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'bg-orange-600 text-white shadow-xs'
                        : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Grille responsive : 1 colonne sur mobile, 2 colonnes sur ordinateur portable, 3 colonnes sur grand écran */}
          {filteredApps.length === 0 ? (
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center">
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                Aucune application ne correspond à votre recherche.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('all');
                }}
                className="mt-3 px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold cursor-pointer"
              >
                Afficher toutes les applications
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-3 items-start">
              {filteredApps.map((app) => {
                const isOpen = expandedId === app.id;
                return (
                  <div
                    key={app.id}
                    className={`bg-white dark:bg-[#111827] rounded-2xl border transition-all overflow-hidden ${
                      isOpen
                        ? 'border-orange-400/80 dark:border-orange-500/60 shadow-sm'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedId(isOpen ? null : app.id)}
                      aria-expanded={isOpen}
                      className="w-full flex items-center justify-between gap-3.5 px-4 py-3.5 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-12 h-12 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-1.5 flex items-center justify-center shrink-0 overflow-hidden">
                          {app.icon}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm sm:text-[15px] font-extrabold text-slate-900 dark:text-white leading-tight">
                              {app.name}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">
                              {app.categoryLabel}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                            {app.tagline}
                          </p>
                        </div>
                      </div>

                      <div
                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-200 ${
                          isOpen
                            ? 'bg-orange-50 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 rotate-180'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <ChevronDown className="w-4 h-4" />
                      </div>
                    </button>

                    {isOpen && (
                      <div className="px-4 pb-4 pt-1 border-t border-slate-100 dark:border-slate-800/90 bg-slate-50/70 dark:bg-slate-900/40 space-y-3.5">
                        <div>
                          <div className="text-[11px] font-extrabold uppercase tracking-wider text-orange-600 dark:text-orange-400 mb-1">
                            À quoi sert cette application ?
                          </div>
                          <p className="text-xs sm:text-[13px] leading-relaxed text-slate-700 dark:text-slate-200">
                            {app.summary}
                          </p>
                        </div>

                        <div>
                          <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                            Ce que vous pouvez faire
                          </div>
                          <ul className="space-y-1.5">
                            {app.highlights.map((point, idx) => (
                              <li
                                key={idx}
                                className="flex items-start gap-2 text-xs sm:text-[13px] text-slate-700 dark:text-slate-300 leading-snug"
                              >
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                                <span>{point}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div className="pt-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleLaunchApp(app.launchDetail)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-orange-600 dark:hover:bg-orange-500 text-white text-xs font-bold transition-colors cursor-pointer"
                          >
                            <span>Ouvrir {app.name}</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
