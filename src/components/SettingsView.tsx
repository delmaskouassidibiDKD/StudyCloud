import React, { useState, useEffect } from 'react';
import { User, Share2, Crown, Settings as SettingsIcon, GraduationCap, Mail, Bell, Headphones, MessageCircle, Users, AlertTriangle, X, BookOpen, Youtube, LogOut, Camera, Briefcase, Building2, Scale, Layers } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getLegalPortalUrl } from '../services/api';
import studentLogo from '../assets/student-logo.jpg';
import proLogo from '../assets/pro-logo.jpg';
import { useBackHandler } from '../services/backNavigation';
import { isWallpaperAvatarPollution } from '../utils/wallpaperHelper';

const PromotionView = React.lazy(() => import('./PromotionView').then((m) => ({ default: m.PromotionView })));
const SettingsPricingView = React.lazy(() => import('./SettingsPricingView').then((m) => ({ default: m.SettingsPricingView })));
const UserSettingsView = React.lazy(() => import('./UserSettingsView').then((m) => ({ default: m.UserSettingsView })));
const AppsGuideView = React.lazy(() => import('./AppsGuideView').then((m) => ({ default: m.AppsGuideView })));

const SettingsSubViewFallback: React.FC = () => (
  <div className="w-full h-full min-h-[60vh] flex items-center justify-center">
    <div className="w-9 h-9 border-4 border-orange-500 border-t-transparent rounded-full animate-spin" />
  </div>
);

interface SettingsViewProps {
  isActive?: boolean;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ isActive = true }) => {
  const { user, logout } = useAuth();
  const [activeSubView, setActiveSubView] = useState<'none' | 'promotion' | 'pricing' | 'user-settings' | 'apps-guide'>(() => {
    try {
      const saved = localStorage.getItem('studycloud_settings_subview') || localStorage.getItem('studycloud_open_subview');
      if (saved === 'notifications') {
        localStorage.removeItem('studycloud_settings_subview');
        localStorage.removeItem('studycloud_open_subview');
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('studycloud_open_notifications', { detail: { section: 'all' } }));
        }, 0);
        return 'none';
      }
      if (saved === 'service' || saved === 'app-monetization-admin') {
        localStorage.removeItem('studycloud_settings_subview');
        localStorage.removeItem('studycloud_open_subview');
        return 'none';
      }
      if (saved && ['promotion', 'pricing', 'user-settings', 'apps-guide'].includes(saved)) {
        return saved as any;
      }
    } catch {}
    return 'none';
  });

  useEffect(() => {
    try {
      if (activeSubView && activeSubView !== 'none') {
        localStorage.setItem('studycloud_settings_subview', activeSubView);
      } else {
        localStorage.removeItem('studycloud_settings_subview');
        localStorage.removeItem('studycloud_open_subview');
      }
    } catch {}
  }, [activeSubView]);
  const [showContactMenu, setShowContactMenu] = useState(false);

  // Gestion du bouton matériel / virtuel retour d'Android
  useBackHandler(isActive && activeSubView !== 'none', () => setActiveSubView('none'), 'settings-subview');
  useBackHandler(isActive && showContactMenu, () => setShowContactMenu(false), 'settings-contact-menu');

  if (activeSubView === 'promotion') {
    return (
      <React.Suspense fallback={<SettingsSubViewFallback />}>
        <PromotionView onBack={() => setActiveSubView('none')} />
      </React.Suspense>
    );
  }

  if (activeSubView === 'pricing') {
    return (
      <React.Suspense fallback={<SettingsSubViewFallback />}>
        <SettingsPricingView onBack={() => setActiveSubView('none')} onSelectPlan={(plan) => alert(`Plan ${plan} sélectionné`)} />
      </React.Suspense>
    );
  }

  if (activeSubView === 'user-settings') {
    return (
      <React.Suspense fallback={<SettingsSubViewFallback />}>
        <UserSettingsView onBack={() => setActiveSubView('none')} />
      </React.Suspense>
    );
  }

  if (activeSubView === 'apps-guide') {
    return (
      <React.Suspense fallback={<SettingsSubViewFallback />}>
        <AppsGuideView onBack={() => setActiveSubView('none')} />
      </React.Suspense>
    );
  }

  const handleJoinGroup = () => {
    setShowContactMenu(false);
    window.open('https://chat.whatsapp.com/IPOnCB9rJhn7JECrNY20Ea', '_blank');
  };

  const handleOpenReport = () => {
    setShowContactMenu(false);
    window.dispatchEvent(
      new CustomEvent('studycloud_open_notifications', {
        detail: { section: 'problem_report' },
      })
    );
  };

  const handleLogout = () => {
    if (window.confirm("Êtes-vous sûr de vouloir vous déconnecter de votre compte StudyCloud ?")) {
      logout();
    }
  };

  const userName = user?.name || localStorage.getItem('unifolder_user_name') || 'Alexandre Kouassi';
  const userSchool = user?.school || localStorage.getItem('unifolder_user_school') || 'CME';
  const userFiliere = user?.filiere || localStorage.getItem('unifolder_user_filiere') || 'Électrotechniques';
  const userEmail = user?.email || localStorage.getItem('unifolder_user_email') || 'delmaskouassidibi@gmail.com';

  // Récupérer uniquement la vraie photo de profil de la base de données (jamais le fond d'écran)
  const rawDbAvatar = user?.avatar_url && !isWallpaperAvatarPollution(user.avatar_url) ? user.avatar_url : '';
  const lsAvatarRaw = localStorage.getItem('unifolder_user_avatar') || '';
  const safeLsAvatar = !isWallpaperAvatarPollution(lsAvatarRaw) ? lsAvatarRaw : '';
  if (lsAvatarRaw && !safeLsAvatar) {
    try { localStorage.removeItem('unifolder_user_avatar'); } catch {}
  }
  const userAvatar = rawDbAvatar || safeLsAvatar || '';

  // Détection du statut étudiant ou profil standard / professionnel
  const isStudent = user?.is_student === 1 || 
                    (user?.is_student !== 0 && localStorage.getItem('unifolder_is_student') === 'true') ||
                    (user?.school && user.school !== 'Particulier / Professionnel' && user.school !== 'Professionnel / Particulier' && user.school !== user.filiere && user.level !== 'Professionnel');

  // Domaine ou profession nettoyé pour éviter tout doublon
  const domainName = user?.profession || 
                     localStorage.getItem('unifolder_user_profession') || 
                     (userFiliere && userFiliere !== 'Particulier / Professionnel' && userFiliere !== 'Professionnel / Particulier' && userFiliere !== 'Général' ? userFiliere : '') ||
                     (userSchool && userSchool !== 'Particulier / Professionnel' && userSchool !== 'Professionnel / Particulier' ? userSchool : '');

  // Choix du logo/avatar adapté : si l'utilisateur n'a pas mis de photo personnelle en BDD, afficher le logo générique
  const isCustomUploaded = Boolean(userAvatar && !userAvatar.startsWith('data:image/svg+xml'));
  const genericAvatar = !isStudent ? proLogo : studentLogo;
  const displayAvatar = isCustomUploaded ? userAvatar : genericAvatar;

  return (
    <div className="w-full shrink-0 flex flex-col justify-start md:justify-center items-center px-3.5 sm:px-6 md:px-8 lg:px-12 pt-[calc(1rem+env(safe-area-inset-top,0px))] md:py-8 pb-6 md:pb-10 relative">
      <div className="w-full max-w-5xl lg:max-w-6xl md:my-auto grid grid-cols-1 md:grid-cols-12 gap-4 md:gap-6 lg:gap-8 items-stretch">
        {/* Colonne GAUCHE : Profil utilisateur (md: 5 cols) */}
        <div className="md:col-span-5 w-full flex flex-col">
          <div className="w-full h-full bg-white/90 dark:bg-stone-900/90 backdrop-blur-md border-2 md:border-3 border-stone-800 dark:border-stone-700 rounded-2xl md:rounded-3xl p-4 sm:p-7 md:p-9 shadow-[4px_4px_0px_0px_#1c1917] md:shadow-[6px_6px_0px_0px_#1c1917] dark:shadow-none flex flex-col items-center justify-center text-center space-y-2.5 sm:space-y-4 transition-all">
            {/* Profile Photo Circle */}
            <div 
              onClick={() => setActiveSubView('user-settings')}
              title="Cliquer pour changer le logo ou modifier le profil"
              className="w-20 h-20 sm:w-32 sm:h-32 md:w-36 md:h-36 lg:w-40 lg:h-40 rounded-full bg-white border-3 border-stone-800 flex items-center justify-center text-orange-600 shadow-[3px_3px_0px_0px_#1c1917] sm:shadow-[4px_4px_0px_0px_#1c1917] overflow-hidden my-0.5 sm:my-1 transition-all hover:scale-105 cursor-pointer relative group shrink-0"
            >
              {displayAvatar ? (
                <img
                  src={displayAvatar}
                  alt={userName}
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    const imgEl = e.currentTarget;
                    if (imgEl.src !== genericAvatar) {
                      imgEl.src = genericAvatar;
                    }
                  }}
                />
              ) : (
                <User className="w-10 h-10 sm:w-14 sm:h-14 md:w-18 md:h-18" />
              )}
              <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white">
                <Camera className="w-5 h-5 sm:w-6 sm:h-6 md:w-7 md:h-7 drop-shadow" />
                <span className="text-[11px] font-extrabold mt-1">Modifier</span>
              </div>
            </div>

            {/* User Name & Profile Info */}
            <div className="space-y-1.5 sm:space-y-2 w-full">
              <h2 className="text-xl sm:text-3xl md:text-3xl lg:text-4xl font-black text-stone-900 dark:text-white tracking-tight truncate">{userName}</h2>
              
              {/* Email */}
              <div className="flex items-center justify-center gap-1.5 sm:gap-2 text-stone-600 dark:text-stone-300 text-xs sm:text-sm md:text-base font-medium">
                <Mail className="w-3.5 h-3.5 sm:w-4 sm:h-4 md:w-4.5 md:h-4.5 text-orange-600 shrink-0" />
                <span className="truncate">{userEmail}</span>
              </div>

              {/* Profil Étudiant vs Profil Standard / Professionnel */}
              <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 pt-0.5 sm:pt-1">
                {isStudent ? (
                  <>
                    {userSchool && (
                      <div className="flex items-center justify-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl bg-orange-500/10 text-orange-700 dark:text-orange-400 font-bold text-[11px] sm:text-sm border border-orange-500/20">
                        <Building2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-orange-600 shrink-0" />
                        <span className="truncate">{userSchool}</span>
                      </div>
                    )}
                    {userFiliere && userFiliere !== userSchool && (
                      <div className="flex items-center justify-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-800 dark:text-stone-200 font-bold text-[11px] sm:text-sm border border-stone-300 dark:border-stone-700">
                        <GraduationCap className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-orange-600 shrink-0" />
                        <span className="truncate">{userFiliere}</span>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl bg-orange-500/10 text-orange-700 dark:text-orange-400 font-bold text-[11px] sm:text-sm border border-orange-500/20">
                      <Briefcase className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-orange-600 shrink-0" />
                      <span className="truncate">{domainName || "Professionnel indépendant"}</span>
                    </div>
                    <div className="flex items-center justify-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400 text-[11px] sm:text-xs font-medium border border-stone-300 dark:border-stone-700">
                      <Building2 className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                      <span>Profil Professionnel</span>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Colonne DROITE : Boutons d'action (2 colonnes dès le format téléphone pour un accès compact sans long défilement) */}
        <div className="md:col-span-7 w-full flex flex-col justify-center">
          <div className="w-full grid grid-cols-2 gap-2.5 sm:gap-3.5 md:gap-4">
            {/* 1. Paramètres du compte (placé en tête pour accès immédiat sur téléphone) */}
            <button 
              onClick={() => setActiveSubView('user-settings')}
              className="w-full min-h-[54px] sm:min-h-[64px] md:min-h-[70px] flex items-center justify-start gap-2 sm:gap-3.5 bg-[#FDFBF7] dark:bg-stone-900/90 hover:bg-stone-100 dark:hover:bg-stone-800 border-2 md:border-3 border-stone-800 dark:border-stone-700 rounded-xl sm:rounded-2xl py-2.5 sm:py-3.5 md:py-4 px-2.5 sm:px-5 text-left text-stone-900 dark:text-white font-extrabold text-[11.5px] sm:text-sm md:text-base leading-tight shadow-[3px_3px_0px_0px_#1c1917] sm:shadow-[4px_4px_0px_0px_#1c1917] dark:shadow-none transition-all cursor-pointer active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_#1c1917]"
            >
              <div className="w-8 h-8 sm:w-10 sm:h-10 md:w-11 md:h-11 rounded-lg sm:rounded-xl bg-stone-500/10 flex items-center justify-center shrink-0">
                <SettingsIcon className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 text-stone-700 dark:text-stone-300" />
              </div>
              <span className="line-clamp-2">Paramètres</span>
            </button>

            {/* 2. Abonnement */}
            <button 
              onClick={() => setActiveSubView('pricing')}
              className="w-full min-h-[54px] sm:min-h-[64px] md:min-h-[70px] flex items-center justify-start gap-2 sm:gap-3.5 bg-[#FDFBF7] dark:bg-stone-900/90 hover:bg-amber-50 dark:hover:bg-amber-950/30 border-2 md:border-3 border-stone-800 dark:border-stone-700 rounded-xl sm:rounded-2xl py-2.5 sm:py-3.5 md:py-4 px-2.5 sm:px-5 text-left text-stone-900 dark:text-white font-extrabold text-[11.5px] sm:text-sm md:text-base leading-tight shadow-[3px_3px_0px_0px_#1c1917] sm:shadow-[4px_4px_0px_0px_#1c1917] dark:shadow-none transition-all cursor-pointer active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_#1c1917]"
            >
              <div className="w-8 h-8 sm:w-10 sm:h-10 md:w-11 md:h-11 rounded-lg sm:rounded-xl bg-amber-500/10 flex items-center justify-center shrink-0">
                <Crown className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 text-amber-600" />
              </div>
              <span className="line-clamp-2">Abonnement</span>
            </button>

            {/* 3. Notifications — ouvre directement le Centre Notifications unifié */}
            <button 
              onClick={() => {
                window.dispatchEvent(
                  new CustomEvent('studycloud_open_notifications', { detail: { section: 'all' } })
                );
              }}
              className="w-full min-h-[54px] sm:min-h-[64px] md:min-h-[70px] flex items-center justify-start gap-2 sm:gap-3.5 bg-[#FDFBF7] dark:bg-stone-900/90 hover:bg-orange-50 dark:hover:bg-orange-950/30 border-2 md:border-3 border-stone-800 dark:border-stone-700 rounded-xl sm:rounded-2xl py-2.5 sm:py-3.5 md:py-4 px-2.5 sm:px-5 text-left text-stone-900 dark:text-white font-extrabold text-[11.5px] sm:text-sm md:text-base leading-tight shadow-[3px_3px_0px_0px_#1c1917] sm:shadow-[4px_4px_0px_0px_#1c1917] dark:shadow-none transition-all cursor-pointer active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_#1c1917]"
            >
              <div className="w-8 h-8 sm:w-10 sm:h-10 md:w-11 md:h-11 rounded-lg sm:rounded-xl bg-orange-500/10 flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 text-orange-600" />
              </div>
              <span className="line-clamp-2">Notifications</span>
            </button>

            {/* 4. Partager StudyCloud */}
            <button 
              onClick={() => setActiveSubView('promotion')}
              className="w-full min-h-[54px] sm:min-h-[64px] md:min-h-[70px] flex items-center justify-start gap-2 sm:gap-3.5 bg-[#FDFBF7] dark:bg-stone-900/90 hover:bg-orange-50 dark:hover:bg-orange-950/30 border-2 md:border-3 border-stone-800 dark:border-stone-700 rounded-xl sm:rounded-2xl py-2.5 sm:py-3.5 md:py-4 px-2.5 sm:px-5 text-left text-stone-900 dark:text-white font-extrabold text-[11.5px] sm:text-sm md:text-base leading-tight shadow-[3px_3px_0px_0px_#1c1917] sm:shadow-[4px_4px_0px_0px_#1c1917] dark:shadow-none transition-all cursor-pointer active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_#1c1917]"
            >
              <div className="w-8 h-8 sm:w-10 sm:h-10 md:w-11 md:h-11 rounded-lg sm:rounded-xl bg-orange-500/10 flex items-center justify-center shrink-0">
                <Share2 className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 text-orange-600" />
              </div>
              <span className="line-clamp-2">Partager StudyCloud</span>
            </button>

            {/* 5. Tutoriels YouTube */}
            <a 
              href="https://www.youtube.com"
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[54px] sm:min-h-[64px] md:min-h-[70px] flex items-center justify-start gap-2 sm:gap-3.5 bg-[#FDFBF7] dark:bg-stone-900/90 hover:bg-red-50 dark:hover:bg-red-950/30 border-2 md:border-3 border-stone-800 dark:border-stone-700 rounded-xl sm:rounded-2xl py-2.5 sm:py-3.5 md:py-4 px-2.5 sm:px-5 text-left text-stone-900 dark:text-white font-extrabold text-[11.5px] sm:text-sm md:text-base leading-tight shadow-[3px_3px_0px_0px_#1c1917] sm:shadow-[4px_4px_0px_0px_#1c1917] dark:shadow-none transition-all active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_#1c1917]"
            >
              <div className="w-8 h-8 sm:w-10 sm:h-10 md:w-11 md:h-11 rounded-lg sm:rounded-xl bg-red-500/10 flex items-center justify-center shrink-0">
                <Youtube className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 text-red-600" />
              </div>
              <span className="line-clamp-2">Tutoriels YouTube</span>
            </a>

            {/* 6. Guide complet : Comprendre les applications */}
            <button
              type="button"
              onClick={() => setActiveSubView('apps-guide')}
              className="w-full min-h-[54px] sm:min-h-[64px] md:min-h-[70px] flex items-center justify-start gap-2 sm:gap-3.5 bg-[#FDFBF7] dark:bg-stone-900/90 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 border-2 md:border-3 border-stone-800 dark:border-stone-700 rounded-xl sm:rounded-2xl py-2.5 sm:py-3.5 md:py-4 px-2.5 sm:px-5 text-left text-stone-900 dark:text-white font-extrabold text-[11.5px] sm:text-sm md:text-base leading-tight shadow-[3px_3px_0px_0px_#1c1917] sm:shadow-[4px_4px_0px_0px_#1c1917] dark:shadow-none transition-all cursor-pointer active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_#1c1917]"
            >
              <div className="w-8 h-8 sm:w-10 sm:h-10 md:w-11 md:h-11 rounded-lg sm:rounded-xl bg-indigo-500/15 flex items-center justify-center shrink-0">
                <Layers className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 text-indigo-600 dark:text-indigo-400" />
              </div>
              <span className="line-clamp-2">Guide des applications</span>
            </button>

            {/* 7. Service client officiel */}
            <a 
              href="https://t.me/+QtRhdlTsMHxjODk0"
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[54px] sm:min-h-[64px] md:min-h-[70px] flex items-center justify-start gap-2 sm:gap-3.5 bg-[#FDFBF7] dark:bg-stone-900/90 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 border-2 md:border-3 border-stone-800 dark:border-stone-700 rounded-xl sm:rounded-2xl py-2.5 sm:py-3.5 md:py-4 px-2.5 sm:px-5 text-left text-stone-900 dark:text-white font-extrabold text-[11.5px] sm:text-sm md:text-base leading-tight shadow-[3px_3px_0px_0px_#1c1917] sm:shadow-[4px_4px_0px_0px_#1c1917] dark:shadow-none transition-all active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_#1c1917]"
            >
              <div className="w-8 h-8 sm:w-10 sm:h-10 md:w-11 md:h-11 rounded-lg sm:rounded-xl bg-emerald-500/10 flex items-center justify-center shrink-0">
                <Headphones className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 text-emerald-600" />
              </div>
              <span className="line-clamp-2">Service client</span>
            </a>

            {/* 8. Nous contacter / signaler un problème */}
            <button 
              onClick={() => setShowContactMenu(!showContactMenu)}
              className="w-full min-h-[54px] sm:min-h-[64px] md:min-h-[70px] flex items-center justify-start gap-2 sm:gap-3.5 bg-[#FDFBF7] dark:bg-stone-900/90 hover:bg-blue-50 dark:hover:bg-blue-950/30 border-2 md:border-3 border-stone-800 dark:border-stone-700 rounded-xl sm:rounded-2xl py-2.5 sm:py-3.5 md:py-4 px-2.5 sm:px-5 text-left text-stone-900 dark:text-white font-extrabold text-[11.5px] sm:text-sm md:text-base leading-tight shadow-[3px_3px_0px_0px_#1c1917] sm:shadow-[4px_4px_0px_0px_#1c1917] dark:shadow-none transition-all cursor-pointer active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_#1c1917]"
            >
              <div className="w-8 h-8 sm:w-10 sm:h-10 md:w-11 md:h-11 rounded-lg sm:rounded-xl bg-blue-500/10 flex items-center justify-center shrink-0">
                <MessageCircle className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 text-blue-600" />
              </div>
              <span className="line-clamp-2">Aide &amp; Problème</span>
            </button>

            {/* 9. Conditions d'utilisation & Confidentialité */}
            <a
              href={getLegalPortalUrl('cgu')}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[54px] sm:min-h-[64px] md:min-h-[70px] flex items-center justify-start gap-2 sm:gap-3.5 bg-[#FDFBF7] dark:bg-stone-900/90 hover:bg-amber-50 dark:hover:bg-amber-950/30 border-2 md:border-3 border-stone-800 dark:border-stone-700 rounded-xl sm:rounded-2xl py-2.5 sm:py-3.5 md:py-4 px-2.5 sm:px-5 text-left text-stone-900 dark:text-white font-extrabold text-[11.5px] sm:text-sm md:text-base leading-tight shadow-[3px_3px_0px_0px_#1c1917] sm:shadow-[4px_4px_0px_0px_#1c1917] dark:shadow-none transition-all cursor-pointer active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_#1c1917]"
            >
              <div className="w-8 h-8 sm:w-10 sm:h-10 md:w-11 md:h-11 rounded-lg sm:rounded-xl bg-amber-600/10 flex items-center justify-center shrink-0">
                <Scale className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 text-amber-700" />
              </div>
              <span className="line-clamp-2">CGU &amp; Confidentialité</span>
            </a>

            {/* 10. Bouton de déconnexion direct */}
            <button 
              onClick={handleLogout}
              className="w-full min-h-[54px] sm:min-h-[64px] md:min-h-[70px] flex items-center justify-start gap-2 sm:gap-3.5 bg-red-50 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-900/40 border-2 md:border-3 border-stone-800 dark:border-red-900/60 rounded-xl sm:rounded-2xl py-2.5 sm:py-3.5 md:py-4 px-2.5 sm:px-5 text-left text-red-700 dark:text-red-400 font-extrabold text-[11.5px] sm:text-sm md:text-base leading-tight shadow-[3px_3px_0px_0px_#1c1917] sm:shadow-[4px_4px_0px_0px_#1c1917] dark:shadow-none transition-all cursor-pointer active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_#1c1917]"
            >
              <div className="w-8 h-8 sm:w-10 sm:h-10 md:w-11 md:h-11 rounded-lg sm:rounded-xl bg-red-500/15 flex items-center justify-center shrink-0">
                <LogOut className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 text-red-600 dark:text-red-400" />
              </div>
              <span className="line-clamp-2">Se déconnecter</span>
            </button>
          </div>
        </div>
      </div>

      {/* Espaceur garanti au-dessus de la barre de navigation mobile pour que le dernier bouton sorte toujours totalement */}
      <div className="w-full h-[calc(7rem+env(safe-area-inset-bottom,0px))] shrink-0 md:hidden" aria-hidden="true" />

      {/* Popup Menu for Contact / Report */}
      {showContactMenu && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-[#FDFBF7] border-3 border-stone-800 rounded-2xl md:rounded-3xl p-5 md:p-8 w-full max-w-xs md:max-w-md shadow-[6px_6px_0px_0px_#1c1917] space-y-3 md:space-y-5 relative text-left">
            <div className="flex items-center justify-between pb-2 md:pb-4 border-b-2 border-stone-200">
              <h3 className="font-extrabold text-sm md:text-lg text-stone-900">Aide & Support</h3>
              <button
                onClick={() => setShowContactMenu(false)}
                className="p-1 md:p-1.5 hover:bg-stone-200 rounded-lg text-stone-700 border border-stone-800 bg-white"
              >
                <X className="w-4 h-4 md:w-5 md:h-5" />
              </button>
            </div>
            <div className="space-y-2.5 md:space-y-3.5 pt-1 md:pt-2">
              <button
                onClick={handleJoinGroup}
                className="w-full flex items-center gap-3 md:gap-4 p-3 md:p-4 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 font-bold text-xs md:text-sm rounded-xl md:rounded-2xl border-2 border-stone-800 shadow-[2px_2px_0px_0px_#1c1917] transition-all active:translate-x-0.5 active:translate-y-0.5"
              >
                <Users className="w-4 h-4 md:w-5 md:h-5 text-emerald-700 shrink-0" />
                <span>Rejoindre le groupe</span>
              </button>
              <button
                onClick={handleOpenReport}
                className="w-full flex items-center gap-3 md:gap-4 p-3 md:p-4 bg-orange-50 hover:bg-orange-100 text-orange-900 font-bold text-xs md:text-sm rounded-xl md:rounded-2xl border-2 border-stone-800 shadow-[2px_2px_0px_0px_#1c1917] transition-all active:translate-x-0.5 active:translate-y-0.5"
              >
                <AlertTriangle className="w-4 h-4 md:w-5 md:h-5 text-orange-700 shrink-0" />
                <span>Signaler un problème</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

