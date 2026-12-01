/**
 * DKD Seller Center — Orchestrateur Principal (16 Menus + 25 Outils Avancés)
 * Connecté en temps réel aux tables Cloudflare D1 & R2 de StudyCloud / DKD-Market.
 */
import React, { useState, useEffect, useCallback } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { SellerCenterShell } from './SellerCenterShell';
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
import { SellerCenterAPI } from '../../services/sellerCenterApi';
import { useBackHandler } from '../../services/backNavigation';
import type { SellerBootstrapData, SellerMenuId, SellerPeriodId, SellerProduct } from './types';

interface Props {
  onBack: () => void;
  shopNameFallback: string;
  shopCategoryFallback: string;
  shopPhoneFallback: string;
  shopWhatsappFallback: string;
  shopAvatarFallback: string;
  onRequestDeleteShop: () => void;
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
  const [activeMenu, setActiveMenu] = useState<SellerMenuId>('overview');
  const [subFilter, setSubFilter] = useState<string | undefined>(undefined);
  const [period, setPeriod] = useState<SellerPeriodId>('30d');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [activeStoreId, setActiveStoreId] = useState('primary');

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

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  const loadBootstrap = useCallback(
    async (silent = false) => {
      if (!silent) setIsRefreshing(true);
      try {
        const res = await SellerCenterAPI.getBootstrap(period, customStart, customEnd);
        if (res && res.success) {
          setData(res);
        }
      } catch (e: any) {
        console.warn('[DKD Seller Center] bootstrap fallback:', e?.message);
      } finally {
        setInitialLoading(false);
        setIsRefreshing(false);
      }
    },
    [period, customStart, customEnd]
  );

  useEffect(() => {
    loadBootstrap(false);
  }, [loadBootstrap]);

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
  useBackHandler(publisherOpen, () => setPublisherOpen(false), 'dkd-seller-publisher');
  useBackHandler(aiOpen, () => setAiOpen(false), 'dkd-seller-ai');
  useBackHandler(Boolean(inspectedProductId), () => setInspectedProductId(null), 'dkd-seller-product-analytics');
  useBackHandler(activeMenu !== 'overview', () => setActiveMenu('overview'), 'dkd-seller-menu');

  const handleNavigate = (menu: SellerMenuId, filter?: string) => {
    setSubFilter(filter);
    setInspectedProductId(null);
    setActiveMenu(menu);
  };

  const handleOpenPublisher = (prod?: SellerProduct | null) => {
    setEditingProduct(prod || null);
    setPublisherOpen(true);
  };

  const handleOpenAi = (question?: string) => {
    setAiInitialQuestion(question);
    setAiOpen(true);
  };

  // Filtrage multi-boutiques si le vendeur sélectionne une boutique secondaire
  const scopedData: SellerBootstrapData =
    activeStoreId === 'primary'
      ? data
      : {
          ...data,
          products: data.products.filter((p) => p.store_id === activeStoreId),
        };

  return (
    <>
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[260] px-4 py-2.5 rounded-2xl bg-[#10141f] border border-orange-500/40 text-white text-xs font-extrabold shadow-2xl flex items-center gap-2 animate-fadeIn max-w-[92vw]">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="truncate">{toast}</span>
        </div>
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
        onBack={props.onBack}
        onOpenPublisher={() => handleOpenPublisher(null)}
        onOpenAi={() => handleOpenAi()}
        onRefresh={() => loadBootstrap(false)}
        isRefreshing={isRefreshing}
        data={scopedData}
        activeStoreId={activeStoreId}
        onSelectStore={setActiveStoreId}
        onSelectSearchProduct={(pid) => {
          setActiveMenu('products');
          setInspectedProductId(pid);
        }}
      >
        {initialLoading ? (
          <div className="h-[60vh] flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-8 h-8 animate-spin text-orange-500" />
            <div className="text-xs font-bold opacity-75">Chargement de votre DKD Seller Center...</div>
          </div>
        ) : (
          <>
            {activeMenu === 'overview' && (
              <OverviewDashboardView
                data={scopedData}
                period={period}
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

            {(activeMenu === 'products' || activeMenu === 'catalog_variants') && (
              <ProductsCatalogView
                mode={activeMenu}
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

      {/* Formulaire Ultra-Complet 8 Sections (Création / Édition produit) */}
      {publisherOpen && (
        <ProductPublisherModal
          open={publisherOpen}
          onClose={() => {
            setPublisherOpen(false);
            setEditingProduct(null);
          }}
          editingProduct={editingProduct}
          shopName={scopedData.shopProfile?.shop_name || props.shopNameFallback || 'Ma Boutique'}
          activeStoreId={activeStoreId}
          isDark={isDark}
          onSaved={() => loadBootstrap(true)}
          notify={notify}
        />
      )}

      {/* DKD AI Business Assistant Drawer */}
      <DkdAiAssistantDrawer
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        data={scopedData}
        isDark={isDark}
        initialQuestion={aiInitialQuestion}
      />
    </>
  );
};
