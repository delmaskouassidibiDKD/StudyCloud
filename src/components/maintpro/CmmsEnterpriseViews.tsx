import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Building,
  CheckCircle2,
  Download,
  FileText,
  History,
  Loader2,
  Phone,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { LiaAssistResponse, MaintProAPI } from '../../services/maintProApi';
import {
  DocCategory,
  MaintProState,
  MaintSupplier,
  TaskPriority,
  formatStorageBytesFr,
} from './types';

/* ============================================================================
 * 1. FOURNISSEURS & CONTRATS (§13)
 * ========================================================================== */

interface SuppliersViewProps {
  state: MaintProState;
  onCreateSupplier: (sup: Partial<MaintSupplier> & { name: string }) => Promise<void>;
  onDeleteSupplier: (id: string) => Promise<void>;
}

export const SuppliersView: React.FC<SuppliersViewProps> = ({
  state,
  onCreateSupplier,
  onDeleteSupplier,
}) => {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Pièces détachées');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [leadTimeDays, setLeadTimeDays] = useState('3');
  const [contractRef, setContractRef] = useState('');
  const [rating, setRating] = useState('4');
  const [notes, setNotes] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onCreateSupplier({
      name: name.trim(),
      category,
      contactName: contactName.trim(),
      phone: phone.trim(),
      email: email.trim(),
      leadTimeDays: Math.max(0, Number(leadTimeDays) || 0),
      contractRef: contractRef.trim(),
      rating: Math.max(1, Math.min(5, Number(rating) || 4)),
      notes: notes.trim(),
    });
    setName('');
    setContactName('');
    setPhone('');
    setEmail('');
    setContractRef('');
    setNotes('');
    setIsFormOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-3 flex items-center justify-between gap-2.5">
        <div className="text-xs">
          <strong className="tabular-nums">{state.suppliers.length}</strong> fournisseur(s) référencé(s)
        </div>
        <button
          type="button"
          onClick={() => setIsFormOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Ajouter un fournisseur</span>
        </button>
      </div>

      {isFormOpen && (
        <form onSubmit={handleSubmit} className="rounded-lg bg-white dark:bg-[#1B2632] border border-[#2457D6]/40 p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold mb-1">Raison sociale *</label>
              <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex : SogeMeca Industriel" className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Catégorie</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs">
                <option>Pièces détachées</option>
                <option>Électricité & Automatisme</option>
                <option>Hydraulique & Pneumatique</option>
                <option>Froid & Climatisation</option>
                <option>Sous-traitance & Sav</option>
                <option>Consommables & Lubrifiants</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Interlocuteur</label>
              <input type="text" value={contactName} onChange={(e) => setContactName(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Téléphone</label>
              <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">E-mail</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold mb-1">Délai moyen (j)</label>
                <input type="number" min={0} value={leadTimeDays} onChange={(e) => setLeadTimeDays(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Note (1-5)</label>
                <input type="number" min={1} max={5} value={rating} onChange={(e) => setRating(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold mb-1">Référence contrat / garantie</label>
              <input type="text" value={contractRef} onChange={(e) => setContractRef(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold mb-1">Remarques</label>
              <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs" />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setIsFormOpen(false)} className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#293746] text-xs cursor-pointer">Annuler</button>
            <button type="submit" className="h-8 px-4 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer">Enregistrer</button>
          </div>
        </form>
      )}

      {state.suppliers.length === 0 ? (
        <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] py-12 px-4 text-center space-y-2">
          <Building className="w-6 h-6 text-slate-400 mx-auto" />
          <div className="text-xs font-semibold">Aucun fournisseur enregistré</div>
          <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
            Centralisez vos fournisseurs de pièces, contrats SAV, délais de livraison et coordonnées techniques.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {state.suppliers.map((sup) => (
            <div key={sup.id} className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-bold">{sup.name}</div>
                  <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">{sup.category}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void onDeleteSupplier(sup.id)}
                  className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] inline-flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="text-[11px] text-slate-600 dark:text-[#9AAAB6] space-y-0.5">
                {sup.contactName && <div>Contact : <strong>{sup.contactName}</strong></div>}
                {sup.phone && (
                  <div className="flex items-center gap-1.5">
                    <Phone className="w-3 h-3" />
                    <span>{sup.phone}</span>
                  </div>
                )}
                {sup.email && <div>{sup.email}</div>}
                {sup.contractRef && <div>Contrat : <span className="font-mono">{sup.contractRef}</span></div>}
              </div>
              <div className="pt-2 border-t border-slate-200 dark:border-[#293746] flex items-center justify-between text-[11px]">
                <span>Délai : <strong>{sup.leadTimeDays} j</strong></span>
                <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold">
                  <Star className="w-3 h-3 fill-current" />
                  {sup.rating}/5
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 2. DOCUMENTS TECHNIQUES (GED R2 PRIVÉE) & JOURNAL D'AUDIT APPEND-ONLY (§16 & §18)
 * ========================================================================== */

interface DocumentsAuditViewProps {
  state: MaintProState;
  onUploadDocument: (payload: {
    title: string;
    category: DocCategory;
    assetId?: string;
    assetName?: string;
    fileName: string;
    dataUrl: string;
    notes?: string;
  }) => Promise<void>;
  onDeleteDocument: (id: string) => Promise<void>;
  onRefreshAudit: () => Promise<void>;
}

export const DocumentsAuditView: React.FC<DocumentsAuditViewProps> = ({
  state,
  onUploadDocument,
  onDeleteDocument,
  onRefreshAudit,
}) => {
  const [subTab, setSubTab] = useState<'DOCS' | 'AUDIT'>('DOCS');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<DocCategory>('NOTICE');
  const [assetId, setAssetId] = useState('');
  const [notes, setNotes] = useState('');
  const [uploading, setUploading] = useState(false);
  const [auditFilter, setAuditFilter] = useState('ALL');
  const fileRef = useRef<HTMLInputElement>(null);

  const filteredAudit = useMemo(() => {
    const list = state.auditEvents || [];
    if (auditFilter === 'ALL') return list;
    return list.filter((e) => e.entityType === auditFilter);
  }, [state.auditEvents, auditFilter]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      alert('Taille maximale autorisée : 10 Mo par document technique.');
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Lecture fichier impossible'));
        reader.readAsDataURL(file);
      });
      const asset = state.assets.find((a) => a.id === assetId);
      await onUploadDocument({
        title: title.trim() || file.name.replace(/\.[^.]+$/, ''),
        category,
        assetId: asset?.id,
        assetName: asset?.name || '',
        fileName: file.name,
        dataUrl,
        notes: notes.trim(),
      });
      setTitle('');
      setNotes('');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-[#293746] pb-2">
        <div className="inline-flex rounded-md border border-slate-200 dark:border-[#293746] bg-white dark:bg-[#1B2632] p-0.5">
          <button
            type="button"
            onClick={() => setSubTab('DOCS')}
            className={`px-3 h-8 rounded text-xs font-semibold cursor-pointer ${
              subTab === 'DOCS' ? 'bg-[#2457D6] text-white' : 'text-slate-600 dark:text-[#9AAAB6]'
            }`}
          >
            Documents techniques ({state.documents.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('AUDIT')}
            className={`px-3 h-8 rounded text-xs font-semibold cursor-pointer ${
              subTab === 'AUDIT' ? 'bg-[#2457D6] text-white' : 'text-slate-600 dark:text-[#9AAAB6]'
            }`}
          >
            Journal d’audit ({state.auditEvents.length})
          </button>
        </div>
      </div>

      {subTab === 'DOCS' ? (
        <div className="space-y-4">
          <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-4 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wide">Importer un document technique (espace privé sécurisé &amp; versionné)</div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Titre (ex : Schéma électrique TGBT)"
                className="h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              />
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as DocCategory)}
                className="h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              >
                <option value="NOTICE">Notice / Manuel</option>
                <option value="SCHEMA_ELECTRIQUE">Schéma électrique</option>
                <option value="PLAN">Plan mécanique</option>
                <option value="PROCEDURE">Procédure / Gamme</option>
                <option value="CERTIFICAT">Certificat / Contrôle</option>
                <option value="GARANTIE">Garantie</option>
                <option value="HSE">Fiche sécurité HSE</option>
                <option value="RAPPORT">Rapport</option>
              </select>
              <select
                value={assetId}
                onChange={(e) => setAssetId(e.target.value)}
                className="h-9 px-2.5 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              >
                <option value="">— Document général atelier —</option>
                {state.assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} — {a.name}
                  </option>
                ))}
              </select>
              <div>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.pptx,.csv,.txt,.md"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                  className="w-full h-9 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  <span>{uploading ? 'Envoi sécurisé...' : 'Choisir un fichier'}</span>
                </button>
              </div>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
              Formats acceptés : PDF, PNG, JPEG, WebP, DOCX, XLSX, PPTX, CSV, TXT, MD (max 10 Mo). Liens temporaires protégés valables 30 minutes.
            </div>
          </div>

          <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] overflow-hidden">
            {state.documents.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2">
                <FileText className="w-6 h-6 text-slate-400 mx-auto" />
                <div className="text-xs font-semibold">Aucun document technique importé</div>
                <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
                  Archivez vos notices constructeurs, schémas électriques, certificats et fiches HSE directement liés à vos équipements.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-[#18222D] border-b border-slate-200 dark:border-[#293746] text-[11px] uppercase text-slate-500 dark:text-[#9AAAB6]">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Document</th>
                      <th className="px-3 py-2.5 font-semibold">Catégorie</th>
                      <th className="px-3 py-2.5 font-semibold">Équipement</th>
                      <th className="px-3 py-2.5 font-semibold">Version / Taille</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-[#293746]">
                    {state.documents.map((doc) => (
                      <tr key={doc.id} className="hover:bg-slate-50/80 dark:hover:bg-[#1F2C39]/60">
                        <td className="px-3 py-2.5">
                          <div className="font-semibold">{doc.title}</div>
                          <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">{doc.fileName}</div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded border border-slate-200 dark:border-[#354857] text-[10.5px] font-semibold">
                            {doc.category}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">{doc.assetName || 'Atelier général'}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
                          v{doc.versionNumber} · {formatStorageBytesFr(doc.sizeBytes)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {doc.downloadUrl && /^https?:\/\//i.test(doc.downloadUrl) && (
                              <a
                                href={`${doc.downloadUrl}${doc.downloadUrl.includes('?') ? '&' : '?'}download=1`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-300 dark:border-[#354857] hover:bg-slate-100 dark:hover:bg-[#263744] text-[11px] font-semibold"
                              >
                                <Download className="w-3 h-3" />
                                <span>Ouvrir</span>
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => void onDeleteDocument(doc.id)}
                              className="w-7 h-7 rounded-md border border-slate-200 dark:border-[#293746] inline-flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#2457D6] dark:text-blue-400" />
              <span className="text-xs font-semibold">Journal de traçabilité immuable (non modifiable)</span>
              <select
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                className="h-7 px-2 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
              >
                <option value="ALL">Tous les domaines</option>
                <option value="asset">Équipements</option>
                <option value="request">Demandes (DI)</option>
                <option value="task">Ordres de travail</option>
                <option value="pm_plan">Préventif</option>
                <option value="stock">Stocks</option>
                <option value="billing">Facturation</option>
                <option value="document">Documents</option>
                <option value="ai">IA Maintenance</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => void onRefreshAudit()}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-300 dark:border-[#354857] text-xs cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Actualiser</span>
            </button>
          </div>

          <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] divide-y divide-slate-200 dark:divide-[#293746]">
            {filteredAudit.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-[#9AAAB6]">
                Aucun événement enregistré pour ce filtre.
              </div>
            ) : (
              filteredAudit.map((ev) => (
                <div key={ev.id} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746]">
                        {ev.action}
                      </span>
                      <span className="font-medium truncate">{ev.summary}</span>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-[#9AAAB6] whitespace-nowrap">
                    {ev.actorName || 'Système'} · {new Date(ev.createdAt).toLocaleString('fr-FR')}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 3. LIA MAINTENANCE — ASSISTANT IA AVEC GARDE-FOUS INDUSTRIELS (§15)
 * ========================================================================== */

interface LiaMaintenanceViewProps {
  onConfirmDraftWo: (draft: { assetId: string; assetName: string; title: string; priority: TaskPriority; description: string }) => void;
  onConfirmDraftRequest: (draft: { assetId?: string; assetName: string; title: string; priority: TaskPriority; description: string }) => Promise<void>;
}

export const LiaMaintenanceView: React.FC<LiaMaintenanceViewProps> = ({
  onConfirmDraftWo,
  onConfirmDraftRequest,
}) => {
  const [mode, setMode] = useState<'ANALYSE' | 'DIAGNOSTIC' | 'DRAFT_OT'>('ANALYSE');
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<{ q: string; res: LiaAssistResponse; confirmed?: boolean }>>([]);

  const ask = async (customPrompt?: string) => {
    const q = (customPrompt ?? prompt).trim();
    if (!q || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await MaintProAPI.askLia({ prompt: q, mode });
      setHistory((prev) => [{ q, res }, ...prev]);
      if (!customPrompt) setPrompt('');
    } catch (err: any) {
      setError(err?.message || 'Impossible de contacter Lia Maintenance.');
    } finally {
      setLoading(false);
    }
  };

  const quickPrompts = [
    'Quels équipements ont des interventions en retard ?',
    'Résume les équipements actuellement à l’arrêt et les priorités',
    'Quelles pièces détachées sont sous le seuil minimum ?',
    'Préparer un brouillon d’OT pour contrôle vibration moteur principal',
  ];

  return (
    <div className="space-y-4">
      {/* Bandeau sécurité industrielle permanent (§15 & §18) */}
      <div className="rounded-lg bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700/60 p-3.5 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="text-xs space-y-1">
          <div className="font-bold text-amber-900 dark:text-amber-200">
            Cadre de sécurité industrielle — Lia Maintenance
          </div>
          <p className="text-amber-800 dark:text-amber-300/90 leading-relaxed">
            Lia répond exclusivement à partir des données isolées de votre atelier. Elle ne déclare jamais un équipement sûr,
            n’autorise aucune remise en service, ne neutralise aucune protection et ne commande aucun automate/PLC.
            Tout brouillon proposé exige une vérification et confirmation humaine explicite.
          </p>
        </div>
      </div>

      {/* Console de requête */}
      <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'ANALYSE', label: 'Recherche & synthèse parc' },
              { id: 'DIAGNOSTIC', label: 'Aide au diagnostic' },
              { id: 'DRAFT_OT', label: 'Préparer un brouillon DI / OT' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id)}
              className={`h-8 px-3 rounded-md text-xs font-semibold border cursor-pointer ${
                mode === tab.id
                  ? 'bg-[#2457D6] text-white border-[#2457D6]'
                  : 'bg-slate-50 dark:bg-[#141E27] border-slate-200 dark:border-[#293746] text-slate-700 dark:text-[#9AAAB6]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {quickPrompts.map((qp) => (
            <button
              key={qp}
              type="button"
              onClick={() => void ask(qp)}
              className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-[#293746] bg-slate-50 dark:bg-[#141E27] hover:border-[#2457D6] text-[11px] text-slate-700 dark:text-[#C6D4DF] cursor-pointer"
            >
              {qp}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask();
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Posez une question sur votre parc, un symptôme ou demandez un brouillon d’OT..."
            className="flex-1 h-10 px-3 rounded-md border border-slate-300 dark:border-[#293746] bg-white dark:bg-[#141E27] text-xs"
          />
          <button
            type="submit"
            disabled={loading || !prompt.trim()}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shrink-0"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span>Analyser</span>
          </button>
        </form>
        {error && <div className="text-xs text-red-600 dark:text-red-400">{error}</div>}
      </div>

      {/* Réponses */}
      <div className="space-y-3">
        {history.length === 0 ? (
          <div className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] py-10 px-4 text-center space-y-2">
            <Bot className="w-6 h-6 text-[#2457D6] dark:text-blue-400 mx-auto" />
            <div className="text-xs font-semibold">Lia Maintenance est prête</div>
            <p className="text-[11px] text-slate-500 dark:text-[#9AAAB6]">
              Interrogez votre historique d’interventions, les stocks critiques, les notices ou préparez un brouillon d’ordre de travail.
            </p>
          </div>
        ) : (
          history.map((item, idx) => (
            <div key={idx} className="rounded-lg bg-white dark:bg-[#1B2632] border border-slate-200 dark:border-[#293746] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-[#293746] pb-2">
                <div className="text-xs font-bold">{item.q}</div>
                <div className="flex items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/30 text-[10.5px] font-semibold text-[#2457D6] dark:text-blue-300">
                    Généré par IA
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746] text-[10.5px] font-semibold">
                    Incertitude : {item.res.uncertainty}
                  </span>
                </div>
              </div>

              <div
                className={`text-xs whitespace-pre-wrap leading-relaxed ${
                  item.res.blockedBySafety ? 'text-red-700 dark:text-red-300 font-medium' : ''
                }`}
              >
                {item.res.answer}
              </div>

              {item.res.sources.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="font-semibold text-slate-500 dark:text-[#9AAAB6]">Sources réelles :</span>
                  {item.res.sources.map((s, si) => (
                    <span key={si} className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#141E27] border border-slate-200 dark:border-[#293746]">
                      {s.type} [{s.ref}] : {s.label}
                    </span>
                  ))}
                </div>
              )}

              {item.res.dataLimits.length > 0 && (
                <div className="text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Limites des données : {item.res.dataLimits.join(' · ')}</span>
                </div>
              )}

              {item.res.draft && (
                <div className="p-3 rounded-md bg-[#EFF4FF] dark:bg-blue-500/10 border border-[#2457D6]/35 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-[#2457D6] dark:text-blue-300">
                      Brouillon proposé ({item.res.draft.type === 'REQUEST' ? 'Demande d’intervention' : 'Ordre de travail'}) — Confirmation humaine obligatoire
                    </div>
                  </div>
                  <div className="text-xs">
                    <strong>{item.res.draft.title}</strong> · {item.res.draft.assetName} · Priorité {item.res.draft.priority}
                  </div>
                  {item.confirmed ? (
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Confirmé et créé par l’utilisateur</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={async () => {
                          const d = item.res.draft!;
                          if (d.type === 'REQUEST') {
                            await onConfirmDraftRequest({
                              assetId: d.assetId !== 'custom' ? d.assetId : undefined,
                              assetName: d.assetName,
                              title: d.title,
                              priority: d.priority,
                              description: d.description,
                            });
                          } else {
                            onConfirmDraftWo({
                              assetId: d.assetId,
                              assetName: d.assetName,
                              title: d.title,
                              priority: d.priority,
                              description: d.description,
                            });
                          }
                          setHistory((prev) =>
                            prev.map((h, i) => (i === idx ? { ...h, confirmed: true } : h))
                          );
                        }}
                        className="h-8 px-3 rounded-md bg-[#2457D6] hover:bg-[#1D46B3] text-white text-xs font-semibold cursor-pointer"
                      >
                        Confirmer et enregistrer
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setHistory((prev) =>
                            prev.map((h, i) => (i === idx ? { ...h, res: { ...h.res, draft: null } } : h))
                          )
                        }
                        className="h-8 px-3 rounded-md border border-slate-300 dark:border-[#354857] text-xs cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5 inline mr-1" />
                        Ignorer
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="text-[10.5px] text-slate-500 dark:text-[#9AAAB6] pt-1 border-t border-slate-200 dark:border-[#293746]">
                {item.res.safetyNotice}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
