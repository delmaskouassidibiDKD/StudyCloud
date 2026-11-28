import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ArrowLeft,
  Bell,
  Mail,
  Flag,
  MessageSquare,
  Headphones,
  Search,
  Trash2,
  CheckCheck,
  RefreshCw,
  Clock,
  ChevronDown,
  ChevronUp,
  Send,
  Image as ImageIcon,
  X,
  Menu,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Loader2,
  Lock,
} from 'lucide-react';
import { StudyCloudAPI } from '../services/api';
import { useBackHandler } from '../services/backNavigation';

export type NotificationSidebarSection = 'all' | 'email' | 'moderation' | 'team' | 'support';

interface NotificationsViewProps {
  onBack: () => void;
  initialSection?: NotificationSidebarSection;
}

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function formatRelativeDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : iso.replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diffSec < 60) return "À l'instant";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Il y a ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `Il y a ${diffH} h`;
  const diffD = Math.floor(diffH / 24);
  if (diffD < 7) return `Il y a ${diffD} j`;
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

function getCategoryMeta(cat?: string) {
  const c = String(cat || 'general').toLowerCase();
  if (c === 'email' || c === 'billing') {
    return { label: 'Copie Email', bg: 'bg-sky-100 dark:bg-sky-500/20 text-sky-800 dark:text-sky-300 border-sky-300 dark:border-sky-500/40' };
  }
  if (c === 'moderation') {
    return { label: 'Modération', bg: 'bg-rose-100 dark:bg-rose-500/20 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-500/40' };
  }
  if (c === 'support') {
    return { label: 'Service client', bg: 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40' };
  }
  if (c === 'team') {
    return { label: 'Équipe StudyCloud', bg: 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-500/40' };
  }
  return { label: 'Notification', bg: 'bg-stone-100 dark:bg-slate-700 text-stone-700 dark:text-slate-200 border-stone-300 dark:border-slate-600' };
}

function getReportStatusBadge(status?: string) {
  if (status === 'resolved') {
    return { label: 'Traité', cls: 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40' };
  }
  if (status === 'quarantined') {
    return { label: 'En vérification', cls: 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-500/40' };
  }
  if (status === 'dismissed') {
    return { label: 'Vérifié / Classé', cls: 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600' };
  }
  return { label: 'En attente', cls: 'bg-sky-100 dark:bg-sky-500/20 text-sky-800 dark:text-sky-300 border-sky-300 dark:border-sky-500/40' };
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  onBack,
  initialSection = 'all',
}) => {
  const userId = localStorage.getItem('unifolder_user_id') || '';

  const [activeSection, setActiveSection] = useState<NotificationSidebarSection>(() => {
    try {
      const requested = localStorage.getItem('studycloud_notifications_section') as NotificationSidebarSection | null;
      if (requested && ['all', 'email', 'moderation', 'team', 'support'].includes(requested)) {
        localStorage.removeItem('studycloud_notifications_section');
        return requested;
      }
    } catch {}
    return initialSection;
  });

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Données D1
  const [notifications, setNotifications] = useState<any[]>([]);
  const [byCategory, setByCategory] = useState<Record<string, { total: number; unread: number }>>({});
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadSupport, setUnreadSupport] = useState(0);
  const [isLoadingNotifs, setIsLoadingNotifs] = useState(true);

  // Signalements (onglet Modération)
  const [sentReports, setSentReports] = useState<any[]>([]);
  const [moderationDecisions, setModerationDecisions] = useState<any[]>([]);

  // Conversations Support (onglet Service client)
  const [conversations, setConversations] = useState<any[]>([]);
  const [supportAutoExpireDays, setSupportAutoExpireDays] = useState<number>(0);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [showNewTicketForm, setShowNewTicketForm] = useState(false);

  // Nouveau ticket support
  const [newSubject, setNewSubject] = useState('');
  const [newCategory, setNewCategory] = useState('support');
  const [newBody, setNewBody] = useState('');
  const [newImageFile, setNewImageFile] = useState<{ base64: string; name: string } | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [isSendingTicket, setIsSendingTicket] = useState(false);
  const newTicketFileRef = useRef<HTMLInputElement>(null);

  // Réponse dans une conversation
  const [replyText, setReplyText] = useState('');
  const [replyImageFile, setReplyImageFile] = useState<{ base64: string; name: string } | null>(null);
  const [replyImageError, setReplyImageError] = useState<string | null>(null);
  const [isSendingReply, setIsSendingReply] = useState(false);
  const replyFileRef = useRef<HTMLInputElement>(null);

  // Lightbox image
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);

  useBackHandler(Boolean(lightboxImageUrl), () => setLightboxImageUrl(null), 'notif-lightbox');
  useBackHandler(mobileSidebarOpen, () => setMobileSidebarOpen(false), 'notif-mobile-sidebar');

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 3200);
  }, []);

  const broadcastUnreadSync = () => {
    window.dispatchEvent(new Event('studycloud_notifications_updated'));
  };

  const loadAllData = useCallback(async () => {
    if (!userId || userId === 'default-user') {
      setIsLoadingNotifs(false);
      return;
    }
    setIsLoadingNotifs(true);
    try {
      const [notifRes, reportsRes, convRes] = await Promise.all([
        StudyCloudAPI.getNotifications(userId, 'recent').catch(() => ({ success: false, data: [], unreadCount: 0 })),
        StudyCloudAPI.getMyReports(userId).catch(() => ({ success: false, sentReports: [], moderationDecisions: [] })),
        StudyCloudAPI.getSupportConversations(userId).catch(() => ({ success: false, data: [], supportAutoExpireDays: 0 })),
      ]);

      if (notifRes?.success) {
        setNotifications(Array.isArray(notifRes.data) ? notifRes.data : []);
        setUnreadNotifications(Number(notifRes.unreadCount || 0));
        setUnreadSupport(Number((notifRes as any).unreadSupport || 0));
        setByCategory((notifRes as any).byCategory || {});
      }
      if (reportsRes?.success) {
        setSentReports(Array.isArray(reportsRes.sentReports) ? reportsRes.sentReports : []);
        setModerationDecisions(Array.isArray(reportsRes.moderationDecisions) ? reportsRes.moderationDecisions : []);
      }
      if (convRes?.success) {
        const list = Array.isArray(convRes.data) ? convRes.data : [];
        setConversations(list);
        setSupportAutoExpireDays(Number(convRes.supportAutoExpireDays || 0));
        const unreadConv = list.filter((c: any) => Number(c.unread_by_user || 0) > 0).length;
        setUnreadSupport(unreadConv);
      }
    } finally {
      setIsLoadingNotifs(false);
    }
  }, [userId]);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  // Validation stricte côté client : UNIQUEMENT JPG / PNG / WEBP <= 5 Mo
  const handleSelectStrictImage = (
    file: File | null | undefined,
    onValid: (res: { base64: string; name: string }) => void,
    onError: (err: string) => void
  ) => {
    if (!file) return;
    const lowerName = (file.name || '').toLowerCase();
    const mime = (file.type || '').toLowerCase();
    const validExt = /\.(jpe?g|png|webp)$/i.test(lowerName);
    if (!ALLOWED_IMAGE_MIMES.has(mime) || !validExt || mime.includes('svg')) {
      onError('Format bloqué : seules les images JPG, PNG ou WEBP sont autorisées. Aucun autre fichier n’est accepté.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      onError('Image trop volumineuse (maximum 5 Mo autorisé).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const b64 = String(reader.result || '');
      if (!b64.startsWith('data:image/')) {
        onError('Fichier image invalide.');
        return;
      }
      onValid({ base64: b64, name: file.name });
    };
    reader.readAsDataURL(file);
  };

  const handleMarkSingleRead = async (notif: any) => {
    if (!notif || Number(notif.is_read) === 1) return;
    setNotifications((prev) => prev.map((n) => (n.id === notif.id ? { ...n, is_read: 1 } : n)));
    setUnreadNotifications((prev) => Math.max(0, prev - 1));
    await StudyCloudAPI.markNotificationAsRead(userId, notif.id, false).catch(() => {});
    broadcastUnreadSync();
  };

  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    setUnreadNotifications(0);
    await StudyCloudAPI.markNotificationAsRead(userId, undefined, true).catch(() => {});
    broadcastUnreadSync();
    showToast('Toutes les notifications ont été marquées comme lues.');
  };

  const handleDeleteNotification = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const target = notifications.find((n) => n.id === id);
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    if (target && Number(target.is_read) === 0) {
      setUnreadNotifications((prev) => Math.max(0, prev - 1));
    }
    await StudyCloudAPI.deleteNotification(userId, id, false).catch(() => {});
    broadcastUnreadSync();
  };

  const handleClearCategory = async () => {
    const label =
      activeSection === 'all'
        ? 'toutes vos notifications'
        : activeSection === 'email'
        ? 'toutes les copies d’emails'
        : activeSection === 'moderation'
        ? 'les alertes de modération'
        : 'les messages de l’équipe';
    if (!window.confirm(`Voulez-vous vraiment effacer ${label} ?`)) return;

    const categoryParam = activeSection === 'all' ? undefined : activeSection;
    await StudyCloudAPI.deleteNotification(userId, undefined, true, categoryParam).catch(() => {});
    await loadAllData();
    broadcastUnreadSync();
    showToast('Notifications effacées.');
  };

  const handleOpenConversation = async (conv: any) => {
    setSelectedConvId(conv.id);
    setShowNewTicketForm(false);
    if (Number(conv.unread_by_user || 0) > 0) {
      setConversations((prev) => prev.map((c) => (c.id === conv.id ? { ...c, unread_by_user: 0 } : c)));
      setUnreadSupport((prev) => Math.max(0, prev - 1));
      await StudyCloudAPI.markSupportConversationRead(conv.id, userId).catch(() => {});
      broadcastUnreadSync();
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBody.trim() && !newImageFile) {
      setImageError('Veuillez écrire votre message ou joindre une capture image.');
      return;
    }
    setIsSendingTicket(true);
    setImageError(null);
    try {
      const res: any = await StudyCloudAPI.createSupportConversation({
        userId,
        subject: newSubject.trim() || 'Demande au service client',
        category: newCategory,
        body: newBody.trim(),
        imageBase64: newImageFile?.base64,
        imageName: newImageFile?.name,
      });
      if (res?.success) {
        setNewSubject('');
        setNewBody('');
        setNewImageFile(null);
        setShowNewTicketForm(false);
        await loadAllData();
        if (res.conversationId) setSelectedConvId(res.conversationId);
        showToast('Message envoyé au service client StudyCloud.');
      } else {
        setImageError(res?.error || "Échec de l'envoi du message.");
      }
    } catch (err: any) {
      setImageError(err?.message || 'Erreur réseau lors de l’envoi.');
    } finally {
      setIsSendingTicket(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConvId) return;
    if (!replyText.trim() && !replyImageFile) return;
    setIsSendingReply(true);
    setReplyImageError(null);
    try {
      const res: any = await StudyCloudAPI.replySupportConversation(selectedConvId, {
        userId,
        body: replyText.trim(),
        imageBase64: replyImageFile?.base64,
        imageName: replyImageFile?.name,
      });
      if (res?.success) {
        setReplyText('');
        setReplyImageFile(null);
        await loadAllData();
        showToast('Réponse envoyée.');
      } else {
        setReplyImageError(res?.error || "Impossible d'envoyer la réponse.");
      }
    } catch (err: any) {
      setReplyImageError(err?.message || 'Erreur réseau.');
    } finally {
      setIsSendingReply(false);
    }
  };

  const openContestInSupport = (subjectTitle: string, detailText?: string) => {
    setActiveSection('support');
    setShowNewTicketForm(true);
    setSelectedConvId(null);
    setNewCategory('moderation');
    setNewSubject(`Contestation / Question : ${subjectTitle}`);
    setNewBody(detailText || '');
  };

  // Filtrage des notifications selon la section de la barre latérale
  const filteredNotifications = notifications.filter((n) => {
    const cat = String(n.category || n.type || 'general').toLowerCase();
    if (activeSection === 'email' && cat !== 'email' && cat !== 'billing' && !n.source_email_subject) return false;
    if (activeSection === 'moderation' && cat !== 'moderation' && !String(n.type || '').includes('report')) return false;
    if (activeSection === 'team' && cat !== 'team') return false;
    if (onlyUnread && Number(n.is_read) === 1) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const hay = `${n.title || ''} ${n.description || ''} ${n.item_ref || ''} ${n.source_email_subject || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const activeConversation = conversations.find((c) => c.id === selectedConvId) || null;

  const sidebarItems: Array<{
    id: NotificationSidebarSection;
    label: string;
    subtitle: string;
    Icon: any;
    badge: number;
    colorClass: string;
  }> = [
    {
      id: 'all',
      label: 'Boîte de réception',
      subtitle: 'Toutes les alertes',
      Icon: Bell,
      badge: unreadNotifications,
      colorClass: 'text-orange-500',
    },
    {
      id: 'email',
      label: 'Copies d’emails',
      subtitle: 'Miroir de vos emails',
      Icon: Mail,
      badge: (byCategory.email?.unread || 0) + (byCategory.billing?.unread || 0),
      colorClass: 'text-sky-500',
    },
    {
      id: 'moderation',
      label: 'Signalements',
      subtitle: 'Suivi & modération',
      Icon: Flag,
      badge: byCategory.moderation?.unread || 0,
      colorClass: 'text-rose-500',
    },
    {
      id: 'team',
      label: 'Messages équipe',
      subtitle: 'Annonces & réponses',
      Icon: MessageSquare,
      badge: byCategory.team?.unread || 0,
      colorClass: 'text-amber-500',
    },
    {
      id: 'support',
      label: 'Service client',
      subtitle: 'Écrire & discuter',
      Icon: Headphones,
      badge: unreadSupport,
      colorClass: 'text-emerald-500',
    },
  ];

  const renderSidebarList = () => (
    <div className="flex flex-col h-full bg-[#FDFBF7] dark:bg-[#0d1323] border-r border-stone-200/90 dark:border-slate-800 select-none">
      <div className="p-3.5 border-b border-stone-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-orange-500 to-rose-500 text-white flex items-center justify-center shadow-sm shrink-0">
            <Bell className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs font-black text-stone-900 dark:text-white truncate">Centre Notifications</h2>
            <p className="text-[10px] text-stone-500 dark:text-slate-400 truncate">Emails, signalements & support</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileSidebarOpen(false)}
          className="md:hidden p-1.5 rounded-lg text-stone-500 dark:text-slate-400 hover:bg-stone-200 dark:hover:bg-slate-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-2.5 flex-1 overflow-y-auto space-y-1">
        {sidebarItems.map((item) => {
          const isActive = activeSection === item.id;
          const Icon = item.Icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveSection(item.id);
                setMobileSidebarOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left transition-all cursor-pointer border ${
                isActive
                  ? 'bg-orange-500/12 dark:bg-orange-500/15 border-orange-400/60 dark:border-orange-500/40 text-stone-900 dark:text-white shadow-xs'
                  : 'border-transparent hover:bg-stone-100 dark:hover:bg-slate-800/70 text-stone-700 dark:text-slate-300'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${isActive ? 'bg-white dark:bg-slate-900 shadow-xs' : 'bg-stone-100 dark:bg-slate-800/90'}`}>
                  <Icon className={`w-4 h-4 ${item.colorClass}`} />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold leading-tight truncate">{item.label}</div>
                  <div className="text-[10px] text-stone-500 dark:text-slate-400 leading-tight truncate mt-0.5">{item.subtitle}</div>
                </div>
              </div>
              {item.badge > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black shrink-0 shadow-xs">
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </button>
          );
        })}

        <div className="pt-3 mt-3 border-t border-stone-200/80 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              setActiveSection('support');
              setShowNewTicketForm(true);
              setSelectedConvId(null);
              setMobileSidebarOpen(false);
            }}
            className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-orange-600 to-rose-600 hover:from-orange-700 hover:to-rose-700 text-white text-xs font-black shadow-md flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Contacter le service client</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 md:left-64 z-40 bg-[#FDFBF7] dark:bg-[#0b0f19] text-stone-900 dark:text-white flex flex-col overflow-hidden animate-fadeIn">
      {/* En-tête supérieur compact (style Mes fichiers) */}
      <header className="h-13 shrink-0 bg-white/95 dark:bg-[#070a13]/95 backdrop-blur-md border-b border-stone-200 dark:border-slate-800 px-3 sm:px-5 flex items-center justify-between gap-2 z-30">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-900 dark:text-white font-bold text-xs rounded-xl border border-stone-300 dark:border-slate-700 transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Retour</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            className="md:hidden p-1.5 rounded-xl bg-stone-100 dark:bg-slate-800 border border-stone-300 dark:border-slate-700 text-stone-800 dark:text-white cursor-pointer shrink-0"
            title="Ouvrir les catégories"
          >
            <Menu className="w-4 h-4" />
          </button>

          <h1 className="text-sm sm:text-base font-black text-stone-900 dark:text-white truncate">
            {sidebarItems.find((s) => s.id === activeSection)?.label || 'Notifications'}
          </h1>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => loadAllData()}
            disabled={isLoadingNotifs}
            className="p-2 rounded-xl bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200 border border-stone-300 dark:border-slate-700 transition cursor-pointer"
            title="Actualiser"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingNotifs ? 'animate-spin text-orange-500' : ''}`} />
          </button>

          {activeSection !== 'support' && unreadNotifications > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/35 text-[11px] font-bold transition cursor-pointer"
              title="Tout marquer comme lu"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Tout lire</span>
            </button>
          )}

          {activeSection !== 'support' && filteredNotifications.length > 0 && (
            <button
              type="button"
              onClick={handleClearCategory}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/35 text-[11px] font-bold transition cursor-pointer"
              title="Effacer cette section"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Vider</span>
            </button>
          )}
        </div>
      </header>

      {/* Corps split-view style « Mes fichiers » : Barre latérale gauche + Contenu droite */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Barre latérale Bureau */}
        <aside className="hidden md:block w-64 shrink-0 h-full overflow-hidden">
          {renderSidebarList()}
        </aside>

        {/* Tiroir Mobile */}
        {mobileSidebarOpen && (
          <div className="md:hidden fixed inset-0 z-50 flex">
            <div className="w-72 max-w-[82vw] h-full shadow-2xl">{renderSidebarList()}</div>
            <div className="flex-1 bg-black/50 backdrop-blur-xs" onClick={() => setMobileSidebarOpen(false)} />
          </div>
        )}

        {/* Panneau principal droite */}
        <main className="flex-1 min-w-0 h-full overflow-y-auto bg-[#FAF8F5] dark:bg-[#0b0f19] p-3 sm:p-5 pb-24">
          {toastMsg && (
            <div className="mb-3 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold shadow-md flex items-center justify-between">
              <span>{toastMsg}</span>
              <button type="button" onClick={() => setToastMsg(null)} className="ml-2 cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* VUE SERVICE CLIENT (SUPPORT) */}
          {activeSection === 'support' ? (
            <div className="max-w-5xl mx-auto space-y-4">
              <div className="p-4 rounded-2xl bg-white dark:bg-[#111a2e] border border-stone-200 dark:border-slate-700/80 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm sm:text-base font-black text-stone-900 dark:text-white flex items-center gap-2">
                    <Headphones className="w-4 h-4 text-emerald-500" />
                    Service client &amp; Messagerie directe
                  </h2>
                  <p className="text-xs text-stone-500 dark:text-slate-400 mt-0.5">
                    Écrivez directement au tableau de bord StudyCloud (captures images JPG/PNG/WEBP uniquement).
                  </p>
                  <p className="text-[11px] text-amber-700 dark:text-amber-300 font-semibold mt-1 flex items-center gap-1">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>
                      Les échanges Support sont conservés par le service client
                      {supportAutoExpireDays > 0
                        ? ` (disparition automatique ${supportAutoExpireDays} jour(s) après réponse de l’équipe).`
                        : ' et ne peuvent être effacés que par l’administration.'}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowNewTicketForm(true);
                    setSelectedConvId(null);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-orange-600 to-rose-600 hover:from-orange-700 hover:to-rose-700 text-white text-xs font-black shadow-md flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Nouveau message</span>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Liste des conversations */}
                <div className="lg:col-span-4 space-y-2">
                  <div className="text-[11px] font-black uppercase tracking-wider text-stone-500 dark:text-slate-400 px-1">
                    Mes discussions ({conversations.length})
                  </div>
                  {conversations.length === 0 ? (
                    <div className="p-6 rounded-2xl bg-white dark:bg-[#111a2e] border border-stone-200 dark:border-slate-700 text-center space-y-2">
                      <Headphones className="w-8 h-8 text-stone-400 mx-auto" />
                      <p className="text-xs font-bold text-stone-700 dark:text-slate-300">Aucune discussion ouverte</p>
                      <p className="text-[11px] text-stone-500 dark:text-slate-400">
                        Cliquez sur « Nouveau message » pour contacter notre équipe.
                      </p>
                    </div>
                  ) : (
                    conversations.map((conv) => {
                      const active = selectedConvId === conv.id && !showNewTicketForm;
                      const hasUnread = Number(conv.unread_by_user || 0) > 0;
                      return (
                        <button
                          key={conv.id}
                          type="button"
                          onClick={() => handleOpenConversation(conv)}
                          className={`w-full p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                            active
                              ? 'bg-orange-50 dark:bg-orange-500/15 border-orange-400 dark:border-orange-500/60 shadow-sm'
                              : 'bg-white dark:bg-[#111a2e] border-stone-200 dark:border-slate-700/80 hover:border-stone-400 dark:hover:border-slate-500'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-xs font-black text-stone-900 dark:text-white truncate">{conv.subject}</span>
                            {hasUnread && (
                              <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[9.5px] font-black shrink-0">
                                Réponse
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-stone-500 dark:text-slate-400 line-clamp-1">
                            {conv.last_message_preview || 'Conversation'}
                          </p>
                          <div className="flex items-center justify-between mt-2 text-[10px]">
                            <span className={`px-2 py-0.5 rounded-full font-bold ${
                              conv.status === 'resolved'
                                ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                : conv.status === 'replied'
                                ? 'bg-sky-100 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300'
                                : 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300'
                            }`}>
                              {conv.status === 'resolved' ? 'Résolu' : conv.status === 'replied' ? 'Répondu' : 'En attente'}
                            </span>
                            <span className="text-stone-400 dark:text-slate-500">{formatRelativeDate(conv.last_message_at)}</span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Panneau droit : Nouveau message OU Fil de conversation */}
                <div className="lg:col-span-8">
                  {showNewTicketForm || !activeConversation ? (
                    <form
                      onSubmit={handleCreateTicket}
                      className="p-5 rounded-2xl bg-white dark:bg-[#111a2e] border border-stone-200 dark:border-slate-700/80 shadow-xs space-y-4"
                    >
                      <div className="flex items-center justify-between border-b border-stone-200 dark:border-slate-800 pb-3">
                        <h3 className="text-sm font-black text-stone-900 dark:text-white">
                          Envoyer un message au service client
                        </h3>
                        {conversations.length > 0 && showNewTicketForm && (
                          <button
                            type="button"
                            onClick={() => setShowNewTicketForm(false)}
                            className="text-xs font-bold text-stone-500 hover:text-stone-800 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                          >
                            Annuler
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-extrabold text-stone-700 dark:text-slate-300 mb-1">
                            Catégorie
                          </label>
                          <select
                            value={newCategory}
                            onChange={(e) => setNewCategory(e.target.value)}
                            className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-stone-900 dark:text-white outline-none"
                          >
                            <option value="support">Aide générale</option>
                            <option value="billing">Paiement &amp; Abonnement</option>
                            <option value="shop">Ma Boutique / Marketplace</option>
                            <option value="moderation">Signalement / Contestation</option>
                            <option value="bug">Problème technique</option>
                            <option value="other">Autre demande</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-extrabold text-stone-700 dark:text-slate-300 mb-1">
                            Objet
                          </label>
                          <input
                            type="text"
                            value={newSubject}
                            onChange={(e) => setNewSubject(e.target.value)}
                            placeholder="Ex : Question sur mon abonnement..."
                            maxLength={140}
                            className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-900 px-3 py-2 text-xs text-stone-900 dark:text-white outline-none focus:border-orange-500"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-extrabold text-stone-700 dark:text-slate-300 mb-1">
                          Votre message
                        </label>
                        <textarea
                          rows={5}
                          value={newBody}
                          onChange={(e) => setNewBody(e.target.value)}
                          placeholder="Expliquez clairement votre demande afin que notre équipe puisse vous aider rapidement..."
                          className="w-full rounded-xl border border-stone-300 dark:border-slate-700 bg-stone-50 dark:bg-slate-900 p-3 text-xs sm:text-sm text-stone-900 dark:text-white outline-none focus:border-orange-500 resize-none"
                        />
                      </div>

                      {/* Pièce jointe IMAGE UNIQUEMENT */}
                      <div className="space-y-2">
                        <input
                          ref={newTicketFileRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            setImageError(null);
                            handleSelectStrictImage(
                              f,
                              (img) => setNewImageFile(img),
                              (err) => setImageError(err)
                            );
                            e.target.value = '';
                          }}
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => newTicketFileRef.current?.click()}
                            className="px-3 py-2 rounded-xl bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-200 border border-stone-300 dark:border-slate-600 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <ImageIcon className="w-4 h-4 text-sky-500" />
                            <span>Joindre une image (JPG/PNG/WEBP uniquement)</span>
                          </button>
                          {newImageFile && (
                            <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-700 text-xs">
                              <img src={newImageFile.base64} alt="Aperçu" className="w-7 h-7 rounded object-cover" />
                              <span className="truncate max-w-[160px] font-semibold text-sky-800 dark:text-sky-200">{newImageFile.name}</span>
                              <button type="button" onClick={() => setNewImageFile(null)} className="text-rose-500 cursor-pointer">
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                        {imageError && (
                          <p className="text-xs font-bold text-red-600 dark:text-red-400 flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>{imageError}</span>
                          </p>
                        )}
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={isSendingTicket || (!newBody.trim() && !newImageFile)}
                          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-orange-600 to-rose-600 hover:from-orange-700 hover:to-rose-700 disabled:opacity-50 text-white text-xs sm:text-sm font-black shadow-md flex items-center gap-2 cursor-pointer"
                        >
                          {isSendingTicket ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                          <span>{isSendingTicket ? 'Envoi...' : 'Envoyer au service client'}</span>
                        </button>
                      </div>
                    </form>
                  ) : (
                    /* Fil de discussion actif */
                    <div className="rounded-2xl bg-white dark:bg-[#111a2e] border border-stone-200 dark:border-slate-700/80 shadow-xs flex flex-col overflow-hidden min-h-[420px]">
                      <div className="px-4 py-3 border-b border-stone-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-stone-50/70 dark:bg-slate-900/60">
                        <div className="min-w-0">
                          <h3 className="text-sm font-black text-stone-900 dark:text-white truncate">{activeConversation.subject}</h3>
                          <p className="text-[10.5px] text-stone-500 dark:text-slate-400">
                            Ouverte {formatRelativeDate(activeConversation.created_at)} · Statut :{' '}
                            <strong>{activeConversation.status === 'resolved' ? 'Résolu' : activeConversation.status === 'replied' ? 'Répondu par le support' : 'En attente de réponse'}</strong>
                          </p>
                        </div>
                      </div>

                      <div className="flex-1 p-4 space-y-3 overflow-y-auto max-h-[50vh]">
                        {(activeConversation.messages || []).map((m: any) => {
                          const isAdmin = m.sender_role === 'admin';
                          return (
                            <div key={m.id} className={`flex ${isAdmin ? 'justify-start' : 'justify-end'}`}>
                              <div
                                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm shadow-2xs ${
                                  isAdmin
                                    ? 'bg-stone-100 dark:bg-slate-800 text-stone-900 dark:text-slate-100 border border-stone-200 dark:border-slate-700 rounded-tl-sm'
                                    : 'bg-gradient-to-br from-orange-600 to-rose-600 text-white rounded-tr-sm'
                                }`}
                              >
                                <div className={`text-[10px] font-black mb-1 flex items-center justify-between gap-3 ${isAdmin ? 'text-orange-600 dark:text-orange-400' : 'text-orange-100'}`}>
                                  <span>{isAdmin ? 'Équipe StudyCloud' : 'Vous'}</span>
                                  <span className="font-normal opacity-75">{formatRelativeDate(m.created_at)}</span>
                                </div>
                                {m.body && <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>}
                                {m.image_url && (
                                  <img
                                    src={m.image_url}
                                    alt="Capture jointe"
                                    onClick={() => setLightboxImageUrl(m.image_url)}
                                    className="mt-2 max-h-56 rounded-xl border border-black/15 cursor-pointer hover:opacity-90 transition object-contain bg-black/10"
                                  />
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Zone de réponse utilisateur */}
                      <form onSubmit={handleSendReply} className="p-3 border-t border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-900/60 space-y-2">
                        {replyImageFile && (
                          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-700 text-xs w-fit">
                            <img src={replyImageFile.base64} alt="Aperçu" className="w-8 h-8 rounded object-cover" />
                            <span className="font-semibold text-sky-800 dark:text-sky-200 truncate max-w-[180px]">{replyImageFile.name}</span>
                            <button type="button" onClick={() => setReplyImageFile(null)} className="text-rose-500 cursor-pointer">
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                        {replyImageError && (
                          <p className="text-[11px] font-bold text-red-600 dark:text-red-400">{replyImageError}</p>
                        )}
                        <div className="flex items-end gap-2">
                          <input
                            ref={replyFileRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              setReplyImageError(null);
                              handleSelectStrictImage(
                                f,
                                (img) => setReplyImageFile(img),
                                (err) => setReplyImageError(err)
                              );
                              e.target.value = '';
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => replyFileRef.current?.click()}
                            className="p-2.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-stone-100 dark:hover:bg-slate-700 border border-stone-300 dark:border-slate-600 text-sky-600 dark:text-sky-400 cursor-pointer shrink-0"
                            title="Joindre une image (JPG, PNG, WEBP uniquement)"
                          >
                            <ImageIcon className="w-4 h-4" />
                          </button>
                          <textarea
                            rows={2}
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder="Écrire votre réponse au service client..."
                            className="flex-1 rounded-xl border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm text-stone-900 dark:text-white outline-none focus:border-orange-500 resize-none"
                          />
                          <button
                            type="submit"
                            disabled={isSendingReply || (!replyText.trim() && !replyImageFile)}
                            className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shrink-0"
                          >
                            {isSendingReply ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                            <span className="hidden sm:inline">Répondre</span>
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* VUES NOTIFICATIONS, COPIES D'EMAILS, SIGNALEMENTS & MESSAGES ÉQUIPE */
            <div className="max-w-4xl mx-auto space-y-4">
              {/* Barre de recherche + filtre non lus */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    autoComplete="off"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Rechercher dans vos messages, emails ou signalements..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-[#111a2e] border border-stone-300 dark:border-slate-700 text-xs sm:text-sm text-stone-900 dark:text-white outline-none focus:border-orange-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setOnlyUnread((v) => !v)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer shrink-0 ${
                    onlyUnread
                      ? 'bg-orange-600 text-white border-orange-600'
                      : 'bg-white dark:bg-[#111a2e] text-stone-700 dark:text-slate-300 border-stone-300 dark:border-slate-700'
                  }`}
                >
                  Non lus uniquement
                </button>
              </div>

              {/* Bloc Suivi de mes signalements envoyés (dans l'onglet Signalements) */}
              {activeSection === 'moderation' && (sentReports.length > 0 || moderationDecisions.length > 0) && (
                <div className="space-y-3">
                  {moderationDecisions.length > 0 && (
                    <div className="p-4 rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 space-y-2.5">
                      <h3 className="text-xs font-black uppercase tracking-wider text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4" />
                        Décisions concernant vos contenus ({moderationDecisions.length})
                      </h3>
                      {moderationDecisions.map((d) => (
                        <div key={d.id} className="p-3 rounded-xl bg-white dark:bg-[#111a2e] border border-rose-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-black text-stone-900 dark:text-white truncate">{d.target_title}</p>
                            <p className="text-[11px] text-stone-600 dark:text-slate-300 mt-0.5">
                              {d.admin_note || d.reason_label || 'Vérification de modération'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => openContestInSupport(d.target_title, `Bonjour, je souhaite obtenir des précisions concernant la décision sur « ${d.target_title} ».`)}
                            className="px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                          >
                            Répondre / Contester
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {sentReports.length > 0 && (
                    <div className="p-4 rounded-2xl bg-white dark:bg-[#111a2e] border border-stone-200 dark:border-slate-700/80 space-y-2.5">
                      <h3 className="text-xs font-black uppercase tracking-wider text-stone-600 dark:text-slate-300 flex items-center gap-1.5">
                        <Flag className="w-3.5 h-3.5 text-rose-500" />
                        Mes signalements envoyés ({sentReports.length})
                      </h3>
                      <div className="divide-y divide-stone-100 dark:divide-slate-800">
                        {sentReports.map((rep) => {
                          const badge = getReportStatusBadge(rep.status);
                          return (
                            <div key={rep.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-xs font-extrabold text-stone-900 dark:text-white truncate">{rep.target_title}</span>
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${badge.cls}`}>{badge.label}</span>
                                </div>
                                <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                                  Motif : {rep.reason_label} {rep.admin_note ? `· Note équipe : ${rep.admin_note}` : ''}
                                </p>
                              </div>
                              <span className="text-[10px] text-stone-400 dark:text-slate-500 shrink-0">{formatRelativeDate(rep.created_at)}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Liste principale des notifications / copies d'emails */}
              {isLoadingNotifs && notifications.length === 0 ? (
                <div className="py-16 text-center">
                  <Loader2 className="w-7 h-7 animate-spin text-orange-500 mx-auto mb-2" />
                  <p className="text-xs font-bold text-stone-500 dark:text-slate-400">Chargement de vos notifications...</p>
                </div>
              ) : filteredNotifications.length === 0 ? (
                <div className="p-10 rounded-3xl bg-white dark:bg-[#111a2e] border border-stone-200 dark:border-slate-800 text-center space-y-2.5">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-orange-50 dark:bg-orange-500/15 flex items-center justify-center text-orange-500">
                    <Bell className="w-7 h-7" />
                  </div>
                  <h3 className="text-sm font-black text-stone-900 dark:text-white">Aucun message dans cette section</h3>
                  <p className="text-xs text-stone-500 dark:text-slate-400 max-w-sm mx-auto">
                    {activeSection === 'email'
                      ? 'Chaque email officiel envoyé par StudyCloud apparaîtra automatiquement ici en copie lisible.'
                      : 'Vous êtes parfaitement à jour !'}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredNotifications.map((notif) => {
                    const isUnread = Number(notif.is_read) === 0;
                    const isExpanded = Boolean(expandedIds[notif.id]);
                    const desc = String(notif.description || '');
                    const isLong = desc.length > 160;
                    const catMeta = getCategoryMeta(notif.category || notif.type);
                    let metaObj: any = {};
                    try {
                      metaObj = notif.meta_json ? JSON.parse(notif.meta_json) : {};
                    } catch {}

                    return (
                      <div
                        key={notif.id}
                        onClick={() => handleMarkSingleRead(notif)}
                        className={`p-4 rounded-2xl border transition-all cursor-pointer ${
                          isUnread
                            ? 'bg-white dark:bg-[#131d35] border-orange-400/80 dark:border-orange-500/50 border-l-4 border-l-orange-500 shadow-sm'
                            : 'bg-white dark:bg-[#111a2e] border-stone-200 dark:border-slate-800 hover:border-stone-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 mb-1.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${catMeta.bg}`}>
                              {catMeta.label}
                            </span>
                            {metaObj?.viaEmail && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                                <Mail className="w-2.5 h-2.5" /> Reçu par email
                              </span>
                            )}
                            {isUnread && (
                              <span className="px-2 py-0.5 rounded-full bg-orange-600 text-white text-[9.5px] font-black">
                                Nouveau
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[10.5px] text-stone-400 dark:text-slate-500 flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {formatRelativeDate(notif.created_at)}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => handleDeleteNotification(notif.id, e)}
                              className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                              title="Supprimer cette notification"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <h3 className="text-sm font-black text-stone-900 dark:text-white leading-snug mb-1.5">
                          {notif.title}
                        </h3>

                        <p className={`text-xs sm:text-[13px] text-stone-600 dark:text-slate-300 whitespace-pre-wrap leading-relaxed ${!isExpanded && isLong ? 'line-clamp-3' : ''}`}>
                          {desc}
                        </p>

                        <div className="flex items-center justify-between gap-2 mt-3 pt-2 border-t border-stone-100 dark:border-slate-800/80 flex-wrap">
                          <div className="flex items-center gap-2">
                            {notif.item_ref && (
                              <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400 truncate max-w-[220px]">
                                📎 {notif.item_ref}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            {metaObj?.conversationId && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveSection('support');
                                  setSelectedConvId(String(metaObj.conversationId));
                                  setShowNewTicketForm(false);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                              >
                                Ouvrir la discussion
                              </button>
                            )}
                            {(notif.category === 'moderation' || notif.category === 'team') && !metaObj?.conversationId && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openContestInSupport(notif.title);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-200 text-[11px] font-bold cursor-pointer"
                              >
                                Répondre au support
                              </button>
                            )}
                            {isLong && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpandedIds((prev) => ({ ...prev, [notif.id]: !prev[notif.id] }));
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-50 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300 text-[11px] font-bold cursor-pointer"
                              >
                                <span>{isExpanded ? 'Voir moins' : 'Lire tout'}</span>
                                {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Lightbox zoom image */}
      {lightboxImageUrl && (
        <div
          onClick={() => setLightboxImageUrl(null)}
          className="fixed inset-0 z-[1000100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxImageUrl(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImageUrl}
            alt="Image agrandie"
            onClick={(e) => e.stopPropagation()}
            className="max-w-[92vw] max-h-[88vh] rounded-2xl shadow-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
};
