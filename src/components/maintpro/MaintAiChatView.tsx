import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  Edit3,
  History,
  Info,
  Loader2,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { DelmasRobot } from '../DelmasRobot';
import { MaintProAPI, MaintProApiError } from '../../services/maintProApi';
import type {
  MaintAiChatMessage,
  MaintAiConversation,
  MaintAiDraft,
  MaintAiModelOption,
  TaskPriority,
} from './types';

interface MaintAiChatViewProps {
  onConfirmDraftWo: (draft: {
    assetId: string;
    assetName: string;
    title: string;
    priority: TaskPriority;
    description: string;
  }) => void;
  onConfirmDraftRequest: (draft: {
    assetId?: string;
    assetName: string;
    title: string;
    priority: TaskPriority;
    description: string;
  }) => Promise<void>;
  onOpenAiCredits?: () => void;
  onStorageChanged?: () => void;
  onToast?: (msg: string) => void;
}

const STARTER_PROMPTS: Array<{ label: string; prompt: string; mode: 'ANALYSE' | 'DIAGNOSTIC' | 'DRAFT_OT' }> = [
  {
    label: 'Équipe & habilitations',
    prompt: 'Liste tous les membres de mon équipe, leurs rôles, sites et les habilitations qui expirent bientôt.',
    mode: 'ANALYSE',
  },
  {
    label: 'Pannes & retards prioritaires',
    prompt: 'Quels équipements sont actuellement à l’arrêt et quels ordres de travail sont en retard ?',
    mode: 'ANALYSE',
  },
  {
    label: 'Stocks critiques & magasin',
    prompt: 'Quelles pièces détachées sont sous le seuil minimum et quels bons magasin sont en cours ?',
    mode: 'ANALYSE',
  },
  {
    label: 'Coûts, devis & factures',
    prompt: 'Fais-moi un bilan complet de nos devis, factures, dépenses récentes et KPIs de disponibilité.',
    mode: 'ANALYSE',
  },
  {
    label: 'Tableaux de suivi & rondes',
    prompt: 'Résume nos tableaux de suivi, plans préventifs à venir et anomalies relevées en inspection.',
    mode: 'ANALYSE',
  },
  {
    label: 'Préparer un brouillon d’OT',
    prompt: 'Prépare un brouillon d’ordre de travail pour contrôle vibration et température sur un équipement critique.',
    mode: 'DRAFT_OT',
  },
];

function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    if (sameDay) {
      return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
  } catch {
    return '';
  }
}

export const MaintAiChatView: React.FC<MaintAiChatViewProps> = ({
  onConfirmDraftWo,
  onConfirmDraftRequest,
  onOpenAiCredits,
  onStorageChanged,
  onToast,
}) => {
  const [models, setModels] = useState<MaintAiModelOption[]>([]);
  const [selectedModelId, setSelectedModelId] = useState<string>('');
  const [creditsBalance, setCreditsBalance] = useState<number | null>(null);
  const [mode, setMode] = useState<'ANALYSE' | 'DIAGNOSTIC' | 'DRAFT_OT'>('ANALYSE');

  const [conversations, setConversations] = useState<MaintAiConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MaintAiChatMessage[]>([]);
  const [loadingInit, setLoadingInit] = useState<boolean>(true);
  const [loadingMsgs, setLoadingMsgs] = useState<boolean>(false);
  const [sending, setSending] = useState<boolean>(false);

  const [input, setInput] = useState<string>('');
  const [searchConv, setSearchConv] = useState<string>('');
  const [historyOpen, setHistoryOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [showSafetyDetails, setShowSafetyDetails] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [insufficientCredits, setInsufficientCredits] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmedDraftIds, setConfirmedDraftIds] = useState<Record<string, boolean>>({});
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState<string>('');
  const [confirmClearAll, setConfirmClearAll] = useState<boolean>(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const scrollToBottom = useCallback(() => {
    window.requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    });
  }, []);

  // Chargement initial 100 % base de données : modèles Hub Tableau de Bord + historique discussions D1
  const loadInitial = useCallback(async () => {
    setLoadingInit(true);
    setErrorMsg(null);
    try {
      const [modelsRes, convsRes] = await Promise.all([
        MaintProAPI.getAiModels(),
        MaintProAPI.listAiConversations(),
      ]);
      const mList = modelsRes.models || [];
      setModels(mList);
      setSelectedModelId((prev) => {
        if (prev && mList.some((m) => m.model_id === prev)) return prev;
        return modelsRes.defaultModelId || mList[0]?.model_id || '';
      });
      if (modelsRes.creditsBalance !== undefined) {
        setCreditsBalance(modelsRes.creditsBalance);
      }
      const cList = convsRes.conversations || [];
      setConversations(cList);
      if (cList.length > 0) {
        setActiveConvId(cList[0].id);
        setLoadingMsgs(true);
        try {
          const msgRes = await MaintProAPI.getAiConversationMessages(cList[0].id);
          setMessages(msgRes.messages || []);
        } finally {
          setLoadingMsgs(false);
        }
      } else {
        setActiveConvId(null);
        setMessages([]);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Impossible de charger IA Maintenance.');
    } finally {
      setLoadingInit(false);
    }
  }, []);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    if (messages.length > 0) scrollToBottom();
  }, [messages.length, sending, scrollToBottom]);

  const openConversation = async (convId: string) => {
    setActiveConvId(convId);
    setErrorMsg(null);
    setInsufficientCredits(false);
    setLoadingMsgs(true);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setHistoryOpen(false);
    }
    try {
      const res = await MaintProAPI.getAiConversationMessages(convId);
      setMessages(res.messages || []);
      if (res.conversation?.modelId && models.some((m) => m.model_id === res.conversation.modelId)) {
        setSelectedModelId(res.conversation.modelId);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Impossible de charger les messages de cette discussion.');
    } finally {
      setLoadingMsgs(false);
    }
  };

  const handleNewConversation = () => {
    setActiveConvId(null);
    setMessages([]);
    setErrorMsg(null);
    setInsufficientCredits(false);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setHistoryOpen(false);
    }
    window.setTimeout(() => textareaRef.current?.focus(), 60);
  };

  const handleDeleteConversation = async (convId: string) => {
    try {
      await MaintProAPI.deleteAiConversation(convId);
      setConversations((prev) => prev.filter((c) => c.id !== convId));
      if (activeConvId === convId) {
        setActiveConvId(null);
        setMessages([]);
      }
      onStorageChanged?.();
      onToast?.('Discussion supprimée et stockage libéré.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Impossible de supprimer la discussion.');
    }
  };

  const handleClearAllConversations = async () => {
    try {
      await MaintProAPI.clearAllAiConversations();
      setConversations([]);
      setActiveConvId(null);
      setMessages([]);
      setConfirmClearAll(false);
      onStorageChanged?.();
      onToast?.('Toutes les discussions IA ont été supprimées.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Impossible de vider les discussions.');
    }
  };

  const handleSaveRename = async (convId: string) => {
    const clean = renameValue.trim();
    setRenamingId(null);
    if (!clean) return;
    try {
      await MaintProAPI.renameAiConversation(convId, clean);
      setConversations((prev) => prev.map((c) => (c.id === convId ? { ...c, title: clean } : c)));
      onToast?.('Discussion renommée.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Impossible de renommer cette discussion.');
    }
  };

  const handleSend = async (overridePrompt?: string, overrideMode?: 'ANALYSE' | 'DIAGNOSTIC' | 'DRAFT_OT') => {
    const text = (overridePrompt ?? input).trim();
    if (!text || sending) return;
    const effectiveMode = overrideMode || mode;
    if (overrideMode) setMode(overrideMode);
    if (!overridePrompt) setInput('');
    setErrorMsg(null);
    setInsufficientCredits(false);

    const tempUserId = `tmp_u_${Date.now()}`;
    const optimisticUser: MaintAiChatMessage = {
      id: tempUserId,
      conversationId: activeConvId || 'pending',
      role: 'user',
      content: text,
      modelId: selectedModelId,
      modelLabel: activeModel?.nickname || 'Agent Delmas',
      provider: activeModel?.provider || 'cloudflare',
      sources: [],
      draft: null,
      dataLimits: [],
      uncertainty: 'FAIBLE',
      blockedBySafety: false,
      tokensUsed: 0,
      creditsUsed: 0,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);
    setSending(true);
    scrollToBottom();

    try {
      const res = await MaintProAPI.askLia({
        prompt: text,
        mode: effectiveMode,
        conversationId: activeConvId || undefined,
        modelId: selectedModelId || undefined,
      });

      const resolvedConvId = res.conversationId || activeConvId;
      const resolvedTitle = res.conversationTitle || text.slice(0, 72);

      const finalUserMsg: MaintAiChatMessage = res.userMessage || {
        ...optimisticUser,
        conversationId: resolvedConvId || 'conv',
      };
      const finalAiMsg: MaintAiChatMessage = res.assistantMessage || {
        id: `ai_${Date.now()}`,
        conversationId: resolvedConvId || 'conv',
        role: 'assistant',
        content: res.answer,
        modelId: res.modelId || selectedModelId,
        modelLabel: res.modelLabel || activeModel?.nickname || 'Agent Delmas',
        provider: res.provider || 'cloudflare',
        sources: res.sources || [],
        draft: res.draft || null,
        dataLimits: res.dataLimits || [],
        uncertainty: res.uncertainty || 'FAIBLE',
        blockedBySafety: Boolean(res.blockedBySafety),
        tokensUsed: Number(res.tokensUsed || 0),
        creditsUsed: Number(res.creditsUsed || 0),
        createdAt: new Date().toISOString(),
      };

      setMessages((prev) => [...prev.filter((m) => m.id !== tempUserId), finalUserMsg, finalAiMsg]);

      if (resolvedConvId) {
        setActiveConvId(resolvedConvId);
        setConversations((prev) => {
          const exists = prev.find((c) => c.id === resolvedConvId);
          const nowIso = new Date().toISOString();
          const updatedItem: MaintAiConversation = exists
            ? {
                ...exists,
                title: resolvedTitle,
                modelId: res.modelId || exists.modelId,
                messageCount: exists.messageCount + 2,
                updatedAt: nowIso,
              }
            : {
                id: resolvedConvId,
                title: resolvedTitle,
                modelId: res.modelId || selectedModelId,
                messageCount: 2,
                createdAt: nowIso,
                updatedAt: nowIso,
              };
          return [updatedItem, ...prev.filter((c) => c.id !== resolvedConvId)];
        });
      }

      if (res.creditsRemaining !== undefined) {
        setCreditsBalance(res.creditsRemaining);
      }
      onStorageChanged?.();
    } catch (err: any) {
      setMessages((prev) => prev.filter((m) => m.id !== tempUserId));
      if (!overridePrompt) setInput(text);
      if (err instanceof MaintProApiError && (err.status === 402 || err.code === 'INSUFFICIENT_AI_CREDITS')) {
        setInsufficientCredits(true);
        setErrorMsg(err.message);
      } else {
        setErrorMsg(err?.message || 'Impossible de contacter IA Maintenance.');
      }
    } finally {
      setSending(false);
    }
  };

  const handleCopy = (id: string, content: string) => {
    try {
      void navigator.clipboard.writeText(content);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleConfirmDraft = async (msgId: string, draft: MaintAiDraft) => {
    if (draft.type === 'REQUEST') {
      await onConfirmDraftRequest({
        assetId: draft.assetId !== 'custom' ? draft.assetId : undefined,
        assetName: draft.assetName,
        title: draft.title,
        priority: draft.priority,
        description: draft.description,
      });
    } else {
      onConfirmDraftWo({
        assetId: draft.assetId,
        assetName: draft.assetName,
        title: draft.title,
        priority: draft.priority,
        description: draft.description,
      });
    }
    setConfirmedDraftIds((prev) => ({ ...prev, [msgId]: true }));
  };

  const activeModel = useMemo(
    () => models.find((m) => m.model_id === selectedModelId) || models[0] || null,
    [models, selectedModelId]
  );

  const filteredConversations = useMemo(() => {
    const q = searchConv.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, searchConv]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConvId) || null,
    [conversations, activeConvId]
  );

  return (
    <div className="h-[calc(100dvh-132px)] min-h-[500px] max-h-[880px] rounded-lg border border-slate-200 dark:border-[#293746] bg-white dark:bg-[#1B2632] flex overflow-hidden relative">
      {/* =================================================================== */}
      {/* 1. COLONNE HISTORIQUE DES DISCUSSIONS (SAUVEGARDÉES EN D1)          */}
      {/* =================================================================== */}
      {historyOpen && (
        <aside className="absolute lg:static inset-y-0 left-0 z-30 w-[268px] max-w-[85vw] shrink-0 bg-slate-50 dark:bg-[#141E27] border-r border-slate-200 dark:border-[#293746] flex flex-col shadow-xl lg:shadow-none">
          <div className="p-2.5 border-b border-slate-200 dark:border-[#293746] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <DelmasRobot size={22} variant="blue" floating />
              <div className="min-w-0">
                <div className="text-xs font-bold truncate">Discussions IA</div>
                <div className="text-[10px] text-slate-500 dark:text-[#7E94A6] truncate">
                  {conversations.length} sauvegardée(s)
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setHistoryOpen(false)}
              className="lg:hidden w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] flex items-center justify-center text-slate-500 cursor-pointer"
              aria-label="Fermer l’historique"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-2 space-y-2 border-b border-slate-200 dark:border-[#293746]">
            <button
              type="button"
              onClick={handleNewConversation}
              className="w-full h-8 px-2.5 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nouvelle discussion</span>
            </button>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchConv}
                onChange={(e) => setSearchConv(e.target.value)}
                placeholder="Filtrer les discussions..."
                className="w-full h-7 pl-7 pr-2 rounded-md border border-slate-200 dark:border-[#293746] bg-white dark:bg-[#1B2632] text-[11.5px] outline-none focus:border-[#2457D6]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
            {loadingInit ? (
              <div className="py-8 flex items-center justify-center text-slate-400 text-xs gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Chargement...</span>
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="py-8 px-3 text-center text-[11px] text-slate-500 dark:text-[#7E94A6]">
                {searchConv ? 'Aucune discussion trouvée.' : 'Aucune discussion enregistrée. Posez votre première question ci-contre.'}
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const isActive = conv.id === activeConvId;
                const isRenaming = renamingId === conv.id;
                return (
                  <div
                    key={conv.id}
                    className={`group rounded-md border transition-colors ${
                      isActive
                        ? 'bg-[#EFF4FF] dark:bg-[#1F2F3F] border-[#2457D6]/40 dark:border-blue-500/40'
                        : 'border-transparent hover:bg-slate-200/60 dark:hover:bg-[#1B2632]'
                    }`}
                  >
                    {isRenaming ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleSaveRename(conv.id);
                        }}
                        className="p-1.5 flex items-center gap-1"
                      >
                        <input
                          type="text"
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          autoFocus
                          className="flex-1 min-w-0 h-7 px-2 rounded border border-[#2457D6] bg-white dark:bg-[#141E27] text-xs outline-none"
                        />
                        <button
                          type="submit"
                          className="w-6 h-6 rounded bg-[#2457D6] text-white flex items-center justify-center shrink-0 cursor-pointer"
                          title="Valider"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                      </form>
                    ) : (
                      <div className="flex items-center gap-1 px-2 py-1.5">
                        <button
                          type="button"
                          onClick={() => void openConversation(conv.id)}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5">
                            <MessageSquare className="w-3 h-3 text-[#2457D6] dark:text-blue-400 shrink-0" />
                            <span className="text-[11.5px] font-semibold truncate">{conv.title}</span>
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-[#7E94A6] mt-0.5 flex items-center gap-1.5">
                            <span>{conv.messageCount} msg</span>
                            <span>·</span>
                            <span>{formatShortDate(conv.updatedAt)}</span>
                          </div>
                        </button>
                        <div className="flex items-center gap-0.5 opacity-80 lg:opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(conv.id);
                              setRenameValue(conv.title);
                            }}
                            title="Renommer"
                            className="w-6 h-6 rounded hover:bg-slate-200 dark:hover:bg-[#263744] text-slate-500 hover:text-slate-800 dark:hover:text-white flex items-center justify-center cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteConversation(conv.id)}
                            title="Supprimer cette discussion"
                            className="w-6 h-6 rounded hover:bg-red-100 dark:hover:bg-red-950/50 text-slate-500 hover:text-red-600 dark:hover:text-red-400 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {conversations.length > 0 && (
            <div className="p-2 border-t border-slate-200 dark:border-[#293746]">
              {confirmClearAll ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleClearAllConversations()}
                    className="flex-1 h-7 px-2 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Confirmer suppression
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="h-7 px-2 rounded-md border border-slate-300 dark:border-[#293746] text-[11px] cursor-pointer"
                  >
                    Annuler
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="w-full h-7 px-2 rounded-md border border-slate-200 dark:border-[#293746] hover:border-red-300 dark:hover:border-red-800 text-[11px] font-medium text-slate-600 dark:text-[#9AAAB6] hover:text-red-600 dark:hover:text-red-400 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Vider tout l’historique</span>
                </button>
              )}
            </div>
          )}
        </aside>
      )}

      {/* =================================================================== */}
      {/* 2. ZONE PRINCIPALE DE DISCUSSION (STYLE MENU CRÉATION)              */}
      {/* =================================================================== */}
      <div className="flex-1 min-w-0 flex flex-col bg-white dark:bg-[#1B2632]">
        {/* Barre supérieure compacte : Historique + Robot bleu + Modèle + Crédits + Sécurité */}
        <div className="shrink-0 px-3 py-2 border-b border-slate-200 dark:border-[#293746] bg-slate-50/80 dark:bg-[#18222D] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setHistoryOpen((v) => !v)}
              title={historyOpen ? 'Masquer l’historique' : 'Afficher les discussions'}
              className="w-8 h-8 rounded-md border border-slate-200 dark:border-[#293746] bg-white dark:bg-[#141E27] hover:bg-slate-100 dark:hover:bg-[#263744] flex items-center justify-center text-slate-600 dark:text-[#9AAAB6] shrink-0 cursor-pointer"
            >
              {historyOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
            </button>
            <DelmasRobot size={24} variant="blue" floating />
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">
                {activeConversation ? activeConversation.title : 'IA Maintenance'}
              </div>
              <div className="text-[10.5px] text-slate-500 dark:text-[#7E94A6] flex items-center gap-1.5 truncate">
                <ShieldCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="truncate">Lecture seule · Accès complet à tous vos menus Maintenance</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Sélecteur de modèle piloté par le Tableau de Bord Admin */}
            <select
              value={selectedModelId}
              onChange={(e) => setSelectedModelId(e.target.value)}
              aria-label="Modèle IA Maintenance"
              title="Modèles IA configurés dans le Tableau de Bord StudyCloud"
              className="h-8 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs font-semibold max-w-[210px] outline-none focus:border-[#2457D6]"
            >
              {models.length === 0 ? (
                <option value="">Agent Delmas (Gemma 4)</option>
              ) : (
                models.map((m) => (
                  <option key={`${m.source}:${m.model_id}`} value={m.model_id}>
                    {m.nickname}
                  </option>
                ))
              )}
            </select>

            {creditsBalance !== null && (
              <button
                type="button"
                onClick={onOpenAiCredits}
                title="Votre solde de crédits IA StudyCloud"
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-slate-200 dark:border-[#293746] bg-white dark:bg-[#141E27] hover:bg-slate-100 dark:hover:bg-[#263744] text-[11px] font-semibold tabular-nums cursor-pointer"
              >
                <Coins className="w-3.5 h-3.5 text-amber-500" />
                <span>{creditsBalance.toFixed(1)} cr.</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowSafetyDetails((v) => !v)}
              title="Règles de sécurité et lecture seule"
              className={`h-8 px-2 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                showSafetyDetails
                  ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                  : 'border-slate-200 dark:border-[#293746] bg-white dark:bg-[#141E27] text-slate-600 dark:text-[#9AAAB6]'
              }`}
            >
              <Info className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sécurité</span>
            </button>
          </div>
        </div>

        {/* Bandeau sécurité repliable */}
        {showSafetyDetails && (
          <div className="shrink-0 px-3.5 py-2.5 bg-amber-50 dark:bg-amber-950/35 border-b border-amber-200 dark:border-amber-800/50 flex items-start gap-2.5 text-[11.5px]">
            <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 text-amber-900 dark:text-amber-200">
              <div className="font-bold">Protection Lecture Seule & Sécurité Industrielle</div>
              <p className="leading-relaxed">
                IA Maintenance consulte l’ensemble de vos menus (parc équipements, OT, DI, préventif, rondes, tableaux de suivi, stocks, fournisseurs, équipe & habilitations, factures, KPIs, GED) uniquement sur votre compte et en lecture seule. Elle ne peut jamais modifier la base de données, ne déclare jamais une machine sûre, n’autorise aucune remise en service et bloque toute tentative d’injection ou de détournement. Toutes vos discussions sont liées à votre stockage et supprimables à tout moment.
              </p>
            </div>
          </div>
        )}

        {/* Flux des messages */}
        <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-4">
          {loadingMsgs ? (
            <div className="h-full flex items-center justify-center text-xs text-slate-500 gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#2457D6]" />
              <span>Chargement de la discussion...</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="max-w-2xl mx-auto py-6 sm:py-10 text-center space-y-5">
              <div className="flex flex-col items-center gap-3">
                <DelmasRobot size={54} variant="blue" floating />
                <div>
                  <h2 className="text-base font-bold tracking-tight">Bonjour, je suis IA Maintenance</h2>
                  <p className="text-xs text-slate-500 dark:text-[#9AAAB6] mt-1 max-w-lg mx-auto leading-relaxed">
                    Posez-moi n’importe quelle question sur votre atelier : équipements, pannes, retards, stocks, équipe & habilitations, coûts, tableaux de suivi ou aide au diagnostic.
                  </p>
                </div>
                {activeModel && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/30 text-[11px] font-semibold text-[#2457D6] dark:text-blue-300">
                    <span>Moteur actif : {activeModel.nickname}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
                {STARTER_PROMPTS.map((sp) => (
                  <button
                    key={sp.label}
                    type="button"
                    onClick={() => void handleSend(sp.prompt, sp.mode)}
                    className="p-3 rounded-lg border border-slate-200 dark:border-[#293746] bg-slate-50/70 dark:bg-[#141E27] hover:border-[#2457D6] dark:hover:border-blue-400 transition-colors cursor-pointer space-y-1"
                  >
                    <div className="text-xs font-bold text-slate-800 dark:text-[#E7EDF2]">{sp.label}</div>
                    <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6] line-clamp-2">{sp.prompt}</div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-4">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex gap-2.5 ${isUser ? 'justify-end' : 'justify-start items-start'}`}
                  >
                    {!isUser && (
                      <div className="pt-0.5 shrink-0">
                        <DelmasRobot size={26} variant="blue" />
                      </div>
                    )}

                    <div
                      className={`max-w-[88%] sm:max-w-[82%] rounded-lg px-3.5 py-2.5 text-xs space-y-2.5 ${
                        isUser
                          ? 'bg-[#2457D6] text-white'
                          : msg.blockedBySafety
                          ? 'bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800/60 text-slate-800 dark:text-red-100'
                          : 'bg-slate-50 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746] text-slate-800 dark:text-[#E7EDF2]'
                      }`}
                    >
                      {!isUser && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-200/80 dark:border-[#293746]">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-[11px] text-[#2457D6] dark:text-blue-400">
                              IA Maintenance
                            </span>
                            {msg.modelLabel && (
                              <span className="px-1.5 py-0.5 rounded bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] text-[10px] font-medium text-slate-600 dark:text-[#9AAAB6]">
                                {msg.modelLabel}
                              </span>
                            )}
                            {msg.creditsUsed > 0 && (
                              <span className="text-[10px] text-slate-400 tabular-nums">
                                −{msg.creditsUsed.toFixed(2)} cr.
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopy(msg.id, msg.content)}
                            className="inline-flex items-center gap-1 text-[10.5px] text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" />
                                <span>Copié</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copier</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}

                      <div className="whitespace-pre-wrap leading-relaxed break-words">{msg.content}</div>

                      {!isUser && msg.sources && msg.sources.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10.5px]">
                          <span className="font-semibold text-slate-500 dark:text-[#7E94A6]">Sources atelier :</span>
                          {msg.sources.map((s, idx) => (
                            <span
                              key={idx}
                              className="px-1.5 py-0.5 rounded bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] text-slate-600 dark:text-[#C6D4DF]"
                            >
                              {s.type} · {s.ref} — {s.label}
                            </span>
                          ))}
                        </div>
                      )}

                      {!isUser && msg.draft && (
                        <div className="rounded-md bg-blue-50 dark:bg-blue-950/35 border border-blue-200 dark:border-blue-700/60 p-3 space-y-2">
                          <div className="text-[11px] font-bold text-[#1D46B3] dark:text-blue-300">
                            Brouillon préparé (validation humaine obligatoire) —{' '}
                            {msg.draft.type === 'REQUEST' ? 'Demande d’intervention (DI)' : 'Ordre de travail (OT)'}
                          </div>
                          <div className="text-[11.5px]">
                            <strong>{msg.draft.title}</strong> · {msg.draft.assetName} · Priorité {msg.draft.priority}
                          </div>
                          {confirmedDraftIds[msg.id] ? (
                            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Confirmé et transmis au formulaire.</span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleConfirmDraft(msg.id, msg.draft!)}
                              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-[11px] font-semibold cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>
                                {msg.draft.type === 'REQUEST'
                                  ? 'Confirmer et créer cette DI'
                                  : 'Confirmer et créer cet OT'}
                              </span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {sending && (
                <div className="flex items-start gap-2.5">
                  <DelmasRobot size={26} variant="blue" floating />
                  <div className="rounded-lg px-3.5 py-2.5 bg-slate-50 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746] text-xs text-slate-600 dark:text-[#9AAAB6] inline-flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2457D6]" />
                    <span>Analyse en cours sur vos données Maintenance...</span>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* =================================================================== */}
        {/* 3. BARRE D'ENVOI FIXE EN BAS (IDENTIQUE MENU CRÉATION)              */}
        {/* =================================================================== */}
        <div className="shrink-0 border-t border-slate-200 dark:border-[#293746] bg-slate-50/90 dark:bg-[#18222D] p-2.5 sm:p-3 space-y-2">
          {errorMsg && (
            <div className="rounded-md bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 px-3 py-2 text-xs text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{errorMsg}</span>
              </span>
              {insufficientCredits && onOpenAiCredits && (
                <button
                  type="button"
                  onClick={onOpenAiCredits}
                  className="h-7 px-2.5 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold cursor-pointer"
                >
                  Recharger mes crédits IA
                </button>
              )}
            </div>
          )}

          {/* Modes rapides */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'ANALYSE', label: 'Discussion & Analyse' },
                  { id: 'DIAGNOSTIC', label: 'Diagnostic panne' },
                  { id: 'DRAFT_OT', label: 'Brouillon DI / OT' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMode(tab.id)}
                  className={`h-7 px-2.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                    mode === tab.id
                      ? 'bg-[#2457D6] text-white border-[#2457D6]'
                      : 'bg-white dark:bg-[#141E27] border-slate-200 dark:border-[#293746] text-slate-600 dark:text-[#9AAAB6] hover:border-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="hidden sm:flex items-center gap-1.5 text-[10.5px] text-slate-500 dark:text-[#7E94A6]">
              <History className="w-3 h-3" />
              <span>Sauvegardé sur votre compte</span>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="flex items-end gap-2"
          >
            <textarea
              ref={textareaRef}
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Posez votre question à IA Maintenance (ex : Qui a une habilitation électrique ? Quels OT sont en retard ?)..."
              className="flex-1 min-h-[44px] max-h-32 px-3 py-2 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs outline-none focus:border-[#2457D6] dark:focus:border-blue-400 resize-y"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="h-11 px-4 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span className="hidden sm:inline">Envoyer</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
