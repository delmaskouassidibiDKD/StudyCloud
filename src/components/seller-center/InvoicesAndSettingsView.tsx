/**
 * Factures, Documents, Rapports, Catalogue Digital & QR Boutique (Pages 35–36, 42–43)
 * + Paramètres Boutique, Personnalisation, Multi-Store Manager, Équipe & Sécurité (Pages 36–37, 42)
 */
import React, { useState, useRef } from 'react';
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
  Building,
  Lock,
} from 'lucide-react';
import { SellerCard, SellerModal, sellerInputClass } from './SellerUiPrimitives';
import type { SellerBootstrapData } from './types';
import {
  SellerCenterAPI,
  buildDeterministicQrSvg,
  exportRowsToCsv,
  exportRowsToExcel,
  formatFcfa,
  generateDigitalCatalogPdf,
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
  { id: 'sales_invoices', title: 'Factures de vente', desc: 'Toutes vos factures clients générées sur la période' },
  { id: 'purchase_orders', title: 'Bons de commande', desc: 'Récapitulatif des commandes validées' },
  { id: 'delivery_notes', title: 'Bons de livraison', desc: 'Justificatifs d’expédition et transporteurs' },
  { id: 'payment_receipts', title: 'Reçus de paiement', desc: 'Reçus horodatés des paiements clients' },
  { id: 'refund_proofs', title: 'Justificatifs de remboursement', desc: 'Historique des retours et remboursements' },
  { id: 'commission_statements', title: 'Relevés de commissions', desc: 'Détail transparent des commissions DKD' },
  { id: 'sales_report', title: 'Rapport de ventes', desc: 'Chiffre d’affaires, quantités et panier moyen' },
  { id: 'stock_report', title: 'Rapport de stocks', desc: 'Disponibles, réservés, transit, défectueux et valeur' },
  { id: 'ads_report', title: 'Rapport publicitaire', desc: 'Impressions, clics, dépenses et ROAS DKD Ads' },
  { id: 'traffic_report', title: 'Rapport de fréquentation', desc: 'Vues, visiteurs uniques et taux de conversion' },
  { id: 'profit_report', title: 'Rapport de bénéfices', desc: 'Marge nette après coûts, commissions et publicités' },
];

const THEME_SWATCHES = ['#f97316', '#ea580c', '#f59e0b', '#10b981', '#0ea5e9', '#8b5cf6', '#ec4899'];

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
  const [docStart, setDocStart] = useState(new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [docEnd, setDocEnd] = useState(new Date().toISOString().slice(0, 10));

  // Paramètres Boutique Tabs
  const [setTab, setSetTab] = useState<'info' | 'branding' | 'stores' | 'team' | 'security'>('info');
  const [profileForm, setProfileForm] = useState({
    shop_name: sp.shop_name || '',
    shop_phone: sp.shop_phone || '',
    shop_whatsapp: sp.shop_whatsapp || '',
    shop_category: sp.shop_category || 'Électronique',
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
  });
  const logoRef = useRef<HTMLInputElement>(null);
  const bannerRef = useRef<HTMLInputElement>(null);

  // Multi-Store
  const [storeModal, setStoreModal] = useState(false);
  const [newStore, setNewStore] = useState({ name: '', category: 'Vêtements', city: 'Abidjan', description: '' });

  // Équipe
  const [teamModal, setTeamModal] = useState(false);
  const [empForm, setEmpForm] = useState({ name: '', email: '', role: 'Gestionnaire commandes', permissions: ['orders', 'messages'] });

  // Sécurité
  const [secForm, setSecForm] = useState(data.metaSettings.security);

  const shopPublicUrl = `https://studycloud.dkd-technologies.com/?shop=${encodeURIComponent(data.sellerId)}`;
  const qrSvg = buildDeterministicQrSvg(shopPublicUrl, 210);

  const exportReport = async (repId: string, format: 'pdf' | 'xlsx' | 'csv') => {
    const title = REPORT_TYPES.find((r) => r.id === repId)?.title || 'Rapport DKD';
    let rows: Record<string, any>[] = [];

    if (repId === 'stock_report') {
      rows = data.products.map((p) => ({
        Produit: p.title,
        SKU: p.sku,
        Disponible: p.stock_qty,
        Réservé: p.stock_reserved,
        Prix: p.price_num,
        Valeur: p.stock_qty * p.price_num,
      }));
    } else if (repId === 'ads_report') {
      rows = data.adCampaigns.map((c) => ({
        Campagne: c.name,
        Impressions: c.impressions,
        Clics: c.clicks,
        Commandes: c.orders_generated,
        Dépenses: c.spent,
        Statut: c.status,
      }));
    } else if (repId === 'traffic_report') {
      rows = data.products.map((p) => ({
        Produit: p.title,
        Vues: p.views,
        Clics: p.clicks_count,
        Favoris: p.favorites_count,
        Ventes: p.sales,
      }));
    } else {
      rows = data.orders.map((o) => ({
        Référence: o.order_ref,
        Date: new Date(o.created_at).toLocaleDateString('fr-FR'),
        Client: o.buyer_name || 'Client',
        Produit: o.product_title,
        Total: o.total_amount,
        Commission: o.commission_amount,
        NetVendeur: o.net_seller_amount,
        Statut: o.status,
      }));
    }

    if (format === 'xlsx') {
      exportRowsToExcel(rows, `${repId}_${docStart}_${docEnd}.xlsx`, title.slice(0, 28));
      notify(`${title} exporté en Excel !`);
    } else if (format === 'csv') {
      exportRowsToCsv(rows, `${repId}_${docStart}_${docEnd}.csv`);
      notify(`${title} exporté en CSV !`);
    } else {
      const headers = rows.length ? Object.keys(rows[0]).slice(0, 5) : ['Information'];
      await generateSellerPdfDocument({
        title,
        subtitle: `Periode du ${docStart} au ${docEnd}`,
        shopName,
        reference: `DOC-${Date.now().toString().slice(-6)}`,
        lines: [
          { label: 'Boutique', value: shopName },
          { label: 'Periode', value: `${docStart} -> ${docEnd}` },
          { label: 'Nombre de lignes', value: String(rows.length) },
          { label: 'Chiffre affaires', value: formatFcfa(data.wallet.totalRevenue) },
        ],
        tableHeaders: headers,
        tableRows: rows.slice(0, 45).map((r) => headers.map((h) => String(r[h] ?? '-'))),
        filename: `${repId}_${docStart}_${docEnd}.pdf`,
      });
      notify(`${title} généré en PDF !`);
    }
  };

  const downloadQrSvg = () => {
    const blob = new Blob([qrSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qr_boutique_${shopName.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    notify('QR Code de votre boutique téléchargé !');
  };

  // ============================================================================
  // MODE FACTURES, DOCUMENTS, RAPPORTS, CATALOGUE DIGITAL & QR BOUTIQUE
  // ============================================================================
  if (mode === 'invoices_docs') {
    return (
      <div className="space-y-4 animate-fadeIn">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-black">Factures, Documents, Rapports & QR Boutique</h2>
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Sélectionnez votre période et exportez n’importe quel document officiel en PDF, Excel ou CSV
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <input type="date" value={docStart} onChange={(e) => setDocStart(e.target.value)} className={sellerInputClass(isDark)} />
            <span className="font-bold opacity-60">→</span>
            <input type="date" value={docEnd} onChange={(e) => setDocEnd(e.target.value)} className={sellerInputClass(isDark)} />
          </div>
        </div>

        {/* QR Boutique + Catalogue Digital PDF (Pages 42–43) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <SellerCard isDark={isDark} className="lg:col-span-7 p-4 flex flex-col sm:flex-row items-center gap-4">
            <div className="p-2 rounded-2xl bg-white shadow-md shrink-0" dangerouslySetInnerHTML={{ __html: qrSvg }} />
            <div className="space-y-2 text-xs text-center sm:text-left">
              <div className="flex items-center justify-center sm:justify-start gap-1.5 text-sm font-black text-orange-400">
                <QrCode className="w-4 h-4" /> QR Boutique Officiel
              </div>
              <p className="opacity-75">
                Imprimez ou partagez ce QR code unique : vos clients accèdent directement à votre boutique <strong>{shopName}</strong> sur DKD-Market.
              </p>
              <div className="flex flex-wrap justify-center sm:justify-start gap-2 pt-1">
                <button type="button" onClick={downloadQrSvg} className="px-3.5 py-2 rounded-xl bg-orange-500 text-white font-extrabold flex items-center gap-1.5 cursor-pointer">
                  <Download className="w-3.5 h-3.5" /> Télécharger QR
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(shopPublicUrl);
                    notify('Lien direct de la boutique copié !');
                  }}
                  className="px-3.5 py-2 rounded-xl border border-white/15 font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" /> Copier le lien
                </button>
              </div>
            </div>
          </SellerCard>

          <SellerCard isDark={isDark} className="lg:col-span-5 p-4 flex flex-col justify-between space-y-3 text-xs">
            <div>
              <div className="text-sm font-black flex items-center gap-1.5 text-sky-400">
                <FileText className="w-4 h-4" /> Digital Catalog (Catalogue Partageable)
              </div>
              <p className="opacity-75 mt-1">
                Générez un catalogue PDF professionnel listant tous vos {data.products.length} produits, références SKU, prix, promotions et disponibilités pour WhatsApp & clients B2B.
              </p>
            </div>
            <button
              type="button"
              onClick={() => generateDigitalCatalogPdf(shopName, data.products)}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 text-white font-black flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" /> Générer mon Catalogue Digital PDF
            </button>
          </SellerCard>
        </div>

        {/* 11 Types de Factures & Rapports exportables PDF / Excel / CSV */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {REPORT_TYPES.map((rep) => (
            <SellerCard key={rep.id} isDark={isDark} className="p-4 flex flex-col justify-between gap-3">
              <div>
                <div className="text-xs font-black">{rep.title}</div>
                <div className="text-[11px] opacity-65 mt-0.5">{rep.desc}</div>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={() => exportReport(rep.id, 'pdf')} className="flex-1 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-[11px] font-black cursor-pointer">
                  PDF
                </button>
                <button type="button" onClick={() => exportReport(rep.id, 'xlsx')} className="flex-1 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 text-[11px] font-black cursor-pointer">
                  Excel
                </button>
                <button type="button" onClick={() => exportReport(rep.id, 'csv')} className="flex-1 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-400 text-[11px] font-black cursor-pointer">
                  CSV
                </button>
              </div>
            </SellerCard>
          ))}
        </div>
      </div>
    );
  }

  // ============================================================================
  // MODE PARAMÈTRES & PERSONNALISATION BOUTIQUE + MULTI-STORE + ÉQUIPE + SÉCURITÉ
  // ============================================================================
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await SellerCenterAPI.saveShopSettings({
        ...profileForm,
        hours: { text: profileForm.hours_text },
      });
      localStorage.setItem('unifolder_shop_name', profileForm.shop_name);
      localStorage.setItem('unifolder_shop_phone', profileForm.shop_phone);
      localStorage.setItem('unifolder_shop_whatsapp', profileForm.shop_whatsapp);
      if (profileForm.shop_avatar_url) localStorage.setItem('unifolder_shop_avatar', profileForm.shop_avatar_url);
      localStorage.setItem('unifolder_shop_category', profileForm.shop_category);
      notify('Paramètres & personnalisation de la boutique enregistrés dans D1 !');
      onRefresh();
    } catch (err: any) {
      notify(err.message);
    }
  };

  const handleUploadBrandAsset = async (file: File | null, target: 'shop_avatar_url' | 'shop_banner_url') => {
    if (!file) return;
    try {
      const up = await uploadSellerFileToR2(file, 'branding');
      setProfileForm((p) => ({ ...p, [target]: up.url }));
      notify('Visuel importé sur Cloudflare R2 — pensez à enregistrer !');
    } catch (err: any) {
      notify(err.message || 'Échec upload image');
    }
  };

  return (
    <div className="space-y-4 animate-fadeIn">
      <div>
        <h2 className="text-base sm:text-lg font-black">Paramètres & Personnalisation de la Boutique</h2>
        <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          Informations légales, identité visuelle, multi-boutiques, gestion d’équipe, journal des actions et sécurité
        </p>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {[
          { id: 'info', label: 'Infos boutique', icon: <Store className="w-3.5 h-3.5" /> },
          { id: 'branding', label: 'Personnalisation', icon: <Palette className="w-3.5 h-3.5" /> },
          { id: 'stores', label: `Multi-Store (${data.stores.length + 1})`, icon: <Building className="w-3.5 h-3.5" /> },
          { id: 'team', label: `Équipe & Journal (${data.teamMembers.length})`, icon: <Users className="w-3.5 h-3.5" /> },
          { id: 'security', label: 'Sécurité & Vérification', icon: <Shield className="w-3.5 h-3.5" /> },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSetTab(t.id as any)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
              setTab === t.id ? 'bg-orange-500 text-white' : isDark ? 'bg-[#161b29] text-slate-400' : 'bg-white border border-slate-200'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {(setTab === 'info' || setTab === 'branding') && (
        <SellerCard isDark={isDark} className="p-4 sm:p-5">
          <form onSubmit={handleSaveProfile} className="space-y-4 text-xs">
            {setTab === 'info' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><label className="block font-bold mb-1">Nom commercial *</label><input required value={profileForm.shop_name} onChange={(e) => setProfileForm({ ...profileForm, shop_name: e.target.value })} className={sellerInputClass(isDark)} /></div>
                <div><label className="block font-bold mb-1">Catégorie principale</label><input value={profileForm.shop_category} onChange={(e) => setProfileForm({ ...profileForm, shop_category: e.target.value })} className={sellerInputClass(isDark)} /></div>
                <div><label className="block font-bold mb-1">Téléphone</label><input value={profileForm.shop_phone} onChange={(e) => setProfileForm({ ...profileForm, shop_phone: e.target.value })} className={sellerInputClass(isDark)} /></div>
                <div><label className="block font-bold mb-1">WhatsApp</label><input value={profileForm.shop_whatsapp} onChange={(e) => setProfileForm({ ...profileForm, shop_whatsapp: e.target.value })} className={sellerInputClass(isDark)} /></div>
                <div><label className="block font-bold mb-1">Email pro</label><input type="email" value={profileForm.email} onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })} className={sellerInputClass(isDark)} /></div>
                <div><label className="block font-bold mb-1">Horaires d’activité</label><input value={profileForm.hours_text} onChange={(e) => setProfileForm({ ...profileForm, hours_text: e.target.value })} className={sellerInputClass(isDark)} /></div>
                <div><label className="block font-bold mb-1">Pays</label><input value={profileForm.country} onChange={(e) => setProfileForm({ ...profileForm, country: e.target.value })} className={sellerInputClass(isDark)} /></div>
                <div><label className="block font-bold mb-1">Ville</label><input value={profileForm.city} onChange={(e) => setProfileForm({ ...profileForm, city: e.target.value })} className={sellerInputClass(isDark)} /></div>
                <div className="sm:col-span-2"><label className="block font-bold mb-1">Adresse physique</label><input value={profileForm.address} onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })} className={sellerInputClass(isDark)} /></div>
                <div className="sm:col-span-2"><label className="block font-bold mb-1">Description de la boutique</label><textarea rows={3} value={profileForm.shop_description} onChange={(e) => setProfileForm({ ...profileForm, shop_description: e.target.value })} className={sellerInputClass(isDark)} /></div>
                <div className="sm:col-span-2"><label className="block font-bold mb-1">Conditions générales de vente</label><textarea rows={2} value={profileForm.terms_of_sale} onChange={(e) => setProfileForm({ ...profileForm, terms_of_sale: e.target.value })} className={sellerInputClass(isDark)} /></div>
                <div className="sm:col-span-2"><label className="block font-bold mb-1">Politique de retour & remboursement</label><textarea rows={2} value={profileForm.return_policy} onChange={(e) => setProfileForm({ ...profileForm, return_policy: e.target.value })} className={sellerInputClass(isDark)} /></div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2">
                    <div className="font-black">Logo de la boutique</div>
                    {profileForm.shop_avatar_url && <img src={profileForm.shop_avatar_url} alt="" className="w-16 h-16 rounded-2xl object-cover" />}
                    <button type="button" onClick={() => logoRef.current?.click()} className="px-3 py-1.5 rounded-xl bg-white/10 font-bold flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5 text-orange-400" /> Importer un logo (R2)
                    </button>
                    <input ref={logoRef} type="file" accept="image/*" className="hidden" onChange={(e) => handleUploadBrandAsset(e.target.files?.[0] || null, 'shop_avatar_url')} />
                  </div>
                  <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2">
                    <div className="font-black">Bannière de couverture</div>
                    {profileForm.shop_banner_url && <img src={profileForm.shop_banner_url} alt="" className="w-full h-16 rounded-xl object-cover" />}
                    <button type="button" onClick={() => bannerRef.current?.click()} className="px-3 py-1.5 rounded-xl bg-white/10 font-bold flex items-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5 text-orange-400" /> Importer une bannière (R2)
                    </button>
                    <input ref={bannerRef} type="file" accept="image/*" className="hidden" onChange={(e) => handleUploadBrandAsset(e.target.files?.[0] || null, 'shop_banner_url')} />
                  </div>
                </div>
                <div>
                  <label className="block font-bold mb-1.5">Couleur d’accentuation (dans les limites du thème DKD)</label>
                  <div className="flex items-center gap-2">
                    {THEME_SWATCHES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setProfileForm({ ...profileForm, theme_accent: c })}
                        className={`w-8 h-8 rounded-xl cursor-pointer transition ${profileForm.theme_accent === c ? 'ring-2 ring-white scale-110' : ''}`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold mb-1">Ordre d’affichage des produits</label>
                    <select value={profileForm.display_order_mode} onChange={(e) => setProfileForm({ ...profileForm, display_order_mode: e.target.value })} className={sellerInputClass(isDark)}>
                      <option value="newest">Nouveautés d’abord</option>
                      <option value="best_sellers">Meilleures ventes d’abord</option>
                      <option value="price_asc">Prix croissant</option>
                      <option value="promos">Promotions en tête</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold mb-1">Bannière promotionnelle (texte bandeau)</label>
                    <input value={profileForm.promo_banner_text} onChange={(e) => setProfileForm({ ...profileForm, promo_banner_text: e.target.value })} placeholder="Ex: Livraison offerte dès 20 000 FCFA !" className={sellerInputClass(isDark)} />
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button type="submit" className="px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-black cursor-pointer">
                Enregistrer les paramètres
              </button>
            </div>
          </form>
        </SellerCard>
      )}

      {setTab === 'stores' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black">Multi-Store Manager — Vos boutiques</h3>
            <button type="button" onClick={() => setStoreModal(true)} className="px-3.5 py-1.5 rounded-xl bg-orange-500 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer">
              <Plus className="w-3.5 h-3.5" /> Créer une autre boutique
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <SellerCard isDark={isDark} className="p-4 border-orange-500/40">
              <div className="flex justify-between items-center"><span className="font-black text-sm">{shopName}</span><span className="px-2 py-0.5 rounded-full bg-orange-500/20 text-orange-400 text-[10px] font-black">PRINCIPALE</span></div>
              <div className="text-xs opacity-70 mt-1">{sp.shop_category} • {sp.city || 'Abidjan'}</div>
            </SellerCard>
            {data.stores.map((st: any) => (
              <SellerCard key={st.id} isDark={isDark} className="p-4">
                <div className="font-black text-sm">{st.name}</div>
                <div className="text-xs opacity-70 mt-1">{st.category} • {st.city}</div>
              </SellerCard>
            ))}
          </div>
        </div>
      )}

      {setTab === 'team' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <SellerCard isDark={isDark} className="lg:col-span-7 p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black">Membres de l’équipe & Rôles</h3>
              <button type="button" onClick={() => setTeamModal(true)} className="px-3 py-1.5 rounded-xl bg-orange-500 text-white font-extrabold flex items-center gap-1 cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Ajouter employé
              </button>
            </div>
            {data.teamMembers.length === 0 ? (
              <div className="opacity-60 py-6 text-center">Aucun collaborateur ajouté. Déléguez commandes, stocks ou messagerie avec rôles précis.</div>
            ) : (
              data.teamMembers.map((tm) => (
                <div key={tm.id} className="p-3 rounded-xl bg-white/5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-black">{tm.name} <span className="text-orange-400 font-bold">({tm.role})</span></div>
                    <div className="opacity-65">{tm.email} • Permissions : {tm.permissions.join(', ')}</div>
                  </div>
                  <button type="button" onClick={async () => { await SellerCenterAPI.deleteTeamMember(tm.id); notify('Collaborateur retiré.'); onRefresh(); }} className="p-2 text-rose-400 cursor-pointer">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </SellerCard>

          <SellerCard isDark={isDark} className="lg:col-span-5 p-4 space-y-2.5 text-xs">
            <h3 className="text-sm font-black">Journal des actions & Connexions</h3>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {data.activityLogs.slice(0, 20).map((al) => (
                <div key={al.id} className="p-2 rounded-xl bg-white/5">
                  <div className="font-bold">{al.action}</div>
                  <div className="text-[10.5px] opacity-65">{al.actor_name} • {al.details} • {new Date(al.created_at).toLocaleString('fr-FR')}</div>
                </div>
              ))}
            </div>
          </SellerCard>
        </div>
      )}

      {setTab === 'security' && (
        <SellerCard isDark={isDark} className="p-4 sm:p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Lock className="w-5 h-5 text-orange-400" />
              <div>
                <h3 className="text-sm font-black">Sécurité du compte vendeur & Vérification DKD</h3>
                <p className="opacity-65">Protégez vos accès, activez la 2FA et demandez le badge Vendeur Vérifié</p>
              </div>
            </div>
            <span className="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-400 font-black flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Statut : {secForm.verificationStatus}
            </span>
          </div>

          <div className="space-y-2.5">
            <label className="flex items-center justify-between p-3 rounded-xl bg-white/5 cursor-pointer">
              <div><div className="font-bold">Vérification en deux étapes (2FA)</div><div className="opacity-65 text-[11px]">Code de sécurité supplémentaire à chaque connexion ou retrait</div></div>
              <input type="checkbox" checked={secForm.twoFactorEnabled} onChange={(e) => setSecForm({ ...secForm, twoFactorEnabled: e.target.checked })} className="w-4 h-4 accent-orange-500" />
            </label>
            <label className="flex items-center justify-between p-3 rounded-xl bg-white/5 cursor-pointer">
              <div><div className="font-bold">Notifications de sécurité & nouvelles connexions</div><div className="opacity-65 text-[11px]">Alerte immédiate en cas de nouvel appareil détecté</div></div>
              <input type="checkbox" checked={secForm.loginAlerts} onChange={(e) => setSecForm({ ...secForm, loginAlerts: e.target.checked })} className="w-4 h-4 accent-orange-500" />
            </label>
            <label className="flex items-center justify-between p-3 rounded-xl bg-white/5 cursor-pointer">
              <div><div className="font-bold">Notifications temps réel nouvelles commandes</div><div className="opacity-65 text-[11px]">Alerte sonore & visuelle dès qu’une commande arrive</div></div>
              <input type="checkbox" checked={secForm.newOrderAlerts} onChange={(e) => setSecForm({ ...secForm, newOrderAlerts: e.target.checked })} className="w-4 h-4 accent-orange-500" />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={async () => {
                const next = { ...secForm, verificationStatus: 'pending' as const };
                setSecForm(next);
                await SellerCenterAPI.saveMetaSettings({ security: next });
                notify('Demande de vérification du compte vendeur envoyée à DKD !');
                onRefresh();
              }}
              className="px-3.5 py-2 rounded-xl bg-sky-500/20 text-sky-400 border border-sky-500/35 font-bold cursor-pointer"
            >
              Demander la vérification DKD
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  await SellerCenterAPI.saveMetaSettings({ security: secForm });
                  notify('Préférences de sécurité enregistrées !');
                  onRefresh();
                }}
                className="px-4 py-2 rounded-xl bg-orange-500 text-white font-extrabold cursor-pointer"
              >
                Enregistrer sécurité
              </button>
              <button
                type="button"
                onClick={onDeleteShopRequest}
                className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 border border-rose-500/30 font-bold cursor-pointer"
              >
                Supprimer la boutique
              </button>
            </div>
          </div>
        </SellerCard>
      )}

      {/* Modales Nouvelle Boutique & Nouvel Employé */}
      <SellerModal open={storeModal} onClose={() => setStoreModal(false)} title="Créer une boutique supplémentaire" isDark={isDark} maxWidthClass="max-w-md">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await SellerCenterAPI.saveStore(newStore);
            setStoreModal(false);
            setNewStore({ name: '', category: 'Vêtements', city: 'Abidjan', description: '' });
            notify('Nouvelle boutique créée !');
            onRefresh();
          }}
          className="space-y-3 text-xs"
        >
          <input required placeholder="Nom de la boutique *" value={newStore.name} onChange={(e) => setNewStore({ ...newStore, name: e.target.value })} className={sellerInputClass(isDark)} />
          <input placeholder="Catégorie" value={newStore.category} onChange={(e) => setNewStore({ ...newStore, category: e.target.value })} className={sellerInputClass(isDark)} />
          <input placeholder="Ville" value={newStore.city} onChange={(e) => setNewStore({ ...newStore, city: e.target.value })} className={sellerInputClass(isDark)} />
          <textarea rows={2} placeholder="Description" value={newStore.description} onChange={(e) => setNewStore({ ...newStore, description: e.target.value })} className={sellerInputClass(isDark)} />
          <div className="flex justify-end"><button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-white font-extrabold cursor-pointer">Créer</button></div>
        </form>
      </SellerModal>

      <SellerModal open={teamModal} onClose={() => setTeamModal(false)} title="Ajouter un membre à l’équipe" isDark={isDark} maxWidthClass="max-w-md">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await SellerCenterAPI.saveTeamMember(empForm);
            setTeamModal(false);
            setEmpForm({ name: '', email: '', role: 'Gestionnaire commandes', permissions: ['orders', 'messages'] });
            notify('Collaborateur ajouté avec ses autorisations !');
            onRefresh();
          }}
          className="space-y-3 text-xs"
        >
          <input required placeholder="Nom complet *" value={empForm.name} onChange={(e) => setEmpForm({ ...empForm, name: e.target.value })} className={sellerInputClass(isDark)} />
          <input required type="email" placeholder="Email *" value={empForm.email} onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })} className={sellerInputClass(isDark)} />
          <select value={empForm.role} onChange={(e) => setEmpForm({ ...empForm, role: e.target.value })} className={sellerInputClass(isDark)}>
            <option>Administrateur Boutique</option>
            <option>Gestionnaire commandes</option>
            <option>Catalogue & stocks</option>
            <option>Service client & avis</option>
            <option>Marketing & Publicités</option>
          </select>
          <div className="flex flex-wrap gap-2">
            {['products', 'orders', 'inventory', 'messages', 'finances', 'ads'].map((perm) => (
              <label key={perm} className="flex items-center gap-1.5 cursor-pointer bg-white/5 px-2.5 py-1 rounded-lg">
                <input
                  type="checkbox"
                  checked={empForm.permissions.includes(perm)}
                  onChange={(e) =>
                    setEmpForm((p) => ({
                      ...p,
                      permissions: e.target.checked ? [...p.permissions, perm] : p.permissions.filter((x) => x !== perm),
                    }))
                  }
                  className="accent-orange-500"
                />
                <span>{perm}</span>
              </label>
            ))}
          </div>
          <div className="flex justify-end"><button type="submit" className="px-4 py-2 rounded-xl bg-orange-500 text-white font-extrabold cursor-pointer">Ajouter</button></div>
        </form>
      </SellerModal>
    </div>
  );
};
