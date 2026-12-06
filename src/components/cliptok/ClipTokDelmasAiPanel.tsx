import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BadgeCheck,
  Coins,
  Copy,
  Check,
  FileText,
  Globe,
  Image as ImageIcon,
  Loader2,
  MessageCircle,
  Mic,
  Paperclip,
  Send,
  ShieldAlert,
  ShoppingBag,
  Square,
  Store,
  Trash2,
  Users,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { DelmasRobot } from '../DelmasRobot';
import { MathText } from '../MathText';
import { PowerModePaidCreditsModal } from '../seller-center/PowerModePaidCreditsModal';
import type { MarketplaceProductItem } from '../MarketplaceStorefront';
import { mapApiRowToMarketplaceProduct } from '../../utils/mapMarketplaceProduct';
import {
  sendChatMessageToAi,
  formatConsumedCreditsDisplay,
  getAiBillingConfig,
  getUserAiCreditsLive,
  getOpenRouterPublicStatus,
  getGeminiApiKey,
  fetchClipTokDelmasMessages,
  saveClipTokDelmasMessages,
  clearClipTokDelmasMessages,
  uploadClipTokDelmasFile,
  matchClipTokDelmasCatalog,
  type OpenRouterPublicStatus,
  type ClipTokDelmasFileRow,
} from '../../services/api';
import {
  extractDocumentDetails,
  resolveImageBase64,
  blobToBase64,
  isPlaceholderExtractedText,
} from '../../services/documentTextExtractor';
import {
  SUPPORTED_DELMAS_LANGUAGES,
  validateDelmasFileSelection,
} from '../../utils/teacherDelmasActionEngine';

interface ClipTokDelmasAttachment {
  id: string;
  fileName: string;
  fileType: string;
  mimeType: string;
  sizeBytes?: number;
  url?: string;
  previewDataUrl?: string;
  extractedText?: string;
  imageBase64?: string;
  audioBase64?: string;
  documentBase64?: string;
  documentImages?: Array<{ base64: string; mimeType: string; name?: string }>;
}

interface ClipTokDelmasMessage {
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
  products?: any[];
  shops?: any[];
  tokens?: number;
  credits?: number;
  credits_deducted?: number;
  modelUsed?: string;
  isError?: boolean;
  createdAt: number;
}

interface ClipTokDelmasAiPanelProps {
  myUserId: string;
  userName?: string;
  isLight: boolean;
  onBack?: () => void;
  onSelectProduct: (item: MarketplaceProductItem) => void;
  onOrderProduct: (item: MarketplaceProductItem) => void;
  onOpenShop: (shop: { id: string; name: string }) => void;
  onChatWithSeller: (seller: {
    id: string;
    name: string;
    avatar?: string;
    phone?: string;
    product?: MarketplaceProductItem;
  }) => void;
  onOpenCreditsRecharge?: () => void;
}

function genId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function formatFileSizeShort(bytes?: number): string {
  const b = Number(bytes) || 0;
  if (b <= 0) return '';
  if (b < 1024) return `${b} o`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} Ko`;
  return `${(b / (1024 * 1024)).toFixed(2)} Mo`;
}

function formatFcfa(val: number): string {
  return `${Math.round(Number(val) || 0).toLocaleString('fr-FR')} FCFA`;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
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
          const maxDim = 240;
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
          const maxDim = 1400;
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
          resolve(canvas.toDataURL('image/jpeg', 0.85));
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

const QUICK_SUGGESTIONS = [
  {
    label: 'Produits moins chers',
    prompt: 'Trouve-moi les produits les moins chers disponibles sur StudyMarket actuellement.',
  },
  {
    label: 'Achat en gros',
    prompt: 'Quels produits en gros et bonnes boutiques fiables me conseilles-tu sur StudyMarket ?',
  },
  {
    label: 'Traduire un texte',
    prompt: 'Traduis le texte suivant en anglais et explique les nuances importantes : ',
  },
  {
    label: 'Aide exercice / recherche',
    prompt: 'Aide-moi à résoudre un exercice étape par étape avec une explication claire.',
  },
];

export const ClipTokDelmasAiPanel: React.FC<ClipTokDelmasAiPanelProps> = ({
  myUserId,
  userName = 'Utilisateur',
  isLight,
  onBack,
  onSelectProduct,
  onOrderProduct,
  onOpenShop,
  onChatWithSeller,
  onOpenCreditsRecharge,
}) => {
  const [messages, setMessages] = useState<ClipTokDelmasMessage[]>([]);
  const [savedFiles, setSavedFiles] = useState<ClipTokDelmasFileRow[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [inputValue, setInputValue] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ClipTokDelmasAttachment[]>([]);
  const [isImportingFiles, setIsImportingFiles] = useState(false);
  const [fileUploadWarning, setFileUploadWarning] = useState<string | null>(null);
  const [isThinking, setIsThinking] = useState(false);
  const [thinkingLabel, setThinkingLabel] = useState('Delmas réfléchit...');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Langue & Modes IA (Moyen = rapide Workers AI, Puissant = OpenRouter crédit acheté)
  const [chatLanguage, setChatLanguage] = useState<string>(() => {
    try {
      return localStorage.getItem('cliptok_delmas_lang') || 'fr';
    } catch {
      return 'fr';
    }
  });
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);
  const [delmasMode, setDelmasMode] = useState<'standard' | 'powerful'>(() => {
    try {
      return localStorage.getItem('cliptok_delmas_mode') === 'powerful' ? 'powerful' : 'standard';
    } catch {
      return 'standard';
    }
  });
  const [powerModeStatus, setPowerModeStatus] = useState<OpenRouterPublicStatus>({
    powerModeEnabled: false,
    isBudgetAvailable: false,
    activeModelId: 'google/gemini-4-neon',
    minUserCreditsRequired: 0.01,
    maxImagesPerCall: 8,
  });
  const [powerModeNotice, setPowerModeNotice] = useState<string | null>(null);
  const [showPaidCreditsModal, setShowPaidCreditsModal] = useState(false);

  // Crédits IA temps réel
  const [totalCredits, setTotalCredits] = useState<number | null>(null);
  const [purchasedCredits, setPurchasedCredits] = useState<number | null>(null);
  const [giftCredits, setGiftCredits] = useState<number | null>(null);
  const [isCreditInsufficient, setIsCreditInsufficient] = useState(false);
  const purchasedCreditsRef = useRef<number>(0);

  // Enregistrement vocal
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const cancelVoiceRef = useRef<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);

  const resolveActiveUserId = useCallback(() => {
    if (myUserId) return myUserId;
    try {
      return localStorage.getItem('unifolder_user_id') || '';
    } catch {
      return '';
    }
  }, [myUserId]);

  const refreshCredits = useCallback(async () => {
    const uid = resolveActiveUserId();
    if (!uid) return;
    try {
      const live = await getUserAiCreditsLive(uid);
      if (live?.credits) {
        const bal = Number(live.credits.balance ?? (live.credits as any).credits_balance ?? 0);
        const paid = Math.max(0, Number(live.credits.purchased_remaining ?? 0));
        const gift =
          typeof live.credits.gift_remaining === 'number'
            ? Math.max(0, live.credits.gift_remaining)
            : Math.max(0, +(bal - paid).toFixed(2));
        setTotalCredits(bal);
        setPurchasedCredits(paid);
        purchasedCreditsRef.current = paid;
        setGiftCredits(gift);
        setIsCreditInsufficient(bal <= 0);
      }
    } catch {}
  }, [resolveActiveUserId]);

  // Chargement initial : historique D1 + crédits IA live + config OpenRouter
  useEffect(() => {
    let alive = true;
    setLoadingHistory(true);
    Promise.all([
      fetchClipTokDelmasMessages().catch(() => ({ messages: [], files: [] })),
      getAiBillingConfig().catch(() => null),
      getOpenRouterPublicStatus().catch(() => null),
      refreshCredits(),
    ]).then(([hist, _cfg, orStatus]) => {
      if (!alive) return;
      if (Array.isArray(hist.messages)) {
        const normalized: ClipTokDelmasMessage[] = hist.messages.map((m: any) => ({
          id: String(m.id || genId('dm')),
          sender: m.sender === 'user' ? 'user' : 'ai',
          content: String(m.content || ''),
          attachments: Array.isArray(m.attachments) ? m.attachments : undefined,
          products: Array.isArray(m.products) ? m.products : undefined,
          shops: Array.isArray(m.shops) ? m.shops : undefined,
          tokens: typeof m.tokens === 'number' ? m.tokens : undefined,
          credits: typeof m.credits === 'number' ? m.credits : undefined,
          credits_deducted: typeof m.credits_deducted === 'number' ? m.credits_deducted : undefined,
          modelUsed: m.modelUsed ? String(m.modelUsed) : undefined,
          createdAt: Number(m.createdAt || Date.now()),
        }));
        setMessages(normalized);
      }
      if (Array.isArray(hist.files)) {
        setSavedFiles(hist.files);
      }
      if (orStatus) {
        setPowerModeStatus(orStatus);
      }
      setLoadingHistory(false);
    });

    const onCreditsUpdated = () => {
      refreshCredits();
    };
    window.addEventListener('studycloud_user_credits_updated', onCreditsUpdated);
    return () => {
      alive = false;
      window.removeEventListener('studycloud_user_credits_updated', onCreditsUpdated);
      if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {}
      }
    };
  }, [refreshCredits]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isThinking]);

  const handleOpenRecharge = () => {
    setShowPaidCreditsModal(false);
    if (onOpenCreditsRecharge) {
      onOpenCreditsRecharge();
    } else {
      window.dispatchEvent(new CustomEvent('studycloud_open_ai_credits'));
    }
  };

  const handleTogglePowerMode = (nextMode: 'standard' | 'powerful') => {
    if (nextMode === 'powerful') {
      if (!powerModeStatus.powerModeEnabled) {
        setPowerModeNotice('Le Mode Puissant est temporairement indisponible.');
        return;
      }
      const minReq = Math.max(0.01, powerModeStatus.minUserCreditsRequired || 0.01);
      if ((purchasedCreditsRef.current ?? 0) < minReq) {
        setShowPaidCreditsModal(true);
        return;
      }
    }
    setDelmasMode(nextMode);
    setPowerModeNotice(null);
    try {
      localStorage.setItem('cliptok_delmas_mode', nextMode);
    } catch {}
  };

  const processImportedFiles = async (files: File[]) => {
    if (!files.length) return;
    setFileUploadWarning(null);

    const validation = validateDelmasFileSelection({
      incomingFiles: files.map((f) => ({ name: f.name, type: f.type, size: f.size })),
      existingPendingFiles: pendingAttachments.map((a) => ({
        fileName: a.fileName,
        fileType: a.fileType,
        sizeBytes: a.sizeBytes,
      })),
      existingConversationFilesCount: savedFiles.length + pendingAttachments.length,
    });
    if (validation.rejectedReasons.length > 0) {
      setFileUploadWarning(validation.rejectedReasons.join(' '));
    }
    const acceptedFiles = validation.acceptedIndices.map((idx) => files[idx]).filter(Boolean);
    if (!acceptedFiles.length) return;

    setIsImportingFiles(true);
    try {
      for (const file of acceptedFiles) {
        const mime = (file.type || '').toLowerCase();
        const lower = file.name.toLowerCase();
        const isImg = mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(lower);
        const isAud = mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|webm)$/i.test(lower);
        const isPdf = mime.includes('pdf') || lower.endsWith('.pdf');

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
        } else {
          const details = await extractDocumentDetails({
            id: `cliptok-delmas-${Date.now()}-${file.name}`,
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

        // Sauvegarde R2 + D1 facturée au stockage StudyCloud de l'utilisateur
        let uploadedUrl = previewDataUrl || '';
        let uploadedId = genId('df');
        try {
          const uploaded = await uploadClipTokDelmasFile({
            file,
            fileName: file.name,
            fileType,
            mimeType: mime || (isPdf ? 'application/pdf' : 'application/octet-stream'),
            extractedText: extractedText.slice(0, 12000),
          });
          uploadedUrl = uploaded.url || uploadedUrl;
          uploadedId = uploaded.id || uploadedId;
          setSavedFiles((prev) => [uploaded, ...prev]);
        } catch (err: any) {
          const msg = String(err?.message || '');
          if (msg.toLowerCase().includes('stockage') || msg.includes('413')) {
            setFileUploadWarning(msg || "Espace de stockage StudyCloud saturé. Libérez de l'espace pour joindre des fichiers.");
            break;
          }
        }

        setPendingAttachments((prev) => [
          ...prev,
          {
            id: uploadedId,
            fileName: file.name,
            fileType,
            mimeType: mime || (isPdf ? 'application/pdf' : 'application/octet-stream'),
            sizeBytes: file.size,
            url: uploadedUrl,
            previewDataUrl: isImg ? previewDataUrl : undefined,
            extractedText,
            imageBase64,
            audioBase64,
            documentBase64,
            documentImages,
          },
        ]);
      }
    } finally {
      setIsImportingFiles(false);
    }
  };

  // Enregistrement vocal rapide directement dans Delmas
  const startVoiceRecording = async () => {
    if (isRecordingVoice || isThinking) return;
    setFileUploadWarning(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];
      cancelVoiceRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recordingTimerRef.current) {
          window.clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
        setIsRecordingVoice(false);
        const dur = recordingSec;
        setRecordingSec(0);

        if (cancelVoiceRef.current || audioChunksRef.current.length === 0) return;

        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        const ext = mimeType.includes('mp4') ? 'm4a' : 'webm';
        const fileName = `Vocal_Delmas_${Date.now()}.${ext}`;
        const audioFile = new File([blob], fileName, { type: mimeType });

        setIsImportingFiles(true);
        try {
          const audioBase64 = await blobToBase64(audioFile);
          let uploadedUrl = '';
          let uploadedId = genId('dv');
          try {
            const uploaded = await uploadClipTokDelmasFile({
              file: audioFile,
              fileName,
              fileType: 'audio',
              mimeType,
            });
            uploadedUrl = uploaded.url || '';
            uploadedId = uploaded.id || uploadedId;
            setSavedFiles((prev) => [uploaded, ...prev]);
          } catch (err: any) {
            setFileUploadWarning(err?.message || "Impossible d'enregistrer le vocal dans votre stockage.");
            return;
          }

          const voiceAttachment: ClipTokDelmasAttachment = {
            id: uploadedId,
            fileName: `Note vocale (${formatDuration(Math.max(1, dur))})`,
            fileType: 'audio',
            mimeType,
            sizeBytes: blob.size,
            url: uploadedUrl,
            audioBase64,
          };
          // Envoi immédiat du vocal à Delmas
          await handleSendMessage(
            inputValue.trim() || 'Écoute cette note vocale et réponds-moi clairement (ou traduis-la si demandé).',
            [voiceAttachment]
          );
        } finally {
          setIsImportingFiles(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingVoice(true);
      setRecordingSec(0);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSec((prev) => {
          if (prev >= 119) {
            try {
              recorder.stop();
            } catch {}
            return 120;
          }
          return prev + 1;
        });
      }, 1000);
    } catch {
      setFileUploadWarning("Accès au microphone refusé. Autorisez le micro pour envoyer un message vocal à Delmas.");
    }
  };

  const stopVoiceRecording = (cancel: boolean) => {
    cancelVoiceRef.current = cancel;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    }
  };

  const handleStopGeneration = () => {
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    setIsThinking(false);
  };

  const buildDelmasSystemPrompt = (catalog: { isShoppingIntent: boolean; products: any[]; shops: any[] }) => {
    const langObj = SUPPORTED_DELMAS_LANGUAGES.find((l) => l.code === chatLanguage);
    const langName = langObj?.name || 'Français';

    const productsCtx =
      catalog.products.length > 0
        ? catalog.products
            .map((p, idx) => {
              const priceStr = formatFcfa(Number(p.price || 0));
              const wholesaleStr =
                p.sale_mode === 'wholesale_only' || p.sale_mode === 'normal_with_wholesale'
                  ? ' | Disponible en GROS'
                  : '';
              const verifiedStr = Number(p.seller_is_verified || 0) === 1 ? ' (Boutique certifiée)' : '';
              return `${idx + 1}. "${p.title}" — ${priceStr}${wholesaleStr} — Boutique: ${
                p.shop_name || p.seller_name || 'Boutique'
              }${verifiedStr} — Catégorie: ${p.category || 'Autre'}`;
            })
            .join('\n')
        : 'Aucun produit spécifique remonté pour cette requête.';

    const shopsCtx =
      catalog.shops.length > 0
        ? catalog.shops
            .map((s, idx) => {
              const verifiedStr = Number(s.is_verified || 0) === 1 ? ' (Certifiée)' : '';
              return `${idx + 1}. ${s.shop_name || 'Boutique'}${verifiedStr} — ${Number(
                s.subscriber_count || 0
              )} abonnés — Spécialité: ${s.shop_category || 'Général'} — Ville: ${s.city || ''}`;
            })
            .join('\n')
        : '';

    return [
      `Tu es Assistant Delmas, l'assistant IA officiel ultra-rapide et bienveillant intégré dans ClipTok Business & StudyMarket (StudyCloud), parlant à ${userName}.`,
      `Langue de réponse par défaut : ${langName} (sauf si l'utilisateur demande explicitement une traduction dans une autre langue).`,
      ``,
      `TES MISSIONS PRINCIPALES :`,
      `1. SHOPPING STUDYMARKET : Aider l'utilisateur à trouver exactement les meilleurs produits (les moins chers, les achats en gros, les meilleures boutiques, ou selon une explication / image / fichier envoyé). Les cartes interactives des produits et boutiques trouvés ci-dessous s'affichent automatiquement sous ta réponse avec les boutons "Commander", "Voir la boutique" et "Discuter" : recommande-les clairement avec des conseils d'achat pertinents et concrets.`,
      `2. RÈGLE DE SÉCURITÉ OBLIGATOIRE (ANTI-ARNAQUE) : À CHAQUE FOIS que tu recommandes un produit, une boutique ou donnes un conseil d'achat, tu DOIS rappeler clairement à l'utilisateur de NE JAMAIS envoyer d'argent à l'avance avant d'avoir reçu et vérifié sa commande (toujours privilégier le paiement à la réception / livraison pour éviter les vols et les arnaques).`,
      `3. POLYVALENCE COMPLÈTE : Tu traduis fidèlement tout texte, image, document ou message vocal dans n'importe quelle langue ; tu résous les exercices scolaires/universitaires étape par étape avec clarté ; tu fais des recherches, résumés et analyses sur les PDF, Word, Excel, images et notes vocales envoyés.`,
      `4. RAPIDITÉ & CLARTÉ : Sois structuré, direct, utile, chaleureux et concis.`,
      ``,
      catalog.isShoppingIntent || catalog.products.length > 0 || catalog.shops.length > 0
        ? `RÉSULTATS EN DIRECT DE LA BASE STUDYMARKET POUR CETTE DEMANDE :\nPRODUITS :\n${productsCtx}${
            shopsCtx ? `\n\nBOUTIQUES :\n${shopsCtx}` : ''
          }`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
  };

  const handleSendMessage = async (
    overrideText?: string,
    extraAttachments?: ClipTokDelmasAttachment[]
  ) => {
    const promptRaw = (overrideText ?? inputValue).trim();
    const currentAttachments = extraAttachments ? [...pendingAttachments, ...extraAttachments] : [...pendingAttachments];
    if ((!promptRaw && currentAttachments.length === 0) || isThinking) return;

    const uid = resolveActiveUserId();
    if (!uid) {
      setFileUploadWarning('Veuillez vous connecter à votre compte StudyCloud pour utiliser Assistant Delmas.');
      return;
    }

    const activeSendMode: 'standard' | 'powerful' =
      delmasMode === 'powerful' && powerModeStatus.powerModeEnabled ? 'powerful' : 'standard';

    if (activeSendMode === 'powerful') {
      await refreshCredits();
      const minReq = Math.max(0.01, powerModeStatus.minUserCreditsRequired || 0.01);
      if ((purchasedCreditsRef.current ?? 0) < minReq) {
        setShowPaidCreditsModal(true);
        return;
      }
    }

    const promptText =
      promptRaw ||
      (currentAttachments.length === 1
        ? currentAttachments[0].fileType === 'image'
          ? `Analyse cette image « ${currentAttachments[0].fileName} » et aide-moi (si c'est un produit, conseille-moi des articles similaires sur StudyMarket).`
          : `Analyse ce fichier « ${currentAttachments[0].fileName} » et réponds-moi clairement.`
        : `Analyse ces ${currentAttachments.length} fichiers joints et fais-moi une réponse claire.`);

    const userMsg: ClipTokDelmasMessage = {
      id: genId('dm_u'),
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

    if (!overrideText) setInputValue('');
    setPendingAttachments([]);
    setFileUploadWarning(null);
    setPowerModeNotice(null);
    setMessages((prev) => [...prev, userMsg]);
    setIsThinking(true);
    setThinkingLabel(
      currentAttachments.some((a) => a.fileType === 'audio')
        ? 'Delmas écoute votre message vocal...'
        : currentAttachments.length > 0
        ? 'Delmas analyse vos fichiers...'
        : 'Delmas recherche sur StudyMarket & prépare sa réponse...'
    );

    const controller = new AbortController();
    activeAbortRef.current = controller;

    try {
      // 1) Recherche live ultra-rapide dans le catalogue StudyMarket D1
      const catalogQuery = [
        promptText,
        ...currentAttachments
          .map((a) => a.fileName.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' '))
          .filter(Boolean),
      ]
        .join(' ')
        .trim();

      const catalogMatch = await matchClipTokDelmasCatalog(catalogQuery, 6).catch(() => ({
        isShoppingIntent: false,
        products: [],
        shops: [],
      }));

      if (controller.signal.aborted) return;

      // 2) Préparer les pièces jointes multimodales (image, PDF, Word, audio)
      const primaryImg = currentAttachments.find((f) => f.fileType === 'image' || Boolean(f.imageBase64));
      const extraImages = currentAttachments
        .filter((f) => f.id !== primaryImg?.id && (f.fileType === 'image' || Boolean(f.imageBase64)) && f.imageBase64)
        .map((f) => ({
          base64: f.imageBase64 as string,
          mimeType: f.mimeType || 'image/jpeg',
          name: f.fileName,
        }));

      const docTarget = currentAttachments.find(
        (f) => f.documentBase64 || (f.documentImages && f.documentImages.length > 0) || f.fileType === 'pdf'
      );
      const mergedDocImages = [
        ...extraImages,
        ...currentAttachments.flatMap((f) => f.documentImages || []),
      ].slice(0, activeSendMode === 'powerful' ? 8 : 5);

      const audioTarget = currentAttachments.find((f) => f.fileType === 'audio' || Boolean(f.audioBase64));

      const filesTextBlock = currentAttachments
        .filter((f) => !isPlaceholderExtractedText(f.extractedText))
        .map((f) => `[Fichier joint : ${f.fileName}]\n${String(f.extractedText || '').slice(0, 25000)}`)
        .join('\n\n');

      const systemPrompt = buildDelmasSystemPrompt(catalogMatch);
      const historyPayload = [
        { role: 'system', content: systemPrompt },
        ...messages.slice(-12).map((m) => ({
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
        conversationId: `cliptok_delmas_${uid}`,
        delmasMode: activeSendMode,
        model:
          activeSendMode === 'powerful'
            ? powerModeStatus.activeModelId || 'google/gemini-4-neon'
            : '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
        selectedModel:
          activeSendMode === 'powerful'
            ? powerModeStatus.activeModelId || 'google/gemini-4-neon'
            : '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
        apiKey: getGeminiApiKey() || undefined,
        assistantContext: 'cliptok_delmas',
        skipChatHistory: true,
        useAgentToolLoop: false,
        attachedFileName: currentAttachments.length > 0 ? currentAttachments.map((f) => f.fileName).join(', ') : undefined,
        attachedFileContent: filesTextBlock || undefined,
        imageBase64: primaryImg?.imageBase64,
        mimeType: primaryImg?.imageBase64 ? primaryImg.mimeType || 'image/jpeg' : docTarget?.mimeType,
        audioBase64: audioTarget?.audioBase64,
        audioMimeType: audioTarget?.mimeType,
        documentBase64: docTarget?.documentBase64,
        documentMimeType: docTarget?.mimeType || (docTarget?.documentBase64 ? 'application/pdf' : undefined),
        documentImages: mergedDocImages.length > 0 ? mergedDocImages : undefined,
        signal: controller.signal,
        abortSignal: controller.signal,
      });

      if (controller.signal.aborted) return;

      if (aiRes.power_mode_fallback_reason) {
        setPowerModeNotice(aiRes.power_mode_fallback_reason);
      }

      const replyText =
        String(aiRes.response || (aiRes as any).chat_response || '').trim() ||
        "Je n'ai pas pu générer de réponse pour le moment. Réessayez dans un instant.";

      const showCatalogCards =
        catalogMatch.isShoppingIntent && (catalogMatch.products.length > 0 || catalogMatch.shops.length > 0);

      const aiMsg: ClipTokDelmasMessage = {
        id: genId('dm_a'),
        sender: 'ai',
        content: replyText,
        products: showCatalogCards ? catalogMatch.products.slice(0, 6) : undefined,
        shops: showCatalogCards ? catalogMatch.shops.slice(0, 4) : undefined,
        tokens: Number(aiRes.tokens || (aiRes as any).tokens_consumed || 0) || undefined,
        credits: Number(aiRes.credits || aiRes.credits_deducted || 0) || undefined,
        credits_deducted: Number(aiRes.credits_deducted || aiRes.credits || 0) || undefined,
        modelUsed: String((aiRes as any).model_used || aiRes.model || ''),
        createdAt: Date.now(),
      };

      setMessages((prev) => [...prev, aiMsg]);

      // Persister la discussion dans D1 (facturée au stockage StudyCloud de l'utilisateur)
      await saveClipTokDelmasMessages([userMsg, aiMsg]);
      refreshCredits();
    } catch (err: any) {
      if (controller.signal.aborted) return;
      const errMsg = String(err?.message || 'Erreur lors de la réponse IA.');
      const isCreditErr =
        errMsg.toLowerCase().includes('crédit') ||
        errMsg.toLowerCase().includes('credit') ||
        errMsg.toLowerCase().includes('solde');
      if (isCreditErr) {
        setIsCreditInsufficient(true);
      }
      setMessages((prev) => [
        ...prev,
        {
          id: genId('dm_err'),
          sender: 'ai',
          content: isCreditErr
            ? "Votre solde de crédits IA est insuffisant. Cliquez sur **Recharger** en haut pour continuer à utiliser Assistant Delmas."
            : `Désolé, une erreur est survenue : ${errMsg}`,
          isError: true,
          createdAt: Date.now(),
        },
      ]);
    } finally {
      setIsThinking(false);
      activeAbortRef.current = null;
    }
  };

  const handleClearConversation = async () => {
    if (!messages.length && !savedFiles.length) return;
    setMessages([]);
    setSavedFiles([]);
    setPendingAttachments([]);
    await clearClipTokDelmasMessages();
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
  };

  const currentLangLabel =
    SUPPORTED_DELMAS_LANGUAGES.find((l) => l.code === chatLanguage)?.name || 'Français';

  return (
    <div
      className={`flex flex-col h-full w-full overflow-hidden ${
        isLight ? 'bg-[#F7F5FC] text-slate-900' : 'bg-[#0C0815] text-white'
      }`}
    >
      {/* En-tête Assistant Delmas — identique à l'assistant IA du tableau de bord vendeur */}
      <header
        className={`px-3 sm:px-4 py-2.5 border-b flex items-center justify-between gap-2 shrink-0 backdrop-blur-md z-20 ${
          isLight ? 'bg-white/95 border-blue-200/80' : 'bg-[#110D20]/95 border-blue-500/25'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className={`h-8 w-8 rounded-xl border flex items-center justify-center transition cursor-pointer shrink-0 active:scale-95 ${
                isLight
                  ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
                  : 'bg-white/5 hover:bg-white/10 border-white/10 text-white'
              }`}
              title="Retour"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <DelmasRobot size={36} variant="blue" floating />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h2 className="text-sm font-black tracking-tight truncate">Assistant Delmas</h2>
              <span className="px-1.5 py-0.5 rounded-md bg-blue-500/15 text-blue-500 text-[9.5px] font-black uppercase tracking-wider shrink-0">
                IA
              </span>
            </div>
            <p className={`text-[10.5px] font-medium truncate ${isLight ? 'text-slate-500' : 'text-[#A79BC2]'}`}>
              Shopping StudyMarket · Traduction · Exercices · Vocal
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Solde Crédits IA + Recharger */}
          <button
            type="button"
            onClick={handleOpenRecharge}
            title="Voir ou recharger mes crédits IA StudyCloud"
            className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-extrabold flex items-center gap-1.5 transition cursor-pointer active:scale-95 ${
              isCreditInsufficient
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-500'
                : isLight
                ? 'bg-blue-50 hover:bg-blue-100 border-blue-200 text-blue-700'
                : 'bg-blue-500/15 hover:bg-blue-500/25 border-blue-400/30 text-blue-200'
            }`}
          >
            <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>{totalCredits !== null ? Number(totalCredits).toFixed(2).replace(/\.00$/, '') : '—'}</span>
            <span className="hidden sm:inline opacity-80">Recharger</span>
          </button>

          {/* Toggle Mode Moyen / Mode Puissant */}
          <div
            className={`hidden sm:flex items-center p-0.5 rounded-xl border ${
              isLight ? 'bg-slate-100 border-slate-200' : 'bg-[#1A142D] border-white/10'
            }`}
          >
            <button
              type="button"
              onClick={() => handleTogglePowerMode('standard')}
              className={`px-2 py-1 rounded-lg text-[10.5px] font-extrabold transition cursor-pointer ${
                delmasMode === 'standard'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : isLight
                  ? 'text-slate-600'
                  : 'text-[#A79BC2]'
              }`}
            >
              Rapide
            </button>
            <button
              type="button"
              onClick={() => handleTogglePowerMode('powerful')}
              className={`px-2 py-1 rounded-lg text-[10.5px] font-extrabold flex items-center gap-1 transition cursor-pointer ${
                delmasMode === 'powerful'
                  ? 'bg-gradient-to-r from-amber-500 to-fuchsia-600 text-white shadow-sm'
                  : isLight
                  ? 'text-slate-600'
                  : 'text-[#A79BC2]'
              }`}
            >
              <Zap className="w-3 h-3" />
              <span>Puissant</span>
            </button>
          </div>

          {/* Sélecteur langue */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsLangMenuOpen((v) => !v)}
              title={`Langue : ${currentLangLabel}`}
              className={`h-8 px-2 rounded-xl border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                isLight
                  ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  : 'bg-[#1A142D] border-white/10 text-[#DDD6FE] hover:bg-white/10'
              }`}
            >
              <Globe className="w-3.5 h-3.5 text-blue-400" />
              <span className="hidden md:inline uppercase">{chatLanguage}</span>
            </button>
            {isLangMenuOpen && (
              <div
                className={`absolute right-0 top-10 w-44 max-h-60 overflow-y-auto rounded-xl border shadow-2xl z-50 p-1 ${
                  isLight ? 'bg-white border-slate-200' : 'bg-[#171128] border-[#A855F7]/30'
                }`}
              >
                {SUPPORTED_DELMAS_LANGUAGES.map((lang) => (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => {
                      setChatLanguage(lang.code);
                      setIsLangMenuOpen(false);
                      try {
                        localStorage.setItem('cliptok_delmas_lang', lang.code);
                      } catch {}
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-between cursor-pointer ${
                      chatLanguage === lang.code
                        ? 'bg-blue-600 text-white'
                        : isLight
                        ? 'hover:bg-slate-100 text-slate-700'
                        : 'hover:bg-white/10 text-slate-200'
                    }`}
                  >
                    <span>{lang.flag} {lang.name}</span>
                    {chatLanguage === lang.code && <Check className="w-3.5 h-3.5" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClearConversation}
              title="Effacer la discussion Delmas"
              className={`h-8 w-8 rounded-xl border flex items-center justify-center transition cursor-pointer ${
                isLight
                  ? 'bg-white hover:bg-rose-50 border-slate-200 text-slate-500 hover:text-rose-600'
                  : 'bg-[#1A142D] hover:bg-rose-500/15 border-white/10 text-[#A79BC2] hover:text-rose-300'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Notice Mode Puissant / Stockage / Crédits */}
      {(powerModeNotice || fileUploadWarning) && (
        <div className="px-4 py-2 bg-amber-500/15 border-b border-amber-500/30 text-amber-500 text-xs font-bold flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="truncate">{fileUploadWarning || powerModeNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setFileUploadWarning(null);
              setPowerModeNotice(null);
            }}
            className="p-0.5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Fil de discussion Delmas */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-4">
        {loadingHistory ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 opacity-70">
            <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
            <span className="text-xs font-semibold">Chargement de votre historique Delmas...</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="max-w-xl mx-auto py-6 text-center space-y-5">
            <div className="flex flex-col items-center gap-2.5">
              <DelmasRobot size={64} variant="blue" floating />
              <h3 className="text-lg sm:text-xl font-black tracking-tight">
                Bonjour {userName} ! Je suis Assistant Delmas
              </h3>
              <p className={`text-xs sm:text-sm max-w-md leading-relaxed ${isLight ? 'text-slate-600' : 'text-[#B4A7CF]'}`}>
                Demandez-moi de trouver les meilleurs produits et boutiques StudyMarket (moins chers, en gros, selon une photo), traduire un texte ou un vocal, ou vous aider dans vos exercices et recherches.
              </p>
            </div>

            {/* Rappel sécurité achat StudyMarket */}
            <div
              className={`rounded-2xl border p-3 text-left flex items-start gap-2.5 ${
                isLight
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-amber-500/10 border-amber-400/25 text-amber-200'
              }`}
            >
              <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <p className="text-[11.5px] leading-relaxed font-medium">
                <strong>Conseil sécurité :</strong> Ne versez jamais d&apos;argent à l&apos;avance avant de recevoir et vérifier votre commande afin d&apos;éviter les vols et arnaques.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
              {QUICK_SUGGESTIONS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => {
                    if (s.prompt.endsWith(': ')) {
                      setInputValue(s.prompt);
                      textareaRef.current?.focus();
                    } else {
                      handleSendMessage(s.prompt);
                    }
                  }}
                  className={`p-3 rounded-2xl border text-left transition cursor-pointer active:scale-[0.98] ${
                    isLight
                      ? 'bg-white hover:bg-blue-50/70 border-slate-200 hover:border-blue-300'
                      : 'bg-[#161126] hover:bg-[#1E1736] border-blue-500/20 hover:border-blue-400/45'
                  }`}
                >
                  <div className="text-xs font-black text-blue-500">{s.label}</div>
                  <div className={`text-[11px] line-clamp-2 mt-0.5 ${isLight ? 'text-slate-600' : 'text-[#A79BC2]'}`}>
                    {s.prompt}
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.sender === 'user';
            return (
              <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'} gap-2.5`}>
                {!isUser && (
                  <div className="shrink-0 mt-1">
                    <DelmasRobot size={30} variant="blue" />
                  </div>
                )}

                <div className={`max-w-[88%] sm:max-w-[82%] space-y-2 ${isUser ? 'items-end flex flex-col' : 'flex-1 min-w-0'}`}>
                  {/* Pièces jointes du message utilisateur */}
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2 justify-end">
                      {msg.attachments.map((att) => (
                        <div
                          key={att.id}
                          className={`rounded-xl border overflow-hidden text-xs ${
                            isLight ? 'bg-white border-blue-200' : 'bg-[#18122B] border-blue-400/30'
                          }`}
                        >
                          {att.fileType === 'image' && (att.previewDataUrl || att.url) ? (
                            <img
                              src={att.previewDataUrl || att.url}
                              alt={att.fileName}
                              className="w-36 h-28 object-cover block"
                            />
                          ) : att.fileType === 'audio' && att.url ? (
                            <div className="p-2 flex items-center gap-2">
                              <Volume2 className="w-4 h-4 text-blue-400 shrink-0" />
                              <audio controls src={att.url} className="h-7 w-44" />
                            </div>
                          ) : (
                            <div className="px-2.5 py-2 flex items-center gap-2">
                              <FileText className="w-4 h-4 text-blue-400 shrink-0" />
                              <div className="min-w-0 max-w-[180px]">
                                <div className="font-bold truncate text-[11px]">{att.fileName}</div>
                                {att.sizeBytes ? (
                                  <div className="text-[10px] opacity-60">{formatFileSizeShort(att.sizeBytes)}</div>
                                ) : null}
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Bulle texte */}
                  <div
                    className={`rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed shadow-sm ${
                      isUser
                        ? 'bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 text-white rounded-br-sm'
                        : msg.isError
                        ? 'bg-rose-500/10 border border-rose-500/30 text-rose-400 rounded-bl-sm'
                        : isLight
                        ? 'bg-white border border-slate-200/90 text-slate-900 rounded-bl-sm'
                        : 'bg-[#171128] border border-blue-500/20 text-slate-100 rounded-bl-sm'
                    }`}
                  >
                    {isUser ? (
                      <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                    ) : (
                      <MathText text={msg.content} />
                    )}

                    {/* Pied de bulle IA : crédits consommés + copier */}
                    {!isUser && !msg.isError && (
                      <div className="mt-2 pt-1.5 border-t border-white/10 flex items-center justify-between gap-2 text-[10px] opacity-70">
                        <span>
                          {msg.credits_deducted || msg.credits
                            ? formatConsumedCreditsDisplay(msg.credits_deducted || msg.credits || 0)
                            : 'Assistant Delmas'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy(msg.id, msg.content)}
                          className="inline-flex items-center gap-1 hover:opacity-100 cursor-pointer"
                        >
                          {copiedId === msg.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedId === msg.id ? 'Copié' : 'Copier'}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Cartes Produits StudyMarket interactives recommandées par Delmas */}
                  {!isUser && msg.products && msg.products.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <div className="text-[11px] font-black uppercase tracking-wider text-blue-500 flex items-center gap-1.5">
                        <ShoppingBag className="w-3.5 h-3.5" />
                        <span>Produits StudyMarket recommandés ({msg.products.length})</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {msg.products.map((rawProd) => {
                          const mapped = mapApiRowToMarketplaceProduct(rawProd);
                          if (!mapped) return null;
                          const img =
                            mapped.imageUrls?.[0] ||
                            mapped.imageUrl ||
                            rawProd.image_url ||
                            '';
                          const shopLabel = mapped.sellerShopName || mapped.sellerName || 'Boutique';
                          const isVerified = Boolean(mapped.sellerIsVerified || Number(rawProd.seller_is_verified || 0) === 1);
                          return (
                            <div
                              key={mapped.id}
                              className={`rounded-2xl border p-2.5 flex flex-col gap-2 transition ${
                                isLight
                                  ? 'bg-white border-purple-200/80 hover:border-blue-400'
                                  : 'bg-[#161126] border-[#A855F7]/25 hover:border-blue-400/50'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => onSelectProduct(mapped)}
                                className="flex items-center gap-2.5 text-left cursor-pointer"
                              >
                                <div className="w-14 h-14 rounded-xl overflow-hidden bg-black/20 shrink-0">
                                  {img ? (
                                    <img src={img} alt={mapped.title} className="w-full h-full object-cover" />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center opacity-40">
                                      <ShoppingBag className="w-5 h-5" />
                                    </div>
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-extrabold line-clamp-1">{mapped.title}</div>
                                  <div className="text-sm font-black text-orange-500 mt-0.5">
                                    {formatFcfa(mapped.price)}
                                  </div>
                                  <div className="flex items-center gap-1 text-[10.5px] opacity-75 truncate">
                                    <Store className="w-3 h-3 shrink-0" />
                                    <span className="truncate">{shopLabel}</span>
                                    {isVerified && <BadgeCheck className="w-3 h-3 text-blue-500 shrink-0" />}
                                  </div>
                                </div>
                              </button>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => onOrderProduct(mapped)}
                                  className="flex-1 py-1.5 rounded-xl bg-gradient-to-r from-[#EA580C] to-[#F97316] hover:brightness-110 text-white text-[11px] font-extrabold cursor-pointer active:scale-95"
                                >
                                  Commander
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onChatWithSeller({
                                      id: mapped.sellerId,
                                      name: shopLabel,
                                      avatar: mapped.sellerShopAvatar || '',
                                      phone: mapped.sellerPhone || '',
                                      product: mapped,
                                    })
                                  }
                                  className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-extrabold flex items-center gap-1 cursor-pointer active:scale-95 ${
                                    isLight
                                      ? 'bg-purple-50 border-purple-200 text-purple-700 hover:bg-purple-100'
                                      : 'bg-[#211839] border-[#A855F7]/30 text-[#E9D5FF] hover:bg-[#2B1F4A]'
                                  }`}
                                >
                                  <MessageCircle className="w-3 h-3" />
                                  <span>Discuter</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Cartes Boutiques StudyMarket recommandées par Delmas */}
                  {!isUser && msg.shops && msg.shops.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="text-[11px] font-black uppercase tracking-wider text-fuchsia-500 flex items-center gap-1.5">
                        <Store className="w-3.5 h-3.5" />
                        <span>Boutiques recommandées ({msg.shops.length})</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {msg.shops.map((s) => {
                          const sid = String(s.user_id || s.id || '');
                          const sname = String(s.shop_name || 'Boutique');
                          const isVerified = Number(s.is_verified || 0) === 1;
                          return (
                            <div
                              key={sid}
                              className={`rounded-2xl border p-2.5 flex items-center justify-between gap-2 ${
                                isLight ? 'bg-white border-purple-200/80' : 'bg-[#161126] border-[#A855F7]/25'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-fuchsia-600 text-white font-black text-xs flex items-center justify-center overflow-hidden shrink-0">
                                  {s.shop_avatar_url ? (
                                    <img src={s.shop_avatar_url} alt={sname} className="w-full h-full object-cover" />
                                  ) : (
                                    sname.slice(0, 2).toUpperCase()
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1">
                                    <span className="text-xs font-extrabold truncate">{sname}</span>
                                    {isVerified && <BadgeCheck className="w-3.5 h-3.5 text-blue-500 shrink-0" />}
                                  </div>
                                  <div className="text-[10.5px] opacity-70 flex items-center gap-1">
                                    <Users className="w-3 h-3" />
                                    <span>{Number(s.subscriber_count || 0)} abonnés</span>
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => onOpenShop({ id: sid, name: sname })}
                                  className="px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[10.5px] font-extrabold cursor-pointer"
                                >
                                  Boutique
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onChatWithSeller({
                                      id: sid,
                                      name: sname,
                                      avatar: String(s.shop_avatar_url || ''),
                                      phone: String(s.shop_phone || ''),
                                    })
                                  }
                                  className={`p-1.5 rounded-xl border cursor-pointer ${
                                    isLight
                                      ? 'bg-purple-50 border-purple-200 text-purple-700'
                                      : 'bg-[#211839] border-[#A855F7]/30 text-[#E9D5FF]'
                                  }`}
                                  title="Discuter"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Rappel sécurité compact sous les recommandations shopping */}
                  {!isUser && ((msg.products && msg.products.length > 0) || (msg.shops && msg.shops.length > 0)) && (
                    <div
                      className={`rounded-xl border px-3 py-2 text-[11px] font-semibold flex items-center gap-2 ${
                        isLight
                          ? 'bg-amber-50 border-amber-200 text-amber-800'
                          : 'bg-amber-500/10 border-amber-400/25 text-amber-200'
                      }`}
                    >
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span>
                        Sécurité achat : n&apos;envoyez jamais d&apos;argent à l&apos;avance — payez uniquement après réception de votre commande.
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {isThinking && (
          <div className="flex items-start gap-2.5">
            <DelmasRobot size={30} variant="blue" floating />
            <div
              className={`rounded-2xl rounded-bl-sm px-3.5 py-2.5 border text-xs font-semibold flex items-center gap-2 ${
                isLight ? 'bg-white border-blue-200 text-blue-700' : 'bg-[#171128] border-blue-500/30 text-blue-200'
              }`}
            >
              <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
              <span>{thinkingLabel}</span>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Zone de saisie multimodale (Fichiers / Images / Vocal / Texte) */}
      <footer
        className={`px-3 sm:px-4 py-2.5 border-t shrink-0 space-y-2 ${
          isLight ? 'bg-white border-slate-200' : 'bg-[#120D20] border-blue-500/20'
        }`}
      >
        {/* Pièces jointes en attente */}
        {pendingAttachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {pendingAttachments.map((att) => (
              <div
                key={att.id}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-bold ${
                  isLight ? 'bg-blue-50 border-blue-200 text-blue-800' : 'bg-blue-500/15 border-blue-400/30 text-blue-200'
                }`}
              >
                {att.fileType === 'image' ? (
                  <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="max-w-[150px] truncate">{att.fileName}</span>
                <button
                  type="button"
                  onClick={() => setPendingAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                  className="hover:text-rose-500 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,audio/*"
          className="hidden"
          onChange={(e) => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            e.target.value = '';
            if (list.length > 0) processImportedFiles(list);
          }}
        />

        {isRecordingVoice ? (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-gradient-to-r from-violet-600/20 to-blue-600/20 border border-violet-500/40">
            <div className="flex items-center gap-2 text-xs font-extrabold text-violet-400">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
              <span>Enregistrement vocal... {formatDuration(recordingSec)}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => stopVoiceRecording(true)}
                className="px-2.5 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 text-xs font-bold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => stopVoiceRecording(false)}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Envoyer</span>
              </button>
            </div>
          </div>
        ) : (
          <div
            className={`flex items-end gap-2 px-2.5 py-1.5 rounded-2xl border ${
              isLight
                ? 'bg-slate-50 border-slate-300 focus-within:border-blue-500'
                : 'bg-[#19132B] border-blue-500/30 focus-within:border-blue-400'
            }`}
          >
            <button
              type="button"
              disabled={isImportingFiles || isThinking}
              onClick={() => fileInputRef.current?.click()}
              title="Joindre une image, PDF, Word, Excel ou audio (enregistré dans votre stockage StudyCloud)"
              className={`h-9 w-9 rounded-xl flex items-center justify-center transition cursor-pointer shrink-0 ${
                isLight ? 'text-slate-600 hover:bg-slate-200' : 'text-[#C4B5FD] hover:bg-white/10'
              }`}
            >
              {isImportingFiles ? <Loader2 className="w-4 h-4 animate-spin text-blue-500" /> : <Paperclip className="w-4 h-4" />}
            </button>

            <textarea
              ref={textareaRef}
              rows={1}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendMessage();
                }
              }}
              onPaste={(e) => {
                const items = Array.from(e.clipboardData?.items || []);
                const pasted = items
                  .filter((it) => it.kind === 'file')
                  .map((it) => it.getAsFile())
                  .filter((f): f is File => Boolean(f));
                if (pasted.length > 0) {
                  e.preventDefault();
                  processImportedFiles(pasted);
                }
              }}
              placeholder="Demandez un produit, une boutique, une traduction, un exercice..."
              className="flex-1 bg-transparent resize-none outline-none text-[13px] py-2 max-h-28 leading-snug"
            />

            <button
              type="button"
              disabled={isThinking || isImportingFiles}
              onClick={startVoiceRecording}
              title="Envoyer un message vocal à Delmas"
              className={`h-9 w-9 rounded-xl flex items-center justify-center transition cursor-pointer shrink-0 ${
                isLight ? 'text-blue-600 hover:bg-blue-100' : 'text-blue-300 hover:bg-blue-500/20'
              }`}
            >
              <Mic className="w-4 h-4" />
            </button>

            {isThinking ? (
              <button
                type="button"
                onClick={handleStopGeneration}
                title="Arrêter la génération"
                className="h-9 w-9 rounded-xl bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-white" />
              </button>
            ) : (
              <button
                type="button"
                disabled={(!inputValue.trim() && pendingAttachments.length === 0) || isImportingFiles}
                onClick={() => handleSendMessage()}
                title="Envoyer à Assistant Delmas"
                className="h-9 w-9 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 hover:brightness-110 disabled:opacity-40 text-white flex items-center justify-center shrink-0 cursor-pointer shadow-sm active:scale-95"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </footer>

      {/* Modale Crédit Acheté Requis pour le Mode Puissant (identique tableau de bord vendeur) */}
      <PowerModePaidCreditsModal
        open={showPaidCreditsModal}
        purchasedRemaining={purchasedCredits}
        giftRemaining={giftCredits}
        onClose={() => setShowPaidCreditsModal(false)}
        onBuyCredits={handleOpenRecharge}
        onSwitchToStandard={() => {
          setShowPaidCreditsModal(false);
          handleTogglePowerMode('standard');
        }}
      />
    </div>
  );
};
