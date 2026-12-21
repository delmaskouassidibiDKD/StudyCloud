import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Bot,
  Briefcase,
  Building2,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  FolderOpen,
  FolderTree,
  HelpCircle,
  KeyRound,
  LayoutDashboard,
  Megaphone,
  Moon,
  Printer,
  Settings,
  Shield,
  Sparkles,
  Sun,
  UserCheck,
  Users,
} from 'lucide-react';
import type { StudyHrSection } from './types';

interface StudyHrGuideViewProps {
  organizationName: string;
  onNavigate: (section: StudyHrSection) => void;
}

type GuideTab = 'overview' | 'menus' | 'portal' | 'buttons' | 'examples';

export const StudyHrGuideView: React.FC<StudyHrGuideViewProps> = ({ organizationName, onNavigate }) => {
  const [tab, setTab] = useState<GuideTab>('overview');

  const tabs: Array<{ id: GuideTab; label: string }> = [
    { id: 'overview', label: 'Vue d’ensemble' },
    { id: 'menus', label: 'Tous les menus' },
    { id: 'portal', label: 'Portail Employé' },
    { id: 'buttons', label: 'Boutons & Icônes' },
    { id: 'examples', label: 'Exemples pas à pas' },
  ];

  const menuCards: Array<{
    section: StudyHrSection;
    title: string;
    icon: React.ReactNode;
    desc: string;
    tips: string[];
  }> = [
    {
      section: 'dashboard',
      title: 'Tableau de bord',
      icon: <LayoutDashboard className="h-5 w-5 text-indigo-500" />,
      desc: 'Vue synthétique en temps réel des effectifs, des pointages du jour, des retards et des demandes en attente.',
      tips: ['Consultez qui a pointé dès l’ouverture', 'Accédez en un clic aux validations urgentes'],
    },
    {
      section: 'sections',
      title: 'Sections & Catégories',
      icon: <FolderTree className="h-5 w-5 text-violet-500" />,
      desc: 'Organisez librement votre entreprise en sections et sous-sections (ex. Maintenance → Mécaniciens, Électriciens ; Stagiaires).',
      tips: ['Cliquez sur une section pour voir ses membres, salaires et heures', 'Ouvrez la fiche complète imprimable de chaque collaborateur'],
    },
    {
      section: 'employees',
      title: 'Employés & Stagiaires',
      icon: <Users className="h-5 w-5 text-blue-500" />,
      desc: 'Enregistrez chaque employé ou stagiaire, générez son code personnel unique, bloquez ou révoquez son accès à tout moment.',
      tips: ['Un code unique et personnel par personne', 'Import rapide depuis Excel/CSV ou via photo dans l’Assistant IA'],
    },
    {
      section: 'attendance',
      title: 'Présences & Pointage',
      icon: <Clock className="h-5 w-5 text-emerald-500" />,
      desc: 'Configurez vos plages d’arrivée et de départ (1 entrée + 1 sortie par jour) et suivez chaque pointage avec saisie de secours.',
      tips: ['Export Excel/CSV intégré directement dans la barre d’outils', 'Calcul automatique des retards et heures travaillées'],
    },
    {
      section: 'leaves',
      title: 'Congés & Permissions',
      icon: <CalendarClock className="h-5 w-5 text-amber-500" />,
      desc: 'Créez vos propres types de congés, approuvez ou refusez les demandes envoyées depuis le portail employé.',
      tips: ['Contrôle automatique anti-chevauchement', 'Les soldes se mettent à jour dès la validation'],
    },
    {
      section: 'announcements',
      title: 'Annonces & Convocations',
      icon: <Megaphone className="h-5 w-5 text-rose-500" />,
      desc: 'Envoyez des notifications ciblées (salaires prêts, convocations, événements, alertes urgentes) à tous, une section ou une personne.',
      tips: ['Les employés concernés reçoivent immédiatement l’alerte dans leur portail'],
    },
    {
      section: 'documents',
      title: 'Fichiers entreprise',
      icon: <FolderOpen className="h-5 w-5 text-cyan-500" />,
      desc: 'Explorateur de fichiers style Espace Cloud pour archiver contrats, pièces d’identité, attestations et documents internes.',
      tips: ['Vue grille ou liste, filtre par dossier et recherche instantanée'],
    },
    {
      section: 'contracts',
      title: 'Contrats & Avenants',
      icon: <FileText className="h-5 w-5 text-sky-500" />,
      desc: 'Suivez les CDI, CDD, stages et prestations avec historique des versions et alertes d’échéance.',
      tips: ['Créez un avenant en 1 clic sans perdre l’historique du contrat initial'],
    },
    {
      section: 'payroll',
      title: 'Paie & Rémunération',
      icon: <CreditCard className="h-5 w-5 text-emerald-600" />,
      desc: 'Préparez les salaires de base, primes, indemnités, heures supplémentaires et retenues par mois avec verrouillage de période.',
      tips: ['Export Excel/CSV mensuel intégré directement sur l’écran Paie', 'Strictement réservé aux rôles autorisés'],
    },
    {
      section: 'schedules',
      title: 'Calendrier & Horaires',
      icon: <Calendar className="h-5 w-5 text-indigo-500" />,
      desc: 'Planifiez vos réunions, formations, jours fériés et échéances importantes dans un calendrier partagé.',
      tips: ['Synchronisé avec les demandes de congés approuvées'],
    },
    {
      section: 'ai_assistant',
      title: 'Assistant IA Axio',
      icon: <Bot className="h-5 w-5 text-violet-500" />,
      desc: 'Votre copilote intelligent : interrogez les présences en direct, envoyez une photo ou un fichier, tracez des courbes et enregistrez vos données.',
      tips: ['Aucune modification n’est appliquée sans votre clic sur « Accepter et enregistrer »', 'Conversations sauvegardées et supprimables pour libérer votre stockage'],
    },
    {
      section: 'settings_audit',
      title: 'Paramètres & Rôles',
      icon: <Settings className="h-5 w-5 text-slate-500" />,
      desc: 'Configurez la devise, le fuseau horaire, les droits d’accès par membre et consultez le journal d’audit complet.',
      tips: ['Chaque action sensible reste tracée avec date, auteur et détail'],
    },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-8">
      {/* Bannière d'en-tête */}
      <div className="rounded-3xl border border-indigo-200/80 bg-gradient-to-br from-indigo-600 via-indigo-700 to-violet-700 p-6 text-white shadow-lg dark:border-indigo-400/20">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold">
              <BookOpen className="h-3.5 w-3.5" />
              Guide d’utilisation Axio
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              Maîtrisez Axio pour {organizationName}
            </h1>
            <p className="max-w-2xl text-sm text-indigo-100">
              Axio fonctionne avec deux espaces complémentaires : le <strong>Tableau de bord Entreprise</strong> pour piloter votre organisation, et le <strong>Portail Employé / Stagiaire</strong> pour pointer sa présence et suivre ses demandes.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('ai_assistant')}
            className="inline-flex items-center gap-2 rounded-2xl bg-white px-4 py-2.5 text-xs font-extrabold text-indigo-700 shadow-sm hover:bg-indigo-50"
          >
            <Sparkles className="h-4 w-4" />
            Demander à l’Assistant IA
          </button>
        </div>
      </div>

      {/* Onglets */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-2xl px-4 py-2 text-xs font-bold transition ${
              tab === t.id
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:bg-[#0B122A] dark:text-slate-300 dark:hover:bg-white/10'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Contenu par onglet */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0B122A]">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">
              <Building2 className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">1. Espace vierge & sur mesure</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Lorsqu’une entreprise est créée, rien n’est imposé d’avance. Vous créez exactement vos sections, vos types de congés, vos horaires et vos collaborateurs selon votre réalité métier.
            </p>
          </div>
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0B122A]">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300">
              <KeyRound className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">2. Accès Employé sécurisé</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Chaque employé ou stagiaire reçoit un code personnel unique. Il recherche le nom de votre entreprise, saisit son code une seule fois, puis entre directement dans son portail à chaque visite.
            </p>
          </div>
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0B122A]">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-100 text-violet-600 dark:bg-violet-500/20 dark:text-violet-300">
              <Bot className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">3. Pilotage assisté par IA</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              L’Assistant IA lit vos photos, listes Excel ou PDF, répond en direct sur les pointages du jour, trace des courbes et prépare vos enregistrements sur tous les menus avec votre validation.
            </p>
          </div>
        </div>
      )}

      {tab === 'menus' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {menuCards.map((card) => (
            <div
              key={card.section}
              className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 dark:border-white/10 dark:bg-[#0B122A] dark:hover:border-indigo-400/40"
            >
              <div>
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-slate-100 dark:bg-white/[0.06]">
                    {card.icon}
                  </div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{card.title}</h3>
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{card.desc}</p>
                <ul className="mt-3 space-y-1">
                  {card.tips.map((tip, i) => (
                    <li key={i} className="flex items-start gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      <span>{tip}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(card.section)}
                className="mt-4 inline-flex items-center gap-1.5 self-start rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25"
              >
                Ouvrir ce menu <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'portal' && (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm space-y-4 dark:border-white/10 dark:bg-[#0B122A]">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                Comment un employé ou stagiaire rejoint {organizationName}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Processus sécurisé en 3 étapes avec liaison unique et révocation immédiate possible
              </p>
            </div>
          </div>
          <ol className="space-y-3 text-xs text-slate-700 dark:text-slate-200">
            <li className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-white/[0.03]">
              <strong>Étape 1 — Créez sa fiche dans « Employés & Stagiaires » :</strong> cochez la génération du code personnel (ou cliquez sur « Code accès » sur sa ligne). Chaque code est unique et valable pour une seule personne.
            </li>
            <li className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-white/[0.03]">
              <strong>Étape 2 — Connexion par l’employé :</strong> depuis Axio, l’employé clique sur « Rejoindre mon entreprise », recherche le nom <em>{organizationName}</em> et saisit son code personnel. Son compte est alors relié à son dossier.
            </li>
            <li className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-white/[0.03]">
              <strong>Étape 3 — Usage quotidien :</strong> il pointe son entrée et sa sortie sur les plages configurées, lit les annonces et convocations, demande un congé, consulte son contrat et ses fichiers. Vous voyez tout instantanément dans votre tableau de bord.
            </li>
          </ol>
        </div>
      )}

      {tab === 'buttons' && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[
            { icon: <Sun className="h-4 w-4 text-amber-500" />, title: 'Mode Clair / Sombre', desc: 'Bascule instantanément l’affichage entre thème clair et thème sombre, synchronisé avec votre compte.' },
            { icon: <HelpCircle className="h-4 w-4 text-indigo-500" />, title: 'Bouton Guide (?)', desc: 'Ouvre à tout moment ce guide interactif avec accès direct vers chaque écran.' },
            { icon: <Printer className="h-4 w-4 text-emerald-500" />, title: 'Imprimer / Tirer une fiche', desc: 'Dans Sections ou Employés, imprimez ou enregistrez en PDF la fiche individuelle complète (poste, contrat, salaire, pointages).' },
            { icon: <Shield className="h-4 w-4 text-rose-500" />, title: 'Bloquer / Révoquer un accès', desc: 'Dans Employés, bloquez ou révoquez instantanément l’accès d’un collaborateur sans perdre son historique.' },
            { icon: <Briefcase className="h-4 w-4 text-cyan-500" />, title: 'Changer ou créer une entreprise', desc: 'Accessible depuis le menu profil en haut à droite ou la barre latérale sans bloquer votre ouverture directe.' },
            { icon: <Moon className="h-4 w-4 text-violet-500" />, title: 'Menu Profil en haut à droite', desc: 'Affiche votre photo de profil, votre rôle, vos paramètres et l’accès rapide au changement de thème ou d’entreprise.' },
          ].map((item, i) => (
            <div
              key={i}
              className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0B122A]"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 dark:bg-white/[0.06]">
                {item.icon}
              </div>
              <div>
                <div className="text-xs font-extrabold text-slate-900 dark:text-white">{item.title}</div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'examples' && (
        <div className="space-y-3">
          {[
            {
              title: 'Structurer une entreprise industrielle en 2 minutes',
              steps: 'Allez dans « Sections & Catégories » (ou demandez directement à l’Assistant IA) : créez la section « Maintenance », puis ajoutez les sous-sections « Mécaniciens » et « Électriciens », ainsi qu’une section « Stagiaires ». Affectez ensuite chaque personne.',
              target: 'sections' as StudyHrSection,
            },
            {
              title: 'Inscrire 10 employés à partir d’une photo ou d’un fichier Excel',
              steps: 'Ouvrez « Assistant IA », cliquez sur le trombone pour joindre votre photo ou fichier Excel, et écrivez : « Enregistre tous ces employés dans leurs sections respectives ». Vérifiez la carte de confirmation puis cliquez sur « Accepter et enregistrer ».',
              target: 'ai_assistant' as StudyHrSection,
            },
            {
              title: 'Prévenir toute l’entreprise que les salaires sont prêts',
              steps: 'Ouvrez « Annonces & Convocations », choisissez le type « Salaires / Primes », ciblez « Toute l’entreprise » et publiez. Tous les employés connectés reçoivent immédiatement la notification.',
              target: 'announcements' as StudyHrSection,
            },
          ].map((ex, i) => (
            <div
              key={i}
              className="flex flex-col justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center dark:border-white/10 dark:bg-[#0B122A]"
            >
              <div className="space-y-1">
                <div className="text-sm font-extrabold text-slate-900 dark:text-white">{ex.title}</div>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{ex.steps}</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(ex.target)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700"
              >
                Essayer <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
