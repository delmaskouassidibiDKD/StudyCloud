import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  MessageCircle,
  MessageSquare,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  User,
} from 'lucide-react';
import { lavaPressingApi } from '../../services/lavaPressingApi';
import { buildWhatsAppDirectUrl, formatDateFr } from './assets';
import { LpModal } from './LpModal';
import {
  LP_BTN_PRIMARY,
  LP_BTN_SECONDARY,
  LP_CARD,
  LP_INPUT,
  LP_LABEL,
  LpBanner,
  LpCustomerSearchSelect,
  LpEmptyState,
  LpPageHeader,
} from './LpUi';
import { LpCustomer, LpTenant } from './types';

interface MessagesPanelProps {
  tenant: LpTenant;
  onUnreadCountChange?: (count: number) => void;
  onRequestCreateCustomer?: () => void;
}

interface ConversationSummary {
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  customer_code: string;
  last_message: string;
  last_sender_type?: string;
  last_message_at?: string | null;
  unread_count: number;
}

interface ChatMessage {
  id: string;
  customer_id: string;
  order_id?: string;
  order_ref?: string;
  sender_type: string;
  sender_name: string;
  body: string;
  created_at: string;
}

export const MessagesPanel: React.FC<MessagesPanelProps> = ({
  tenant,
  onUnreadCountChange,
  onRequestCreateCustomer,
}) => {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [customers, setCustomers] = useState<LpCustomer[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [newChatModalOpen, setNewChatModalOpen] = useState(false);
  const [newChatCustomerId, setNewChatCustomerId] = useState('');

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const selectedIdRef = useRef<string>('');
  selectedIdRef.current = selectedCustomerId;

  const loadConversations = async (targetCustomerId?: string, silent = false) => {
    if (!silent) setLoading(true);
    try {
      const cid = targetCustomerId ?? selectedIdRef.current;
      const [msgRes, custRes] = await Promise.all([
        lavaPressingApi.proListMessages(cid || undefined),
        customers.length > 0
          ? Promise.resolve({ customers })
          : lavaPressingApi.listCustomers({ status: 'active' }).catch(() => ({ customers: [] })),
      ]);

      const nextConvs: ConversationSummary[] = msgRes?.conversations || [];
      setConversations(nextConvs);
      if (custRes?.customers) setCustomers(custRes.customers);
      if (onUnreadCountChange) onUnreadCountChange(Number(msgRes?.unread_count || 0));

      const effectiveCid = cid || nextConvs[0]?.customer_id || '';
      if (effectiveCid && !cid) {
        setSelectedCustomerId(effectiveCid);
        const threadRes = await lavaPressingApi.proListMessages(effectiveCid).catch(() => null);
        if (threadRes?.messages) setMessages(threadRes.messages);
      } else if (cid) {
        setMessages(msgRes?.messages || []);
      } else {
        setMessages([]);
      }
      setError('');
    } catch (err: any) {
      if (!silent) {
        setError(err?.message || 'Connexion momentanément indisponible.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadConversations();
    const timer = window.setInterval(() => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      loadConversations(selectedIdRef.current, true);
    }, 8000);
    return () => window.clearInterval(timer);
  }, []);

  const openThread = async (customerId: string) => {
    setSelectedCustomerId(customerId);
    setMobileShowThread(true);
    setError('');
    try {
      const res = await lavaPressingApi.proListMessages(customerId);
      setConversations(res?.conversations || []);
      setMessages(res?.messages || []);
      const conv = (res?.conversations || []).find((c: ConversationSummary) => c.customer_id === customerId);
      if (conv && Number(conv.unread_count || 0) > 0) {
        await lavaPressingApi.proMarkMessagesRead(customerId).catch(() => {});
        const refreshed = await lavaPressingApi.proListMessages(customerId).catch(() => null);
        if (refreshed) {
          setConversations(refreshed.conversations || []);
          setMessages(refreshed.messages || []);
          if (onUnreadCountChange) onUnreadCountChange(Number(refreshed.unread_count || 0));
        }
      } else if (onUnreadCountChange) {
        onUnreadCountChange(Number(res?.unread_count || 0));
      }
    } catch (err: any) {
      setError(err?.message || 'Connexion momentanément indisponible.');
    }
  };

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedCustomerId]);

  const activeConversation = useMemo(() => {
    if (!selectedCustomerId) return null;
    const fromConv = conversations.find((c) => c.customer_id === selectedCustomerId);
    if (fromConv) return fromConv;
    const cust = customers.find((c) => c.id === selectedCustomerId);
    if (!cust) return null;
    return {
      customer_id: cust.id,
      customer_name: `${cust.first_name || ''} ${cust.last_name || ''}`.trim() || 'Client',
      customer_phone: cust.phone || '',
      customer_code: cust.customer_code || '',
      last_message: 'Nouvelle discussion',
      unread_count: 0,
    };
  }, [conversations, customers, selectedCustomerId]);

  const allDisplayConversations = useMemo(() => {
    const list = [...conversations];
    if (
      activeConversation &&
      !list.some((c) => c.customer_id === activeConversation.customer_id)
    ) {
      list.unshift(activeConversation);
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (c) =>
        c.customer_name.toLowerCase().includes(q) ||
        c.customer_phone.toLowerCase().includes(q) ||
        c.customer_code.toLowerCase().includes(q) ||
        c.last_message.toLowerCase().includes(q)
    );
  }, [conversations, activeConversation, searchQuery]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !selectedCustomerId) return;
    setSending(true);
    setError('');
    try {
      await lavaPressingApi.proSendMessage({
        customer_id: selectedCustomerId,
        body: text,
      });
      setDraft('');
      await loadConversations(selectedCustomerId, true);
    } catch (err: any) {
      setError(err?.message || 'Impossible d’envoyer le message pour le moment.');
    } finally {
      setSending(false);
    }
  };

  const handleStartNewChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChatCustomerId) return;
    setNewChatModalOpen(false);
    const cid = newChatCustomerId;
    setNewChatCustomerId('');
    await openThread(cid);
    setNotice('Discussion ouverte. Écrivez votre message ci-dessous.');
    window.setTimeout(() => setNotice(''), 2500);
  };

  const whatsappShortcut = activeConversation?.customer_phone
    ? buildWhatsAppDirectUrl(
        activeConversation.customer_phone,
        `Bonjour ${activeConversation.customer_name}, ici ${tenant.name}.`
      )
    : '';

  return (
    <div className="space-y-5">
      <LpPageHeader
        title="Messagerie clients"
        subtitle="Recevez les messages envoyés depuis votre site client et répondez-leur en direct comme sur WhatsApp."
        actions={
          <>
            <button
              type="button"
              onClick={() => setNewChatModalOpen(true)}
              className={LP_BTN_PRIMARY}
            >
              <Plus className="w-4 h-4" />
              Nouvelle discussion
            </button>
            <button
              type="button"
              onClick={() => loadConversations(selectedCustomerId, false)}
              className="p-2.5 rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
              title="Actualiser les discussions"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </>
        }
      />

      {notice && <LpBanner tone="success" message={notice} onClose={() => setNotice('')} />}
      {error && <LpBanner tone="error" message={error} onClose={() => setError('')} />}

      <div className={`${LP_CARD} overflow-hidden flex h-[calc(100vh-245px)] min-h-[480px]`}>
        {/* Colonne gauche : Liste des discussions clients */}
        <aside
          className={`${
            mobileShowThread ? 'hidden lg:flex' : 'flex'
          } w-full lg:w-80 xl:w-96 shrink-0 flex-col border-r border-slate-300 bg-slate-50/70`}
        >
          <div className="p-3 border-b border-slate-200 bg-white">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher un client ou un message..."
                className={`${LP_INPUT} pl-9 py-1.5 text-xs`}
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
            {allDisplayConversations.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <div className="w-10 h-10 rounded-md bg-slate-100 border border-slate-200 text-slate-400 flex items-center justify-center mx-auto">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <div className="text-xs font-semibold text-slate-800">Aucune discussion pour le moment</div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Dès qu’un client vous écrit depuis votre site ou que vous démarrez une discussion, elle apparaît ici.
                </p>
                <button
                  type="button"
                  onClick={() => setNewChatModalOpen(true)}
                  className={LP_BTN_SECONDARY}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Écrire à un client
                </button>
              </div>
            ) : (
              allDisplayConversations.map((conv) => {
                const isActive = conv.customer_id === selectedCustomerId;
                return (
                  <button
                    key={conv.customer_id}
                    type="button"
                    onClick={() => openThread(conv.customer_id)}
                    className={`w-full px-3.5 py-3 text-left flex items-start gap-3 transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-orange-50/80 border-l-4 border-[#EA580C]'
                        : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-full bg-[#13293D] text-white font-bold text-xs flex items-center justify-center shrink-0">
                      {(conv.customer_name || 'C').slice(0, 2).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 truncate">
                          {conv.customer_name}
                        </span>
                        {conv.unread_count > 0 && (
                          <span className="rounded-full bg-[#EA580C] text-white px-1.5 py-0.5 text-[10px] font-bold tabular-nums shrink-0">
                            {conv.unread_count}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 truncate mt-0.5">
                        {conv.last_sender_type === 'staff' ? 'Vous : ' : ''}
                        {conv.last_message}
                      </p>
                      <div className="flex items-center justify-between gap-2 mt-1 text-[10px] text-slate-400 tabular-nums">
                        <span className="truncate">{conv.customer_phone || conv.customer_code}</span>
                        {conv.last_message_at && (
                          <span className="shrink-0">{formatDateFr(conv.last_message_at, true)}</span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Colonne droite : Fil de discussion en direct */}
        <section
          className={`${
            mobileShowThread ? 'flex' : 'hidden lg:flex'
          } flex-1 flex-col min-w-0 bg-[#F4F1EC]`}
        >
          {activeConversation ? (
            <>
              <div className="px-4 py-3 border-b border-slate-300 bg-white flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileShowThread(false)}
                    className="lg:hidden p-1.5 rounded-md border border-slate-300 text-slate-600 hover:bg-slate-50 cursor-pointer"
                    aria-label="Retour aux discussions"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="w-9 h-9 rounded-full bg-[#13293D] text-white font-bold text-xs flex items-center justify-center shrink-0">
                    {(activeConversation.customer_name || 'C').slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {activeConversation.customer_name}
                    </div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-2 truncate tabular-nums">
                      {activeConversation.customer_phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3 h-3" />
                          {activeConversation.customer_phone}
                        </span>
                      )}
                      {activeConversation.customer_code && (
                        <span className="font-mono text-slate-400">{activeConversation.customer_code}</span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {whatsappShortcut && (
                    <a
                      href={whatsappShortcut}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors"
                      title="Ouvrir aussi sur WhatsApp"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">WhatsApp</span>
                    </a>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-2.5">
                {messages.length === 0 ? (
                  <div className="my-10 mx-auto max-w-sm rounded-lg border border-slate-300 bg-white px-4 py-3.5 text-center text-xs text-slate-600 shadow-xs">
                    Démarrez la conversation avec{' '}
                    <strong className="text-slate-900">{activeConversation.customer_name}</strong>. Vos réponses apparaîtront directement dans son espace client sur le site.
                  </div>
                ) : (
                  messages.map((m) => {
                    const isStaff = m.sender_type !== 'customer';
                    return (
                      <div key={m.id} className={`flex ${isStaff ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[82%] sm:max-w-[68%] px-3.5 py-2 text-[13px] space-y-0.5 shadow-xs ${
                            isStaff
                              ? 'rounded-xl rounded-br-sm bg-[#13293D] text-white'
                              : 'rounded-xl rounded-bl-sm bg-white border border-slate-200 text-slate-900'
                          }`}
                        >
                          <div
                            className={`text-[10px] font-bold ${
                              isStaff ? 'text-[#FDBA74]' : 'text-[#EA580C]'
                            }`}
                          >
                            {isStaff ? m.sender_name || tenant.name : activeConversation.customer_name}
                            {m.order_ref ? ` · ${m.order_ref}` : ''}
                          </div>
                          <p className="whitespace-pre-wrap leading-relaxed break-words">{m.body}</p>
                          <div
                            className={`text-[10px] text-right tabular-nums ${
                              isStaff ? 'text-slate-300' : 'text-slate-400'
                            }`}
                          >
                            {formatDateFr(m.created_at, true)}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              <form onSubmit={handleSend} className="p-3 bg-white border-t border-slate-300 shrink-0">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder={`Répondre à ${activeConversation.customer_name}...`}
                    className={`${LP_INPUT} py-2.5`}
                  />
                  <button
                    type="submit"
                    disabled={sending || !draft.trim()}
                    className={`${LP_BTN_PRIMARY} py-2.5 px-4 shrink-0 disabled:opacity-45`}
                  >
                    <Send className="w-4 h-4" />
                    <span className="hidden sm:inline">{sending ? 'Envoi...' : 'Envoyer'}</span>
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center p-6">
              <LpEmptyState
                icon={<User className="w-5 h-5" />}
                title="Sélectionnez une discussion"
                description="Choisissez un client dans la liste à gauche ou démarrez une nouvelle conversation."
                action={
                  <button
                    type="button"
                    onClick={() => setNewChatModalOpen(true)}
                    className={LP_BTN_PRIMARY}
                  >
                    <Plus className="w-4 h-4" />
                    Nouvelle discussion
                  </button>
                }
              />
            </div>
          )}
        </section>
      </div>

      <LpModal
        open={newChatModalOpen}
        onClose={() => setNewChatModalOpen(false)}
        title="Démarrer une discussion"
        subtitle="Choisissez un client enregistré pour lui écrire en direct sur son espace client."
        icon={<MessageSquare className="w-5 h-5" />}
        maxWidth="md"
      >
        <form onSubmit={handleStartNewChat} className="space-y-4">
          <div>
            <label className={LP_LABEL}>Client *</label>
            <LpCustomerSearchSelect
              customers={customers}
              value={newChatCustomerId}
              onChange={setNewChatCustomerId}
              required
              onAddCustomer={
                onRequestCreateCustomer
                  ? () => {
                      setNewChatModalOpen(false);
                      onRequestCreateCustomer();
                    }
                  : undefined
              }
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={() => setNewChatModalOpen(false)} className={LP_BTN_SECONDARY}>
              Annuler
            </button>
            <button type="submit" disabled={!newChatCustomerId} className={LP_BTN_PRIMARY}>
              Ouvrir la discussion
            </button>
          </div>
        </form>
      </LpModal>
    </div>
  );
};
