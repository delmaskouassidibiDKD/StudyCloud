/**
 * Assistant IA Vendeur — Interface identique à l'Assistant Delmas (Menu Moyenne)
 * - Connecté aux 2 modèles IA : Mode Moyen (Workers AI) & Mode Puissant (OpenRouter)
 * - Relié strictement aux Crédits IA StudyCloud (zéro contournement local gratuit)
 * - Vision réelle à l'intérieur des PDF (pages scannées, images, factures, catalogues) + Images + Excel + Word + Audio
 * - Historique des discussions & Dossier des fichiers persistés en base de données
 */
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Clock,
  Plus,
  ChevronDown,
  Globe,
  Check,
  X,
  Search,
  FileText,
  Send,
  FolderOpen,
  Trash2,
  Pin,
  MessageSquare,
  Copy,
  ThumbsUp,
  ThumbsDown,
  Loader2,
  Square,
  Store,
  Image as ImageIcon,
  Volume2,
  Coins,
  Zap,
  ArrowRight,
  AlertCircle,
  TrendingUp,
  Package,
  FileCheck2,
  Receipt,
} from 'lucide-react';
import { DelmasRobot } from '../DelmasRobot';
import { MathText } from '../MathText';
import { AiModelPowerSelector } from '../AiModelPowerSelector';
import { PowerModePaidCreditsModal } from './PowerModePaidCreditsModal';
import {
  fetchAppAiModels,
  getStarredDefaultModel,
  loadSavedAppAiSelection,
  resolveInitialAppAiSelection,
  saveAppAiSelection,
  type AiPowerLevel,
  type AppAiModelOption,
} from '../../services/appAiModelsService';
import {
  sendChatMessageToAi,
  getActiveTokensPerCredit,
  formatConsumedCreditsDisplay,
  getAiBillingConfig,
  getUserAiCreditsLive,
  getOpenRouterPublicStatus,
  getGeminiApiKey,
  type OpenRouterPublicStatus,
} from '../../services/api';
import {
  extractDocumentDetails,
  resolveImageBase64,
  blobToBase64,
  isPlaceholderExtractedText,
} from '../../services/documentTextExtractor';
import { extractVideoKeyframesFast } from '../../utils/assistantMultimodalExtractor';
import {
  SellerCenterAPI,
  formatFcfa,
  uploadSellerFileToR2,
} from '../../services/sellerCenterApi';
import {
  DELMAS_UPLOAD_LIMITS,
  SUPPORTED_DELMAS_LANGUAGES,
  validateDelmasFileSelection,
} from '../../utils/teacherDelmasActionEngine';
import { buildAiIdentityInstruction, resolveAssistantDisplayName } from '../../utils/aiIdentity';
import type { SellerBootstrapData } from './types';

interface Props {
  open: boolean;
  onClose: () => void;
  data: SellerBootstrapData;
  isDark: boolean;
  initialQuestion?: string;
  activeMenuLabel?: string;
}

interface SellerAiConversationSummary {
  id: string;
  title: string;
  language: string;
  isPinned: boolean;
  lastMessagePreview: string;
  messageCount: number;
  createdAt: number;
  updatedAt: number;
}

interface SellerAiFileRecord {
  id: string;
  conversationId: string;
  fileName: string;
  fileType: string;
  mimeType: string;
  sizeBytes?: number;
  r2Key?: string;
  url?: string;
  previewDataUrl?: string;
  extractedText?: string;
  createdAt: number;
  imageBase64?: string;
  audioBase64?: string;
  documentBase64?: string;
  documentImages?: Array<{ base64: string; mimeType: string; name?: string }>;
}

interface SellerAiUiMessage {
  id: string;
  sender: 'user' | 'ai';
  content: string;
  attachments?: Array<{
    id: string;
    fileName: string;
    fileType: string;
    mimeType: string;
    sizeBytes?: number;
    url?: string;
    previewDataUrl?: string;
  }>;
  reaction?: 'like' | 'dislike' | null;
  tokens?: number;
  credits?: number;
  credits_deducted?: number;
  modelUsed?: string;
  isError?: boolean;
  truncated?: boolean;
  createdAt: number;
}

function formatFileSizeShort(bytes?: number): string {
  const b = Number(bytes) || 0;
  if (b <= 0) return '';
  if (b < 1024) return `${b} o`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} Ko`;
  return `${(b / (1024 * 1024)).toFixed(2)} Mo`;
}

function createSmallImagePreviewDataUrl(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        resolve(undefined);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 220;
          const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round(img.width * ratio));
          const h = Math.max(1, Math.round(img.height * ratio));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(undefined);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/webp', 0.72));
        } catch {
          resolve(undefined);
        }
      };
      img.onerror = () => resolve(undefined);
      img.src = reader.result;
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

function createVisionReadyImageDataUrl(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        resolve(undefined);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const maxDim = 1360;
          const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round(img.width * ratio));
          const h = Math.max(1, Math.round(img.height * ratio));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(undefined);
            return;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          let quality = 0.84;
          let out = canvas.toDataURL('image/jpeg', quality);
          while (out.length > 820_000 && quality > 0.45) {
            quality -= 0.1;
            out = canvas.toDataURL('image/jpeg', quality);
          }
          resolve(out);
        } catch {
          resolve(undefined);
        }
      };
      img.onerror = () => resolve(undefined);
      img.src = reader.result;
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

function genId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export const DkdAiAssistantDrawer: React.FC<Props> = ({
  open,
  onClose,
  data,
  initialQuestion,
  activeMenuLabel,
}) => {
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const [drawerWidth, setDrawerWidth] = useState<number>(470);
  const [isResizing, setIsResizing] = useState(false);
  const [keyboardOffset, setKeyboardOffset] = useState<number>(0);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState<boolean>(false);

  // Discussions & fichiers persistés en base
  const [conversations, setConversations] = useState<SellerAiConversationSummary[]>([]);
  const [isLoadingConversations, setIsLoadingConversations] = useState(false);
  const [isHistoryDrawerOpen, setIsHistoryDrawerOpen] = useState(false);
  const [historySearchQuery, setHistorySearchQuery] = useState('');

  const [currentConversationId, setCurrentConversationId] = useState<string>(() => genId('sai_conv'));
  const [currentConversationTitle, setCurrentConversationTitle] = useState<string>('Nouvelle discussion');
  const [messages, setMessages] = useState<SellerAiUiMessage[]>([]);
  const [conversationFiles, setConversationFiles] = useState<SellerAiFileRecord[]>([]);
  const [pendingAttachments, setPendingAttachments] = useState<SellerAiFileRecord[]>([]);
  const [isFilesFolderOpen, setIsFilesFolderOpen] = useState(false);
  const [isImportingFiles, setIsImportingFiles] = useState(false);
  const [fileUploadWarning, setFileUploadWarning] = useState<string | null>(null);

  // Langue & Modes IA (Moyen = Workers AI, Puissant = OpenRouter)
  const [chatLanguage, setChatLanguage] = useState<string>(() => {
    try {
      return localStorage.getItem('studycloud_seller_ai_lang') || 'fr';
    } catch {
      return 'fr';
    }
  });
  const [isMainLangMenuOpen, setIsMainLangMenuOpen] = useState(false);
  const [sellerAppModels, setSellerAppModels] = useState<AppAiModelOption[]>([]);
  const [selectedSellerModelId, setSelectedSellerModelId] = useState<string>(
    () => loadSavedAppAiSelection('seller-center').modelId || ''
  );
  const [sellerPowerLevel, setSellerPowerLevel] = useState<AiPowerLevel>(
    () => loadSavedAppAiSelection('seller-center').powerLevel
  );
  const [powerModeStatus, setPowerModeStatus] = useState<OpenRouterPublicStatus>({
    powerModeEnabled: true,
    isBudgetAvailable: true,
    activeModelId: 'google/gemini-4-neon',
    activeModelName: 'Mode Puissant',
    maxImagesPerCall: 8,
    minUserCreditsRequired: 0.5,
  });
  const [powerModeNotice, setPowerModeNotice] = useState<string | null>(null);

  // Crédits IA en direct (stricts)
  const [tokensPerCredit, setTokensPerCredit] = useState<number>(() => getActiveTokensPerCredit());
  const [totalCredits, setTotalCredits] = useState<number | null>(null);
  const [purchasedCredits, setPurchasedCredits] = useState<number | null>(null);
  const [giftCredits, setGiftCredits] = useState<number | null>(null);
  const purchasedCreditsRef = useRef<number | null>(null);
  const [isCreditInsufficient, setIsCreditInsufficient] = useState(false);
  const [showPaidCreditsModal, setShowPaidCreditsModal] = useState(false);

  const activeSellerModel = useMemo(
    () =>
      sellerAppModels.find((m) => m.id === selectedSellerModelId || m.model_id === selectedSellerModelId) ||
      sellerAppModels.find((m) => m.is_default === 1) ||
      sellerAppModels[0] ||
      null,
    [sellerAppModels, selectedSellerModelId]
  );

  // Saisie & état d'envoi
  const [inputValue, setInputValue] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [thinkingLabel, setThinkingLabel] = useState('Analyse de votre boutique...');
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [openCreditsMsgIds, setOpenCreditsMsgIds] = useState<Set<string>>(() => new Set());

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const mainLangMenuRef = useRef<HTMLDivElement>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const lastConsumedInitialQRef = useRef<string>('');

  const shopName = data.shopProfile?.shop_name || 'Ma Boutique';
  const currentChatLangObj =
    SUPPORTED_DELMAS_LANGUAGES.find((l) => l.code === chatLanguage) || SUPPORTED_DELMAS_LANGUAGES[0];

  const resolveActiveUserId = useCallback((): string | undefined => {
    if (typeof window === 'undefined') return undefined;
    try {
      const uid = localStorage.getItem('unifolder_user_id') || localStorage.getItem('studycloud_user_id') || '';
      return uid && uid !== 'default-user' ? uid : undefined;
    } catch {
      return undefined;
    }
  }, []);

  // Viewport mobile / desktop
  useEffect(() => {
    const onResize = () => setIsMobileViewport(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Gestion exacte du clavier virtuel mobile (identique à Assistant Delmas / Menu Moyenne)
  useEffect(() => {
    if (!open || typeof window === 'undefined') {
      setKeyboardOffset(0);
      setIsKeyboardOpen(false);
      return;
    }

    const handleScrollLock = () => {
      if (window.scrollY !== 0) window.scrollTo(0, 0);
      if (document.body.scrollTop !== 0) document.body.scrollTop = 0;
      if (document.documentElement.scrollTop !== 0) document.documentElement.scrollTop = 0;
    };

    const readKeyboardHeight = (): number => {
      let vkH = 0;
      if ('virtualKeyboard' in navigator) {
        try {
          vkH = Math.round((navigator as any).virtualKeyboard?.boundingRect?.height || 0);
        } catch {}
      }
      let vvDiff = 0;
      if (window.visualViewport) {
        const layoutH = window.innerHeight;
        const visualH = window.visualViewport.height;
        const offsetTop = window.visualViewport.offsetTop || 0;
        vvDiff = Math.max(0, Math.round(layoutH - visualH - offsetTop));
      }
      return Math.max(vkH, vvDiff);
    };

    const updateKeyboardMetrics = () => {
      const h = readKeyboardHeight();
      if (h > 60) {
        setKeyboardOffset(h);
        setIsKeyboardOpen(true);
      } else {
        setKeyboardOffset(0);
        setIsKeyboardOpen(false);
      }
      handleScrollLock();
    };

    const onVirtualKeyboardGeometry = (e: any) => {
      const h = Math.round(e?.target?.boundingRect?.height || readKeyboardHeight());
      if (h > 60) {
        setKeyboardOffset(h);
        setIsKeyboardOpen(true);
      } else {
        setKeyboardOffset(0);
        setIsKeyboardOpen(false);
      }
      handleScrollLock();
    };

    if ('virtualKeyboard' in navigator) {
      try {
        (navigator as any).virtualKeyboard.overlaysContent = true;
        (navigator as any).virtualKeyboard.addEventListener('geometrychange', onVirtualKeyboardGeometry);
      } catch {}
    }

    updateKeyboardMetrics();
    window.addEventListener('scroll', handleScrollLock, { passive: true });
    window.visualViewport?.addEventListener('resize', updateKeyboardMetrics);
    window.visualViewport?.addEventListener('scroll', updateKeyboardMetrics);

    return () => {
      window.removeEventListener('scroll', handleScrollLock);
      window.visualViewport?.removeEventListener('resize', updateKeyboardMetrics);
      window.visualViewport?.removeEventListener('scroll', updateKeyboardMetrics);
      if ('virtualKeyboard' in navigator) {
        try {
          (navigator as any).virtualKeyboard.removeEventListener('geometrychange', onVirtualKeyboardGeometry);
        } catch {}
      }
    };
  }, [open]);

  // Synchroniser initialQuestion à l'ouverture
  useEffect(() => {
    if (!open) {
      lastConsumedInitialQRef.current = '';
      return;
    }
    const q = String(initialQuestion || '').trim();
    if (q && q !== lastConsumedInitialQRef.current) {
      lastConsumedInitialQRef.current = q;
      setInputValue(q);
      setTimeout(() => textareaRef.current?.focus(), 120);
    }
  }, [open, initialQuestion]);

  // Charger le statut OpenRouter (Mode Puissant), le solde Crédits IA et l'historique à l'ouverture
  const refreshCreditsAndStatus = useCallback(async () => {
    getAiBillingConfig()
      .then((cfg) => {
        if (cfg?.config?.tokens_per_credit) setTokensPerCredit(Number(cfg.config.tokens_per_credit));
      })
      .catch(() => {});

    getOpenRouterPublicStatus()
      .then((st) => {
        setPowerModeStatus(st);
      })
      .catch(() => {});

    const uid = resolveActiveUserId();
    let paidLive = 0;
    if (!uid) {
      setTotalCredits(0);
      setPurchasedCredits(0);
      purchasedCreditsRef.current = 0;
    } else {
      try {
        const res = await getUserAiCreditsLive(uid);
        if (res?.success && res.credits) {
          const bal = Number(res.credits.balance ?? (res.credits as any).credits_balance ?? 0);
          paidLive = Math.max(0, Number(res.credits.purchased_remaining ?? 0));
          const gift =
            typeof res.credits.gift_remaining === 'number'
              ? Math.max(0, res.credits.gift_remaining)
              : Math.max(0, +(bal - paidLive).toFixed(2));
          setTotalCredits(bal);
          setPurchasedCredits(paidLive);
          purchasedCreditsRef.current = paidLive;
          setGiftCredits(gift);
          setIsCreditInsufficient(bal <= 0);
        }
      } catch {}
    }

    fetchAppAiModels('seller-center', { force: true })
      .then((modelsList) => {
        if (modelsList.length > 0) {
          setSellerAppModels(modelsList);
          const initial = resolveInitialAppAiSelection('seller-center', modelsList, paidLive > 0);
          if (initial.model) {
            setSelectedSellerModelId(initial.model.model_id || initial.model.id);
            setSellerPowerLevel(initial.powerLevel);
          }
        }
      })
      .catch(() => {});
  }, [resolveActiveUserId]);

  const refreshConversations = useCallback(async () => {
    setIsLoadingConversations(true);
    try {
      const res = await SellerCenterAPI.listAiConversations();
      if (res?.conversations) setConversations(res.conversations);
    } catch {
      // Silencieux si hors ligne
    } finally {
      setIsLoadingConversations(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    refreshCreditsAndStatus();
    refreshConversations();
  }, [open, refreshCreditsAndStatus, refreshConversations]);

  // Écouter l'événement global de blocage Mode Puissant (crédit acheté requis) comme dans le menu Moyenne
  useEffect(() => {
    if (!open) return;
    const onPaidRequired = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (typeof detail?.purchased_remaining === 'number') {
        setPurchasedCredits(detail.purchased_remaining);
        purchasedCreditsRef.current = detail.purchased_remaining;
      }
      if (typeof detail?.gift_remaining === 'number') {
        setGiftCredits(detail.gift_remaining);
      }
      setShowPaidCreditsModal(true);
    };
    window.addEventListener('studycloud_purchased_credits_required', onPaidRequired);
    return () => window.removeEventListener('studycloud_purchased_credits_required', onPaidRequired);
  }, [open]);

  // Fermer le menu langue au clic extérieur
  useEffect(() => {
    if (!isMainLangMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (mainLangMenuRef.current && !mainLangMenuRef.current.contains(e.target as Node)) {
        setIsMainLangMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [isMainLangMenuOpen]);

  // Auto-scroll fluide
  useEffect(() => {
    if (messagesScrollRef.current) {
      messagesScrollRef.current.scrollTop = messagesScrollRef.current.scrollHeight;
    }
  }, [messages, isThinking]);

  // Poignée de redimensionnement desktop
  const handleStartResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
    const startX = e.clientX;
    const startW = drawerWidth;
    const onMove = (ev: MouseEvent) => {
      const delta = startX - ev.clientX;
      const maxW = Math.min(860, window.innerWidth - 60);
      setDrawerWidth(Math.max(360, Math.min(maxW, startW + delta)));
    };
    const onUp = () => {
      setIsResizing(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleOpenAiCreditsPurchase = useCallback(() => {
    setShowPaidCreditsModal(false);
    onClose();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('studycloud_open_authentic_pricing', { detail: { tab: 'ai' } }));
    }
  }, [onClose]);

  const handleSwitchToAccessibleSellerModel = useCallback(() => {
    const freeModel = sellerAppModels.find((m) => !m.paid_credits_only) || sellerAppModels[0];
    if (freeModel) {
      const starredId = getStarredDefaultModel(sellerAppModels)?.model_id || null;
      setSelectedSellerModelId(freeModel.model_id || freeModel.id);
      setSellerPowerLevel('standard');
      saveAppAiSelection('seller-center', freeModel.model_id || freeModel.id, 'standard', starredId);
    }
    setPowerModeNotice(null);
  }, [sellerAppModels]);

  const handleSelectLanguage = (code: string) => {
    setChatLanguage(code);
    try {
      localStorage.setItem('studycloud_seller_ai_lang', code);
    } catch {}
  };

  const handleStartNewConversation = () => {
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    setIsThinking(false);
    setCurrentConversationId(genId('sai_conv'));
    setCurrentConversationTitle('Nouvelle discussion');
    setMessages([]);
    setConversationFiles([]);
    setPendingAttachments([]);
    setFileUploadWarning(null);
    setIsHistoryDrawerOpen(false);
    setTimeout(() => textareaRef.current?.focus(), 60);
  };

  const handleOpenConversation = async (conv: SellerAiConversationSummary) => {
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    setIsThinking(false);
    setCurrentConversationId(conv.id);
    setCurrentConversationTitle(conv.title);
    if (conv.language) setChatLanguage(conv.language);
    setIsHistoryDrawerOpen(false);
    setPendingAttachments([]);
    setFileUploadWarning(null);
    try {
      const res = await SellerCenterAPI.getAiConversation(conv.id);
      if (res?.success) {
        setMessages(res.messages || []);
        setConversationFiles(res.files || []);
      }
    } catch {}
  };

  const handleTogglePinConversation = async (conv: SellerAiConversationSummary) => {
    const nextPinned = !conv.isPinned;
    setConversations((prev) =>
      prev
        .map((c) => (c.id === conv.id ? { ...c, isPinned: nextPinned } : c))
        .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.updatedAt - a.updatedAt)
    );
    await SellerCenterAPI.saveAiConversation({ id: conv.id, isPinned: nextPinned }).catch(() => {});
  };

  const handleDeleteConversation = async (convId: string) => {
    setConversations((prev) => prev.filter((c) => c.id !== convId));
    if (convId === currentConversationId) {
      handleStartNewConversation();
    }
    await SellerCenterAPI.deleteAiConversation(convId).catch(() => {});
  };

  // Contexte temps réel 100 % exact de la boutique (CA livré uniquement, stocks réels, commandes, avis, promos)
  const buildShopSystemPrompt = useCallback(() => {
    const deliveredOrders = (data.orders || []).filter((o) => o.status === 'delivered');
    const pendingOrders = (data.orders || []).filter((o) =>
      ['new', 'pending', 'to_confirm', 'confirmed', 'preparing', 'ready_to_ship', 'shipped', 'in_transit'].includes(o.status)
    );
    const cancelledOrders = (data.orders || []).filter((o) => o.status === 'cancelled');
    const deliveredRevenue = deliveredOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const pendingRevenue = pendingOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const outOfStock = (data.products || []).filter((p) => Number(p.stock_qty || 0) <= 0);
    const lowStock = (data.products || []).filter(
      (p) => Number(p.stock_qty || 0) > 0 && Number(p.stock_qty || 0) <= Number(p.low_stock_threshold || 5)
    );
    const avgQuality = data.products.length
      ? Math.round(data.products.reduce((a, p) => a + Number(p.quality_score || 0), 0) / data.products.length)
      : 0;
    const topProducts = [...(data.products || [])]
      .sort((a, b) => Number(b.sales || 0) - Number(a.sales || 0) || Number(b.views || 0) - Number(a.views || 0))
      .slice(0, 8)
      .map(
        (p) =>
          `- ${p.title} | Prix: ${formatFcfa(p.price_num)}${p.cost_price ? ` (coût ${formatFcfa(p.cost_price)})` : ''} | Stock: ${p.stock_qty} | Vues uniques: ${p.views} | Ventes livrées: ${p.sales} | Qualité: ${p.quality_score}/100`
      )
      .join('\n');
    const recentOrders = (data.orders || [])
      .slice(0, 8)
      .map(
        (o) =>
          `- #${o.order_ref} | ${o.product_title} ×${o.quantity} | ${formatFcfa(o.total_amount)} | Statut: ${o.status} | Paiement: ${o.payment_method} (${o.payment_status})`
      )
      .join('\n');

    const langRule = currentChatLangObj.promptInstruction || `Réponds en ${currentChatLangObj.name}.`;
    const activeAssistantDisplayName = resolveAssistantDisplayName(activeSellerModel, 'Assistant IA Business');

    return `Tu es **${activeAssistantDisplayName}**, l'assistant IA Business officiel de la boutique « ${shopName} » sur StudyMarket (modèle autonome à 0 % de commission sur les ventes : le vendeur gère lui-même ses livraisons, ses paiements directs Mobile Money / espèces et son stock).
${buildAiIdentityInstruction(activeAssistantDisplayName)}
${langRule}
Sois clair, structuré, concret, honnête et immédiatement actionnable (puces courtes, chiffres exacts). N'invente JAMAIS de ventes, de coûts ou de données absentes.

═══ DONNÉES RÉELLES EN DIRECT DE LA BOUTIQUE ═══
• Boutique : ${shopName} (${data.shopProfile?.shop_category || 'Général'}) — ${data.shopProfile?.shop_city || 'Côte d’Ivoire'}
• Chiffre d'affaires encaissé (commandes livrées uniquement) : ${formatFcfa(deliveredRevenue)}
• Montant en attente (commandes non encore livrées) : ${formatFcfa(pendingRevenue)}
• Commandes : ${data.orders.length} total (${deliveredOrders.length} livrées, ${pendingOrders.length} en cours, ${cancelledOrders.length} annulées)
• Catalogue : ${data.products.length} produit(s) — ${outOfStock.length} en rupture, ${lowStock.length} en stock faible, qualité moyenne ${avgQuality}/100
• Abonnés boutique : ${data.followers.length} | Paniers abandonnés : ${data.abandonedCarts.length} | Avis clients : ${data.reviews.length}
• Codes promo actifs : ${(data.promotions || []).filter((pr) => pr.status === 'active').length}
${activeMenuLabel ? `• Menu actuellement ouvert par le vendeur : ${activeMenuLabel}` : ''}

═══ PRINCIPAUX PRODUITS ═══
${topProducts || 'Aucun produit publié pour le moment.'}

═══ COMMANDES RÉCENTES ═══
${recentOrders || 'Aucune commande enregistrée pour le moment.'}

Si le vendeur joint un document (PDF scanné ou texte, facture fournisseur, catalogue, tableau Excel, image produit, audio), exploite fidèlement tout son contenu réel (visuel et textuel) pour lui répondre précisément.`;
  }, [data, shopName, activeMenuLabel, currentChatLangObj, activeSellerModel]);

  // Import de fichiers (Images, PDF avec vision pages scannées, Excel, Word, Audio, Texte)
  const processImportedFiles = async (rawFiles: File[]) => {
    if (!rawFiles || rawFiles.length === 0) return;
    setFileUploadWarning(null);
    const check = validateDelmasFileSelection({
      incomingFiles: rawFiles.map((f) => ({ name: f.name, type: f.type, size: f.size })),
      existingPendingFiles: pendingAttachments.map((a) => ({
        fileName: a.fileName,
        fileType: a.fileType,
        sizeBytes: a.sizeBytes,
      })),
      existingConversationFilesCount: conversationFiles.length,
    });
    const acceptedFiles = check.acceptedIndices.map((idx) => rawFiles[idx]).filter(Boolean);
    if (check.rejectedReasons.length > 0) {
      setFileUploadWarning(check.rejectedReasons.join(' • '));
    }
    if (acceptedFiles.length === 0) return;

    setIsImportingFiles(true);
    try {
      for (const file of acceptedFiles) {
        const origSize = file.size || 0;
        const mime = (file.type || '').toLowerCase();
        const lowerName = file.name.toLowerCase();
        const isImg = mime.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp)$/i.test(lowerName);
        const isAud = mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(lowerName);
        const isVid = mime.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(lowerName);
        const isPdf = mime.includes('pdf') || lowerName.endsWith('.pdf');

        let fileType = 'document';
        let extractedText = '';
        let previewDataUrl: string | undefined;
        let imageBase64: string | undefined;
        let audioBase64: string | undefined;
        let documentBase64: string | undefined;
        let documentImages: Array<{ base64: string; mimeType: string; name?: string }> | undefined;

        if (isImg) {
          fileType = 'image';
          imageBase64 =
            (await createVisionReadyImageDataUrl(file)) ||
            (await resolveImageBase64(file, `${file.name}_${file.size}`));
          previewDataUrl = await createSmallImagePreviewDataUrl(file);
        } else if (isAud) {
          fileType = 'audio';
          audioBase64 = await blobToBase64(file);
        } else if (isVid) {
          fileType = 'video';
          const { frames } = await extractVideoKeyframesFast(file, 4);
          if (frames.length > 0) {
            documentImages = frames.map((fr, idx) => ({
              base64: fr.base64,
              mimeType: fr.mimeType || 'image/jpeg',
              name: `${file.name} (frame ${idx + 1} @ ${fr.timestamp ?? 0}s)`,
            }));
            previewDataUrl = frames[0].base64;
          }
          extractedText = `Vidéo « ${file.name} » (${frames.length} image(s) clé(s) extraites pour analyse Vision rapide).`;
        } else {
          // Extraction complète + rendu visuel automatique des pages PDF scannées / illustrées
          const details = await extractDocumentDetails({
            id: `seller-local-${Date.now()}-${file.name}`,
            name: file.name,
            type: mime,
            file,
            blob: file,
            _needsCanvas: isPdf,
          });
          fileType = details.fileType || (isPdf ? 'pdf' : 'document');
          extractedText = isPlaceholderExtractedText(details.textContent) ? '' : details.textContent || '';
          documentBase64 = details.documentBase64;
          documentImages = details.documentImages;
          if (documentImages && documentImages[0]?.base64) {
            previewDataUrl = documentImages[0].base64;
          }
        }

        let uploadedUrl = previewDataUrl || '';
        let uploadedKey = '';
        try {
          if (origSize <= 25 * 1024 * 1024) {
            const up = await uploadSellerFileToR2(file, 'ai_files');
            uploadedUrl = up.url;
            uploadedKey = up.key;
          }
        } catch (upErr: any) {
          if (upErr?.isStorageLimitExceeded || upErr?.status === 413) {
            setFileUploadWarning("Espace de stockage saturé. Libérez de l'espace ou augmentez votre stockage.");
            break;
          }
        }

        const tempId = genId('saif');
        let savedRecord: SellerAiFileRecord = {
          id: tempId,
          conversationId: currentConversationId,
          fileName: file.name,
          fileType,
          mimeType: mime || (isPdf ? 'application/pdf' : 'application/octet-stream'),
          sizeBytes: origSize,
          r2Key: uploadedKey,
          url: uploadedUrl,
          previewDataUrl: isImg ? previewDataUrl : undefined,
          extractedText,
          createdAt: Date.now(),
          imageBase64,
          audioBase64,
          documentBase64,
          documentImages,
        };

        try {
          const saved = await SellerCenterAPI.saveAiFile(currentConversationId, {
            id: tempId,
            fileName: file.name,
            fileType,
            mimeType: savedRecord.mimeType,
            sizeBytes: origSize,
            r2Key: uploadedKey,
            url: uploadedUrl.startsWith('data:') ? '' : uploadedUrl,
            previewDataUrl: isImg ? previewDataUrl : undefined,
            extractedText,
            conversationTitle:
              currentConversationTitle !== 'Nouvelle discussion'
                ? currentConversationTitle
                : `Fichier : ${file.name}`,
            language: chatLanguage,
          });
          if (saved?.file) {
            savedRecord = {
              ...saved.file,
              imageBase64,
              audioBase64,
              documentBase64,
              documentImages,
              previewDataUrl: saved.file.previewDataUrl || previewDataUrl,
            };
          }
        } catch {}

        setConversationFiles((prev) => [...prev, savedRecord]);
        setPendingAttachments((prev) => [...prev, savedRecord]);
      }
      refreshConversations();
    } finally {
      setIsImportingFiles(false);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length > 0) processImportedFiles(files);
  };

  const handlePasteInTextarea = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const pastedFiles = items
      .filter((it) => it.kind === 'file')
      .map((it) => it.getAsFile())
      .filter((f): f is File => Boolean(f));
    if (pastedFiles.length > 0) {
      e.preventDefault();
      processImportedFiles(pastedFiles);
    }
  };

  const handleDeleteFile = async (fileId: string) => {
    setConversationFiles((prev) => prev.filter((f) => f.id !== fileId));
    setPendingAttachments((prev) => prev.filter((f) => f.id !== fileId));
    await SellerCenterAPI.deleteAiFile(fileId).catch(() => {});
  };

  const handleStopGeneration = () => {
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    setIsThinking(false);
  };

  const handleSendMessage = async (overrideText?: string) => {
    const promptRaw = (overrideText ?? inputValue).trim();
    const currentAttachments = [...pendingAttachments];
    if ((!promptRaw && currentAttachments.length === 0) || isThinking || isImportingFiles) return;

    const uid = resolveActiveUserId();
    if (!uid) {
      setFileUploadWarning('Veuillez vous connecter à votre compte StudyCloud pour utiliser l’Assistant IA.');
      return;
    }

    const chosenSellerModel = activeSellerModel;
    const isChosenOpenRouter =
      chosenSellerModel?.source === 'openrouter' ||
      (chosenSellerModel?.model_id && !chosenSellerModel.model_id.startsWith('@cf/'));
    const activeSendMode: 'standard' | 'powerful' = isChosenOpenRouter ? 'powerful' : 'standard';
    const activeModelIdToSend =
      chosenSellerModel?.model_id || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
    const activePowerToSend: AiPowerLevel = chosenSellerModel?.supports_power_levels
      ? sellerPowerLevel
      : 'standard';
    const activeModelDisplayName =
      chosenSellerModel?.nickname || chosenSellerModel?.name || 'Assistant IA';

    // Garde stricte : modèle réservé aux crédits IA achetés
    if (chosenSellerModel?.paid_credits_only) {
      let paidBal = purchasedCreditsRef.current;
      try {
        const live = await getUserAiCreditsLive(uid);
        if (live?.success && live.credits) {
          const bal = Number(live.credits.balance ?? (live.credits as any).credits_balance ?? 0);
          paidBal = Math.max(0, Number(live.credits.purchased_remaining ?? 0));
          const gift =
            typeof live.credits.gift_remaining === 'number'
              ? Math.max(0, live.credits.gift_remaining)
              : Math.max(0, +(bal - paidBal).toFixed(2));
          setTotalCredits(bal);
          setPurchasedCredits(paidBal);
          purchasedCreditsRef.current = paidBal;
          setGiftCredits(gift);
          setIsCreditInsufficient(bal <= 0);
        }
      } catch {}
      const minRequired = Math.max(0.01, powerModeStatus.minUserCreditsRequired || 0.01);
      if ((paidBal ?? 0) < minRequired) {
        setShowPaidCreditsModal(true);
        return;
      }
    }

    const promptText =
      promptRaw ||
      (currentAttachments.length === 1
        ? `Analyse ce fichier « ${currentAttachments[0].fileName} » et fais-moi un retour clair et utile pour ma boutique.`
        : `Analyse ces ${currentAttachments.length} fichiers joints et fais-moi une synthèse utile pour ma boutique.`);

    const targetConvId = currentConversationId;
    const autoTitle =
      currentConversationTitle === 'Nouvelle discussion'
        ? (promptRaw || currentAttachments[0]?.fileName || 'Analyse boutique').slice(0, 56)
        : currentConversationTitle;

    const userMsgId = genId('saim_u');
    const userMsg: SellerAiUiMessage = {
      id: userMsgId,
      sender: 'user',
      content: promptText,
      attachments: currentAttachments.map((a) => ({
        id: a.id,
        fileName: a.fileName,
        fileType: a.fileType,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        url: a.url,
        previewDataUrl: a.previewDataUrl,
      })),
      createdAt: Date.now(),
    };

    setInputValue('');
    setPendingAttachments([]);
    setFileUploadWarning(null);
    setPowerModeNotice(null);
    setCurrentConversationTitle(autoTitle);
    setMessages((prev) => [...prev, userMsg]);
    setIsThinking(true);
    setThinkingLabel(
      currentAttachments.length > 0
        ? `${activeModelDisplayName} lit vos fichiers...`
        : `${activeModelDisplayName} analyse votre boutique...`
    );

    const controller = new AbortController();
    activeAbortRef.current = controller;

    try {
      const allConvFiles = [
        ...conversationFiles,
        ...currentAttachments.filter((c) => !conversationFiles.some((x) => x.id === c.id)),
      ];

      const maxImagesAllowed = activeSendMode === 'powerful' ? Math.max(8, powerModeStatus.maxImagesPerCall || 8) : 6;

      // Résoudre image principale + images supplémentaires + pages visuelles PDF UNIQUEMENT pour les pièces jointes
      // nouvellement envoyées (évite de renvoyer un fichier déjà importé/analysé à chaque nouveau message)
      const isExplicitReanalysis =
        /(?:r[ée]-?analyse|r[ée]examine|re-?regarde|regarde\s+[àa]\s*nouveau|revois|refais\s+(?:l'|une\s+)?analyse|nouvelle\s+analyse|relis)/i.test(
          promptRaw
        );
      const imageCandidates = [
        ...currentAttachments.filter((f) => f.fileType === 'image' || Boolean(f.imageBase64)),
        ...(isExplicitReanalysis
          ? [...allConvFiles]
              .reverse()
              .filter(
                (f) =>
                  (f.fileType === 'image' || Boolean(f.imageBase64)) &&
                  !currentAttachments.some((c) => c.id === f.id)
              )
          : []),
      ];
      const primaryImg = imageCandidates[0];
      let resolvedImageBase64 = primaryImg?.imageBase64;
      if (primaryImg && !resolvedImageBase64 && primaryImg.url && !primaryImg.url.startsWith('data:')) {
        try {
          const r = await fetch(primaryImg.url);
          if (r.ok) resolvedImageBase64 = await blobToBase64(await r.blob());
        } catch {}
      }

      const extraImages = currentAttachments
        .filter((f) => f.id !== primaryImg?.id && (f.fileType === 'image' || Boolean(f.imageBase64)) && f.imageBase64)
        .map((f) => ({
          base64: f.imageBase64 as string,
          mimeType: f.mimeType || 'image/jpeg',
          name: f.fileName,
        }));

      const isPdfRec = (f: SellerAiFileRecord) =>
        f.fileType === 'pdf' ||
        String(f.mimeType || '').toLowerCase().includes('pdf') ||
        String(f.fileName || '').toLowerCase().endsWith('.pdf');

      const docTarget =
        currentAttachments.find((f) => f.documentBase64 || (f.documentImages && f.documentImages.length > 0) || isPdfRec(f)) ||
        (isExplicitReanalysis
          ? [...allConvFiles].reverse().find((f) => isPdfRec(f))
          : undefined);

      let resolvedDocBase64 = docTarget?.documentBase64;
      let resolvedDocImages = docTarget?.documentImages || [];
      if (docTarget && isPdfRec(docTarget) && resolvedDocImages.length === 0 && docTarget.url) {
        try {
          const reloaded = await extractDocumentDetails({
            id: docTarget.id,
            name: docTarget.fileName,
            type: docTarget.mimeType || 'application/pdf',
            url: docTarget.url,
            _needsCanvas: true,
          });
          if (reloaded.documentImages?.length) resolvedDocImages = reloaded.documentImages;
          if (!resolvedDocBase64 && reloaded.documentBase64) resolvedDocBase64 = reloaded.documentBase64;
        } catch {}
      }

      const allPdfImages = currentAttachments.flatMap((f) =>
        f.id === docTarget?.id ? resolvedDocImages : f.documentImages || []
      );
      const mergedDocumentImages = [
        ...extraImages,
        ...(allPdfImages.length > 0 ? allPdfImages : resolvedDocImages),
      ].slice(0, maxImagesAllowed);

      const audioTarget = currentAttachments.find((f) => f.fileType === 'audio' || Boolean(f.audioBase64));

      // Construire le bloc texte des fichiers déjà extraits dans la discussion
      const filesTextBlock = allConvFiles
        .filter((f) => !isPlaceholderExtractedText(f.extractedText))
        .map((f) => `[Fichier joint : ${f.fileName}]\n${String(f.extractedText || '').slice(0, 30000)}`)
        .join('\n\n');

      const systemPrompt = buildShopSystemPrompt();
      const historyPayload = [
        { role: 'system', content: systemPrompt },
        ...messages.slice(-14).map((m) => ({
          role: m.sender === 'user' ? 'user' : 'assistant',
          content: m.content,
        })),
        { role: 'user', content: promptText },
      ];

      const aiRes = await sendChatMessageToAi({
        messages: historyPayload,
        history: historyPayload,
        prompt: promptText,
        message: promptText,
        userId: uid,
        conversationId: targetConvId,
        delmasMode: activeSendMode,
        powerLevel: activePowerToSend,
        model: activeModelIdToSend,
        selectedModel: activeModelIdToSend,
        assistantName: resolveAssistantDisplayName(activeSellerModel, 'Assistant IA Business'),
        apiKey: getGeminiApiKey() || undefined,
        assistantContext: 'seller_center',
        skipChatHistory: true,
        useAgentToolLoop: false,
        attachedFileName:
          currentAttachments.length > 0
            ? currentAttachments.map((f) => f.fileName).join(', ')
            : allConvFiles.length > 0
            ? allConvFiles.map((f) => f.fileName).join(', ')
            : undefined,
        attachedFileContent: filesTextBlock || undefined,
        imageBase64: resolvedImageBase64,
        mimeType: resolvedImageBase64 ? primaryImg?.mimeType || 'image/jpeg' : docTarget?.mimeType,
        audioBase64: audioTarget?.audioBase64,
        audioMimeType: audioTarget?.mimeType,
        documentBase64: resolvedDocBase64,
        documentMimeType: docTarget?.mimeType || (resolvedDocBase64 ? 'application/pdf' : undefined),
        documentImages: mergedDocumentImages.length > 0 ? mergedDocumentImages : undefined,
        videoFrames: (() => {
          const vf = currentAttachments
            .filter((f) => f.fileType === 'video' && Array.isArray(f.documentImages))
            .flatMap((f) => f.documentImages || [])
            .slice(0, 4)
            .map((fr, idx) => ({ base64: fr.base64, mimeType: fr.mimeType || 'image/jpeg', timestamp: idx }));
          return vf.length > 0 ? vf : undefined;
        })(),
        signal: controller.signal,
        abortSignal: controller.signal,
      });

      if (controller.signal.aborted) return;

      if (aiRes.power_mode_fallback_reason) {
        setPowerModeNotice(aiRes.power_mode_fallback_reason);
      }

      // Persister le rapport Vision / Whisper sur le fichier en base pour ne jamais perdre ce que l'IA a lu dans le PDF/image
      if (aiRes.perceptionReport && (primaryImg || docTarget || audioTarget)) {
        const targetFile = primaryImg || docTarget || audioTarget;
        const cleanRep = String(aiRes.perceptionReport).trim();
        if (targetFile && cleanRep) {
          setConversationFiles((prev) =>
            prev.map((cf) => (cf.id === targetFile.id ? { ...cf, extractedText: cleanRep } : cf))
          );
          SellerCenterAPI.saveAiFile(targetConvId, {
            id: targetFile.id,
            fileName: targetFile.fileName,
            fileType: targetFile.fileType,
            mimeType: targetFile.mimeType,
            sizeBytes: targetFile.sizeBytes,
            r2Key: targetFile.r2Key,
            url: targetFile.url?.startsWith('data:') ? '' : targetFile.url,
            extractedText: cleanRep,
            conversationTitle: autoTitle,
            language: chatLanguage,
          }).catch(() => {});
        }
      }

      const replyText = String(aiRes.response || (aiRes as any).chat_response || '').trim() || "Je n'ai pas pu générer de réponse pour le moment.";
      const aiMsg: SellerAiUiMessage = {
        id: genId('saim_a'),
        sender: 'ai',
        content: replyText,
        tokens: aiRes.tokens,
        credits: aiRes.credits,
        credits_deducted: aiRes.credits_deducted,
        modelUsed: aiRes.model || activeModelDisplayName,
        truncated: Boolean(aiRes.truncated),
        createdAt: Date.now(),
      };

      setMessages((prev) => [...prev, aiMsg]);

      // Sauvegarder la paire de messages en D1 et rafraîchir le solde de crédits + historique
      await SellerCenterAPI.saveAiMessages(targetConvId, {
        conversationTitle: autoTitle,
        language: chatLanguage,
        messages: [userMsg, aiMsg],
      }).catch(() => {});
      refreshConversations();
      refreshCreditsAndStatus();
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) return;

      // Rejet strict Mode Puissant (crédit IA acheté requis) → annule le message & ouvre la modale carrée
      if (err?.isPurchasedCreditsRequired || err?.code === 'PURCHASED_CREDITS_REQUIRED') {
        setMessages((prev) => prev.filter((m) => m.id !== userMsgId));
        setInputValue(promptRaw);
        setPendingAttachments(currentAttachments);
        if (typeof err.purchased_remaining === 'number') {
          setPurchasedCredits(err.purchased_remaining);
          purchasedCreditsRef.current = err.purchased_remaining;
        }
        if (typeof err.gift_remaining === 'number') setGiftCredits(err.gift_remaining);
        setShowPaidCreditsModal(true);
        return;
      }

      // Rejet strict Solde Crédits IA épuisé (402) → JAMAIS de réponse gratuite de secours !
      if (err?.isInsufficientCredits || err?.code === 'INSUFFICIENT_CREDITS' || err?.status === 402) {
        setIsCreditInsufficient(true);
        setTotalCredits(0);
        setMessages((prev) => [
          ...prev,
          {
            id: genId('saim_err'),
            sender: 'ai',
            content:
              "Votre solde de crédits IA est épuisé (0 crédit restant). Rechargez vos crédits IA depuis le bouton **Recharger** ci-dessus pour continuer à utiliser l'Assistant IA.",
            isError: true,
            createdAt: Date.now(),
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: genId('saim_err'),
          sender: 'ai',
          content: err?.message || "Une erreur s'est produite lors de l'appel à l'Assistant IA. Veuillez réessayer.",
          isError: true,
          createdAt: Date.now(),
        },
      ]);
    } finally {
      if (activeAbortRef.current === controller) activeAbortRef.current = null;
      setIsThinking(false);
    }
  };

  const handleReactMessage = async (msgId: string, nextReaction: 'like' | 'dislike') => {
    let resolved: 'like' | 'dislike' | null = nextReaction;
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== msgId) return m;
        resolved = m.reaction === nextReaction ? null : nextReaction;
        return { ...m, reaction: resolved };
      })
    );
    await SellerCenterAPI.reactAiMessage(msgId, resolved).catch(() => {});
  };

  const getMessageCreditsDisplay = (msg: SellerAiUiMessage): string => {
    if (typeof msg.credits_deducted === 'number' && msg.credits_deducted > 0) {
      return `${msg.credits_deducted.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} ${
        msg.credits_deducted <= 1 ? 'crédit' : 'crédits'
      }`;
    }
    const rawTokens = msg.tokens && msg.tokens > 0 ? msg.tokens : Math.max(55, Math.ceil((msg.content || '').length / 3.8));
    return formatConsumedCreditsDisplay(rawTokens, tokensPerCredit, chatLanguage);
  };

  const filteredConversations = useMemo(() => {
    const q = historySearchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) => c.title.toLowerCase().includes(q) || c.lastMessagePreview.toLowerCase().includes(q)
    );
  }, [conversations, historySearchQuery]);

  const quickPrompts = [
    { icon: <TrendingUp className="w-3.5 h-3.5 text-orange-400" />, shortLabel: 'Analyse ventes & marges', text: 'Analyse mes ventes livrées, mes marges et propose un plan concret.' },
    { icon: <Package className="w-3.5 h-3.5 text-amber-400" />, shortLabel: 'Stocks prioritaires', text: 'Quels produits dois-je réapprovisionner ou mettre en avant en priorité ?' },
    { icon: <FileCheck2 className="w-3.5 h-3.5 text-sky-400" />, shortLabel: 'Améliorer mes fiches', text: 'Quelles fiches produits dois-je améliorer pour convertir davantage ?' },
    { icon: <Receipt className="w-3.5 h-3.5 text-emerald-400" />, shortLabel: 'Offre promo rentable', text: 'Comment préparer une offre promotionnelle rentable sans réduire ma marge ?' },
  ];

  if ((!open && !showPaidCreditsModal) || typeof document === 'undefined') return null;

  const drawerNode = (
    <>
      {open && (
        <>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".jpg,.jpeg,.png,.webp,.gif,.bmp,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.md,.ppt,.pptx,.odt,.ods,.rtf,.mp3,.wav,.ogg,.m4a,.aac,.flac,.opus,.mp4,.webm,.mov,.m4v"
            onChange={handleFileInputChange}
            className="hidden"
          />

          {/* Fond sombre discret pour fermer au clic extérieur */}
          <div
            onClick={onClose}
            className="fixed inset-0 z-[100065] bg-black/45 backdrop-blur-[1px] transition-opacity duration-300 opacity-100 pointer-events-auto"
          />

          {/* PANNEAU LATÉRAL DROIT IDENTIQUE À ASSISTANT DELMAS (MENU MOYENNE) */}
          <aside
            onClick={(e) => e.stopPropagation()}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const dropped = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
              if (dropped.length > 0) processImportedFiles(dropped);
            }}
            style={{ width: !isMobileViewport ? `${drawerWidth}px` : undefined }}
            className="fixed inset-0 h-[100dvh] sm:left-auto sm:top-0 sm:right-0 sm:bottom-0 sm:h-full z-[100070] w-full sm:max-w-[92vw] flex flex-col bg-[#1e2024] text-white font-nunito overflow-hidden border-l border-zinc-700/80 shadow-[-14px_0_38px_rgba(0,0,0,0.55)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] translate-x-0 pointer-events-auto"
          >
        {/* Poignée latérale gauche de redimensionnement sur ordinateur */}
        <div
          onMouseDown={handleStartResize}
          className={`hidden sm:block absolute left-0 top-0 bottom-0 w-1.5 z-50 cursor-col-resize transition-colors ${
            isResizing ? 'bg-orange-500/60' : 'hover:bg-orange-500/40'
          }`}
          title="Glisser pour ajuster la largeur du panneau Assistant IA"
        />

        {/* 1. EN-TÊTE SUPÉRIEUR UNIFIÉ (Historique | + | Dossier | Modèle & Puissance | Langue | Fermer) */}
        <div className="flex items-center justify-between px-2 sm:px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] bg-[#23252a] border-b border-zinc-700/60 shrink-0 relative z-30 shadow-sm w-full flex-nowrap gap-1 sm:gap-1.5">
          <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 flex-nowrap shrink">
            <button
              type="button"
              onClick={() => setIsHistoryDrawerOpen(true)}
              className="flex items-center justify-center gap-1 h-7 sm:h-8 px-1.5 sm:px-2.5 rounded-lg sm:rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 hover:text-white text-[11px] font-bold transition-all cursor-pointer border border-zinc-700 active:scale-95 shrink-0"
              title="Historique des discussions"
            >
              <Clock className="w-3.5 h-3.5 text-orange-400 shrink-0" />
              <span className="hidden md:inline">Historique</span>
            </button>

            <button
              type="button"
              onClick={handleStartNewConversation}
              className="h-7 w-7 sm:h-8 sm:w-8 rounded-lg sm:rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 hover:text-white transition-all cursor-pointer border border-zinc-700 active:scale-95 shrink-0 flex items-center justify-center"
              title="Nouvelle discussion"
            >
              <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-orange-400" />
            </button>

            <button
              type="button"
              onClick={() => setIsFilesFolderOpen((prev) => !prev)}
              className={`flex items-center gap-1 h-7 sm:h-8 px-1.5 sm:px-2 rounded-lg sm:rounded-xl text-[10.5px] sm:text-xs font-bold transition-all cursor-pointer border active:scale-95 shrink-0 ${
                isFilesFolderOpen || conversationFiles.length > 0
                  ? 'bg-orange-500/15 border-orange-500/40 text-orange-300 hover:bg-orange-500/25'
                  : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-300 hover:text-white'
              }`}
              title="Dossier des fichiers liés à cette discussion"
            >
              <FolderOpen className="w-3.5 h-3.5 text-orange-400 shrink-0" />
              <span className="px-1 rounded-full bg-zinc-900/80 text-[10px] font-extrabold text-orange-400">
                {conversationFiles.length}
              </span>
            </button>

            {/* Sélecteur multi-modèles + niveaux de puissance StudyMarket */}
            <div className="min-w-0 shrink">
              <AiModelPowerSelector
                models={sellerAppModels}
                selectedModelId={activeSellerModel?.id || selectedSellerModelId}
                powerLevel={sellerPowerLevel}
                hasPurchasedCredits={(purchasedCredits ?? 0) > 0}
                disabled={isThinking}
                direction="down"
                align="left"
                theme="dark"
                compact
                fallbackLabel="Assistant IA"
                onSelectModel={(model, nextPower) => {
                  const starredId = getStarredDefaultModel(sellerAppModels)?.model_id || null;
                  setSelectedSellerModelId(model.model_id || model.id);
                  setSellerPowerLevel(nextPower);
                  saveAppAiSelection('seller-center', model.model_id || model.id, nextPower, starredId);
                  setPowerModeNotice(null);
                }}
                onSelectPowerLevel={(level) => {
                  const starredId = getStarredDefaultModel(sellerAppModels)?.model_id || null;
                  setSellerPowerLevel(level);
                  saveAppAiSelection('seller-center', activeSellerModel?.model_id || activeSellerModel?.id || selectedSellerModelId, level, starredId);
                }}
                onRequirePaidCredits={() => {
                  setShowPaidCreditsModal(true);
                }}
              />
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 flex-nowrap">
            {/* Sélecteur de langue */}
            <div className="relative" ref={mainLangMenuRef}>
              <button
                type="button"
                onClick={() => setIsMainLangMenuOpen((prev) => !prev)}
                className="flex items-center gap-1 h-7 sm:h-8 px-1.5 sm:px-2 rounded-lg bg-[#282a2f] hover:bg-[#32353b] border border-zinc-700/80 text-zinc-200 text-[10.5px] sm:text-xs font-bold transition-all cursor-pointer active:scale-95"
                title={`Langue imposée à l'IA : ${currentChatLangObj.name}`}
              >
                <Globe className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-orange-400 shrink-0 hidden sm:inline" />
                <span className="text-[11px]">{currentChatLangObj.flag}</span>
                <span className="text-[10px] sm:text-[11px] font-semibold">{currentChatLangObj.code.toUpperCase()}</span>
                <ChevronDown className="w-3 h-3 text-zinc-400 shrink-0 hidden sm:inline" />
              </button>

              {isMainLangMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-52 max-w-[calc(100vw-32px)] bg-[#181a20] border border-zinc-700 rounded-xl shadow-2xl py-1.5 z-50 backdrop-blur-md">
                  <div className="px-3 py-1.5 border-b border-zinc-800/80 text-[10px] font-black text-zinc-400 uppercase tracking-wider flex items-center justify-between">
                    <span>Langue de l&apos;IA</span>
                    <span className="text-[9px] text-orange-400 font-semibold">{currentChatLangObj.name}</span>
                  </div>
                  <div className="max-h-60 overflow-y-auto py-1">
                    {SUPPORTED_DELMAS_LANGUAGES.map((lang) => {
                      const isSelected = chatLanguage === lang.code;
                      return (
                        <button
                          key={lang.code}
                          type="button"
                          onClick={() => {
                            handleSelectLanguage(lang.code);
                            setIsMainLangMenuOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-1.5 text-xs text-left cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-orange-500/15 text-orange-400 font-bold'
                              : 'text-zinc-300 hover:bg-zinc-800/80 hover:text-white'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-sm">{lang.flag}</span>
                            <span>{lang.name}</span>
                          </div>
                          {isSelected && <Check className="w-3.5 h-3.5 text-orange-400 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Bouton Fermer avec mini robot bleu */}
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1 h-7 sm:h-8 px-2 sm:px-2.5 rounded-full bg-orange-500/20 border border-orange-500/50 text-orange-400 text-[10.5px] sm:text-[11px] font-extrabold cursor-pointer hover:bg-orange-500/30 transition-colors shrink-0 active:scale-95"
              title="Fermer l'Assistant IA"
            >
              <DelmasRobot size={14} variant="blue" />
              <span className="hidden xs:inline sm:inline text-[10.5px] sm:text-[11px] font-extrabold text-orange-400 leading-none">Fermer</span>
            </button>
          </div>
        </div>

        {/* 1B. BANDEAU BOUTIQUE ACTIVE + SOLDE CRÉDITS IA EN DIRECT */}
        <div className="px-3 py-1.5 bg-[#191b20] border-b border-zinc-800/80 flex items-center justify-between gap-2 text-[11px] text-zinc-300 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <Store className="w-3.5 h-3.5 text-orange-400 shrink-0" />
            <span className="font-bold text-orange-300 truncate">{shopName}</span>
            {activeMenuLabel && <span className="text-zinc-500 truncate hidden sm:inline">• {activeMenuLabel}</span>}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {totalCredits !== null && (
              <button
                type="button"
                onClick={handleOpenAiCreditsPurchase}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-extrabold cursor-pointer transition ${
                  totalCredits <= 0
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-300 hover:bg-rose-500/25'
                    : 'bg-amber-500/15 border-amber-500/35 text-amber-300 hover:bg-amber-500/25'
                }`}
                title="Voir ou recharger vos Crédits IA StudyCloud"
              >
                <Coins className="w-3 h-3 shrink-0" />
                <span>{totalCredits.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} cr.</span>
              </button>
            )}
            <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold">
              Connecté
            </span>
          </div>
        </div>

        {/* 1C. DOSSIER DES FICHIERS LIÉS À CETTE DISCUSSION */}
        {isFilesFolderOpen && (
          <div className="bg-[#181a20] border-b border-zinc-700/70 px-3.5 py-2.5 shrink-0 max-h-52 overflow-y-auto">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-orange-300">
                <FolderOpen className="w-3.5 h-3.5 text-orange-400" />
                <span>
                  Dossier de la conversation ({conversationFiles.length} / {DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_CONVERSATION})
                </span>
              </div>
              <button
                type="button"
                disabled={conversationFiles.length >= DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_CONVERSATION}
                onClick={() => fileInputRef.current?.click()}
                className="px-2 py-0.5 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 disabled:opacity-40 border border-orange-500/40 text-orange-300 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Ajouter
              </button>
            </div>
            {conversationFiles.length === 0 ? (
              <div className="text-[11px] text-zinc-400 py-3 text-center">
                Aucun fichier lié à cette discussion. Appuyez sur <strong>+</strong> en bas pour importer une image, un PDF (texte ou scanné), Excel, Word ou Audio.
              </div>
            ) : (
              <div className="space-y-1.5">
                {conversationFiles.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg bg-zinc-800/70 border border-zinc-700/60 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {f.previewDataUrl ? (
                        <img src={f.previewDataUrl} alt="" className="w-7 h-7 rounded object-cover shrink-0" />
                      ) : f.fileType === 'audio' ? (
                        <Volume2 className="w-4 h-4 text-sky-400 shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-orange-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="font-bold text-zinc-200 truncate">{f.fileName}</div>
                        <div className="text-[10px] text-zinc-400 flex items-center gap-1.5">
                          <span>{formatFileSizeShort(f.sizeBytes)}</span>
                          {f.documentImages && f.documentImages.length > 0 && (
                            <span className="text-emerald-400 font-bold">
                              • Vision PDF ({f.documentImages.length} p.)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteFile(f.id)}
                      className="p-1 rounded-lg hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 cursor-pointer shrink-0"
                      title="Retirer du dossier"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TIROIR HISTORIQUE DES DISCUSSIONS */}
        {isHistoryDrawerOpen && (
          <div className="absolute inset-0 z-40 flex bg-black/55 backdrop-blur-[1px]" onClick={() => setIsHistoryDrawerOpen(false)}>
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-[82%] max-w-[320px] h-full bg-[#181a20] border-r border-zinc-700/80 flex flex-col shadow-2xl"
            >
              <div className="px-3.5 py-3 border-b border-zinc-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-black text-white">
                  <Clock className="w-4 h-4 text-orange-400" />
                  <span>Historique ({conversations.length})</span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsHistoryDrawerOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-2.5 space-y-2 border-b border-zinc-800">
                <button
                  type="button"
                  onClick={handleStartNewConversation}
                  className="w-full py-2 px-3 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Nouvelle discussion
                </button>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={historySearchQuery}
                    onChange={(e) => setHistorySearchQuery(e.target.value)}
                    placeholder="Rechercher une discussion..."
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-white placeholder-zinc-500 outline-none focus:border-orange-500"
                  />
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {isLoadingConversations ? (
                  <div className="py-8 text-center text-xs text-zinc-400 flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-orange-400" /> Chargement...
                  </div>
                ) : filteredConversations.length === 0 ? (
                  <div className="py-8 text-center text-xs text-zinc-500">Aucune discussion enregistrée.</div>
                ) : (
                  filteredConversations.map((c) => {
                    const active = c.id === currentConversationId;
                    return (
                      <div
                        key={c.id}
                        onClick={() => handleOpenConversation(c)}
                        className={`p-2.5 rounded-xl border cursor-pointer transition group ${
                          active
                            ? 'bg-orange-500/15 border-orange-500/40'
                            : 'bg-zinc-900/50 border-zinc-800 hover:bg-zinc-800/80'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <MessageSquare className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                            <span className="text-xs font-bold text-zinc-100 truncate">{c.title}</span>
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleTogglePinConversation(c);
                              }}
                              className={`p-1 rounded hover:bg-zinc-700 cursor-pointer ${
                                c.isPinned ? 'text-amber-400' : 'text-zinc-500 opacity-0 group-hover:opacity-100'
                              }`}
                              title={c.isPinned ? 'Désépingler' : 'Épingler'}
                            >
                              <Pin className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteConversation(c.id);
                              }}
                              className="p-1 rounded hover:bg-rose-500/20 text-zinc-500 hover:text-rose-400 opacity-0 group-hover:opacity-100 cursor-pointer"
                              title="Supprimer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                        {c.lastMessagePreview && (
                          <p className="text-[10.5px] text-zinc-400 truncate mt-1">{c.lastMessagePreview}</p>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* 2. CORPS PRINCIPAL : ACCUEIL OU MESSAGES */}
        <div
          ref={messagesScrollRef}
          className="flex-1 overflow-y-auto px-3.5 py-4 space-y-4 select-text"
          style={{
            paddingBottom: keyboardOffset > 0 ? `${keyboardOffset + 24}px` : undefined,
          }}
        >
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-2 space-y-2.5 sm:space-y-4">
              <div className="p-2 sm:p-3 rounded-2xl sm:rounded-3xl bg-zinc-800/70 border border-zinc-700/70 shadow-lg scale-75 sm:scale-100 -my-1.5 sm:my-0">
                <DelmasRobot size={56} variant="blue" />
              </div>
              <div className="space-y-1 max-w-sm">
                <h3 className="text-sm sm:text-base font-black text-white">Assistant IA — {shopName}</h3>
                <p className="text-[11px] sm:text-xs text-zinc-400 leading-snug sm:leading-relaxed line-clamp-2 sm:line-clamp-none">
                  Connecté en temps réel à vos produits ({data.products.length}), commandes ({data.orders.length}) et documents PDF / images / Excel. Choisissez le modèle IA et sa puissance directement dans l&apos;en-tête ci-dessus.
                </p>
              </div>
              <div className="w-full max-w-sm grid grid-cols-2 sm:grid-cols-1 gap-1.5 pt-0.5 sm:pt-1">
                {quickPrompts.slice(0, 4).map((qp, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSendMessage(qp.text)}
                    className="w-full text-left px-2 py-1.5 sm:px-3 sm:py-2.5 rounded-lg sm:rounded-xl bg-[#252830] hover:bg-[#2d313b] border border-zinc-700/70 text-[10.5px] sm:text-xs text-zinc-200 font-semibold flex items-center gap-1.5 sm:gap-2.5 cursor-pointer transition active:scale-[0.99]"
                  >
                    <span className="shrink-0">{qp.icon}</span>
                    <span className="sm:hidden leading-tight line-clamp-2">{qp.shortLabel}</span>
                    <span className="hidden sm:inline leading-snug">{qp.text}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.sender === 'user';
              const showCredits = openCreditsMsgIds.has(msg.id);
              return (
                <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                  {isUser ? (
                    <div className="max-w-[88%] rounded-2xl rounded-tr-sm bg-[#2d3340] border border-zinc-700/80 px-3.5 py-2.5 text-xs sm:text-[13px] text-white space-y-2">
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {msg.attachments.map((att) => (
                            <div
                              key={att.id}
                              className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-zinc-900/80 border border-zinc-700 text-[10.5px] text-zinc-200 max-w-[200px]"
                            >
                              {att.previewDataUrl ? (
                                <img src={att.previewDataUrl} alt="" className="w-5 h-5 rounded object-cover shrink-0" />
                              ) : (
                                <FileText className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                              )}
                              <span className="truncate font-semibold">{att.fileName}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
                    </div>
                  ) : (
                    <div className="w-full max-w-[96%] space-y-1.5">
                      <div className="flex items-center gap-2">
                        <DelmasRobot size={20} variant="blue" />
                        <span className="text-[11px] font-extrabold text-zinc-300">Assistant IA</span>
                        {msg.modelUsed && (
                          <span className="text-[9.5px] px-1.5 py-0.5 rounded-full bg-zinc-800 border border-zinc-700 text-zinc-400 font-bold">
                            {msg.modelUsed}
                          </span>
                        )}
                      </div>
                      <div
                        className={`rounded-2xl rounded-tl-sm px-3.5 py-2.5 text-xs sm:text-[13px] leading-relaxed border ${
                          msg.isError
                            ? 'bg-rose-500/10 border-rose-500/35 text-rose-200'
                            : 'bg-[#252830] border-zinc-700/60 text-zinc-100'
                        }`}
                      >
                        <MathText text={msg.content} />
                      </div>
                      {!msg.isError && (
                        <div className="space-y-2">
                          {msg.sender === 'ai' &&
                            msg.id === messages[messages.length - 1]?.id &&
                            Boolean(msg.truncated) &&
                            !isThinking && (
                              <div className="pl-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleSendMessage(
                                      'Continue exactement là où tu t’es arrêté, sans répéter ce que tu as déjà écrit.'
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-200 hover:text-white text-xs font-bold transition-colors cursor-pointer"
                                >
                                  <span>Continuer la réponse</span>
                                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                                </button>
                              </div>
                            )}

                          <div className="flex items-center gap-1.5 pl-1 text-[10.5px] text-zinc-400 flex-wrap">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(msg.content);
                                setCopiedMsgId(msg.id);
                                setTimeout(() => setCopiedMsgId((cur) => (cur === msg.id ? null : cur)), 1800);
                              }}
                              className="p-1 rounded-lg hover:bg-zinc-800 hover:text-white cursor-pointer"
                              title="Copier"
                            >
                              {copiedMsgId === msg.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReactMessage(msg.id, 'like')}
                              className={`p-1 rounded-lg hover:bg-zinc-800 cursor-pointer ${
                                msg.reaction === 'like' ? 'text-emerald-400' : 'hover:text-white'
                              }`}
                              title="Utile"
                            >
                              <ThumbsUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReactMessage(msg.id, 'dislike')}
                              className={`p-1 rounded-lg hover:bg-zinc-800 cursor-pointer ${
                                msg.reaction === 'dislike' ? 'text-rose-400' : 'hover:text-white'
                              }`}
                              title="À améliorer"
                            >
                              <ThumbsDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setOpenCreditsMsgIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(msg.id)) next.delete(msg.id);
                                  else next.add(msg.id);
                                  return next;
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-800/80 hover:bg-zinc-700 border border-zinc-700 text-amber-300 font-bold cursor-pointer"
                            >
                              <Coins className="w-3 h-3" />
                              <span>{showCredits ? `Consommation : ${getMessageCreditsDisplay(msg)}` : 'Crédits'}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {isThinking && (
            <div className="flex items-center gap-2.5 text-xs text-sky-300 font-bold px-1">
              <Loader2 className="w-4 h-4 animate-spin text-orange-400 shrink-0" />
              <span>{thinkingLabel}</span>
            </div>
          )}
        </div>

        {/* BANDEAUX D'ALERTE (Crédits insuffisants / Repli Mode Puissant / Avertissement fichier) */}
        <div className="px-3 space-y-1.5 shrink-0">
          {isCreditInsufficient && (
            <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-rose-200 min-w-0">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span className="truncate font-bold">Crédit IA insuffisant (0 crédit restant).</span>
              </div>
              <button
                type="button"
                onClick={handleOpenAiCreditsPurchase}
                className="px-2.5 py-1 rounded-lg bg-orange-500 hover:bg-orange-400 text-white text-[11px] font-extrabold shrink-0 cursor-pointer"
              >
                Recharger
              </button>
            </div>
          )}
          {powerModeNotice && (
            <div className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-200 text-[11px] font-semibold flex items-center justify-between gap-2">
              <span>{powerModeNotice}</span>
              <button type="button" onClick={() => setPowerModeNotice(null)} className="cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {fileUploadWarning && (
            <div className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-200 text-[11px] font-semibold flex items-center justify-between gap-2">
              <span>{fileUploadWarning}</span>
              <button type="button" onClick={() => setFileUploadWarning(null)} className="cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* 3. ZONE DE SAISIE BASSE (MONTE AVEC LE CLAVIER MOBILE EXACTEMENT COMME MENU MOYENNE) */}
        <div
          data-kb-self-managed="true"
          className={`px-2.5 sm:px-3 pt-2 bg-[#1b1d22] border-t border-zinc-700/70 shrink-0 relative z-30 ${
            isKeyboardOpen
              ? 'pb-2'
              : 'pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-3'
          }`}
          style={{
            transform: keyboardOffset > 0 ? `translateY(-${keyboardOffset}px)` : undefined,
            transition: 'transform 0.18s cubic-bezier(0.2, 0, 0, 1), padding-bottom 0.15s ease-out',
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="rounded-2xl bg-[#262932] border border-zinc-700/80 focus-within:border-orange-500/60 px-3 py-2 space-y-2 transition-colors"
          >
            <textarea
              ref={textareaRef}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onFocus={() => {
                setIsKeyboardOpen(true);
                window.scrollTo(0, 0);
                document.body.scrollTop = 0;
                document.documentElement.scrollTop = 0;
                setTimeout(() => {
                  window.scrollTo(0, 0);
                  let h = 0;
                  if ('virtualKeyboard' in navigator) {
                    try {
                      h = Math.max(h, Math.round((navigator as any).virtualKeyboard?.boundingRect?.height || 0));
                    } catch {}
                  }
                  if (window.visualViewport) {
                    h = Math.max(
                      h,
                      Math.round(window.innerHeight - window.visualViewport.height - (window.visualViewport.offsetTop || 0))
                    );
                  }
                  if (h > 60) {
                    setKeyboardOffset(h);
                    setIsKeyboardOpen(true);
                  }
                  if (messagesScrollRef.current) {
                    messagesScrollRef.current.scrollTop = messagesScrollRef.current.scrollHeight;
                  }
                }, 120);
              }}
              onBlur={() => {
                window.scrollTo(0, 0);
                setTimeout(() => {
                  if (document.activeElement !== textareaRef.current) {
                    let h = 0;
                    if ('virtualKeyboard' in navigator) {
                      try {
                        h = Math.max(h, Math.round((navigator as any).virtualKeyboard?.boundingRect?.height || 0));
                      } catch {}
                    }
                    if (window.visualViewport) {
                      h = Math.max(
                        h,
                        Math.round(window.innerHeight - window.visualViewport.height - (window.visualViewport.offsetTop || 0))
                      );
                    }
                    if (h <= 60) {
                      setKeyboardOffset(0);
                      setIsKeyboardOpen(false);
                    }
                  }
                }, 120);
              }}
              onPaste={handlePasteInTextarea}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendMessage();
                }
              }}
              placeholder="Posez une question business, ou joignez un PDF / photo / Excel..."
              rows={2}
              className="w-full bg-transparent text-white placeholder-zinc-400 text-xs sm:text-sm outline-none resize-none overflow-y-auto select-text"
            />

            <div className="flex items-center justify-between pt-0.5 gap-2">
              {/* Gauche : Bouton + fichiers & pastilles */}
              <div className="flex items-center gap-1.5 overflow-x-auto flex-1 pb-0.5">
                <button
                  type="button"
                  disabled={
                    isImportingFiles ||
                    pendingAttachments.length >= DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_SEND ||
                    conversationFiles.length >= DELMAS_UPLOAD_LIMITS.MAX_FILES_PER_CONVERSATION
                  }
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center justify-center w-7 h-7 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 border border-zinc-600/80 text-orange-400 hover:text-orange-300 transition-all cursor-pointer active:scale-95 shrink-0"
                  title="Importer images, PDF (texte ou scanné), Excel, Word, Audio"
                >
                  {isImportingFiles ? <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-400" /> : <Plus className="w-4 h-4 stroke-[2.6]" />}
                </button>

                {pendingAttachments.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-1.5 px-2.5 py-1 bg-zinc-800/60 hover:bg-zinc-800 border border-zinc-700/60 rounded-lg text-zinc-400 hover:text-zinc-200 text-[10px] sm:text-[11px] font-medium shrink-0 cursor-pointer transition"
                  >
                    <FileText className="w-3 h-3 text-zinc-500 shrink-0" />
                    <span>{isImportingFiles ? 'Lecture du fichier...' : 'Aucun fichier sélectionné'}</span>
                  </button>
                ) : (
                  pendingAttachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-blue-500/15 border border-blue-500/40 text-blue-200 text-[10.5px] font-bold shrink-0 max-w-[175px]"
                    >
                      {att.previewDataUrl ? (
                        <img src={att.previewDataUrl} alt="" className="w-4 h-4 rounded object-cover shrink-0" />
                      ) : att.fileType === 'image' ? (
                        <ImageIcon className="w-3 h-3 text-blue-400 shrink-0" />
                      ) : (
                        <FileText className="w-3 h-3 text-blue-400 shrink-0" />
                      )}
                      <span className="truncate">{att.fileName}</span>
                      <button
                        type="button"
                        onClick={() => setPendingAttachments((prev) => prev.filter((p) => p.id !== att.id))}
                        className="p-0.5 rounded-full hover:bg-blue-500/30 text-blue-300 hover:text-white cursor-pointer shrink-0"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              {/* Droite : Bouton Envoyer / Arrêter */}
              <div className="flex items-center gap-1.5 shrink-0 self-end">
                {isThinking ? (
                  <button
                    type="button"
                    onClick={handleStopGeneration}
                    className="px-3 py-1.5 font-bold rounded-full flex items-center gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 text-xs shrink-0"
                    title="Arrêter la génération"
                  >
                    <Square className="w-3 h-3 fill-current text-rose-400" />
                    <span>Arrêter</span>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={(!inputValue.trim() && pendingAttachments.length === 0) || isImportingFiles}
                    className="p-2.5 font-bold rounded-full flex items-center justify-center transition-all shadow-md active:scale-95 cursor-pointer disabled:cursor-not-allowed shrink-0 bg-[#70a5ff] hover:bg-blue-400 disabled:bg-zinc-700 disabled:text-zinc-500 text-slate-950"
                    title="Envoyer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </form>
        </div>
      </aside>
        </>
      )}

      {/* MODALE CARRÉE CENTRÉE : CRÉDIT ACHETÉ REQUIS POUR UN MODÈLE PAYANT */}
      <PowerModePaidCreditsModal
        open={showPaidCreditsModal}
        purchasedRemaining={purchasedCredits}
        giftRemaining={giftCredits}
        onClose={() => setShowPaidCreditsModal(false)}
        onBuyCredits={handleOpenAiCreditsPurchase}
        onSwitchToStandard={() => {
          setShowPaidCreditsModal(false);
          handleSwitchToAccessibleSellerModel();
        }}
      />
    </>
  );

  return createPortal(drawerNode, document.body);
};
