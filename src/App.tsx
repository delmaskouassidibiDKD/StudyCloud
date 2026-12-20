import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Sidebar } from './components/Sidebar';
import { useViewerExpandLevel } from './utils/viewerExpandManager';
import { FolderCard } from './components/FolderCard';
import { UploadModal } from './components/UploadModal';
import { FolderDetailModal } from './components/FolderDetailModal';
import { QRCodeModal } from './components/QRCodeModal';
import { SmartScrollToTopButton } from './components/SmartScrollToTopButton';
import { CreateShareLinkModal } from './components/CreateShareLinkModal';
import { INITIAL_FOLDERS } from './data/initialData';
import { SharedFolder, NavigationTab } from './types';
import { X, FolderPlus, Upload, ArrowLeft, Download, Share2, ArrowLeftRight, Maximize, Minimize, Dna, Menu, Clock, Mic, Loader2, Smartphone, Folder, FileText, Layers, Pause, Play, CloudOff } from 'lucide-react';
import { FileIconBadge } from './components/FileIconBadge';
import { DnaLogo } from './components/DnaLogo';
import { HeaderMelodyControl } from './components/HeaderMelodyControl';
import { StudyTimerModal, formatTimerDisplay } from './components/StudyTimerModal';
import { StudyCloudAPI, generateCleanShareCode, getWorkerApiUrl, fetchClipTokConversations } from './services/api';
import { ClipTokView, type ClipTokInitialTarget } from './components/ClipTokView';
import { PushNotificationService } from './services/pushNotifications';
import { getFileBlob, storeFileBlob } from './services/localFileStorage';
import { buildSharedLinkFileKey, generateShareFileId, buildShareFileR2Key } from './services/storageUtils';
import { useAuth } from './context/AuthContext';
import { AuthPage } from './components/auth/AuthPage';
import { StorageAlertNotificationModal } from './components/StorageAlertNotificationModal';
import { AppAccessGate } from './components/AppAccessGate';
import { PaystackReturnHandler } from './components/PaystackReturnHandler';
import { BillingAlertBanner } from './components/BillingAlertBanner';
import { ShopBlockedModal } from './components/ShopBlockedModal';
import { HeadsUpNotificationCenter } from './components/HeadsUpNotificationCenter';
import type { NotificationSidebarSection } from './components/NotificationsView';
import { WallpaperSelectorDrawer } from './components/WallpaperSelectorDrawer';
import { UploadQueueWidget } from './components/UploadQueueWidget';
import { IncompatibleFormatModal, IncompatibleAlertInfo } from './components/IncompatibleFormatModal';
import { validateFilesForStrictSafeMenuAsync, validateFilesForMenuAsync, CATEGORY_LABELS, isWhatsAppAudio } from './services/fileTypeValidator';
import { UploadQueue } from './services/uploadQueue';
import { checkAndPerformWallpaperAutoRotation } from './utils/wallpaperHelper';
import { purgeVolatileStorage, safeLocalStorageRemove, sanitizeItemForStorage } from './utils/safeStorage';
import { documentSpeechService, useDocumentSpeech } from './services/documentSpeechService';
import { aiBackgroundManager } from './services/aiBackgroundManager';
import { getLegalPortalUrl } from './services/api';

import { FoldersView } from './components/FoldersView';
import { UploadView } from './components/UploadView';
import { SharedLinksView } from './components/SharedLinksView';
import { SettingsView } from './components/SettingsView';
import { lazyWithRetry, LazyViewErrorBoundary } from './utils/lazyWithRetry';

const SharePortalView = lazyWithRetry(() => import('./components/SharePortalView').then(m => ({ default: m.SharePortalView })), 'SharePortalView');
const LibraryView = lazyWithRetry(() => import('./components/LibraryView').then(m => ({ default: m.LibraryView })), 'LibraryView');
const AiSubscriptionsView = lazyWithRetry(() => import('./components/AiSubscriptionsView').then(m => ({ default: m.AiSubscriptionsView })), 'AiSubscriptionsView');
const StorageMenuView = lazyWithRetry(() => import('./components/StorageMenuView').then(m => ({ default: m.StorageMenuView })), 'StorageMenuView');
const MySubscriptionsView = lazyWithRetry(() => import('./components/MySubscriptionsView').then(m => ({ default: m.MySubscriptionsView })), 'MySubscriptionsView');
const PublishFileView = lazyWithRetry(() => import('./components/PublishFileView').then(m => ({ default: m.PublishFileView })), 'PublishFileView');
const LeftMenu = lazyWithRetry(() => import('./components/LeftMenu').then(m => ({ default: m.LeftMenu })), 'LeftMenu');
const CenterMenu = lazyWithRetry(() => import('./components/CenterMenu').then(m => ({ default: m.CenterMenu })), 'CenterMenu');
const RightMenu = lazyWithRetry(() => import('./components/RightMenu').then(m => ({ default: m.RightMenu })), 'RightMenu');
const OnboardingPage = lazyWithRetry(() => import('./components/auth/OnboardingPage').then(m => ({ default: m.OnboardingPage })), 'OnboardingPage');
const GoogleSecuritySetupPage = lazyWithRetry(() => import('./components/auth/GoogleSecuritySetupPage').then(m => ({ default: m.GoogleSecuritySetupPage })), 'GoogleSecuritySetupPage');
const NotificationsView = lazyWithRetry(() => import('./components/NotificationsView').then(m => ({ default: m.NotificationsView })), 'NotificationsView');
const TeacherClassesView = lazyWithRetry(() => import('./components/teacher/TeacherClassesView').then(m => ({ default: m.TeacherClassesView })), 'TeacherClassesView');
const SchoolDropPortalView = lazyWithRetry(() => import('./components/teacher/schools/SchoolDropPortalView').then(m => ({ default: m.SchoolDropPortalView })), 'SchoolDropPortalView');

const AppViewFallback: React.FC = () => (
  <div className="w-full h-full min-h-[60vh] flex items-center justify-center bg-[#FDFBF7] dark:bg-[#0b0f19]">
    <div className="w-9 h-9 border-4 border-orange-500 border-t-transparent rounded-full animate-spin" />
  </div>
);

// Nettoyage immédiat au chargement de l'application pour libérer l'espace des appareils saturés
if (typeof window !== 'undefined') {
  purgeVolatileStorage();
}
import { sanitizeFoldersForStorage } from './utils/sanitizeFolders';
export { sanitizeFoldersForStorage } from './utils/sanitizeFolders';
import { invalidateCloudQueries } from './services/queryClient';
import { CloudDataStore } from './services/cloudDataStore';
import { backNavigation, useBackHandler } from './services/backNavigation';
import { useStagingShareFiles } from './hooks/useCloudQueries';

export default function App() {
  const viewerExpandLevel = useViewerExpandLevel();
  const { user, isAuthenticated, isLoading: authLoading, needsOnboarding, needsSecuritySetup, loginWithToken } = useAuth();

  // Redirection transparente vers le Worker dédié dkd-legal si l'URL vise /terms, /privacy ou /legal
  useEffect(() => {
    try {
      const pathname = window.location.pathname.toLowerCase();
      const params = new URLSearchParams(window.location.search);
      const legalParam = params.get('legal');
      if (legalParam === 'privacy' || pathname === '/privacy' || pathname === '/confidentialite') {
        window.location.replace(getLegalPortalUrl('privacy'));
      } else if (legalParam === 'mentions' || pathname === '/legal' || pathname === '/mentions-legales') {
        window.location.replace(getLegalPortalUrl('mentions'));
      } else if (legalParam === 'cgu' || pathname === '/terms' || pathname === '/cgu') {
        window.location.replace(getLegalPortalUrl('cgu'));
      }
    } catch { }
  }, []);

  // Détecter un lien public de dépôt NoteFlow (?noteflow_depot=<token> ou /noteflow-depot/<token>)
  const [noteflowDepotToken, setNoteflowDepotToken] = useState<string | null>(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      const qTok = p.get('noteflow_depot')?.trim();
      if (qTok && /^[a-f0-9]{16,80}$/i.test(qTok)) return qTok;
      const pathMatch = window.location.pathname.match(/^\/noteflow-depot\/([a-f0-9]{16,80})\/?$/i);
      if (pathMatch) return pathMatch[1];
    } catch {}
    return null;
  });

  // Si l'utilisateur vient du portail de dépôt et vient de se connecter, ouvrir directement NoteFlow
  useEffect(() => {
    if (!isAuthenticated || noteflowDepotToken) return;
    try {
      const pending = window.sessionStorage.getItem('studycloud_noteflow_pending_depot_token');
      if (pending) {
        setCurrentTab('teacher-classes');
      }
    } catch {}
  }, [isAuthenticated, noteflowDepotToken]);

  // Détecter immédiatement à l'initialisation si l'URL contient un retour Google OAuth ou une confirmation email
  const [isProcessingAuth, setIsProcessingAuth] = useState<string | null>(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      if (p.get('code')) return 'Connexion sécurisée avec votre compte Google en cours...';
      if (p.get('verify_token') || (p.get('verified') === '1' && p.get('token'))) return 'Validation de votre adresse email en cours...';
    } catch { }
    return null;
  });

  // Gérer le callback Google OAuth et la confirmation email (verify_token ou redirect)
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const googleCode = urlParams.get('code');
    const verifyToken = urlParams.get('verify_token');
    const verified = urlParams.get('verified');
    const authToken = urlParams.get('token');

    // Détection d'un lien d'invitation / parrainage (?ref=171765542 ou hash #register)
    const refParam = urlParams.get('ref') || urlParams.get('referral') || urlParams.get('code_parrainage') || urlParams.get('code');
    if (refParam) {
      sessionStorage.setItem('sc_referral_code', refParam.trim());
      localStorage.removeItem('sc_referral_code'); // Nettoyage de l'ancien stockage permanent
      localStorage.setItem('sc_auth_redirect_mode', 'register');
      window.dispatchEvent(new Event('studycloud_auth_redirect'));
    }

    if (googleCode && !isAuthenticated) {
      const redirectUri = `${window.location.origin}${window.location.pathname}`;
      const action = urlParams.get('state') || localStorage.getItem('sc_google_auth_mode') || 'login';
      const savedReferral = sessionStorage.getItem('sc_referral_code') || undefined;
      localStorage.removeItem('sc_google_auth_mode');
      window.history.replaceState({}, '', window.location.pathname);
      StudyCloudAPI.googleAuth({ code: googleCode, redirectUri, action, referralCode: savedReferral })
        .then((res: any) => {
          if (res.success && res.token && res.user) {
            loginWithToken(res.token, res.user);
          } else if (res.userNotFound || res.code === 'USER_NOT_FOUND') {
            localStorage.setItem('sc_auth_redirect_mode', 'register');
            localStorage.setItem('sc_auth_redirect_notice', res.error || "Aucun compte associé à cette adresse Google n'a été trouvé. Nous vous avons orienté vers l'inscription : complétez vos informations ci-dessous pour créer votre compte en quelques secondes !");
            if (res.googleEmail) localStorage.setItem('sc_auth_prefill_email', res.googleEmail);
            if (res.googleName) localStorage.setItem('sc_auth_prefill_name', res.googleName);
            window.dispatchEvent(new Event('studycloud_auth_redirect'));
          }
        })
        .catch((err: any) => {
          if (err.userNotFound || err.status === 404 || err.data?.userNotFound) {
            const data = err.data || {};
            localStorage.setItem('sc_auth_redirect_mode', 'register');
            localStorage.setItem('sc_auth_redirect_notice', data.error || err.message || "Aucun compte associé à cette adresse Google n'a été trouvé. Nous vous avons orienté vers l'inscription : complétez vos informations ci-dessous pour créer votre compte en quelques secondes !");
            if (data.googleEmail) localStorage.setItem('sc_auth_prefill_email', data.googleEmail);
            if (data.googleName) localStorage.setItem('sc_auth_prefill_name', data.googleName);
            window.dispatchEvent(new Event('studycloud_auth_redirect'));
          } else {
            console.error(err);
          }
        })
        .finally(() => {
          setIsProcessingAuth(null);
        });
    } else if (urlParams.get('error') && !googleCode) {
      // L'utilisateur a annulé la connexion Google (?error=access_denied)
      window.history.replaceState({}, '', window.location.pathname);
      localStorage.removeItem('sc_google_auth_mode');
      setIsProcessingAuth(null);
    } else if (urlParams.get('verify_error') === 'expired') {
      window.history.replaceState({}, '', window.location.pathname);
      localStorage.setItem('sc_verification_expired_notice', 'Votre lien de confirmation a expiré (validité 70 secondes). Veuillez réclamer un nouveau lien ci-dessous.');
      setIsProcessingAuth(null);
      window.dispatchEvent(new Event('studycloud_auth_redirect'));
    } else if (verifyToken) {
      // Confirmation directe par token dans l'URL (depuis le bouton de l'email)
      window.history.replaceState({}, '', window.location.pathname);
      StudyCloudAPI.verifyEmail(verifyToken)
        .then((res: any) => {
          if (res.success && res.token && res.user) {
            localStorage.removeItem('sc_pending_verification_email');
            localStorage.removeItem('sc_pending_verification_is_login');
            loginWithToken(res.token, res.user);
          } else {
            localStorage.setItem('sc_verification_expired_notice', res.error || 'Votre lien de confirmation a expiré (validité 70 secondes). Veuillez réclamer un nouveau lien ci-dessous.');
            window.dispatchEvent(new Event('studycloud_auth_redirect'));
          }
        })
        .catch((err: any) => {
          console.error(err);
          localStorage.setItem('sc_verification_expired_notice', err.message || 'Votre lien de confirmation a expiré (validité 70 secondes). Veuillez réclamer un nouveau lien ci-dessous.');
          window.dispatchEvent(new Event('studycloud_auth_redirect'));
        })
        .finally(() => {
          setIsProcessingAuth(null);
        });
    } else if (verified === '1' && authToken) {
      // Redirection après validation depuis le Worker
      localStorage.removeItem('sc_pending_verification_email');
      localStorage.removeItem('sc_pending_verification_is_login');
      window.history.replaceState({}, '', window.location.pathname);
      StudyCloudAPI.getMe(authToken)
        .then((res: any) => {
          if (res.success && res.data) {
            loginWithToken(authToken, res.data);
          }
        })
        .catch(console.error)
        .finally(() => {
          setIsProcessingAuth(null);
        });
    } else {
      if (isProcessingAuth) {
        setIsProcessingAuth(null);
      }
    }
  }, [isAuthenticated, loginWithToken]);

  // Tous les useState ci-dessous (100 % en direct depuis Cloudflare D1/R2, aucun cache local fantôme)
  const [folders, setFolders] = useState<SharedFolder[]>([]);
  const [isLoadingShares, setIsLoadingShares] = useState(false);

  const [subscriptionsInitialSection, setSubscriptionsInitialSection] = useState<'all' | 'downgrades' | 'cancellations' | undefined>(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const sec = urlParams.get('section');
      if (sec === 'downgrades') return 'downgrades';
      if (sec === 'cancellations') return 'cancellations';
    } catch {}
    return undefined;
  });

  const [currentTab, setCurrentTab] = useState<NavigationTab>(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('product')) {
        return 'library';
      }
      const shopParam = urlParams.get('shop');
      if (shopParam) {
        try {
          sessionStorage.setItem('studycloud_pending_open_shop', JSON.stringify({ id: shopParam, name: '' }));
          localStorage.setItem('studycloud_library_subtab', 'librairie');
        } catch {}
        return 'library';
      }
      if (urlParams.get('tab') === 'subscriptions') {
        return 'my-subscriptions';
      }
      if (urlParams.get('view') === 'notifications') {
        localStorage.setItem('studycloud_open_subview', 'notifications');
        return 'settings';
      }
      if (localStorage.getItem('cliptok_is_open') === '1') {
        localStorage.setItem('studycloud_library_subtab', 'librairie');
        return 'library';
      }
    } catch (e) { }
    const saved = localStorage.getItem('unifolder_current_tab');
    if (saved && ['folders', 'upload', 'share-portal', 'library', 'shared', 'settings', 'publish-file', 'ai-subscriptions', 'storage-menu', 'my-subscriptions', 'teacher-classes'].includes(saved)) {
      return saved as NavigationTab;
    }
    return 'folders';
  });

  const [hasOpenedPublishView, setHasOpenedPublishView] = useState<boolean>(() => currentTab === 'publish-file');
  useEffect(() => {
    if (currentTab === 'publish-file') {
      setHasOpenedPublishView(true);
    }
  }, [currentTab]);

  const isCloudSkyTab = currentTab === 'upload' || currentTab === 'shared';
  const isProfileTab = currentTab === 'settings';

  // Synchroniser le fond d'écran Ciel & Nuages avec le body
  useEffect(() => {
    if (isCloudSkyTab) {
      document.body.classList.add('clouds-active');
    } else {
      document.body.classList.remove('clouds-active');
    }
    if (isProfileTab) {
      document.body.classList.add('profile-active');
    } else {
      document.body.classList.remove('profile-active');
    }
    return () => {
      document.body.classList.remove('profile-active');
      document.body.classList.remove('clouds-active');
    };
  }, [isCloudSkyTab, isProfileTab]);

  // Verrouillage strict en mode portrait sur mobile
  useEffect(() => {
    const enforcePortrait = async () => {
      try {
        if (typeof screen !== 'undefined' && screen.orientation && (screen.orientation as any).lock) {
          await (screen.orientation as any).lock('portrait');
        }
      } catch (e) { }
    };
    enforcePortrait();
    window.addEventListener('orientationchange', enforcePortrait);
    return () => window.removeEventListener('orientationchange', enforcePortrait);
  }, []);


  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Tous');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [networkBanner, setNetworkBanner] = useState<{ type: 'online' | 'offline'; message: string } | null>(null);

  // Détection FIABLE en temps réel du statut réseau (anti-faux « pas de connexion » sur micro-coupures Wi-Fi/4G)
  useEffect(() => {
    let dismissTimer: ReturnType<typeof setTimeout> | null = null;
    let offlineDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    let wasConfirmedOffline = false;

    const verifyRealOffline = async (): Promise<boolean> => {
      if (typeof navigator !== 'undefined' && navigator.onLine !== false) {
        return false;
      }
      // Double vérification réseau réelle (ping ultra-léger 80 octets, timeout 2.5s) pour éliminer les faux événements offline
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 2500);
        const res = await fetch('/version.json?ping=' + Date.now(), {
          method: 'GET',
          cache: 'no-store',
          signal: ctrl.signal,
        });
        clearTimeout(t);
        if (res && res.ok) return false;
      } catch {}
      return typeof navigator !== 'undefined' ? navigator.onLine === false : true;
    };

    const handleOnline = () => {
      if (offlineDebounceTimer) {
        clearTimeout(offlineDebounceTimer);
        offlineDebounceTimer = null;
      }
      invalidateCloudQueries.all().catch(() => { });
      CloudDataStore.syncFromCloud(true).catch(() => { });
      window.dispatchEvent(new CustomEvent('studycloud_online_reconnected'));
      window.dispatchEvent(new Event('studycloud_check_app_version'));
      if (wasConfirmedOffline) {
        wasConfirmedOffline = false;
        setNetworkBanner({
          type: 'online',
          message: 'Connexion rétablie',
        });
        if (dismissTimer) clearTimeout(dismissTimer);
        dismissTimer = setTimeout(() => {
          setNetworkBanner(null);
        }, 3200);
      } else {
        setNetworkBanner(null);
      }
    };

    const handleOffline = () => {
      if (offlineDebounceTimer) clearTimeout(offlineDebounceTimer);
      // Attendre 1.8s + ping réel avant d'afficher quoi que ce soit (évite 100 % des faux positifs Wi-Fi / réveil mobile)
      offlineDebounceTimer = setTimeout(async () => {
        const reallyOffline = await verifyRealOffline();
        if (!reallyOffline) {
          setNetworkBanner(null);
          return;
        }
        wasConfirmedOffline = true;
        setNetworkBanner({
          type: 'offline',
          message: 'Mode hors connexion',
        });
        // Auto-masquer après 4.5s pour ne jamais gêner ni bloquer l'utilisation hors connexion
        if (dismissTimer) clearTimeout(dismissTimer);
        dismissTimer = setTimeout(() => {
          setNetworkBanner((prev) => (prev?.type === 'offline' ? null : prev));
        }, 4500);
      }, 1800);
    };

    const handleFocusRecheck = () => {
      if (typeof navigator !== 'undefined' && navigator.onLine !== false) {
        if (offlineDebounceTimer) {
          clearTimeout(offlineDebounceTimer);
          offlineDebounceTimer = null;
        }
        setNetworkBanner((prev) => (prev?.type === 'offline' ? null : prev));
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleFocusRecheck);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleFocusRecheck);
      if (dismissTimer) clearTimeout(dismissTimer);
      if (offlineDebounceTimer) clearTimeout(offlineDebounceTimer);
    };
  }, []);

  const [shopBlockedModal, setShopBlockedModal] = useState<{ open: boolean; reason: string }>({
    open: false,
    reason: '',
  });
  const [globalNotificationsModal, setGlobalNotificationsModal] = useState<{
    open: boolean;
    section: NotificationSidebarSection;
  }>({ open: false, section: 'all' });

  useEffect(() => {
    const onShopBlocked = (e: Event) => {
      const reason = String((e as CustomEvent)?.detail?.reason || '');
      try {
        localStorage.removeItem('studycloud_settings_subview');
      } catch {}
      setCurrentTab('folders');
      setShopBlockedModal({ open: true, reason });
    };
    const onOpenNotif = (e: Event) => {
      const sec = ((e as CustomEvent)?.detail?.section || 'all') as NotificationSidebarSection;
      setGlobalNotificationsModal({ open: true, section: sec });
    };
    const onOpenShopPortal = (e: Event) => {
      const mode = String((e as CustomEvent)?.detail?.mode || 'create');
      try {
        if (mode === 'create') {
          sessionStorage.setItem('studycloud_open_shop_create', '1');
        }
        localStorage.setItem('studycloud_settings_subview', 'service');
      } catch {}
      setCurrentTab('settings');
      window.setTimeout(() => {
        window.dispatchEvent(new Event('studycloud_settings_activate_service'));
      }, 40);
    };
    window.addEventListener('studycloud_shop_blocked', onShopBlocked);
    window.addEventListener('studycloud_open_notifications', onOpenNotif);
    window.addEventListener('studycloud_open_shop_portal', onOpenShopPortal);
    return () => {
      window.removeEventListener('studycloud_shop_blocked', onShopBlocked);
      window.removeEventListener('studycloud_open_notifications', onOpenNotif);
      window.removeEventListener('studycloud_open_shop_portal', onOpenShopPortal);
    };
  }, []);

  // ───────────────────────────────────────────────────────────────────────────
  // Mode Keep-Alive global ClipTok : l'iframe est montée UNE SEULE FOIS au niveau
  // d'App.tsx (pré-chauffée silencieusement) et simplement masquée/affichée au
  // changement d'onglet -> 0 ms de rechargement, discussion exacte conservée.
  // ───────────────────────────────────────────────────────────────────────────
  const [isClipTokOpen, setIsClipTokOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('cliptok_is_open') === '1';
    } catch {
      return false;
    }
  });
  const [clipTokTarget, setClipTokTarget] = useState<ClipTokInitialTarget | null>(null);
  const [clipTokUnreadCount, setClipTokUnreadCount] = useState<number>(0);
  const [clipTokBadgeDismissed, setClipTokBadgeDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('cliptok_badge_dismissed') === '1';
    } catch {
      return false;
    }
  });
  const clipTokBadgeDismissedRef = useRef<boolean>(clipTokBadgeDismissed);
  clipTokBadgeDismissedRef.current = clipTokBadgeDismissed;
  const prevClipTokUnreadRef = useRef<number>(0);
  const [clipTokCartItemIds, setClipTokCartItemIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('unifolder_cart');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });
  const [clipTokFollowedSellerIds, setClipTokFollowedSellerIds] = useState<string[]>([]);

  useEffect(() => {
    try {
      localStorage.setItem('cliptok_is_open', isClipTokOpen ? '1' : '0');
    } catch {}
  }, [isClipTokOpen]);

  const [clipTokHostTab, setClipTokHostTab] = useState<'library' | 'folders'>('library');

  const isClipTokVisible =
    isAuthenticated && !needsOnboarding && !needsSecuritySetup && isClipTokOpen && currentTab === clipTokHostTab;

  // Mode Keep-Alive instantané (0 ms) pour les onglets principaux ET secondaires :
  // une fois ouverts, ils restent montés en mémoire (zéro spinner Suspense, zéro rechargement au retour).
  const [mountedCoreTabs, setMountedCoreTabs] = useState<{
    folders: boolean;
    upload: boolean;
    shared: boolean;
    settings: boolean;
    library: boolean;
    'ai-subscriptions': boolean;
    'storage-menu': boolean;
    'my-subscriptions': boolean;
  }>(() => ({
    folders: true,
    upload: currentTab === 'upload',
    shared: currentTab === 'shared',
    settings: currentTab === 'settings',
    library: currentTab === 'library',
    'ai-subscriptions': currentTab === 'ai-subscriptions',
    'storage-menu': currentTab === 'storage-menu',
    'my-subscriptions': currentTab === 'my-subscriptions',
  }));

  useEffect(() => {
    if (
      currentTab === 'folders' ||
      currentTab === 'upload' ||
      currentTab === 'shared' ||
      currentTab === 'settings' ||
      currentTab === 'library' ||
      currentTab === 'ai-subscriptions' ||
      currentTab === 'storage-menu' ||
      currentTab === 'my-subscriptions'
    ) {
      setMountedCoreTabs((prev) => (prev[currentTab] ? prev : { ...prev, [currentTab]: true }));
    }
  }, [currentTab]);

  useEffect(() => {
    if (!isAuthenticated || needsOnboarding || needsSecuritySetup) return;
    const warmAll = () => {
      setMountedCoreTabs((prev) => ({
        ...prev,
        folders: true,
        upload: true,
        shared: true,
        settings: true,
      }));
      // Pré-chargement silencieux de TOUS les modules de menu (ouverture 0 ms dès le 1er clic + prêt hors-ligne)
      const preloadTasks = [
        () => import('./components/LibraryView'),
        () => import('./components/AiSubscriptionsView'),
        () => import('./components/StorageMenuView'),
        () => import('./components/MySubscriptionsView'),
        () => import('./components/NotificationsView'),
        () => import('./components/CalculatorMenuView'),
        () => import('./components/ClockMenuView'),
        () => import('./components/NotesMenuView'),
        () => import('./components/LevelMenuView'),
        () => import('./components/GradesMenuView'),
        () => import('./components/CalendarMenuView'),
        () => import('./components/ScheduleMenuView'),
        () => import('./components/HomeFavoritesMenuView'),
        () => import('./components/FilesMenuView'),
        () => import('./components/DkdStoreView'),
        () => import('./components/PricingView'),
        () => import('./components/RedRobotMenuView'),
      ];
      // Échelonner par vagues légères pour ne jamais ralentir le 1er rendu
      preloadTasks.slice(0, 6).forEach((load) => { load().catch(() => {}); });
      window.setTimeout(() => {
        preloadTasks.slice(6).forEach((load) => { load().catch(() => {}); });
      }, 1500);
      // Demander aussi au Service Worker de pré-cacher les modules secondaires sur disque
      try {
        if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({ type: 'WARM_OFFLINE_CACHE' });
        }
      } catch {}
    };
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idleId: number | null = null;
    let timerId: number | null = null;
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(warmAll, { timeout: 600 });
    } else {
      timerId = window.setTimeout(warmAll, 350);
    }
    return () => {
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') win.cancelIdleCallback(idleId);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [isAuthenticated, needsOnboarding, needsSecuritySetup]);

  // Réafficher la bannière de téléchargement en haut de l'écran lors de la 1re entrée après création du compte
  useEffect(() => {
    if (!isAuthenticated || needsOnboarding || needsSecuritySetup || !user?.id) return;
    try {
      const postSignupPending = localStorage.getItem('sc_pwa_post_signup_pending');
      const firstEntryKey = `sc_pwa_first_entry_prompted_${user.id}`;
      const alreadyPrompted = localStorage.getItem(firstEntryKey) === '1';
      if (postSignupPending === '1' || postSignupPending === user.id || !alreadyPrompted) {
        localStorage.removeItem('sc_pwa_post_signup_pending');
        localStorage.setItem(firstEntryKey, '1');
        // Ne réafficher en haut de force que si le compte vient d'être créé (ou 1re entrée sur cet appareil)
        if (postSignupPending === '1' || postSignupPending === user.id) {
          window.setTimeout(() => {
            window.dispatchEvent(new CustomEvent('studycloud_show_install_top'));
          }, 550);
        }
      }
    } catch {}
  }, [isAuthenticated, needsOnboarding, needsSecuritySetup, user?.id]);

  useBackHandler(
    isClipTokVisible,
    () => {
      setIsClipTokOpen(false);
      setClipTokTarget(null);
    },
    'global-cliptok'
  );

  const handleOpenClipTok = useCallback((target?: ClipTokInitialTarget) => {
    setClipTokTarget(target || null);
    setClipTokHostTab('library');
    setIsClipTokOpen(true);
    try {
      localStorage.setItem('studycloud_library_subtab', 'librairie');
    } catch {}
    setCurrentTab('library');
  }, []);

  const handleOpenClipChatFromHome = useCallback(() => {
    setClipTokTarget(null);
    setClipTokHostTab('folders');
    setIsClipTokOpen(true);
    setCurrentTab('folders');
  }, []);

  const handleToggleClipTokCartItem = useCallback((productId: string) => {
    const uid = localStorage.getItem('unifolder_user_id') || 'default-user';
    setClipTokCartItemIds((prev) => {
      const exists = prev.includes(productId);
      const next = exists ? prev.filter((id) => id !== productId) : [...prev, productId];
      try {
        localStorage.setItem('unifolder_cart', JSON.stringify(next));
      } catch {}
      if (exists) {
        StudyCloudAPI.removeFromCart(uid, productId).catch(() => {});
      } else {
        StudyCloudAPI.addToCart(uid, productId, 1).catch(() => {});
        StudyCloudAPI.trackProductInteraction(uid, productId, 'cart_add').catch(() => {});
      }
      window.dispatchEvent(new CustomEvent('studycloud_cart_updated', { detail: { ids: next, source: 'app' } }));
      return next;
    });
  }, []);

  // Synchronisation bidirectionnelle panier & boutiques suivies entre LibraryView et ClipTok Keep-Alive
  useEffect(() => {
    const onCartUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.source === 'app') return;
      if (Array.isArray(detail?.ids)) {
        setClipTokCartItemIds(detail.ids);
      }
    };
    const onFollowedUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.source === 'app') return;
      if (Array.isArray(detail?.ids)) {
        setClipTokFollowedSellerIds(detail.ids);
      }
    };
    window.addEventListener('studycloud_cart_updated', onCartUpdated);
    window.addEventListener('studycloud_followed_sellers_updated', onFollowedUpdated);
    return () => {
      window.removeEventListener('studycloud_cart_updated', onCartUpdated);
      window.removeEventListener('studycloud_followed_sellers_updated', onFollowedUpdated);
    };
  }, []);

  // Synchronisation initiale des non-lus, panier et abonnements ClipTok dès que connecté
  useEffect(() => {
    if (!isAuthenticated || needsOnboarding || needsSecuritySetup) return;
    let active = true;
    const uid = user?.id || localStorage.getItem('unifolder_user_id') || '';

    const syncUnread = async () => {
      try {
        const res = await fetchClipTokConversations();
        if (!active) return;
        const nextTotal = Number(res.totalUnread || 0);
        setClipTokUnreadCount(nextTotal);
        if (nextTotal === 0) {
          setClipTokBadgeDismissed(false);
          try { localStorage.removeItem('cliptok_badge_dismissed'); } catch {}
          PushNotificationService.clearAppBadge().catch(() => {});
        } else if (nextTotal > prevClipTokUnreadRef.current && prevClipTokUnreadRef.current >= 0) {
          // Un nouveau message est arrivé : réafficher le badge avec TOUS les non lus (style WhatsApp)
          if (prevClipTokUnreadRef.current > 0 || !clipTokBadgeDismissedRef.current) {
            setClipTokBadgeDismissed(false);
            try { localStorage.removeItem('cliptok_badge_dismissed'); } catch {}
            PushNotificationService.setAppBadge(nextTotal).catch(() => {});
          }
        } else if (!clipTokBadgeDismissedRef.current) {
          PushNotificationService.setAppBadge(nextTotal).catch(() => {});
        }
        prevClipTokUnreadRef.current = nextTotal;
      } catch {
        // hors-ligne ou session expirée
      }
    };
    syncUnread();
    const timer = window.setInterval(syncUnread, 15000);

    if (uid && uid !== 'default-user') {
      StudyCloudAPI.getSellerFollows(uid)
        .then((res) => {
          if (active && res.success && Array.isArray(res.followedSellerIds)) {
            setClipTokFollowedSellerIds(res.followedSellerIds);
          }
        })
        .catch(() => {});

      StudyCloudAPI.getCart(uid)
        .then((res) => {
          if (active && res.success && Array.isArray(res.data)) {
            const ids = res.data.map((item: any) => String(item.product_id || item.id));
            setClipTokCartItemIds(ids);
            try {
              localStorage.setItem('unifolder_cart', JSON.stringify(ids));
            } catch {}
            window.dispatchEvent(new CustomEvent('studycloud_cart_updated', { detail: { ids, source: 'app' } }));
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isAuthenticated, needsOnboarding, needsSecuritySetup, user?.id]);

  // Rafraîchir le panier & abonnements depuis D1 à chaque ouverture de ClipChat
  useEffect(() => {
    if (!isClipTokOpen || !isAuthenticated) return;
    const uid = user?.id || localStorage.getItem('unifolder_user_id') || '';
    if (!uid || uid === 'default-user') return;
    let active = true;
    StudyCloudAPI.getCart(uid)
      .then((res) => {
        if (active && res.success && Array.isArray(res.data)) {
          const ids = res.data.map((item: any) => String(item.product_id || item.id));
          setClipTokCartItemIds(ids);
          try {
            localStorage.setItem('unifolder_cart', JSON.stringify(ids));
          } catch {}
          window.dispatchEvent(new CustomEvent('studycloud_cart_updated', { detail: { ids, source: 'app' } }));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isClipTokOpen, isAuthenticated, user?.id]);

  // Écouter les clics sur les notifications push du Service Worker & deep-link ClipTok (?open=cliptok)
  useEffect(() => {
    const openClipTokFromEvent = (detail: any) => {
      let target: ClipTokInitialTarget | undefined;
      if (detail?.targetUserId) {
        target = {
          targetUserId: String(detail.targetUserId),
          targetName: String(detail.targetName || 'Contact ClipChat'),
          targetAvatar: String(detail.targetAvatar || ''),
          targetPhone: String(detail.targetPhone || ''),
          targetRole: String(detail.targetRole || 'boutique'),
          conversationId: detail.convId ? String(detail.convId) : undefined,
        };
      } else if (detail?.convId) {
        target = {
          targetUserId: '',
          targetName: '',
          conversationId: String(detail.convId),
        };
      }
      handleOpenClipTok(target);
    };

    const onOpenClipTokGlobal = (e: Event) => {
      openClipTokFromEvent((e as CustomEvent)?.detail || {});
    };
    window.addEventListener('studycloud_open_cliptok', onOpenClipTokGlobal);

    // Gérer ouverture depuis URL Push (?open=cliptok&convId=...)
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('open') === 'cliptok') {
        const convId = params.get('convId') || '';
        openClipTokFromEvent({ convId });
        params.delete('open');
        params.delete('convId');
        const cleanSearch = params.toString();
        window.history.replaceState({}, '', `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}`);
      }
    } catch {}

    const onBadgeSync = (e: Event) => {
      const d = (e as CustomEvent)?.detail || {};
      if (d.dismissed) {
        setClipTokBadgeDismissed(true);
        try { localStorage.setItem('cliptok_badge_dismissed', '1'); } catch {}
        PushNotificationService.clearAppBadge().catch(() => {});
      } else if (d.restored) {
        const total = Number(d.totalUnread ?? 0);
        setClipTokBadgeDismissed(false);
        try { localStorage.removeItem('cliptok_badge_dismissed'); } catch {}
        setClipTokUnreadCount(total);
        prevClipTokUnreadRef.current = total;
        if (total > 0) PushNotificationService.setAppBadge(total).catch(() => {});
        else PushNotificationService.clearAppBadge().catch(() => {});
      }
    };
    window.addEventListener('studycloud_cliptok_badge_sync', onBadgeSync);

    if ('serviceWorker' in navigator) {
      const handleSwMessage = (event: MessageEvent) => {
        if (event.data && event.data.type === 'CLIPCHAT_NOTIFS_CLEARED') {
          setClipTokBadgeDismissed(true);
          try { localStorage.setItem('cliptok_badge_dismissed', '1'); } catch {}
          PushNotificationService.clearAppBadge().catch(() => {});
          return;
        }
        if (event.data && event.data.type === 'OPEN_CLIPTOK') {
          openClipTokFromEvent(event.data.payload || {});
          return;
        }
        if (event.data && event.data.type === 'OPEN_NOTIFICATIONS') {
          setCurrentTab('settings');
          localStorage.setItem('studycloud_open_subview', 'notifications');
          window.dispatchEvent(new Event('studycloud_open_notifications'));
        }
      };
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
      return () => {
        window.removeEventListener('studycloud_open_cliptok', onOpenClipTokGlobal);
        window.removeEventListener('studycloud_cliptok_badge_sync', onBadgeSync);
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      };
    }

    return () => {
      window.removeEventListener('studycloud_open_cliptok', onOpenClipTokGlobal);
      window.removeEventListener('studycloud_cliptok_badge_sync', onBadgeSync);
    };
  }, [handleOpenClipTok]);

  const [publishStatus, setPublishStatus] = useState<{ isPublishing: boolean; hasFiles: boolean; progress?: string } | null>(() => {
    try {
      const savedFiles = localStorage.getItem('published_selected_files');
      if (savedFiles && JSON.parse(savedFiles).length > 0) {
        return { isPublishing: false, hasFiles: true, progress: `${JSON.parse(savedFiles).length} fichier(s)` };
      }
    } catch { }
    return null;
  });

  const handleSetTab = (tab: NavigationTab) => {
    if (isClipTokVisible) {
      // Bloquer les popstate synthétiques émis par l'iframe ClipChat lorsqu'elle se masque,
      // sinon app-tab-navigation ramènerait immédiatement l'utilisateur sur Accueil / ClipChat.
      backNavigation.suppressPopstateFor(500);
    }
    // Si ClipChat a été ouvert depuis l'Accueil (derrière NoteFlow) ou si l'utilisateur retape sur l'onglet actif,
    // masquer proprement ClipChat (l'iframe reste montée en Keep-Alive 0 ms en arrière-plan).
    if (isClipTokOpen && (clipTokHostTab === 'folders' || (tab === clipTokHostTab && currentTab === clipTokHostTab))) {
      setIsClipTokOpen(false);
      setClipTokTarget(null);
    }
    // Ne jamais effacer les fichiers de publication en cours lors d'un changement d'onglet
    setCurrentTab(tab);
  };

  // Nettoyer silencieusement le paramètre ?_sc_r=... après un rechargement de mise à jour
  // tout en conservant exactement le menu actif (unifolder_current_tab / unifolder_view_mode / DKD Studio).
  useEffect(() => {
    try {
      sessionStorage.removeItem('studycloud_restore_after_update');
      const u = new URL(window.location.href);
      if (u.searchParams.has('_sc_r')) {
        u.searchParams.delete('_sc_r');
        const nextUrl = u.pathname + (u.search ? u.search : '') + (u.hash || '');
        window.history.replaceState(window.history.state, '', nextUrl);
      }
    } catch {}
  }, []);

  useEffect(() => {
    localStorage.setItem('unifolder_current_tab', currentTab);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [currentTab]);

  // Rotation automatique du fond d'écran toutes les 48 heures (2 jours)
  useEffect(() => {
    checkAndPerformWallpaperAutoRotation();

    // Vérification périodique toutes les 15 minutes
    const rotationInterval = setInterval(() => {
      checkAndPerformWallpaperAutoRotation();
    }, 15 * 60 * 1000);

    // Vérification au retour sur l'onglet
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkAndPerformWallpaperAutoRotation();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(rotationInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Nettoyage immédiat des anciennes données de démonstration / locales écrites en dur dans le cache
  useEffect(() => {
    try {
      // Nettoyer les éventuelles data URLs géantes déjà stockées dans unifolder_shares pour libérer le quota
      const rawShares = localStorage.getItem('unifolder_shares');
      if (rawShares && (rawShares.includes('data:image') || rawShares.length > 300000)) {
        try {
          const parsed = JSON.parse(rawShares);
          if (Array.isArray(parsed)) {
            const cleaned = sanitizeFoldersForStorage(parsed);
            localStorage.setItem('unifolder_shares', JSON.stringify(cleaned));
          }
        } catch (cleanErr) {
          localStorage.removeItem('unifolder_shares');
        }
      }

      if (localStorage.getItem('sc_mock_cleaned_v2') !== 'true') {
        localStorage.setItem('sc_mock_cleaned_v2', 'true');
        // Nettoyer les faux dossiers de démo
        const savedShares = localStorage.getItem('unifolder_shares');
        if (savedShares && savedShares.includes('math-l1')) {
          localStorage.removeItem('unifolder_shares');
          setFolders([]);
        }
        // Nettoyer les faux produits de démo
        const savedProds = localStorage.getItem('unifolder_published_products');
        if (savedProds && savedProds.includes("Cours d'Électrotechnique S1")) {
          localStorage.removeItem('unifolder_published_products');
        }
        // Nettoyer les fausses notes de démo
        const savedNotes = localStorage.getItem('unifolder_keep_notes');
        if (savedNotes && savedNotes.includes('note-1')) {
          localStorage.removeItem('unifolder_keep_notes');
        }
        // Nettoyer les fausses alarmes de démo
        const savedAlarms = localStorage.getItem('unifolder_clock_alarms') || localStorage.getItem('unifolder_alarms');
        if (savedAlarms && savedAlarms.includes('alarm-1')) {
          localStorage.removeItem('unifolder_clock_alarms');
          localStorage.removeItem('unifolder_alarms');
        }
        // Nettoyer les fausses notes d'école
        const savedGrades = localStorage.getItem('user_grades_trimesters_data');
        if (savedGrades && savedGrades.includes('Mathématiques') && !savedGrades.includes('custom_')) {
          localStorage.removeItem('user_grades_trimesters_data');
        }
      }
    } catch (e) { }
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((current) => (current === msg ? null : current));
    }, 8000);
  };

  const loadUserSharesFromD1 = useCallback(async () => {
    const currentUserId = user?.id || localStorage.getItem('unifolder_user_id');
    if (!currentUserId) return;
    setIsLoadingShares(true);
    try {
      const res = await StudyCloudAPI.getShares(currentUserId);
      if (res.success && Array.isArray(res.data)) {
        const mapped: SharedFolder[] = res.data.map((row: any) => ({
          id: row.id,
          title: row.title,
          description: row.description || '',
          category: row.category || "Pas d'informations",
          author: row.author_name || user?.name || 'Étudiant',
          school: row.school || user?.school || '',
          country: row.country || user?.country || "Côte d'Ivoire",
          createdAt: row.created_at || new Date().toISOString(),
          files: Array.isArray(row.files)
            ? row.files.map((f: any) => ({
              id: f.id || f.file_id || crypto.randomUUID(),
              name: f.name,
              size: f.size || 0,
              type: f.type || 'file',
              url: f.file_url || f.url || (f.r2_key ? `${getWorkerApiUrl().replace(/\/+$/, '')}/api/storage/file/${encodeURIComponent(f.r2_key)}` : ''),
              r2Key: f.r2_key || f.r2Key || undefined,
            }))
            : [],
          totalSize: row.total_size || 0,
          downloadsCount: row.downloads_count || 0,
          isPasswordProtected: Boolean(row.is_password_protected),
          viewsCount: row.views_count || 0,
          shareCode: row.share_code,
          shareUrl: row.share_url || `${getWorkerApiUrl().replace(/\/+$/, '')}/s/${row.share_code || row.id}`,
          qrCodeData: row.qr_code_data,
          isPublic: Boolean(row.is_public),
          allowDownload: Boolean(row.allow_download),
        }));
        setFolders(mapped);
        // Mode 100 % Cloudflare D1 : purger tout ancien cache local de partages
        try { localStorage.removeItem('unifolder_shares'); } catch {}
      }
    } catch (err) {
      console.warn('Failed to load user shares from D1:', err);
    } finally {
      setIsLoadingShares(false);
    }
  }, [user?.id, user?.name, user?.school, user?.country]);

  const [showCreateShareLinkModal, setShowCreateShareLinkModal] = useState(false);
  const [shareModalTargetItems, setShareModalTargetItems] = useState<any[] | null>(null);
  const [shareModalInitialName, setShareModalInitialName] = useState<string>('');
  const [isPreparingExternalShare, setIsPreparingExternalShare] = useState(false);
  const [externalSharePreparingMessage, setExternalSharePreparingMessage] = useState('');
  const [isExternalShareActive, setIsExternalShareActive] = useState(false);
  const [externalShareUploadedR2Keys, setExternalShareUploadedR2Keys] = useState<string[]>([]);
  const [externalShareUploadedFileIds, setExternalShareUploadedFileIds] = useState<string[]>([]);

  const handleOpenExternalCreateShareLink = async (rawItems: any[]) => {
    if (!rawItems || rawItems.length === 0) return;
    const currentUserId = user?.id || localStorage.getItem('unifolder_user_id') || 'default-user';

    setIsPreparingExternalShare(true);
    setExternalSharePreparingMessage(`⏳ Enregistrement de ${rawItems.length} fichier(s)...`);

    const newlyUploadedKeys: string[] = [];
    const newlyCreatedFileIds: string[] = [];
    const preparedItems: any[] = [];

    try {
      for (let i = 0; i < rawItems.length; i++) {
        const item = rawItems[i];
        let fileUrl = item.url || item.previewUrl || '';
        let originalR2Key = item.r2Key || item.r2_key;
        let calculatedSize = typeof item.size === 'number' ? item.size : (item.sizeBytes || 0);
        let fileBlob: Blob | null = null;

        // Attribuer un identifiant unique dédié à cette instance de partage, strictement lié à l'ID utilisateur
        const uniqueShareFileId = generateShareFileId(currentUserId);
        const dedicatedR2Key = buildShareFileR2Key(currentUserId, uniqueShareFileId, item.name || 'document');
        let finalR2Key = originalR2Key || dedicatedR2Key;

        // Récupérer le blob du fichier si possible (depuis IndexedDB, mémoire ou URL)
        fileBlob = await getFileBlob(item.id);
        if (!fileBlob && (item as any).file instanceof Blob) {
          fileBlob = (item as any).file;
        }
        if (!fileBlob && fileUrl) {
          try {
            const resp = await fetch(fileUrl, { credentials: 'include' });
            const respCt = (resp.headers.get('content-type') || '').toLowerCase();
            const isExpectedWebText = /\.(json|html?|txt|csv|md)$/i.test(String(item.name || ''));
            const looksLikeErrorPayload = !isExpectedWebText && (respCt.includes('application/json') || respCt.includes('text/html'));
            if (resp.ok && !looksLikeErrorPayload) {
              const candidateBlob = await resp.blob();
              if (candidateBlob && candidateBlob.size > 0) {
                fileBlob = candidateBlob;
              }
            }
          } catch (fetchErr) {
            console.warn('Sync fetch blob pour partage externe:', fetchErr);
          }
        }

        // Si on a le blob : on l'enregistre sur la clé dédiée unique pour ce partage
        if (fileBlob) {
          calculatedSize = calculatedSize || fileBlob.size;
          const fileObj = new File([fileBlob], item.name || 'document', {
            type: item.type || fileBlob.type || 'application/octet-stream',
          });
          const r2Res = await StudyCloudAPI.uploadFileToR2(fileObj, dedicatedR2Key, fileObj.type, fileObj.size);
          if (r2Res.success && r2Res.url) {
            fileUrl = r2Res.url;
            finalR2Key = dedicatedR2Key;
            newlyUploadedKeys.push(dedicatedR2Key);
          }
        } else if (!finalR2Key) {
          finalR2Key = dedicatedR2Key;
        }

        // Enregistrer immédiatement dans la table D1 de staging avec l'identifiant unique
        await StudyCloudAPI.stageShareFile({
          userId: currentUserId,
          id: uniqueShareFileId,
          name: item.name || 'Fichier',
          size: calculatedSize,
          type: item.type || item.extension || 'file',
          r2Key: finalR2Key,
          url: fileUrl,
        }).catch((err) => console.warn('Erreur staging externe:', err));

        newlyCreatedFileIds.push(uniqueShareFileId);

        const isImg = item.isImage || item.category === 'images' || item.type?.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|svg)$/i.test(item.name || '');

        preparedItems.push({
          id: uniqueShareFileId,
          originalFileId: item.id,
          name: item.name || 'Fichier',
          size: calculatedSize,
          type: item.type || item.extension || 'file',
          url: fileUrl,
          r2Key: finalR2Key,
          isImage: isImg,
          category: item.category || 'documents',
          extension: item.extension,
        });
      }
    } catch (err) {
      console.warn('Erreur préparation partage externe:', err);
    } finally {
      setIsPreparingExternalShare(false);
      setExternalSharePreparingMessage('');
    }

    if (preparedItems.length === 0) {
      setToastMessage("⚠️ Impossible de préparer les fichiers pour le partage.");
      return;
    }

    setExternalShareUploadedR2Keys(newlyUploadedKeys);
    setExternalShareUploadedFileIds(newlyCreatedFileIds);
    setIsExternalShareActive(true);
    setShareModalTargetItems(preparedItems);
    setShareModalInitialName(
      preparedItems.length === 1 ? preparedItems[0].name.replace(/\.[^/.]+$/, '') : `Partage (${preparedItems.length} fichiers)`
    );
    setShowCreateShareLinkModal(true);
  };

  const handleStartBackgroundCreation = (
    linkName: string,
    comment: string,
    items: { id: string; name: string; size: number; type: string; url?: string; isImage?: boolean }[],
    onComplete?: (folder: SharedFolder | null, error?: string) => void,
    isPublic: boolean = false
  ) => {
    setTimeout(async () => {
      const folderId = 'folder-' + Math.random().toString(36).substring(2, 9);
      const shareCode = generateCleanShareCode();
      const userCountry = user?.country || localStorage.getItem('unifolder_user_country') || "Côte d'Ivoire";
      const userName = user?.name || localStorage.getItem('unifolder_user_name') || 'Étudiant';
      const userSchool = user?.school || localStorage.getItem('unifolder_user_school') || 'CME';
      const userId = user?.id || localStorage.getItem('unifolder_user_id') || 'default-user';
      const workerUrl = getWorkerApiUrl().replace(/\/+$/, '');
      const shareUrl = `${workerUrl}/s/${shareCode}`;
      const qrCodeData = `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(shareUrl)}`;

      // Récupérer ou finaliser les fichiers associés au lien
      const files = await Promise.all(
        items.map(async (item) => {
          let fileUrl = item.url || '';
          let storedR2Key: string | undefined = (item as any).r2Key || (item as any).r2_key;
          let fileBlob: Blob | null = null;
          let calculatedSize = 0;

          if (typeof item.size === 'number' && !isNaN(item.size) && item.size > 0) {
            calculatedSize = item.size;
          } else if (typeof (item as any).sizeBytes === 'number' && (item as any).sizeBytes > 0) {
            calculatedSize = (item as any).sizeBytes;
          } else if (typeof item.size === 'string') {
            const s = (item.size as string).trim().toLowerCase();
            const match = s.match(/^([\d.,]+)\s*(o|ko|mo|go)?$/);
            if (match) {
              const num = parseFloat(match[1].replace(',', '.'));
              const unit = match[2] || 'o';
              if (unit === 'go') calculatedSize = Math.round(num * 1024 * 1024 * 1024);
              else if (unit === 'mo') calculatedSize = Math.round(num * 1024 * 1024);
              else if (unit === 'ko') calculatedSize = Math.round(num * 1024);
              else calculatedSize = Math.round(num);
            }
          }

          try {
            // Si le fichier n'a pas encore de clé R2 ou a seulement un blob local
            if (!storedR2Key || !fileUrl || fileUrl.startsWith('blob:')) {
              fileBlob = await getFileBlob(item.id);
              if (!fileBlob && (item as any).file instanceof Blob) {
                fileBlob = (item as any).file;
              }
              if (!fileBlob && fileUrl) {
                try {
                  const resp = await fetch(fileUrl, { credentials: 'include' });
                  const respCt = (resp.headers.get('content-type') || '').toLowerCase();
                  const isExpectedWebText = /\.(json|html?|txt|csv|md)$/i.test(String(item.name || ''));
                  const looksLikeErrorPayload = !isExpectedWebText && (respCt.includes('application/json') || respCt.includes('text/html'));
                  if (resp.ok && !looksLikeErrorPayload) {
                    const candidateBlob = await resp.blob();
                    if (candidateBlob && candidateBlob.size > 0) fileBlob = candidateBlob;
                  }
                } catch (fetchErr) {
                  console.warn('Sync fetch blob pour partage:', fetchErr);
                }
              }

              const uniqueFileId = (item.id && typeof item.id === 'string' && item.id.startsWith('shf_'))
                ? item.id
                : generateShareFileId(userId);
              const r2Key = buildShareFileR2Key(userId, uniqueFileId, item.name);
              if (fileBlob) {
                calculatedSize = calculatedSize || fileBlob.size;
                const fileObj = new File([fileBlob], item.name, {
                  type: item.type || fileBlob.type || 'application/octet-stream',
                });
                const r2Res = await StudyCloudAPI.uploadFileToR2(fileObj, r2Key, fileObj.type, fileObj.size);
                if (r2Res.success && r2Res.url) {
                  fileUrl = r2Res.url;
                  storedR2Key = r2Res.key;
                }
              } else if (fileUrl && fileUrl.startsWith('http')) {
                storedR2Key = r2Key;
              }
            }
          } catch (err) {
            console.warn('Erreur upload vers R2 lors de la création du partage:', err);
          }

          if (!fileUrl && storedR2Key) {
            fileUrl = `${workerUrl}/api/storage/file/${encodeURIComponent(storedR2Key)}`;
          }

          const uniqueFileId = (item.id && typeof item.id === 'string' && item.id.startsWith('shf_'))
            ? item.id
            : generateShareFileId(userId);

          return {
            id: uniqueFileId,
            fileId: (item as any).originalFileId || item.id,
            name: item.name || 'Fichier',
            size: calculatedSize || (fileBlob ? fileBlob.size : 0),
            type: item.type || (fileBlob ? fileBlob.type : 'file'),
            url: fileUrl,
            r2Key: storedR2Key,
          };
        })
      );

      // Ne garder que les fichiers réellement téléchargeables (clé R2 ou URL http valide)
      const validFiles = files.filter((f) => Boolean(f.r2Key) || (typeof f.url === 'string' && f.url.startsWith('http')));

      if (validFiles.length === 0) {
        showToast('⚠️ Impossible de créer le lien : aucun fichier n\'a pu être envoyé sur le cloud. Vérifiez votre connexion et réessayez.');
        if (onComplete) onComplete(null, "Aucun fichier n'a pu être envoyé sur le cloud. Le lien n'a pas été créé.");
        return;
      }

      const totalSize = validFiles.reduce((acc, f) => acc + (Number(f.size) || 0), 0);

      const newFolder: SharedFolder = {
        id: folderId,
        title: linkName.trim(),
        description: comment.trim() ? `${comment.trim()} • Contient ${validFiles.length} élément(s).` : `Dossier partagé contenant ${validFiles.length} élément(s).`,
        category: 'Cours',
        author: userName,
        school: userSchool,
        country: userCountry,
        createdAt: new Date().toISOString(),
        files: validFiles,
        totalSize,
        downloadsCount: 0,
        isPasswordProtected: false,
        viewsCount: 0,
        shareCode,
        shareUrl,
        qrCodeData,
        isPublic: isPublic === true,
        allowDownload: true,
      };

      // 1. Enregistrer d'abord dans D1 : le lien n'existe que si le serveur confirme les fichiers et renvoie le code canonique
      let created = false;
      let serverError = '';
      let serverRes: any = null;
      try {
        const res: any = await StudyCloudAPI.createShare({
          id: folderId,
          userId,
          title: newFolder.title,
          description: newFolder.description,
          category: newFolder.category,
          authorName: userName,
          school: userSchool,
          country: userCountry,
          isPublic: newFolder.isPublic,
          isPasswordProtected: false,
          allowDownload: true,
          shareCode,
          shareUrl,
          qrCodeData,
          totalSize,
          files: validFiles,
        });
        serverRes = res;
        created = Boolean(res && res.success !== false);
        if (!created) serverError = res?.message || res?.error || '';
      } catch (err: any) {
        console.warn('Sync share with Worker:', err);
        serverError = err?.message || '';
      }

      if (!created) {
        showToast(`⚠️ Le lien "${linkName.trim()}" n'a pas pu être créé. ${serverError || 'Veuillez réessayer.'}`);
        if (onComplete) onComplete(null, serverError || "Le lien n'a pas pu être créé. Veuillez réessayer.");
        return;
      }

      // Aligner strictement l'objet local sur l'ID, le shareCode et la shareUrl renvoyés par le serveur (zéro lien 404!)
      const finalServerCode = String(serverRes?.shareCode || shareCode);
      const finalServerShareUrl = String(serverRes?.shareUrl || `${workerUrl}/s/${encodeURIComponent(finalServerCode)}`);
      const confirmedFolder: SharedFolder = {
        ...newFolder,
        id: String(serverRes?.id || folderId),
        shareCode: finalServerCode,
        shareUrl: finalServerShareUrl,
        qrCodeData: String(serverRes?.qrCodeData || finalServerShareUrl),
        totalSize: typeof serverRes?.totalSize === 'number' && serverRes.totalSize > 0 ? serverRes.totalSize : totalSize,
        isPublic: typeof serverRes?.isPublic === 'boolean' ? serverRes.isPublic : newFolder.isPublic,
        allowDownload: typeof serverRes?.allowDownload === 'boolean' ? serverRes.allowDownload : newFolder.allowDownload,
      };

      // 2. Succès confirmé par le serveur : afficher le lien.
      // Les fichiers importés restent dans le menu Partager (D1) pour permettre d'autres créations ou ajouts
      setFolders((prev) => [confirmedFolder, ...prev]);
      setSelectedItemIds([]);
      showToast(`✨ Votre lien "${linkName.trim()}" a été créé avec succès (${validFiles.length} fichier${validFiles.length > 1 ? 's' : ''}) ! Retrouvez-le dans Liens Actifs.`);

      // Actualiser immédiatement la liste depuis D1 (source de vérité) et le cache TanStack Query
      loadUserSharesFromD1().catch(() => { });
      invalidateCloudQueries.shares();
      invalidateCloudQueries.stagingShareFiles();

      if (onComplete) {
        onComplete(confirmedFolder);
      }
    }, 150);
  };

  // Modals state
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [showClearConfirmModal, setShowClearConfirmModal] = useState(false);
  const [activeFolderDetail, setActiveFolderDetail] = useState<SharedFolder | null>(null);

  const [activeQRCodeFolder, setActiveQRCodeFolder] = useState<SharedFolder | null>(null);
  const [itemsToDelete, setItemsToDelete] = useState<string[] | null>(null);
  // Synchronisation temps réel TanStack Query (@tanstack/react-query) depuis Cloudflare D1
  const { data: cloudStagingFiles, isLoading: isLoadingStagingFiles, refetch: refetchStagingFiles } = useStagingShareFiles(user?.id);

  const [uploadedItems, setUploadedItems] = useState<{ id: string; name: string; size: number; type: string; url?: string; r2Key?: string; isImage?: boolean; isUploading?: boolean; isSyncError?: boolean; uploadError?: string }[]>([]);
  const [shareIncompatibleAlert, setShareIncompatibleAlert] = useState<IncompatibleAlertInfo | null>(null);

  // Synchronisation réactive immédiate dès que D1 renvoie les fichiers pour cet utilisateur sur n'importe quel appareil
  // tout en préservant les éléments en cours d'envoi ou en attente de réessai dans UploadQueue
  useEffect(() => {
    if (Array.isArray(cloudStagingFiles)) {
      setUploadedItems((prev) => {
        const serverIds = new Set(cloudStagingFiles.map((f: any) => f.id));
        const inFlight = prev.filter((item) => !serverIds.has(item.id) && UploadQueue.isFileLocked(item.id));
        return [...cloudStagingFiles, ...inFlight];
      });
    }
  }, [cloudStagingFiles]);

  // Synchroniser les événements UploadQueue du menu Partager (terminé, annulé/abandonné, erreur, réessai)
  useEffect(() => {
    const onShareUploaded = (ev: Event) => {
      const d = (ev as CustomEvent)?.detail;
      if (!d?.id) return;
      setUploadedItems((prev) => {
        const exists = prev.some((i) => i.id === d.id);
        if (exists) {
          return prev.map((i) =>
            i.id === d.id
              ? { ...i, url: d.url || i.url, r2Key: d.r2Key || i.r2Key, isUploading: false, isSyncError: false, uploadError: undefined }
              : i
          );
        }
        return [...prev, { id: d.id, name: d.name, size: d.size, type: d.type, url: d.url, r2Key: d.r2Key, isImage: d.isImage, isUploading: false }];
      });
    };
    const onUploadCancelled = (ev: Event) => {
      const d = (ev as CustomEvent)?.detail;
      if (!d?.fileId) return;
      setUploadedItems((prev) => prev.filter((i) => i.id !== d.fileId));
      setSelectedItemIds((prev) => prev.filter((id) => id !== d.fileId));
    };
    const onUploadError = (ev: Event) => {
      const d = (ev as CustomEvent)?.detail;
      if (!d?.fileId) return;
      setUploadedItems((prev) =>
        prev.map((i) => (i.id === d.fileId ? { ...i, isUploading: false, isSyncError: true, uploadError: d.error } : i))
      );
    };
    const onUploadRetrying = (ev: Event) => {
      const d = (ev as CustomEvent)?.detail;
      if (!d?.fileId) return;
      setUploadedItems((prev) =>
        prev.map((i) => (i.id === d.fileId ? { ...i, isUploading: true, isSyncError: false, uploadError: undefined } : i))
      );
    };
    window.addEventListener('studycloud_share_file_uploaded', onShareUploaded);
    window.addEventListener('studycloud_upload_cancelled', onUploadCancelled);
    window.addEventListener('studycloud_upload_error', onUploadError);
    window.addEventListener('studycloud_upload_retrying', onUploadRetrying);
    return () => {
      window.removeEventListener('studycloud_share_file_uploaded', onShareUploaded);
      window.removeEventListener('studycloud_upload_cancelled', onUploadCancelled);
      window.removeEventListener('studycloud_upload_error', onUploadError);
      window.removeEventListener('studycloud_upload_retrying', onUploadRetrying);
    };
  }, []);

  const loadStagingShareFilesFromD1 = useCallback(async () => {
    refetchStagingFiles();
  }, [refetchStagingFiles]);
  const docSpeech = useDocumentSpeech();
  const [activePreviewItemState, setActivePreviewItemState] = useState<{ id: string; name: string; size: number; type: string; url?: string; isImage?: boolean; folderName?: string; lockFullscreen?: boolean } | null>(() => {
    try {
      const raw = localStorage.getItem('studycloud_active_preview_item');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && (parsed.id || parsed.name)) {
          const cleanUrl = typeof parsed.url === 'string' && parsed.url.startsWith('blob:') ? '' : parsed.url;
          const cleanPreviewUrl = typeof parsed.previewUrl === 'string' && parsed.previewUrl.startsWith('blob:') ? '' : parsed.previewUrl;
          return { ...parsed, url: cleanUrl, previewUrl: cleanPreviewUrl, isUploading: false };
        }
      }
    } catch { }
    return null;
  });
  const [previewOwnerTab, setPreviewOwnerTab] = useState<NavigationTab | null>(() => {
    try {
      const saved = localStorage.getItem('studycloud_preview_owner_tab');
      if (saved && ['folders', 'upload', 'share-portal', 'library', 'shared', 'settings', 'publish-file'].includes(saved)) {
        return saved as NavigationTab;
      }
    } catch (e) { }
    return 'folders';
  });
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [isStudySpaceOpen, setIsStudySpaceOpen] = useState<boolean>(() => {
    try {
      if (
        localStorage.getItem('studycloud_is_study_space_open') === 'true' ||
        localStorage.getItem('studycloud_is_assistant_open') === 'true'
      ) {
        return true;
      }
      const rawPreview = localStorage.getItem('studycloud_active_preview_item');
      if (rawPreview) {
        const parsed = JSON.parse(rawPreview);
        if (parsed && (parsed.id || parsed.name)) return true;
      }
    } catch { }
    return false;
  });

  useEffect(() => {
    try {
      if (isStudySpaceOpen) {
        localStorage.setItem('studycloud_is_study_space_open', 'true');
      } else {
        localStorage.removeItem('studycloud_is_study_space_open');
      }
    } catch { }
  }, [isStudySpaceOpen]);

  // Verrouillage strict du défilement global de la page quand l'Espace d'étude / Aperçu est ouvert sur mobile
  useEffect(() => {
    const isModalActive = isStudySpaceOpen || Boolean(activePreviewItemState);
    if (!isModalActive) return;

    const originalOverflow = document.body.style.overflow;
    const originalPosition = document.body.style.position;
    const originalWidth = document.body.style.width;
    const originalHeight = document.body.style.height;
    const originalHtmlOverflow = document.documentElement.style.overflow;

    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.width = '100%';
    document.body.style.height = '100%';
    document.documentElement.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = originalOverflow;
      document.body.style.position = originalPosition;
      document.body.style.width = originalWidth;
      document.body.style.height = originalHeight;
      document.documentElement.style.overflow = originalHtmlOverflow;
    };
  }, [isStudySpaceOpen, Boolean(activePreviewItemState)]);

  const [isStudySpaceFullscreen, setIsStudySpaceFullscreen] = useState(false);

  const setActivePreviewItem = (item: { id: string; name: string; size: number; type: string; url?: string; isImage?: boolean; folderName?: string; lockFullscreen?: boolean } | null) => {
    if (!item) {
      setActivePreviewItemState(null);
      setPreviewOwnerTab(null);
      setIsPreviewLoading(false);
      setIsCenterFullscreen(false);
      setIsStudySpaceFullscreen(false);
      try {
        localStorage.removeItem('studycloud_active_preview_item');
        localStorage.removeItem('studycloud_preview_owner_tab');
      } catch (e) { }
      return;
    }
    setIsPreviewLoading(true);
    setActivePreviewItemState(item);
    const tabOwner = currentTab || 'folders';
    setPreviewOwnerTab(tabOwner);
    try {
      const sanitized = sanitizeItemForStorage(item);
      localStorage.setItem('studycloud_active_preview_item', JSON.stringify(sanitized));
      localStorage.setItem('studycloud_preview_owner_tab', tabOwner);
    } catch (e) { }
    if (item.lockFullscreen) {
      setIsCenterFullscreen(true);
      setMobilePreviewTab(1);
    }
    setTimeout(() => {
      setIsPreviewLoading(false);
    }, 1000);
  };

  // Restauration automatique de la session de lecture vocale après rechargement d'écran
  useEffect(() => {
    const saved = documentSpeechService.getSavedSession();
    if (saved && saved.file && saved.wasPlaying) {
      console.log('[App] Session de lecture active détectée après rechargement pour:', saved.file.name);
      documentSpeechService.restoreSession(saved);
      setActivePreviewItem(saved.file);
      setIsStudySpaceOpen(true);
      setMobilePreviewTab(1);

      // Auto-reprise : tenter de relancer immédiatement
      try {
        documentSpeechService.resume();
      } catch { }

      // Relancer au premier toucher si le navigateur bloque l'autoplay sans interaction préalable
      const handleFirstGesture = () => {
        if (documentSpeechService.getState() === 'paused') {
          documentSpeechService.resume();
        }
      };
      window.addEventListener('pointerdown', handleFirstGesture, { once: true });
      window.addEventListener('touchstart', handleFirstGesture, { once: true });
      window.addEventListener('click', handleFirstGesture, { once: true });
      window.addEventListener('keydown', handleFirstGesture, { once: true });
    }
  }, []);

  // Reconnexion automatique : si l'utilisateur revient dans le menu création alors qu'un fichier était en cours de lecture
  useEffect(() => {
    if (isStudySpaceOpen && !activePreviewItemState && documentSpeechService.hasActiveSession()) {
      const readingFile = documentSpeechService.getActiveFile();
      if (readingFile) {
        setActivePreviewItemState(readingFile);
        setMobilePreviewTab(1);
      }
    }
  }, [isStudySpaceOpen, activePreviewItemState]);

  // Fermer et détacher tout document lorsque l'utilisateur démarre une nouvelle conversation
  useEffect(() => {
    const handleNewConv = () => {
      setActivePreviewItem(null);
    };
    window.addEventListener('studycloud_new_conversation', handleNewConv);
    return () => window.removeEventListener('studycloud_new_conversation', handleNewConv);
  }, []);

  // Synchronise currentTab avec previewOwnerTab si l'Espace d'étude ou un aperçu actif est restauré après rechargement / mise à jour
  useEffect(() => {
    if (isStudySpaceOpen || activePreviewItemState) {
      const targetTab = previewOwnerTab || 'folders';
      if (currentTab !== targetTab) {
        setCurrentTab(targetTab);
      }
    }
  }, []);

  const activePreviewItem = activePreviewItemState;
  const [previewScrollMode, setPreviewScrollMode] = useState<'vertical' | 'horizontal'>(() => {
    try {
      const saved = localStorage.getItem('studycloud_preview_scroll_mode');
      if (saved === 'vertical' || saved === 'horizontal') return saved;
    } catch (e) { }
    return 'vertical';
  });

  useEffect(() => {
    try {
      localStorage.setItem('studycloud_preview_scroll_mode', previewScrollMode);
    } catch (e) { }
  }, [previewScrollMode]);

  const [mobilePreviewTab, setMobilePreviewTab] = useState<0 | 1 | 2>(() => {
    try {
      const saved = localStorage.getItem('studycloud_mobile_preview_tab');
      if (saved === '0' || saved === '1' || saved === '2') {
        return parseInt(saved, 10) as 0 | 1 | 2;
      }
    } catch { }
    return 1;
  });

  useEffect(() => {
    try {
      localStorage.setItem('studycloud_mobile_preview_tab', String(mobilePreviewTab));
    } catch { }
  }, [mobilePreviewTab]);

  useEffect(() => {
    const handleSwitchMobileTab = (e: any) => {
      if (typeof e.detail?.tab === 'number') {
        setMobilePreviewTab(e.detail.tab);
      }
    };
    window.addEventListener('switch-mobile-tab', handleSwitchMobileTab as any);
    return () => window.removeEventListener('switch-mobile-tab', handleSwitchMobileTab as any);
  }, []);

  const navigateToMobilePreviewTab = (tab: 0 | 1 | 2) => {
    setIsCenterFullscreen(false);
    setIsRightFullscreen(false);
    setMobilePreviewTab(tab);
  };
  const [previewLeftWidth, setPreviewLeftWidth] = useState(() => {
    try {
      const saved = localStorage.getItem('studycloud_preview_left_width');
      if (saved) {
        const val = parseFloat(saved);
        if (!isNaN(val)) return Math.min(38, Math.max(23.5, val));
      }
    } catch (e) { }
    return 24;
  });
  const [previewRightWidth, setPreviewRightWidth] = useState(() => {
    try {
      const saved = localStorage.getItem('studycloud_preview_right_width');
      if (saved) return Math.min(48, Math.max(28, parseFloat(saved)));
    } catch (e) { }
    return 38;
  });
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const [isResizingLeft, setIsResizingLeft] = useState(false);
  const [isResizingRight, setIsResizingRight] = useState(false);
  const [isCenterFullscreen, setIsCenterFullscreen] = useState<boolean>(false);
  const [isRightFullscreen, setIsRightFullscreen] = useState(false);
  const [isAssistantOpen, setIsAssistantOpen] = useState<boolean>(() => {
    try {
      return (
        localStorage.getItem('studycloud_is_assistant_open') === 'true' &&
        (localStorage.getItem('studycloud_is_study_space_open') === 'true' ||
          Boolean(localStorage.getItem('studycloud_active_preview_item')))
      );
    } catch { }
    return false;
  });

  useEffect(() => {
    try {
      if (isAssistantOpen) {
        localStorage.setItem('studycloud_is_assistant_open', 'true');
      } else {
        localStorage.removeItem('studycloud_is_assistant_open');
      }
    } catch { }
  }, [isAssistantOpen]);

  // Sauvegarde synchrone de la position exacte (Chat ouvert + Fichier actif au milieu + Onglet) avant rechargement ou mise à jour
  const studyPersistRef = useRef({
    isStudySpaceOpen,
    isAssistantOpen,
    activePreviewItemState,
    previewOwnerTab,
    mobilePreviewTab,
    currentTab,
  });
  studyPersistRef.current = {
    isStudySpaceOpen,
    isAssistantOpen,
    activePreviewItemState,
    previewOwnerTab,
    mobilePreviewTab,
    currentTab,
  };

  useEffect(() => {
    const flushStudySessionState = () => {
      try {
        const snap = studyPersistRef.current;
        if (snap.isStudySpaceOpen || snap.isAssistantOpen || snap.activePreviewItemState) {
          localStorage.setItem('studycloud_is_study_space_open', 'true');
          localStorage.setItem('studycloud_preview_owner_tab', snap.previewOwnerTab || snap.currentTab || 'folders');
          localStorage.setItem('studycloud_mobile_preview_tab', String(snap.mobilePreviewTab));
        }
        if (snap.isAssistantOpen) {
          localStorage.setItem('studycloud_is_assistant_open', 'true');
        }
        if (snap.activePreviewItemState) {
          const sanitized = sanitizeItemForStorage(snap.activePreviewItemState);
          localStorage.setItem('studycloud_active_preview_item', JSON.stringify(sanitized));
        }
      } catch { }
    };
    window.addEventListener('studycloud_before_update_reload', flushStudySessionState);
    window.addEventListener('beforeunload', flushStudySessionState);
    window.addEventListener('pagehide', flushStudySessionState);
    return () => {
      window.removeEventListener('studycloud_before_update_reload', flushStudySessionState);
      window.removeEventListener('beforeunload', flushStudySessionState);
      window.removeEventListener('pagehide', flushStudySessionState);
    };
  }, []);

  // Menu des actions de l'en-tête d'aperçu (3 traits : Horloge, Partager, Télécharger)
  const [isHeaderActionsMenuOpen, setIsHeaderActionsMenuOpen] = useState(false);
  const headerActionsMenuRef = useRef<HTMLDivElement>(null);

  // Gestion du bouton matériel / virtuel retour d'Android (pile LIFO popstate)
  useBackHandler(isHeaderActionsMenuOpen, () => setIsHeaderActionsMenuOpen(false), 'app-header-actions-menu');
  useBackHandler(showClearConfirmModal, () => setShowClearConfirmModal(false), 'app-clear-confirm-modal');
  useBackHandler(showUploadModal, () => setShowUploadModal(false), 'app-upload-modal');
  useBackHandler(Boolean(activeQRCodeFolder), () => setActiveQRCodeFolder(null), 'app-qrcode-modal');
  useBackHandler(Boolean(activeFolderDetail), () => setActiveFolderDetail(null), 'app-folder-detail-modal');
  useBackHandler(showCreateShareLinkModal, () => setShowCreateShareLinkModal(false), 'app-create-share-modal');
  useBackHandler(Boolean(isAssistantOpen && (activePreviewItemState || isStudySpaceOpen)), () => setIsAssistantOpen(false), 'app-preview-assistant');
  useBackHandler(Boolean(activePreviewItemState || isStudySpaceOpen), () => {
    if (!documentSpeechService.isPlaying() && !documentSpeechService.isPaused()) {
      setActivePreviewItem(null);
    } else {
      setActivePreviewItemState(null);
    }
    setIsAssistantOpen(false);
    setIsStudySpaceOpen(false);
  }, 'app-preview-study-space');
  useBackHandler(currentTab !== 'folders', () => setCurrentTab('folders'), 'app-tab-navigation');

  // Fermer le menu des 3 traits de l'en-tête au clic à l'extérieur
  useEffect(() => {
    const handleOutside = (e: MouseEvent | PointerEvent) => {
      if (headerActionsMenuRef.current && !headerActionsMenuRef.current.contains(e.target as Node)) {
        setIsHeaderActionsMenuOpen(false);
      }
    };
    if (isHeaderActionsMenuOpen) {
      document.addEventListener('pointerdown', handleOutside);
      return () => document.removeEventListener('pointerdown', handleOutside);
    }
  }, [isHeaderActionsMenuOpen]);

  // Gestion dynamique et persistance distincte des dimensions du panneau gauche (Mode Fichiers vs Mode Chat Assistant)
  useEffect(() => {
    if (isAssistantOpen) {
      // Sauvegarder la largeur actuelle comme largeur préférée du mode Fichiers
      try {
        localStorage.setItem('studycloud_preview_left_width_files', previewLeftWidth.toString());
      } catch (err) { }

      // Calculer la largeur minimale requise pour le chat (550px pour empêcher tout chevauchement des boutons supérieurs - Image 2)
      const containerWidth = previewContainerRef.current?.getBoundingClientRect().width || window.innerWidth;
      const minChatPx = 550;
      const minChatPct = (minChatPx / Math.max(1, containerWidth)) * 100;

      // Largeur cible : soit la largeur chat précédemment enregistrée, soit au moins 36% / minChatPct (dimensions Image 1)
      let targetPct = 36;
      try {
        const savedChat = localStorage.getItem('studycloud_preview_left_width_chat');
        if (savedChat) {
          const val = parseFloat(savedChat);
          if (!isNaN(val)) targetPct = Math.max(minChatPct, val);
        } else {
          targetPct = Math.max(36, minChatPct);
        }
      } catch (err) {
        targetPct = Math.max(36, minChatPct);
      }

      if (previewLeftWidth < targetPct || previewLeftWidth < minChatPct) {
        const clampedPct = Math.min(48, Math.max(minChatPct, targetPct));
        setPreviewLeftWidth(clampedPct);
        try {
          localStorage.setItem('studycloud_preview_left_width', clampedPct.toString());
        } catch (err) { }
      }
    } else {
      // Retour au mode Fichiers (Image 2) : restaurer la largeur personnalisée des fichiers si elle existe
      try {
        const savedFiles = localStorage.getItem('studycloud_preview_left_width_files');
        if (savedFiles) {
          const val = parseFloat(savedFiles);
          if (!isNaN(val) && val > 0) {
            setPreviewLeftWidth(val);
            localStorage.setItem('studycloud_preview_left_width', val.toString());
          }
        }
      } catch (err) { }
    }
  }, [isAssistantOpen]);

  // Ouverture automatique du chat assistant (au lancement d'un prompt, à la fin d'une réponse IA, etc.)
  useEffect(() => {
    const handleOpenChat = () => {
      setIsAssistantOpen(true);
      setMobilePreviewTab(0);
    };
    window.addEventListener('open-assistant-chat', handleOpenChat);
    window.addEventListener('studycloud-trigger-creation', handleOpenChat);

    const handleOpenAiSubs = () => {
      setActivePreviewItem(null);
      setIsStudySpaceOpen(false);
      handleSetTab('ai-subscriptions');
    };
    const handleOpenAuthenticPricingEvent = (e: any) => {
      const rawTab = e?.detail?.tab;
      const targetTab: 'storage' | 'ai' | 'renewal' =
        rawTab === 'storage' ? 'storage' : rawTab === 'renewal' ? 'renewal' : 'ai';
      setActivePreviewItem(null);
      setIsStudySpaceOpen(false);
      try {
        localStorage.setItem('studycloud_pricing_initial_tab', targetTab === 'storage' ? 'storage' : 'ai');
        localStorage.setItem('unifolder_view_mode', 'abondamment');
      } catch {}
      handleOpenAuthenticPricing(targetTab);
    };
    window.addEventListener('studycloud_open_ai_subscriptions', handleOpenAiSubs);
    window.addEventListener('studycloud_open_authentic_pricing', handleOpenAuthenticPricingEvent);
    return () => {
      window.removeEventListener('open-assistant-chat', handleOpenChat);
      window.removeEventListener('studycloud-trigger-creation', handleOpenChat);
      window.removeEventListener('studycloud_open_ai_subscriptions', handleOpenAiSubs);
      window.removeEventListener('studycloud_open_authentic_pricing', handleOpenAuthenticPricingEvent);
    };
  }, []);

  // Navigation directe vers le vrai menu officiel de tarification intégré dans FoldersView (Image 5)
  const handleOpenAuthenticPricing = (tab: 'storage' | 'ai' | 'renewal' = 'ai') => {
    handleSetTab('folders');
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('studycloud_open_pricing', { detail: { tab } }));
    }, 60);
  };

  // Determine if actually running on a mobile touch screen or desktop
  const [isMobileScreen, setIsMobileScreen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const isTouchMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
      (window.screen.width < 768 && navigator.maxTouchPoints > 1);
    return Boolean(isTouchMobile && window.innerWidth < 768);
  });

  useEffect(() => {
    const handleResize = () => {
      const isTouchMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
        (window.screen.width < 768 && navigator.maxTouchPoints > 1);
      setIsMobileScreen(Boolean(isTouchMobile && window.innerWidth < 768));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const [shareToast, setShareToast] = useState(false);
  const [activeLongPressItem, setActiveLongPressItem] = useState<{ id: string; name: string; size: number; type: string; url?: string; isImage?: boolean } | null>(null);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [replacingItemId, setReplacingItemId] = useState<string | null>(null);

  // Study Timer State
  const [showStudyTimer, setShowStudyTimer] = useState(false);
  const [customHours, setCustomHours] = useState(0);
  const [customMinutes, setCustomMinutes] = useState(5);
  const [customSeconds, setCustomSeconds] = useState(0);
  const [timerDuration, setTimerDuration] = useState(300);
  const [timerLeft, setTimerLeft] = useState(300);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerFinishedAlert, setTimerFinishedAlert] = useState(false);

  // Audio Beep helper for Study Timer
  const playTimerBeep = () => {
    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.4, audioCtx.currentTime);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 1.2);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    let interval: any;
    if (timerRunning) {
      // Déterminer ou récupérer l'heure cible exacte
      let targetTime = parseInt(localStorage.getItem('sc_study_timer_target') || '0', 10);
      if (!targetTime || targetTime <= Date.now()) {
        targetTime = Date.now() + timerLeft * 1000;
        localStorage.setItem('sc_study_timer_target', targetTime.toString());
      }

      const syncStudyTimer = () => {
        const storedTarget = parseInt(localStorage.getItem('sc_study_timer_target') || '0', 10);
        if (!storedTarget) return;
        const remaining = Math.max(0, Math.ceil((storedTarget - Date.now()) / 1000));
        setTimerLeft(remaining);

        if (remaining <= 0) {
          localStorage.removeItem('sc_study_timer_target');
          setTimerRunning(false);
          setTimerFinishedAlert(true);
          setShowStudyTimer(true);
          playTimerBeep();
        }
      };

      // Synchronisation immédiate
      syncStudyTimer();

      interval = setInterval(syncStudyTimer, 500);

      // Réactivation instantanée au retour sur l'écran
      const handleWakeUp = () => syncStudyTimer();
      document.addEventListener('visibilitychange', handleWakeUp);
      window.addEventListener('focus', handleWakeUp);
      window.addEventListener('pageshow', handleWakeUp);

      return () => {
        clearInterval(interval);
        document.removeEventListener('visibilitychange', handleWakeUp);
        window.removeEventListener('focus', handleWakeUp);
        window.removeEventListener('pageshow', handleWakeUp);
      };
    } else {
      localStorage.removeItem('sc_study_timer_target');
    }
  }, [timerRunning]);

  const folderInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const longPressTimer = useRef<NodeJS.Timeout | null>(null);

  const handleTouchStart = (item: { id: string; name: string; size: number; type: string; url?: string; isImage?: boolean }) => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
    longPressTimer.current = setTimeout(() => {
      setActiveLongPressItem(item);
    }, 400);
  };

  const handleTouchMove = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleTouchEnd = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const compressImage = (file: File): Promise<string> => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(e.target?.result as string);

          let width = img.width;
          let height = img.height;
          const maxDim = 1200;

          if (width > height && width > maxDim) {
            height *= maxDim / width;
            width = maxDim;
          } else if (height > maxDim) {
            width *= maxDim / height;
            height = maxDim;
          }

          canvas.width = width;
          canvas.height = height;
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.7));
        };
        img.src = e.target?.result as string;
      };
      reader.readAsDataURL(file);
    });
  };

  useEffect(() => {
    if (!isResizingLeft) return;

    const handleMouseMove = (e: MouseEvent | TouchEvent) => {
      if (!previewContainerRef.current) return;
      const rect = previewContainerRef.current.getBoundingClientRect();
      const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
      const x = clientX - rect.left;
      const percentage = (x / rect.width) * 100;

      // Si le chat est ouvert, le panneau est bloqué à un minimum strict de 495px (dimensions de l'Image 1)
      // pour que les boutons supérieurs (Historique, +, Modèle IA, Langue, Fermer) ne se chevauchent jamais.
      const minLeftPx = isAssistantOpen ? 550 : 320;
      const minLeft = (minLeftPx / rect.width) * 100;
      const minCenter = Math.max(28, (420 / rect.width) * 100);
      const maxLeft = Math.max(minLeft, 100 - previewRightWidth - minCenter);
      const newWidth = Math.min(Math.max(minLeft, percentage), maxLeft);
      setPreviewLeftWidth(newWidth);
      try {
        localStorage.setItem('studycloud_preview_left_width', newWidth.toString());
        if (isAssistantOpen) {
          localStorage.setItem('studycloud_preview_left_width_chat', newWidth.toString());
        } else {
          localStorage.setItem('studycloud_preview_left_width_files', newWidth.toString());
        }
      } catch (err) { }
    };

    const handleMouseUp = () => {
      setIsResizingLeft(false);
      document.body.style.removeProperty('cursor');
      document.body.style.removeProperty('user-select');
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    window.addEventListener('mousemove', handleMouseMove, { passive: false });
    window.addEventListener('touchmove', handleMouseMove, { passive: false });
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('touchend', handleMouseUp);

    return () => {
      document.body.style.removeProperty('cursor');
      document.body.style.removeProperty('user-select');
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('touchmove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('touchend', handleMouseUp);
    };
  }, [isResizingLeft, previewLeftWidth, previewRightWidth, isAssistantOpen]);

  useEffect(() => {
    if (!isResizingRight) return;

    const handleMouseMove = (e: MouseEvent | TouchEvent) => {
      if (!previewContainerRef.current) return;
      const rect = previewContainerRef.current.getBoundingClientRect();
      const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
      const distanceFromRight = rect.right - clientX;
      const percentage = (distanceFromRight / rect.width) * 100;

      const minRight = Math.max(25, (300 / rect.width) * 100);
      const minCenter = Math.max(28, (420 / rect.width) * 100);
      const maxRight = Math.max(minRight, 100 - previewLeftWidth - minCenter);
      const newWidth = Math.min(Math.max(minRight, percentage), maxRight);
      setPreviewRightWidth(newWidth);
      try { localStorage.setItem('studycloud_preview_right_width', newWidth.toString()); } catch (err) { }
    };

    const handleMouseUp = () => {
      setIsResizingRight(false);
      document.body.style.removeProperty('cursor');
      document.body.style.removeProperty('user-select');
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    window.addEventListener('mousemove', handleMouseMove, { passive: false });
    window.addEventListener('touchmove', handleMouseMove, { passive: false });
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('touchend', handleMouseUp);

    return () => {
      document.body.style.removeProperty('cursor');
      document.body.style.removeProperty('user-select');
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('touchmove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('touchend', handleMouseUp);
    };
  }, [isResizingRight, previewLeftWidth, previewRightWidth]);


  const handleReplaceFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0] && replacingItemId) {
      const f = e.target.files[0];
      e.target.value = '';
      const targetItemId = replacingItemId;

      const { validFiles, rejectedFiles } = await validateFilesForStrictSafeMenuAsync([f], 'Partager');
      if (rejectedFiles.length > 0 || validFiles.length === 0) {
        const first = rejectedFiles[0];
        setShareIncompatibleAlert({
          fileName: first?.file?.name || f.name,
          detectedCategory: first?.detectedLabel || 'Format non autorisé',
          menuLabel: 'Partager',
          dedicatedMenu: 'Partager',
          reason: first?.reason || "Le menu Partager bloque les logiciels, APK, dossiers compressés et fichiers dangereux. Seuls les images, vidéos, musiques/audio et documents (PDF, Word, Excel, PowerPoint, texte...) sont autorisés.",
        });
        setReplacingItemId(null);
        setActiveLongPressItem(null);
        return;
      }

      const currentUserId = user?.id || localStorage.getItem('unifolder_user_id') || 'default-user';
      const existingReplaced = uploadedItems.find((item) => item.id === targetItemId);
      const oldReplacedR2Key = existingReplaced?.r2Key || '';
      const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
      const isImg = !isPdf && (f.type.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif)$/i.test(f.name));
      const r2Key = buildShareFileR2Key(currentUserId, targetItemId, f.name);
      const tempUrl = isImg ? URL.createObjectURL(f) : undefined;

      if (oldReplacedR2Key && oldReplacedR2Key !== r2Key) {
        StudyCloudAPI.deleteStagingShareFiles(currentUserId, [], [oldReplacedR2Key]).catch(() => {});
      }

      storeFileBlob(targetItemId, f).catch((err) => console.warn('Erreur stockage IndexedDB:', err));
      setUploadedItems((prev) =>
        prev.map((item) =>
          item.id === targetItemId
            ? { ...item, name: f.name, size: f.size, type: f.type || 'file', url: tempUrl, r2Key, isImage: isImg, isUploading: true, isSyncError: false }
            : item
        )
      );
      setReplacingItemId(null);
      setActiveLongPressItem(null);

      UploadQueue.enqueueShareFiles([
        { id: targetItemId, file: f, userId: currentUserId, r2Key, defaultType: f.type || 'Fichiers', isImage: isImg, previewUrl: tempUrl }
      ]);
    }
  };

  const handleSelectAll = () => {
    const readyItems = uploadedItems.filter((i) => !i.isUploading && !i.isSyncError && !UploadQueue.isFileLocked(i.id));
    if (selectedItemIds.length === readyItems.length) {
      setSelectedItemIds([]);
    } else {
      setSelectedItemIds(readyItems.map((i) => i.id));
    }
    setActiveLongPressItem(null);
  };


  const processAndUploadShareFiles = async (fileList: File[], defaultType: string) => {
    const currentUserId = user?.id || localStorage.getItem('unifolder_user_id') || 'default-user';
    const normType = (defaultType || '').toLowerCase();

    // 1. Détecteur strict par Magic Numbers (même détecteur que Espace Cloud — Image 2)
    // Bloque strictement logiciels (.exe), APK, dossiers compressés/archives (.zip, .rar, .7z...) et fichiers dangereux
    let validFiles: File[] = [];
    if (normType === 'images') {
      const menuCheck = await validateFilesForMenuAsync(fileList, 'images');
      validFiles = menuCheck.validFiles;
      if (menuCheck.rejectedFiles.length > 0) {
        const first = menuCheck.rejectedFiles[0];
        const isWa = isWhatsAppAudio(first.file.name, first.file.type);
        setShareIncompatibleAlert({
          fileName: first.file.name,
          detectedCategory: isWa ? 'Audio (WhatsApp / Vocal)' : (CATEGORY_LABELS[first.detectedCategory] || first.detectedCategory),
          menuLabel: 'Partager (Images)',
          dedicatedMenu: 'Partager',
          reason: first.reason,
        });
      }
    } else if (normType === 'son') {
      const menuCheck = await validateFilesForMenuAsync(fileList, 'audio');
      validFiles = menuCheck.validFiles;
      if (menuCheck.rejectedFiles.length > 0) {
        const first = menuCheck.rejectedFiles[0];
        setShareIncompatibleAlert({
          fileName: first.file.name,
          detectedCategory: CATEGORY_LABELS[first.detectedCategory] || first.detectedCategory,
          menuLabel: 'Partager (Son / Audio)',
          dedicatedMenu: 'Partager',
          reason: first.reason,
        });
      }
    } else {
      const strictCheck = await validateFilesForStrictSafeMenuAsync(fileList, 'Partager');
      validFiles = strictCheck.validFiles;
      if (strictCheck.rejectedFiles.length > 0) {
        const first = strictCheck.rejectedFiles[0];
        setShareIncompatibleAlert({
          fileName: first.file.name,
          detectedCategory: first.detectedLabel,
          menuLabel: 'Partager',
          dedicatedMenu: 'Partager',
          reason: first.reason,
        });
      }
    }

    if (validFiles.length === 0) return;

    const MAX_IMPORT_FILES = 10;
    let filesToProcess = validFiles;
    if (filesToProcess.length > MAX_IMPORT_FILES) {
      setToastMessage(`⚠️ Limite de ${MAX_IMPORT_FILES} fichiers maximum à la fois : seuls les ${MAX_IMPORT_FILES} premiers sont importés.`);
      filesToProcess = filesToProcess.slice(0, MAX_IMPORT_FILES);
    }

    const queueBatch: Array<{
      id: string;
      file: File;
      userId: string;
      r2Key: string;
      defaultType: string;
      isImage: boolean;
      previewUrl?: string;
    }> = [];

    const optimisticEntries: Array<{
      id: string;
      name: string;
      size: number;
      type: string;
      url?: string;
      r2Key?: string;
      isImage?: boolean;
      isUploading?: boolean;
    }> = [];

    for (let i = 0; i < filesToProcess.length; i++) {
      const f = filesToProcess[i];
      const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
      const isImg = !isPdf && (f.type.startsWith('image/') || normType.includes('image') || /\.(jpg|jpeg|png|webp|gif|avif|svg)$/i.test(f.name));
      const id = generateShareFileId(currentUserId);
      const r2Key = buildShareFileR2Key(currentUserId, id, f.name);
      let previewUrl = '';
      if (isImg) {
        try { previewUrl = URL.createObjectURL(f); } catch {}
      }

      optimisticEntries.push({
        id,
        name: f.name,
        size: f.size,
        type: f.type || defaultType,
        url: previewUrl,
        r2Key,
        isImage: isImg,
        isUploading: true,
      });

      queueBatch.push({
        id,
        file: f,
        userId: currentUserId,
        r2Key,
        defaultType,
        isImage: isImg,
        previewUrl,
      });
    }

    setUploadedItems((prev) => [...prev, ...optimisticEntries]);
    setCurrentTab('upload');
    localStorage.setItem('unifolder_current_tab', 'upload');
    setToastMessage(`⏳ Téléversement de ${filesToProcess.length} fichier(s) en cours...`);

    // Envoyer dans UploadQueue unifié (progression, Annuler, Réessayer, Abandonner et verrouillage transparent)
    UploadQueue.enqueueShareFiles(queueBatch);
  };

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>, typeLabel: string) => {
    try {
      if (e.target.files && e.target.files.length > 0) {
        processAndUploadShareFiles(Array.from(e.target.files) as File[], typeLabel);
      }
    } catch (err) {
      console.error(err);
    } finally {
      if (e.target) {
        e.target.value = '';
      }
    }
  };

  const handleFilesDropped = (files: File[]) => {
    try {
      if (files && files.length > 0) {
        processAndUploadShareFiles(files, 'Fichiers');
      }
    } catch (err) {
      console.error(err);
    }
  };
  const [shareImportMode, setShareImportMode] = useState<boolean>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const code = (sp.get('shareImport') || '').trim();
      return /^[a-zA-Z0-9_-]{4,128}$/.test(code);
    } catch {
      return false;
    }
  });

  const [shareId, setShareId] = useState<string | null>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const importCode = (sp.get('shareImport') || '').trim();
      if (/^[a-zA-Z0-9_-]{4,128}$/.test(importCode)) {
        return importCode;
      }
    } catch {}
    const hash = window.location.hash;
    if (hash.startsWith('#share=')) {
      const id = hash.replace('#share=', '').trim();
      if (/^[a-zA-Z0-9_-]{4,128}$/.test(id)) {
        const workerUrl = getWorkerApiUrl().replace(/\/+$/, '');
        window.location.replace(`${workerUrl}/s/${encodeURIComponent(id)}`);
      }
      return null;
    }
    return null;
  });

  const [remoteSharedFolder, setRemoteSharedFolder] = useState<SharedFolder | null>(null);
  const [isLoadingRemoteShare, setIsLoadingRemoteShare] = useState<boolean>(false);
  const [remoteShareError, setRemoteShareError] = useState<boolean>(false);

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash;
      if (hash.startsWith('#share=')) {
        const id = hash.replace('#share=', '').trim();
        if (/^[a-zA-Z0-9_-]{4,128}$/.test(id)) {
          const workerUrl = getWorkerApiUrl().replace(/\/+$/, '');
          window.location.replace(`${workerUrl}/s/${encodeURIComponent(id)}`);
        }
      } else if (!shareImportMode) {
        setShareId(null);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [shareImportMode]);

  // Récupération automatique du dossier partagé depuis Cloudflare D1/R2 si absent localement
  useEffect(() => {
    if (!shareId) {
      setRemoteSharedFolder(null);
      setRemoteShareError(false);
      setIsLoadingRemoteShare(false);
      return;
    }

    const localFolder = folders.find((f) => f.id === shareId || f.shareCode === shareId);
    if (localFolder) {
      setRemoteSharedFolder(localFolder);
      return;
    }

    setIsLoadingRemoteShare(true);
    setRemoteShareError(false);
    StudyCloudAPI.getShareDetail(shareId)
      .then((res) => {
        if (res.success && res.data) {
          const row = res.data;
          const mapped: SharedFolder = {
            id: row.id,
            title: row.title,
            description: row.description || '',
            category: row.category || "Pas d'informations",
            author: row.author_name || 'Étudiant',
            school: row.school || '',
            country: row.country || "Côte d'Ivoire",
            createdAt: row.created_at || new Date().toISOString(),
            files: Array.isArray(row.files)
              ? row.files.map((f: any) => ({
                id: f.id || f.file_id || crypto.randomUUID(),
                name: f.name,
                size: f.size || 0,
                type: f.type || 'file',
                url: f.file_url || f.url || '',
              }))
              : [],
            totalSize: row.total_size || 0,
            downloadsCount: row.downloads_count || 0,
            isPasswordProtected: Boolean(row.is_password_protected),
            viewsCount: row.views_count || 0,
            shareCode: row.share_code,
            shareUrl: `${getWorkerApiUrl().replace(/\/+$/, '')}/s/${row.share_code || row.id}`,
            qrCodeData: row.qr_code_data,
            isPublic: Boolean(row.is_public),
            allowDownload: Boolean(row.allow_download),
          };
          setRemoteSharedFolder(mapped);
        } else {
          setRemoteShareError(true);
        }
      })
      .catch((err) => {
        console.warn('Erreur chargement share distant:', err);
        setRemoteShareError(true);
      })
      .finally(() => {
        setIsLoadingRemoteShare(false);
      });
  }, [shareId, folders]);

  useEffect(() => {
    // Mode 100 % en direct : ne jamais persister unifolder_shares en localStorage
    try {
      localStorage.removeItem('unifolder_shares');
    } catch {}
  }, [folders]);

  useEffect(() => {
    if (isAuthenticated && user?.id) {
      loadUserSharesFromD1();
      loadStagingShareFilesFromD1();
    }
  }, [isAuthenticated, user?.id, loadUserSharesFromD1, loadStagingShareFilesFromD1]);

  useEffect(() => {
    if (currentTab === 'shared' && isAuthenticated && user?.id) {
      loadUserSharesFromD1();
    }
    if (currentTab === 'upload' && isAuthenticated && user?.id) {
      loadStagingShareFilesFromD1();
    }
  }, [currentTab, isAuthenticated, user?.id, loadUserSharesFromD1, loadStagingShareFilesFromD1]);

  useEffect(() => {
    const handleRestore = () => {
      loadUserSharesFromD1().catch(() => {});
    };
    window.addEventListener('unifolder_data_restored', handleRestore);
    return () => window.removeEventListener('unifolder_data_restored', handleRestore);
  }, [loadUserSharesFromD1]);

  useEffect(() => {
    const handleStudyCloudOpenSpace = (e: any) => {
      const file = e.detail?.file || null;
      const folder = e.detail?.folder || null;
      const folderName = e.detail?.folderName || file?.folderName || file?.matiere || folder?.title || null;
      const folderFiles = e.detail?.files || folder?.files || (file ? [file] : []);
      const isFs = !!e.detail?.isFullscreen;

      if (isFs) {
        setIsStudySpaceFullscreen(true);
      }

      if (file) {
        setActivePreviewItem(file);
      } else {
        if (documentSpeechService.hasActiveSession()) {
          setActivePreviewItem(documentSpeechService.getActiveFile());
        } else {
          setActivePreviewItem(null);
        }
      }

      if (folder) {
        setActiveFolderDetail(folder);
      } else if (folderName) {
        setActiveFolderDetail({
          id: `menu-${folderName}`,
          title: folderName,
          description: '',
          category: folderName,
          author: 'StudyCloud',
          school: '',
          country: "Côte d'Ivoire",
          createdAt: new Date().toISOString(),
          files: folderFiles,
          totalSize: 0,
          downloadsCount: 0,
          isPublic: false,
          isPasswordProtected: false,
          viewsCount: 0
        });
      }

      if (folderName && folderFiles.length > 0) {
        try {
          localStorage.setItem(`unifolder_matiere_files_${folderName}`, JSON.stringify(folderFiles));
        } catch (err) { }
      }

      setPreviewOwnerTab('folders');
      setIsStudySpaceOpen(true);
    };

    window.addEventListener('studycloud_open_study_space', handleStudyCloudOpenSpace);
    const handleOpenShopPreview = () => {
      try {
        localStorage.removeItem('studycloud_settings_subview');
        localStorage.setItem('studycloud_library_subtab', 'librairie');
      } catch {}
      setCurrentTab('library');
    };
    window.addEventListener('studycloud_open_shop_preview', handleOpenShopPreview);

    const handleGlobalOpenCreation = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail || (!detail.creation && !detail.creationId)) return;
      try {
        (window as any).__studycloudPendingOpenCreation = {
          creation: detail.creation,
          creationId: detail.creationId,
          ts: Date.now(),
        };
      } catch {}
      setIsClipTokOpen(false);
      setGlobalNotificationsModal((prev) => (prev.open ? { ...prev, open: false } : prev));
      setCurrentTab('folders');
      setPreviewOwnerTab('folders');
      setIsStudySpaceOpen(true);
      setMobilePreviewTab(2);
    };
    window.addEventListener('studycloud-open-creation', handleGlobalOpenCreation);

    return () => {
      window.removeEventListener('studycloud_open_study_space', handleStudyCloudOpenSpace);
      window.removeEventListener('studycloud_open_shop_preview', handleOpenShopPreview);
      window.removeEventListener('studycloud-open-creation', handleGlobalOpenCreation);
    };
  }, []);

  // Maintenir le polling cloud des créations IA actif globalement sur tous les menus tant que l'utilisateur est connecté
  useEffect(() => {
    if (!isAuthenticated) return;
    if (aiBackgroundManager.getRunningCount() > 0) {
      aiBackgroundManager.ensureCloudPollerStarted();
      aiBackgroundManager.syncCloudTasksFromD1();
    }
  }, [isAuthenticated, currentTab, isStudySpaceOpen]);

  const handleAddFolder = (newFolder: SharedFolder) => {
    setFolders((prev) => [newFolder, ...prev]);
    setCurrentTab('folders');
    const userId = user?.id || localStorage.getItem('unifolder_user_id') || 'default-user';
    StudyCloudAPI.createShare({
      id: newFolder.id,
      userId,
      title: newFolder.title,
      description: newFolder.description,
      category: newFolder.category,
      authorName: newFolder.author,
      school: newFolder.school,
      country: newFolder.country,
      isPublic: newFolder.isPublic !== undefined ? newFolder.isPublic : true,
      isPasswordProtected: newFolder.isPasswordProtected,
      totalSize: newFolder.totalSize,
      files: newFolder.files,
      shareCode: newFolder.shareCode,
      shareUrl: newFolder.shareUrl,
      qrCodeData: newFolder.qrCodeData,
    }).catch((e) => console.warn('Sync share to cloud:', e));
  };

  const handleDeleteFolder = async (folderId: string) => {
    setFolders((prev) => prev.filter((f) => f.id !== folderId));
    if (activeFolderDetail?.id === folderId) {
      setActiveFolderDetail(null);
    }
    try {
      await StudyCloudAPI.deleteShare(folderId);
      setToastMessage('✓ Lien de partage et ses fichiers supprimés avec succès.');
      loadUserSharesFromD1();
      invalidateCloudQueries.shares();
    } catch (e) {
      console.warn('Erreur suppression partage:', e);
    }
  };

  const handleIncrementDownload = (folderId: string) => {
    setFolders((prev) =>
      prev.map((f) => (f.id === folderId ? { ...f, downloadsCount: f.downloadsCount + 1 } : f))
    );
  };

  // ─── AUTH GUARDS ─────────────────────────────────────────────────────────────
  // 1. Écran de chargement lors de la vérification du token JWT ou du retour Google / Email
  if (authLoading || isProcessingAuth) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-[#0f0c29]">
        <div className="flex flex-col items-center gap-4">
          <div
            className="w-16 h-16 rounded-2xl flex items-center justify-center shadow-2xl"
            style={{ background: 'linear-gradient(135deg, #1e1b4b, #0f172a)', border: '1px solid rgba(255,255,255,0.1)' }}
          >
            <DnaLogo className="w-10 h-10 drop-shadow-[0_0_8px_rgba(234,88,12,0.5)]" glow={true} />
          </div>
          <div className="w-8 h-8 border-3 border-orange-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-white/80 text-sm font-semibold tracking-wide">
            {isProcessingAuth || 'Initialisation de StudyCloud...'}
          </p>
        </div>
      </div>
    );
  }

  // If viewing a share link (e.g. #share=folder-id or ?shareImport=code once authenticated)
  if (shareId && (!shareImportMode || isAuthenticated)) {
    const clearSharePortalState = () => {
      try {
        if (window.location.search.includes('shareImport=')) {
          window.history.replaceState({}, '', window.location.pathname || '/');
        }
      } catch {}
      window.location.hash = '';
      setShareImportMode(false);
      setShareId(null);
      setRemoteSharedFolder(null);
    };

    if (isLoadingRemoteShare) {
      return (
        <div className="min-h-dvh bg-[#FDFBF7] flex items-center justify-center p-4">
          <div className="bg-[#F5F1E9] border-3 border-stone-800 rounded-2xl p-8 max-w-sm text-center shadow-[6px_6px_0px_0px_#1c1917] flex flex-col items-center gap-3 animate-fadeIn">
            <Loader2 className="w-8 h-8 text-orange-500 animate-spin" />
            <h3 className="text-base font-extrabold text-stone-900">Chargement du document partagé...</h3>
            <p className="text-xs text-stone-600">Chargement de votre document...</p>
          </div>
        </div>
      );
    }
    const targetFolder = remoteSharedFolder || folders.find((f) => f.id === shareId || f.shareCode === shareId);
    if (!targetFolder || remoteShareError) {
      return (
        <div className="min-h-dvh bg-[#FDFBF7] flex items-center justify-center p-4">
          <div className="bg-[#F5F1E9] border-3 border-stone-800 rounded-2xl p-8 max-w-md text-center shadow-[6px_6px_0px_0px_#1c1917]">
            <h2 className="text-xl font-extrabold text-stone-900 mb-2">Dossier introuvable</h2>
            <p className="text-sm text-stone-600 mb-6">Le lien de partage est invalide ou le dossier a été supprimé.</p>
            <button
              onClick={clearSharePortalState}
              className="bg-orange-500 hover:bg-orange-600 text-white font-bold text-xs px-6 py-3 rounded-xl border-2 border-stone-800 shadow-[3px_3px_0px_0px_#1c1917] cursor-pointer"
            >
              Retourner à l'accueil
            </button>
          </div>
        </div>
      );
    }
    return (
      <React.Suspense fallback={<AppViewFallback />}>
        <SharePortalView
          folder={targetFolder}
          onBackToApp={clearSharePortalState}
          onIncrementDownload={handleIncrementDownload}
        />
      </React.Suspense>
    );
  }

  // Portail public de dépôt rapide NoteFlow (accessible sans compte StudyCloud)
  if (noteflowDepotToken) {
    return (
      <React.Suspense fallback={<AppViewFallback />}>
        <SchoolDropPortalView
          dropToken={noteflowDepotToken}
          onOpenInNoteFlow={(tok) => {
            try {
              window.sessionStorage.setItem('studycloud_noteflow_pending_depot_token', tok);
              window.history.replaceState({}, '', '/');
            } catch {}
            setNoteflowDepotToken(null);
            if (isAuthenticated) {
              setCurrentTab('teacher-classes');
            }
          }}
        />
      </React.Suspense>
    );
  }

  // 2. Si non connecté : afficher directement la page de connexion (Google ou Email)
  if (!isAuthenticated) {
    return <AuthPage />;
  }

  // 3. Si mot de passe ou questions de sécurité non définis (ex: premier accès via Google) : configuration de sécurité D'ABORD
  if (needsSecuritySetup) {
    return (
      <React.Suspense fallback={<AppViewFallback />}>
        <GoogleSecuritySetupPage />
      </React.Suspense>
    );
  }

  // 4. Ensuite, questions personnelles d'onboarding (nom, école, filière, niveau, pays, téléphone, photo/logo)
  if (needsOnboarding) {
    return (
      <React.Suspense fallback={<AppViewFallback />}>
        <OnboardingPage />
      </React.Suspense>
    );
  }

  // Filter folders

  const filteredFolders = folders.filter((f) => {
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      f.title.toLowerCase().includes(q) ||
      f.description.toLowerCase().includes(q) ||
      (f.shareCode && f.shareCode.toLowerCase().includes(q)) ||
      f.files.some((file) => file.name.toLowerCase().includes(q));
    const matchesCategory = selectedCategory === 'Tous' || f.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  return (
    <div className={`min-h-dvh ${currentTab === 'folders' ? 'h-dvh max-h-dvh overflow-hidden' : ''} ${isCloudSkyTab ? 'studycloud-clouds-bg' : isProfileTab ? 'studycloud-profile-bg' : currentTab === 'library' ? 'bg-[#F0F4FA]' : currentTab === 'folders' ? 'bg-[#FDFBF7] dark:bg-[#0a0e17]' : 'bg-[#E9D7C9]'} dark:bg-[#0b0f19] flex flex-col md:flex-row font-sans text-stone-900 dark:text-slate-100`}>
      {/* Bannière flottante de statut réseau (carrée, noire, petit nuage barré, sans message supplémentaire) */}
      {networkBanner && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[999999] px-4 py-2.5 rounded-none bg-black text-white border border-zinc-800 shadow-2xl text-xs sm:text-sm font-semibold flex items-center gap-2 pointer-events-none transition-all duration-300 animate-in fade-in slide-in-from-top-4 whitespace-nowrap"
        >
          <CloudOff className="w-4 h-4 text-white shrink-0" />
          <span>{networkBanner.message}</span>
        </div>
      )}

      {/* Sidebar (Desktop & Mobile Nav) */}
      <Sidebar
        currentTab={currentTab}
        setTab={handleSetTab}
        foldersCount={folders.length}
        onOpenUpload={() => setShowUploadModal(true)}
        publishStatus={publishStatus}
      />

      {/* Main Content Area */}
      <div className={`flex-1 min-w-0 max-w-full flex flex-col ${currentTab === 'folders' || currentTab === 'teacher-classes' || currentTab === 'my-subscriptions' ? 'h-dvh max-h-dvh overflow-hidden pb-0 md:pb-0 md:h-auto md:max-h-none md:overflow-visible' : currentTab === 'library' ? 'min-h-dvh pb-0' : 'min-h-dvh pb-20 md:pb-0'} ${viewerExpandLevel >= 2 ? 'md:ml-0' : 'md:ml-64'} ${isCloudSkyTab || isProfileTab || currentTab === 'teacher-classes' || currentTab === 'my-subscriptions' ? 'bg-transparent' : currentTab === 'library' ? 'bg-[#FAF8F6]' : currentTab === 'folders' ? 'bg-transparent' : 'bg-[#E9D7C9]'} dark:bg-[#0b0f19]`}>
        <main className={`flex-1 min-w-0 max-w-full ${currentTab === 'library' || isCloudSkyTab || currentTab === 'folders' || currentTab === 'teacher-classes' || currentTab === 'my-subscriptions' ? 'p-0 w-full h-full overflow-hidden' : isProfileTab ? 'p-0 w-full h-full min-h-full flex flex-col overflow-y-auto' : 'p-6 md:p-8 max-w-7xl w-full mx-auto'}`}>
          {/* Onglets principaux en Keep-Alive persistant : affichage instantané (0 ms) sans aucun chargement */}
          {mountedCoreTabs.folders && (
            <div className={currentTab === 'folders' ? 'contents' : 'hidden'}>
              <FoldersView
                isActive={currentTab === 'folders' && !isClipTokVisible}
                onOpenUpload={() => setShowUploadModal(true)}
                setTab={handleSetTab}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                setActivePreviewItem={setActivePreviewItem}
                activePreviewItem={activePreviewItemState}
                onImportFile={() => {
                  handleSetTab('upload');
                }}
                onOpenPublishView={() => {
                  handleSetTab('publish-file');
                }}
                onOpenStudySpace={(file?: any, folderName?: string, folderFiles?: any[], isFullscreen?: boolean) => {
                  if (isFullscreen) {
                    setIsStudySpaceFullscreen(true);
                  }
                  if (file) {
                    setActivePreviewItem(file);
                  } else {
                    setActivePreviewItem(null);
                  }
                  if (folderName) {
                    const files = folderFiles || (file ? [file] : []);
                    setActiveFolderDetail({
                      id: `menu-${folderName}`,
                      title: folderName,
                      description: '',
                      category: folderName,
                      author: 'StudyCloud',
                      school: '',
                      country: "Côte d'Ivoire",
                      createdAt: new Date().toISOString(),
                      files,
                      totalSize: 0,
                      downloadsCount: 0,
                      isPublic: false,
                      isPasswordProtected: false,
                      viewsCount: 0
                    });
                    try {
                      localStorage.setItem(`unifolder_matiere_files_${folderName}`, JSON.stringify(files));
                    } catch (err) { }
                  }
                  setPreviewOwnerTab('folders');
                  setIsStudySpaceOpen(true);
                }}
                onOpenCreateShareLink={(items) => {
                  handleOpenExternalCreateShareLink(items);
                }}
                onOpenClipChat={handleOpenClipChatFromHome}
                clipChatUnreadCount={clipTokBadgeDismissed ? 0 : clipTokUnreadCount}
              />
            </div>
          )}

          {mountedCoreTabs.upload && (
            <div className={currentTab === 'upload' ? 'contents' : 'hidden'}>
              <UploadView
                currentTab={currentTab}
                setTab={handleSetTab}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                onOpenUploadModal={() => setShowUploadModal(true)}
                onOpenAddMenu={() => setShowAddMenu(true)}
                onOpenClearConfirm={(targetIds) => {
                  if (uploadedItems.length > 0) {
                    setItemsToDelete(targetIds && targetIds.length > 0 ? targetIds : null);
                    setShowClearConfirmModal(true);
                  }
                }}
                onOpenCreateShareLink={(items) => {
                  setIsExternalShareActive(false);
                  setExternalShareUploadedR2Keys([]);
                  if (items && items.length > 0) {
                    setShareModalTargetItems(items);
                    setShareModalInitialName(
                      items.length === 1 ? items[0].name.replace(/\.[^/.]+$/, '') : `Partage (${items.length} fichiers)`
                    );
                  } else {
                    setShareModalTargetItems(null);
                    setShareModalInitialName('');
                  }
                  setShowCreateShareLinkModal(true);
                }}
                uploadedItems={uploadedItems}
                setUploadedItems={setUploadedItems}
                selectedItemIds={selectedItemIds}
                setSelectedItemIds={setSelectedItemIds}
                setActivePreviewItem={setActivePreviewItem}
                activeLongPressItem={activeLongPressItem}
                setActiveLongPressItem={setActiveLongPressItem}
                handleFilesSelected={handleFilesSelected}
                handleReplaceFileSelected={handleReplaceFileSelected}
                replaceInputRef={replaceInputRef}
                handleTouchStart={handleTouchStart}
                handleTouchMove={handleTouchMove}
                handleTouchEnd={handleTouchEnd}
                handleSelectAll={handleSelectAll}
                setReplacingItemId={setReplacingItemId}
                onFilesDropped={handleFilesDropped}
                isLoading={isLoadingStagingFiles}
              />
            </div>
          )}

          {mountedCoreTabs.shared && (
            <div className={currentTab === 'shared' ? 'contents' : 'hidden'}>
              <SharedLinksView
                isActive={currentTab === 'shared'}
                folders={folders}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                onSelectFolder={(folder) => setActiveFolderDetail(folder)}
                onOpenQR={(folder) => setActiveQRCodeFolder(folder)}
                onDeleteFolder={handleDeleteFolder}
                setFolders={setFolders}
                isLoading={isLoadingShares}
                onRefresh={loadUserSharesFromD1}
                userId={user?.id || localStorage.getItem('unifolder_user_id') || undefined}
              />
            </div>
          )}

          {mountedCoreTabs.settings && (
            <div className={currentTab === 'settings' ? 'contents' : 'hidden'}>
              <SettingsView isActive={currentTab === 'settings'} />
            </div>
          )}

          <LazyViewErrorBoundary key={currentTab} onBack={() => handleSetTab('folders')}>
          <React.Suspense fallback={<AppViewFallback />}>
          {mountedCoreTabs.library && (
            <div className={currentTab === 'library' ? 'contents' : 'hidden'}>
              <LibraryView
                folders={folders}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                onSelectFolder={(folder) => setActiveFolderDetail(folder)}
                setActivePreviewItem={setActivePreviewItem}
                onOpenCreateShareLink={(items) => {
                  handleOpenExternalCreateShareLink(items);
                }}
                clipTokUnreadCount={clipTokBadgeDismissed ? 0 : clipTokUnreadCount}
                onOpenClipTok={handleOpenClipTok}
              />
            </div>
          )}

          {currentTab === 'teacher-classes' && (
            <AppAccessGate
              appKey="moyennes"
              fallbackTitle="Moyennes (Espace Enseignant)"
              onBack={() => handleSetTab('folders')}
            >
              <LazyViewErrorBoundary onBack={() => handleSetTab('folders')}>
                <React.Suspense fallback={<div className="w-full h-full min-h-[60vh] flex items-center justify-center"><div className="w-10 h-10 border-4 border-cyan-500 border-t-transparent rounded-full animate-spin"></div></div>}>
                  <TeacherClassesView
                    onBack={() => handleSetTab('folders')}
                    user={user}
                  />
                </React.Suspense>
              </LazyViewErrorBoundary>
            </AppAccessGate>
          )}

          {mountedCoreTabs['ai-subscriptions'] && (
            <div className={currentTab === 'ai-subscriptions' ? 'contents' : 'hidden'}>
              <AiSubscriptionsView
                onBack={() => handleSetTab('folders')}
                onOpenPricing={(tab = 'ai') => handleOpenAuthenticPricing(tab as 'ai' | 'renewal' | 'storage')}
              />
            </div>
          )}

          {mountedCoreTabs['storage-menu'] && (
            <div className={currentTab === 'storage-menu' ? 'contents' : 'hidden'}>
              <StorageMenuView
                onBack={() => handleSetTab('folders')}
                onOpenPricing={(tab = 'storage') => handleOpenAuthenticPricing(tab as 'ai' | 'renewal' | 'storage')}
              />
            </div>
          )}

          {mountedCoreTabs['my-subscriptions'] && (
            <div className={currentTab === 'my-subscriptions' ? 'contents' : 'hidden'}>
              <MySubscriptionsView
                user={user}
                initialSection={subscriptionsInitialSection}
                onBack={() => handleSetTab('folders')}
                onOpenRenewTarget={(productType, appKey) => {
                  if (productType === 'storage') {
                    handleOpenAuthenticPricing('storage');
                  } else if (productType === 'ai') {
                    handleOpenAuthenticPricing('ai');
                  } else if (appKey === 'moyennes') {
                    handleSetTab('teacher-classes');
                  } else {
                    handleSetTab('folders');
                  }
                }}
              />
            </div>
          )}

          {/* Persistent PublishFileView: mounted on first visit, keeps in-progress uploads, drafts, rejected files & status intact */}
          {(hasOpenedPublishView || currentTab === 'publish-file') && (
            <div className={currentTab === 'publish-file' ? 'contents' : 'hidden'}>
              <PublishFileView
                onBack={() => {
                  setPublishStatus(null);
                  handleSetTab('folders');
                }}
                onPublish={() => {
                  // Ne PAS rediriger vers Ressources : rester où l'utilisateur se trouve
                  window.dispatchEvent(new Event('studycloud_refresh_published_docs'));
                }}
                onStatusChange={setPublishStatus}
              />
            </div>
          )}
          </React.Suspense>
          </LazyViewErrorBoundary>
        </main>
      </div>

      {/* Floating pill when publication is in progress or has draft files and user is on another menu */}
      {currentTab !== 'publish-file' && (publishStatus?.isPublishing || publishStatus?.hasFiles) && (
        <div className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-50 animate-in slide-in-from-bottom-3 duration-200 pointer-events-auto">
          <button
            onClick={() => handleSetTab('publish-file')}
            className="flex items-center gap-3 px-4 py-2.5 bg-[#2D4A3E] hover:bg-[#1e332a] text-white font-bold text-xs rounded-2xl border-2 border-stone-800 shadow-[3px_3px_0px_0px_#1c1917] transition-all cursor-pointer active:translate-x-0.5 active:translate-y-0.5 group"
          >
            <div className="relative flex items-center justify-center">
              <div className={`w-3 h-3 rounded-full ${publishStatus.isPublishing ? 'bg-amber-400 animate-ping' : 'bg-emerald-400'}`} />
              <div className={`absolute w-2 h-2 rounded-full ${publishStatus.isPublishing ? 'bg-amber-400' : 'bg-emerald-400'}`} />
            </div>
            <div className="text-left">
              <div className="text-[10px] text-emerald-200 uppercase font-black tracking-wider">
                {publishStatus.isPublishing ? 'Publication en cours' : 'Publication en attente'}
              </div>
              <div className="text-xs font-bold text-white max-w-[200px] truncate">
                {publishStatus.progress || 'Cliquez pour ouvrir'}
              </div>
            </div>
            <span className="bg-emerald-950/80 px-2 py-1 rounded-lg text-[10px] font-bold border border-emerald-400/30 text-emerald-100 group-hover:bg-emerald-900">
              Ouvrir →
            </span>
          </button>
        </div>
      )}

      {/* Modals */}
      {showAddMenu && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/30 backdrop-blur-xs animate-fadeIn">
          <div className="bg-[#FDFBF7] border-3 border-stone-800 rounded-3xl p-6 w-full max-w-sm shadow-[8px_8px_0px_0px_#1c1917] space-y-4 relative">
            <div className="flex items-center justify-between pb-3 border-b-2 border-stone-300">
              <h3 className="font-extrabold text-lg text-stone-900">Choisir une option</h3>
              <button
                onClick={() => setShowAddMenu(false)}
                className="p-1.5 hover:bg-stone-200 rounded-lg text-stone-700 border-2 border-stone-800 bg-[#F5F1E9] shadow-[2px_2px_0px_0px_#1c1917]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              {[
                { id: 'dossier', label: 'Dossier', icon: FolderPlus, color: 'bg-amber-100 hover:bg-amber-200 text-amber-900' },
                { id: 'fichiers', label: 'Fichiers', icon: Upload, color: 'bg-blue-100 hover:bg-blue-200 text-blue-900' },
                { id: 'images', label: 'Images', icon: Upload, color: 'bg-emerald-100 hover:bg-emerald-200 text-emerald-900' },
                { id: 'son', label: 'Son', icon: Upload, color: 'bg-purple-100 hover:bg-purple-200 text-purple-900' },
              ].map((opt) => {
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    onClick={() => {
                      setShowAddMenu(false);
                      if (opt.id === 'dossier') {
                        folderInputRef.current?.click();
                      } else if (opt.id === 'fichiers') {
                        fileInputRef.current?.click();
                      } else if (opt.id === 'images') {
                        imageInputRef.current?.click();
                      } else if (opt.id === 'son') {
                        audioInputRef.current?.click();
                      }
                    }}
                    className={`${opt.color} flex flex-col items-center justify-center p-4 rounded-2xl border-2 border-stone-800 shadow-[3px_3px_0px_0px_#1c1917] active:translate-x-0.5 active:translate-y-0.5 transition-all font-bold text-xs gap-2`}
                  >
                    <Icon className="w-6 h-6" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {showClearConfirmModal && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/30 backdrop-blur-xs animate-fadeIn">
          <div className="bg-[#FDFBF7] border-3 border-stone-800 rounded-3xl p-6 w-full max-w-sm shadow-[8px_8px_0px_0px_#1c1917] space-y-4 relative">
            <div className="flex items-center justify-between pb-3 border-b-2 border-stone-300">
              <h3 className="font-extrabold text-lg text-stone-900">
                {itemsToDelete && itemsToDelete.length < uploadedItems.length ? 'Supprimer la sélection' : 'Nouveau partage'}
              </h3>
              <button
                onClick={() => {
                  setShowClearConfirmModal(false);
                  setItemsToDelete(null);
                }}
                className="p-1.5 hover:bg-stone-200 rounded-lg text-stone-700 border-2 border-stone-800 bg-[#F5F1E9] shadow-[2px_2px_0px_0px_#1c1917]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs font-medium text-stone-700 leading-relaxed">
              {itemsToDelete && itemsToDelete.length < uploadedItems.length
                ? `Voulez-vous supprimer les ${itemsToDelete.length} élément(s) sélectionné(s) ? La vérification du lien sera effectuée pour chaque élément.`
                : "Voulez-vous couper l'affichage de ces fichiers et commencer un nouveau partage ? Les fichiers associés à un lien actif resteront disponibles pour vos destinataires, et les fichiers non liés seront définitivement supprimés."}
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                onClick={() => {
                  setShowClearConfirmModal(false);
                  setItemsToDelete(null);
                }}
                className="px-4 py-2 bg-[#F5F1E9] hover:bg-stone-200 text-stone-800 font-bold text-xs rounded-xl border-2 border-stone-800 shadow-[2px_2px_0px_0px_#1c1917] cursor-pointer"
              >
                Annuler
              </button>
              <button
                onClick={async () => {
                  const currentUserId = user?.id || localStorage.getItem('unifolder_user_id') || 'default-user';
                  const targetIds = itemsToDelete && itemsToDelete.length > 0 ? itemsToDelete : undefined;
                  const isAll = !targetIds || targetIds.length >= uploadedItems.length;

                  // Récupérer les r2Keys et les IDs uniques des fichiers pour vérification stricte côté Worker
                  const filesToCheck = isAll ? uploadedItems : uploadedItems.filter(i => targetIds?.includes(i.id));
                  const targetR2Keys = filesToCheck.map((f: any) => f.r2Key || f.r2_key).filter(Boolean);
                  const targetFileIds = filesToCheck.map((f: any) => f.id).filter(Boolean);

                  // Supprimer les fichiers temporaires de staging avec vérification côté serveur
                  await StudyCloudAPI.deleteStagingShareFiles(currentUserId, targetFileIds, targetR2Keys).catch(() => { });
                  invalidateCloudQueries.stagingShareFiles();

                  if (isAll) {
                    setUploadedItems([]);
                    setSelectedItemIds([]);
                    try {
                      localStorage.removeItem(`unifolder_uploaded_items_${currentUserId}`);
                      localStorage.removeItem('unifolder_uploaded_items');
                    } catch (e) { }
                    setToastMessage('✓ Fichiers effacés. Vous pouvez commencer un nouveau partage.');
                  } else {
                    const remaining = uploadedItems.filter((i) => !targetIds!.includes(i.id));
                    setUploadedItems(remaining);
                    setSelectedItemIds((prev) => prev.filter((id) => !targetIds!.includes(id)));
                    try {
                      localStorage.removeItem(`unifolder_uploaded_items_${currentUserId}`);
                      localStorage.removeItem('unifolder_uploaded_items');
                    } catch (e) { }
                    setToastMessage(`✓ ${targetIds!.length} fichier(s) supprimé(s).`);
                  }

                  setShowClearConfirmModal(false);
                  setItemsToDelete(null);
                }}
                className="px-4 py-2 bg-red-500 hover:bg-red-600 text-white font-bold text-xs rounded-xl border-2 border-stone-800 shadow-[2px_2px_0px_0px_#1c1917] cursor-pointer"
              >
                Supprimer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hidden file and folder pickers */}
      <input
        type="file"
        ref={folderInputRef}
        style={{ display: 'none' }}
        {...({ webkitdirectory: '', directory: '' } as any)}
        multiple
        onChange={(e) => handleFilesSelected(e, 'Dossier')}
      />
      <input
        type="file"
        ref={fileInputRef}
        style={{ display: 'none' }}
        multiple
        onChange={(e) => handleFilesSelected(e, 'Fichiers')}
      />
      <input
        type="file"
        ref={imageInputRef}
        style={{ display: 'none' }}
        accept="image/*"
        multiple
        onChange={(e) => handleFilesSelected(e, 'Images')}
      />
      <input
        type="file"
        ref={audioInputRef}
        style={{ display: 'none' }}
        accept="audio/mpeg,audio/wav,audio/ogg,audio/aac,audio/flac,audio/mp4,audio/x-m4a"
        multiple
        onChange={(e) => handleFilesSelected(e, 'Son')}
      />

      {showUploadModal && (
        <UploadModal
          onClose={() => setShowUploadModal(false)}
          onAddFolder={handleAddFolder}
        />
      )}

      {toastMessage &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[9999999] bg-emerald-900/95 border-2 border-emerald-500 text-white px-5 py-3 rounded-xl shadow-2xl flex items-center justify-between gap-4 animate-fadeIn w-[90%] max-w-sm backdrop-blur-md">
            <p className="text-xs font-bold leading-relaxed">{toastMessage}</p>
            <button
              onClick={() => setToastMessage(null)}
              className="p-1 hover:bg-emerald-800 rounded-lg text-emerald-200 hover:text-white transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>,
          document.body
        )}

      {activeFolderDetail && !activeFolderDetail.id?.startsWith('menu-') && (
        <FolderDetailModal
          folder={activeFolderDetail}
          onClose={() => setActiveFolderDetail(null)}
          setActivePreviewItem={setActivePreviewItem}
          onOpenQR={(f) => {
            setActiveFolderDetail(null);
            setActiveQRCodeFolder(f);
          }}
        />
      )}

      {activeQRCodeFolder && (
        <QRCodeModal
          folderTitle={activeQRCodeFolder.title}
          shareUrl={activeQRCodeFolder.shareUrl || `${getWorkerApiUrl().replace(/\/+$/, '')}/s/${activeQRCodeFolder.shareCode || activeQRCodeFolder.id}`}
          shareCode={activeQRCodeFolder.shareCode}
          country={activeQRCodeFolder.country}
          isPublic={activeQRCodeFolder.isPublic}
          onClose={() => setActiveQRCodeFolder(null)}
        />
      )}

      {(isStudySpaceOpen || activePreviewItem) && (previewOwnerTab ? previewOwnerTab === currentTab : currentTab === 'folders') && (
        <div className={`fixed inset-0 left-0 right-0 z-[99999] ${isAssistantOpen && mobilePreviewTab === 0 ? 'bg-[#1e2024]' : 'bg-[#FDFBF7] dark:bg-[#0b0f19]'
          } flex flex-col animate-fadeIn overflow-hidden`}>
          {/* Top Header Bar - Solid Dark #070a13 */}
          <div className="fixed top-0 left-0 right-0 z-50 bg-[#FDFBF7] dark:bg-[#070a13] h-[44px] py-1 px-3 md:px-6 border-b-2 border-stone-800 dark:border-[#1e293b] shadow-sm flex items-center justify-between gap-2">
            {/* Left: Bouton Retour (Normal sur Ordinateur md+, réduit sur Téléphone) */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={() => {
                  if (!documentSpeechService.isPlaying() && !documentSpeechService.isPaused()) {
                    setActivePreviewItem(null);
                  } else {
                    // Laisser la lecture vocale continuer en tâche de fond !
                    setActivePreviewItemState(null);
                  }
                  setIsAssistantOpen(false);
                  setIsStudySpaceOpen(false);
                  setActiveFolderDetail(null);
                  setIsStudySpaceFullscreen(false);
                  safeLocalStorageRemove('studycloud_is_assistant_open');
                  safeLocalStorageRemove('studycloud_current_conversation_id');
                }}
                className="flex items-center gap-1 px-2 py-0.5 md:px-2.5 md:py-1 bg-white dark:bg-[#1e293b] hover:bg-stone-100 dark:hover:bg-[#283852] text-stone-900 dark:text-white font-extrabold text-[10px] md:text-xs rounded-md md:rounded-lg border-[1.5px] md:border-2 border-stone-800 dark:border-[#334155] shadow-[1px_1px_0px_0px_#1c1917] dark:shadow-none active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer touch-manipulation shrink-0"
                title="Retour"
              >
                <ArrowLeft className="w-3 h-3 md:w-3.5 md:h-3.5 text-stone-900 dark:text-white shrink-0" />
                <span>Retour</span>
              </button>
            </div>

            {/* Center: Sur Ordinateur -> Titre du fichier ou "Menu de création" | Sur Téléphone -> Les 3 boutons de navigation */}
            <div className="flex-1 flex items-center justify-center gap-1 sm:gap-2 px-1 min-w-0" id="studycloud-top-center-zone">
              {/* Sur Ordinateur (Desktop md+) : Titre du fichier ou "Menu de création" */}
              <div className="hidden md:flex items-center justify-center gap-2 overflow-hidden px-2 min-w-0">
                <p className="text-xs lg:text-sm font-bold text-stone-900 dark:text-white leading-tight truncate overflow-hidden text-ellipsis text-center max-w-xs lg:max-w-md shrink">
                  {activePreviewItem ? activePreviewItem.name : "Menu de création"}
                </p>
              </div>

              {/* Sur Téléphone (Mobile uniquement : md:hidden) : 3 boutons séparés (Menu, Aperçu fichier, Studio) avec sélection douce et lumineuse */}
              <div className="flex md:hidden items-center p-1 rounded-xl bg-stone-200/60 dark:bg-zinc-800/80 border border-stone-300/80 dark:border-zinc-700 shadow-inner gap-1.5 sm:gap-2">
                {/* 1. Menu Actuel (Fichiers & Espace d'étude) */}
                <button
                  type="button"
                  onClick={() => navigateToMobilePreviewTab(0)}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] sm:text-[11px] transition-all duration-200 cursor-pointer touch-manipulation ${mobilePreviewTab === 0
                    ? 'bg-amber-400/25 dark:bg-amber-400/20 text-amber-950 dark:text-amber-200 border border-amber-400/80 dark:border-amber-400/70 shadow-[0_0_12px_rgba(251,191,36,0.45)] font-black ring-1 ring-amber-400/40'
                    : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-white border border-stone-300/40 dark:border-zinc-700/40 bg-white/40 dark:bg-zinc-900/30 font-bold'
                    }`}
                  title="Menu actuel (Fichiers & Assistant)"
                >
                  <Folder className="w-3 h-3 shrink-0" />
                  <span>Menu</span>
                </button>

                {/* 2. Menu Aperçu fichier */}
                <button
                  type="button"
                  onClick={() => navigateToMobilePreviewTab(1)}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] sm:text-[11px] transition-all duration-200 cursor-pointer touch-manipulation whitespace-nowrap ${mobilePreviewTab === 1
                    ? 'bg-amber-400/25 dark:bg-amber-400/20 text-amber-950 dark:text-amber-200 border border-amber-400/80 dark:border-amber-400/70 shadow-[0_0_12px_rgba(251,191,36,0.45)] font-black ring-1 ring-amber-400/40'
                    : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-white border border-stone-300/40 dark:border-zinc-700/40 bg-white/40 dark:bg-zinc-900/30 font-bold'
                    }`}
                  title="Aperçu du fichier / Document"
                >
                  <FileText className="w-3 h-3 shrink-0" />
                  <span>Aperçu fichier</span>
                </button>

                {/* 3. Menu Studio de création */}
                <button
                  type="button"
                  onClick={() => navigateToMobilePreviewTab(2)}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] sm:text-[11px] transition-all duration-200 cursor-pointer touch-manipulation ${mobilePreviewTab === 2
                    ? 'bg-amber-400/25 dark:bg-amber-400/20 text-amber-950 dark:text-amber-200 border border-amber-400/80 dark:border-amber-400/70 shadow-[0_0_12px_rgba(251,191,36,0.45)] font-black ring-1 ring-amber-400/40'
                    : 'text-stone-600 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-white border border-stone-300/40 dark:border-zinc-700/40 bg-white/40 dark:bg-zinc-900/30 font-bold'
                    }`}
                  title="Studio de création"
                >
                  <Layers className="w-3 h-3 shrink-0" />
                  <span>Studio</span>
                </button>
              </div>

              <div id="studycloud-top-audio-portal" className="hidden md:flex items-center shrink-0" />
            </div>

            {/* Right: Sur Ordinateur -> Boutons originaux directs (Horloge, Partager, Télécharger) | Sur Téléphone -> Bouton 3 traits avec sous-menu */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Bouton Musique */}
              <HeaderMelodyControl compact={true} />

              {/* Version Ordinateur (Desktop md+) : Taille en Mo + Boutons Horloge, Partager, Télécharger */}
              <div className="hidden md:flex items-center gap-2 shrink-0">
                {activePreviewItem?.size ? (
                  <span className="text-[10px] text-stone-600 dark:text-slate-300 font-semibold px-1">
                    {(() => {
                      const bytes = activePreviewItem.size;
                      if (!bytes) return '0 o';
                      const k = 1024;
                      const sizes = ['o', 'Ko', 'Mo', 'Go'];
                      const i = Math.floor(Math.log(bytes) / Math.log(k));
                      return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
                    })()}
                  </span>
                ) : null}

                {/* Clock / Study Timer Button */}
                <button
                  type="button"
                  onClick={() => setShowStudyTimer(true)}
                  className={`px-2 py-1 rounded-lg border-2 border-stone-800 shadow-[1px_1px_0px_0px_#1c1917] active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer flex items-center justify-center gap-1.5 ${timerRunning
                    ? 'bg-amber-400 text-stone-950 border-stone-900 animate-pulse'
                    : timerLeft < timerDuration
                      ? 'bg-amber-100 text-amber-900 border-stone-800'
                      : 'bg-white hover:bg-stone-100 text-stone-900'
                    }`}
                  title="Minuteur d'étude"
                >
                  <Clock className={`w-3.5 h-3.5 shrink-0 ${timerRunning ? 'text-stone-950' : 'text-blue-600'}`} />
                  <span className="text-xs font-extrabold leading-none text-center">
                    {timerRunning || timerLeft < timerDuration
                      ? formatTimerDisplay(timerLeft)
                      : 'Horloge'}
                  </span>
                </button>

                {activePreviewItem && (
                  <>
                    {/* Share Button */}
                    <button
                      type="button"
                      onClick={() => handleOpenExternalCreateShareLink([activePreviewItem])}
                      className="px-2 py-1 bg-white hover:bg-stone-100 text-stone-900 rounded-lg border-2 border-stone-800 shadow-[1px_1px_0px_0px_#1c1917] active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer flex items-center justify-center gap-1 shrink-0"
                      title="Créer un lien de partage pour ce document"
                    >
                      <Share2 className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                      <span className="text-xs font-extrabold leading-none text-center">
                        Partager
                      </span>
                    </button>

                    {/* Download Button */}
                    <button
                      type="button"
                      onClick={() => {
                        const content = activePreviewItem.url || `Ceci est le fichier ${activePreviewItem.name} téléchargé depuis UniFolder Share.`;
                        const blob = activePreviewItem.url && (activePreviewItem.url.startsWith('data:') || activePreviewItem.url.startsWith('blob:') || activePreviewItem.url.startsWith('http'))
                          ? fetch(activePreviewItem.url).then(r => r.blob()).catch(() => new Blob([content], { type: 'text/plain;charset=utf-8' }))
                          : Promise.resolve(new Blob([content], { type: 'text/plain;charset=utf-8' }));
                        blob.then((b) => {
                          const url = URL.createObjectURL(b);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = activePreviewItem.name;
                          document.body.appendChild(a);
                          a.click();
                          document.body.removeChild(a);
                          URL.revokeObjectURL(url);
                        });
                      }}
                      className="px-2.5 py-1 bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-xs rounded-lg border-2 border-stone-800 shadow-[1px_1px_0px_0px_#1c1917] active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer flex items-center gap-1 shrink-0"
                      title="Télécharger le fichier"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>Télécharger</span>
                    </button>
                  </>
                )}
              </div>

              {/* Version Téléphone (Mobile uniquement : md:hidden) : Bouton 3 traits avec sous-menu latéral */}
              <div className="flex md:hidden relative" ref={headerActionsMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsHeaderActionsMenuOpen(prev => !prev)}
                  className={`p-1.5 rounded-md border-[1.5px] border-stone-800 dark:border-[#334155] ${isHeaderActionsMenuOpen
                    ? 'bg-orange-500 text-white'
                    : 'bg-white dark:bg-[#1e293b] hover:bg-stone-100 dark:hover:bg-[#283852] text-stone-900 dark:text-white'
                    } shadow-[1px_1px_0px_0px_#1c1917] dark:shadow-none active:translate-x-0.5 active:translate-y-0.5 transition-all cursor-pointer touch-manipulation flex items-center justify-center shrink-0`}
                  title="Menu des options (Horloge, Partager, Télécharger)"
                  aria-label="Options"
                >
                  <Menu className="w-4 h-4 stroke-[2.5]" />
                </button>

                {/* Petit menu latéral / popup déroulant sur mobile */}
                {isHeaderActionsMenuOpen && (
                  <div className="absolute right-0 top-full mt-2 w-52 bg-white dark:bg-[#181a20] border-2 border-stone-800 dark:border-zinc-700 rounded-xl shadow-2xl py-1.5 z-[999999] animate-fadeIn">
                    <div className="px-3 py-1.5 border-b border-stone-200 dark:border-zinc-800 text-[10px] font-black text-stone-500 dark:text-zinc-400 uppercase tracking-wider flex items-center justify-between">
                      <span>Options & Actions</span>
                      {activePreviewItem?.size ? (
                        <span className="text-[9px] font-semibold text-stone-400 dark:text-zinc-500">
                          {(() => {
                            const bytes = activePreviewItem.size;
                            if (!bytes) return '';
                            const k = 1024;
                            const sizes = ['o', 'Ko', 'Mo', 'Go'];
                            const i = Math.floor(Math.log(bytes) / Math.log(k));
                            return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
                          })()}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-col py-1">
                      {/* 1. Bouton Horloge */}
                      <button
                        type="button"
                        onClick={() => {
                          setShowStudyTimer(true);
                          setIsHeaderActionsMenuOpen(false);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-bold text-stone-800 dark:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer text-left"
                      >
                        <div className={`p-1.5 rounded-md ${timerRunning ? 'bg-amber-400 text-stone-950 animate-pulse' : 'bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400'}`}>
                          <Clock className="w-3.5 h-3.5" />
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="leading-tight truncate">
                            {timerRunning || timerLeft < timerDuration
                              ? `Horloge : ${formatTimerDisplay(timerLeft)}`
                              : 'Horloge (Minuteur)'}
                          </span>
                          <span className="text-[10px] font-normal text-stone-400 dark:text-zinc-500">
                            Minuteur d’étude & révisions
                          </span>
                        </div>
                      </button>

                      {/* 2. Bouton Partager */}
                      <button
                        type="button"
                        disabled={!activePreviewItem}
                        onClick={() => {
                          if (!activePreviewItem) return;
                          setIsHeaderActionsMenuOpen(false);
                          handleOpenExternalCreateShareLink([activePreviewItem]);
                        }}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-bold transition-colors text-left ${activePreviewItem
                          ? 'text-stone-800 dark:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer'
                          : 'text-stone-300 dark:text-zinc-600 cursor-not-allowed opacity-40'
                          }`}
                      >
                        <div className="p-1.5 rounded-md bg-orange-100 dark:bg-orange-900/40 text-orange-500">
                          <Share2 className="w-3.5 h-3.5" />
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="leading-tight">Partager</span>
                          <span className="text-[10px] font-normal text-stone-400 dark:text-zinc-500">
                            Créer un lien de partage
                          </span>
                        </div>
                      </button>

                      {/* 3. Bouton Télécharger */}
                      <button
                        type="button"
                        disabled={!activePreviewItem}
                        onClick={() => {
                          if (!activePreviewItem) return;
                          setIsHeaderActionsMenuOpen(false);
                          const content = activePreviewItem.url || `Ceci est le fichier ${activePreviewItem.name} téléchargé depuis UniFolder Share.`;
                          const blob = activePreviewItem.url && (activePreviewItem.url.startsWith('data:') || activePreviewItem.url.startsWith('blob:') || activePreviewItem.url.startsWith('http'))
                            ? fetch(activePreviewItem.url).then(r => r.blob()).catch(() => new Blob([content], { type: 'text/plain;charset=utf-8' }))
                            : Promise.resolve(new Blob([content], { type: 'text/plain;charset=utf-8' }));
                          blob.then((b) => {
                            const url = URL.createObjectURL(b);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = activePreviewItem.name;
                            document.body.appendChild(a);
                            a.click();
                            document.body.removeChild(a);
                            URL.revokeObjectURL(url);
                          });
                        }}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-bold transition-colors text-left ${activePreviewItem
                          ? 'text-stone-800 dark:text-zinc-200 hover:bg-stone-100 dark:hover:bg-zinc-800 cursor-pointer'
                          : 'text-stone-300 dark:text-zinc-600 cursor-not-allowed opacity-40'
                          }`}
                      >
                        <div className="p-1.5 rounded-md bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400">
                          <Download className="w-3.5 h-3.5" />
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="leading-tight">Télécharger</span>
                          <span className="text-[10px] font-normal text-stone-400 dark:text-zinc-500">
                            Enregistrer sur l’appareil
                          </span>
                        </div>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Main Content Area: 3 Columns on Desktop, Navigable Tabs on Mobile */}
          <div className="flex-1 w-full h-full min-h-0 relative overflow-hidden">

            {/* Transparent blocker during resize so iframes (PDF/Viewer) never swallow mouse events */}
            {(isResizingLeft || isResizingRight) && (
              <div
                className="fixed inset-0 z-[999999] cursor-col-resize select-none bg-transparent"
                style={{ cursor: 'col-resize' }}
              />
            )}

            {/* Desktop 3-Column Grid / Mobile Single Tab */}
            <div
              ref={previewContainerRef}
              className={`w-full h-full ${isMobileScreen ? 'flex flex-col' : 'grid'} gap-0 relative`}
              style={{
                gridTemplateColumns: isCenterFullscreen || isRightFullscreen
                  ? '100%'
                  : (isMobileScreen ? '100%' : `minmax(${isAssistantOpen ? "550px" : "320px"}, ${previewLeftWidth}%) minmax(420px, 1fr) ${previewRightWidth}%`),
              }}
            >
              <LazyViewErrorBoundary onBack={() => setIsStudySpaceOpen(false)}>
              <React.Suspense fallback={<AppViewFallback />}>
                {/* Column 1: Left Area */}
                <LeftMenu
                  isCenterFullscreen={isCenterFullscreen}
                  isRightFullscreen={isRightFullscreen}
                  mobilePreviewTab={mobilePreviewTab}
                  isAssistantOpen={isAssistantOpen}
                  setIsAssistantOpen={setIsAssistantOpen}
                  setIsResizingLeft={setIsResizingLeft}
                  activePreviewItem={activePreviewItem}
                  setActivePreviewItem={setActivePreviewItem}
                  activeFolderDetail={activeFolderDetail}
                  isMobileScreen={isMobileScreen}
                  onImportFile={() => {
                    setActivePreviewItem(null);
                    handleSetTab('upload');
                  }}
                />

                {/* Column 2: Center Area */}
                <CenterMenu
                  isCenterFullscreen={isCenterFullscreen}
                  setIsCenterFullscreen={setIsCenterFullscreen}
                  isRightFullscreen={isRightFullscreen}
                  mobilePreviewTab={mobilePreviewTab}
                  isPreviewLoading={isPreviewLoading}
                  activePreviewItem={activePreviewItem}
                  previewScrollMode={previewScrollMode}
                  setPreviewScrollMode={setPreviewScrollMode}
                  isMobileScreen={isMobileScreen}
                />

                {/* Column 3: Right Area */}
                <RightMenu
                  isRightFullscreen={isRightFullscreen}
                  setIsRightFullscreen={setIsRightFullscreen}
                  isCenterFullscreen={isCenterFullscreen}
                  mobilePreviewTab={mobilePreviewTab}
                  activePreviewItem={activePreviewItem}
                  isMobileScreen={isMobileScreen}
                  setIsResizingRight={setIsResizingRight}
                />
              </React.Suspense>
              </LazyViewErrorBoundary>

            </div>
          </div>

          {/* Share Toast Notification */}
          {shareToast &&
            typeof document !== 'undefined' &&
            createPortal(
              <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[9999999] bg-stone-900 text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-[4px_4px_0px_0px_#e58325] border-2 border-stone-700 animate-fadeIn">
                🔗 Lien de partage copié dans le presse-papier !
              </div>,
              document.body
            )}
        </div>
      )}

      {/* Study Timer Modal */}
      <StudyTimerModal
        isOpen={showStudyTimer}
        onClose={() => setShowStudyTimer(false)}
        timerLeft={timerLeft}
        setTimerLeft={setTimerLeft}
        timerDuration={timerDuration}
        setTimerDuration={setTimerDuration}
        timerRunning={timerRunning}
        setTimerRunning={setTimerRunning}
        customHours={customHours}
        setCustomHours={setCustomHours}
        customMinutes={customMinutes}
        setCustomMinutes={setCustomMinutes}
        customSeconds={customSeconds}
        setCustomSeconds={setCustomSeconds}
        timerFinishedAlert={timerFinishedAlert}
        setTimerFinishedAlert={setTimerFinishedAlert}
      />

      {/* Overlay plein écran avec rond de chargement lors de la préparation des fichiers depuis un menu externe */}
      {isPreparingExternalShare && (
        <div className="fixed inset-0 z-[100001] flex flex-col items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn select-none">
          <div className="bg-[#FDFBF7] dark:bg-stone-900 border-3 border-stone-800 dark:border-stone-700 rounded-3xl p-8 max-w-sm w-full shadow-[8px_8px_0px_0px_#1c1917] flex flex-col items-center text-center space-y-4">
            <div className="relative">
              <div className="w-16 h-16 rounded-full border-4 border-orange-200 border-t-orange-500 animate-spin flex items-center justify-center shadow-lg" />
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="text-xl">⏳</span>
              </div>
            </div>
            <div className="space-y-1">
              <h4 className="font-extrabold text-base text-stone-900 dark:text-white">Préparation du partage</h4>
              <p className="text-xs font-bold text-stone-700 dark:text-stone-300">
                {externalSharePreparingMessage || 'Enregistrement des fichiers en cours...'}
              </p>
            </div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">
              Veuillez patienter pendant la validation sur les serveurs StudyCloud...
            </p>
          </div>
        </div>
      )}

      {/* Modal de Partage de Document / Dossier (Placé au premier plan absolu z-[100000]) */}
      {showCreateShareLinkModal && (
        <CreateShareLinkModal
          uploadedItems={shareModalTargetItems || uploadedItems}
          initialLinkName={shareModalInitialName}
          onClose={async (wasCreated) => {
            setShowCreateShareLinkModal(false);
            const isExternal = isExternalShareActive;
            const keysToPurge = [...externalShareUploadedR2Keys];
            const fileIdsToPurge = [...externalShareUploadedFileIds];
            setIsExternalShareActive(false);
            setExternalShareUploadedR2Keys([]);
            setExternalShareUploadedFileIds([]);
            setShareModalTargetItems(null);
            setShareModalInitialName('');

            if (isExternal) {
              const currentUserId = user?.id || localStorage.getItem('unifolder_user_id') || 'default-user';
              if (!wasCreated) {
                // L'utilisateur a annulé la procédure de partage depuis un menu externe : purger staging + R2 orphelins
                if (keysToPurge.length > 0 || fileIdsToPurge.length > 0) {
                  await StudyCloudAPI.deleteStagingShareFiles(currentUserId, fileIdsToPurge, keysToPurge).catch(() => { });
                }
                setToastMessage('Échec de partage vous avez annulé les procédures');
              } else if (fileIdsToPurge.length > 0) {
                // Lien créé depuis un menu externe : retirer uniquement les lignes temporaires de staging (les objets R2 restent protégés par le nouveau lien)
                await StudyCloudAPI.deleteStagingShareFiles(currentUserId, fileIdsToPurge).catch(() => { });
                invalidateCloudQueries.stagingShareFiles();
              }
            }
          }}
          onStartBackgroundCreation={(linkName, comment, items, onComplete, isPublic) => {
            handleStartBackgroundCreation(linkName, comment, items, (folder, error) => {
              if (folder) {
                // Le lien est créé avec succès : conserver définitivement les fichiers dans R2
                setExternalShareUploadedR2Keys([]);
              }
              if (onComplete) onComplete(folder, error);
            }, isPublic);
          }}
        />
      )}



      {/* Mini lecteur flottant quand un document est en cours de lecture en arrière-plan */}
      {!activePreviewItemState && !isStudySpaceOpen && (docSpeech.state === 'playing' || docSpeech.state === 'paused') && (
        <div className="fixed bottom-16 sm:bottom-6 left-1/2 -translate-x-1/2 z-[99990] w-[92%] max-w-md bg-stone-900/95 dark:bg-stone-800/95 backdrop-blur-md text-white rounded-2xl border border-amber-500/50 shadow-2xl p-2.5 flex items-center justify-between gap-3 animate-slideUp">
          <div
            className="flex items-center gap-2.5 min-w-0 cursor-pointer flex-1"
            onClick={() => {
              const file = documentSpeechService.getActiveFile();
              if (file) {
                setActivePreviewItem(file);
                setIsStudySpaceOpen(true);
                setMobilePreviewTab(1);
              }
            }}
            title="Cliquer pour revenir au document"
          >
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0">
              <Mic className={`w-4 h-4 text-amber-400 ${docSpeech.state === 'playing' ? 'animate-pulse' : ''}`} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold truncate text-stone-100">
                {docSpeech.activeFile?.name || 'Document en lecture'}
              </p>
              <p className="text-[10px] text-amber-300 font-medium">
                {docSpeech.state === 'playing' ? 'Lecture en cours' : 'En pause'} {docSpeech.activePage ? `• P. ${docSpeech.activePage}` : ''} • Toucher pour ouvrir
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => documentSpeechService.togglePlayPause()}
              className="w-8 h-8 rounded-xl bg-stone-800 hover:bg-stone-700 flex items-center justify-center text-amber-400 active:scale-95 transition-all cursor-pointer"
              title={docSpeech.state === 'playing' ? "Mettre en pause" : "Reprendre la lecture"}
            >
              {docSpeech.state === 'playing' ? <Pause className="w-4 h-4 fill-amber-400" /> : <Play className="w-4 h-4 fill-amber-400 ml-0.5" />}
            </button>

            <button
              type="button"
              onClick={() => documentSpeechService.stop()}
              className="w-7 h-7 rounded-lg hover:bg-stone-800 flex items-center justify-center text-stone-400 hover:text-red-400 active:scale-95 transition-colors cursor-pointer"
              title="Arrêter la lecture"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Notification supérieure d'importation et progression des fichiers */}
      <UploadQueueWidget />

      {/* AppUpdatePrompt est monté globalement dans main.tsx pour détecter les mises à jour sur tous les écrans */}

      {/* Bannières flottantes Heads-Up en haut de l'application (empilables & déroulantes style téléphone) */}
      <HeadsUpNotificationCenter
        isAuthenticated={isAuthenticated}
        onOpenClipTok={(detail) => {
          window.dispatchEvent(new CustomEvent('studycloud_open_cliptok', { detail }));
        }}
        onOpenNotificationsCenter={(section) => {
          setGlobalNotificationsModal({
            open: true,
            section: (section || 'all') as NotificationSidebarSection,
          });
        }}
        onOpenCreation={(detail) => {
          try {
            (window as any).__studycloudPendingOpenCreation = {
              creation: detail.creationPayload,
              creationId: detail.creationId,
              ts: Date.now(),
            };
          } catch {}
          setIsClipTokOpen(false);
          setGlobalNotificationsModal((prev) => (prev.open ? { ...prev, open: false } : prev));
          setCurrentTab('folders');
          setPreviewOwnerTab('folders');
          setIsStudySpaceOpen(true);
          setMobilePreviewTab(2);
          window.setTimeout(() => {
            window.dispatchEvent(new CustomEvent('switch-mobile-tab', { detail: { tab: 2 } }));
            window.dispatchEvent(
              new CustomEvent('studycloud-open-creation', {
                detail: {
                  creation: detail.creationPayload,
                  creationId: detail.creationId,
                },
              })
            );
          }, 200);
        }}
      />

      {/* Modal d'alerte et de blocage de saturation de stockage (50%, 75%, 85%, 95%, >=96%) */}
      <StorageAlertNotificationModal />

      {/* Bannière d'alerte abonnements (période de grâce / service suspendu / réduction stockage / annulation & remboursement / récupération données) */}
      <BillingAlertBanner
        isAuthenticated={isAuthenticated}
        onOpenSubscriptions={(targetSection) => {
          setSubscriptionsInitialSection(
            targetSection === 'downgrades'
              ? 'downgrades'
              : targetSection === 'cancellations'
              ? 'cancellations'
              : 'all'
          );
          handleSetTab('my-subscriptions');
        }}
      />

      {/* Vérification automatique au retour de paiement Paystack (?payment=paystack-return) */}
      <PaystackReturnHandler
        isAuthenticated={isAuthenticated}
        onNavigateAfterPayment={(ctx, res) => {
          const targetApp = ctx?.appKey || res?.transaction?.app_key;
          if (targetApp === 'moyennes') {
            handleSetTab('teacher-classes');
          } else if (ctx?.productType === 'storage' || res?.transaction?.product_type === 'storage') {
            handleSetTab('storage-menu');
          } else if (ctx?.productType === 'ai' || res?.transaction?.product_type === 'ai') {
            handleSetTab('ai-subscriptions');
          }
        }}
      />

      {/* Panneau latéral gauche de choix des fonds d'écran du tableau de bord */}
      <WallpaperSelectorDrawer />

      {/* Modale globale de détecteur de format non compatible (Menu Partager) */}
      <IncompatibleFormatModal
        info={shareIncompatibleAlert}
        onClose={() => setShareIncompatibleAlert(null)}
      />

      {/* Modale globale de boutique bloquée (expulsion temps réel + lien vers le service client) */}
      <ShopBlockedModal
        open={shopBlockedModal.open}
        reason={shopBlockedModal.reason}
        onClose={() => setShopBlockedModal({ open: false, reason: '' })}
        onContactSupport={() => {
          setGlobalNotificationsModal({ open: true, section: 'support' });
        }}
      />

      {/* Centre de Notifications global déclenchable depuis n'importe quel onglet */}
      {globalNotificationsModal.open && (
        <React.Suspense fallback={<AppViewFallback />}>
          <NotificationsView
            initialSection={globalNotificationsModal.section}
            onBack={() => {
              setGlobalNotificationsModal({ open: false, section: 'all' });
              window.dispatchEvent(new Event('studycloud_notifications_updated'));
            }}
          />
        </React.Suspense>
      )}
      {/* Messagerie ClipTok globale en mode Keep-Alive permanent (montée une seule fois, 0 ms au changement d'onglet) */}
      <ClipTokView
        isOpen={isClipTokVisible}
        prewarm={isAuthenticated && !needsOnboarding && !needsSecuritySetup}
        isSidebarHidden={viewerExpandLevel >= 2}
        initialTarget={clipTokTarget}
        cartItemIds={clipTokCartItemIds}
        followedSellerIds={clipTokFollowedSellerIds}
        setFollowedSellerIds={(updater) => {
          setClipTokFollowedSellerIds((prev) => {
            const next = typeof updater === 'function' ? updater(prev) : updater;
            window.dispatchEvent(
              new CustomEvent('studycloud_followed_sellers_updated', { detail: { ids: next, source: 'app' } })
            );
            return next;
          });
        }}
        onToggleCartItem={handleToggleClipTokCartItem}
        onClose={() => {
          setIsClipTokOpen(false);
          setClipTokTarget(null);
        }}
        onUnreadChange={setClipTokUnreadCount}
        onSelectProduct={(item) => {
          setIsClipTokOpen(false);
          setClipTokTarget(null);
          try {
            localStorage.setItem('studycloud_library_subtab', 'librairie');
            sessionStorage.setItem('studycloud_pending_select_product', JSON.stringify(item));
          } catch {}
          setCurrentTab('library');
          window.dispatchEvent(new CustomEvent('studycloud_select_library_product', { detail: item }));
        }}
        triggerToast={(msg) => {
          setToastMessage(msg);
          window.setTimeout(() => {
            setToastMessage((cur) => (cur === msg ? null : cur));
          }, 4200);
        }}
      />

      {/* Bouton flèche flottant intelligent (apparaît uniquement au défilement vers le haut, disparaît après 3s d'inactivité) */}
      <SmartScrollToTopButton />

      {/* Verrouillage / Blocage strict de l'orientation paysage sur téléphone */}
      <div className="hidden [@media(orientation:landscape)_and_(max-height:560px)_and_(pointer:coarse)]:flex fixed inset-0 z-[9999999] bg-[#070a13] text-white flex-col items-center justify-center p-6 text-center select-none backdrop-blur-xl">
        <div className="w-16 h-16 rounded-2xl bg-orange-500/20 border-2 border-orange-500 flex items-center justify-center mb-4 animate-bounce shadow-[0_0_20px_rgba(249,115,22,0.4)]">
          <Smartphone className="w-8 h-8 text-orange-400" />
        </div>
        <h2 className="text-base font-extrabold text-white mb-2">Mode portrait obligatoire</h2>
        <p className="text-xs text-slate-300 max-w-xs font-medium leading-relaxed">
          StudyCloud est conçu exclusivement en affichage vertical sur téléphone. Veuillez faire pivoter votre écran en mode portrait.
        </p>
      </div>
    </div>
  );
}
