import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Folder, FolderPlus, Sparkles, Layers, ArrowLeft, ArrowRight, X, Search, Globe, Sun, Moon, BookOpen, ChevronLeft, ChevronRight, Menu, Check, RefreshCw, Bell } from 'lucide-react';
import type { NotificationSidebarSection } from './NotificationsView';
import { useAuth } from '../context/AuthContext';
import { getCachedUserDashboardSites, getUserDashboardSites, UserDashboardSite } from '../services/api';
import { MenuDrawer } from './MenuDrawer';
import { DelmasRobot } from './DelmasRobot';
import { CreationMenuBookIcon } from './CreationMenuBookIcon';
import { DnaLogo } from './DnaLogo';
import { LanguageSelector } from './LanguageSelector';
import { SUPPORTED_LANGUAGES, getCurrentLanguage, applyLanguage } from '../services/languageService';
import { AppAccessGate } from './AppAccessGate';
import { DkdStore3DIcon } from './DkdStore3DIcon';
import { LaunchingRocketIcon } from './LaunchingRocketIcon';
import { lazyWithRetry, LazyViewErrorBoundary } from '../utils/lazyWithRetry';

const NotificationsView = lazyWithRetry(() => import('./NotificationsView').then(m => ({ default: m.NotificationsView })), 'NotificationsView');
const DelmasChat = lazyWithRetry(() => import('./DelmasChat').then(m => ({ default: m.DelmasChat })), 'DelmasChat');
const PricingView = lazyWithRetry(() => import('./PricingView').then(m => ({ default: m.PricingView })), 'PricingView');
const FilesMenuView = lazyWithRetry(() => import('./FilesMenuView').then(m => ({ default: m.FilesMenuView })), 'FilesMenuView');
const ScheduleMenuView = lazyWithRetry(() => import('./ScheduleMenuView').then(m => ({ default: m.ScheduleMenuView })), 'ScheduleMenuView');
const NotesMenuView = lazyWithRetry(() => import('./NotesMenuView').then(m => ({ default: m.NotesMenuView })), 'NotesMenuView');
const GradesMenuView = lazyWithRetry(() => import('./GradesMenuView').then(m => ({ default: m.GradesMenuView })), 'GradesMenuView');
const CalendarMenuView = lazyWithRetry(() => import('./CalendarMenuView').then(m => ({ default: m.CalendarMenuView })), 'CalendarMenuView');
const HomeFavoritesMenuView = lazyWithRetry(() => import('./HomeFavoritesMenuView').then(m => ({ default: m.HomeFavoritesMenuView })), 'HomeFavoritesMenuView');
const ClockMenuView = lazyWithRetry(() => import('./ClockMenuView').then(m => ({ default: m.ClockMenuView })), 'ClockMenuView');
const LevelMenuView = lazyWithRetry(() => import('./LevelMenuView').then(m => ({ default: m.LevelMenuView })), 'LevelMenuView');
const CalculatorMenuView = lazyWithRetry(() => import('./CalculatorMenuView').then(m => ({ default: m.CalculatorMenuView })), 'CalculatorMenuView');
const StorageMenuView = lazyWithRetry(() => import('./StorageMenuView').then(m => ({ default: m.StorageMenuView })), 'StorageMenuView');
const Page1FilesMenuView = lazyWithRetry(() => import('./Page1FilesMenuView').then(m => ({ default: m.Page1FilesMenuView })), 'Page1FilesMenuView');
const RedRobotMenuView = lazyWithRetry(() => import('./RedRobotMenuView').then(m => ({ default: m.RedRobotMenuView })), 'RedRobotMenuView');
const TeacherClassesView = lazyWithRetry(() => import('./teacher/TeacherClassesView').then(m => ({ default: m.TeacherClassesView })), 'TeacherClassesView');
const DkdStoreView = lazyWithRetry(() => import('./DkdStoreView').then(m => ({ default: m.DkdStoreView })), 'DkdStoreView');
const MaintProApp = lazyWithRetry(() => import('./maintpro/MaintProApp').then(m => ({ default: m.MaintProApp })), 'MaintProApp');
const StudyHrApp = lazyWithRetry(() => import('./studyhr/StudyHrApp').then(m => ({ default: m.StudyHrApp })), 'StudyHrApp');
const LavaPressingApp = lazyWithRetry(() => import('./lavapressing/LavaPressingApp').then(m => ({ default: m.LavaPressingApp })), 'LavaPressingApp');
const PlumeStudioApp = lazyWithRetry(() => import('./plumestudio/PlumeStudioApp').then(m => ({ default: m.PlumeStudioApp })), 'PlumeStudioApp');
const DriveProApp = lazyWithRetry(() => import('./drive-pro/DriveProApp').then(m => ({ default: m.DriveProApp })), 'DriveProApp');

const FoldersSubViewFallback: React.FC = () => (
  <div className="fixed inset-x-0 top-[var(--sc-header-h)] bottom-[var(--sc-bottom-nav-h)] md:bottom-0 md:left-64 z-30 flex items-center justify-center bg-[#FDFBF7] dark:bg-[#0b0f19]">
    <div className="w-9 h-9 border-4 border-orange-500 border-t-transparent rounded-full animate-spin" />
  </div>
);
import {
  AiCredits3DIcon,
  MySubscriptions3DIcon,
  Subscriptions3DIcon,
  NoteFlow3DIcon,
  Notifications3DIcon,
} from './HomeApp3DIcons';
import { MaintPro3DIcon } from './maintpro/MaintPro3DIcon';
import { StudyHr3DIcon } from './studyhr/StudyHr3DIcon';
import { LavaPressing3DIcon } from './LavaPressing3DIcon';
import { PlumeStudio3DIcon } from './PlumeStudio3DIcon';
import { DriveProAppIcon } from './drive-pro/DriveProAppIcon';
import { NavigationTab } from '../types';
import { triggerDebouncedCloudBackup, getCurrentUserId } from '../services/userSync';
import { StudyCloudAPI } from '../services/api';
import { useDashboardWallpaper, useMatieresList } from '../hooks/useCloudQueries';
import { invalidateCloudQueries } from '../services/queryClient';
import { getActiveWallpaperReliable, DEFAULT_WALLPAPER_URL } from '../utils/wallpaperHelper';
import { HeaderMelodyControl } from './HeaderMelodyControl';
import { useBackHandler } from '../services/backNavigation';
import { useViewerExpandLevel, resetViewerExpand } from '../utils/viewerExpandManager';

interface FoldersViewProps {
  onOpenUpload: () => void;
  setTab: (tab: NavigationTab) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  onImportFile?: () => void;
  onOpenPublishView?: () => void;
  setActivePreviewItem?: (item: any) => void;
  activePreviewItem?: any;
  onOpenCreateShareLink?: (items: any[]) => void;
  onOpenStudySpace?: (file?: any, folderName?: string, folderFiles?: any[], isFullscreen?: boolean) => void;
  isActive?: boolean;
}

export const FoldersView: React.FC<FoldersViewProps> = ({
  onOpenUpload,
  setTab,
  searchQuery,
  setSearchQuery,
  onImportFile,
  onOpenPublishView,
  setActivePreviewItem,
  activePreviewItem,
  onOpenCreateShareLink,
  onOpenStudySpace,
  isActive = true,
}) => {
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [isAssistantOpen, setIsAssistantOpen] = useState(false);
  const [isMobileOptionsOpen, setIsMobileOptionsOpen] = useState(false);
  const [isMobileLangExpanded, setIsMobileLangExpanded] = useState(false);
  const mobileOptionsRef = useRef<HTMLDivElement>(null);

  // Fermeture du menu d'options rapides mobile au clic extérieur
  useEffect(() => {
    if (!isMobileOptionsOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (mobileOptionsRef.current && !mobileOptionsRef.current.contains(e.target as Node)) {
        setIsMobileOptionsOpen(false);
        setIsMobileLangExpanded(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isMobileOptionsOpen]);


  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('unifolder_dark_mode') === 'true' || document.documentElement.classList.contains('dark');
    } catch (e) {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('unifolder_dark_mode', isDarkMode ? 'true' : 'false');
      if (isDarkMode) {
        document.documentElement.classList.add('dark');
        document.body.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
        document.body.classList.remove('dark');
      }
      window.dispatchEvent(new CustomEvent('studycloud-theme-change', { detail: { isDark: isDarkMode } }));
    } catch (e) { }
  }, [isDarkMode]);

  useEffect(() => {
    const onThemeSync = (ev: Event) => {
      const detail = (ev as CustomEvent<{ isDark?: boolean }>)?.detail;
      if (typeof detail?.isDark === 'boolean') {
        setIsDarkMode((prev) => (prev === detail.isDark ? prev : Boolean(detail.isDark)));
      }
    };
    window.addEventListener('studycloud-theme-change', onThemeSync as EventListener);
    return () => window.removeEventListener('studycloud-theme-change', onThemeSync as EventListener);
  }, []);

  const [activeNotification, setActiveNotification] = useState<string | null>(null);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [notificationsInitialSection, setNotificationsInitialSection] = useState<NotificationSidebarSection>('all');
  const [unreadNotificationsTotal, setUnreadNotificationsTotal] = useState(0);
  const [showBellNewMsgBubble, setShowBellNewMsgBubble] = useState(false);
  const lastUnreadKeyRef = useRef<string>('');
  const bellBubbleRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    const fetchUnread = async () => {
      const uid = localStorage.getItem('unifolder_user_id') || '';
      if (!uid || uid === 'default-user') return;
      try {
        const res = await StudyCloudAPI.getMyModerationStatus(uid);
        if (active && res?.success) {
          const total = Number(res.totalUnread || 0);
          const key = String(res.latestUnreadKey || (total > 0 ? `cnt_${total}` : ''));
          setUnreadNotificationsTotal(total);

          if (total > 0 && key) {
            const dismissedKey = sessionStorage.getItem('sc_bell_bubble_dismissed_key') || '';
            if (key !== dismissedKey && key !== lastUnreadKeyRef.current) {
              lastUnreadKeyRef.current = key;
              setShowBellNewMsgBubble(true);
            }
          } else {
            lastUnreadKeyRef.current = '';
            setShowBellNewMsgBubble(false);
          }
        }
      } catch {}
    };
    fetchUnread();
    const interval = setInterval(fetchUnread, 15000);
    const onFocus = () => fetchUnread();
    const onSync = () => fetchUnread();
    window.addEventListener('focus', onFocus);
    window.addEventListener('studycloud_notifications_updated', onSync);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('studycloud_notifications_updated', onSync);
    };
  }, []);

  // Fermer automatiquement la petite bulle « Nouveau message » dès que l'utilisateur tape l'écran
  useEffect(() => {
    if (!showBellNewMsgBubble) return;
    const dismissOnScreenTap = (ev: PointerEvent) => {
      if (bellBubbleRef.current && bellBubbleRef.current.contains(ev.target as Node)) {
        return;
      }
      setShowBellNewMsgBubble(false);
      if (lastUnreadKeyRef.current) {
        try { sessionStorage.setItem('sc_bell_bubble_dismissed_key', lastUnreadKeyRef.current); } catch {}
      }
    };
    document.addEventListener('pointerdown', dismissOnScreenTap, true);
    return () => document.removeEventListener('pointerdown', dismissOnScreenTap, true);
  }, [showBellNewMsgBubble]);
  const [pricingInitialTab, setPricingInitialTab] = useState<'storage' | 'ai' | 'apps'>(() => {
    try {
      const saved = localStorage.getItem('studycloud_pricing_initial_tab');
      if (saved === 'storage' || saved === 'ai' || saved === 'apps') return saved;
    } catch { }
    return 'storage';
  });
  const [pricingInitialAppKey, setPricingInitialAppKey] = useState<string | undefined>(undefined);

  useEffect(() => {
    try {
      localStorage.setItem('studycloud_pricing_initial_tab', pricingInitialTab);
    } catch { }
  }, [pricingInitialTab]);

  const [previousViewMode, setPreviousViewMode] = useState<string>('home');
  // Restauration persistante du viewMode pour conserver exactement le menu où se trouvait l'utilisateur lors d'une mise à jour ou actualisation
  const VALID_DASHBOARD_VIEW_MODES = new Set([
    'home',
    'abondamment',
    'files-menu',
    'storage-menu',
    'schedule-menu',
    'notes-menu',
    'grades-menu',
    'calendar-menu',
    'favorites-menu',
    'clock-menu',
    'level-menu',
    'calculator-menu',
    'teacher-classes-menu',
    'maintpro-menu',
    'studyhr-menu',
    'lava-pressing-menu',
    'plume-studio-menu',
    'cloud-pro-menu',
    'page1-files-menu',
    'red-robot-menu',
    'dkd-store',
  ]);
  const [viewMode, setViewMode] = useState<'home' | 'abondamment' | 'files-menu' | 'storage-menu' | 'schedule-menu' | 'notes-menu' | 'grades-menu' | 'calendar-menu' | 'favorites-menu' | 'clock-menu' | 'level-menu' | 'calculator-menu' | 'red-robot-menu' | 'dkd-store' | 'maintpro-menu' | 'studyhr-menu' | 'cloud-pro-menu' | string>(() => {
    try {
      const saved = (localStorage.getItem('unifolder_view_mode') || '').trim();
      if (saved && (VALID_DASHBOARD_VIEW_MODES.has(saved) || saved.startsWith('matiere-'))) {
        return saved;
      }
    } catch { }
    return 'home';
  });

  useEffect(() => {
    try {
      if (viewMode) {
        localStorage.setItem('unifolder_view_mode', viewMode);
      }
    } catch { }
  }, [viewMode]);

  useEffect(() => {
    const handleOpenPricingEvent = (e: any) => {
      const rawTab = e?.detail?.tab;
      const tab: 'storage' | 'ai' | 'apps' =
        rawTab === 'ai' ? 'ai' : rawTab === 'apps' || rawTab === 'app' ? 'apps' : 'storage';
      setPricingInitialTab(tab);
      setPricingInitialAppKey(e?.detail?.appKey ? String(e.detail.appKey) : undefined);
      setPreviousViewMode('home');
      setViewMode('abondamment');
    };
    const handleFoldersLaunchEvent = (e: any) => {
      const detail = e?.detail || {};
      if (detail.openDelmas) {
        setIsAssistantOpen(true);
        return;
      }
      if (detail.openNotifications) {
        setNotificationsInitialSection('all');
        setIsNotificationsOpen(true);
        return;
      }
      if (detail.viewMode) {
        setViewMode(detail.viewMode);
      }
    };
    window.addEventListener('studycloud_open_pricing', handleOpenPricingEvent);
    window.addEventListener('studycloud_folders_launch', handleFoldersLaunchEvent);
    return () => {
      window.removeEventListener('studycloud_open_pricing', handleOpenPricingEvent);
      window.removeEventListener('studycloud_folders_launch', handleFoldersLaunchEvent);
    };
  }, []);

  const { user } = useAuth();

  // Applications personnalisées ajoutées au tableau de bord par l'utilisateur connecté
  const [installedSites, setInstalledSites] = useState<UserDashboardSite[]>(() => getCachedUserDashboardSites(user?.id));
  const installedAppInStoreRef = useRef<boolean>(false);

  // Application ouverte dans le lecteur plein écran intégré depuis le tableau de bord
  const [openedAppSite, setOpenedAppSite] = useState<UserDashboardSite | null>(null);
  const [openedAppIframeKey, setOpenedAppIframeKey] = useState<number>(0);

  // Synchronisation temps réel + multi-appareils des applications installées depuis D1
  useEffect(() => {
    let isMounted = true;
    setInstalledSites(getCachedUserDashboardSites(user?.id));

    const fetchSites = async () => {
      try {
        const sites = await getUserDashboardSites(user?.id);
        if (isMounted) setInstalledSites(sites);
      } catch {}
    };
    fetchSites();

    const handleUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.addedSiteId) {
        installedAppInStoreRef.current = true;
      }
      if (detail && Array.isArray(detail.sites)) {
        if (isMounted) setInstalledSites(detail.sites);
        return;
      }
      fetchSites();
    };
    const handleForegroundSync = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        fetchSites();
      }
    };
    const handleStorageSync = (e: StorageEvent) => {
      if (e.key && e.key.startsWith('sc_user_dashboard_sites_')) {
        setInstalledSites(getCachedUserDashboardSites(user?.id));
      }
    };

    window.addEventListener('studycloud_user_sites_updated', handleUpdate);
    window.addEventListener('focus', handleForegroundSync);
    window.addEventListener('online', handleForegroundSync);
    window.addEventListener('storage', handleStorageSync);
    document.addEventListener('visibilitychange', handleForegroundSync);

    const pollInterval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        fetchSites();
      }
    }, 20000);

    return () => {
      isMounted = false;
      window.removeEventListener('studycloud_user_sites_updated', handleUpdate);
      window.removeEventListener('focus', handleForegroundSync);
      window.removeEventListener('online', handleForegroundSync);
      window.removeEventListener('storage', handleStorageSync);
      document.removeEventListener('visibilitychange', handleForegroundSync);
      window.clearInterval(pollInterval);
    };
  }, [user?.id]);

  // Rafraîchir dès le retour sur l'écran d'accueil
  useEffect(() => {
    if (viewMode !== 'home') return;
    let active = true;
    getUserDashboardSites(user?.id)
      .then((sites) => {
        if (active) setInstalledSites(sites);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [viewMode, user?.id]);

  // Découpage des applications en espaces de 12 applications (même grille que l'accueil)
  const installedAppPages = useMemo(() => {
    const pages: UserDashboardSite[][] = [];
    const chunkSize = 12;
    for (let i = 0; i < installedSites.length; i += chunkSize) {
      pages.push(installedSites.slice(i, i + chunkSize));
    }
    return pages;
  }, [installedSites]);

  // Ordre des espaces d'applications : les nouveaux espaces créés s'affichent à gauche en avant
  const orderedAppPages = useMemo(() => {
    return [...installedAppPages].reverse();
  }, [installedAppPages]);

  // Nombre total de pages : espaces d'applications + Espace Libre (Robot Rouge) + Écran d'accueil principal
  const totalPages = useMemo(() => {
    return orderedAppPages.length + 2;
  }, [orderedAppPages.length]);

  const maxPageIndex = totalPages - 1;
  const espaceLibreIndex = orderedAppPages.length;
  const accueilIndex = orderedAppPages.length + 1;

  // État et gestion du carrousel de l'écran d'accueil
  const [activePageIndex, setActivePageIndex] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('studycloud_dashboard_page_index');
      if (saved !== null) {
        const val = parseInt(saved, 10);
        if (!isNaN(val) && val >= 0) return val;
      }
    } catch { }
    return 1;
  });

  const prevAppPagesCountRef = useRef<number>(orderedAppPages.length);

  // Maintenir l'écran logique stable lorsque des applications se synchronisent depuis un autre appareil
  useEffect(() => {
    const prevLen = prevAppPagesCountRef.current;
    const nextLen = orderedAppPages.length;
    if (prevLen !== nextLen) {
      prevAppPagesCountRef.current = nextLen;
      const delta = nextLen - prevLen;
      if (viewMode === 'home') {
        setActivePageIndex((prev) => {
          if (prev >= prevLen) {
            return Math.max(0, Math.min(nextLen + 1, prev + delta));
          }
          return Math.max(0, Math.min(nextLen + 1, prev));
        });
      }
    }
  }, [orderedAppPages.length, viewMode]);

  // Ajuster activePageIndex si le nombre d'espaces change
  useEffect(() => {
    if (activePageIndex > maxPageIndex) {
      setActivePageIndex(maxPageIndex);
    }
  }, [maxPageIndex, activePageIndex]);

  useEffect(() => {
    try {
      localStorage.setItem('studycloud_dashboard_page_index', String(activePageIndex));
    } catch { }
  }, [activePageIndex]);

  const [dragOffset, setDragOffset] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  // TanStack Query : Gestion universelle du fond d'écran dédié avec réactivité temps réel
  const { data: cloudWallpaperData } = useDashboardWallpaper();

  // Fond d'écran personnalisé du tableau de bord (Page 1 et Page 2)
  // Rendu instantané 0ms dès l'initialisation du composant sans délai ni clignotement
  const [dashboardWallpaper, setDashboardWallpaper] = useState<string>(() => {
    try {
      const local = localStorage.getItem('studycloud_dashboard_wallpaper_local');
      if (local && !local.startsWith('blob:')) {
        if (local === '/wallpapers/wallpaper-dna.jpg' && !localStorage.getItem('studycloud_user_explicitly_chose_dna')) {
          return DEFAULT_WALLPAPER_URL;
        }
        return local;
      }
      const cached = localStorage.getItem('studycloud_dashboard_wallpaper');
      // Ignorer les anciens blob: expirés pour éviter l'écran grisé
      if (cached && !cached.startsWith('blob:')) {
        if (cached === '/wallpapers/wallpaper-dna.jpg' && !localStorage.getItem('studycloud_user_explicitly_chose_dna')) {
          return DEFAULT_WALLPAPER_URL;
        }
        return cached;
      }
    } catch { }
    return DEFAULT_WALLPAPER_URL;
  });

  // Récupération du fond d'écran actif depuis Cloudflare D1/R2 (sans base64 local)
  useEffect(() => {
    getActiveWallpaperReliable().then((reliable) => {
      if (reliable && reliable !== dashboardWallpaper && !reliable.startsWith('blob:')) {
        setDashboardWallpaper(reliable);
      }
    });
  }, []);

  // Synchronisation directe avec la réponse Cloudflare D1/R2
  useEffect(() => {
    if (cloudWallpaperData?.url && !cloudWallpaperData.url.startsWith('blob:')) {
      if (cloudWallpaperData.url !== dashboardWallpaper) {
        setDashboardWallpaper(cloudWallpaperData.url);
      }
      import('../utils/wallpaperHelper').then(m => {
        m.syncAndCacheCloudWallpaper(cloudWallpaperData).catch(() => { });
      }).catch(() => { });
    }
  }, [cloudWallpaperData?.id, cloudWallpaperData?.url]);

  useEffect(() => {
    const handleWallpaperChange = (e: any) => {
      const wp = e?.detail?.wallpaper !== undefined
        ? e.detail.wallpaper
        : localStorage.getItem('studycloud_dashboard_wallpaper');
      setDashboardWallpaper((wp && !wp.startsWith('blob:') ? wp : null) || DEFAULT_WALLPAPER_URL);
    };
    window.addEventListener('studycloud_wallpaper_updated', handleWallpaperChange);
    return () => window.removeEventListener('studycloud_wallpaper_updated', handleWallpaperChange);
  }, []);
  // Mode d'affichage du fond d'écran sur ordinateur (contain = vue complète sans zoom / cover = plein écran zoomé)
  const [wallpaperFitMode, setWallpaperFitMode] = useState<'contain' | 'cover'>(() => {
    try {
      const saved = localStorage.getItem('studycloud_wallpaper_fit_mode');
      if (saved === 'cover' || saved === 'contain') return saved;
    } catch { }
    return 'contain'; // Par défaut sur PC : vue complète pour ne jamais trop zoomer
  });

  useEffect(() => {
    const handleFitModeChange = (e: any) => {
      const mode = e?.detail?.fitMode || localStorage.getItem('studycloud_wallpaper_fit_mode');
      if (mode === 'cover' || mode === 'contain') {
        setWallpaperFitMode(mode);
      }
    };
    window.addEventListener('studycloud_wallpaper_fit_mode_updated', handleFitModeChange);
    return () => window.removeEventListener('studycloud_wallpaper_fit_mode_updated', handleFitModeChange);
  }, []);


  const dragStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const isHorizontalDragRef = useRef<boolean>(false);
  const hasMovedRef = useRef<boolean>(false);

  const handleGoToPage = (targetIndex: number) => {
    setActivePageIndex(Math.max(0, Math.min(maxPageIndex, targetIndex)));
  };

  // Titre dynamique de l'espace affiché
  const getPageTitle = (pageIdx: number): string => {
    if (pageIdx < orderedAppPages.length) {
      const spaceNum = orderedAppPages.length - pageIdx;
      return `Mes applications • Espace ${spaceNum}`;
    }
    if (pageIdx === espaceLibreIndex) {
      return `Espace libre • Page ${espaceLibreIndex + 1}`;
    }
    return `Écran d'accueil • Page ${totalPages}`;
  };

  // Navigation fluide au clavier (Flèches gauche / droite et touche Échap)
  useEffect(() => {
    if (!isActive || viewMode !== 'home') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape' && openedAppSite) {
        setOpenedAppSite(null);
        return;
      }
      if (e.key === 'ArrowLeft') {
        setActivePageIndex(prev => Math.max(0, prev - 1));
      } else if (e.key === 'ArrowRight') {
        setActivePageIndex(prev => Math.min(maxPageIndex, prev + 1));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isActive, viewMode, maxPageIndex, openedAppSite]);

  // Sur mobile, bloquer strictement tout défilement vertical parasite sur l'écran d'accueil
  // et toujours restaurer un défilement propre à la sortie (ne jamais laisser overflow='hidden' bloqué sur Profil)
  useEffect(() => {
    if (!isActive || viewMode !== 'home') {
      if (document.body.style.overflow === 'hidden') {
        document.body.style.overflow = '';
      }
      if (document.body.style.overscrollBehavior === 'none') {
        document.body.style.overscrollBehavior = '';
      }
      return;
    }
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';

    return () => {
      document.body.style.overflow = '';
      document.body.style.overscrollBehavior = '';
    };
  }, [isActive, viewMode]);

  const topHeaderRef = useRef<HTMLDivElement | null>(null);

  // Sécurité globale : réinitialiser immédiatement l'état de glissement si le pointeur sort de la fenêtre ou relâche ailleurs
  useEffect(() => {
    const resetDragState = () => {
      if (dragStartRef.current || isHorizontalDragRef.current || hasMovedRef.current) {
        dragStartRef.current = null;
        isHorizontalDragRef.current = false;
        setIsDragging(false);
        setDragOffset(0);
        setTimeout(() => {
          hasMovedRef.current = false;
        }, 0);
      }
    };
    window.addEventListener('mouseup', resetDragState);
    window.addEventListener('touchend', resetDragState);
    window.addEventListener('touchcancel', resetDragState);
    window.addEventListener('pointercancel', resetDragState);
    window.addEventListener('blur', resetDragState);
    return () => {
      window.removeEventListener('mouseup', resetDragState);
      window.removeEventListener('touchend', resetDragState);
      window.removeEventListener('touchcancel', resetDragState);
      window.removeEventListener('pointercancel', resetDragState);
      window.removeEventListener('blur', resetDragState);
    };
  }, []);

  // Gestion tactile fluide pour téléphone et tablette
  const handleTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    dragStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      time: Date.now()
    };
    isHorizontalDragRef.current = false;
    hasMovedRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!dragStartRef.current || maxPageIndex <= 0) return;
    const touch = e.touches[0];
    const deltaX = touch.clientX - dragStartRef.current.x;
    const deltaY = touch.clientY - dragStartRef.current.y;

    if (!isHorizontalDragRef.current) {
      if (Math.abs(deltaX) > 14 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
        isHorizontalDragRef.current = true;
        setIsDragging(true);
        hasMovedRef.current = true;
      }
    }

    if (isHorizontalDragRef.current) {
      let adjustedDelta = deltaX;
      if (activePageIndex === 0 && deltaX > 0) {
        adjustedDelta = deltaX * 0.25;
      } else if (activePageIndex === maxPageIndex && deltaX < 0) {
        adjustedDelta = deltaX * 0.25;
      }
      setDragOffset(adjustedDelta);
    }
  };

  const handleTouchEnd = () => {
    if (!dragStartRef.current) {
      setIsDragging(false);
      setDragOffset(0);
      hasMovedRef.current = false;
      return;
    }
    const deltaX = dragOffset;
    const elapsed = Date.now() - dragStartRef.current.time;
    const velocity = Math.abs(deltaX) / (elapsed || 1);

    setIsDragging(false);
    setDragOffset(0);
    dragStartRef.current = null;
    const didSwipe = isHorizontalDragRef.current;
    isHorizontalDragRef.current = false;

    const threshold = 35;
    const fastFlick = velocity > 0.3 && Math.abs(deltaX) > 15;

    if (didSwipe && (deltaX > threshold || (deltaX > 15 && fastFlick))) {
      setActivePageIndex(prev => Math.max(0, prev - 1));
    } else if (didSwipe && (deltaX < -threshold || (deltaX < -15 && fastFlick))) {
      setActivePageIndex(prev => Math.min(maxPageIndex, prev + 1));
    }

    if (didSwipe) {
      setTimeout(() => {
        hasMovedRef.current = false;
      }, 30);
    } else {
      hasMovedRef.current = false;
    }
  };

  // Gestion souris pour desktop
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      time: Date.now()
    };
    isHorizontalDragRef.current = false;
    hasMovedRef.current = false;
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragStartRef.current) return;
    if ((e.buttons & 1) === 0) {
      dragStartRef.current = null;
      isHorizontalDragRef.current = false;
      hasMovedRef.current = false;
      setIsDragging(false);
      setDragOffset(0);
      return;
    }
    if (maxPageIndex <= 0) return;
    const deltaX = e.clientX - dragStartRef.current.x;
    const deltaY = e.clientY - dragStartRef.current.y;
    if (!isHorizontalDragRef.current && Math.abs(deltaX) > 18 && Math.abs(deltaX) > Math.abs(deltaY) * 1.25) {
      isHorizontalDragRef.current = true;
      setIsDragging(true);
      hasMovedRef.current = true;
    }
    if (isHorizontalDragRef.current) {
      let adjustedDelta = deltaX;
      if (activePageIndex === 0 && deltaX > 0) {
        adjustedDelta = deltaX * 0.25;
      } else if (activePageIndex === maxPageIndex && deltaX < 0) {
        adjustedDelta = deltaX * 0.25;
      }
      setDragOffset(adjustedDelta);
    }
  };

  const handleMouseUp = () => {
    if (!dragStartRef.current) {
      hasMovedRef.current = false;
      return;
    }
    const deltaX = dragOffset;
    const elapsed = Date.now() - dragStartRef.current.time;
    const velocity = Math.abs(deltaX) / (elapsed || 1);

    setIsDragging(false);
    setDragOffset(0);
    dragStartRef.current = null;
    const didDrag = isHorizontalDragRef.current;
    isHorizontalDragRef.current = false;

    const threshold = 35;
    const fastFlick = velocity > 0.3 && Math.abs(deltaX) > 15;

    if (didDrag && (deltaX > threshold || (deltaX > 15 && fastFlick))) {
      setActivePageIndex(prev => Math.max(0, prev - 1));
    } else if (didDrag && (deltaX < -threshold || (deltaX < -15 && fastFlick))) {
      setActivePageIndex(prev => Math.min(maxPageIndex, prev + 1));
    }

    if (didDrag) {
      setTimeout(() => {
        hasMovedRef.current = false;
      }, 30);
    } else {
      hasMovedRef.current = false;
    }
  };

  // Rendu 3D identique aux applications par défaut pour les sites installés depuis DKD Store
  const renderInstalledApp = (site: UserDashboardSite) => {
    const domain = (() => {
      try {
        const u = new URL(site.url.includes('://') ? site.url : `https://${site.url}`);
        return u.hostname.replace(/^www\./, '');
      } catch {
        return site.url;
      }
    })();

    const logoSrc = site.logo_url && site.logo_url.trim() !== ''
      ? site.logo_url
      : `https://www.google.com/s2/favicons?domain=${domain}&sz=128`;

    return (
      <div
        key={site.id || site.site_id}
        onClick={(e) => {
          if (hasMovedRef.current) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          setOpenedAppSite(site);
          setOpenedAppIframeKey(k => k + 1);
        }}
        className="flex group flex-col items-center cursor-pointer w-full max-w-[76px] sm:max-w-[84px] md:max-w-none md:w-full transition-transform duration-200 select-none hover:scale-105 active:scale-[0.98]"
        title={`${site.name} — Cliquer pour ouvrir dans StudyCloud`}
      >
        {/* Conteneur avec la même taille, dimensions et effets 3D que les icônes par défaut */}
        <div className="w-14 h-14 sm:w-16 sm:h-16 md:w-18 md:h-18 lg:w-20 lg:h-20 flex items-center justify-center transition-all duration-300 filter drop-shadow-[0_8px_16px_rgba(0,0,0,0.22)] dark:drop-shadow-[0_10px_24px_rgba(0,0,0,0.6)] group-hover:drop-shadow-[0_14px_28px_rgba(249,115,22,0.35)] group-hover:scale-110 active:scale-95">
          <div className="relative w-full h-full rounded-[18px] sm:rounded-[22px] md:rounded-[24px] bg-gradient-to-b from-white via-[#fcfbf7] to-[#e4ded5] dark:from-[#24324d] dark:via-[#1a253a] dark:to-[#0f172a] border-2 border-stone-800/80 dark:border-slate-500/80 shadow-[inset_0_2px_4px_rgba(255,255,255,0.7),inset_0_-2px_4px_rgba(0,0,0,0.15)] flex items-center justify-center p-1 sm:p-1.5 overflow-hidden">
            {/* Reflet lumineux 3D en haut */}
            <div className="absolute top-0 inset-x-0 h-2/5 bg-gradient-to-b from-white/40 dark:from-white/15 to-transparent pointer-events-none rounded-t-[16px] sm:rounded-t-[20px]" />
            <img
              key={logoSrc}
              src={logoSrc}
              alt={site.name}
              className="w-full h-full object-cover rounded-[13px] sm:rounded-[16px] md:rounded-[18px]"
              loading="lazy"
              onError={(e) => {
                const img = e.currentTarget;
                const step = img.dataset.fallbackStep || '0';
                if (step === '0' && logoSrc.includes('/api/storage/file/') && !logoSrc.includes('api-worker.dkd-technologies.com')) {
                  img.dataset.fallbackStep = '1';
                  const idx = logoSrc.indexOf('/api/storage/file/');
                  img.src = `https://api-worker.dkd-technologies.com${logoSrc.slice(idx)}`;
                } else if (step !== '2' && step !== '3') {
                  img.dataset.fallbackStep = '2';
                  img.src = `https://www.google.com/s2/favicons?domain=${domain}&sz=128`;
                } else {
                  img.dataset.fallbackStep = '3';
                  img.style.display = 'none';
                }
              }}
            />
          </div>
        </div>

        {/* Libellé avec gestion du fond d'écran */}
        <span className={`text-[8.5px] sm:text-[9.5px] md:text-[10.5px] font-bold mt-1 md:mt-1.5 text-center px-0.5 leading-tight tracking-tight w-full line-clamp-2 transition-colors ${
          dashboardWallpaper && viewMode === 'home'
            ? 'text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)] bg-black/45 px-1 md:px-1.5 py-0.5 rounded-full border border-white/10'
            : 'text-stone-900 dark:text-stone-100'
        }`}>
          {site.name}
        </span>
      </div>
    );
  };

  const [isMatiereMenuOpen, setIsMatiereMenuOpen] = useState(false);
  const [showEmptyError, setShowEmptyError] = useState(false);
  const [editingMatiere, setEditingMatiere] = useState<{ index: number; name: string; coefficient: string } | null>(null);
  const [matieresList, setMatieresList] = useState<{ name: string; coefficient: string }[]>([
    { name: '', coefficient: '' }
  ]);
  const { data: serverMatieres } = useMatieresList();
  const [savedMatieres, setSavedMatieres] = useState<{ id?: string; name: string; coefficient: string; color?: string }[]>(() => {
    const saved = localStorage.getItem('unifolder_saved_matieres');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) { }
    }
    return [];
  });

  // Synchronisation continue réactive avec TanStack Query (@tanstack/react-query vers Hono/D1)
  useEffect(() => {
    if (serverMatieres && Array.isArray(serverMatieres)) {
      const apiMatieres = serverMatieres.map((m: any) => ({
        id: m.id,
        name: m.name,
        coefficient: String(m.coefficient ?? '1'),
        color: m.color || '#EA580C',
      }));
      setSavedMatieres(apiMatieres);
      localStorage.setItem('unifolder_saved_matieres', JSON.stringify(apiMatieres));
    }
  }, [serverMatieres]);

  const isInitialMatieresMount = useRef(true);
  useEffect(() => {
    if (isInitialMatieresMount.current) {
      isInitialMatieresMount.current = false;
      return;
    }
    localStorage.setItem('unifolder_saved_matieres', JSON.stringify(savedMatieres));
    triggerDebouncedCloudBackup();
  }, [savedMatieres]);

  useEffect(() => {
    const handleDataRestored = () => {
      const saved = localStorage.getItem('unifolder_saved_matieres');
      if (saved) {
        try { setSavedMatieres(JSON.parse(saved)); } catch (e) { }
      } else {
        setSavedMatieres([]);
      }
    };
    window.addEventListener('unifolder_data_restored', handleDataRestored);
    window.addEventListener('unifolder_matieres_updated', handleDataRestored);
    return () => {
      window.removeEventListener('unifolder_data_restored', handleDataRestored);
      window.removeEventListener('unifolder_matieres_updated', handleDataRestored);
    };
  }, []);

  const notify = (_msg: string) => {
    // Supprimé selon la demande utilisateur
  };

  const handleDeleteMatiere = (index: number) => {
    const mat = savedMatieres[index];
    if (!mat) return;
    if (!window.confirm(`Voulez-vous vraiment supprimer le dossier de la matière "${mat.name}" ainsi que ses fichiers ?`)) return;
    localStorage.removeItem(`unifolder_matiere_files_${mat.name}`);
    setSavedMatieres(prev => {
      const updated = prev.filter((_, i) => i !== index);
      localStorage.setItem('unifolder_saved_matieres', JSON.stringify(updated));
      return updated;
    });
    if (mat.id) {
      StudyCloudAPI.deleteMatiere(mat.id).catch(() => { });
    } else if (mat.name) {
      StudyCloudAPI.deleteMatiere(mat.name).catch(() => { });
    }
    window.dispatchEvent(new Event('unifolder_matieres_updated'));
    window.dispatchEvent(new Event('unifolder_files_updated'));
    notify("Matière supprimée avec succès !");
  };

  const handleEditMatiere = (index: number, name: string, coefficient: string) => {
    setEditingMatiere({ index, name, coefficient });
  };

  const handleUpdateMatiereColor = (index: number, color: string) => {
    const mat = savedMatieres[index];
    if (!mat) return;
    const userId = getCurrentUserId() || localStorage.getItem('unifolder_user_id') || '';
    const matId = mat.id || ('mat-' + Date.now() + '-' + index);

    setSavedMatieres(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], id: matId, color };
      localStorage.setItem('unifolder_saved_matieres', JSON.stringify(updated));
      return updated;
    });

    if (userId && userId !== 'default-user') {
      StudyCloudAPI.createMatiere({
        id: matId,
        userId,
        name: mat.name,
        coefficient: parseFloat(mat.coefficient) || 1.0,
        color: color,
      }).catch((err) => console.warn('Erreur mise à jour couleur matière D1:', err));
    }

    window.dispatchEvent(new Event('unifolder_matieres_updated'));
  };

  const [showThreeDotsMenu, setShowThreeDotsMenu] = useState(false);
  const [activeModal, setActiveModal] = useState<'none' | 'schedule' | 'grades'>('none');

  // Gestion unifiée du bouton retour (Android + iPhone/iOS)
  useBackHandler(
    isActive && viewMode !== 'home',
    () => {
      if (viewMode === 'abondamment' || viewMode === 'level-menu') {
        const target = previousViewMode || 'home';
        setPreviousViewMode('home');
        setViewMode(target);
      } else {
        setViewMode('home');
      }
    },
    'folders-viewmode'
  );
  useBackHandler(isActive && activeModal !== 'none', () => setActiveModal('none'), 'folders-active-modal');
  useBackHandler(isActive && isAssistantOpen, () => setIsAssistantOpen(false), 'folders-assistant');
  useBackHandler(isActive && isMatiereMenuOpen, () => setIsMatiereMenuOpen(false), 'folders-matiere');
  useBackHandler(isActive && showThreeDotsMenu, () => setShowThreeDotsMenu(false), 'folders-threedots');
  useBackHandler(isActive && isMobileOptionsOpen, () => {
    setIsMobileOptionsOpen(false);
    setIsMobileLangExpanded(false);
  }, 'folders-mobile-options');


  const renderBlock = (id: string, index: number) => {
    let defaultAction = () => { };
    let iconContent = null;
    let label = '';

    switch (id) {
      case 'files':
        label = 'Mes fichiers';
        defaultAction = () => setViewMode('files-menu');
        iconContent = (
          <div className="w-full h-full flex items-center justify-center">
            <svg className="w-full h-full" viewBox="0 0 100 90" fill="none" xmlns="http://www.w3.org/2000/svg">
              <defs>
                {/* Dos et onglet arrière en Dégradé Bleu Roi / Électrique */}
                <linearGradient id="p2FilesBackBlueGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#38BDF8" />
                  <stop offset="40%" stopColor="#2563EB" />
                  <stop offset="100%" stopColor="#1D4ED8" />
                </linearGradient>

                {/* Face avant du dossier en Dégradé Orange Vibrant / Ambré */}
                <linearGradient id="p2FilesFrontOrangeGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FED7AA" />
                  <stop offset="25%" stopColor="#FB923C" />
                  <stop offset="70%" stopColor="#EA580C" />
                  <stop offset="100%" stopColor="#C2410C" />
                </linearGradient>

                {/* Papier intérieur avec bordure bleutée */}
                <linearGradient id="p2FilesPaperGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FFFFFF" />
                  <stop offset="100%" stopColor="#F0F9FF" />
                </linearGradient>
              </defs>

              {/* Onglet et dos du dossier en BLEU intense */}
              <path
                d="M 14 20 C 14 16 17 13 21 13 L 42 13 C 45 13 48 16 50 19 L 54 24 L 84 24 C 88 24 91 27 91 31 L 91 46 L 14 46 Z"
                fill="url(#p2FilesBackBlueGrad)"
                stroke="#18181B"
                strokeWidth="1.3"
                strokeLinejoin="round"
              />

              {/* Liseré lumineux cyan sur le haut de l'onglet bleu */}
              <path
                d="M 21 15 L 42 15 C 44 15 46 17 48 19 L 51 24 L 84 24"
                stroke="#BAE6FD"
                strokeWidth="1.2"
                strokeLinecap="round"
              />

              {/* Feuilles de documents blancs/bleutés qui dépassent à l'intérieur */}
              <rect x="22" y="18" width="56" height="34" rx="4" fill="url(#p2FilesPaperGrad)" stroke="#BAE6FD" strokeWidth="1" />
              <line x1="30" y1="25" x2="68" y2="25" stroke="#38BDF8" strokeWidth="2.2" strokeLinecap="round" />
              <line x1="30" y1="31" x2="56" y2="31" stroke="#93C5FD" strokeWidth="2.2" strokeLinecap="round" />

              {/* Corps principal avant du dossier en ORANGE chaleureux 3D */}
              <path
                d="
                  M 14 34
                  L 44 34
                  C 48 34 50 36 52 38
                  C 54 40 56 42 60 42
                  L 86 42
                  C 91 42 94 45 94 49
                  L 92 78
                  C 92 82 88 85 84 85
                  L 16 85
                  C 11 85 8 82 8 78
                  L 8 40
                  C 8 36 10 34 14 34
                  Z
                "
                fill="url(#p2FilesFrontOrangeGrad)"
                stroke="#18181B"
                strokeWidth="1.3"
                strokeLinejoin="round"
                strokeLinecap="round"
              />

              {/* Liseré fin BLEU ÉLECTRIQUE sur le pli supérieur du rabat orange (mélange orange & bleu parfait) */}
              <path
                d="M 14 36 L 43 36 C 47 36 49 38 51 40 C 53 42 55 44 59 44 L 86 44"
                stroke="#0284C7"
                strokeWidth="2"
                strokeLinecap="round"
              />

              {/* Reflet de brillance dorée sous le liseré */}
              <path
                d="M 14 39 L 43 39"
                stroke="#FEF08A"
                strokeWidth="1.2"
                strokeLinecap="round"
                opacity="0.8"
              />
            </svg>
          </div>
        );
        break;

      case 'schedule':
        label = 'Mon emploi du temps';
        defaultAction = () => setViewMode('schedule-menu');
        iconContent = (
          <div className="w-full h-full flex items-center justify-center">
            <svg className="w-full h-full" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <linearGradient id="p2SchedHeaderGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#F87171" />
                  <stop offset="100%" stopColor="#DC2626" />
                </linearGradient>
                <linearGradient id="p2SchedBodyGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FFFFFF" />
                  <stop offset="100%" stopColor="#F1F5F9" />
                </linearGradient>
                <linearGradient id="p2RingGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#E2E8F0" />
                  <stop offset="50%" stopColor="#FFFFFF" />
                  <stop offset="100%" stopColor="#94A3B8" />
                </linearGradient>
              </defs>
              <rect x="12" y="18" width="76" height="72" rx="14" fill="url(#p2SchedBodyGrad)" stroke="#18181B" strokeWidth="1.3" />
              <path
                d="M 12 32 C 12 24 18 18 26 18 L 74 18 C 82 18 88 24 88 32 L 88 38 L 12 38 Z"
                fill="url(#p2SchedHeaderGrad)"
                stroke="#18181B"
                strokeWidth="1.3"
              />
              <text x="50" y="31" fill="#FFFFFF" fontSize="10" fontWeight="900" textAnchor="middle" letterSpacing="2">EDT</text>
              <rect x="28" y="10" width="7" height="15" rx="3.5" fill="url(#p2RingGrad)" stroke="#18181B" strokeWidth="1" />
              <rect x="65" y="10" width="7" height="15" rx="3.5" fill="url(#p2RingGrad)" stroke="#18181B" strokeWidth="1" />
              <text x="50" y="66" fill="#1E293B" fontSize="26" fontWeight="900" textAnchor="middle">17</text>
              <rect x="28" y="72" width="44" height="4" rx="2" fill="#38BDF8" />
              <rect x="34" y="79" width="32" height="3" rx="1.5" fill="#34D399" />
            </svg>
          </div>
        );
        break;

      case 'notes':
        label = 'Bloc-notes';
        defaultAction = () => setViewMode('notes-menu');
        iconContent = (
          <div className="w-full h-full flex items-center justify-center">
            <svg className="w-full h-full" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <linearGradient id="p2NotesCoverGrad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#38BDF8" />
                  <stop offset="100%" stopColor="#0284C7" />
                </linearGradient>
                <linearGradient id="p2NotesPencilGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#FDBA74" />
                  <stop offset="50%" stopColor="#F97316" />
                  <stop offset="100%" stopColor="#EA580C" />
                </linearGradient>
              </defs>
              <rect x="12" y="12" width="72" height="76" rx="8" fill="url(#p2NotesCoverGrad)" stroke="#18181B" strokeWidth="1.3" />
              <rect x="16" y="15" width="64" height="70" rx="5" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1" />
              <line x1="26" y1="28" x2="70" y2="28" stroke="#93C5FD" strokeWidth="2.2" strokeLinecap="round" />
              <line x1="26" y1="38" x2="70" y2="38" stroke="#E2E8F0" strokeWidth="2.2" strokeLinecap="round" />
              <line x1="26" y1="48" x2="70" y2="48" stroke="#E2E8F0" strokeWidth="2.2" strokeLinecap="round" />
              <line x1="26" y1="58" x2="56" y2="58" stroke="#E2E8F0" strokeWidth="2.2" strokeLinecap="round" />
              <line x1="26" y1="68" x2="64" y2="68" stroke="#E2E8F0" strokeWidth="2.2" strokeLinecap="round" />
              <line x1="30" y1="15" x2="30" y2="85" stroke="#FCA5A5" strokeWidth="1.2" strokeDasharray="3 2" />
              {[22, 34, 46, 58, 70].map(y => (
                <ellipse key={y} cx="14" cy={y} rx="3" ry="2" fill="#E2E8F0" stroke="#18181B" strokeWidth="1" />
              ))}
              <g transform="translate(60, 34) rotate(32)">
                <rect x="0" y="0" width="10" height="46" rx="2" fill="url(#p2NotesPencilGrad)" stroke="#18181B" strokeWidth="1" />
                <path d="M 0 46 L 5 56 L 10 46 Z" fill="#FED7AA" stroke="#18181B" strokeWidth="1" />
                <path d="M 3.5 52 L 5 56 L 6.5 52 Z" fill="#18181B" />
                <rect x="0" y="0" width="10" height="8" rx="2" fill="#F43F5E" />
                <rect x="0" y="7" width="10" height="3" fill="#CBD5E1" />
              </g>
            </svg>
          </div>
        );
        break;

      case 'grades':
        label = "Mes notes d'évaluation";
        defaultAction = () => setViewMode('grades-menu');
        iconContent = (
          <div className="w-full h-full flex items-center justify-center">
            <svg className="w-full h-full" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <linearGradient id="p2GradesBoardGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#F59E0B" />
                  <stop offset="100%" stopColor="#D97706" />
                </linearGradient>
                <linearGradient id="p2GradesClipGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#94A3B8" />
                  <stop offset="50%" stopColor="#F8FAFC" />
                  <stop offset="100%" stopColor="#64748B" />
                </linearGradient>
              </defs>
              <rect x="12" y="14" width="76" height="78" rx="12" fill="url(#p2GradesBoardGrad)" stroke="#18181B" strokeWidth="1.3" />
              <rect x="18" y="20" width="64" height="68" rx="6" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1" />
              <rect x="34" y="8" width="32" height="14" rx="4" fill="url(#p2GradesClipGrad)" stroke="#18181B" strokeWidth="1.2" />
              <circle cx="50" cy="14" r="3" fill="#1E293B" />
              {[32, 44, 56, 68].map((y, i) => (
                <g key={y}>
                  <rect x="24" y={y} width="10" height="10" rx="3" fill="#10B981" />
                  <path d={`M 26.5 ${y + 5} L 28.5 ${y + 7.5} L 31.5 ${y + 3}`} stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  <rect x="38" y={y + 1.5} width={26 + (i % 2) * 8} height="3" rx="1.5" fill="#1E293B" />
                  <rect x="38" y={y + 6} width={16 + (i % 3) * 6} height="2" rx="1" fill="#94A3B8" />
                </g>
              ))}
              <circle cx="72" cy="74" r="10" fill="#F59E0B" stroke="#B45309" strokeWidth="1" />
              <text x="72" y="78" fill="#FFFFFF" fontSize="10" fontWeight="900" textAnchor="middle">A+</text>
            </svg>
          </div>
        );
        break;

      case 'calendar':
        label = 'Calendrier';
        defaultAction = () => setViewMode('calendar-menu');
        iconContent = (
          <div className="w-full h-full flex items-center justify-center">
            <svg className="w-full h-full" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <linearGradient id="p2CalHeaderGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#EC4899" />
                  <stop offset="100%" stopColor="#BE185D" />
                </linearGradient>
                <linearGradient id="p2CalPaperGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FFFFFF" />
                  <stop offset="100%" stopColor="#F1F5F9" />
                </linearGradient>
              </defs>
              <rect x="12" y="16" width="76" height="74" rx="14" fill="url(#p2CalPaperGrad)" stroke="#18181B" strokeWidth="1.3" />
              <path
                d="M 12 30 C 12 22 18 16 26 16 L 74 16 C 82 16 88 22 88 30 L 88 36 L 12 36 Z"
                fill="url(#p2CalHeaderGrad)"
                stroke="#18181B"
                strokeWidth="1.3"
              />
              <text x="50" y="29" fill="#FFFFFF" fontSize="9.5" fontWeight="900" textAnchor="middle" letterSpacing="1.5">CALENDRIER</text>
              <rect x="28" y="10" width="7" height="13" rx="3.5" fill="#CBD5E1" stroke="#18181B" strokeWidth="1" />
              <rect x="65" y="10" width="7" height="13" rx="3.5" fill="#CBD5E1" stroke="#18181B" strokeWidth="1" />
              {[45, 57, 69, 81].map(rowY => (
                <g key={rowY}>
                  {[24, 37, 50, 63, 76].map(colX => {
                    const isSpecial = (rowY === 57 && colX === 50);
                    return isSpecial ? (
                      <circle key={colX} cx={colX} cy={rowY} r="5.5" fill="#EC4899" />
                    ) : (
                      <circle key={colX} cx={colX} cy={rowY} r="3.5" fill="#CBD5E1" />
                    );
                  })}
                </g>
              ))}
            </svg>
          </div>
        );
        break;

      case 'favorites':
        label = 'Favoris';
        defaultAction = () => setViewMode('favorites-menu');
        iconContent = (
          <div className="w-full h-full flex items-center justify-center">
            <svg className="w-full h-full" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <linearGradient id="p2FavHeart3DGrad" x1="20" y1="12" x2="80" y2="88" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#FB7185" />
                  <stop offset="30%" stopColor="#F43F5E" />
                  <stop offset="70%" stopColor="#E11D48" />
                  <stop offset="100%" stopColor="#9F1239" />
                </linearGradient>
                <linearGradient id="p2FavHighlightGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.85" />
                  <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path
                d="M 50 84 C 50 84 14 58 14 33 C 14 18 26 10 38 10 C 45 10 50 15 50 15 C 50 15 55 10 62 10 C 74 10 86 18 86 33 C 86 58 50 84 50 84 Z"
                fill="url(#p2FavHeart3DGrad)"
                stroke="#18181B"
                strokeWidth="1.3"
                strokeLinejoin="round"
              />
              <path
                d="M 23 30 C 23 20 29 14 38 14 C 43 14 47 17 48 19 C 42 20 30 24 25 36 C 24 34 23 32 23 30 Z"
                fill="url(#p2FavHighlightGrad)"
              />
              <path
                d="M 72 22 L 74 28 L 80 30 L 74 32 L 72 38 L 70 32 L 64 30 L 70 28 Z"
                fill="#FEF08A"
              />
            </svg>
          </div>
        );
        break;

      case 'clock':
        label = 'Horloge';
        defaultAction = () => setViewMode('clock-menu');
        iconContent = (
          <div className="w-full h-full flex items-center justify-center">
            <svg className="w-full h-full" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <linearGradient id="p2ClockBodyGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#F87171" />
                  <stop offset="40%" stopColor="#EF4444" />
                  <stop offset="100%" stopColor="#B91C1C" />
                </linearGradient>
                <linearGradient id="p2ClockBellGrad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#FCA5A5" />
                  <stop offset="100%" stopColor="#991B1B" />
                </linearGradient>
              </defs>
              <rect x="22" y="76" width="9" height="16" rx="3.5" fill="#64748B" stroke="#18181B" strokeWidth="1" transform="rotate(25 26 84)" />
              <rect x="69" y="76" width="9" height="16" rx="3.5" fill="#64748B" stroke="#18181B" strokeWidth="1" transform="rotate(-25 73 84)" />
              <path d="M 18 30 C 14 18 30 12 36 22 Z" fill="url(#p2ClockBellGrad)" stroke="#18181B" strokeWidth="1.3" />
              <path d="M 82 30 C 86 18 70 12 64 22 Z" fill="url(#p2ClockBellGrad)" stroke="#18181B" strokeWidth="1.3" />
              <rect x="47" y="12" width="6" height="10" rx="2" fill="#94A3B8" stroke="#18181B" strokeWidth="1" />
              <circle cx="50" cy="52" r="36" fill="url(#p2ClockBodyGrad)" stroke="#18181B" strokeWidth="1.3" />
              <circle cx="50" cy="52" r="28" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1" />
              <line x1="50" y1="28" x2="50" y2="32" stroke="#94A3B8" strokeWidth="2.5" strokeLinecap="round" />
              <line x1="50" y1="72" x2="50" y2="76" stroke="#94A3B8" strokeWidth="2.5" strokeLinecap="round" />
              <line x1="26" y1="52" x2="30" y2="52" stroke="#94A3B8" strokeWidth="2.5" strokeLinecap="round" />
              <line x1="70" y1="52" x2="74" y2="52" stroke="#94A3B8" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M 50 52 L 50 36" stroke="#1E293B" strokeWidth="4.5" strokeLinecap="round" />
              <path d="M 50 52 L 66 52" stroke="#1E293B" strokeWidth="3.5" strokeLinecap="round" />
              <circle cx="50" cy="52" r="4" fill="#EF4444" />
            </svg>
          </div>
        );
        break;

      case 'level':
        label = "Évolution & Stats";
        defaultAction = () => {
          setPreviousViewMode('home');
          setViewMode('level-menu');
        };
        iconContent = (
          <div className="w-full h-full flex items-center justify-center">
            <svg className="w-full h-full" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <linearGradient id="p2BarGrad1" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#38BDF8" />
                  <stop offset="100%" stopColor="#0284C7" />
                </linearGradient>
                <linearGradient id="p2BarGrad2" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#818CF8" />
                  <stop offset="100%" stopColor="#4F46E5" />
                </linearGradient>
                <linearGradient id="p2BarGrad3" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#34D399" />
                  <stop offset="100%" stopColor="#059669" />
                </linearGradient>
                <linearGradient id="p2BarGrad4" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FBBF24" />
                  <stop offset="100%" stopColor="#D97706" />
                </linearGradient>
                <linearGradient id="p2StatsPlateGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#334155" />
                  <stop offset="100%" stopColor="#0F172A" />
                </linearGradient>
              </defs>
              <ellipse cx="50" cy="85" rx="42" ry="9" fill="url(#p2StatsPlateGrad)" stroke="#18181B" strokeWidth="1.2" />
              <ellipse cx="50" cy="83" rx="40" ry="7" fill="#1E293B" />
              <rect x="18" y="55" width="12" height="28" rx="4" fill="url(#p2BarGrad1)" stroke="#18181B" strokeWidth="1" />
              <rect x="34" y="43" width="12" height="40" rx="4" fill="url(#p2BarGrad2)" stroke="#18181B" strokeWidth="1" />
              <rect x="50" y="31" width="12" height="52" rx="4" fill="url(#p2BarGrad3)" stroke="#18181B" strokeWidth="1" />
              <rect x="66" y="17" width="12" height="66" rx="4" fill="url(#p2BarGrad4)" stroke="#18181B" strokeWidth="1" />
              <path
                d="M 20 52 Q 46 36 74 13"
                stroke="#EF4444"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <path
                d="M 64 13 L 76 13 L 76 25 Z"
                fill="#EF4444"
              />
            </svg>
          </div>
        );
        break;

      case 'calculator':
        label = 'Calculatrice';
        defaultAction = () => setViewMode('calculator-menu');
        iconContent = (
          <div className="w-full h-full flex items-center justify-center">
            <svg className="w-full h-full" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <linearGradient id="p2CalcBodyGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#334155" />
                  <stop offset="100%" stopColor="#1E293B" />
                </linearGradient>
                <linearGradient id="p2CalcScreenGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0F172A" />
                  <stop offset="100%" stopColor="#1E293B" />
                </linearGradient>
              </defs>
              <rect x="16" y="8" width="68" height="84" rx="14" fill="url(#p2CalcBodyGrad)" stroke="#18181B" strokeWidth="1.3" />
              <rect x="23" y="15" width="54" height="20" rx="6" fill="url(#p2CalcScreenGrad)" stroke="#0284C7" strokeWidth="1" />
              <text x="72" y="30" fill="#38BDF8" fontFamily="monospace" fontSize="14" fontWeight="900" textAnchor="end">397</text>
              <rect x="23" y="40" width="11.5" height="9" rx="3" fill="#EF4444" />
              <text x="28.75" y="46.5" fill="#FFFFFF" fontSize="5.5" fontWeight="bold" textAnchor="middle">AC</text>
              <rect x="37" y="40" width="11.5" height="9" rx="3" fill="#64748B" />
              <text x="42.75" y="46.5" fill="#FFFFFF" fontSize="6" fontWeight="bold" textAnchor="middle">%</text>
              <rect x="51" y="40" width="11.5" height="9" rx="3" fill="#64748B" />
              <text x="56.75" y="46.5" fill="#FFFFFF" fontSize="6" fontWeight="bold" textAnchor="middle">×</text>
              <rect x="65.5" y="40" width="11.5" height="9" rx="3" fill="#F97316" />
              <text x="71.25" y="46.5" fill="#FFFFFF" fontSize="6.5" fontWeight="bold" textAnchor="middle">÷</text>
              <rect x="23" y="51" width="11.5" height="9" rx="3" fill="#475569" />
              <text x="28.75" y="57.5" fill="#FFFFFF" fontSize="6" fontWeight="bold" textAnchor="middle">7</text>
              <rect x="37" y="51" width="11.5" height="9" rx="3" fill="#475569" />
              <text x="42.75" y="57.5" fill="#FFFFFF" fontSize="6" fontWeight="bold" textAnchor="middle">8</text>
              <rect x="51" y="51" width="11.5" height="9" rx="3" fill="#475569" />
              <text x="56.75" y="57.5" fill="#FFFFFF" fontSize="6" fontWeight="bold" textAnchor="middle">9</text>
              <rect x="65.5" y="51" width="11.5" height="9" rx="3" fill="#F97316" />
              <text x="71.25" y="57.5" fill="#FFFFFF" fontSize="7" fontWeight="bold" textAnchor="middle">-</text>
              <rect x="23" y="62" width="11.5" height="9" rx="3" fill="#475569" />
              <text x="28.75" y="68.5" fill="#FFFFFF" fontSize="6" fontWeight="bold" textAnchor="middle">4</text>
              <rect x="37" y="62" width="11.5" height="9" rx="3" fill="#475569" />
              <text x="42.75" y="68.5" fill="#FFFFFF" fontSize="6" fontWeight="bold" textAnchor="middle">5</text>
              <rect x="51" y="62" width="11.5" height="9" rx="3" fill="#475569" />
              <text x="56.75" y="68.5" fill="#FFFFFF" fontSize="6" fontWeight="bold" textAnchor="middle">6</text>
              <rect x="65.5" y="62" width="11.5" height="9" rx="3" fill="#F97316" />
              <text x="71.25" y="68.5" fill="#FFFFFF" fontSize="7" fontWeight="bold" textAnchor="middle">+</text>
              <rect x="23" y="73" width="11.5" height="9" rx="3" fill="#475569" />
              <text x="28.75" y="79.5" fill="#FFFFFF" fontSize="6" fontWeight="bold" textAnchor="middle">1</text>
              <rect x="37" y="73" width="11.5" height="9" rx="3" fill="#475569" />
              <text x="42.75" y="79.5" fill="#FFFFFF" fontSize="6" fontWeight="bold" textAnchor="middle">2</text>
              <rect x="51" y="73" width="11.5" height="9" rx="3" fill="#475569" />
              <text x="56.75" y="79.5" fill="#FFFFFF" fontSize="6" fontWeight="bold" textAnchor="middle">3</text>
              <rect x="65.5" y="73" width="11.5" height="9" rx="3" fill="#10B981" />
              <text x="71.25" y="79.5" fill="#FFFFFF" fontSize="7.5" fontWeight="bold" textAnchor="middle">=</text>
            </svg>
          </div>
        );
        break;

      case 'storage':
        label = 'Mon stockage';
        defaultAction = () => setViewMode('storage-menu');
        iconContent = (
          <div className="w-full h-full flex items-center justify-center">
            <svg className="w-full h-full" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <linearGradient id="p2StorageCloudGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#38BDF8" />
                  <stop offset="100%" stopColor="#0284C7" />
                </linearGradient>
              </defs>
              <path
                d="M 32 44 C 22 44 14 36 14 26 C 14 17 21 9 30 8 C 35 2 48 0 58 6 C 64 2 74 4 78 11 C 86 12 92 20 92 29 C 92 38 84 44 74 44 Z"
                fill="url(#p2StorageCloudGrad)"
                stroke="#18181B"
                strokeWidth="1.3"
              />
              <path d="M 22 48 v 10 c 0 4.5 12.5 8 28 8 s 28 -3.5 28 -8 v -10" fill="#0284C7" stroke="#18181B" strokeWidth="1.2" />
              <ellipse cx="50" cy="48" rx="28" ry="8" fill="#E2E8F0" stroke="#18181B" strokeWidth="1.2" />
              <circle cx="34" cy="58" r="2.2" fill="#22C55E" />
              <circle cx="42" cy="58" r="2.2" fill="#38BDF8" />
              <path d="M 22 62 v 10 c 0 4.5 12.5 8 28 8 s 28 -3.5 28 -8 v -10" fill="#0369A1" stroke="#18181B" strokeWidth="1.2" />
              <ellipse cx="50" cy="62" rx="28" ry="8" fill="#38BDF8" stroke="#18181B" strokeWidth="1.2" />
              <circle cx="34" cy="72" r="2.2" fill="#22C55E" />
              <circle cx="42" cy="72" r="2.2" fill="#F8FAFC" />
              <path d="M 22 76 v 10 c 0 4.5 12.5 8 28 8 s 28 -3.5 28 -8 v -10" fill="#0F172A" stroke="#18181B" strokeWidth="1.2" />
              <ellipse cx="50" cy="76" rx="28" ry="8" fill="#0284C7" stroke="#18181B" strokeWidth="1.2" />
              <circle cx="34" cy="86" r="2.2" fill="#22C55E" />
              <circle cx="42" cy="86" r="2.2" fill="#FACC15" />
            </svg>
          </div>
        );
        break;

      case 'teacher-classes':
        label = 'NoteFlow';
        defaultAction = () => {
          setViewMode('teacher-classes-menu');
        };
        iconContent = <NoteFlow3DIcon />;
        break;

      case 'ai-subscriptions':
        label = 'Crédits IA';
        defaultAction = () => {
          setTab('ai-subscriptions');
        };
        iconContent = <AiCredits3DIcon />;
        break;

      case 'subscriptions':
        label = 'Abonnements';
        defaultAction = () => {
          setPricingInitialTab('storage');
          setPreviousViewMode(viewMode === 'abondamment' ? 'home' : viewMode);
          setViewMode('abondamment');
        };
        iconContent = <Subscriptions3DIcon />;
        break;

      case 'my-subscriptions':
        label = 'Mes abonnements';
        defaultAction = () => {
          setTab('my-subscriptions');
        };
        iconContent = <MySubscriptions3DIcon />;
        break;

      case 'notifications-app':
        label = 'Notifications';
        defaultAction = () => {
          setShowBellNewMsgBubble(false);
          if (lastUnreadKeyRef.current) {
            try { sessionStorage.setItem('sc_bell_bubble_dismissed_key', lastUnreadKeyRef.current); } catch {}
          }
          setNotificationsInitialSection('all');
          setIsNotificationsOpen(true);
        };
        iconContent = (
          <div className="relative w-full h-full flex items-center justify-center">
            <Notifications3DIcon />
            {unreadNotificationsTotal > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[20px] h-[20px] px-1 rounded-full bg-red-600 text-white text-[10px] font-black flex items-center justify-center border-2 border-slate-900 shadow-lg">
                {unreadNotificationsTotal > 99 ? '99+' : unreadNotificationsTotal}
              </span>
            )}
          </div>
        );
        break;

      default:
        return null;
    }

    return (
      <div
        key={id}
        onClick={(e) => {
          if (hasMovedRef.current) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          defaultAction();
        }}
        className="flex group flex-col items-center cursor-pointer w-full max-w-[76px] sm:max-w-[84px] md:max-w-none md:w-full transition-transform duration-200 select-none"
      >
        <div className="w-14 h-14 sm:w-16 sm:h-16 md:w-18 md:h-18 lg:w-20 lg:h-20 flex items-center justify-center transition-all duration-300 filter drop-shadow-[0_8px_16px_rgba(0,0,0,0.18)] dark:drop-shadow-[0_10px_24px_rgba(0,0,0,0.55)] group-hover:drop-shadow-[0_14px_28px_rgba(0,0,0,0.28)] group-hover:scale-110 active:scale-95">
          {iconContent}
        </div>
        <span className={`text-[8.5px] sm:text-[9.5px] md:text-[10.5px] font-bold mt-1 md:mt-1.5 text-center px-0.5 leading-tight tracking-tight w-full line-clamp-2 transition-colors ${dashboardWallpaper && viewMode === 'home'
            ? 'text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)] bg-black/45 px-1 md:px-1.5 py-0.5 rounded-full border border-white/10'
            : 'text-stone-900 dark:text-stone-100'
          }`}>{label}</span>
      </div>
    );
  };

  // Schedule state
  const [scheduleItems, setScheduleItems] = useState<{ day: string; time: string; matiere: string; room: string }[]>(() => {
    const saved = localStorage.getItem('unifolder_schedule');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) { }
    }
    return [
      { day: 'Lundi', time: '08:00 - 10:00', matiere: 'Mathématiques', room: 'Salle 101' },
      { day: 'Mardi', time: '10:00 - 12:00', matiere: 'Anglais', room: 'Salle 203' }
    ];
  });

  useEffect(() => {
    localStorage.setItem('unifolder_schedule', JSON.stringify(scheduleItems));
  }, [scheduleItems]);

  const [newScheduleDay, setNewScheduleDay] = useState('Lundi');
  const [newScheduleTime, setNewScheduleTime] = useState('');
  const [newScheduleMatiere, setNewScheduleMatiere] = useState('');
  const [newScheduleRoom, setNewScheduleRoom] = useState('');

  // Grades state
  const [gradesItems, setGradesItems] = useState<{ matiere: string; grade: string; coefficient: string }[]>(() => {
    const saved = localStorage.getItem('unifolder_grades');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) { }
    }
    return [];
  });

  useEffect(() => {
    localStorage.setItem('unifolder_grades', JSON.stringify(gradesItems));
  }, [gradesItems]);

  const [newGradeMatiere, setNewGradeMatiere] = useState('');
  const [newGradeValue, setNewGradeValue] = useState('');
  const [newGradeCoeff, setNewGradeCoeff] = useState('');

  const viewerExpandLevel = useViewerExpandLevel();
  const isDedicatedView = viewMode === 'files-menu' || viewMode === 'page1-files-menu' || viewMode.startsWith('matiere-') || viewMode === 'red-robot-menu' || viewMode === 'dkd-store' || viewMode === 'teacher-classes-menu' || viewMode === 'maintpro-menu' || viewMode === 'studyhr-menu' || viewMode === 'lava-pressing-menu' || viewMode === 'plume-studio-menu' || viewMode === 'cloud-pro-menu';
  const isDarkHeader = isDarkMode || Boolean(dashboardWallpaper && viewMode === 'home');

  // Mesure dynamique universelle de la hauteur réelle de l'en-tête StudyCloud (tous téléphones iPhone/Android & PC)
  // Empêche toute superposition entre la barre supérieure StudyCloud et l'en-tête d'Axio, NoteFlow, MaintPro, DrivePro
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const syncHeaderHeight = () => {
      const root = document.documentElement;
      if (viewerExpandLevel >= 1) {
        root.style.setProperty('--sc-header-h', '0px');
        return;
      }
      const el = topHeaderRef.current;
      if (el) {
        const h = Math.ceil(el.getBoundingClientRect().height);
        if (h >= 52) {
          root.style.setProperty('--sc-header-h', `${h}px`);
          return;
        }
      }
      root.style.setProperty(
        '--sc-header-h',
        window.innerWidth >= 768 ? '76px' : 'calc(76px + env(safe-area-inset-top, 0px))'
      );
    };

    syncHeaderHeight();
    const rafId = window.requestAnimationFrame(syncHeaderHeight);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && topHeaderRef.current) {
      ro = new ResizeObserver(syncHeaderHeight);
      ro.observe(topHeaderRef.current);
    }
    window.addEventListener('resize', syncHeaderHeight);
    window.addEventListener('orientationchange', syncHeaderHeight);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', syncHeaderHeight);
      window.removeEventListener('orientationchange', syncHeaderHeight);
    };
  }, [viewerExpandLevel, viewMode, isActive]);

  return (
    <div className={`flex flex-col ${isDedicatedView
        ? `w-full h-full min-h-0 flex-1 items-stretch text-left p-0 ${viewerExpandLevel >= 1 ? 'pt-0 md:pt-0' : 'pt-[var(--sc-header-h)]'} pb-0 overflow-hidden`
        : viewMode === 'home'
          ? 'items-center justify-start h-full max-h-full overflow-hidden touch-pan-x select-none overscroll-none px-1 sm:px-4 text-center pt-[var(--sc-header-h)] pb-[var(--sc-bottom-nav-h)] md:pb-24'
          : 'items-center justify-start min-h-[75vh] overflow-y-auto px-1 sm:px-4 text-center pt-[var(--sc-header-h)] pb-[var(--sc-bottom-nav-h)] md:pb-24'
      } ${dashboardWallpaper && viewMode === 'home'
        ? 'bg-transparent text-white'
        : 'bg-[#FDFBF7] dark:bg-[#0a0e17] text-stone-900 dark:text-white'
      }`}>
      {/* Fond d'écran personnalisé du tableau de bord (Couverture intégrale bord à bord iPhone & Android) */}
      {dashboardWallpaper && viewMode === 'home' && (
        <div
          className="fixed inset-0 z-0 pointer-events-none overflow-hidden select-none bg-[#070a13]"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            width: '100%',
            height: '100%',
            minHeight: '100lvh',
            backgroundColor: '#070a13',
            backgroundImage: `url("${dashboardWallpaper}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            backgroundRepeat: 'no-repeat',
          }}
        >
          {/* Image de fond plein écran en pleine définition, 100% nette et lumineuse sans aucun flou ni voile sombre */}
          <img
            src={dashboardWallpaper}
            alt="Fond d'écran Tableau de Bord"
            loading="eager"
            decoding="sync"
            // @ts-ignore
            fetchPriority="high"
            className="w-full h-full object-cover object-center select-none"
            style={{
              width: '100%',
              height: '100%',
              minWidth: '100%',
              minHeight: '100lvh',
              objectFit: 'cover',
              objectPosition: 'center',
              imageRendering: 'auto'
            }}
            onError={async (e) => {
              // Récupération automatique et instantanée sans laisser l'écran grisé
              try {
                const reliable = await getActiveWallpaperReliable();
                if (reliable && reliable !== dashboardWallpaper) {
                  setDashboardWallpaper(reliable);
                  (e.target as HTMLImageElement).src = reliable;
                }
              } catch { }
            }}
          />
        </div>
      )}

      {/* Fixed Header bar with action buttons — respecte le creux/Dynamic Island iPhone & Android */}
      <div
        ref={topHeaderRef}
        aria-hidden={viewerExpandLevel >= 1}
        style={viewerExpandLevel >= 1 ? { display: 'none' } : undefined}
        className={`fixed top-0 left-0 right-0 ${viewerExpandLevel >= 2 ? 'md:left-0' : 'md:left-64'} z-40 pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] md:px-6 pt-[calc(0.5rem+env(safe-area-inset-top,0px))] pb-2 min-h-[calc(76px+env(safe-area-inset-top,0px))] md:pt-2 md:pb-2 md:min-h-[76px] flex items-center justify-between gap-2 md:gap-4 ${viewerExpandLevel >= 1 ? '!hidden pointer-events-none' : ''
        } ${dashboardWallpaper && viewMode === 'home'
          ? 'bg-transparent border-b-2 border-white/50 text-white shadow-sm'
          : isDarkHeader
            ? 'bg-[#070a13] border-b border-[#1e293b] shadow-md'
            : (viewMode === 'files-menu' || viewMode.startsWith('matiere-') || viewMode === 'grades-menu')
              ? 'bg-white/95 border-b border-slate-200/90 shadow-xs backdrop-blur-md'
              : 'bg-[#E9D7C9] border-b-2 border-stone-800 shadow-sm'
        }`}>
        <div className="flex items-center gap-2">
          <MenuDrawer
            onNavigateHome={() => {
              setViewMode('home');
              setTab('folders');
            }}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            onOpenUpload={onOpenUpload}
            onImportFile={onImportFile}
            onOpenPublishView={onOpenPublishView}
            matieres={savedMatieres}
            onDeleteMatiere={handleDeleteMatiere}
            onEditMatiere={handleEditMatiere}
            onUpdateMatiereColor={handleUpdateMatiereColor}
            onSelectMatiere={(name) => setViewMode(`matiere-${name}`)}
            onOpenAddMatiere={() => setIsMatiereMenuOpen(true)}
          />
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 md:gap-3.5 lg:gap-4.5">
          {/* Bouton Mélodie & Mini-Lecteur Audio (Desktop uniquement) */}
          <HeaderMelodyControl
            isDarkMode={isDarkMode}
            dashboardWallpaper={dashboardWallpaper}
            viewMode={viewMode}
          />

          {/* Espace d'étude / Menu de création - Desktop uniquement (Masqué sur mobile, accès via bouton application) */}
          <div className="hidden md:flex flex-col items-center justify-center min-w-[56px] sm:min-w-[62px]">
            <button
              type="button"
              onClick={() => onOpenStudySpace?.()}
              className={`p-2 sm:p-2.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-center active:scale-95 group ${isDarkHeader
                  ? 'bg-slate-900/70 hover:bg-slate-800/85 text-emerald-400 border-white/15 backdrop-blur-xl shadow-md hover:border-emerald-400/40'
                  : 'bg-white/85 hover:bg-white text-emerald-600 border-stone-200/90 shadow-sm'
                }`}
              title="Ouvrir le Menu de création"
            >
              <BookOpen className="w-4 h-4 text-emerald-400 drop-shadow-[0_0_6px_rgba(52,211,153,0.4)] group-hover:scale-110 transition-transform" />
            </button>
            <span className={`text-[10px] sm:text-[10.5px] font-bold tracking-tight text-center leading-none mt-1.5 whitespace-nowrap ${isDarkHeader
                ? 'text-white drop-shadow-[0_1.5px_3px_rgba(0,0,0,0.9)]'
                : 'text-stone-800'
              }`}>
              Création
            </span>
          </div>

          {/* Mode Sombre / Jour - Desktop uniquement (Sur mobile, accessible dans le bouton 3 traits) */}
          <div className="hidden md:flex flex-col items-center justify-center min-w-[56px] sm:min-w-[62px]">
            <button
              type="button"
              onClick={() => setIsDarkMode(!isDarkMode)}
              className={`p-2 sm:p-2.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-center active:scale-95 group ${isDarkHeader
                  ? 'bg-slate-900/70 hover:bg-slate-800/85 text-amber-400 border-white/15 backdrop-blur-xl shadow-md hover:border-amber-400/40'
                  : 'bg-white/85 hover:bg-white text-indigo-600 border-stone-200/90 shadow-sm'
                }`}
              title={isDarkMode ? "Passer en mode jour" : "Passer en mode sombre"}
            >
              {isDarkMode ? (
                <Sun className="w-4 h-4 text-amber-400 drop-shadow-[0_0_6px_rgba(251,191,36,0.5)] group-hover:rotate-45 transition-transform" />
              ) : (
                <Moon className="w-4 h-4 text-indigo-400 drop-shadow-[0_0_6px_rgba(129,140,248,0.5)] group-hover:-rotate-12 transition-transform" />
              )}
            </button>
            <span className={`text-[10px] sm:text-[10.5px] font-bold tracking-tight text-center leading-none mt-1.5 whitespace-nowrap ${isDarkHeader
                ? 'text-white drop-shadow-[0_1.5px_3px_rgba(0,0,0,0.9)]'
                : 'text-stone-800'
              }`}>
              {isDarkMode ? "Jour" : "Sombre"}
            </span>
          </div>

          {/* Sélecteur de langue universel StudyCloud - Desktop uniquement (Sur mobile, accessible dans le bouton 3 traits) */}
          <LanguageSelector variant="header" isDarkMode={isDarkHeader} className="hidden md:flex" />

          {/* Delmas IA Button - Robot orange-bleu distinct (Visible Mobile & Desktop) */}
          <div className="flex flex-col items-center justify-center min-w-[56px] sm:min-w-[64px]">
            <button
              type="button"
              onClick={() => setIsAssistantOpen(!isAssistantOpen)}
              className="flex flex-col items-center justify-center cursor-pointer group active:scale-95 transition-all select-none shrink-0"
              title={isAssistantOpen ? "Fermer Delmas IA" : "Ouvrir Delmas IA"}
            >
              <div className={`relative p-0.5 rounded-full transition-all duration-200 ${isAssistantOpen
                  ? 'ring-2 ring-blue-500 shadow-[0_0_12px_rgba(37,99,235,0.7)] scale-105'
                  : 'hover:scale-105 shadow-[0_2px_8px_rgba(37,99,235,0.3)]'
                }`}>
                <DelmasRobot size={36} variant="blue" />
              </div>
            </button>
            <span className={`text-[10px] sm:text-[10.5px] font-bold tracking-tight uppercase mt-1.5 leading-none whitespace-nowrap text-center transition-colors ${isAssistantOpen
                ? 'text-blue-400'
                : isDarkHeader
                  ? 'text-blue-300 drop-shadow-[0_1.5px_3px_rgba(0,0,0,0.9)]'
                  : 'text-blue-600'
              }`}>
              Delmas IA
            </span>
          </div>

          {/* Abonnement - Fusée animée en décollage agrandie (Visible Mobile & Desktop) */}
          <div className="flex flex-col items-center justify-center min-w-[68px] sm:min-w-[78px]">
            <button
              type="button"
              onClick={() => {
                setPricingInitialTab('storage');
                setPreviousViewMode(viewMode === 'abondamment' ? 'home' : viewMode);
                setViewMode('abondamment');
              }}
              className={`w-10 h-10 sm:w-11 sm:h-11 p-1 rounded-2xl border transition-all cursor-pointer active:scale-95 flex items-center justify-center group ${isDarkHeader
                  ? 'bg-slate-900/75 hover:bg-slate-800/90 text-amber-400 border-white/20 backdrop-blur-xl shadow-md hover:border-orange-400/60'
                  : 'bg-white/90 hover:bg-white text-orange-600 border-stone-200/95 shadow-sm hover:border-orange-300'
                }`}
              title="Abonnement & Stockage"
            >
              <LaunchingRocketIcon className="w-7 h-7 sm:w-8 sm:h-8 drop-shadow-[0_0_8px_rgba(249,115,22,0.65)] group-hover:scale-110 transition-transform" />
            </button>
            <span className={`text-[10px] sm:text-[10.5px] font-bold tracking-tight text-center leading-none mt-1.5 whitespace-nowrap ${isDarkHeader
                ? 'text-white drop-shadow-[0_1.5px_3px_rgba(0,0,0,0.9)]'
                : 'text-stone-800'
              }`}>
              Abonnement
            </span>
          </div>

          {/* Créer les matières - Desktop uniquement (Sur mobile, accessible dans le bouton 3 traits) */}
          <div className="hidden md:flex flex-col items-center justify-center min-w-[56px] sm:min-w-[62px]">
            <button
              type="button"
              onClick={() => setIsMatiereMenuOpen(true)}
              className={`p-2 sm:p-2.5 rounded-2xl border transition-all cursor-pointer active:scale-95 flex items-center justify-center group ${isDarkHeader
                  ? 'bg-slate-900/70 hover:bg-slate-800/85 text-orange-400 border-white/15 backdrop-blur-xl shadow-md hover:border-orange-400/40'
                  : 'bg-white/85 hover:bg-white text-orange-600 border-stone-200/90 shadow-sm'
                }`}
              title="Matière"
            >
              <FolderPlus className="w-4 h-4 text-orange-400 drop-shadow-[0_0_6px_rgba(251,146,60,0.4)] group-hover:scale-110 transition-transform" />
            </button>
            <span className={`text-[10px] sm:text-[10.5px] font-bold tracking-tight text-center leading-none mt-1.5 whitespace-nowrap ${isDarkHeader
                ? 'text-white drop-shadow-[0_1.5px_3px_rgba(0,0,0,0.9)]'
                : 'text-stone-800'
              }`}>
              Matière
            </span>
          </div>

          {/* Bouton 3 traits - Menu d'options rapides Mobile (Matières, Thème, Langue) */}
          <div className="flex md:hidden flex-col items-center justify-center min-w-[56px] relative" ref={mobileOptionsRef}>
            <button
              type="button"
              onClick={() => {
                setIsMobileOptionsOpen(!isMobileOptionsOpen);
                setIsMobileLangExpanded(false);
              }}
              className={`p-2 sm:p-2.5 rounded-2xl border transition-all cursor-pointer active:scale-95 flex items-center justify-center group ${isMobileOptionsOpen
                  ? 'bg-sky-500/25 text-sky-300 border-sky-400/80 shadow-[0_0_15px_rgba(14,165,233,0.4)] ring-2 ring-sky-400/40'
                  : isDarkHeader
                    ? 'bg-slate-900/70 hover:bg-slate-800/85 text-white border-white/15 backdrop-blur-xl shadow-md hover:border-white/30'
                    : 'bg-white/85 hover:bg-white text-stone-800 border-stone-200/90 shadow-sm'
                }`}
              title="Options (Matières, Thème, Langue)"
              aria-label="Options rapides"
            >
              <Menu className="w-4 h-4 text-sky-400 drop-shadow-[0_0_6px_rgba(56,189,248,0.5)] group-hover:scale-110 transition-transform" />
            </button>
            <span className={`text-[10px] font-bold tracking-tight text-center leading-none mt-1.5 whitespace-nowrap ${isDarkHeader
                ? 'text-white drop-shadow-[0_1.5px_3px_rgba(0,0,0,0.9)]'
                : 'text-stone-800'
              }`}>
              Options
            </span>

            {/* Petit Menu Mobile Déroulant pour Matières, Thème et Langue */}
            {isMobileOptionsOpen && (
              <div
                className={`absolute top-full right-0 mt-2.5 w-68 rounded-2xl shadow-2xl border p-2 z-50 animate-in fade-in zoom-in-95 duration-150 backdrop-blur-xl ${isDarkMode
                    ? 'bg-[#0f172a]/95 border-white/15 text-white'
                    : 'bg-white/95 border-stone-200 text-stone-900 shadow-stone-900/15'
                  }`}
              >
                <div className={`px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider border-b mb-1 flex items-center justify-between ${isDarkMode ? 'border-white/10 text-slate-400' : 'border-stone-100 text-stone-400'
                  }`}>
                  <span>Menu rapide</span>
                  <span className="text-[9px] font-normal lowercase opacity-75">3 réglages</span>
                </div>

                {/* 1. Matière */}
                <button
                  type="button"
                  onClick={() => {
                    setIsMatiereMenuOpen(true);
                    setIsMobileOptionsOpen(false);
                  }}
                  className={`w-full flex items-center justify-between p-2 rounded-xl transition-colors text-left cursor-pointer ${isDarkMode ? 'hover:bg-white/10 active:bg-white/15' : 'hover:bg-stone-100 active:bg-stone-200/70'
                    }`}
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-orange-500/15 flex items-center justify-center shrink-0">
                      <FolderPlus className="w-4 h-4 text-orange-400" />
                    </div>
                    <div>
                      <div className="text-xs font-bold leading-tight">Matières</div>
                      <div className={`text-[10px] leading-tight mt-0.5 ${isDarkMode ? 'text-slate-400' : 'text-stone-500'}`}>
                        Gérer ou ajouter des matières
                      </div>
                    </div>
                  </div>
                  <ChevronRight className={`w-4 h-4 shrink-0 ${isDarkMode ? 'text-slate-500' : 'text-stone-400'}`} />
                </button>

                {/* 2. Mode Sombre / Clair */}
                <button
                  type="button"
                  onClick={() => {
                    setIsDarkMode(!isDarkMode);
                  }}
                  className={`w-full flex items-center justify-between p-2 rounded-xl transition-colors text-left cursor-pointer ${isDarkMode ? 'hover:bg-white/10 active:bg-white/15' : 'hover:bg-stone-100 active:bg-stone-200/70'
                    }`}
                >
                  <div className="flex items-center gap-2.5">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${isDarkMode ? 'bg-amber-400/15' : 'bg-indigo-500/15'
                      }`}>
                      {isDarkMode ? (
                        <Sun className="w-4 h-4 text-amber-400" />
                      ) : (
                        <Moon className="w-4 h-4 text-indigo-600" />
                      )}
                    </div>
                    <div>
                      <div className="text-xs font-bold leading-tight">Thème</div>
                      <div className={`text-[10px] leading-tight mt-0.5 ${isDarkMode ? 'text-slate-400' : 'text-stone-500'}`}>
                        {isDarkMode ? 'Passer en mode Jour' : 'Passer en mode Nuit'}
                      </div>
                    </div>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${isDarkMode ? 'bg-amber-400/20 text-amber-300' : 'bg-indigo-100 text-indigo-700'
                    }`}>
                    {isDarkMode ? 'Sombre' : 'Clair'}
                  </span>
                </button>

                {/* 3. Langue (Gros, en gras, très contrasté et visible) */}
                <div className="pt-0.5">
                  <button
                    type="button"
                    onClick={() => setIsMobileLangExpanded(!isMobileLangExpanded)}
                    className={`w-full flex items-center justify-between p-2 rounded-xl transition-colors text-left cursor-pointer ${isDarkMode ? 'hover:bg-white/10 active:bg-white/15' : 'hover:bg-stone-100 active:bg-stone-200/70'
                      }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-rose-500/15 flex items-center justify-center shrink-0">
                        <Globe className="w-4 h-4 text-rose-400" />
                      </div>
                      <div>
                        <div className={`text-xs font-black leading-tight ${isDarkMode ? 'text-white' : 'text-stone-900'}`}>Langue</div>
                        <div className={`text-[10px] leading-tight mt-0.5 ${isDarkMode ? 'text-slate-300' : 'text-stone-600'}`}>
                          Traduire l'application
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full shadow-sm ${isDarkMode ? 'bg-rose-500/25 text-rose-300 border border-rose-500/30' : 'bg-rose-100 text-rose-700 border border-rose-200'
                        }`}>
                        {SUPPORTED_LANGUAGES.find((l) => l.code === getCurrentLanguage())?.label || 'Français'}
                      </span>
                      <ChevronRight className={`w-3.5 h-3.5 transition-transform duration-200 ${isMobileLangExpanded ? 'rotate-90' : ''
                        } ${isDarkMode ? 'text-slate-300' : 'text-stone-500'}`} />
                    </div>
                  </button>

                  {/* Liste déroulante des langues pour mobile */}
                  {isMobileLangExpanded && (
                    <div className={`mt-1.5 max-h-48 overflow-y-auto no-scrollbar rounded-xl border p-1 ${isDarkMode ? 'bg-black/40 border-white/15 divide-y divide-white/5' : 'bg-stone-50 border-stone-200/80 divide-y divide-stone-200/40'
                      }`}>
                      {SUPPORTED_LANGUAGES.map((lang) => {
                        const isSelected = getCurrentLanguage() === lang.code;
                        return (
                          <button
                            key={lang.code}
                            type="button"
                            onClick={() => {
                              applyLanguage(lang.code);
                              setIsMobileOptionsOpen(false);
                            }}
                            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-bold transition-colors text-left cursor-pointer ${isSelected
                                ? 'bg-rose-500/25 text-rose-300 font-black'
                                : isDarkMode
                                  ? 'text-slate-200 hover:bg-white/10'
                                  : 'text-stone-800 hover:bg-stone-200/70'
                              }`}
                          >
                            <span>{lang.label}</span>
                            {isSelected && <Check className="w-4 h-4 text-rose-400 shrink-0 stroke-[2.5]" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Bouton Notifications — Derrière Matière sur PC et en dernière position sur Téléphone */}
          <div className="relative flex flex-col items-center justify-center min-w-[56px] sm:min-w-[68px]">
            <button
              type="button"
              onClick={() => {
                setShowBellNewMsgBubble(false);
                if (lastUnreadKeyRef.current) {
                  try { sessionStorage.setItem('sc_bell_bubble_dismissed_key', lastUnreadKeyRef.current); } catch {}
                }
                setNotificationsInitialSection('all');
                setIsNotificationsOpen(true);
              }}
              className={`relative p-2 sm:p-2.5 rounded-2xl border transition-all cursor-pointer active:scale-95 flex items-center justify-center group ${isDarkHeader
                  ? 'bg-slate-900/70 hover:bg-slate-800/85 text-rose-400 border-white/15 backdrop-blur-xl shadow-md hover:border-rose-400/50'
                  : 'bg-white/85 hover:bg-white text-rose-600 border-stone-200/90 shadow-sm'
                }`}
              title="Notifications, emails & service client"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4 text-rose-400 drop-shadow-[0_0_6px_rgba(251,113,133,0.5)] group-hover:scale-110 transition-transform" />
              {unreadNotificationsTotal > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[9.5px] font-black flex items-center justify-center border-2 border-slate-900 shadow-md animate-pulse">
                  {unreadNotificationsTotal > 99 ? '99+' : unreadNotificationsTotal}
                </span>
              )}
            </button>
            <span className={`text-[10px] sm:text-[10.5px] font-bold tracking-tight text-center leading-none mt-1.5 whitespace-nowrap ${isDarkHeader
                ? 'text-white drop-shadow-[0_1.5px_3px_rgba(0,0,0,0.9)]'
                : 'text-stone-800'
              }`}>
              Notifications
            </span>

            {/* Petite bulle compacte « Nouveau message » à côté / juste sous la cloche */}
            {showBellNewMsgBubble && unreadNotificationsTotal > 0 && !isNotificationsOpen && (
              <div
                ref={bellBubbleRef}
                className="absolute top-full right-0 mt-2 z-[95] flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900/95 dark:bg-white text-white dark:text-slate-900 shadow-xl border border-rose-500/50 whitespace-nowrap animate-fadeIn"
              >
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping shrink-0" />
                <button
                  type="button"
                  onClick={() => {
                    setShowBellNewMsgBubble(false);
                    if (lastUnreadKeyRef.current) {
                      try { sessionStorage.setItem('sc_bell_bubble_dismissed_key', lastUnreadKeyRef.current); } catch {}
                    }
                    setNotificationsInitialSection('all');
                    setIsNotificationsOpen(true);
                  }}
                  className="text-[11px] font-extrabold leading-none cursor-pointer hover:underline"
                >
                  {unreadNotificationsTotal > 1 ? `${unreadNotificationsTotal} nouveaux messages` : 'Un nouveau message'}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowBellNewMsgBubble(false);
                    if (lastUnreadKeyRef.current) {
                      try { sessionStorage.setItem('sc_bell_bubble_dismissed_key', lastUnreadKeyRef.current); } catch {}
                    }
                  }}
                  className="ml-0.5 p-0.5 rounded-md hover:bg-white/15 dark:hover:bg-slate-200 cursor-pointer"
                  aria-label="Fermer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>

        </div>
      </div>

      {isNotificationsOpen && (
        <LazyViewErrorBoundary onBack={() => setIsNotificationsOpen(false)}>
          <React.Suspense fallback={<FoldersSubViewFallback />}>
            <NotificationsView
              onBack={() => {
                setIsNotificationsOpen(false);
                window.dispatchEvent(new Event('studycloud_notifications_updated'));
              }}
              initialSection={notificationsInitialSection}
            />
          </React.Suspense>
        </LazyViewErrorBoundary>
      )}
      
      {/* Delmas IA Overlay Modal - Isolé hors du header avec createPortal vers document.body (ne subit aucune déformation ni creux) */}
      {isAssistantOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[200000] flex items-end sm:items-center justify-center sm:justify-end p-0 sm:p-4 sm:pr-6 pointer-events-none"
        >
          <div
            className="pointer-events-auto w-full sm:w-[420px] md:w-[480px] h-[85vh] sm:h-[82vh] sm:max-h-[820px] bg-[#16181d]/96 backdrop-blur-xl sm:rounded-3xl rounded-t-3xl border border-zinc-700/70 shadow-2xl flex flex-col overflow-hidden relative text-left"
            onClick={(e) => e.stopPropagation()}
          >
            <LazyViewErrorBoundary onBack={() => setIsAssistantOpen(false)}>
              <React.Suspense fallback={<FoldersSubViewFallback />}>
                <DelmasChat
                  onClose={() => setIsAssistantOpen(false)}
                />
              </React.Suspense>
            </LazyViewErrorBoundary>
          </div>
        </div>,
        document.body
      )}

      {isMatiereMenuOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[100000] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4 animate-in fade-in duration-200"
          onClick={() => setIsMatiereMenuOpen(false)}
        >
          <div
            className="bg-white dark:bg-[#161f30] text-slate-900 dark:text-slate-100 rounded-2xl p-5 sm:p-6 w-full max-w-md shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 text-left relative max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Ajouter des matières ou autres</h2>
              <button
                type="button"
                onClick={() => {
                  setIsMatiereMenuOpen(false);
                  setShowEmptyError(false);
                }}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                title="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              {matieresList.map((item, index) => {
                const isAlreadyExists = item.name.trim() !== '' && savedMatieres.some(
                  m => m.name.trim().toLowerCase() === item.name.trim().toLowerCase()
                );
                const isFieldEmpty = showEmptyError && item.name.trim() === '';
                return (
                  <div key={index} className="bg-slate-50 dark:bg-slate-900/70 p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-1.5 relative">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500 dark:text-slate-400">Matière {index + 1}</span>
                      {matieresList.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            const newList = matieresList.filter((_, i) => i !== index);
                            setMatieresList(newList);
                          }}
                          className="text-slate-400 hover:text-rose-500 p-1 transition-colors cursor-pointer"
                          title="Supprimer ce champ"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex-1">
                        <input
                          type="text"
                          placeholder="Nom de la matière"
                          value={item.name}
                          onChange={(e) => {
                            const newList = [...matieresList];
                            newList[index].name = e.target.value;
                            setMatieresList(newList);
                            if (showEmptyError) setShowEmptyError(false);
                          }}
                          className={`w-full bg-white dark:bg-[#161f30] border rounded-xl px-3 py-2 text-slate-900 dark:text-slate-100 text-xs sm:text-sm font-medium focus:outline-none transition-colors ${isFieldEmpty ? 'border-rose-500' : 'border-slate-300 dark:border-slate-700 focus:border-indigo-500'}`}
                        />
                      </div>
                      <div className="w-24">
                        <input
                          type="number"
                          placeholder="Coeff"
                          value={item.coefficient}
                          onChange={(e) => {
                            const newList = [...matieresList];
                            newList[index].coefficient = e.target.value;
                            setMatieresList(newList);
                          }}
                          className="w-full bg-white dark:bg-[#161f30] border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-slate-100 text-xs sm:text-sm font-medium focus:outline-none focus:border-indigo-500 transition-colors"
                        />
                      </div>
                    </div>
                    {isFieldEmpty && (
                      <p className="text-rose-500 text-[11px] font-medium px-1">
                        Ce champ ne peut pas être vide
                      </p>
                    )}
                    {isAlreadyExists && !isFieldEmpty && (
                      <p className="text-amber-600 dark:text-amber-400 text-[11px] font-medium px-1">
                        Cette matière existe déjà (vous pouvez quand même la créer)
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex justify-center pt-0.5">
              <button
                type="button"
                onClick={() => setMatieresList([...matieresList, { name: '', coefficient: '' }])}
                className="flex items-center gap-1.5 px-4 py-2 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-semibold text-xs rounded-xl border border-indigo-200/80 dark:border-indigo-800/60 transition-all cursor-pointer"
              >
                <span>+ Ajouter une autre matière</span>
              </button>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setIsMatiereMenuOpen(false);
                  setShowEmptyError(false);
                  setMatieresList([{ name: '', coefficient: '' }]);
                }}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold text-xs rounded-xl transition-colors cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => {
                  const hasEmpty = matieresList.some(m => m.name.trim() === '');
                  if (hasEmpty) {
                    setShowEmptyError(true);
                    return;
                  }
                  const userId = getCurrentUserId() || localStorage.getItem('unifolder_user_id') || '';
                  const createdWithIds = matieresList.map((m, idx) => ({
                    id: 'mat-' + Date.now() + '-' + idx,
                    name: m.name.trim(),
                    coefficient: m.coefficient.trim() || '1',
                    color: '#2563EB',
                  }));

                  // Synchroniser chaque matière avec Cloudflare D1
                  if (userId && userId !== 'default-user') {
                    createdWithIds.forEach((m) => {
                      StudyCloudAPI.createMatiere({
                        id: m.id,
                        userId,
                        name: m.name,
                        coefficient: parseFloat(m.coefficient) || 1.0,
                        color: m.color,
                      }).catch((err) => console.warn('Erreur création matière D1:', err));
                    });
                  }

                  setSavedMatieres(prev => {
                    const updated = [...prev, ...createdWithIds];
                    localStorage.setItem('unifolder_saved_matieres', JSON.stringify(updated));
                    return updated;
                  });
                  window.dispatchEvent(new Event('unifolder_matieres_updated'));
                  notify("Matières créées avec succès !");
                  setIsMatiereMenuOpen(false);
                  setShowEmptyError(false);
                  setMatieresList([{ name: '', coefficient: '' }]);
                }}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs rounded-xl transition-colors cursor-pointer shadow-xs"
              >
                Créer
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {editingMatiere && (
        <div
          className="fixed inset-0 z-[99999] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={() => setEditingMatiere(null)}
        >
          <div
            className="bg-white dark:bg-[#161f30] text-slate-900 dark:text-slate-100 rounded-2xl p-5 sm:p-6 w-full max-w-md shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4 text-left relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Modifier la matière</h2>
              <button
                type="button"
                onClick={() => setEditingMatiere(null)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                title="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="bg-slate-50 dark:bg-slate-900/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-3">
                <div>
                  <label className="block text-[10.5px] uppercase font-bold tracking-wider text-slate-500 dark:text-slate-400 mb-1">Nom de la matière</label>
                  <input
                    type="text"
                    value={editingMatiere.name}
                    onChange={(e) => setEditingMatiere({ ...editingMatiere, name: e.target.value })}
                    className="w-full bg-white dark:bg-[#161f30] border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-slate-100 text-sm font-medium focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] uppercase font-bold tracking-wider text-slate-500 dark:text-slate-400 mb-1">Coefficient</label>
                  <input
                    type="number"
                    value={editingMatiere.coefficient}
                    onChange={(e) => setEditingMatiere({ ...editingMatiere, coefficient: e.target.value })}
                    className="w-full bg-white dark:bg-[#161f30] border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-slate-900 dark:text-slate-100 text-sm font-medium focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditingMatiere(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold text-xs rounded-xl transition-colors cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={!editingMatiere.name.trim()}
                onClick={() => {
                  if (editingMatiere.name.trim()) {
                    const userId = getCurrentUserId() || localStorage.getItem('unifolder_user_id') || '';
                    const targetMat = savedMatieres[editingMatiere.index];
                    const matId = targetMat?.id || ('mat-' + Date.now());
                    const oldName = targetMat?.name;
                    const newName = editingMatiere.name.trim();
                    const newCoeff = parseFloat(editingMatiere.coefficient) || 1.0;
                    const matColor = targetMat?.color || '#2563EB';

                    if (userId && userId !== 'default-user') {
                      StudyCloudAPI.createMatiere({
                        id: matId,
                        userId,
                        name: newName,
                        coefficient: newCoeff,
                        color: matColor,
                        oldName: oldName !== newName ? oldName : undefined
                      }).catch((err) => console.warn('Erreur modification matière D1:', err));
                    }

                    if (oldName && oldName !== newName) {
                      try {
                        const oldKey = `unifolder_matiere_files_${oldName}`;
                        const newKey = `unifolder_matiere_files_${newName}`;
                        const existingFiles = localStorage.getItem(oldKey);
                        if (existingFiles) {
                          localStorage.setItem(newKey, existingFiles);
                          localStorage.removeItem(oldKey);
                        }
                      } catch (_) { }
                    }

                    setSavedMatieres(prev => {
                      const updated = [...prev];
                      updated[editingMatiere.index] = {
                        id: matId,
                        name: newName,
                        coefficient: String(newCoeff),
                        color: matColor
                      };
                      localStorage.setItem('unifolder_saved_matieres', JSON.stringify(updated));
                      return updated;
                    });

                    invalidateCloudQueries.filesMenu();
                    window.dispatchEvent(new Event('unifolder_matieres_updated'));
                    window.dispatchEvent(new Event('unifolder_files_updated'));
                    notify("Matière modifiée avec succès !");
                    setEditingMatiere(null);
                  }
                }}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold text-xs rounded-xl transition-colors cursor-pointer shadow-xs"
              >
                Enregistrer
              </button>
            </div>
          </div>
        </div>
      )}

      {activeModal === 'schedule' && (
        <div
          className="fixed inset-0 z-[99999] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={() => setActiveModal('none')}
        >
          <div
            className="bg-[#2d2d2d] text-white rounded-3xl p-6 w-full max-w-lg shadow-2xl border border-stone-700 space-y-4 text-left relative max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xl font-bold">📅 Emploi du temps</h2>
              <button onClick={() => setActiveModal('none')} className="text-stone-400 hover:text-white font-bold text-lg cursor-pointer">✕</button>
            </div>

            <div className="space-y-3">
              <div className="bg-stone-800 p-4 rounded-2xl border border-stone-700 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-orange-400">Ajouter un créneau</h3>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-stone-400 mb-1">Jour</label>
                    <select
                      value={newScheduleDay}
                      onChange={(e) => setNewScheduleDay(e.target.value)}
                      className="w-full bg-stone-900 border border-stone-700 rounded-xl px-3 py-2 text-white text-xs focus:outline-none focus:border-orange-500"
                    >
                      {['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'].map(d => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-stone-400 mb-1">Horaire</label>
                    <input
                      type="text"
                      placeholder="ex: 08:00 - 10:00"
                      value={newScheduleTime}
                      onChange={(e) => setNewScheduleTime(e.target.value)}
                      className="w-full bg-stone-900 border border-stone-700 rounded-xl px-3 py-2 text-white text-xs focus:outline-none focus:border-orange-500"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-stone-400 mb-1">Matière</label>
                    <input
                      type="text"
                      placeholder="ex: Mathématiques"
                      value={newScheduleMatiere}
                      onChange={(e) => setNewScheduleMatiere(e.target.value)}
                      className="w-full bg-stone-900 border border-stone-700 rounded-xl px-3 py-2 text-white text-xs focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-stone-400 mb-1">Salle</label>
                    <input
                      type="text"
                      placeholder="ex: Salle 101"
                      value={newScheduleRoom}
                      onChange={(e) => setNewScheduleRoom(e.target.value)}
                      className="w-full bg-stone-900 border border-stone-700 rounded-xl px-3 py-2 text-white text-xs focus:outline-none focus:border-orange-500"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!newScheduleTime.trim() || !newScheduleMatiere.trim()}
                  onClick={() => {
                    if (newScheduleTime.trim() && newScheduleMatiere.trim()) {
                      setScheduleItems(prev => [...prev, { day: newScheduleDay, time: newScheduleTime, matiere: newScheduleMatiere, room: newScheduleRoom }]);
                      setNewScheduleTime('');
                      setNewScheduleMatiere('');
                      setNewScheduleRoom('');
                      notify("Créneau ajouté !");
                    }
                  }}
                  className="w-full py-2 bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-white font-bold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  Ajouter au planning
                </button>
              </div>

              <div className="space-y-2 mt-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-stone-400 px-1">Créneaux enregistrés</h3>
                {scheduleItems.length === 0 ? (
                  <p className="text-xs text-stone-500 italic p-4 text-center">Aucun créneau pour le moment.</p>
                ) : (
                  scheduleItems.map((item, idx) => (
                    <div key={idx} className="flex items-center justify-between p-3 bg-stone-800 border border-stone-700 rounded-xl">
                      <div className="text-left">
                        <span className="text-[10px] font-black bg-orange-500/20 text-orange-400 px-2 py-0.5 rounded uppercase mr-2">{item.day}</span>
                        <span className="text-xs font-bold text-white">{item.matiere}</span>
                        <div className="text-[11px] text-stone-400 mt-0.5">{item.time} {item.room ? `• ${item.room}` : ''}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setScheduleItems(prev => prev.filter((_, i) => i !== idx));
                          notify("Créneau supprimé");
                        }}
                        className="text-red-400 hover:text-red-300 text-xs font-bold px-2 py-1 cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeModal === 'grades' && (
        <div
          className="fixed inset-0 z-[99999] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={() => setActiveModal('none')}
        >
          <div
            className="bg-[#2d2d2d] text-white rounded-3xl p-6 w-full max-w-lg shadow-2xl border border-stone-700 space-y-4 text-left relative max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xl font-bold">📝 Notes d'évaluation</h2>
              <button onClick={() => setActiveModal('none')} className="text-stone-400 hover:text-white font-bold text-lg cursor-pointer">✕</button>
            </div>

            <div className="space-y-3">
              <div className="bg-stone-800 p-4 rounded-2xl border border-stone-700 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-orange-400">Ajouter une note (/20)</h3>
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-1">
                    <label className="block text-[10px] uppercase font-bold text-stone-400 mb-1">Matière</label>
                    <input
                      type="text"
                      placeholder="ex: Maths"
                      value={newGradeMatiere}
                      onChange={(e) => setNewGradeMatiere(e.target.value)}
                      className="w-full bg-stone-900 border border-stone-700 rounded-xl px-3 py-2 text-white text-xs focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-stone-400 mb-1">Note (/20)</label>
                    <input
                      type="number"
                      step="0.25"
                      max="20"
                      placeholder="15"
                      value={newGradeValue}
                      onChange={(e) => setNewGradeValue(e.target.value)}
                      className="w-full bg-stone-900 border border-stone-700 rounded-xl px-3 py-2 text-white text-xs focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-stone-400 mb-1">Coeff</label>
                    <input
                      type="number"
                      placeholder="2"
                      value={newGradeCoeff}
                      onChange={(e) => setNewGradeCoeff(e.target.value)}
                      className="w-full bg-stone-900 border border-stone-700 rounded-xl px-3 py-2 text-white text-xs focus:outline-none focus:border-orange-500"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!newGradeMatiere.trim() || !newGradeValue.trim()}
                  onClick={() => {
                    if (newGradeMatiere.trim() && newGradeValue.trim()) {
                      setGradesItems(prev => [...prev, { matiere: newGradeMatiere, grade: newGradeValue, coefficient: newGradeCoeff || '1' }]);
                      setNewGradeMatiere('');
                      setNewGradeValue('');
                      setNewGradeCoeff('');
                      notify("Note ajoutée !");
                    }
                  }}
                  className="w-full py-2 bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-white font-bold text-xs rounded-xl transition-colors cursor-pointer"
                >
                  Enregistrer la note
                </button>
              </div>

              <div className="space-y-2 mt-4">
                <div className="flex items-center justify-between px-1">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-stone-400">Notes enregistrées</h3>
                  {gradesItems.length > 0 && (
                    <span className="text-xs font-bold bg-orange-500 text-white px-2.5 py-0.5 rounded-full">
                      Moyenne: {(
                        gradesItems.reduce((acc, item) => acc + (parseFloat(item.grade) || 0) * (parseFloat(item.coefficient) || 1), 0) /
                        Math.max(1, gradesItems.reduce((acc, item) => acc + (parseFloat(item.coefficient) || 1), 0))
                      ).toFixed(2)} / 20
                    </span>
                  )}
                </div>

                {gradesItems.length === 0 ? (
                  <p className="text-xs text-stone-500 italic p-4 text-center">Aucune note enregistrée pour le moment.</p>
                ) : (
                  gradesItems.map((item, idx) => (
                    <div key={idx} className="flex items-center justify-between p-3 bg-stone-800 border border-stone-700 rounded-xl">
                      <div className="text-left">
                        <span className="text-xs font-bold text-white">{item.matiere}</span>
                        <div className="text-[11px] text-stone-400 mt-0.5">Coefficient: {item.coefficient}</div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-black text-orange-400">{item.grade} / 20</span>
                        <button
                          type="button"
                          onClick={() => {
                            setGradesItems(prev => prev.filter((_, i) => i !== idx));
                            notify("Note supprimée");
                          }}
                          className="text-red-400 hover:text-red-300 text-xs font-bold px-2 py-1 cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <LazyViewErrorBoundary key={viewMode} onBack={() => setViewMode('home')}>
      <React.Suspense fallback={<FoldersSubViewFallback />}>
      {viewMode === 'abondamment' && (
        <PricingView
          initialTab={pricingInitialTab}
          initialAppKey={pricingInitialAppKey}
          onBack={() => setViewMode(previousViewMode || 'home')}
          onSelectPlan={(plan) => notify(`Plan ${plan} sélectionné`)}
        />
      )}

      {viewMode === 'files-menu' && <FilesMenuView
        onBack={() => setViewMode('home')}
        onImportFile={onOpenUpload}
        setActivePreviewItem={setActivePreviewItem}
        onOpenCreateShareLink={onOpenCreateShareLink}
        onOpenAddMatiere={() => setIsMatiereMenuOpen(true)}
        onPublishFiles={(files) => {
          try {
            const payload = files.map(f => ({
              id: f.id || `pub-${Date.now()}-${Math.random().toString(36).slice(2)}`,
              name: f.name,
              size: f.size,
              type: f.type,
              url: f.url || '',
              isImage: f.isImage || false,
            }));
            localStorage.setItem('published_selected_files', JSON.stringify(payload));
          } catch (e) { }
          if (onOpenPublishView) onOpenPublishView();
        }}
      />}
      {typeof viewMode === 'string' && viewMode.startsWith('matiere-') && (
        <FilesMenuView
          key={viewMode}
          initialMatiere={viewMode.replace('matiere-', '')}
          onBack={() => setViewMode('home')}
          setActivePreviewItem={setActivePreviewItem}
          onOpenCreateShareLink={onOpenCreateShareLink}
          onImportFile={onOpenUpload}
          onOpenAddMatiere={() => setIsMatiereMenuOpen(true)}
          onPublishFiles={(files) => {
            try {
              const payload = files.map(f => ({
                id: f.id || `pub-${Date.now()}-${Math.random().toString(36).slice(2)}`,
                name: f.name,
                size: f.size,
                type: f.type,
                url: f.url || '',
                isImage: f.isImage || false,
              }));
              localStorage.setItem('published_selected_files', JSON.stringify(payload));
            } catch (e) { }
            if (onOpenPublishView) onOpenPublishView();
          }}
        />
      )}
      {viewMode === 'schedule-menu' && <ScheduleMenuView onBack={() => setViewMode('home')} />}
      {viewMode === 'notes-menu' && <NotesMenuView onBack={() => setViewMode('home')} />}
      {viewMode === 'grades-menu' && (
        <GradesMenuView
          onBack={() => setViewMode('home')}
          onOpenLevelStats={() => {
            setPreviousViewMode('grades-menu');
            setViewMode('level-menu');
          }}
        />
      )}
      {viewMode === 'calendar-menu' && <CalendarMenuView onBack={() => setViewMode('home')} />}
      {viewMode === 'favorites-menu' && <HomeFavoritesMenuView onBack={() => setViewMode('home')} setActivePreviewItem={setActivePreviewItem} />}
      {viewMode === 'clock-menu' && <ClockMenuView onBack={() => setViewMode('home')} />}
      {viewMode === 'level-menu' && (
        <LevelMenuView
          onBack={() => {
            const target = previousViewMode === 'grades-menu' ? 'grades-menu' : 'home';
            setPreviousViewMode('home');
            setViewMode(target);
          }}
          backLabel={previousViewMode === 'grades-menu' ? 'Mes notes' : 'Retour'}
        />
      )}
      {viewMode === 'calculator-menu' && <CalculatorMenuView onBack={() => setViewMode('home')} />}
      {viewMode === 'teacher-classes-menu' && (
        <div className={`sc-miniapp-host fixed inset-x-0 ${viewerExpandLevel >= 2 ? 'md:left-0 md:w-full z-[60]' : viewerExpandLevel >= 1 ? 'md:left-64 md:w-[calc(100%-16rem)] z-50' : 'md:left-64 md:w-[calc(100%-16rem)] z-30'} md:right-0 ${viewerExpandLevel >= 3 ? 'bottom-0' : 'bottom-[var(--sc-bottom-nav-h)] md:bottom-0'} ${viewerExpandLevel >= 1 ? 'top-0' : 'top-[var(--sc-header-h)]'} overflow-hidden transition-all duration-300`}>
          <AppAccessGate
            appKey="moyennes"
            fallbackTitle="NoteFlow"
            onBack={() => {
              resetViewerExpand();
              setViewMode('home');
            }}
          >
            <TeacherClassesView
              onBack={() => {
                resetViewerExpand();
                setViewMode('home');
              }}
              user={user}
            />
          </AppAccessGate>
        </div>
      )}
      {viewMode === 'maintpro-menu' && (
        <div className={`sc-miniapp-host fixed inset-x-0 ${viewerExpandLevel >= 2 ? 'md:left-0 md:w-full z-[60]' : viewerExpandLevel >= 1 ? 'md:left-64 md:w-[calc(100%-16rem)] z-50' : 'md:left-64 md:w-[calc(100%-16rem)] z-30'} md:right-0 ${viewerExpandLevel >= 3 ? 'bottom-0' : 'bottom-[var(--sc-bottom-nav-h)] md:bottom-0'} ${viewerExpandLevel >= 1 ? 'top-0' : 'top-[var(--sc-header-h)]'} overflow-hidden transition-all duration-300`}>
          <AppAccessGate
            appKey="maintpro"
            fallbackTitle="StudyCloud Maintenance"
            onBack={() => {
              resetViewerExpand();
              setActivePageIndex(espaceLibreIndex);
              setViewMode('home');
            }}
          >
            <MaintProApp
              onBack={() => {
                resetViewerExpand();
                setActivePageIndex(espaceLibreIndex);
                setViewMode('home');
              }}
              onOpenPricing={(tab = 'storage') => {
                resetViewerExpand();
                setPricingInitialTab(tab === 'ai' ? 'ai' : 'storage');
                setPreviousViewMode('maintpro-menu');
                setViewMode('abondamment');
              }}
              user={user}
            />
          </AppAccessGate>
        </div>
      )}
      {viewMode === 'studyhr-menu' && (
        <div className={`sc-miniapp-host fixed inset-x-0 ${viewerExpandLevel >= 2 ? 'md:left-0 md:w-full z-[60]' : viewerExpandLevel >= 1 ? 'md:left-64 md:w-[calc(100%-16rem)] z-50' : 'md:left-64 md:w-[calc(100%-16rem)] z-30'} md:right-0 ${viewerExpandLevel >= 3 ? 'bottom-0' : 'bottom-[var(--sc-bottom-nav-h)] md:bottom-0'} ${viewerExpandLevel >= 1 ? 'top-0' : 'top-[var(--sc-header-h)]'} overflow-hidden transition-all duration-300`}>
          <AppAccessGate
            appKey="axio"
            fallbackTitle="Axio"
            onBack={() => {
              resetViewerExpand();
              setActivePageIndex(espaceLibreIndex);
              setViewMode('home');
            }}
          >
            <React.Suspense fallback={<FoldersSubViewFallback />}>
              <StudyHrApp
                user={user}
                onBack={() => {
                  resetViewerExpand();
                  setActivePageIndex(espaceLibreIndex);
                  setViewMode('home');
                }}
                onOpenPricing={(tab = 'storage') => {
                  resetViewerExpand();
                  setPricingInitialTab(tab === 'ai' ? 'ai' : 'storage');
                  setPreviousViewMode('studyhr-menu');
                  setViewMode('abondamment');
                }}
              />
            </React.Suspense>
          </AppAccessGate>
        </div>
      )}
      {viewMode === 'lava-pressing-menu' && (
        <div className={`sc-miniapp-host fixed inset-x-0 ${viewerExpandLevel >= 2 ? 'md:left-0 md:w-full z-[60]' : viewerExpandLevel >= 1 ? 'md:left-64 md:w-[calc(100%-16rem)] z-50' : 'md:left-64 md:w-[calc(100%-16rem)] z-30'} md:right-0 ${viewerExpandLevel >= 3 ? 'bottom-0' : 'bottom-[var(--sc-bottom-nav-h)] md:bottom-0'} ${viewerExpandLevel >= 1 ? 'top-0' : 'top-[var(--sc-header-h)]'} overflow-hidden transition-all duration-300`}>
          <AppAccessGate
            appKey="lava_pressing"
            fallbackTitle="Lava Pressing"
            onBack={() => {
              resetViewerExpand();
              setActivePageIndex(espaceLibreIndex);
              setViewMode('home');
            }}
          >
            <React.Suspense fallback={<FoldersSubViewFallback />}>
              <LavaPressingApp
                onBack={() => {
                  resetViewerExpand();
                  setActivePageIndex(espaceLibreIndex);
                  setViewMode('home');
                }}
              />
            </React.Suspense>
          </AppAccessGate>
        </div>
      )}
      {viewMode === 'plume-studio-menu' && (
        <div className={`sc-miniapp-host fixed inset-x-0 ${viewerExpandLevel >= 2 ? 'md:left-0 md:w-full z-[60]' : viewerExpandLevel >= 1 ? 'md:left-64 md:w-[calc(100%-16rem)] z-50' : 'md:left-64 md:w-[calc(100%-16rem)] z-30'} md:right-0 ${viewerExpandLevel >= 3 ? 'bottom-0' : 'bottom-[var(--sc-bottom-nav-h)] md:bottom-0'} ${viewerExpandLevel >= 1 ? 'top-0' : 'top-[var(--sc-header-h)]'} overflow-hidden transition-all duration-300`}>
          <AppAccessGate
            appKey="plume_studio"
            fallbackTitle="Plume Studio"
            onBack={() => {
              resetViewerExpand();
              setActivePageIndex(espaceLibreIndex);
              setViewMode('home');
            }}
          >
            <React.Suspense fallback={<FoldersSubViewFallback />}>
              <PlumeStudioApp
                user={user}
                onBack={() => {
                  resetViewerExpand();
                  setActivePageIndex(espaceLibreIndex);
                  setViewMode('home');
                }}
                onOpenPricing={(tab = 'ai') => {
                  resetViewerExpand();
                  setPricingInitialTab(tab === 'storage' ? 'storage' : 'ai');
                  setPreviousViewMode('plume-studio-menu');
                  setViewMode('abondamment');
                }}
              />
            </React.Suspense>
          </AppAccessGate>
        </div>
      )}
      {viewMode === 'cloud-pro-menu' && (
        <div className={`sc-miniapp-host fixed inset-x-0 ${viewerExpandLevel >= 2 ? 'md:left-0 md:w-full z-[60]' : viewerExpandLevel >= 1 ? 'md:left-64 md:w-[calc(100%-16rem)] z-50' : 'md:left-64 md:w-[calc(100%-16rem)] z-30'} md:right-0 ${viewerExpandLevel >= 3 ? 'bottom-0' : 'bottom-[var(--sc-bottom-nav-h)] md:bottom-0'} ${viewerExpandLevel >= 1 ? 'top-0' : 'top-[var(--sc-header-h)]'} overflow-hidden transition-all duration-300`}>
          <AppAccessGate
            appKey="drive_pro"
            fallbackTitle="Espace Cloud Pro"
            onBack={() => {
              resetViewerExpand();
              setActivePageIndex(espaceLibreIndex);
              setViewMode('home');
            }}
          >
            <DriveProApp
              onBack={() => {
                resetViewerExpand();
                setActivePageIndex(espaceLibreIndex);
                setViewMode('home');
              }}
              onOpenPricing={(tab = 'storage') => {
                resetViewerExpand();
                setPricingInitialTab(tab === 'ai' ? 'ai' : 'storage');
                setPreviousViewMode('cloud-pro-menu');
                setViewMode('abondamment');
              }}
              user={user}
            />
          </AppAccessGate>
        </div>
      )}
      {viewMode === 'storage-menu' && (
        <StorageMenuView
          onBack={() => setViewMode('home')}
          onOpenPricing={(tab = 'storage') => {
            setPricingInitialTab(tab === 'ai' ? 'ai' : 'storage');
            setPreviousViewMode('storage-menu');
            setViewMode('abondamment');
          }}
        />
      )}
      {viewMode === 'page1-files-menu' && (
        <Page1FilesMenuView
          onBack={() => {
            setActivePageIndex(espaceLibreIndex);
            setViewMode('home');
          }}
          onOpenStudySpace={onOpenStudySpace}
          onOpenCreateShareLink={onOpenCreateShareLink}
        />
      )}
      {viewMode === 'red-robot-menu' && (
        <div className={`sc-miniapp-host fixed inset-x-0 ${viewerExpandLevel >= 2 ? 'md:left-0 md:w-full z-[60]' : viewerExpandLevel >= 1 ? 'md:left-64 md:w-[calc(100%-16rem)] z-50' : 'md:left-64 md:w-[calc(100%-16rem)] z-30'} md:right-0 ${viewerExpandLevel >= 3 ? 'bottom-0' : 'bottom-[var(--sc-bottom-nav-h)] md:bottom-0'} ${viewerExpandLevel >= 1 ? 'top-0' : 'top-[var(--sc-header-h)]'} overflow-hidden transition-all duration-300`}>
          <AppAccessGate
            appKey="red_robot"
            fallbackTitle="Applications IA & Studio IA"
            onBack={() => {
              resetViewerExpand();
              setActivePageIndex(espaceLibreIndex);
              setViewMode('home');
            }}
          >
            <RedRobotMenuView
              onBack={() => {
                setActivePageIndex(espaceLibreIndex);
                setViewMode('home');
              }}
            />
          </AppAccessGate>
        </div>
      )}
      {viewMode === 'dkd-store' && (
        <DkdStoreView
          onBack={() => {
            if (installedAppInStoreRef.current && orderedAppPages.length > 0) {
              installedAppInStoreRef.current = false;
              setActivePageIndex(0);
            } else {
              installedAppInStoreRef.current = false;
              setActivePageIndex(espaceLibreIndex);
            }
            setViewMode('home');
          }}
          onGoToInstalledApps={() => {
            installedAppInStoreRef.current = false;
            setActivePageIndex(0);
            setViewMode('home');
          }}
        />
      )}
      </React.Suspense>
      </LazyViewErrorBoundary>

      {viewMode === 'home' && (
        <div
          className="w-full max-w-[1400px] mx-auto px-1 sm:px-4 py-1 sm:py-2 relative z-10 flex-1 flex flex-col h-full min-h-[calc(100dvh-140px)] md:min-h-0 select-none touch-pan-y"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
        >
          {/* Titre de l'écran actif & flèches rapides mobile */}
          <div className="flex items-center justify-between gap-2 mb-2 sm:mb-3 px-2 md:pl-16 shrink-0">
            <span className={`text-xs font-black select-none transition-all duration-200 truncate ${dashboardWallpaper
                ? 'text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)] bg-black/45 px-3 py-1 rounded-full border border-white/10'
                : 'text-stone-500 dark:text-stone-400'
              }`}>
              {getPageTitle(activePageIndex)}
            </span>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Navigation tactile directe entre espaces sur téléphone */}
              <div className="flex md:hidden items-center gap-1">
                <button
                  type="button"
                  disabled={activePageIndex === 0}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleGoToPage(activePageIndex - 1);
                  }}
                  className={`w-7 h-7 rounded-full flex items-center justify-center border border-white/25 bg-black/50 text-white shadow-sm active:scale-95 transition touch-manipulation ${activePageIndex === 0 ? 'opacity-30 pointer-events-none' : ''}`}
                  aria-label="Espace précédent"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={activePageIndex === maxPageIndex}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleGoToPage(activePageIndex + 1);
                  }}
                  className={`w-7 h-7 rounded-full flex items-center justify-center border border-white/25 bg-black/50 text-white shadow-sm active:scale-95 transition touch-manipulation ${activePageIndex === maxPageIndex ? 'opacity-30 pointer-events-none' : ''}`}
                  aria-label="Espace suivant"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Conteneur Carrousel / Glissement fluide (Swipe phone & Desktop) */}
          <div
            className="w-full flex-1 overflow-hidden select-none touch-pan-y relative flex flex-col"
          >
            <div
              className="flex h-full will-change-transform"
              style={{
                width: `${totalPages * 100}%`,
                transform: `translate3d(calc(-${activePageIndex * (100 / totalPages)}% + ${dragOffset}px), 0, 0)`,
                transition: isDragging ? 'none' : 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1)'
              }}
            >
              {/* ESPACES D'APPLICATIONS PERSONNELLES (À GAUCHE DE L'ESPACE LIBRE) */}
              {orderedAppPages.map((pageSites, pageIdx) => (
                <div
                  key={`user-app-page-${pageIdx}`}
                  style={{ width: `${100 / totalPages}%` }}
                  className="shrink-0 px-1 sm:px-4 py-1 sm:py-2 h-full flex flex-col justify-start"
                >
                  <div className="grid grid-cols-4 md:grid md:grid-cols-10 md:w-full items-start justify-items-center w-full max-w-sm sm:max-w-md md:max-w-none mx-auto pt-1 gap-y-3.5 sm:gap-y-5 md:gap-x-2.5 lg:gap-x-4 md:gap-y-4 gap-x-1.5 sm:gap-x-3">
                    {pageSites.map((site) => renderInstalledApp(site))}
                  </div>
                </div>
              ))}

              {/* ESPACE LIBRE : À droite des applications avec Robot Rouge et DKD Store */}
              <div
                style={{ width: `${100 / totalPages}%` }}
                className="shrink-0 px-1 sm:px-4 py-1 sm:py-2 h-full flex flex-col justify-start"
              >
                <div className="grid grid-cols-4 md:grid md:grid-cols-10 md:w-full items-start justify-items-center w-full max-w-sm sm:max-w-md md:max-w-none mx-auto pt-1 gap-y-3.5 sm:gap-y-5 md:gap-x-2.5 lg:gap-x-4 md:gap-y-4 gap-x-1.5 sm:gap-x-3">
                  {/* Application Fichiers 3D Espace Cloud */}
                  <div
                    onClick={(e) => {
                      if (hasMovedRef.current) {
                        e.preventDefault();
                        e.stopPropagation();
                        return;
                      }
                      setActivePageIndex(espaceLibreIndex);
                      setViewMode('page1-files-menu');
                    }}
                    className="group flex flex-col items-center cursor-pointer select-none transition-transform duration-200 hover:scale-105 active:scale-[0.98] w-full max-w-[76px] sm:max-w-[84px] md:max-w-none md:w-full"
                  >
                    {/* Dossier 3D Espace Cloud avec Nuage Orange au milieu - Même taille que Page 2 */}
                    <div className="w-14 h-14 sm:w-16 sm:h-16 md:w-18 md:h-18 lg:w-20 lg:h-20 transition-all duration-300 filter drop-shadow-[0_8px_16px_rgba(0,0,0,0.18)] dark:drop-shadow-[0_10px_24px_rgba(0,0,0,0.55)] group-hover:drop-shadow-[0_14px_28px_rgba(249,115,22,0.35)] group-hover:scale-110 active:scale-95 flex items-center justify-center">
                      <svg className="w-full h-full" viewBox="0 0 100 90" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <defs>
                          {/* Dégradé Onglet arrière */}
                          <linearGradient id="p1FolderBackGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#38BDF8" />
                            <stop offset="100%" stopColor="#0284C7" />
                          </linearGradient>

                          {/* Dégradé Bleu doux pour la face avant du dossier */}
                          <linearGradient id="p1FolderFrontGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#BAE6FD" />
                            <stop offset="45%" stopColor="#60A5FA" />
                            <stop offset="100%" stopColor="#0284C7" />
                          </linearGradient>

                          {/* Dégradé Orange Vibrant 3D pour le nuage central */}
                          <linearGradient id="p1OrangeCloudGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#FED7AA" />
                            <stop offset="25%" stopColor="#FB923C" />
                            <stop offset="70%" stopColor="#EA580C" />
                            <stop offset="100%" stopColor="#C2410C" />
                          </linearGradient>

                          {/* Papier intérieur avec bordure bleutée */}
                          <linearGradient id="p1DocPaperGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#FFFFFF" />
                            <stop offset="100%" stopColor="#F0F9FF" />
                          </linearGradient>

                          {/* Ombre portée douce sous le nuage orange */}
                          <filter id="p1CloudShadow" x="-20%" y="-20%" width="140%" height="140%">
                            <feDropShadow dx="0" dy="3" stdDeviation="2.5" floodColor="#000000" floodOpacity="0.25" />
                          </filter>
                        </defs>

                        {/* Dos du dossier avec onglet arrière */}
                        <path
                          d="M 14 18 C 14 14 17 12 21 12 L 42 12 C 45 12 48 15 50 18 L 54 22 L 86 22 C 90 22 93 25 93 29 L 93 42 L 14 42 Z"
                          fill="url(#p1FolderBackGrad)"
                          stroke="#18181B"
                          strokeWidth="1.3"
                          strokeLinejoin="round"
                        />

                        {/* Feuilles de documents blanches qui dépassent à l'intérieur */}
                        <rect x="22" y="16" width="56" height="30" rx="3.5" fill="url(#p1DocPaperGrad)" stroke="#BAE6FD" strokeWidth="1" />
                        <line x1="30" y1="22" x2="68" y2="22" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" />
                        <line x1="30" y1="27" x2="54" y2="27" stroke="#93C5FD" strokeWidth="2" strokeLinecap="round" />

                        {/* Corps principal avant du dossier en bleu élégant avec contour fin */}
                        <path
                          d="
                            M 14 26
                            L 44 26
                            C 48 26 50 28 52 31
                            C 54 34 56 36 60 36
                            L 86 36
                            C 91 36 94 39 94 44
                            L 94 77
                            C 94 82 91 85 86 85
                            L 14 85
                            C 9 85 6 82 6 77
                            L 6 32
                            C 6 28 9 26 14 26
                            Z
                          "
                          fill="url(#p1FolderFrontGrad)"
                          stroke="#18181B"
                          strokeWidth="1.3"
                          strokeLinejoin="round"
                          strokeLinecap="round"
                        />

                        {/* Liseré fin bleu clair sur le pli supérieur du rabat */}
                        <path
                          d="M 14 28 L 43 28 C 47 28 49 30 51 33 C 53 36 55 38 59 38 L 86 38"
                          stroke="#E0F2FE"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                        />

                        {/* ========================================================= */}
                        {/* NUAGE ORANGE 3D AU MILIEU DU DOSSIER                      */}
                        {/* ========================================================= */}
                        <g filter="url(#p1CloudShadow)">
                          {/* Forme du Nuage Orange Bombé 3D */}
                          <path
                            d="
                              M 38 67
                              C 30 67 24 61.5 24 55
                              C 24 49 28.5 44.5 34.5 44
                              C 37 36.5 44 34 51 37
                              C 55.5 33.5 62.5 35 66 39.5
                              C 72 40.5 76 45.5 76 52
                              C 76 59.5 71 67 62 67
                              Z
                            "
                            fill="url(#p1OrangeCloudGrad)"
                            stroke="#7C2D12"
                            strokeWidth="1.3"
                            strokeLinejoin="round"
                          />

                          {/* Ligne de reflet brillant blanc-doré sur le dôme supérieur du nuage */}
                          <path
                            d="M 40 43 C 43.5 38 48 37 53 38"
                            stroke="#FEF08A"
                            strokeWidth="1.6"
                            strokeLinecap="round"
                          />
                          <path
                            d="M 58 37.5 C 61 37 64 38.5 66 41"
                            stroke="#FEF08A"
                            strokeWidth="1.3"
                            strokeLinecap="round"
                          />

                          {/* Petite étincelle / étoile dorée scintillante à côté du nuage */}
                          <path
                            d="M 74 38 L 75.5 42 L 79.5 43.5 L 75.5 45 L 74 49 L 72.5 45 L 68.5 43.5 L 72.5 42 Z"
                            fill="#FDE047"
                            stroke="#B45309"
                            strokeWidth="0.6"
                          />
                        </g>
                      </svg>
                    </div>

                    <span className={`text-[8.5px] sm:text-[9.5px] md:text-[10.5px] font-bold mt-1 md:mt-1.5 text-center tracking-tight transition-colors line-clamp-2 leading-tight w-full ${dashboardWallpaper
                        ? 'text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] bg-black/50 px-1 md:px-1.5 py-0.5 rounded-full border border-white/10'
                        : 'text-stone-900 dark:text-stone-100'
                      }`}>
                      Espace Cloud
                    </span>
                  </div>

                  {/* Application Espace Cloud Pro (StudyCloud Drive — placée juste derrière Espace Cloud) */}
                  <div
                    onClick={(e) => {
                      if (hasMovedRef.current) {
                        e.preventDefault();
                        e.stopPropagation();
                        return;
                      }
                      setActivePageIndex(espaceLibreIndex);
                      setViewMode('cloud-pro-menu');
                    }}
                    className="group flex flex-col items-center cursor-pointer select-none transition-transform duration-200 hover:scale-105 active:scale-[0.98] w-full max-w-[76px] sm:max-w-[84px] md:max-w-none md:w-full"
                    title="Ouvrir Espace Cloud Pro — Stockage & Collaboration Entreprise"
                  >
                    <div className="w-14 h-14 sm:w-16 sm:h-16 md:w-18 md:h-18 lg:w-20 lg:h-20 transition-all duration-300 filter drop-shadow-[0_8px_16px_rgba(0,0,0,0.18)] dark:drop-shadow-[0_10px_24px_rgba(0,0,0,0.55)] group-hover:drop-shadow-[0_14px_28px_rgba(56,189,248,0.4)] group-hover:scale-110 active:scale-95 flex items-center justify-center">
                      <DriveProAppIcon className="w-full h-full" />
                    </div>

                    <span className={`text-[8.5px] sm:text-[9.5px] md:text-[10.5px] font-bold mt-1 md:mt-1.5 text-center tracking-tight transition-colors line-clamp-2 leading-tight w-full ${dashboardWallpaper
                        ? 'text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] bg-black/50 px-1 md:px-1.5 py-0.5 rounded-full border border-white/10'
                        : 'text-stone-900 dark:text-stone-100'
                      }`}>
                      Espace Cloud Pro
                    </span>
                  </div>

                  {/* Nouvelle Application : Grand Robot Rouge qui bouge */}
                  <div
                    onClick={(e) => {
                      if (hasMovedRef.current) {
                        e.preventDefault();
                        e.stopPropagation();
                        return;
                      }
                      setActivePageIndex(espaceLibreIndex);
                      setViewMode('red-robot-menu');
                    }}
                    className="group flex flex-col items-center cursor-pointer select-none transition-transform duration-200 hover:scale-105 active:scale-[0.98] w-full max-w-[76px] sm:max-w-[84px] md:max-w-none md:w-full"
                    title="Ouvrir l'application"
                  >
                    {/* Conteneur avec taille équivalente à Page 2 */}
                    <div className="w-14 h-14 sm:w-16 sm:h-16 md:w-18 md:h-18 lg:w-20 lg:h-20 flex items-center justify-center overflow-visible filter drop-shadow-[0_8px_16px_rgba(220,38,38,0.3)] dark:drop-shadow-[0_10px_24px_rgba(239,68,68,0.45)] group-hover:drop-shadow-[0_14px_28px_rgba(239,68,68,0.6)] group-hover:scale-110 active:scale-95 transition-all duration-300">
                      <div className="flex md:hidden items-center justify-center">
                        <DelmasRobot size={54} variant="red" floating />
                      </div>
                      <div className="hidden md:flex items-center justify-center">
                        <DelmasRobot size={60} variant="red" floating />
                      </div>
                    </div>

                    <span className={`text-[8.5px] sm:text-[9.5px] md:text-[10.5px] font-bold mt-1 md:mt-1.5 text-center tracking-tight transition-colors line-clamp-2 leading-tight w-full ${dashboardWallpaper
                        ? 'text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] bg-black/50 px-1 md:px-1.5 py-0.5 rounded-full border border-white/10'
                        : 'text-stone-900 dark:text-stone-100'
                      }`}>
                      Robot Rouge
                    </span>
                  </div>

                  {/* Nouvelle Application 3D : Menu de création (Livre 3D avec Petit Robot Bleu au milieu) */}
                  <div
                    onClick={(e) => {
                      if (hasMovedRef.current) {
                        e.preventDefault();
                        e.stopPropagation();
                        return;
                      }
                      onOpenStudySpace?.();
                    }}
                    className="group flex flex-col items-center cursor-pointer select-none transition-transform duration-200 hover:scale-105 active:scale-[0.98] w-full max-w-[76px] sm:max-w-[84px] md:max-w-none md:w-full"
                    title="Ouvrir le Menu de création"
                  >
                    {/* Conteneur avec taille équivalente à Page 2 */}
                    <div className="w-14 h-14 sm:w-16 sm:h-16 md:w-18 md:h-18 lg:w-20 lg:h-20 flex items-center justify-center overflow-visible filter drop-shadow-[0_8px_16px_rgba(2,132,199,0.3)] dark:drop-shadow-[0_10px_24px_rgba(56,189,248,0.45)] group-hover:drop-shadow-[0_14px_28px_rgba(56,189,248,0.6)] group-hover:scale-110 active:scale-95 transition-all duration-300">
                      <CreationMenuBookIcon className="w-full h-full" />
                    </div>

                    <span className={`text-[8.5px] sm:text-[9.5px] md:text-[10.5px] font-bold mt-1 md:mt-1.5 text-center tracking-tight transition-colors line-clamp-2 leading-tight w-full ${dashboardWallpaper
                        ? 'text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] bg-black/50 px-1 md:px-1.5 py-0.5 rounded-full border border-white/10'
                        : 'text-stone-900 dark:text-stone-100'
                      }`}>
                      Menu de création
                    </span>
                  </div>

                  {/* Nouvelle Application 3D : DKD store (Kiosque de pépites Web intégré) */}
                  <div
                    onClick={(e) => {
                      if (hasMovedRef.current) {
                        e.preventDefault();
                        e.stopPropagation();
                        return;
                      }
                      setActivePageIndex(espaceLibreIndex);
                      setViewMode('dkd-store');
                    }}
                    className="group flex flex-col items-center cursor-pointer select-none transition-transform duration-200 hover:scale-105 active:scale-[0.98] w-full max-w-[76px] sm:max-w-[84px] md:max-w-none md:w-full"
                    title="Ouvrir DKD store (Pépites et ressources web)"
                  >
                    {/* Conteneur avec taille équivalente aux autres applications */}
                    <div className="w-14 h-14 sm:w-16 sm:h-16 md:w-18 md:h-18 lg:w-20 lg:h-20 flex items-center justify-center overflow-visible filter drop-shadow-[0_8px_16px_rgba(66,133,244,0.4)] dark:drop-shadow-[0_10px_24px_rgba(96,165,250,0.55)] group-hover:drop-shadow-[0_14px_28px_rgba(66,133,244,0.7)] group-hover:scale-110 active:scale-95 transition-all duration-300">
                      <DkdStore3DIcon className="w-full h-full" />
                    </div>

                    <span className={`text-[8.5px] sm:text-[9.5px] md:text-[10.5px] font-bold mt-1 md:mt-1.5 text-center tracking-tight transition-colors line-clamp-2 leading-tight w-full ${dashboardWallpaper
                        ? 'text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] bg-black/50 px-1 md:px-1.5 py-0.5 rounded-full border border-white/10'
                        : 'text-stone-900 dark:text-stone-100'
                      }`}>
                      DKD store
                    </span>
                  </div>

                  {/* Application NoteFlow (Gestion des classes, notes et moyennes — déplacée en Page 1) */}
                  <div
                    onClick={(e) => {
                      if (hasMovedRef.current) {
                        e.preventDefault();
                        e.stopPropagation();
                        return;
                      }
                      setActivePageIndex(espaceLibreIndex);
                      setViewMode('teacher-classes-menu');
                    }}
                    className="group flex flex-col items-center cursor-pointer select-none transition-transform duration-200 hover:scale-105 active:scale-[0.98] w-full max-w-[76px] sm:max-w-[84px] md:max-w-none md:w-full"
                    title="Ouvrir NoteFlow"
                  >
                    <div className="w-14 h-14 sm:w-16 sm:h-16 md:w-18 md:h-18 lg:w-20 lg:h-20 flex items-center justify-center overflow-visible filter drop-shadow-[0_8px_16px_rgba(37,99,235,0.35)] dark:drop-shadow-[0_10px_24px_rgba(56,189,248,0.45)] group-hover:drop-shadow-[0_14px_28px_rgba(37,99,235,0.55)] group-hover:scale-110 active:scale-95 transition-all duration-300">
                      <NoteFlow3DIcon className="w-full h-full" />
                    </div>

                    <span className={`text-[8.5px] sm:text-[9.5px] md:text-[10.5px] font-bold mt-1 md:mt-1.5 text-center tracking-tight transition-colors line-clamp-2 leading-tight w-full ${dashboardWallpaper
                        ? 'text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] bg-black/50 px-1 md:px-1.5 py-0.5 rounded-full border border-white/10'
                        : 'text-stone-900 dark:text-stone-100'
                      }`}>
                      NoteFlow
                    </span>
                  </div>

                  {/* Application MaintPro (Gestion de Maintenance & Atelier — placée juste derrière NoteFlow) */}
                  <div
                    onClick={(e) => {
                      if (hasMovedRef.current) {
                        e.preventDefault();
                        e.stopPropagation();
                        return;
                      }
                      setActivePageIndex(espaceLibreIndex);
                      setViewMode('maintpro-menu');
                    }}
                    className="group flex flex-col items-center cursor-pointer select-none transition-transform duration-200 hover:scale-105 active:scale-[0.98] w-full max-w-[76px] sm:max-w-[84px] md:max-w-none md:w-full"
                    title="Ouvrir MaintPro — Gestion Maintenance & Atelier"
                  >
                    <div className="w-14 h-14 sm:w-16 sm:h-16 md:w-18 md:h-18 lg:w-20 lg:h-20 flex items-center justify-center overflow-visible filter drop-shadow-[0_8px_16px_rgba(0,81,195,0.35)] dark:drop-shadow-[0_10px_24px_rgba(56,189,248,0.45)] group-hover:drop-shadow-[0_14px_28px_rgba(0,81,195,0.55)] group-hover:scale-110 active:scale-95 transition-all duration-300">
                      <MaintPro3DIcon className="w-full h-full" />
                    </div>

                    <span className={`text-[8.5px] sm:text-[9.5px] md:text-[10.5px] font-bold mt-1 md:mt-1.5 text-center tracking-tight transition-colors line-clamp-2 leading-tight w-full ${dashboardWallpaper
                        ? 'text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] bg-black/50 px-1 md:px-1.5 py-0.5 rounded-full border border-white/10'
                        : 'text-stone-900 dark:text-stone-100'
                      }`}>
                      MaintPro
                    </span>
                  </div>

                  {/* Application Axio (Gestion d'entreprise : personnel, sections, présences, annonces, paie, fichiers et assistant IA) */}
                  <div
                    onClick={(e) => {
                      if (hasMovedRef.current) {
                        e.preventDefault();
                        e.stopPropagation();
                        return;
                      }
                      setActivePageIndex(espaceLibreIndex);
                      setViewMode('studyhr-menu');
                    }}
                    className="group flex flex-col items-center cursor-pointer select-none transition-transform duration-200 hover:scale-105 active:scale-[0.98] w-full max-w-[76px] sm:max-w-[84px] md:max-w-none md:w-full"
                    title="Ouvrir Axio — Gestion d'entreprise, personnel, sections, présences, paie et fichiers"
                  >
                    <div className="w-14 h-14 sm:w-16 sm:h-16 md:w-18 md:h-18 lg:w-20 lg:h-20 flex items-center justify-center overflow-visible filter drop-shadow-[0_8px_16px_rgba(67,91,255,0.40)] dark:drop-shadow-[0_10px_24px_rgba(117,91,255,0.48)] group-hover:drop-shadow-[0_14px_28px_rgba(67,91,255,0.60)] group-hover:scale-110 active:scale-95 transition-all duration-300">
                      <StudyHr3DIcon className="w-full h-full" />
                    </div>

                    <span className={`text-[8.5px] sm:text-[9.5px] md:text-[10.5px] font-bold mt-1 md:mt-1.5 text-center tracking-tight transition-colors line-clamp-2 leading-tight w-full ${dashboardWallpaper
                        ? 'text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] bg-black/50 px-1 md:px-1.5 py-0.5 rounded-full border border-white/10'
                        : 'text-stone-900 dark:text-stone-100'
                      }`}>
                      Axio
                    </span>
                  </div>

                  {/* Application Lava Pressing (Gestion Pressing, Blanchisserie, Boutique & Portail Client) */}
                  <div
                    onClick={(e) => {
                      if (hasMovedRef.current) {
                        e.preventDefault();
                        e.stopPropagation();
                        return;
                      }
                      setActivePageIndex(espaceLibreIndex);
                      setViewMode('lava-pressing-menu');
                    }}
                    className="group flex flex-col items-center cursor-pointer select-none transition-transform duration-200 hover:scale-105 active:scale-[0.98] w-full max-w-[76px] sm:max-w-[84px] md:max-w-none md:w-full"
                    title="Ouvrir Lava Pressing — Gestion complète de pressing, commandes, caisse, boutique et espace client"
                  >
                    <div className="w-14 h-14 sm:w-16 sm:h-16 md:w-18 md:h-18 lg:w-20 lg:h-20 flex items-center justify-center overflow-visible filter drop-shadow-[0_8px_16px_rgba(249,115,22,0.35)] dark:drop-shadow-[0_10px_24px_rgba(249,115,22,0.45)] group-hover:drop-shadow-[0_14px_28px_rgba(249,115,22,0.55)] group-hover:scale-110 active:scale-95 transition-all duration-300">
                      <LavaPressing3DIcon className="w-full h-full" />
                    </div>

                    <span className={`text-[8.5px] sm:text-[9.5px] md:text-[10.5px] font-bold mt-1 md:mt-1.5 text-center tracking-tight transition-colors line-clamp-2 leading-tight w-full ${dashboardWallpaper
                        ? 'text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] bg-black/50 px-1 md:px-1.5 py-0.5 rounded-full border border-white/10'
                        : 'text-stone-900 dark:text-stone-100'
                      }`}>
                      Lava Pressing
                    </span>
                  </div>

                  {/* Application Plume Studio (Rédaction IA de rapports, mémoires, e-books, CV, certificats, devis & édition PDF/Word) */}
                  <div
                    onClick={(e) => {
                      if (hasMovedRef.current) {
                        e.preventDefault();
                        e.stopPropagation();
                        return;
                      }
                      setActivePageIndex(espaceLibreIndex);
                      setViewMode('plume-studio-menu');
                    }}
                    className="group flex flex-col items-center cursor-pointer select-none transition-transform duration-200 hover:scale-105 active:scale-[0.98] w-full max-w-[76px] sm:max-w-[84px] md:max-w-none md:w-full"
                    title="Ouvrir Plume Studio — Atelier de rédaction IA pour rapports, mémoires, e-books, CV, certificats, devis et édition PDF/Word"
                  >
                    <div className="w-14 h-14 sm:w-16 sm:h-16 md:w-18 md:h-18 lg:w-20 lg:h-20 flex items-center justify-center overflow-visible filter drop-shadow-[0_8px_16px_rgba(34,211,238,0.35)] dark:drop-shadow-[0_10px_24px_rgba(249,115,22,0.42)] group-hover:drop-shadow-[0_14px_28px_rgba(34,211,238,0.55)] group-hover:scale-110 active:scale-95 transition-all duration-300">
                      <PlumeStudio3DIcon className="w-full h-full" />
                    </div>

                    <span className={`text-[8.5px] sm:text-[9.5px] md:text-[10.5px] font-bold mt-1 md:mt-1.5 text-center tracking-tight transition-colors line-clamp-2 leading-tight w-full ${dashboardWallpaper
                        ? 'text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] bg-black/50 px-1 md:px-1.5 py-0.5 rounded-full border border-white/10'
                        : 'text-stone-900 dark:text-stone-100'
                      }`}>
                      Plume Studio
                    </span>
                  </div>
                </div>
              </div>

              {/* ÉCRAN D'ACCUEIL PRINCIPAL (APPLICATIONS PAR DÉFAUT) */}
              <div
                style={{ width: `${100 / totalPages}%` }}
                className="shrink-0 px-1 sm:px-4 py-1 sm:py-2 h-full flex flex-col justify-start"
              >
                {/* Sur mobile : 4 blocs par ligne | Sur desktop : 10 colonnes */}
                <div className="grid grid-cols-4 md:grid md:grid-cols-10 md:w-full items-start justify-items-center w-full max-w-sm sm:max-w-md md:max-w-none mx-auto pt-1 gap-y-3.5 sm:gap-y-5 md:gap-x-2.5 lg:gap-x-4 md:gap-y-4 gap-x-1.5 sm:gap-x-3">
                  {['files', 'favorites', 'schedule', 'notes', 'grades', 'level', 'calendar', 'clock', 'calculator', 'storage', 'ai-subscriptions', 'subscriptions', 'my-subscriptions', 'notifications-app'].map((id, index) => renderBlock(id, index))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Pagination dots (Pointillés de navigation des espaces) */}
      {viewMode === 'home' && (
        <div
          className={`fixed bottom-[72px] md:bottom-2.5 left-1/2 -translate-x-1/2 md:translate-x-0 md:left-[calc(50%+8rem)] md:-translate-x-1/2 z-30 flex items-center gap-2.5 px-3.5 py-1.5 rounded-full ${dashboardWallpaper
              ? 'bg-black/60 border-white/20 shadow-xl'
              : 'bg-stone-900/10 dark:bg-black/50 border-stone-800/15 dark:border-white/10'
            } backdrop-blur-md border shadow-[0_2px_10px_rgba(0,0,0,0.08)] transition-all select-none`}
          role="navigation"
          aria-label="Pagination des espaces"
        >
          {Array.from({ length: totalPages }).map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => handleGoToPage(idx)}
              aria-label={getPageTitle(idx)}
              title={getPageTitle(idx)}
              className={`transition-all duration-300 rounded-full cursor-pointer focus:outline-none ${activePageIndex === idx
                  ? 'w-6 h-2 bg-orange-500 shadow-[0_0_10px_rgba(249,115,22,0.8)]'
                  : 'w-2 h-2 bg-stone-400/60 dark:bg-stone-500/50 hover:bg-stone-600 dark:hover:bg-stone-300'
                }`}
            />
          ))}
        </div>
      )}

      {/* Boutons flèches de navigation d'angle (Desktop) pour glisser entre les espaces */}
      {viewMode === 'home' && (
        <>
          {/* Flèche gauche / changement vers l'espace précédent à gauche */}
          <button
            type="button"
            disabled={activePageIndex === 0}
            onClick={() => handleGoToPage(activePageIndex - 1)}
            className={`hidden md:flex items-center justify-center fixed top-[calc(var(--sc-header-h)+10px)] left-3 md:left-[calc(16rem+1.5rem)] z-30 w-10 h-10 rounded-full border-2 border-stone-800 dark:border-slate-500 bg-[#F5F1E9] dark:bg-[#1e293b] text-stone-900 dark:text-white shadow-[2px_2px_0px_0px_#1c1917] dark:shadow-[0_2px_8px_rgba(0,0,0,0.5)] cursor-pointer hover:scale-110 active:scale-95 transition-all duration-200 select-none ${
              activePageIndex === 0 ? 'opacity-30 pointer-events-none' : ''
            }`}
            title="Glisser vers l'espace précédent à gauche"
            aria-label="Espace précédent à gauche"
          >
            <ArrowLeft className="w-5 h-5 stroke-[2.5]" strokeLinecap="round" strokeLinejoin="round" />
          </button>

          {/* Flèche droite - Angle droit de l'écran */}
          <button
            type="button"
            disabled={activePageIndex === maxPageIndex}
            onClick={() => handleGoToPage(activePageIndex + 1)}
            className={`hidden md:flex items-center justify-center fixed top-[calc(var(--sc-header-h)+10px)] right-3 md:right-6 z-30 w-10 h-10 rounded-full border-2 border-stone-800 dark:border-slate-500 bg-[#F5F1E9] dark:bg-[#1e293b] text-stone-900 dark:text-white shadow-[2px_2px_0px_0px_#1c1917] dark:shadow-[0_2px_8px_rgba(0,0,0,0.5)] cursor-pointer hover:scale-110 active:scale-95 transition-all duration-200 select-none ${
              activePageIndex === maxPageIndex ? 'opacity-30 pointer-events-none' : ''
            }`}
            title="Glisser vers l'espace suivant à droite"
            aria-label="Espace suivant à droite"
          >
            <ArrowRight className="w-5 h-5 stroke-[2.5]" strokeLinecap="round" strokeLinejoin="round" />
          </button>
        </>
      )}

      {/* Lecteur plein écran in-app pour les applications installées depuis DKD Store */}
      {openedAppSite && (
        <div className="fixed inset-0 z-[999999] flex flex-col bg-stone-900 select-none animate-in fade-in duration-200">
          <div className="w-full h-11 sm:h-13 bg-stone-900 border-b border-stone-800 px-3 sm:px-4 flex items-center justify-between text-white shrink-0 shadow-md">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setOpenedAppSite(null)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-600 hover:bg-orange-500 active:scale-95 text-white font-bold text-xs shadow-md transition-all cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Retour au tableau de bord</span>
                <span className="sm:hidden">Retour</span>
              </button>
              <span className="text-xs sm:text-sm font-bold text-white truncate max-w-[200px] sm:max-w-xs">
                {openedAppSite.name}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {Number(openedAppSite.is_external) === 1 && (
                <a
                  href={openedAppSite.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-[11px] sm:text-xs border border-blue-400/50 shadow-sm shadow-blue-600/30 transition-all cursor-pointer active:scale-95 shrink-0"
                  title={`Lancer ${openedAppSite.name} à l'extérieur de StudyCloud dans le navigateur`}
                >
                  <Globe className="w-3.5 h-3.5 shrink-0" />
                  <span className="leading-none whitespace-nowrap">Aller vers le site</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => setOpenedAppIframeKey(k => k + 1)}
                className="p-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-300 hover:text-white transition-colors cursor-pointer"
                title="Actualiser l'application"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setOpenedAppSite(null)}
                className="p-1.5 rounded-lg bg-stone-800 hover:bg-red-500/80 text-stone-300 hover:text-white transition-colors cursor-pointer"
                title="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="w-full flex-1 relative bg-white min-h-0">
            <iframe
              key={openedAppIframeKey}
              src={openedAppSite.url}
              title={openedAppSite.name}
              className="w-full h-full border-0"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads allow-presentation"
              allow="camera; microphone; fullscreen; clipboard-read; clipboard-write; autoplay;"
            />
          </div>
        </div>
      )}
    </div>
  );
};

