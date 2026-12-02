/**
 * DKD Seller Center — Orchestrateur Principal (16 Menus + 25 Outils Avancés)
 * Connecté en temps réel aux tables Cloudflare D1 & R2 de StudyCloud / DKD-Market.
 */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, Loader2, Lock, ShieldAlert, Handshake, UserPlus, CheckCircle2, ArrowLeft, X } from 'lucide-react';
import { SellerCenterShell, SELLER_MENUS } from './SellerCenterShell';
import { OverviewDashboardView } from './OverviewDashboardView';
import { ProductsCatalogView } from './ProductsCatalogView';
import { ProductPublisherModal } from './ProductPublisherModal';
import { OrdersAndShippingView } from './OrdersAndShippingView';
import { InventoryAndSuppliersView } from './InventoryAndSuppliersView';
import { FinancesWalletView } from './FinancesWalletView';
import { MessagesAndCrmView } from './MessagesAndCrmView';
import { ReviewsReputationView } from './ReviewsReputationView';
import { AdsAndPromotionsView } from './AdsAndPromotionsView';
import { CommunityAndMediaView } from './CommunityAndMediaView';
import { AnalyticsAndToolsView } from './AnalyticsAndToolsView';
import { InvoicesAndSettingsView } from './InvoicesAndSettingsView';
import { DkdAiAssistantDrawer } from './DkdAiAssistantDrawer';
import { SellerModal, sellerInputClass } from './SellerUiPrimitives';
import {
  SellerCenterAPI,
  setActiveSellerShopContext,
} from '../../services/sellerCenterApi';
import { useBackHandler } from '../../services/backNavigation';
import type { CollabWorkspaceItem, SellerBootstrapData, SellerMenuId, SellerPeriodId, SellerProduct } from './types';

interface Props {
  onBack: () => void;
  shopNameFallback: string;
  shopCategoryFallback: string;
  shopPhoneFallback: string;
  shopWhatsappFallback: string;
  shopAvatarFallback: string;
  initialShopId?: string;
  onRequestDeleteShop: () => void;
  onRequestCreateOwnShop?: () => void;
}

function buildFallbackBootstrap(props: Props): SellerBootstrapData {
  const uid = (typeof localStorage !== 'undefined' && localStorage.getItem('unifolder_user_id')) || 'seller';
  return {
    sellerId: uid,
    period: '30d',
    unreadMessages: 0,
    shopProfile: {
      shop_name: props.shopNameFallback || 'Ma Boutique',
      shop_category: props.shopCategoryFallback || 'Électronique',
      shop_phone: props.shopPhoneFallback || '',
      shop_whatsapp: props.shopWhatsappFallback || '',
      shop_avatar_url: props.shopAvatarFallback || '',
    },
    stores: [],
    products: [],
    orders: [],
    followers: [],
    interactions: [],
    abandonedCarts: [],
    reviews: [],
    warehouses: [],
    stockMovements: [],
    suppliers: [],
    purchaseOrders: [],
    adCampaigns: [],
    promotions: [],
    wallet: {
      pendingBalance: 0,
      availableBalance: 0,
      withdrawnBalance: 0,
      totalRevenue: 0,
      totalCommission: 0,
      totalAdSpend: 0,
      totalRefunds: 0,
      transactions: [],
      payoutMethods: [],
      payoutRequests: [],
    },
    videos: [],
    lives: [],
    customerGroups: [],
    quickReplies: [],
    announcements: [],
    collections: [],
    teamMembers: [],
    activityLogs: [],
    metaSettings: {
      loyalty: { enabled: true, pointsPer1000Fcfa: 10, rewardThreshold: 100, rewardValueFcfa: 1000, referralBonusFcfa: 500 },
      security: { twoFactorEnabled: false, loginAlerts: true, newOrderAlerts: true, verificationStatus: 'unverified' },
      dashboardWidgets: [],
      salesGoals: { dailyTarget: 25000, weeklyTarget: 150000, monthlyTarget: 600000 },
      abTests: [],
      calendarEvents: [],
    },
    priceBenchmarks: {},
  };
}

export const DkdSellerCenter: React.FC<Props> = (props) => {
  const actorUserId = (typeof localStorage !== 'undefined' && localStorage.getItem('unifolder_user_id')) || '';

  const [activeMenu, setActiveMenu] = useState<SellerMenuId>('overview');
  const [subFilter, setSubFilter] = useState<string | undefined>(undefined);
  const [period, setPeriod] = useState<SellerPeriodId>('30d');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');

  // Contexte Collaboration (Ma boutique vs Boutique rejointe comme collaborateur)
  const [ownShop, setOwnShop] = useState<CollabWorkspaceItem | null>(null);
  const [collaborations, setCollaborations] = useState<CollabWorkspaceItem[]>([]);
  const [activeShopId, setActiveShopId] = useState<string>(() => {
    if (props.initialShopId) return props.initialShopId;
    return actorUserId || '';
  });
  const [deniedMenuInfo, setDeniedMenuInfo] = useState<{ menu: SellerMenuId; label: string; message: string } | null>(null);
  const [workspaceBlockedError, setWorkspaceBlockedError] = useState<string | null>(null);
  const [checkingMenuAccess, setCheckingMenuAccess] = useState(false);

  // Modale Rejoindre une boutique (Collaborateur) — Champs du PROPRIÉTAIRE de la boutique à rejoindre (jamais préremplis avec ceux du visiteur !)
  const [joinModalOpen, setJoinModalOpen] = useState(false);
  const [joinForm, setJoinForm] = useState({
    shop_name: '',
    owner_email: '',
    owner_name: '',
    secret_code: '',
  });
  const [joinLoading, setJoinLoading] = useState(false);
  const [joinError, setJoinError] = useState('');
  const [joinSuccessMsg, setJoinSuccessMsg] = useState('');

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('dkd_seller_theme');
      if (saved === 'light') return false;
    } catch {}
    return true;
  });

  const [data, setData] = useState<SellerBootstrapData>(() => buildFallbackBootstrap(props));
  const [initialLoading, setInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [publisherOpen, setPublisherOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<SellerProduct | null>(null);
  const [inspectedProductId, setInspectedProductId] = useState<string | null>(null);

  const [aiOpen, setAiOpen] = useState(false);
  const [aiInitialQuestion, setAiInitialQuestion] = useState<string | undefined>(undefined);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeMenuRef = useRef<SellerMenuId>(activeMenu);
  activeMenuRef.current = activeMenu;
  const wasCollabRef = useRef(false);

  const isCollaboratorMode = Boolean(activeShopId && actorUserId && activeShopId !== actorUserId);
  const allowedMenus = isCollaboratorMode
    ? data.accessContext?.permissions ||
      collaborations.find((c) => c.shop_id === activeShopId)?.permissions ||
      []
    : SELLER_MENUS.map((m) => m.id);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const loadWorkspaces = useCallback(async () => {
    try {
      const ws = await SellerCenterAPI.getCollabWorkspaces();
      if (ws?.success) {
        setOwnShop(ws.ownShop || null);
        setCollaborations(Array.isArray(ws.collaborations) ? ws.collaborations : []);
        // Si l'utilisateur n'a pas sa propre boutique mais a une collaboration, basculer dessus
        if (!ws.ownShop && ws.collaborations?.length > 0 && (!activeShopId || activeShopId === actorUserId)) {
          const firstShopId = ws.collaborations[0].shop_id;
          setActiveSellerShopContext(firstShopId);
          setActiveShopId(firstShopId);
        }
      }
    } catch (e) {
      console.warn('[DKD Seller Center] loadWorkspaces:', e);
    }
  }, [activeShopId, actorUserId]);

  useEffect(() => {
    setActiveSellerShopContext(activeShopId);
  }, [activeShopId]);

  const loadBootstrap = useCallback(
    async (silent = false) => {
      if (!silent) setIsRefreshing(true);
      setWorkspaceBlockedError(null);
      try {
        setActiveSellerShopContext(activeShopId);
        const res = await SellerCenterAPI.getBootstrap(period, customStart, customEnd);
        if (res && res.success) {
          setData((prev) => ({
            ...prev,
            ...res,
            products: Array.isArray(res.products) ? res.products : prev.products || [],
            orders: Array.isArray(res.orders) ? res.orders : prev.orders || [],
            followers: Array.isArray(res.followers) ? res.followers : prev.followers || [],
            interactions: Array.isArray(res.interactions) ? res.interactions : prev.interactions || [],
            abandonedCarts: Array.isArray(res.abandonedCarts) ? res.abandonedCarts : prev.abandonedCarts || [],
            reviews: Array.isArray(res.reviews) ? res.reviews : prev.reviews || [],
            wallet: res.wallet ? { ...prev.wallet, ...res.wallet } : prev.wallet,
            metaSettings: res.metaSettings ? { ...prev.metaSettings, ...res.metaSettings } : prev.metaSettings,
          }));
          // En mode collaborateur, vérifier si le menu actif est autorisé
          if (res.accessContext?.isCollaborator) {
            const perms = res.accessContext.permissions || [];
            const curMenu = activeMenuRef.current;
            if (!perms.includes(curMenu)) {
              const firstAllowed = (SELLER_MENUS.find((m) => perms.includes(m.id))?.id || curMenu) as SellerMenuId;
              if (perms.includes(firstAllowed)) {
                setActiveMenu(firstAllowed);
                setDeniedMenuInfo(null);
              } else {
                setDeniedMenuInfo({
                  menu: curMenu,
                  label: SELLER_MENUS.find((m) => m.id === curMenu)?.label || curMenu,
                  message: "Vous n'êtes pas autorisé à accéder à ce menu. Demandez l'accès à l'administrateur de la boutique.",
                });
              }
            }
          } else {
            setDeniedMenuInfo(null);
          }
        }
      } catch (e: any) {
        if (e?.code === 'COLLAB_BLOCKED' || e?.code === 'COLLAB_REMOVED') {
          setWorkspaceBlockedError(e.message || "Accès à cette boutique refusé par l'administrateur.");
        } else {
          console.warn('[DKD Seller Center] bootstrap fallback:', e?.message);
        }
      } finally {
        setInitialLoading(false);
        setIsRefreshing(false);
      }
    },
    [period, customStart, customEnd, activeShopId]
  );

  useEffect(() => {
    loadWorkspaces();
  }, [loadWorkspaces]);

  useEffect(() => {
    loadBootstrap(false);
  }, [loadBootstrap]);

  // Présence temps réel (en ligne / hors ligne + détection blocage) pour les collaborateurs
  useEffect(() => {
    wasCollabRef.current = isCollaboratorMode;
    if (!isCollaboratorMode) return;
    const ping = async () => {
      try {
        await SellerCenterAPI.collabHeartbeat();
      } catch (e: any) {
        if (e?.code === 'COLLAB_BLOCKED' || e?.code === 'COLLAB_REMOVED') {
          setWorkspaceBlockedError(e.message || "Votre accès à cette boutique a été bloqué par l'administrateur.");
        }
      }
    };
    ping();
    const timer = setInterval(ping, 30000);
    const onUnload = () => {
      SellerCenterAPI.collabLogout().catch(() => {});
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      clearInterval(timer);
      window.removeEventListener('beforeunload', onUnload);
      if (wasCollabRef.current) {
        SellerCenterAPI.collabLogout().catch(() => {});
      }
    };
  }, [isCollaboratorMode, activeShopId]);

  // Synchronisation thème clair/sombre persistée
  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('dkd_seller_theme', next ? 'dark' : 'light');
      } catch {}
      return next;
    });
  };

  // Gestion propre du bouton retour matériel / navigateur
  useBackHandler(joinModalOpen, () => setJoinModalOpen(false), 'dkd-seller-join-collab');
  useBackHandler(publisherOpen, () => setPublisherOpen(false), 'dkd-seller-publisher');
  useBackHandler(aiOpen, () => setAiOpen(false), 'dkd-seller-ai');
  useBackHandler(Boolean(inspectedProductId), () => setInspectedProductId(null), 'dkd-seller-product-analytics');
  useBackHandler(activeMenu !== 'overview', () => setActiveMenu('overview'), 'dkd-seller-menu');

  // Changement d'espace boutique (Ma boutique <-> Boutique collaborateur)
  const handleSwitchWorkspace = async (nextShopId: string) => {
    if (nextShopId === activeShopId) return;
    if (isCollaboratorMode) {
      await SellerCenterAPI.collabLogout().catch(() => {});
    }
    setDeniedMenuInfo(null);
    setWorkspaceBlockedError(null);
    setInspectedProductId(null);
    setInitialLoading(true);
    setActiveSellerShopContext(nextShopId);
    setActiveShopId(nextShopId);
    notify(
      nextShopId === actorUserId
        ? 'Retour sur votre propre boutique !'
        : 'Chargement de la boutique en collaboration...'
    );
  };

  // Vérification stricte en base de données AVANT d'entrer dans n'importe quel menu
  const handleNavigate = async (menu: SellerMenuId, filter?: string) => {
    const label = SELLER_MENUS.find((m) => m.id === menu)?.label || menu;
    setSubFilter(filter);
    setInspectedProductId(null);

    if (isCollaboratorMode) {
      setCheckingMenuAccess(true);
      try {
        await SellerCenterAPI.checkCollabMenu(menu, label);
        setDeniedMenuInfo(null);
        setActiveMenu(menu);
      } catch (err: any) {
        setActiveMenu(menu);
        if (err?.code === 'COLLAB_BLOCKED' || err?.code === 'COLLAB_REMOVED') {
          setWorkspaceBlockedError(err.message);
        } else {
          setDeniedMenuInfo({
            menu,
            label,
            message:
              err?.message ||
              "Vous n'êtes pas autorisé à accéder à ce menu. Demandez l'accès à l'administrateur de la boutique.",
          });
        }
      } finally {
        setCheckingMenuAccess(false);
      }
      return;
    }

    setDeniedMenuInfo(null);
    setActiveMenu(menu);
  };

  const handleOpenPublisher = async (prod?: SellerProduct | null) => {
    if (isCollaboratorMode) {
      try {
        await SellerCenterAPI.checkCollabMenu('products', 'Publier un produit');
      } catch (err: any) {
        setDeniedMenuInfo({
          menu: 'products',
          label: 'Mes produits',
          message:
            err?.message ||
            "Vous n'êtes pas autorisé à publier ou modifier les produits. Demandez l'accès à l'administrateur de la boutique.",
        });
        return;
      }
    }
    setEditingProduct(prod || null);
    setPublisherOpen(true);
  };

  const handleOpenAi = (question?: string) => {
    setAiInitialQuestion(question);
    setAiOpen(true);
  };

  const handleJoinCollabSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError('');
    setJoinSuccessMsg('');
    setJoinLoading(true);
    try {
      const res = await SellerCenterAPI.joinCollabShop({
        shop_name: joinForm.shop_name.trim(),
        owner_email: joinForm.owner_email.trim(),
        owner_name: joinForm.owner_name.trim(),
        secret_code: joinForm.secret_code.trim().toUpperCase(),
      });
      if (res.sessionToken) {
        setActiveSellerShopContext(activeShopId, res.sessionToken);
      }
      setJoinSuccessMsg(res.message || `Boutique « ${res.shop.shop_name} » rejointe avec succès !`);
      await loadWorkspaces();
      notify(`Boutique « ${res.shop.shop_name} » rejointe ! Ouvrez le menu Collaboration pour basculer dessus.`);
      setTimeout(() => {
        setJoinModalOpen(false);
        setJoinSuccessMsg('');
        setJoinForm({ shop_name: '', owner_email: '', owner_name: '', secret_code: '' });
      }, 1400);
    } catch (err: any) {
      setJoinError(err?.message || 'Informations ou code secret incorrects.');
    } finally {
      setJoinLoading(false);
    }
  };

  const scopedData: SellerBootstrapData = data;
  const isErrorToast = Boolean(
    toast &&
      /erreur|veuillez|impossible|obligatoire|maximum|refus|insuffisant|invalide|échec|épuisé|crédit|délai|manquant/i.test(
        toast
      )
  );

  return (
    <>
      {toast &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[9999999] pointer-events-none w-[94vw] max-w-md flex justify-center">
            <div
              role="alert"
              aria-live="assertive"
              className={`pointer-events-auto px-4 py-3 rounded-2xl text-white text-xs sm:text-[13px] font-extrabold shadow-[0_14px_40px_rgba(0,0,0,0.65)] flex items-start gap-2.5 animate-fadeIn border backdrop-blur-md ${
                isErrorToast
                  ? 'bg-[#251018]/96 border-rose-500/70'
                  : 'bg-[#10141f]/96 border-orange-500/50'
              }`}
            >
              {isErrorToast ? (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              ) : (
                <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              )}
              <span className="leading-snug break-words flex-1">{toast}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="p-0.5 rounded-lg hover:bg-white/10 text-white/70 hover:text-white cursor-pointer shrink-0"
                aria-label="Fermer le message"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>,
          document.body
        )}

      <SellerCenterShell
        activeMenu={activeMenu}
        onSelectMenu={(m) => handleNavigate(m)}
        period={period}
        onChangePeriod={setPeriod}
        customStart={customStart}
        customEnd={customEnd}
        onChangeCustomRange={(s, e) => {
          setCustomStart(s);
          setCustomEnd(e);
        }}
        isDark={isDark}
        onToggleTheme={toggleTheme}
        onBack={() => {
          if (isCollaboratorMode) SellerCenterAPI.collabLogout().catch(() => {});
          props.onBack();
        }}
        onOpenPublisher={() => handleOpenPublisher(null)}
        onOpenAi={() => handleOpenAi()}
        onRefresh={() => {
          loadWorkspaces();
          loadBootstrap(false);
        }}
        isRefreshing={isRefreshing}
        data={scopedData}
        ownShop={ownShop}
        collaborations={collaborations}
        activeShopId={activeShopId}
        isCollaboratorMode={isCollaboratorMode}
        allowedMenus={allowedMenus}
        onSwitchWorkspace={handleSwitchWorkspace}
        onOpenJoinCollabModal={() => {
          setJoinError('');
          setJoinSuccessMsg('');
          setJoinModalOpen(true);
        }}
        onRequestCreateOwnShop={props.onRequestCreateOwnShop}
        onSelectSearchProduct={(pid) => {
          handleNavigate('products');
          setInspectedProductId(pid);
        }}
      >
        {isCollaboratorMode && !workspaceBlockedError && (
          <div className="mb-4 px-3.5 py-2.5 rounded-2xl bg-sky-500/10 border border-sky-500/35 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <Handshake className="w-4 h-4 text-sky-400 shrink-0" />
              <span>
                Mode <strong>Collaborateur</strong> sur la boutique <strong>{scopedData.shopProfile?.shop_name || 'Partenaire'}</strong>{' '}
                ({scopedData.accessContext?.role || 'Collaborateur'}) • Vos données personnelles ne sont pas chargées ici.
              </span>
            </div>
            {ownShop && (
              <button
                type="button"
                onClick={() => handleSwitchWorkspace(ownShop.shop_id)}
                className="px-3 py-1 rounded-xl bg-sky-500 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-3 h-3" /> Revenir à ma boutique
              </button>
            )}
          </div>
        )}

        {initialLoading || checkingMenuAccess ? (
          <div className="h-[60vh] flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-8 h-8 animate-spin text-orange-500" />
            <div className="text-xs font-bold opacity-75">
              {checkingMenuAccess
                ? 'Vérification des autorisations en base de données...'
                : 'Chargement de votre DKD Seller Center...'}
            </div>
          </div>
        ) : workspaceBlockedError ? (
          <div className="max-w-lg mx-auto my-12 p-6 rounded-3xl border border-rose-500/40 bg-rose-500/10 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/20 text-rose-400 flex items-center justify-center">
              <ShieldAlert className="w-7 h-7" />
            </div>
            <h3 className="text-base font-black text-rose-400">Accès à la boutique suspendu</h3>
            <p className="text-xs opacity-85 leading-relaxed">{workspaceBlockedError}</p>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              {ownShop && (
                <button
                  type="button"
                  onClick={() => handleSwitchWorkspace(ownShop.shop_id)}
                  className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-black cursor-pointer"
                >
                  Revenir sur ma boutique ({ownShop.shop_name})
                </button>
              )}
              <button
                type="button"
                onClick={props.onBack}
                className="px-4 py-2 rounded-xl border border-white/15 text-xs font-bold cursor-pointer"
              >
                Retour StudyCloud
              </button>
            </div>
          </div>
        ) : deniedMenuInfo ? (
          <div className="max-w-lg mx-auto my-12 p-6 rounded-3xl border border-amber-500/35 bg-amber-500/10 text-center space-y-4 animate-fadeIn">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
              <Lock className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <div className="text-[11px] font-black uppercase tracking-wider text-amber-400">
                Accès restreint • {deniedMenuInfo.label}
              </div>
              <h3 className="text-base font-black">Vous n’êtes pas autorisé à accéder à ce menu</h3>
            </div>
            <p className="text-xs opacity-85 leading-relaxed">{deniedMenuInfo.message}</p>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              {allowedMenus.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleNavigate(allowedMenus[0] as SellerMenuId)}
                  className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-black cursor-pointer"
                >
                  Aller vers un menu autorisé
                </button>
              )}
              {ownShop && (
                <button
                  type="button"
                  onClick={() => handleSwitchWorkspace(ownShop.shop_id)}
                  className="px-4 py-2 rounded-xl border border-white/15 text-xs font-bold cursor-pointer"
                >
                  Revenir à ma boutique
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {activeMenu === 'overview' && (
              <OverviewDashboardView
                data={scopedData}
                period={period}
                customStart={customStart}
                customEnd={customEnd}
                isDark={isDark}
                onNavigate={handleNavigate}
                onOpenPublisher={() => handleOpenPublisher(null)}
                onOpenAi={handleOpenAi}
                onInspectProduct={(pid) => {
                  setActiveMenu('products');
                  setInspectedProductId(pid);
                }}
                onRefresh={() => loadBootstrap(true)}
                notify={notify}
              />
            )}

            {activeMenu === 'products' && (
              <ProductsCatalogView
                mode="products"
                data={scopedData}
                isDark={isDark}
                initialFilter={subFilter}
                inspectedProductId={inspectedProductId}
                onInspectProduct={setInspectedProductId}
                onOpenPublisher={handleOpenPublisher}
                onOpenAi={handleOpenAi}
                onRefresh={() => loadBootstrap(true)}
                notify={notify}
              />
            )}

            {(activeMenu === 'orders' || activeMenu === 'shipping_returns') && (
              <OrdersAndShippingView
                mode={activeMenu}
                data={scopedData}
                isDark={isDark}
                initialFilter={subFilter}
                onOpenChat={() => handleNavigate('messages_crm')}
                onRefresh={() => loadBootstrap(true)}
                notify={notify}
              />
            )}

            {activeMenu === 'inventory' && (
              <InventoryAndSuppliersView
                data={scopedData}
                isDark={isDark}
                onOpenPublisher={handleOpenPublisher}
                onRefresh={() => loadBootstrap(true)}
                notify={notify}
              />
            )}

            {activeMenu === 'finances' && (
              <FinancesWalletView
                data={scopedData}
                isDark={isDark}
                onRefresh={() => loadBootstrap(true)}
                notify={notify}
              />
            )}

            {activeMenu === 'messages_crm' && (
              <MessagesAndCrmView
                data={scopedData}
                isDark={isDark}
                onRefresh={() => loadBootstrap(true)}
                notify={notify}
              />
            )}

            {activeMenu === 'reviews' && (
              <ReviewsReputationView
                data={scopedData}
                isDark={isDark}
                onRefresh={() => loadBootstrap(true)}
                notify={notify}
              />
            )}

            {(activeMenu === 'ads' || activeMenu === 'promotions') && (
              <AdsAndPromotionsView
                mode={activeMenu}
                data={scopedData}
                isDark={isDark}
                onRefresh={() => loadBootstrap(true)}
                notify={notify}
              />
            )}

            {(activeMenu === 'loyalty' || activeMenu === 'videos_lives') && (
              <CommunityAndMediaView
                mode={activeMenu}
                data={scopedData}
                isDark={isDark}
                onRefresh={() => loadBootstrap(true)}
                notify={notify}
              />
            )}

            {activeMenu === 'statistics' && (
              <AnalyticsAndToolsView
                data={scopedData}
                isDark={isDark}
                onOpenAi={handleOpenAi}
                onRefresh={() => loadBootstrap(true)}
                notify={notify}
              />
            )}

            {(activeMenu === 'invoices_docs' || activeMenu === 'settings') && (
              <InvoicesAndSettingsView
                mode={activeMenu}
                data={scopedData}
                isDark={isDark}
                onRefresh={() => loadBootstrap(true)}
                onDeleteShopRequest={props.onRequestDeleteShop}
                notify={notify}
              />
            )}
          </>
        )}
      </SellerCenterShell>

      {/* Formulaire Simplifié 7 Sections (Création / Édition produit) */}
      {publisherOpen && (
        <ProductPublisherModal
          open={publisherOpen}
          onClose={() => {
            setPublisherOpen(false);
            setEditingProduct(null);
          }}
          editingProduct={editingProduct}
          shopName={scopedData.shopProfile?.shop_name || props.shopNameFallback || 'Ma Boutique'}
          marketplaceCategories={scopedData.marketplaceCategories || []}
          shopCategories={scopedData.shopCategories || []}
          activeStoreId="primary"
          isDark={isDark}
          onSaved={() => loadBootstrap(true)}
          notify={notify}
        />
      )}

      {/* Modale Rejoindre une boutique comme Collaborateur */}
      <SellerModal
        open={joinModalOpen}
        onClose={() => !joinLoading && setJoinModalOpen(false)}
        title="Rejoindre une boutique (Collaborateur)"
        isDark={isDark}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleJoinCollabSubmit} className="space-y-3 text-xs">
          <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/25 text-sky-400 text-[11px] leading-relaxed">
            Saisissez les <strong>informations du propriétaire de la boutique</strong> que vous souhaitez rejoindre ainsi que le <strong>code secret unique</strong> qu’il vous a remis. Votre compte StudyCloud actuellement connecté sera également vérifié automatiquement.
          </div>

          {joinError && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-400 font-bold text-[11px]">
              {joinError}
            </div>
          )}

          {joinSuccessMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 font-black text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{joinSuccessMsg}</span>
            </div>
          )}

          <div>
            <label className="block font-bold mb-1">Nom exact de la boutique à rejoindre *</label>
            <input
              required
              autoComplete="off"
              value={joinForm.shop_name}
              onChange={(e) => setJoinForm({ ...joinForm, shop_name: e.target.value })}
              placeholder="Ex: DKD"
              className={sellerInputClass(isDark)}
            />
          </div>
          <div>
            <label className="block font-bold mb-1">Email du propriétaire de la boutique *</label>
            <input
              required
              type="email"
              autoComplete="off"
              value={joinForm.owner_email}
              onChange={(e) => setJoinForm({ ...joinForm, owner_email: e.target.value })}
              placeholder="Email StudyCloud du vendeur qui vous invite"
              className={sellerInputClass(isDark)}
            />
          </div>
          <div>
            <label className="block font-bold mb-1">Nom d’utilisateur du propriétaire de la boutique *</label>
            <input
              required
              autoComplete="off"
              value={joinForm.owner_name}
              onChange={(e) => setJoinForm({ ...joinForm, owner_name: e.target.value })}
              placeholder="Nom d’utilisateur StudyCloud du vendeur"
              className={sellerInputClass(isDark)}
            />
          </div>
          <div>
            <label className="block font-bold mb-1">Code secret unique donné par le propriétaire *</label>
            <input
              required
              autoComplete="off"
              value={joinForm.secret_code}
              onChange={(e) => setJoinForm({ ...joinForm, secret_code: e.target.value.toUpperCase() })}
              placeholder="Ex: DKD-A7B9-K4M2-P8Q3"
              className={`${sellerInputClass(isDark)} font-mono tracking-wider uppercase`}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setJoinModalOpen(false)}
              className="px-3.5 py-2 rounded-xl border border-white/15 font-bold cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={joinLoading}
              className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-white font-black flex items-center gap-1.5 cursor-pointer"
            >
              {joinLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
              <span>{joinLoading ? 'Vérification...' : 'Rejoindre la boutique'}</span>
            </button>
          </div>
        </form>
      </SellerModal>

      {/* Assistant IA Boutique (interface Assistant Delmas + Mode Moyen Workers AI & Mode Puissant OpenRouter) */}
      <DkdAiAssistantDrawer
        open={aiOpen}
        onClose={() => {
          setAiOpen(false);
          setAiInitialQuestion(undefined);
        }}
        data={scopedData}
        isDark={isDark}
        initialQuestion={aiInitialQuestion}
        activeMenuLabel={SELLER_MENUS.find((m) => m.id === activeMenu)?.label}
      />
    </>
  );
};
