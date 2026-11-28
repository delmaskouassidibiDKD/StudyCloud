import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Flag, X, ShieldAlert, CheckCircle2, Loader2, Store, FileText, Link2, Package, AlertTriangle } from 'lucide-react';
import { StudyCloudAPI } from '../services/api';

export type ReportTargetType = 'product' | 'shop' | 'resource' | 'public_link';

export interface ReportContentTarget {
  targetType: ReportTargetType;
  targetId: string;
  targetTitle: string;
  targetSubtitle?: string;
}

interface ReportContentModalProps {
  target: ReportContentTarget | null;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

const REPORT_REASONS_BY_TYPE: Record<ReportTargetType, Array<{ code: string; label: string; desc: string }>> = {
  product: [
    { code: 'scam_fake_product', label: 'Arnaque ou faux produit', desc: 'Annonce frauduleuse, produit inexistant ou paiement suspect.' },
    { code: 'misleading_price_desc', label: 'Prix ou description trompeuse', desc: 'Les photos, le prix ou les détails ne correspondent pas au produit.' },
    { code: 'prohibited_item', label: 'Produit interdit ou illégal', desc: 'Contenu non autorisé par les conditions d’utilisation de StudyCloud.' },
    { code: 'inappropriate_content', label: 'Contenu inapproprié ou choquant', desc: 'Images ou texte offensants, violents ou pour adultes.' },
    { code: 'impersonation', label: 'Usurpation d’identité / contrefaçon', desc: 'Utilisation frauduleuse d’une marque ou de l’identité d’un tiers.' },
    { code: 'other', label: 'Autre motif', desc: 'Précisez librement votre signalement dans la zone ci-dessous.' },
  ],
  shop: [
    { code: 'scam_shop', label: 'Boutique frauduleuse / arnaque', desc: 'Comportement suspect, clients trompés ou ventes fictives.' },
    { code: 'repeated_prohibited', label: 'Vente de produits interdits', desc: 'La boutique propose des articles contraires au règlement.' },
    { code: 'impersonation_shop', label: 'Usurpation d’identité', desc: 'Cette boutique se fait passer pour une école, une entreprise ou une autre personne.' },
    { code: 'harassment_spam', label: 'Spam ou comportement abusif', desc: 'Messages abusifs, fausses annonces répétées ou harcèlement.' },
    { code: 'other', label: 'Autre motif', desc: 'Décrivez la situation en détail ci-dessous.' },
  ],
  resource: [
    { code: 'inappropriate_file', label: 'Contenu inapproprié ou adulte', desc: 'Document contenant des images ou propos choquants / non académiques.' },
    { code: 'copyright_plagiarism', label: 'Plagiat ou violation de droits d’auteur', desc: 'Document protégé publié sans autorisation.' },
    { code: 'corrupted_misleading', label: 'Faux titre, fichier vide ou trompeur', desc: 'Le contenu du fichier ne correspond pas au titre annoncé.' },
    { code: 'spam_offtopic', label: 'Spam ou publicité hors-sujet', desc: 'Publication promotionnelle ou sans lien avec les études.' },
    { code: 'malicious_scam', label: 'Contenu dangereux ou arnaque', desc: 'Lien suspect, phishing ou incitation frauduleuse dans le document.' },
    { code: 'other', label: 'Autre motif', desc: 'Expliquez librement le problème constaté.' },
  ],
  public_link: [
    { code: 'inappropriate_link', label: 'Contenu interdit ou inapproprié', desc: 'Les fichiers inclus ne respectent pas les règles StudyCloud.' },
    { code: 'phishing_scam_link', label: 'Arnaque, spam ou contenu suspect', desc: 'Partage frauduleux ou trompeur.' },
    { code: 'private_data_leak', label: 'Données privées partagées sans accord', desc: 'Informations personnelles ou confidentielles exposées publiquement.' },
    { code: 'copyright_link', label: 'Violation de droits d’auteur', desc: 'Contenu protégé diffusé publiquement sans permission.' },
    { code: 'other', label: 'Autre motif', desc: 'Décrivez la raison de votre signalement ci-dessous.' },
  ],
};

function getHeaderInfo(targetType: ReportTargetType) {
  switch (targetType) {
    case 'product':
      return { title: 'Signaler ce produit', badge: 'Marketplace · Produit', Icon: Package };
    case 'shop':
      return { title: 'Signaler cette boutique', badge: 'Marketplace · Boutique', Icon: Store };
    case 'resource':
      return { title: 'Signaler cette ressource', badge: 'Bibliothèque · Ressource', Icon: FileText };
    case 'public_link':
      return { title: 'Signaler ce lien public', badge: 'Bibliothèque · Lien public', Icon: Link2 };
  }
}

export const ReportContentModal: React.FC<ReportContentModalProps> = ({ target, onClose, onSuccess }) => {
  const [selectedCode, setSelectedCode] = useState<string>('');
  const [details, setDetails] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedOk, setSubmittedOk] = useState(false);

  useEffect(() => {
    if (target) {
      setSelectedCode('');
      setDetails('');
      setErrorMsg(null);
      setSubmittedOk(false);
      setIsSubmitting(false);
    }
  }, [target?.targetType, target?.targetId]);

  if (!target) return null;

  const reasons = REPORT_REASONS_BY_TYPE[target.targetType] || REPORT_REASONS_BY_TYPE.resource;
  const headerInfo = getHeaderInfo(target.targetType);
  const HeaderIcon = headerInfo.Icon;
  const selectedReasonObj = reasons.find((r) => r.code === selectedCode) || null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReasonObj && !details.trim()) {
      setErrorMsg('Veuillez choisir un motif ou écrire une explication avant d’envoyer.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const reporterId = localStorage.getItem('unifolder_user_id') || '';
      const res: any = await StudyCloudAPI.submitContentReport({
        targetType: target.targetType,
        targetId: target.targetId,
        reasonCode: selectedReasonObj?.code || 'custom',
        reasonLabel: selectedReasonObj?.label || 'Autre motif',
        details: details.trim(),
        reporterId,
      });
      if (res?.success) {
        setSubmittedOk(true);
        if (onSuccess) onSuccess(res.message || 'Signalement envoyé avec succès.');
        setTimeout(() => {
          onClose();
        }, 1500);
      } else {
        setErrorMsg(res?.error || 'Impossible d’envoyer le signalement pour le moment.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erreur réseau lors de l’envoi du signalement.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1000050] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 animate-fadeIn"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white dark:bg-[#0f172a] border-2 border-stone-800 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* En-tête carré professionnel */}
        <div className="px-5 py-4 bg-gradient-to-r from-red-600 via-rose-600 to-orange-600 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <Flag className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider bg-black/25 px-2 py-0.5 rounded-md mb-1">
                <HeaderIcon className="w-3 h-3" />
                {headerInfo.badge}
              </span>
              <h2 className="text-base sm:text-lg font-black leading-tight truncate">{headerInfo.title}</h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center transition cursor-pointer shrink-0"
            aria-label="Fermer"
          >
            <X className="w-5 h-5 text-white" />
          </button>
        </div>

        {/* Corps scrollable */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {submittedOk ? (
            <div className="py-10 flex flex-col items-center justify-center text-center space-y-3">
              <div className="w-16 h-16 rounded-2xl bg-emerald-100 dark:bg-emerald-500/20 border-2 border-emerald-500 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <h3 className="text-lg font-black text-stone-900 dark:text-white">Signalement transmis !</h3>
              <p className="text-xs sm:text-sm text-stone-600 dark:text-slate-300 max-w-md">
                Merci pour votre vigilance. Notre équipe de modération a bien reçu votre signalement et vous tiendra informé dans votre espace <strong>Notifications</strong>.
              </p>
            </div>
          ) : (
            <form id="report-content-form" onSubmit={handleSubmit} className="space-y-4">
              {/* Carte récapitulative de l'élément signalé */}
              <div className="p-3.5 rounded-xl bg-stone-50 dark:bg-slate-900/90 border border-stone-200 dark:border-slate-700 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-stone-500 dark:text-slate-400">
                    Élément concerné
                  </p>
                  <p className="text-sm font-black text-stone-900 dark:text-white truncate">{target.targetTitle}</p>
                  {target.targetSubtitle && (
                    <p className="text-xs text-stone-500 dark:text-slate-400 truncate">{target.targetSubtitle}</p>
                  )}
                </div>
              </div>

              {/* Motifs proposés (sélection rapide en grille 2 colonnes sur bureau) */}
              <div className="space-y-2">
                <label className="block text-xs font-black uppercase tracking-wider text-stone-700 dark:text-slate-200">
                  1. Choisissez un motif proposé
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {reasons.map((reason) => {
                    const isActive = selectedCode === reason.code;
                    return (
                      <button
                        key={reason.code}
                        type="button"
                        onClick={() => {
                          setSelectedCode(reason.code);
                          setErrorMsg(null);
                        }}
                        className={`p-3 rounded-xl border-2 text-left transition-all cursor-pointer flex flex-col gap-0.5 ${
                          isActive
                            ? 'border-rose-600 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-500 shadow-sm'
                            : 'border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 hover:border-stone-400 dark:hover:border-slate-500'
                        }`}
                      >
                        <span className={`text-xs font-extrabold leading-snug ${isActive ? 'text-rose-700 dark:text-rose-300' : 'text-stone-900 dark:text-white'}`}>
                          {reason.label}
                        </span>
                        <span className="text-[11px] text-stone-500 dark:text-slate-400 leading-snug">
                          {reason.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Zone de rédaction libre */}
              <div className="space-y-1.5">
                <label className="block text-xs font-black uppercase tracking-wider text-stone-700 dark:text-slate-200">
                  2. Expliquez le problème avec vos propres mots {selectedCode === 'other' ? '(recommandé)' : '(facultatif)'}
                </label>
                <textarea
                  rows={4}
                  maxLength={1500}
                  value={details}
                  onChange={(e) => {
                    setDetails(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder="Décrivez précisément ce qui pose problème afin d’aider notre équipe de modération à traiter votre demande rapidement..."
                  className="w-full rounded-xl border-2 border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-stone-900 dark:text-white placeholder:text-stone-400 dark:placeholder:text-slate-500 p-3 text-xs sm:text-sm outline-none focus:border-rose-500 dark:focus:border-rose-400 transition resize-none"
                />
                <div className="flex items-center justify-between text-[10.5px] text-stone-400 dark:text-slate-500">
                  <span>Votre identité reste strictement confidentielle vis-à-vis de l’auteur.</span>
                  <span>{details.length}/1500</span>
                </div>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-700 text-red-700 dark:text-red-300 text-xs font-bold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </form>
          )}
        </div>

        {/* Pied d'actions */}
        {!submittedOk && (
          <div className="px-5 py-3.5 bg-stone-50 dark:bg-slate-900/95 border-t border-stone-200 dark:border-slate-800 flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-stone-100 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-200 border border-stone-300 dark:border-slate-600 text-xs font-bold transition cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              form="report-content-form"
              disabled={isSubmitting || (!selectedCode && !details.trim())}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-red-600 to-orange-600 hover:from-red-700 hover:to-orange-700 disabled:opacity-50 text-white text-xs sm:text-sm font-black shadow-md flex items-center gap-2 transition cursor-pointer"
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Flag className="w-4 h-4" />}
              <span>{isSubmitting ? 'Envoi en cours...' : 'Envoyer le signalement'}</span>
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
