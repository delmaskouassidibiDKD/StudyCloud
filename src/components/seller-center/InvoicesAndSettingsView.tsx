/**
 * Factures, Documents, Rapports, Catalogue Digital & QR Boutique (Pages 35–36, 42–43)
 * + Paramètres Boutique, Personnalisation, Multi-Store Manager, Équipe & Sécurité (Pages 36–37, 42)
 */
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { StudyCloudAPI } from '../../services/api';
import {
  FileText,
  Download,
  QrCode,
  Copy,
  Store,
  Palette,
  Users,
  Shield,
  Upload,
  Plus,
  Trash2,
  CheckCircle2,
  Lock,
  KeyRound,
  RefreshCw,
  Ban,
  Unlock,
  Activity,
  Phone,
  Mail,
  Search,
  BadgeCheck,
  Clock,
  Calendar,
  Eye,
  MessageSquare,
  Edit3,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { SellerCard, SellerModal, sellerInputClass } from './SellerUiPrimitives';
import {
  SELLER_PERMISSION_CATALOG,
  SHOP_SPECIALTIES_CATALOG,
  type SellerBootstrapData,
  type SellerTeamMemberItem,
} from './types';
import {
  SellerCenterAPI,
  exportRowsToCsv,
  exportRowsToExcel,
  formatFcfa,
  generateDigitalCatalogPdf,
  generateRealQrPngDataUrl,
  generateRealQrSvg,
  generateSellerPdfDocument,
  uploadSellerFileToR2,
} from '../../services/sellerCenterApi';

interface Props {
  mode: 'invoices_docs' | 'settings';
  data: SellerBootstrapData;
  isDark: boolean;
  onRefresh: () => void;
  onDeleteShopRequest: () => void;
  notify: (msg: string) => void;
}

const REPORT_TYPES = [
  { id: 'sales_invoices', title: 'Ventes & Factures', desc: 'Commandes validées & livrées sur la période (client, mode de paiement, total)' },
  { id: 'profit_report', title: 'Bénéfices & Marges', desc: 'CA réel vs coût d’achat produit, bénéfice net et taux de marge par article' },
  { id: 'delivery_notes', title: 'Livraisons & Expéditions', desc: 'Livreurs, numéros de suivi, villes, frais de livraison et statuts' },
  { id: 'refund_proofs', title: 'Retours & Remboursements', desc: 'Dossiers de retours, litiges et remboursements avec motifs sur la période' },
  { id: 'stock_report', title: 'Inventaire & Valorisation', desc: 'Stocks disponibles, réservés, en transit, défectueux et valeur totale' },
  { id: 'traffic_report', title: 'Fréquentation & Performance', desc: 'Vues, clics, favoris, ventes et taux de conversion réel par produit' },
];

const THEME_SWATCHES: { hex: string; label: string }[] = [
  { hex: '#111827', label: 'Noir profond' },
  { hex: '#ffffff', label: 'Blanc pur' },
  { hex: '#475569', label: 'Gris ardoise' },
  { hex: '#f97316', label: 'Orange vif' },
  { hex: '#ea580c', label: 'Orange brûlé' },
  { hex: '#f59e0b', label: 'Ambre / Or' },
  { hex: '#eab308', label: 'Jaune soleil' },
  { hex: '#10b981', label: 'Émeraude' },
  { hex: '#15803d', label: 'Vert forêt' },
  { hex: '#14b8a6', label: 'Turquoise' },
  { hex: '#0ea5e9', label: 'Bleu ciel' },
  { hex: '#2563eb', label: 'Bleu royal' },
  { hex: '#4f46e5', label: 'Indigo' },
  { hex: '#8b5cf6', label: 'Violet' },
  { hex: '#ec4899', label: 'Rose fuchsia' },
  { hex: '#dc2626', label: 'Rouge carmin' },
];

function getSwatchContrastText(hexColor?: string): string {
  const h = String(hexColor || '#f97316').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return '#ffffff';
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.72 ? '#0f172a' : '#ffffff';
}

export const InvoicesAndSettingsView: React.FC<Props> = ({
  mode,
  data,
  isDark,
  onRefresh,
  onDeleteShopRequest,
  notify,
}) => {
  const sp = data.shopProfile || {};
  const shopName = sp.shop_name || 'Ma Boutique';
  const isCollaborator = Boolean(data.accessContext?.isCollaborator);
  const [docStart, setDocStart] = useState(new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [docEnd, setDocEnd] = useState(new Date().toISOString().slice(0, 10));

  // Extraction propre des 1 à 5 spécialités de la boutique
  const parseInitialSpecialties = (profile: any): string[] => {
    const rawArr = Array.isArray(profile?.shop_specialties)
      ? profile.shop_specialties
      : typeof profile?.shop_specialties_json === 'string'
      ? (() => {
          try {
            const parsed = JSON.parse(profile.shop_specialties_json);
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return [];
          }
        })()
      : [];
    const cleaned = Array.from(
      new Set(rawArr.map((x: any) => String(x || '').trim()).filter(Boolean))
    ).slice(0, 5) as string[];
    if (cleaned.length > 0) return cleaned;
    const fallback = String(profile?.shop_category || SHOP_SPECIALTIES_CATALOG[0].label).trim();
    return fallback ? [fallback] : [SHOP_SPECIALTIES_CATALOG[0].label];
  };

  // Paramètres Boutique Tabs (Multi-Store supprimé)
  const [setTab, setSetTab] = useState<'info' | 'branding' | 'team' | 'security'>('info');
  const [profileForm, setProfileForm] = useState({
    shop_name: sp.shop_name || '',
    shop_phone: sp.shop_phone || '',
    shop_whatsapp: sp.shop_whatsapp || '',
    shop_category: sp.shop_category || SHOP_SPECIALTIES_CATALOG[0].label,
    shop_specialties: parseInitialSpecialties(sp),
    shop_description: sp.shop_description || '',
    shop_avatar_url: sp.shop_avatar_url || '',
    shop_banner_url: sp.shop_banner_url || '',
    address: sp.address || '',
    country: sp.country || "Côte d'Ivoire",
    city: sp.city || 'Abidjan',
    email: sp.email || '',
    hours_text: sp.hours?.text || 'Lun–Sam : 08h00 – 19h00',
    terms_of_sale: sp.terms_of_sale || 'Paiement sécurisé Mobile Money / Livraison sous 24-72h.',
    return_policy: sp.return_policy || 'Retour accepté sous 7 jours dans son emballage d’origine.',
    theme_accent: sp.theme_accent || '#f97316',
    promo_banner_text: sp.promo_banner_text || '',
    display_order_mode: sp.display_order_mode || 'newest',
    banner_fit_mode: (sp.banner_fit_mode === 'reduced' ? 'reduced' : 'full') as 'full' | 'reduced',
    banner_pos_y: Number(sp.banner_pos_y ?? 50),
  });
  const [specialtySearchQuery, setSpecialtySearchQuery] = useState('');
  const [customSpecialtyInput, setCustomSpecialtyInput] = useState('');
  const [liveSpecialtiesCatalog, setLiveSpecialtiesCatalog] = useState<
    { id: string; label: string; shortLabel: string; description?: string }[]
  >(() =>
    Array.isArray(data.shopSpecialties) && data.shopSpecialties.length > 0
      ? data.shopSpecialties.map((s) => ({
          id: s.id || s.slug,
          label: s.name || s.short_label,
          shortLabel: s.short_label || s.name,
          description: s.description || '',
        }))
      : SHOP_SPECIALTIES_CATALOG
  );

  useEffect(() => {
    if (Array.isArray(data.shopSpecialties) && data.shopSpecialties.length > 0) {
      setLiveSpecialtiesCatalog(
        data.shopSpecialties.map((s) => ({
          id: s.id || s.slug,
          label: s.name || s.short_label,
          shortLabel: s.short_label || s.name,
          description: s.description || '',
        }))
      );
      return;
    }
    let active = true;
    StudyCloudAPI.getShopSpecialties()
      .then((res) => {
        if (!active || !res?.success || !Array.isArray(res.specialties) || res.specialties.length === 0) return;
        setLiveSpecialtiesCatalog(
          res.specialties.map((s) => ({
            id: s.id || s.slug,
            label: s.name || s.short_label,
            shortLabel: s.short_label || s.name,
            description: s.description || '',
          }))
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [data.shopSpecialties]);

  const logoRef = useRef<HTMLInputElement>(null);
  const bannerRef = useRef<HTMLInputElement>(null);
  const [clearBannerFlag, setClearBannerFlag] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState<'logo' | 'banner' | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const spSyncSig = JSON.stringify({
    n: sp?.shop_name,
    p: sp?.shop_phone,
    w: sp?.shop_whatsapp,
    c: sp?.shop_category,
    spList: sp?.shop_specialties || sp?.shop_specialties_json,
    d: sp?.shop_description,
    a: sp?.shop_avatar_url,
    b: sp?.shop_banner_url,
    ad: sp?.address,
    co: sp?.country,
    ci: sp?.city,
    em: sp?.email,
    h: sp?.hours?.text,
    t: sp?.terms_of_sale,
    r: sp?.return_policy,
    ac: sp?.theme_accent,
    pb: sp?.promo_banner_text,
    do: sp?.display_order_mode,
    bf: sp?.banner_fit_mode,
    bp: sp?.banner_pos_y,
    u: sp?.updated_at,
  });

  useEffect(() => {
    if (!sp?.shop_name) return;
    setClearBannerFlag(false);
    const parsedList = parseInitialSpecialties(sp);
    setProfileForm({
      shop_name: sp.shop_name || '',
      shop_phone: sp.shop_phone || '',
      shop_whatsapp: sp.shop_whatsapp || '',
      shop_category: parsedList[0] || sp.shop_category || SHOP_SPECIALTIES_CATALOG[0].label,
      shop_specialties: parsedList,
      shop_description: sp.shop_description || '',
      shop_avatar_url: sp.shop_avatar_url || '',
      shop_banner_url: sp.shop_banner_url || '',
      address: sp.address || '',
      country: sp.country || "Côte d'Ivoire",
      city: sp.city || 'Abidjan',
      email: sp.email || '',
      hours_text: sp.hours?.text || 'Lun–Sam : 08h00 – 19h00',
      terms_of_sale: sp.terms_of_sale || 'Paiement sécurisé Mobile Money / Livraison sous 24-72h.',
      return_policy: sp.return_policy || 'Retour accepté sous 7 jours dans son emballage d’origine.',
      theme_accent: sp.theme_accent || '#f97316',
      promo_banner_text: sp.promo_banner_text || '',
      display_order_mode: sp.display_order_mode || 'newest',
      banner_fit_mode: (sp.banner_fit_mode === 'reduced' ? 'reduced' : 'full') as 'full' | 'reduced',
      banner_pos_y: Number(sp.banner_pos_y ?? 50),
    });
  }, [spSyncSig]);

  // Équipe & Collaborateurs (Compte StudyCloud obligatoire + permissions granulaires + code secret unique)
  const [teamModal, setTeamModal] = useState(false);
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [empForm, setEmpForm] = useState({
    name: '',
    email: '',
    phone: '',
    role: 'Gestionnaire commandes',
    permissions: ['overview', 'orders', 'messages_crm'] as string[],
  });
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<{ found: boolean; message: string; phone?: string; name?: string } | null>(null);
  const [savingMember, setSavingMember] = useState(false);
  const [generatedCodeModal, setGeneratedCodeModal] = useState<{ name: string; email: string; code: string } | null>(null);

  // Inspection d'activité d'un collaborateur (en ligne, connexions, jours/mois, menus visités)
  const [activityModalOpen, setActivityModalOpen] = useState(false);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityDetail, setActivityDetail] = useState<any | null>(null);
  const [selectedActivityMonth, setSelectedActivityMonth] = useState<string>('all');

  // Demande de vérification boutique (synchronisée en direct)
  const [verifNote, setVerifNote] = useState('');
  const [submittingVerif, setSubmittingVerif] = useState(false);

  const verificationStatus =
    sp.verification_status ||
    data.metaSettings.security?.verificationStatus ||
    (Number(sp.is_verified || 0) === 1 ? 'verified' : 'unverified');
  const verificationJustification =
    sp.verification_justification || data.metaSettings.security?.verificationJustification || '';

  const shopPublicUrl = `${
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://studycloud.delmaskouassidibi.workers.dev'
  }/?shop=${encodeURIComponent(data.sellerId)}`;

  const [qrSvg, setQrSvg] = useState<string>('');
  useEffect(() => {
    let alive = true;
    generateRealQrSvg(shopPublicUrl, 200)
      .then((svg) => {
        if (alive) setQrSvg(svg);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [shopPublicUrl]);

  // Filtrage réel des commandes selon la période choisie (docStart -> docEnd inclus)
  const ordersInDocPeriod = React.useMemo(() => {
    const startMs = docStart ? Date.parse(`${docStart}T00:00:00`) : 0;
    const endMs = docEnd ? Date.parse(`${docEnd}T23:59:59.999`) : Number.MAX_SAFE_INTEGER;
    return data.orders.filter((o) => {
      const ts = Date.parse(o.created_at || '');
      if (!Number.isFinite(ts)) return true;
      return ts >= startMs && ts <= endMs;
    });
  }, [data.orders, docStart, docEnd]);

  const buildReportRows = (repId: string): Record<string, any>[] => {
    const productById = new Map(data.products.map((p) => [p.id, p]));

    if (repId === 'sales_invoices') {
      return ordersInDocPeriod
        .filter((o) => !['cancelled', 'refunded'].includes(o.status))
        .map((o) => ({
          Référence: o.order_ref,
          Date: new Date(o.created_at).toLocaleDateString('fr-FR'),
          Client: o.buyer_name || 'Client',
          Téléphone: o.buyer_phone || '-',
          Produit: `${o.product_title}${o.variant_label ? ` (${o.variant_label})` : ''}`,
          Qté: o.quantity,
          Paiement: o.payment_method || 'Paiement à la livraison',
          Total: o.total_amount,
          Statut: o.status,
        }));
    }

    if (repId === 'profit_report') {
      const delivered = ordersInDocPeriod.filter((o) => o.status === 'delivered');
      const grouped = new Map<string, { title: string; qty: number; revenue: number; cost: number }>();
      for (const o of delivered) {
        const prod = productById.get(o.product_id);
        const unitCost = Math.max(0, Number(prod?.cost_price || 0));
        const cur = grouped.get(o.product_id) || { title: o.product_title, qty: 0, revenue: 0, cost: 0 };
        cur.qty += Math.max(1, Number(o.quantity || 1));
        cur.revenue += Number(o.total_amount || 0);
        cur.cost += unitCost * Math.max(1, Number(o.quantity || 1));
        grouped.set(o.product_id, cur);
      }
      return Array.from(grouped.values()).map((g) => {
        const profit = g.revenue - g.cost;
        const marginPct = g.revenue > 0 ? Math.round((profit / g.revenue) * 100) : 0;
        return {
          Produit: g.title,
          QtéVendue: g.qty,
          CA_FCFA: Math.round(g.revenue),
          CoûtAchat_FCFA: Math.round(g.cost),
          BénéficeNet_FCFA: Math.round(profit),
          MargePct: `${marginPct}%`,
        };
      });
    }

    if (repId === 'delivery_notes') {
      return ordersInDocPeriod
        .filter((o) => o.status !== 'cancelled')
        .map((o) => ({
          Référence: o.order_ref,
          Date: new Date(o.created_at).toLocaleDateString('fr-FR'),
          Client: o.buyer_name || 'Client',
          Ville: `${o.shipping_address ? `${o.shipping_address}, ` : ''}${o.shipping_city || 'Abidjan'}`,
          Livreur: o.carrier || 'Non attribué',
          TelLivreur: o.courier_phone || '-',
          Suivi: o.tracking_number || '-',
          FraisLivr: Number(o.shipping_fee || 0),
          Statut: o.status,
        }));
    }

    if (repId === 'refund_proofs') {
      return ordersInDocPeriod
        .filter((o) => ['returned', 'refunded', 'dispute'].includes(o.status))
        .map((o) => ({
          Référence: o.order_ref,
          Date: new Date(o.created_at).toLocaleDateString('fr-FR'),
          Client: o.buyer_name || 'Client',
          Produit: o.product_title,
          Montant: o.total_amount,
          Statut: o.status,
          Motif: o.return_reason || o.dispute_reason || '-',
        }));
    }

    if (repId === 'stock_report') {
      return data.products.map((p) => ({
        Produit: p.title,
        SKU: p.sku || '-',
        Catégorie: p.category || '-',
        Disponible: p.stock_qty,
        Réservé: p.stock_reserved,
        EnTransit: p.stock_in_transit,
        Défectueux: p.stock_defective,
        Prix: p.price_num,
        ValeurStock: p.stock_qty * (Number(p.cost_price || 0) > 0 ? Number(p.cost_price) : p.price_num),
      }));
    }

    // traffic_report
    return data.products.map((p) => {
      const conv = p.views > 0 ? `${((p.sales / p.views) * 100).toFixed(1)}%` : '0%';
      return {
        Produit: p.title,
        Vues: p.views,
        Clics: p.clicks_count,
        Favoris: p.favorites_count,
        Ventes: p.sales,
        Conversion: conv,
      };
    });
  };

  const exportReport = async (repId: string, format: 'pdf' | 'xlsx' | 'csv') => {
    const title = REPORT_TYPES.find((r) => r.id === repId)?.title || 'Rapport Boutique';
    const rows = buildReportRows(repId);

    if (format === 'xlsx') {
      exportRowsToExcel(rows, `${repId}_${docStart}_${docEnd}.xlsx`, title.slice(0, 28));
      notify(`${title} exporté en Excel (${rows.length} ligne(s)) !`);
    } else if (format === 'csv') {
      exportRowsToCsv(rows, `${repId}_${docStart}_${docEnd}.csv`);
      notify(`${title} exporté en CSV (${rows.length} ligne(s)) !`);
    } else {
      const headers = rows.length ? Object.keys(rows[0]).slice(0, 6) : ['Information'];
      const periodRevenue = ordersInDocPeriod
        .filter((o) => o.status === 'delivered')
        .reduce((s, o) => s + Number(o.total_amount || 0), 0);
      const periodPending = ordersInDocPeriod
        .filter((o) => ['new', 'pending', 'to_confirm', 'confirmed', 'preparing', 'ready_to_ship', 'shipped', 'in_transit'].includes(o.status))
        .reduce((s, o) => s + Number(o.total_amount || 0), 0);
      await generateSellerPdfDocument({
        title,
        subtitle: `Periode du ${docStart} au ${docEnd} — Commission StudyCloud : 0 %`,
        shopName,
        reference: `DOC-${Date.now().toString().slice(-6)}`,
        lines: [
          { label: 'Boutique', value: shopName },
          { label: 'Periode selectionnee', value: `${docStart} -> ${docEnd}` },
          { label: 'Nombre de lignes', value: String(rows.length) },
          { label: 'CA encaisse (livrees)', value: formatFcfa(periodRevenue) },
          ...(periodPending > 0 ? [{ label: 'Commandes en attente', value: formatFcfa(periodPending) }] : []),
        ],
        tableHeaders: headers,
        tableRows: rows.length
          ? rows.slice(0, 50).map((r) => headers.map((h) => String(r[h] ?? '-')))
          : [['Aucune donnee sur cette periode']],
        filename: `${repId}_${docStart}_${docEnd}.pdf`,
      });
      notify(`${title} généré en PDF (${rows.length} ligne(s)) !`);
    }
  };

  const downloadQrSvg = () => {
    if (!qrSvg) return;
    const blob = new Blob([qrSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qr_boutique_${shopName.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    notify('QR Code vectoriel (SVG) téléchargé !');
  };

  const downloadQrPng = async () => {
    try {
      const dataUrl = await generateRealQrPngDataUrl(shopPublicUrl, 1000);
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `qr_boutique_${shopName.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.png`;
      a.click();
      notify('QR Code HD (PNG) scannable téléchargé !');
    } catch {
      notify('Impossible de générer le PNG du QR Code.');
    }
  };

  // ============================================================================
  // MODE FACTURES, DOCUMENTS, 6 RAPPORTS RÉELS, CATALOGUE DIGITAL & VRAI QR BOUTIQUE
  // ============================================================================
  if (mode === 'invoices_docs') {
    return (
      <div className="space-y-4 animate-fadeIn">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-black">Factures, Documents, Rapports & QR Boutique</h2>
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Choisissez la période exacte pour exporter vos 6 rapports réels (PDF, Excel, CSV), votre catalogue et votre vrai QR Code scannable
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs flex-wrap">
            <input type="date" value={docStart} onChange={(e) => setDocStart(e.target.value)} className={sellerInputClass(isDark)} />
            <span className="font-bold opacity-60">→</span>
            <input type="date" value={docEnd} onChange={(e) => setDocEnd(e.target.value)} className={sellerInputClass(isDark)} />
          </div>
        </div>

        {/* Vrai QR Code Scannable + Catalogue Digital PDF */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <SellerCard isDark={isDark} className="lg:col-span-7 p-4 flex flex-col sm:flex-row items-center gap-4">
            <div className="p-2.5 rounded-2xl bg-white shadow-md shrink-0 w-[184px] h-[184px] flex items-center justify-center">
              {qrSvg ? (
                <div className="w-full h-full [&>svg]:w-full [&>svg]:h-full" dangerouslySetInnerHTML={{ __html: qrSvg }} />
              ) : (
                <Loader2 className="w-6 h-6 animate-spin text-orange-500" />
              )}
            </div>
            <div className="space-y-2 text-xs text-center sm:text-left min-w-0">
              <div className="flex items-center justify-center sm:justify-start gap-1.5 text-sm font-black text-orange-400">
                <QrCode className="w-4 h-4" /> QR Code Officiel Scannable
              </div>
              <p className="opacity-75">
                Scannable par n’importe quel téléphone : vos clients ouvrent directement votre boutique <strong>{shopName}</strong> sur StudyMarket. Imprimez-le sur vos colis, flyers ou devanture.
              </p>
              <div className="text-[10.5px] font-mono opacity-60 truncate">{shopPublicUrl}</div>
              <div className="flex flex-wrap justify-center sm:justify-start gap-2 pt-1">
                <button
                  type="button"
                  onClick={downloadQrPng}
                  className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-extrabold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> PNG HD
                </button>
                <button
                  type="button"
                  onClick={downloadQrSvg}
                  className={`px-3 py-2 rounded-xl border font-bold flex items-center gap-1.5 cursor-pointer ${
                    isDark ? 'border-white/15 hover:bg-white/5' : 'border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  <Download className="w-3.5 h-3.5" /> SVG
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(shopPublicUrl);
                    notify('Lien direct de votre boutique copié !');
                  }}
                  className={`px-3 py-2 rounded-xl border font-bold flex items-center gap-1.5 cursor-pointer ${
                    isDark ? 'border-white/15 hover:bg-white/5' : 'border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  <Copy className="w-3.5 h-3.5" /> Copier le lien
                </button>
              </div>
            </div>
          </SellerCard>

          <SellerCard isDark={isDark} className="lg:col-span-5 p-4 flex flex-col justify-between space-y-3 text-xs">
            <div>
              <div className="text-sm font-black flex items-center gap-1.5 text-sky-400">
                <FileText className="w-4 h-4" /> Catalogue Digital PDF
              </div>
              <p className="opacity-75 mt-1">
                Générez un catalogue PDF propre listant vos {data.products.length} article(s), SKU, prix, promotions actives et disponibilités pour partager sur WhatsApp ou à vos clients.
              </p>
            </div>
            <button
              type="button"
              onClick={() => generateDigitalCatalogPdf(shopName, data.products)}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-white font-black flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" /> Générer mon Catalogue PDF
            </button>
          </SellerCard>
        </div>

        {/* 6 Rapports réels, distincts et filtrés par la période choisie */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {REPORT_TYPES.map((rep) => {
            const count = buildReportRows(rep.id).length;
            return (
              <SellerCard key={rep.id} isDark={isDark} className="p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-black">{rep.title}</div>
                    <span className="px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-400 text-[10px] font-black shrink-0">
                      {count} ligne{count > 1 ? 's' : ''}
                    </span>
                  </div>
                  <div className="text-[11px] opacity-65 mt-1">{rep.desc}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => exportReport(rep.id, 'pdf')}
                    className="flex-1 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-[11px] font-black cursor-pointer"
                  >
                    PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => exportReport(rep.id, 'xlsx')}
                    className="flex-1 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 text-[11px] font-black cursor-pointer"
                  >
                    Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => exportReport(rep.id, 'csv')}
                    className="flex-1 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-400 text-[11px] font-black cursor-pointer"
                  >
                    CSV
                  </button>
                </div>
              </SellerCard>
            );
          })}
        </div>
      </div>
    );
  }

  // ============================================================================
  // MODE PARAMÈTRES & PERSONNALISATION BOUTIQUE + COLLABORATEURS + SÉCURITÉ
  // ============================================================================
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedSpecs = Array.from(
      new Set((profileForm.shop_specialties || []).map((s) => s.trim()).filter(Boolean))
    ).slice(0, 5);
    const primaryCat = cleanedSpecs[0] || profileForm.shop_category || SHOP_SPECIALTIES_CATALOG[0].label;
    setSavingProfile(true);
    try {
      await SellerCenterAPI.saveShopSettings({
        ...profileForm,
        shop_category: primaryCat,
        shop_specialties: cleanedSpecs.length > 0 ? cleanedSpecs : [primaryCat],
        clear_banner: clearBannerFlag,
        hours: { text: profileForm.hours_text },
      });
      setClearBannerFlag(false);
      if (!isCollaborator) {
        localStorage.setItem('unifolder_shop_name', profileForm.shop_name);
        localStorage.setItem('unifolder_shop_phone', profileForm.shop_phone);
        localStorage.setItem('unifolder_shop_whatsapp', profileForm.shop_whatsapp);
        if (profileForm.shop_avatar_url) localStorage.setItem('unifolder_shop_avatar', profileForm.shop_avatar_url);
        localStorage.setItem('unifolder_shop_category', primaryCat);
      }
      window.dispatchEvent(new Event('studycloud_products_updated'));
      notify('Paramètres et personnalisation enregistrés avec succès !');
      onRefresh();
    } catch (err: any) {
      notify(err.message);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleOpenLiveShopPreview = async () => {
    try {
      await SellerCenterAPI.saveShopSettings({
        ...profileForm,
        clear_banner: clearBannerFlag,
        hours: { text: profileForm.hours_text },
      });
      setClearBannerFlag(false);
    } catch {}
    const targetShop = { id: data.sellerId, name: profileForm.shop_name || shopName };
    try {
      sessionStorage.setItem('studycloud_pending_open_shop', JSON.stringify(targetShop));
      localStorage.removeItem('studycloud_settings_subview');
      localStorage.setItem('studycloud_library_subtab', 'librairie');
    } catch {}
    window.dispatchEvent(new Event('studycloud_products_updated'));
    window.dispatchEvent(new CustomEvent('studycloud_open_shop_preview', { detail: targetShop }));
  };

  const handleUploadBrandAsset = async (file: File | null, target: 'shop_avatar_url' | 'shop_banner_url') => {
    if (!file) return;
    setUploadingAsset(target === 'shop_avatar_url' ? 'logo' : 'banner');
    try {
      const up = await uploadSellerFileToR2(file, 'branding');
      if (target === 'shop_banner_url') setClearBannerFlag(false);
      const nextForm = { ...profileForm, [target]: up.url };
      setProfileForm(nextForm);
      await SellerCenterAPI.saveShopSettings({
        ...nextForm,
        hours: { text: nextForm.hours_text },
      });
      if (!isCollaborator && target === 'shop_avatar_url') {
        localStorage.setItem('unifolder_shop_avatar', up.url);
      }
      window.dispatchEvent(new Event('studycloud_products_updated'));
      notify(
        target === 'shop_avatar_url'
          ? 'Logo de la boutique mis à jour !'
          : 'Bannière de couverture mise à jour !'
      );
      onRefresh();
    } catch (err: any) {
      notify(err.message || 'Échec de l’importation de l’image');
    } finally {
      setUploadingAsset(null);
    }
  };

  const handleLookupEmployee = async () => {
    const email = empForm.email.trim();
    if (!email) {
      setLookupResult({ found: false, message: 'Entrez d’abord l’email StudyCloud du collaborateur.' });
      return;
    }
    setLookupLoading(true);
    setLookupResult(null);
    try {
      const res = await SellerCenterAPI.lookupStudyCloudUser(email);
      if (res.found && res.user) {
        setEmpForm((prev) => ({
          ...prev,
          name: prev.name || res.user.name || '',
          phone: res.user.phone || prev.phone || '',
          email: res.user.email || prev.email,
        }));
        setLookupResult({
          found: true,
          message: `Compte StudyCloud trouvé : ${res.user.name}${res.user.phone ? ` • ${res.user.phone}` : ''}`,
          phone: res.user.phone,
          name: res.user.name,
        });
      }
    } catch (err: any) {
      setLookupResult({
        found: false,
        message: err?.message || 'Aucun compte StudyCloud trouvé avec cet email.',
      });
    } finally {
      setLookupLoading(false);
    }
  };

  const openAddCollaboratorModal = () => {
    setEditingMemberId(null);
    setLookupResult(null);
    setEmpForm({
      name: '',
      email: '',
      phone: '',
      role: 'Gestionnaire commandes',
      permissions: ['overview', 'orders', 'messages_crm'],
    });
    setTeamModal(true);
  };

  const openEditCollaboratorModal = (tm: SellerTeamMemberItem) => {
    setEditingMemberId(tm.id);
    setLookupResult({
      found: true,
      message: `Compte StudyCloud lié${tm.phone ? ` • Numéro live : ${tm.phone}` : ''}`,
      phone: tm.phone,
      name: tm.name,
    });
    setEmpForm({
      name: tm.name || '',
      email: tm.email || '',
      phone: tm.phone || '',
      role: tm.role || 'Gestionnaire commandes',
      permissions: Array.isArray(tm.permissions) ? tm.permissions : [],
    });
    setTeamModal(true);
  };

  const handleSaveCollaborator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (empForm.permissions.length === 0) {
      notify('Cochez au moins un menu autorisé pour ce collaborateur.');
      return;
    }
    setSavingMember(true);
    try {
      const res = await SellerCenterAPI.saveTeamMember({
        ...(editingMemberId ? { id: editingMemberId } : {}),
        name: empForm.name.trim(),
        email: empForm.email.trim(),
        phone: empForm.phone.trim(),
        role: empForm.role,
        permissions: empForm.permissions,
      });
      setTeamModal(false);
      if (!editingMemberId && res.invite_code) {
        setGeneratedCodeModal({
          name: empForm.name.trim(),
          email: empForm.email.trim(),
          code: res.invite_code,
        });
      } else {
        notify('Autorisations du collaborateur mises à jour !');
      }
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Impossible d’enregistrer ce collaborateur.');
    } finally {
      setSavingMember(false);
    }
  };

  const openCollaboratorActivity = async (tm: SellerTeamMemberItem) => {
    setActivityModalOpen(true);
    setActivityLoading(true);
    setActivityDetail(null);
    setSelectedActivityMonth('all');
    try {
      const res = await SellerCenterAPI.getTeamMemberActivity(tm.id);
      setActivityDetail(res);
    } catch (err: any) {
      notify(err?.message || 'Impossible de charger l’historique du collaborateur.');
      setActivityModalOpen(false);
    } finally {
      setActivityLoading(false);
    }
  };

  const handleRequestVerification = async () => {
    setSubmittingVerif(true);
    try {
      await SellerCenterAPI.requestShopVerification(verifNote.trim());
      setVerifNote('');
      notify('Demande de vérification envoyée à l’Administrateur (Gestion des Boutiques) !');
      onRefresh();
    } catch (err: any) {
      notify(err?.message || 'Impossible d’envoyer la demande.');
    } finally {
      setSubmittingVerif(false);
    }
  };

  const permGroups = Array.from(new Set(SELLER_PERMISSION_CATALOG.map((p) => p.group)));
  const filteredSpecialtiesForSettings = useMemo(() => {
    const q = specialtySearchQuery
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (!q) return liveSpecialtiesCatalog;
    return liveSpecialtiesCatalog.filter((spOpt) =>
      `${spOpt.label} ${spOpt.shortLabel} ${spOpt.description || ''}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .includes(q)
    );
  }, [liveSpecialtiesCatalog, specialtySearchQuery]);

  const toggleProfileSpecialty = (label: string) => {
    const current = profileForm.shop_specialties || [];
    const exists = current.some((s) => s.toLowerCase() === label.toLowerCase());
    if (exists) {
      if (current.length <= 1) {
        notify('Votre boutique doit conserver au moins 1 spécialité.');
        return;
      }
      const next = current.filter((s) => s.toLowerCase() !== label.toLowerCase());
      setProfileForm({ ...profileForm, shop_specialties: next, shop_category: next[0] || '' });
      return;
    }
    if (current.length >= 5) {
      notify('Maximum 5 spécialités autorisées par boutique.');
      return;
    }
    const next = [...current, label];
    setProfileForm({ ...profileForm, shop_specialties: next, shop_category: next[0] || label });
  };

  const addCustomProfileSpecialty = () => {
    const val = customSpecialtyInput.trim();
    if (val.length < 2) return;
    const current = profileForm.shop_specialties || [];
    if (current.length >= 5) {
      notify('Maximum 5 spécialités autorisées par boutique.');
      return;
    }
    if (current.some((s) => s.toLowerCase() === val.toLowerCase())) {
      setCustomSpecialtyInput('');
      return;
    }
    const next = [...current, val];
    setProfileForm({ ...profileForm, shop_specialties: next, shop_category: next[0] || val });
    setCustomSpecialtyInput('');
  };

  const settingsTabs = [
    { id: 'info', label: 'Infos boutique', icon: <Store className="w-3.5 h-3.5" /> },
    { id: 'branding', label: 'Personnalisation', icon: <Palette className="w-3.5 h-3.5" /> },
    ...(!isCollaborator
      ? [
          {
            id: 'team',
            label: `Équipe & Collaborateurs (${data.teamMembers.length})`,
            icon: <Users className="w-3.5 h-3.5" />,
          },
          { id: 'security', label: 'Sécurité, Journal & Vérification', icon: <Shield className="w-3.5 h-3.5" /> },
        ]
      : []),
  ];

  const formatDateTime = (iso?: string) => {
    if (!iso) return 'Jamais';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const getMenuLabel = (id: string) =>
    SELLER_PERMISSION_CATALOG.find((p) => p.id === id)?.label || id;

  return (
    <div className="space-y-4 animate-fadeIn">
      <div>
        <h2 className="text-base sm:text-lg font-black">Paramètres & Personnalisation de la Boutique</h2>
        <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          Identité, spécialité publique, visuels de votre boutique, collaborateurs avec codes uniques, journal d’activité et vérification officielle
        </p>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {settingsTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSetTab(t.id as any)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 cursor-pointer transition ${
              setTab === t.id
                ? 'bg-orange-500 text-white shadow-sm'
                : isDark
                ? 'bg-[#161b29] text-slate-400 hover:text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* ONGLET 1 & 2 : INFOS BOUTIQUE & PERSONNALISATION */}
      {(setTab === 'info' || setTab === 'branding') && (
        <SellerCard isDark={isDark} className="p-4 sm:p-5">
          <form onSubmit={handleSaveProfile} className="space-y-4 text-xs">
            {setTab === 'info' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Nom commercial *</label>
                  <input
                    required
                    value={profileForm.shop_name}
                    onChange={(e) => setProfileForm({ ...profileForm, shop_name: e.target.value })}
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div className="sm:col-span-2 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="block font-bold">
                      Spécialités de la boutique * (jusqu&apos;à 5 max — visibles côté acheteur)
                    </label>
                    <span className="px-2 py-0.5 rounded-full text-[10.5px] font-black bg-orange-500/15 text-orange-500 border border-orange-500/30">
                      {(profileForm.shop_specialties || []).length} / 5
                    </span>
                  </div>

                  {/* Pastilles sélectionnées */}
                  <div className="flex flex-wrap gap-1.5">
                    {(profileForm.shop_specialties || []).map((spLabel, idx) => (
                      <span
                        key={`set-sp-${spLabel}`}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                          idx === 0
                            ? 'bg-orange-500/15 border-orange-500/40 text-orange-500'
                            : isDark
                            ? 'bg-[#171e2f] border-white/10 text-slate-200'
                            : 'bg-slate-100 border-slate-300 text-slate-800'
                        }`}
                      >
                        <span>{spLabel}</span>
                        {idx === 0 && <span className="text-[9px] uppercase opacity-75">Principale</span>}
                        <button
                          type="button"
                          onClick={() => toggleProfileSpecialty(spLabel)}
                          className="ml-0.5 font-black opacity-75 hover:opacity-100 cursor-pointer"
                          title="Retirer cette spécialité"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>

                  {/* Recherche + grille de sélection D1 */}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={specialtySearchQuery}
                      onChange={(e) => setSpecialtySearchQuery(e.target.value)}
                      placeholder={`Rechercher parmi ${liveSpecialtiesCatalog.length} spécialités...`}
                      className={`${sellerInputClass(isDark)} pl-8`}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-52 overflow-y-auto pr-1">
                    {filteredSpecialtiesForSettings.map((spOpt) => {
                      const isChecked = (profileForm.shop_specialties || []).some(
                        (s) => s.toLowerCase() === spOpt.label.toLowerCase()
                      );
                      const limitReached = !isChecked && (profileForm.shop_specialties || []).length >= 5;
                      return (
                        <button
                          key={spOpt.id}
                          type="button"
                          disabled={limitReached}
                          onClick={() => toggleProfileSpecialty(spOpt.label)}
                          className={`px-2.5 py-2 rounded-xl border text-left text-[11px] font-bold flex items-center gap-2 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                            isChecked
                              ? 'bg-orange-500/15 border-orange-500/50 text-orange-400'
                              : isDark
                              ? 'bg-[#131825] border-white/10 text-slate-300 hover:border-white/25'
                              : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                          }`}
                        >
                          <span
                            className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 text-[9px] font-black ${
                              isChecked
                                ? 'bg-orange-500 border-orange-500 text-white'
                                : 'border-slate-400/60'
                            }`}
                          >
                            {isChecked ? '✓' : ''}
                          </span>
                          <span className="truncate">{spOpt.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Spécialité personnalisée */}
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={customSpecialtyInput}
                      onChange={(e) => setCustomSpecialtyInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addCustomProfileSpecialty();
                        }
                      }}
                      disabled={(profileForm.shop_specialties || []).length >= 5}
                      placeholder="Ajouter une autre spécialité personnalisée..."
                      className={`${sellerInputClass(isDark)} flex-1`}
                    />
                    <button
                      type="button"
                      onClick={addCustomProfileSpecialty}
                      disabled={(profileForm.shop_specialties || []).length >= 5 || customSpecialtyInput.trim().length < 2}
                      className="px-3 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 disabled:opacity-40 text-white font-bold text-xs cursor-pointer shrink-0"
                    >
                      Ajouter
                    </button>
                  </div>

                  <div className="text-[10px] opacity-65">
                    Les acheteurs retrouveront automatiquement votre boutique dans chacune de vos spécialités sur StudyMarket.
                  </div>
                </div>
                <div>
                  <label className="block font-bold mb-1">Téléphone</label>
                  <input
                    value={profileForm.shop_phone}
                    onChange={(e) => setProfileForm({ ...profileForm, shop_phone: e.target.value })}
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">WhatsApp</label>
                  <input
                    value={profileForm.shop_whatsapp}
                    onChange={(e) => setProfileForm({ ...profileForm, shop_whatsapp: e.target.value })}
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Email pro</label>
                  <input
                    type="email"
                    value={profileForm.email}
                    onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Horaires d’activité</label>
                  <input
                    value={profileForm.hours_text}
                    onChange={(e) => setProfileForm({ ...profileForm, hours_text: e.target.value })}
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Pays</label>
                  <input
                    value={profileForm.country}
                    onChange={(e) => setProfileForm({ ...profileForm, country: e.target.value })}
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Ville</label>
                  <input
                    value={profileForm.city}
                    onChange={(e) => setProfileForm({ ...profileForm, city: e.target.value })}
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold mb-1">Adresse physique</label>
                  <input
                    value={profileForm.address}
                    onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold mb-1">Description de la boutique</label>
                  <textarea
                    rows={3}
                    value={profileForm.shop_description}
                    onChange={(e) => setProfileForm({ ...profileForm, shop_description: e.target.value })}
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold mb-1">Conditions générales de vente</label>
                  <textarea
                    rows={2}
                    value={profileForm.terms_of_sale}
                    onChange={(e) => setProfileForm({ ...profileForm, terms_of_sale: e.target.value })}
                    className={sellerInputClass(isDark)}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold mb-1">Politique de retour & remboursement</label>
                  <textarea
                    rows={2}
                    value={profileForm.return_policy}
                    onChange={(e) => setProfileForm({ ...profileForm, return_policy: e.target.value })}
                    className={sellerInputClass(isDark)}
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  {/* Colonne Gauche compacte : Logo (sans espace vide inutile) + Couleurs d'accentuation complètes */}
                  <div className="lg:col-span-5 space-y-4">
                    {/* Logo de la boutique — mise en page compacte horizontale */}
                    <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-3">
                      <div className="font-black">Logo de la boutique</div>
                      <div className="flex items-center gap-3.5">
                        <div
                          className="w-16 h-16 rounded-2xl overflow-hidden border-2 flex items-center justify-center font-black text-lg shrink-0"
                          style={{
                            borderColor:
                              getSwatchContrastText(profileForm.theme_accent) === '#0f172a'
                                ? '#94a3b8'
                                : profileForm.theme_accent,
                            backgroundColor: profileForm.shop_avatar_url ? 'transparent' : profileForm.theme_accent,
                            color: getSwatchContrastText(profileForm.theme_accent),
                          }}
                        >
                          {profileForm.shop_avatar_url ? (
                            <img src={profileForm.shop_avatar_url} alt="" className="w-full h-full object-cover" />
                          ) : (
                            (profileForm.shop_name || 'MB').slice(0, 2).toUpperCase()
                          )}
                        </div>
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="font-bold truncate">{profileForm.shop_name || 'Ma Boutique'}</div>
                          <button
                            type="button"
                            disabled={uploadingAsset === 'logo'}
                            onClick={() => logoRef.current?.click()}
                            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {uploadingAsset === 'logo' ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-400" />
                            ) : (
                              <Upload className="w-3.5 h-3.5 text-orange-400" />
                            )}
                            <span>{uploadingAsset === 'logo' ? 'Importation...' : 'Importer un logo'}</span>
                          </button>
                        </div>
                      </div>
                      <input
                        ref={logoRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleUploadBrandAsset(e.target.files?.[0] || null, 'shop_avatar_url')}
                      />
                    </div>

                    {/* Palette complète de couleurs d'accentuation (Noir, Blanc, 16 teintes + Sélecteur libre) */}
                    <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="font-black">Couleur d’accentuation de votre vitrine</label>
                        <span className="text-[10px] font-mono opacity-70 uppercase">{profileForm.theme_accent}</span>
                      </div>
                      <p className="text-[10.5px] opacity-65">
                        Habille l’en-tête de votre boutique, le cadre du logo, la spécialité, le bandeau promo et le bouton « Voir la boutique ».
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {THEME_SWATCHES.map((sw) => {
                          const selected = profileForm.theme_accent.toLowerCase() === sw.hex.toLowerCase();
                          const checkColor = getSwatchContrastText(sw.hex);
                          return (
                            <button
                              key={sw.hex}
                              type="button"
                              onClick={() => setProfileForm({ ...profileForm, theme_accent: sw.hex })}
                              className={`w-8 h-8 rounded-xl cursor-pointer transition flex items-center justify-center border ${
                                sw.hex === '#ffffff'
                                  ? 'border-slate-400'
                                  : sw.hex === '#111827'
                                  ? 'border-white/35'
                                  : 'border-white/15'
                              } ${selected ? 'ring-2 ring-orange-400 scale-110 shadow-lg' : 'opacity-90 hover:opacity-100'}`}
                              style={{ backgroundColor: sw.hex }}
                              title={sw.label}
                            >
                              {selected && <CheckCircle2 className="w-4 h-4" style={{ color: checkColor }} />}
                            </button>
                          );
                        })}
                        {/* Sélecteur libre pour n'importe quelle autre couleur */}
                        <label
                          className="h-8 px-2.5 rounded-xl border border-dashed border-white/25 bg-white/5 hover:bg-white/10 flex items-center gap-1.5 text-[10.5px] font-bold cursor-pointer"
                          title="Choisir une autre couleur personnalisée"
                        >
                          <input
                            type="color"
                            value={/^#[0-9a-fA-F]{6}$/.test(profileForm.theme_accent) ? profileForm.theme_accent : '#f97316'}
                            onChange={(e) => setProfileForm({ ...profileForm, theme_accent: e.target.value })}
                            className="w-4 h-4 rounded cursor-pointer border-0 bg-transparent p-0"
                          />
                          <span>Autre</span>
                        </label>
                      </div>
                    </div>
                  </div>

                  {/* Colonne Droite : Bannière de couverture (Plein espace par défaut + Option Réduire) + Aperçu Cliquable */}
                  <div className="lg:col-span-7 space-y-4">
                    <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-3">
                      <div>
                        <div className="font-black">Bannière de couverture (vitrine acheteur)</div>
                        <div className="text-[10.5px] opacity-65">
                          Par défaut, votre image occupe 100 % de tout l’espace de la bannière. Vous pouvez aussi ajuster le cadrage ou la réduire si besoin.
                        </div>
                      </div>

                      {profileForm.shop_banner_url ? (
                        <div
                          className="relative w-full h-44 sm:h-56 rounded-xl overflow-hidden border"
                          style={{
                            borderColor:
                              getSwatchContrastText(profileForm.theme_accent) === '#0f172a'
                                ? '#cbd5e1'
                                : `${profileForm.theme_accent}60`,
                          }}
                        >
                          {profileForm.banner_fit_mode === 'reduced' ? (
                            <>
                              <img
                                src={profileForm.shop_banner_url}
                                alt=""
                                aria-hidden="true"
                                className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-85 brightness-95"
                              />
                              <img
                                src={profileForm.shop_banner_url}
                                alt="Aperçu bannière"
                                className="relative z-10 w-full h-full object-contain"
                                style={{ objectPosition: `center ${profileForm.banner_pos_y}%` }}
                              />
                            </>
                          ) : (
                            <img
                              src={profileForm.shop_banner_url}
                              alt="Aperçu bannière"
                              className="w-full h-full object-cover"
                              style={{ objectPosition: `center ${profileForm.banner_pos_y}%` }}
                            />
                          )}
                          <div
                            className="absolute inset-x-0 bottom-0 z-20 h-1.5"
                            style={{ backgroundColor: profileForm.theme_accent }}
                          />
                        </div>
                      ) : (
                        <div className="w-full h-32 rounded-xl border border-dashed border-white/15 flex items-center justify-center text-[11px] opacity-60">
                          Aucune bannière ajoutée pour le moment
                        </div>
                      )}

                      {/* Contrôles d'adaptation de la bannière */}
                      {profileForm.shop_banner_url && (
                        <div className="space-y-2 p-2.5 rounded-xl bg-black/15 border border-white/10">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10.5px] font-bold opacity-75 mr-1">Affichage :</span>
                            <button
                              type="button"
                              onClick={() => setProfileForm({ ...profileForm, banner_fit_mode: 'full' })}
                              className={`px-2.5 py-1 rounded-lg text-[10.5px] font-black cursor-pointer transition ${
                                profileForm.banner_fit_mode === 'full'
                                  ? 'bg-orange-500 text-white'
                                  : 'bg-white/10 opacity-80 hover:opacity-100'
                              }`}
                            >
                              Plein espace (par défaut)
                            </button>
                            <button
                              type="button"
                              onClick={() => setProfileForm({ ...profileForm, banner_fit_mode: 'reduced' })}
                              className={`px-2.5 py-1 rounded-lg text-[10.5px] font-black cursor-pointer transition ${
                                profileForm.banner_fit_mode === 'reduced'
                                  ? 'bg-orange-500 text-white'
                                  : 'bg-white/10 opacity-80 hover:opacity-100'
                              }`}
                            >
                              Réduire (afficher en entier)
                            </button>
                          </div>
                          {profileForm.banner_fit_mode === 'full' && (
                            <div className="flex items-center gap-2 text-[10.5px]">
                              <span className="opacity-75 shrink-0">Cadrage :</span>
                              <span className="opacity-60">Haut</span>
                              <input
                                type="range"
                                min={0}
                                max={100}
                                value={profileForm.banner_pos_y}
                                onChange={(e) => setProfileForm({ ...profileForm, banner_pos_y: Number(e.target.value) })}
                                className="flex-1 accent-orange-500 cursor-pointer"
                              />
                              <span className="opacity-60">Bas</span>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={uploadingAsset === 'banner'}
                          onClick={() => bannerRef.current?.click()}
                          className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {uploadingAsset === 'banner' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-400" />
                          ) : (
                            <Upload className="w-3.5 h-3.5 text-orange-400" />
                          )}
                          <span>{uploadingAsset === 'banner' ? 'Importation...' : 'Importer une bannière'}</span>
                        </button>
                        {profileForm.shop_banner_url && (
                          <button
                            type="button"
                            onClick={() => {
                              setProfileForm((p) => ({ ...p, shop_banner_url: '' }));
                              setClearBannerFlag(true);
                              notify('Bannière retirée — cliquez sur Enregistrer les paramètres pour confirmer.');
                            }}
                            className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 font-bold cursor-pointer"
                          >
                            Retirer
                          </button>
                        )}
                      </div>
                      <input
                        ref={bannerRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleUploadBrandAsset(e.target.files?.[0] || null, 'shop_banner_url')}
                      />
                    </div>

                    {/* Aperçu en direct + Bouton CLIQUABLE « Voir la boutique → » */}
                    {(() => {
                      const contrastTxt = getSwatchContrastText(profileForm.theme_accent);
                      const isLight = contrastTxt === '#0f172a';
                      return (
                        <div
                          className="p-3.5 rounded-2xl border space-y-2.5 transition-all"
                          style={{
                            borderColor: isLight ? '#cbd5e1' : `${profileForm.theme_accent}55`,
                            background: isLight
                              ? 'linear-gradient(135deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.05) 100%)'
                              : `linear-gradient(135deg, ${profileForm.theme_accent}22 0%, ${profileForm.theme_accent}08 65%, transparent 100%)`,
                          }}
                        >
                          <div className="text-[10px] font-black uppercase tracking-wider opacity-70">
                            Aperçu en direct sur votre boutique
                          </div>
                          {profileForm.promo_banner_text && (
                            <div
                              className="px-2.5 py-1.5 rounded-lg text-[10.5px] font-extrabold truncate border"
                              style={{
                                backgroundColor: profileForm.theme_accent,
                                color: contrastTxt,
                                borderColor: isLight ? '#cbd5e1' : 'transparent',
                              }}
                            >
                              ✨ {profileForm.promo_banner_text}
                            </div>
                          )}
                          <div className="flex flex-wrap items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                className="w-10 h-10 rounded-xl border-2 overflow-hidden flex items-center justify-center font-black text-xs shrink-0"
                                style={{
                                  borderColor: isLight ? '#94a3b8' : profileForm.theme_accent,
                                  backgroundColor: profileForm.shop_avatar_url ? 'transparent' : profileForm.theme_accent,
                                  color: contrastTxt,
                                }}
                              >
                                {profileForm.shop_avatar_url ? (
                                  <img src={profileForm.shop_avatar_url} alt="" className="w-full h-full object-cover" />
                                ) : (
                                  (profileForm.shop_name || 'DK').slice(0, 2).toUpperCase()
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="font-black text-xs truncate">{profileForm.shop_name || 'Ma Boutique'}</div>
                                <span
                                  className="inline-block px-2 py-0.5 rounded-md text-[9.5px] font-extrabold border mt-0.5 truncate max-w-[190px]"
                                  style={
                                    isLight
                                      ? { backgroundColor: '#ffffff', borderColor: '#cbd5e1', color: '#0f172a' }
                                      : {
                                          backgroundColor: `${profileForm.theme_accent}22`,
                                          borderColor: `${profileForm.theme_accent}55`,
                                          color: profileForm.theme_accent,
                                        }
                                  }
                                >
                                  {profileForm.shop_category}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={handleOpenLiveShopPreview}
                              className="px-3.5 py-2 rounded-xl text-[11px] font-black shrink-0 shadow-sm cursor-pointer transition hover:brightness-110 active:scale-95 border"
                              style={{
                                backgroundColor: profileForm.theme_accent,
                                color: contrastTxt,
                                borderColor: isLight ? '#cbd5e1' : 'transparent',
                              }}
                            >
                              Voir la boutique →
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold mb-1">Ordre d’affichage des produits côté acheteur</label>
                    <select
                      value={profileForm.display_order_mode}
                      onChange={(e) => setProfileForm({ ...profileForm, display_order_mode: e.target.value })}
                      className={sellerInputClass(isDark)}
                    >
                      <option value="newest">Nouveautés d’abord</option>
                      <option value="best_sellers">Meilleures ventes d’abord</option>
                      <option value="price_asc">Prix croissant</option>
                      <option value="promos">Promotions en tête</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Bandeau promotionnel (visible en haut de votre boutique)</label>
                    <input
                      value={profileForm.promo_banner_text}
                      onChange={(e) => setProfileForm({ ...profileForm, promo_banner_text: e.target.value })}
                      placeholder="Ex: Livraison offerte dès 20 000 FCFA !"
                      className={sellerInputClass(isDark)}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={savingProfile}
                className="px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-white font-black flex items-center gap-1.5 cursor-pointer"
              >
                {savingProfile && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{savingProfile ? 'Enregistrement...' : 'Enregistrer les paramètres'}</span>
              </button>
            </div>
          </form>
        </SellerCard>
      )}

      {/* ONGLET 3 : ÉQUIPE & COLLABORATEURS (PRO — CODES UNIQUES, PRÉSENCE LIVE, BLOCAGE, HISTORIQUE COMPLET) */}
      {setTab === 'team' && !isCollaborator && (
        <div className="space-y-4">
          <SellerCard isDark={isDark} className="p-4 sm:p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black flex items-center gap-2">
                  <Users className="w-4 h-4 text-orange-400" />
                  <span>Gestion des Collaborateurs & Accès par Menu</span>
                </h3>
                <p className="opacity-70 mt-0.5">
                  Ajoutez un compte StudyCloud, cochez ses menus autorisés, remettez-lui son code secret unique et suivez son activité en direct.
                </p>
              </div>
              <button
                type="button"
                onClick={openAddCollaboratorModal}
                className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Plus className="w-4 h-4" /> Ajouter un collaborateur
              </button>
            </div>

            {data.teamMembers.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-white/15 text-center space-y-2 opacity-75">
                <Users className="w-8 h-8 mx-auto text-orange-400 opacity-80" />
                <div className="font-black text-sm">Aucun collaborateur connecté à votre boutique</div>
                <p className="text-[11px] max-w-md mx-auto">
                  Ajoutez un membre possédant un compte StudyCloud, choisissez exactement les menus auxquels il a accès et transmettez-lui son code secret unique.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {data.teamMembers.map((tm) => {
                  const isBlocked = tm.status === 'blocked';
                  const isJoined = Boolean(tm.joined_at);
                  return (
                    <div
                      key={tm.id}
                      className={`p-4 rounded-2xl border space-y-3 ${
                        isBlocked
                          ? 'bg-rose-500/5 border-rose-500/35'
                          : isDark
                          ? 'bg-white/[0.03] border-white/10'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      {/* En-tête Collaborateur : Identité + Présence En Ligne + Numéro Synchronisé */}
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="relative w-11 h-11 rounded-2xl bg-orange-500/20 text-orange-400 font-black text-sm flex items-center justify-center overflow-hidden shrink-0">
                            {tm.avatar_url ? (
                              <img src={tm.avatar_url} alt="" className="w-full h-full object-cover" />
                            ) : (
                              (tm.name || 'CO').slice(0, 2).toUpperCase()
                            )}
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 ${
                                isDark ? 'border-[#121622]' : 'border-white'
                              } ${tm.is_online && !isBlocked ? 'bg-emerald-500 animate-pulse' : 'bg-slate-500'}`}
                              title={tm.is_online ? 'En ligne maintenant' : 'Hors ligne'}
                            />
                          </div>
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-black text-sm">{tm.name}</span>
                              <span className="px-2 py-0.5 rounded-full bg-orange-500/15 text-orange-400 text-[10px] font-black">
                                {tm.role}
                              </span>
                              {isBlocked ? (
                                <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 text-[10px] font-black">
                                  Bloqué
                                </span>
                              ) : tm.is_online ? (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-black">
                                  ● En ligne
                                </span>
                              ) : isJoined ? (
                                <span className="px-2 py-0.5 rounded-full bg-slate-500/20 text-slate-400 text-[10px] font-bold">
                                  Hors ligne
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 text-[10px] font-bold">
                                  En attente de 1ʳᵉ connexion
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] opacity-80">
                              <span className="flex items-center gap-1">
                                <Mail className="w-3 h-3 text-sky-400" /> {tm.email}
                              </span>
                              <span className="flex items-center gap-1 font-bold text-emerald-400" title="Numéro synchronisé automatiquement avec le compte StudyCloud">
                                <Phone className="w-3 h-3" /> {tm.phone || 'Numéro non renseigné'} <span className="text-[9.5px] opacity-75">(live)</span>
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10.5px] opacity-65">
                              <span className="flex items-center gap-1">
                                <Clock className="w-3 h-3" /> Dernière connexion : <strong>{formatDateTime(tm.last_login_at)}</strong>
                              </span>
                              <span className="flex items-center gap-1">
                                Déconnexion : <strong>{formatDateTime(tm.last_logout_at)}</strong>
                              </span>
                              <span>Sessions : <strong>{tm.sessions_count || 0}</strong></span>
                            </div>
                          </div>
                        </div>

                        {/* Boutons rapides de gestion */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openCollaboratorActivity(tm)}
                            className="px-2.5 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-400 font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Activity className="w-3.5 h-3.5" /> Activités & Connexions
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditCollaboratorModal(tm)}
                            className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-orange-400" /> Accès ({tm.permissions.length})
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const res = await SellerCenterAPI.toggleTeamBlock(tm.id);
                                notify(res.status === 'blocked' ? `${tm.name} a été bloqué.` : `${tm.name} a été débloqué.`);
                                onRefresh();
                              } catch (e: any) {
                                notify(e.message);
                              }
                            }}
                            className={`px-2.5 py-1.5 rounded-xl font-bold flex items-center gap-1 cursor-pointer ${
                              isBlocked
                                ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400'
                                : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-400'
                            }`}
                          >
                            {isBlocked ? <Unlock className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                            <span>{isBlocked ? 'Débloquer' : 'Bloquer'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!window.confirm(`Supprimer définitivement ${tm.name} de votre équipe ?`)) return;
                              await SellerCenterAPI.deleteTeamMember(tm.id);
                              notify('Collaborateur supprimé.');
                              onRefresh();
                            }}
                            className="p-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 cursor-pointer"
                            title="Supprimer définitivement"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Zone Code Secret Unique */}
                      <div className="p-2.5 rounded-xl bg-black/15 border border-white/10 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <KeyRound className="w-4 h-4 text-amber-400 shrink-0" />
                          <div className="text-[11px] min-w-0">
                            <span className="opacity-70 mr-1.5">Code secret unique :</span>
                            {tm.invite_code ? (
                              <span className="font-mono font-black tracking-wider text-amber-400">{tm.invite_code}</span>
                            ) : (
                              <span className="italic opacity-60">Code supprimé (n’affecte pas le collaborateur déjà connecté)</span>
                            )}
                            {tm.invite_code && Number(tm.invite_code_claimed || 0) === 1 && (
                              <span className="ml-2 px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 text-[9.5px] font-black">
                                Déjà utilisé par ce compte
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {tm.invite_code && (
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(tm.invite_code || '');
                                notify('Code secret copié !');
                              }}
                              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Copy className="w-3 h-3" /> Copier
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await SellerCenterAPI.manageTeamCode(tm.id, 'regenerate');
                              notify(`Nouveau code généré : ${res.invite_code}`);
                              onRefresh();
                            }}
                            className="px-2.5 py-1 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 text-orange-400 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" /> Générer un code
                          </button>
                          {tm.invite_code && (
                            <button
                              type="button"
                              onClick={async () => {
                                await SellerCenterAPI.manageTeamCode(tm.id, 'delete');
                                notify('Code secret supprimé (le collaborateur connecté reste actif).');
                                onRefresh();
                              }}
                              className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-[10.5px] font-bold cursor-pointer"
                            >
                              Supprimer le code
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Menus autorisés */}
                      <div className="flex flex-wrap gap-1.5">
                        {tm.permissions.map((perm) => (
                          <span
                            key={perm}
                            className="px-2 py-0.5 rounded-lg bg-white/5 border border-white/10 text-[10px] font-bold opacity-85"
                          >
                            ✓ {getMenuLabel(perm)}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SellerCard>
        </div>
      )}

      {/* ONGLET 4 : SÉCURITÉ, VÉRIFICATION OFFICIELLE, MESSAGES ADMIN & JOURNAL DES ACTIONS (2FA SUPPRIMÉ) */}
      {setTab === 'security' && !isCollaborator && (
        <div className="space-y-4">
          {/* Bloc Vérification Officielle connectée au menu Admin « Gestion des Boutiques » */}
          <SellerCard isDark={isDark} className="p-4 sm:p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center shrink-0">
                  <BadgeCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black">Vérification Officielle de la Boutique</h3>
                  <p className="opacity-65">
                    Demandez la certification de votre boutique : l’administrateur examine votre dossier complet et valide votre badge bleu vérifié.
                  </p>
                </div>
              </div>
              <span
                className={`px-3 py-1 rounded-full font-black flex items-center gap-1.5 text-[11px] ${
                  verificationStatus === 'verified'
                    ? 'bg-emerald-500/20 text-emerald-400'
                    : verificationStatus === 'pending'
                    ? 'bg-amber-500/20 text-amber-400'
                    : verificationStatus === 'rejected'
                    ? 'bg-rose-500/20 text-rose-400'
                    : 'bg-slate-500/20 text-slate-400'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {verificationStatus === 'verified'
                  ? 'Boutique Vérifiée ✓'
                  : verificationStatus === 'pending'
                  ? 'Demande en attente de validation'
                  : verificationStatus === 'rejected'
                  ? 'Demande refusée'
                  : 'Non vérifiée'}
              </span>
            </div>

            {verificationJustification && (
              <div
                className={`p-3 rounded-xl border text-xs ${
                  verificationStatus === 'verified'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                }`}
              >
                <div className="font-black mb-0.5">Décision & justification de l’administration :</div>
                <p className="opacity-90 leading-relaxed">{verificationJustification}</p>
              </div>
            )}

            {verificationStatus !== 'verified' && (
              <div className="space-y-2.5 p-3.5 rounded-2xl bg-white/5 border border-white/10">
                <label className="block font-bold">
                  Message ou précision à joindre à votre demande (optionnel)
                </label>
                <textarea
                  rows={2}
                  value={verifNote}
                  onChange={(e) => setVerifNote(e.target.value)}
                  placeholder="Ex: Boutique active à Cocody, livraison rapide, tous mes produits sont conformes..."
                  className={sellerInputClass(isDark)}
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={submittingVerif || verificationStatus === 'pending'}
                    onClick={handleRequestVerification}
                    className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-white font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    {submittingVerif ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BadgeCheck className="w-4 h-4" />}
                    <span>
                      {verificationStatus === 'pending'
                        ? 'Demande déjà envoyée (en cours d’examen)'
                        : verificationStatus === 'rejected'
                        ? 'Renvoyer une demande de vérification'
                        : 'Demander la vérification de ma boutique'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </SellerCard>

          {/* Messages personnels reçus de l'Administration (Gestion des Boutiques) */}
          {(data.adminMessages || []).length > 0 && (
            <SellerCard isDark={isDark} className="p-4 sm:p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-violet-400" />
                  <span>Messages de l’Administration ({data.adminMessages?.length})</span>
                </h3>
                <button
                  type="button"
                  onClick={async () => {
                    await SellerCenterAPI.markAdminMessageRead();
                    notify('Messages marqués comme lus.');
                    onRefresh();
                  }}
                  className="text-[11px] font-bold text-orange-400 hover:underline cursor-pointer"
                >
                  Tout marquer comme lu
                </button>
              </div>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {(data.adminMessages || []).map((msg) => (
                  <div
                    key={msg.id}
                    className={`p-3 rounded-xl border space-y-1 ${
                      !msg.is_read
                        ? 'bg-violet-500/10 border-violet-500/35'
                        : 'bg-white/5 border-white/10'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-black text-xs">{msg.title}</span>
                      <span className="text-[10px] opacity-60">{formatDateTime(msg.created_at)}</span>
                    </div>
                    <p className="opacity-85 whitespace-pre-line leading-relaxed">{msg.message}</p>
                    {msg.justification && (
                      <div className="text-[11px] opacity-75 pt-1 border-t border-white/10">
                        <strong>Justification :</strong> {msg.justification}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </SellerCard>
          )}

          {/* Alertes de sécurité + Journal des actions (déplacé ici) + Suppression */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <SellerCard isDark={isDark} className="lg:col-span-6 p-4 sm:p-5 space-y-4 text-xs">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-orange-400" />
                <div>
                  <h3 className="text-sm font-black">Protection & Gestion de la boutique</h3>
                  <p className="opacity-65">Traçabilité automatique et zone de suppression</p>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className={`p-3 rounded-xl border ${isDark ? 'bg-emerald-500/10 border-emerald-500/25' : 'bg-emerald-50 border-emerald-200'}`}>
                  <div className="font-bold text-emerald-400">Journalisation & alertes toujours actives</div>
                  <p className="opacity-80 text-[11px] mt-1 leading-relaxed">
                    Toutes les actions sensibles (modifications de produits, commandes, stocks, finances et connexions collaborateurs) sont enregistrées automatiquement dans le journal ci-contre, et la cloche en haut du tableau de bord vous signale chaque nouvelle commande en direct.
                  </p>
                </div>
                <div className={`p-3 rounded-xl border ${isDark ? 'bg-rose-500/5 border-rose-500/25' : 'bg-rose-50 border-rose-200'}`}>
                  <div className="font-bold text-rose-400">Zone sensible — Fermeture de la boutique</div>
                  <p className="opacity-75 text-[11px] mt-1 leading-relaxed">
                    La suppression retire votre vitrine et vos produits de StudyMarket. Cette action demande votre confirmation explicite.
                  </p>
                  <button
                    type="button"
                    onClick={onDeleteShopRequest}
                    className="mt-3 px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 border border-rose-500/30 font-bold cursor-pointer"
                  >
                    Supprimer la boutique
                  </button>
                </div>
              </div>
            </SellerCard>

            {/* Journal des actions & Connexions (déplacé ici comme demandé) */}
            <SellerCard isDark={isDark} className="lg:col-span-6 p-4 sm:p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black flex items-center gap-2">
                  <Activity className="w-4 h-4 text-orange-400" />
                  <span>Journal des actions & Connexions</span>
                </h3>
                <span className="text-[10.5px] opacity-60">{data.activityLogs.length} événement(s)</span>
              </div>
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {data.activityLogs.length === 0 ? (
                  <div className="opacity-60 py-6 text-center">Aucune activité enregistrée pour l’instant.</div>
                ) : (
                  data.activityLogs.slice(0, 40).map((al) => (
                    <div key={al.id} className="p-2.5 rounded-xl bg-white/5 border border-white/5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">{al.action}</span>
                        {al.menu_id && (
                          <span className="px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-400 text-[9.5px] font-bold">
                            {al.menu_id}
                          </span>
                        )}
                      </div>
                      <div className="text-[10.5px] opacity-70 mt-0.5">
                        <strong>{al.actor_name}</strong>
                        {al.details ? ` • ${al.details}` : ''} • {formatDateTime(al.created_at)}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </SellerCard>
          </div>
        </div>
      )}

      {/* MODALE AJOUTER / MODIFIER UN COLLABORATEUR (CHECKLIST COMPLÈTE DES 16 MENUS + COMPTE STUDYCLOUD) */}
      <SellerModal
        open={teamModal}
        onClose={() => !savingMember && setTeamModal(false)}
        title={editingMemberId ? 'Modifier les accès du collaborateur' : 'Ajouter un collaborateur StudyCloud'}
        isDark={isDark}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveCollaborator} className="space-y-4 text-xs">
          <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/25 text-[11px] leading-relaxed">
            Le collaborateur doit posséder un <strong>compte StudyCloud existant</strong>. Son numéro de téléphone reste synchronisé en temps réel : s’il le modifie un jour sur son compte, il se mettra à jour automatiquement ici.
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-bold mb-1">Email du compte StudyCloud *</label>
              <div className="flex gap-2">
                <input
                  required
                  type="email"
                  disabled={Boolean(editingMemberId)}
                  placeholder="collaborateur@email.com"
                  value={empForm.email}
                  onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })}
                  className={`${sellerInputClass(isDark)} flex-1`}
                />
                {!editingMemberId && (
                  <button
                    type="button"
                    disabled={lookupLoading}
                    onClick={handleLookupEmployee}
                    className="px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-white font-black flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    {lookupLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                    <span>Vérifier compte</span>
                  </button>
                )}
              </div>
              {lookupResult && (
                <div
                  className={`mt-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold ${
                    lookupResult.found ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
                  }`}
                >
                  {lookupResult.message}
                </div>
              )}
            </div>

            <div>
              <label className="block font-bold mb-1">Nom complet du collaborateur *</label>
              <input
                required
                placeholder="Ex: Kouadio Marc"
                value={empForm.name}
                onChange={(e) => setEmpForm({ ...empForm, name: e.target.value })}
                className={sellerInputClass(isDark)}
              />
            </div>

            <div>
              <label className="block font-bold mb-1">Numéro de téléphone (synchronisé live)</label>
              <input
                placeholder="Auto-rempli depuis le compte StudyCloud"
                value={empForm.phone}
                onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })}
                className={sellerInputClass(isDark)}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block font-bold mb-1">Poste / Rôle</label>
              <select
                value={empForm.role}
                onChange={(e) => setEmpForm({ ...empForm, role: e.target.value })}
                className={sellerInputClass(isDark)}
              >
                <option>Administrateur Boutique</option>
                <option>Gestionnaire commandes</option>
                <option>Catalogue & stocks</option>
                <option>Service client & avis</option>
                <option>Marketing & Publicités</option>
                <option>Livreur / Logistique</option>
                <option>Comptable / Finances</option>
              </select>
            </div>
          </div>

          {/* Checklist complète de tous les menus & fonctionnalités */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-black text-xs">
                Cochez les menus & fonctionnalités autorisés ({empForm.permissions.length}/{SELLER_PERMISSION_CATALOG.length})
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setEmpForm((p) => ({ ...p, permissions: SELLER_PERMISSION_CATALOG.map((x) => x.id) }))}
                  className="text-orange-400 font-bold hover:underline cursor-pointer"
                >
                  Tout cocher
                </button>
                <span className="opacity-40">•</span>
                <button
                  type="button"
                  onClick={() => setEmpForm((p) => ({ ...p, permissions: [] }))}
                  className="text-slate-400 font-bold hover:underline cursor-pointer"
                >
                  Tout décocher
                </button>
              </div>
            </div>

            <div className="max-h-64 overflow-y-auto pr-1 space-y-3">
              {permGroups.map((grp) => (
                <div key={grp} className="space-y-1.5">
                  <div className="text-[10px] font-black uppercase tracking-wider text-orange-400 px-1">{grp}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {SELLER_PERMISSION_CATALOG.filter((p) => p.group === grp).map((perm) => {
                      const checked = empForm.permissions.includes(perm.id);
                      return (
                        <label
                          key={perm.id}
                          className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer transition ${
                            checked
                              ? 'bg-orange-500/15 border-orange-500/45'
                              : isDark
                              ? 'bg-white/[0.03] border-white/10 hover:bg-white/5'
                              : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setEmpForm((p) => ({
                                ...p,
                                permissions: e.target.checked
                                  ? [...p.permissions, perm.id]
                                  : p.permissions.filter((x) => x !== perm.id),
                              }))
                            }
                            className="w-4 h-4 mt-0.5 accent-orange-500 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-bold leading-tight">{perm.label}</div>
                            <div className="text-[10px] opacity-65 mt-0.5">{perm.desc}</div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={() => setTeamModal(false)}
              className="px-4 py-2 rounded-xl border border-white/15 font-bold cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={savingMember}
              className="px-5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-white font-black flex items-center gap-1.5 cursor-pointer"
            >
              {savingMember && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{editingMemberId ? 'Enregistrer les accès' : 'Ajouter & Générer le code secret'}</span>
            </button>
          </div>
        </form>
      </SellerModal>

      {/* MODALE CODE SECRET GÉNÉRÉ (APRÈS AJOUT) */}
      <SellerModal
        open={Boolean(generatedCodeModal)}
        onClose={() => setGeneratedCodeModal(null)}
        title="Code secret unique généré !"
        isDark={isDark}
        maxWidthClass="max-w-md"
      >
        {generatedCodeModal && (() => {
          const ownerEmailDisplay = data.accessContext?.actorEmail || sp.email || '';
          const ownerNameDisplay = data.accessContext?.actorName || '';
          const fullInviteMsg = [
            `Invitation Collaborateur — Boutique ${shopName}`,
            `• Nom exact de la boutique : ${shopName}`,
            `• Email du propriétaire : ${ownerEmailDisplay}`,
            `• Nom d'utilisateur du propriétaire : ${ownerNameDisplay}`,
            `• Code secret unique : ${generatedCodeModal.code}`,
            `(Connectez-vous sur StudyCloud avec votre compte ${generatedCodeModal.email} puis cliquez sur Collaboration → Rejoindre une boutique.)`,
          ].join('\n');
          return (
            <div className="space-y-4 text-xs">
              <div className="text-center space-y-1.5">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                  <KeyRound className="w-6 h-6" />
                </div>
                <div className="font-black text-sm">Transmettez ces 4 informations à {generatedCodeModal.name}</div>
                <p className="opacity-75">
                  Ce code est <strong>unique</strong> et protégé : seul le compte StudyCloud <strong>{generatedCodeModal.email}</strong> pourra l’utiliser.
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-black/25 border border-white/10 space-y-1.5 text-[11.5px]">
                <div><span className="opacity-65">Nom de la boutique :</span> <strong className="text-orange-400">{shopName}</strong></div>
                <div><span className="opacity-65">Email propriétaire :</span> <strong>{ownerEmailDisplay || '(Votre email StudyCloud)'}</strong></div>
                <div><span className="opacity-65">Nom d’utilisateur propriétaire :</span> <strong>{ownerNameDisplay || '(Votre nom StudyCloud)'}</strong></div>
                <div className="pt-1 border-t border-white/10">
                  <span className="opacity-65 block mb-1">Code secret unique :</span>
                  <div className="p-2.5 rounded-xl bg-black/35 border border-amber-500/40 font-mono text-base font-black tracking-widest text-amber-400 text-center select-all">
                    {generatedCodeModal.code}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(fullInviteMsg);
                    notify('Les 4 informations d’invitation ont été copiées !');
                  }}
                  className="px-4 py-2 rounded-xl bg-orange-500 text-white font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-4 h-4" /> Copier les 4 infos à envoyer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(generatedCodeModal.code);
                    notify('Code secret copié !');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-white/10 font-bold cursor-pointer"
                >
                  Code seul
                </button>
                <button
                  type="button"
                  onClick={() => setGeneratedCodeModal(null)}
                  className="px-3.5 py-2 rounded-xl border border-white/15 font-bold cursor-pointer"
                >
                  Fermer
                </button>
              </div>
            </div>
          );
        })()}
      </SellerModal>

      {/* MODALE SUIVI & ACTIVITÉS COMPLÈTES D'UN COLLABORATEUR (JOURS, MOIS, CONNEXIONS, MENUS VISITÉS) */}
      <SellerModal
        open={activityModalOpen}
        onClose={() => setActivityModalOpen(false)}
        title="Suivi détaillé du collaborateur"
        isDark={isDark}
        maxWidthClass="max-w-2xl"
      >
        {activityLoading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-orange-500" />
            <span>Chargement des connexions et activités...</span>
          </div>
        ) : activityDetail ? (
          <div className="space-y-4 text-xs">
            {/* Résumé présence live */}
            <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-black text-sm flex items-center gap-2">
                  <span>{activityDetail.member?.name}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                      activityDetail.member?.is_online
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : 'bg-slate-500/20 text-slate-400'
                    }`}
                  >
                    {activityDetail.member?.is_online ? '● En ligne maintenant' : 'Hors ligne'}
                  </span>
                </div>
                <div className="opacity-75 mt-1">
                  {activityDetail.member?.email} • Tél live : <strong>{activityDetail.member?.phone || '-'}</strong>
                </div>
              </div>
              <div className="text-right text-[11px] opacity-80">
                <div>Dernière connexion : <strong>{formatDateTime(activityDetail.member?.last_login_at)}</strong></div>
                <div>Dernière déconnexion : <strong>{formatDateTime(activityDetail.member?.last_logout_at)}</strong></div>
              </div>
            </div>

            {/* Jours & Mois actifs + Menus visités */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                <div className="text-[10px] uppercase font-black opacity-60 flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-orange-400" /> Mois actifs
                </div>
                <div className="flex flex-wrap gap-1 mt-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedActivityMonth('all')}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                      selectedActivityMonth === 'all' ? 'bg-orange-500 text-white' : 'bg-white/10'
                    }`}
                  >
                    Tous
                  </button>
                  {(activityDetail.summary?.monthsActive || []).map((m: string) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSelectedActivityMonth(m)}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                        selectedActivityMonth === m ? 'bg-orange-500 text-white' : 'bg-white/10'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                <div className="text-[10px] uppercase font-black opacity-60">Jours connectés</div>
                <div className="text-lg font-black text-emerald-400 mt-0.5">
                  {(activityDetail.summary?.daysActive || []).length} jour(s)
                </div>
                <div className="text-[10px] opacity-65 truncate">
                  {(activityDetail.summary?.daysActive || []).slice(0, 4).join(', ') || 'Aucun'}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                <div className="text-[10px] uppercase font-black opacity-60 flex items-center gap-1">
                  <Eye className="w-3 h-3 text-sky-400" /> Menus visités
                </div>
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {(activityDetail.summary?.menusVisited || []).length === 0 ? (
                    <span className="opacity-60 text-[10.5px]">Aucun</span>
                  ) : (
                    (activityDetail.summary?.menusVisited || []).map((mid: string) => (
                      <span key={mid} className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 text-[10px] font-bold">
                        {mid}
                      </span>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Historique des Sessions (Connexions / Déconnexions) */}
            <div className="space-y-1.5">
              <div className="font-black text-xs">Historique des connexions & déconnexions</div>
              <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                {(activityDetail.sessions || [])
                  .filter((s: any) => selectedActivityMonth === 'all' || String(s.month_key || '') === selectedActivityMonth)
                  .map((s: any) => (
                    <div key={s.id} className="p-2.5 rounded-xl bg-white/5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span>
                        <strong>{s.day_key || String(s.login_at).slice(0, 10)}</strong> • Entrée : {formatDateTime(s.login_at)}
                      </span>
                      <span className={s.is_active ? 'text-emerald-400 font-black' : 'opacity-70'}>
                        {s.is_active ? '● Session en cours' : `Sortie : ${formatDateTime(s.logout_at || s.last_seen_at)}`}
                      </span>
                    </div>
                  ))}
                {(activityDetail.sessions || []).length === 0 && (
                  <div className="opacity-60 py-3 text-center">Aucune session enregistrée.</div>
                )}
              </div>
            </div>

            {/* Actions réalisées & Menus ouverts */}
            <div className="space-y-1.5">
              <div className="font-black text-xs">Activités & Menus ouverts</div>
              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                {(activityDetail.activities || [])
                  .filter((a: any) => selectedActivityMonth === 'all' || String(a.created_at || '').startsWith(selectedActivityMonth))
                  .map((a: any) => (
                    <div key={a.id} className="p-2.5 rounded-xl bg-white/5 flex items-start justify-between gap-2 text-[11px]">
                      <div>
                        <div className="font-bold">{a.action}</div>
                        <div className="opacity-70">{a.details}</div>
                      </div>
                      <div className="text-right shrink-0">
                        {a.menu_id && (
                          <div className="px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-400 text-[9.5px] font-bold mb-0.5">
                            {a.menu_id}
                          </div>
                        )}
                        <div className="text-[10px] opacity-60">{formatDateTime(a.created_at)}</div>
                      </div>
                    </div>
                  ))}
                {(activityDetail.activities || []).length === 0 && (
                  <div className="opacity-60 py-3 text-center">Aucune activité enregistrée.</div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="py-6 text-center opacity-60 text-xs flex items-center justify-center gap-2">
            <AlertTriangle className="w-4 h-4" /> Aucune donnée disponible.
          </div>
        )}
      </SellerModal>
    </div>
  );
};
