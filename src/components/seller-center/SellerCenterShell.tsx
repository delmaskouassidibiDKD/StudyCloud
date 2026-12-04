/**
 * DKD Seller Center — Shell Principal, Sidebar Rétractable (16 Menus), Top Bar & Navigation Mobile Parfaite
 * (Pages 1–4, 44–45 du Cahier des Charges)
 */
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  LayoutGrid,
  ShoppingBag,
  Package,
  Layers,
  Warehouse,
  BarChart3,
  Megaphone,
  MessageSquare,
  Star,
  Wallet,
  Truck,
  Users,
  TicketPercent,
  Video,
  FileText,
  Settings,
  ArrowLeft,
  Menu,
  X,
  Search,
  Bell,
  Sun,
  Moon,
  Sparkles,
  PanelLeftClose,
  PanelLeftOpen,
  Store,
  Calendar,
  Plus,
  RefreshCw,
  Handshake,
  ChevronDown,
  Lock,
  CheckCircle2,
  UserPlus,
  BadgeCheck,
  ShieldAlert,
} from 'lucide-react';
import { ActionOverflowMenu } from './SellerUiPrimitives';
import { DelmasRobot } from '../DelmasRobot';
import { SELLER_CENTER_TITLE } from './types';
import type { CollabWorkspaceItem, SellerBootstrapData, SellerMenuId, SellerPeriodId } from './types';

export interface SellerMenuDefinition {
  id: SellerMenuId;
  label: string;
  group: string;
  icon: React.ReactNode;
}

export const SELLER_MENUS: SellerMenuDefinition[] = [
  { id: 'overview', label: "Vue d'ensemble", group: 'Pilotage', icon: <LayoutGrid className="w-4 h-4" /> },
  { id: 'orders', label: 'Commandes', group: 'Pilotage', icon: <ShoppingBag className="w-4 h-4" /> },
  { id: 'products', label: 'Mes produits', group: 'Catalogue', icon: <Package className="w-4 h-4" /> },
  { id: 'inventory', label: 'Inventaire & stocks', group: 'Catalogue', icon: <Warehouse className="w-4 h-4" /> },
  { id: 'statistics', label: 'Statistiques', group: 'Croissance', icon: <BarChart3 className="w-4 h-4" /> },
  { id: 'ads', label: 'Publicités & marketing', group: 'Croissance', icon: <Megaphone className="w-4 h-4" /> },
  { id: 'promotions', label: 'Promotions & coupons', group: 'Croissance', icon: <TicketPercent className="w-4 h-4" /> },
  { id: 'messages_crm', label: 'Messages & clients', group: 'Relation client', icon: <MessageSquare className="w-4 h-4" /> },
  { id: 'reviews', label: 'Avis & évaluations', group: 'Relation client', icon: <Star className="w-4 h-4" /> },
  { id: 'loyalty', label: 'Communauté & annonces', group: 'Relation client', icon: <Users className="w-4 h-4" /> },
  { id: 'videos_lives', label: 'Vidéos produits', group: 'Contenu', icon: <Video className="w-4 h-4" /> },
  { id: 'finances', label: 'Finances & portefeuille', group: 'Opérations', icon: <Wallet className="w-4 h-4" /> },
  { id: 'shipping_returns', label: 'Livraisons & retours', group: 'Opérations', icon: <Truck className="w-4 h-4" /> },
  { id: 'invoices_docs', label: 'Factures & documents', group: 'Administration', icon: <FileText className="w-4 h-4" /> },
  { id: 'settings', label: 'Paramètres boutique', group: 'Administration', icon: <Settings className="w-4 h-4" /> },
];

const PERIOD_OPTIONS: { id: SellerPeriodId; label: string }[] = [
  { id: 'today', label: "Aujourd'hui" },
  { id: 'yesterday', label: 'Hier' },
  { id: '7d', label: '7 derniers jours' },
  { id: '30d', label: '30 derniers jours' },
  { id: '3m', label: '3 derniers mois' },
  { id: '6m', label: '6 derniers mois' },
  { id: 'year', label: 'Cette année' },
  { id: 'custom', label: 'Période personnalisée' },
];

interface Props {
  activeMenu: SellerMenuId;
  onSelectMenu: (menu: SellerMenuId) => void;
  period: SellerPeriodId;
  onChangePeriod: (p: SellerPeriodId) => void;
  customStart: string;
  customEnd: string;
  onChangeCustomRange: (s: string, e: string) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  onBack: () => void;
  onOpenPublisher: () => void;
  onOpenAi: () => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  data: SellerBootstrapData;
  ownShop: CollabWorkspaceItem | null;
  collaborations: CollabWorkspaceItem[];
  activeShopId: string;
  isCollaboratorMode: boolean;
  allowedMenus: string[];
  onSwitchWorkspace: (shopId: string) => void;
  onOpenJoinCollabModal: () => void;
  onRequestCreateOwnShop?: () => void;
  onSelectSearchProduct: (productId: string) => void;
  children: React.ReactNode;
}

export const SellerCenterShell: React.FC<Props> = ({
  activeMenu,
  onSelectMenu,
  period,
  onChangePeriod,
  customStart,
  customEnd,
  onChangeCustomRange,
  isDark,
  onToggleTheme,
  onBack,
  onOpenPublisher,
  onOpenAi,
  onRefresh,
  isRefreshing,
  data,
  ownShop,
  collaborations,
  activeShopId,
  isCollaboratorMode,
  allowedMenus,
  onSwitchWorkspace,
  onOpenJoinCollabModal,
  onRequestCreateOwnShop,
  onSelectSearchProduct,
  children,
}) => {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [collabMenuOpen, setCollabMenuOpen] = useState(false);
  const collabMenuRef = useRef<HTMLDivElement>(null);
  const notifMenuRef = useRef<HTMLDivElement>(null);
  const mainScrollRef = useRef<HTMLElement>(null);

  useEffect(() => {
    try {
      mainScrollRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    } catch {
      if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
    }
  }, [activeMenu]);

  useEffect(() => {
    if (!collabMenuOpen && !notifOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (collabMenuOpen && collabMenuRef.current && !collabMenuRef.current.contains(target)) {
        setCollabMenuOpen(false);
      }
      if (notifOpen && notifMenuRef.current && !notifMenuRef.current.contains(target)) {
        setNotifOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCollabMenuOpen(false);
        setNotifOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [collabMenuOpen, notifOpen]);

  const safeOrders = Array.isArray(data.orders) ? data.orders : [];
  const safeProducts = Array.isArray(data.products) ? data.products : [];
  const safeReviews = Array.isArray(data.reviews) ? data.reviews : [];

  const pendingOrdersCount = safeOrders.filter((o) =>
    ['new', 'pending', 'to_confirm'].includes(o.status)
  ).length;
  const lowStockCount = safeProducts.filter((p) => p.stock_qty <= p.low_stock_threshold).length;
  const unansweredReviewsCount = safeReviews.filter((r) => !r.seller_reply).length;
  const unreadAdminMsgs = (data.adminMessages || []).filter((m) => !m.is_read).length;
  const totalNotifications =
    pendingOrdersCount + lowStockCount + (data.unreadMessages || 0) + unansweredReviewsCount + unreadAdminMsgs;

  const currentMenuMeta = SELLER_MENUS.find((m) => m.id === activeMenu) || SELLER_MENUS[0];
  const activeShopName = data.shopProfile?.shop_name || ownShop?.shop_name || 'Ma Boutique';
  const activeShopAvatar = data.shopProfile?.shop_avatar_url || ownShop?.shop_avatar_url || '';
  const isMenuLocked = (id: SellerMenuId) => isCollaboratorMode && !allowedMenus.includes(id);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { menus: [], products: [], orders: [] };
    return {
      menus: SELLER_MENUS.filter((m) => m.label.toLowerCase().includes(q)).slice(0, 4),
      products: safeProducts
        .filter((p) => (p.title || '').toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q))
        .slice(0, 4),
      orders: safeOrders
        .filter(
          (o) =>
            (o.order_ref || '').toLowerCase().includes(q) ||
            (o.buyer_name || '').toLowerCase().includes(q) ||
            (o.product_title || '').toLowerCase().includes(q)
        )
        .slice(0, 3),
    };
  }, [searchQuery, safeProducts, safeOrders]);

  const getBadge = (id: SellerMenuId) => {
    if (id === 'orders' && pendingOrdersCount > 0) return pendingOrdersCount;
    if (id === 'inventory' && lowStockCount > 0) return lowStockCount;
    if (id === 'messages_crm' && data.unreadMessages > 0) return data.unreadMessages;
    if (id === 'reviews' && unansweredReviewsCount > 0) return unansweredReviewsCount;
    return 0;
  };

  const renderSidebarNav = (isMobile = false) => {
    const groups = Array.from(new Set(SELLER_MENUS.map((m) => m.group)));
    return (
      <div className="flex flex-col h-full">
        {/* Brand Header */}
        <div
          className={`px-3.5 pb-3.5 ${
            isMobile ? 'pt-[max(0.875rem,env(safe-area-inset-top))]' : 'pt-3.5'
          } border-b flex items-center justify-between gap-2 shrink-0 ${
            isDark ? 'border-[#1d2333]' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white font-black text-xs flex items-center justify-center shadow-lg shadow-orange-500/30 shrink-0">
              DKD
            </div>
            {(!sidebarCollapsed || isMobile) && (
              <div className="min-w-0">
                <div className="text-xs font-black tracking-tight truncate">{SELLER_CENTER_TITLE}</div>
                <div className="text-[10px] text-orange-400 font-bold truncate">
                  {data.shopProfile?.shop_name || 'Espace Vendeur Pro'}
                </div>
              </div>
            )}
          </div>
          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="p-2 rounded-xl hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              className={`p-1.5 rounded-lg cursor-pointer transition ${
                isDark ? 'hover:bg-white/10 text-slate-400' : 'hover:bg-slate-100 text-slate-500'
              }`}
              title={sidebarCollapsed ? 'Déplier le menu' : 'Réduire le menu'}
            >
              {sidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
          )}
        </div>

        {/* Bouton rapide + Publier */}
        <div className="p-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (isMobile) setMobileMenuOpen(false);
              onOpenPublisher();
            }}
            className={`w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:brightness-110 text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-md shadow-orange-500/25 cursor-pointer transition active:scale-[0.98]`}
            title="Publier un produit"
          >
            <Plus className="w-4 h-4 shrink-0" />
            {(!sidebarCollapsed || isMobile) && <span className="truncate">Publier un produit</span>}
          </button>
        </div>

        {/* Liste des 16 menus groupés */}
        <nav className="flex-1 overflow-y-auto px-2.5 pb-4 space-y-3.5 custom-scrollbar">
          {groups.map((grp) => (
            <div key={grp} className="space-y-1">
              {(!sidebarCollapsed || isMobile) && (
                <div
                  className={`px-2.5 text-[9.5px] font-black uppercase tracking-wider ${
                    isDark ? 'text-slate-500' : 'text-slate-400'
                  }`}
                >
                  {grp}
                </div>
              )}
              {SELLER_MENUS.filter((m) => m.group === grp).map((m) => {
                const active = activeMenu === m.id;
                const badge = getBadge(m.id);
                const locked = isMenuLocked(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      onSelectMenu(m.id);
                      if (isMobile) setMobileMenuOpen(false);
                    }}
                    title={locked ? `${m.label} (Accès restreint)` : m.label}
                    className={`w-full flex items-center ${
                      sidebarCollapsed && !isMobile ? 'justify-center px-2' : 'justify-between px-2.5'
                    } py-2 rounded-xl text-xs font-bold transition cursor-pointer relative ${
                      locked
                        ? isDark
                          ? 'text-slate-500 hover:bg-white/5 border border-transparent opacity-70'
                          : 'text-slate-400 hover:bg-slate-100 border border-transparent opacity-75'
                        : active
                        ? 'bg-orange-500/15 text-orange-400 border border-orange-500/35 shadow-xs'
                        : isDark
                        ? 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`shrink-0 ${active && !locked ? 'text-orange-400' : 'opacity-75'}`}>{m.icon}</span>
                      {(!sidebarCollapsed || isMobile) && <span className="truncate">{m.label}</span>}
                    </div>
                    {locked && (!sidebarCollapsed || isMobile) ? (
                      <Lock className="w-3.5 h-3.5 text-amber-500/80 shrink-0" />
                    ) : (
                      <>
                        {badge > 0 && (!sidebarCollapsed || isMobile) && (
                          <span className="px-1.5 py-0.5 rounded-full bg-orange-500 text-white text-[9.5px] font-black shrink-0">
                            {badge}
                          </span>
                        )}
                        {badge > 0 && sidebarCollapsed && !isMobile && (
                          <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-orange-500" />
                        )}
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Pied de sidebar : Retour StudyCloud */}
        <div
          className={`p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t shrink-0 ${
            isDark ? 'border-[#1d2333]' : 'border-slate-200'
          }`}
        >
          <button
            type="button"
            onClick={onBack}
            className={`w-full py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition ${
              isDark
                ? 'bg-[#151a27] hover:bg-[#1c2336] border-[#252e44] text-slate-300'
                : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
            }`}
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            {(!sidebarCollapsed || isMobile) && <span>Retour StudyCloud</span>}
          </button>
        </div>
      </div>
    );
  };

  const shellNode = (
    <div
      className={`fixed inset-0 z-[100010] pointer-events-auto flex h-[100dvh] w-screen overflow-hidden transition-colors duration-200 ${
        isDark ? 'bg-[#0b0d13] text-slate-100' : 'bg-[#f4f6fb] text-slate-900'
      }`}
    >
      {/* Desktop Collapsible Sidebar (visible dès md >= 768px pour tous les écrans d'ordinateur portable) */}
      <div
        role="navigation"
        aria-label="Menus du tableau de bord vendeur"
        className={`hidden md:flex flex-col shrink-0 border-r transition-all duration-200 relative z-20 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        } ${isDark ? 'bg-[#0f121b] border-[#1d2333]' : 'bg-white border-slate-200'}`}
      >
        {renderSidebarNav(false)}
      </div>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-[100025] md:hidden bg-black/65 backdrop-blur-xs flex pointer-events-auto"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-[285px] max-w-[85vw] h-full border-r shadow-2xl ${
              isDark ? 'bg-[#0f121b] border-[#1d2333]' : 'bg-white border-slate-200'
            }`}
          >
            {renderSidebarNav(true)}
          </div>
        </div>
      )}

      {/* Zone Centrale (Top Bar + Contenu) */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Bar */}
        <div
          role="banner"
          className={`px-3 sm:px-5 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5 border-b flex items-center justify-between gap-2 shrink-0 relative z-30 ${
            isDark ? 'bg-[#0f121b]/95 border-[#1d2333]' : 'bg-white/95 border-slate-200'
          }`}
        >
          {/* Gauche : Hamburger mobile + Retour rapide + Titre */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className={`md:hidden p-2 rounded-xl border cursor-pointer shrink-0 ${
                isDark ? 'bg-[#171c2b] border-[#252e44] text-slate-200' : 'bg-slate-100 border-slate-200 text-slate-800'
              }`}
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-orange-400 hidden sm:inline">{currentMenuMeta.icon}</span>
                <h1 className="text-xs sm:text-sm font-black truncate">{currentMenuMeta.label}</h1>
              </div>
              <div className={`text-[10px] truncate md:hidden ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                {data.shopProfile?.shop_name || SELLER_CENTER_TITLE}
              </div>
            </div>
          </div>

          {/* Centre Desktop : Recherche globale */}
          <div className="hidden md:block relative flex-1 max-w-md mx-2">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher un produit, SKU, commande, menu..."
              className={`w-full rounded-xl border pl-8 pr-3 py-1.5 text-xs outline-none transition ${
                isDark
                  ? 'bg-[#141927] border-[#232b40] text-white placeholder:text-slate-500 focus:border-orange-500'
                  : 'bg-slate-100 border-slate-200 text-slate-900 placeholder:text-slate-400 focus:border-orange-500'
              }`}
            />
            {searchQuery.trim().length > 0 && (
              <div
                className={`absolute left-0 right-0 mt-1.5 rounded-2xl border shadow-2xl p-2 z-50 space-y-2 ${
                  isDark ? 'bg-[#131724] border-[#262f45]' : 'bg-white border-slate-200'
                }`}
              >
                {searchResults.menus.length === 0 &&
                searchResults.products.length === 0 &&
                searchResults.orders.length === 0 ? (
                  <div className="text-xs text-slate-400 p-2 text-center">Aucun résultat pour « {searchQuery} »</div>
                ) : (
                  <>
                    {searchResults.menus.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          onSelectMenu(m.id);
                          setSearchQuery('');
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg hover:bg-orange-500/15 text-left text-xs font-bold flex items-center gap-2 cursor-pointer"
                      >
                        <span className="text-orange-400">{m.icon}</span>
                        <span>Menu : {m.label}</span>
                      </button>
                    ))}
                    {searchResults.products.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          onSelectSearchProduct(p.id);
                          setSearchQuery('');
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg hover:bg-orange-500/15 text-left text-xs flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="font-semibold truncate">{p.title}</span>
                        <span className="text-[10px] font-mono text-orange-400 shrink-0">{p.sku}</span>
                      </button>
                    ))}
                    {searchResults.orders.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => {
                          onSelectMenu('orders');
                          setSearchQuery('');
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg hover:bg-orange-500/15 text-left text-xs flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="font-semibold truncate">Commande #{o.order_ref} • {o.buyer_name || 'Client'}</span>
                        <span className="text-[10px] text-emerald-400 shrink-0">{o.status}</span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Droite : Collaboration (Sélecteur d'espace) + Contrôles Desktop + Overflow Mobile propre */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Bouton Collaboration & Sélecteur Boutique (Ma boutique <-> Boutiques en collaboration) */}
            <div className="relative" ref={collabMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setCollabMenuOpen((v) => !v);
                  setNotifOpen(false);
                }}
                className={`flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-1.5 rounded-xl border text-[11px] font-extrabold cursor-pointer transition ${
                  isCollaboratorMode
                    ? 'bg-sky-500/15 border-sky-500/45 text-sky-400 hover:bg-sky-500/25'
                    : isDark
                    ? 'bg-[#141927] border-[#252e44] text-slate-100 hover:border-orange-500/50'
                    : 'bg-slate-100 border-slate-200 text-slate-800 hover:border-orange-400'
                }`}
                title="Collaboration & Changement d'espace boutique"
              >
                <div className="w-5 h-5 rounded-lg overflow-hidden bg-orange-500/20 text-orange-400 font-black text-[9px] flex items-center justify-center shrink-0">
                  {activeShopAvatar ? (
                    <img src={activeShopAvatar} alt="" className="w-full h-full object-cover" />
                  ) : isCollaboratorMode ? (
                    <Handshake className="w-3.5 h-3.5 text-sky-400" />
                  ) : (
                    <Store className="w-3.5 h-3.5 text-orange-400" />
                  )}
                </div>
                <div className="flex flex-col items-start leading-tight max-w-[76px] sm:max-w-[165px]">
                  <span className="truncate w-full text-left">{activeShopName}</span>
                  <span
                    className={`text-[8.5px] sm:text-[9px] font-black uppercase tracking-wider truncate w-full text-left ${
                      isCollaboratorMode ? 'text-sky-400' : 'text-emerald-400'
                    }`}
                  >
                    {isCollaboratorMode ? 'Collab' : 'Ma boutique'}
                  </span>
                </div>
                <ChevronDown className={`w-3 h-3 sm:w-3.5 sm:h-3.5 opacity-70 transition-transform shrink-0 ${collabMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              {collabMenuOpen && (
                <div
                  className={`fixed left-2.5 right-2.5 top-[calc(3.85rem+env(safe-area-inset-top))] w-auto max-h-[calc(var(--sc-vv-h,100dvh)-5rem)] overflow-y-auto sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80 sm:max-w-[90vw] sm:max-h-[75vh] rounded-2xl border shadow-2xl p-2.5 z-[100045] space-y-2.5 animate-fadeIn ${
                    isDark ? 'bg-[#121622] border-[#262f45] text-slate-100' : 'bg-white border-slate-200 text-slate-900'
                  }`}
                >
                    {/* En haut du menu : Rejoindre une boutique comme collaborateur */}
                    <button
                      type="button"
                      onClick={() => {
                        setCollabMenuOpen(false);
                        onOpenJoinCollabModal();
                      }}
                      className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:brightness-110 text-white text-xs font-black flex items-center justify-center gap-2 shadow-md shadow-orange-500/20 cursor-pointer transition"
                    >
                      <UserPlus className="w-4 h-4 shrink-0" />
                      <span>Rejoindre une boutique (Collaborateur)</span>
                    </button>

                    {/* Ma propre boutique */}
                    <div className="space-y-1">
                      <div className="px-2 text-[9.5px] font-black uppercase tracking-wider opacity-55">
                        Ma propre boutique
                      </div>
                      {ownShop ? (
                        <button
                          type="button"
                          onClick={() => {
                            setCollabMenuOpen(false);
                            onSwitchWorkspace(ownShop.shop_id);
                          }}
                          className={`w-full p-2 rounded-xl border flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                            !isCollaboratorMode
                              ? 'bg-orange-500/15 border-orange-500/45'
                              : isDark
                              ? 'bg-white/5 border-white/10 hover:bg-white/10'
                              : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-xl bg-orange-500/20 text-orange-400 font-black text-xs flex items-center justify-center overflow-hidden shrink-0">
                              {ownShop.shop_avatar_url ? (
                                <img src={ownShop.shop_avatar_url} alt="" className="w-full h-full object-cover" />
                              ) : (
                                (ownShop.shop_name || 'MB').slice(0, 2).toUpperCase()
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-black truncate flex items-center gap-1">
                                <span>{ownShop.shop_name}</span>
                                {Number(ownShop.is_verified || 0) === 1 && (
                                  <BadgeCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                                )}
                              </div>
                              <div className="text-[10px] opacity-65 truncate">Propriétaire • Ma boutique</div>
                            </div>
                          </div>
                          {!isCollaboratorMode && (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[9.5px] font-black shrink-0 flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> Connecté
                            </span>
                          )}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setCollabMenuOpen(false);
                            onRequestCreateOwnShop?.();
                          }}
                          className={`w-full p-2.5 rounded-xl border border-dashed text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                            isDark ? 'border-white/15 hover:bg-white/5 text-slate-300' : 'border-slate-300 hover:bg-slate-50 text-slate-600'
                          }`}
                        >
                          <Plus className="w-3.5 h-3.5 text-orange-400" />
                          <span>Créer ma propre boutique</span>
                        </button>
                      )}
                    </div>

                    {/* Liste des boutiques où je suis collaborateur */}
                    <div className="space-y-1">
                      <div className="px-2 text-[9.5px] font-black uppercase tracking-wider opacity-55 flex items-center justify-between">
                        <span>Boutiques en collaboration</span>
                        <span>{collaborations.length}</span>
                      </div>
                      {collaborations.length === 0 ? (
                        <div className="p-3 rounded-xl bg-white/5 text-[11px] opacity-65 text-center">
                          Aucune boutique rejointe. Cliquez sur « Rejoindre une boutique » avec votre code secret.
                        </div>
                      ) : (
                        <div className="space-y-1.5 max-h-56 overflow-y-auto">
                          {collaborations.map((col) => {
                            const isActive = isCollaboratorMode && activeShopId === col.shop_id;
                            const isBlocked = col.status === 'blocked';
                            return (
                              <button
                                key={col.shop_id}
                                type="button"
                                onClick={() => {
                                  setCollabMenuOpen(false);
                                  onSwitchWorkspace(col.shop_id);
                                }}
                                className={`w-full p-2 rounded-xl border flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                                  isActive
                                    ? 'bg-sky-500/15 border-sky-500/45'
                                    : isDark
                                    ? 'bg-white/5 border-white/10 hover:bg-white/10'
                                    : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-9 h-9 rounded-xl bg-sky-500/20 text-sky-400 font-black text-xs flex items-center justify-center overflow-hidden shrink-0">
                                    {col.shop_avatar_url ? (
                                      <img src={col.shop_avatar_url} alt="" className="w-full h-full object-cover" />
                                    ) : (
                                      (col.shop_name || 'BT').slice(0, 2).toUpperCase()
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="text-xs font-black truncate">{col.shop_name}</div>
                                    <div className="text-[10px] opacity-65 truncate">
                                      {col.role || 'Collaborateur'} • {(col.permissions || []).length} accès
                                    </div>
                                  </div>
                                </div>
                                {isBlocked ? (
                                  <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 text-[9.5px] font-black shrink-0">
                                    Bloqué
                                  </span>
                                ) : isActive ? (
                                  <span className="px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-400 text-[9.5px] font-black shrink-0 flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3" /> Actif
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-bold text-orange-400 shrink-0">Ouvrir →</span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
              )}
            </div>

            {/* Sélecteur de période (Desktop/Tablette) */}
            <div className="hidden sm:flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={period}
                onChange={(e) => onChangePeriod(e.target.value as SellerPeriodId)}
                className={`rounded-xl border px-2 py-1.5 text-[11px] font-bold outline-none cursor-pointer ${
                  isDark ? 'bg-[#141927] border-[#252e44] text-slate-200' : 'bg-slate-100 border-slate-200 text-slate-800'
                }`}
              >
                {PERIOD_OPTIONS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Recherche mobile rapide */}
            <button
              type="button"
              onClick={() => setMobileSearchOpen((v) => !v)}
              className={`md:hidden p-2 rounded-xl border cursor-pointer ${
                isDark ? 'bg-[#171c2b] border-[#252e44] text-slate-200' : 'bg-slate-100 border-slate-200 text-slate-700'
              }`}
              aria-label="Rechercher"
            >
              <Search className="w-4 h-4" />
            </button>

            {/* Cloche Notifications */}
            <div className="relative" ref={notifMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setCollabMenuOpen(false);
                }}
                className={`p-2 rounded-xl border relative cursor-pointer ${
                  isDark ? 'bg-[#171c2b] border-[#252e44] text-slate-200' : 'bg-slate-100 border-slate-200 text-slate-700'
                }`}
                title="Notifications vendeur"
              >
                <Bell className="w-4 h-4" />
                {totalNotifications > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-orange-500 text-white text-[9px] font-black flex items-center justify-center">
                    {totalNotifications > 99 ? '99+' : totalNotifications}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div
                  className={`fixed left-2.5 right-2.5 top-[calc(3.85rem+env(safe-area-inset-top))] w-auto max-h-[calc(var(--sc-vv-h,100dvh)-5rem)] overflow-y-auto sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-1.5 sm:w-72 sm:max-w-[88vw] sm:max-h-[72vh] rounded-2xl border shadow-2xl p-3 z-[100045] space-y-2 ${
                    isDark ? 'bg-[#131724] border-[#262f45]' : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-black">
                    <span>Centre de notifications</span>
                    <button type="button" onClick={() => setNotifOpen(false)} className="text-slate-400 cursor-pointer">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {pendingOrdersCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          onSelectMenu('orders');
                        }}
                        className="w-full p-2 rounded-xl bg-orange-500/10 border border-orange-500/25 text-left cursor-pointer"
                      >
                        <div className="font-bold text-orange-400">{pendingOrdersCount} nouvelle(s) commande(s)</div>
                        <div className="text-[10.5px] opacity-75">Cliquez pour confirmer et préparer</div>
                      </button>
                    )}
                    {lowStockCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          onSelectMenu('inventory');
                        }}
                        className="w-full p-2 rounded-xl bg-rose-500/10 border border-rose-500/25 text-left cursor-pointer"
                      >
                        <div className="font-bold text-rose-400">{lowStockCount} alerte(s) de stock faible/rupture</div>
                        <div className="text-[10.5px] opacity-75">Ouvrir Inventaire & stocks</div>
                      </button>
                    )}
                    {data.unreadMessages > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          onSelectMenu('messages_crm');
                        }}
                        className="w-full p-2 rounded-xl bg-sky-500/10 border border-sky-500/25 text-left cursor-pointer"
                      >
                        <div className="font-bold text-sky-400">{data.unreadMessages} message(s) client non lus</div>
                        <div className="text-[10.5px] opacity-75">Ouvrir la messagerie vendeur</div>
                      </button>
                    )}
                    {unreadAdminMsgs > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          onSelectMenu('settings');
                        }}
                        className="w-full p-2 rounded-xl bg-violet-500/10 border border-violet-500/25 text-left cursor-pointer"
                      >
                        <div className="font-bold text-violet-400 flex items-center gap-1.5">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>{unreadAdminMsgs} message(s) de l’Administration</span>
                        </div>
                        <div className="text-[10.5px] opacity-75">Voir dans Paramètres → Sécurité & Vérification</div>
                      </button>
                    )}
                    {totalNotifications === 0 && (
                      <div className="text-center py-4 text-slate-400 text-[11px]">Aucune nouvelle alerte.</div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Bouton Assistant IA (style Assistant Delmas — visible PC & Mobile) */}
            <button
              type="button"
              onClick={onOpenAi}
              className="inline-flex items-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-xl bg-gradient-to-r from-blue-600/20 via-orange-500/15 to-amber-500/20 border border-blue-500/40 text-blue-300 hover:border-orange-400/60 hover:text-white text-xs font-extrabold cursor-pointer transition active:scale-95 shrink-0"
              title="Ouvrir l'Assistant IA Boutique (Mode Moyen & Mode Puissant)"
            >
              <DelmasRobot size={18} variant="blue" />
              <span className="hidden sm:inline">Assistant IA</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              className={`hidden sm:flex p-2 rounded-xl border cursor-pointer ${
                isDark ? 'bg-[#171c2b] border-[#252e44] text-amber-300' : 'bg-slate-100 border-slate-200 text-slate-700'
              }`}
              title={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onRefresh}
              className={`hidden md:flex p-2 rounded-xl border cursor-pointer ${
                isDark ? 'bg-[#171c2b] border-[#252e44] text-slate-300' : 'bg-slate-100 border-slate-200 text-slate-700'
              }`}
              title="Actualiser"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-orange-400' : ''}`} />
            </button>

            {/* Mobile ⋯ Menu trois points (regroupe toutes les actions secondaires proprement sur téléphone !) */}
            <div className="sm:hidden">
              <ActionOverflowMenu
                isDark={isDark}
                actions={[
                  { label: 'Publier un produit', icon: <Plus className="w-4 h-4 text-orange-400" />, onClick: onOpenPublisher },
                  { label: 'Assistant IA Boutique', icon: <DelmasRobot size={16} variant="blue" />, onClick: onOpenAi },
                  {
                    label: isDark ? 'Mode clair' : 'Mode sombre',
                    icon: isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />,
                    onClick: onToggleTheme,
                  },
                  { label: 'Actualiser les données', icon: <RefreshCw className="w-4 h-4" />, onClick: onRefresh },
                  { label: 'Paramètres boutique', icon: <Settings className="w-4 h-4" />, onClick: () => onSelectMenu('settings') },
                  { label: 'Retour StudyCloud', icon: <ArrowLeft className="w-4 h-4" />, onClick: onBack },
                ]}
              />
            </div>
          </div>
        </div>

        {/* Barre de recherche / Période personnalisée mobile & desktop */}
        {(mobileSearchOpen || period === 'custom') && (
          <div
            className={`px-3 sm:px-5 py-2 border-b flex flex-wrap items-center gap-2 ${
              isDark ? 'bg-[#0d1018] border-[#1d2333]' : 'bg-slate-50 border-slate-200'
            }`}
          >
            {mobileSearchOpen && (
              <div className="flex items-center gap-2 w-full sm:w-auto flex-1">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher produit, SKU, commande..."
                  className={`flex-1 rounded-xl border px-3 py-1.5 text-xs outline-none ${
                    isDark ? 'bg-[#151a27] border-[#252e44] text-white' : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
                <select
                  value={period}
                  onChange={(e) => onChangePeriod(e.target.value as SellerPeriodId)}
                  className={`rounded-xl border px-2 py-1.5 text-[11px] font-bold ${
                    isDark ? 'bg-[#151a27] border-[#252e44] text-white' : 'bg-white border-slate-300 text-slate-900'
                  }`}
                >
                  {PERIOD_OPTIONS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {period === 'custom' && (
              <div className="flex items-center gap-2 text-xs">
                <span className="font-bold text-orange-400">Du</span>
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => onChangeCustomRange(e.target.value, customEnd)}
                  className={`rounded-lg border px-2 py-1 text-xs ${
                    isDark ? 'bg-[#151a27] border-[#252e44] text-white' : 'bg-white border-slate-300'
                  }`}
                />
                <span className="font-bold text-orange-400">au</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => onChangeCustomRange(customStart, e.target.value)}
                  className={`rounded-lg border px-2 py-1 text-xs ${
                    isDark ? 'bg-[#151a27] border-[#252e44] text-white' : 'bg-white border-slate-300'
                  }`}
                />
              </div>
            )}
          </div>
        )}

        {/* Contenu Principal Défilable */}
        <main
          ref={mainScrollRef}
          className="flex-1 overflow-y-auto overscroll-contain p-3 sm:p-5 lg:p-6"
          style={{
            WebkitOverflowScrolling: 'touch',
            paddingBottom: 'calc(6rem + var(--sc-kb-h, 0px))',
          }}
        >
          <div className="max-w-[1440px] mx-auto">{children}</div>
        </main>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(shellNode, document.body);
  }
  return shellNode;
};
