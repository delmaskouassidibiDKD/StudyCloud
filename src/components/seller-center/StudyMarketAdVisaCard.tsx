/**
 * Carte Publicitaire Virtuelle Visa — StudyMarket Ads
 * - Liée 1-to-1 au compte StudyCloud et à la base D1 (`seller_ad_wallets`)
 * - Affiche le solde disponible (Cadeau + Rechargé) et les campagnes actives en cours
 * - Diminue progressivement à mesure que les campagnes consomment et disparaît une fois terminée
 * - Convertisseur multi-devises instantané intégré directement sur la carte (FCFA, EUR, USD, GBP, CAD, CHF, MAD, NGN, GHS, XAF)
 * - Zéro emoji, design bancaire professionnel haute sécurité
 */
import React from 'react';
import {
  ShieldCheck,
  Plus,
  History,
  Layers,
  Gift,
  Wallet,
  Clock,
  CheckCircle2,
  ArrowRightLeft,
} from 'lucide-react';

export interface AdCurrencySpec {
  code: string;
  symbol: string;
  name: string;
  rateFromXof: number;
  decimals: number;
}

export const FALLBACK_AD_CURRENCIES: Record<string, AdCurrencySpec> = {
  XOF: { code: 'XOF', symbol: 'FCFA', name: 'Franc CFA (UEMOA)', rateFromXof: 1, decimals: 0 },
  EUR: { code: 'EUR', symbol: '€', name: 'Euro', rateFromXof: 1 / 655.957, decimals: 2 },
  USD: { code: 'USD', symbol: '$', name: 'Dollar US', rateFromXof: 1 / 610, decimals: 2 },
  GBP: { code: 'GBP', symbol: '£', name: 'Livre Sterling', rateFromXof: 1 / 775, decimals: 2 },
  CAD: { code: 'CAD', symbol: 'CA$', name: 'Dollar Canadien', rateFromXof: 1 / 445, decimals: 2 },
  CHF: { code: 'CHF', symbol: 'CHF', name: 'Franc Suisse', rateFromXof: 1 / 695, decimals: 2 },
  MAD: { code: 'MAD', symbol: 'MAD', name: 'Dirham Marocain', rateFromXof: 1 / 61, decimals: 2 },
  NGN: { code: 'NGN', symbol: '₦', name: 'Naira Nigérian', rateFromXof: 2.55, decimals: 0 },
  GHS: { code: 'GHS', symbol: 'GH₵', name: 'Cedi Ghanéen', rateFromXof: 1 / 40, decimals: 2 },
  XAF: { code: 'XAF', symbol: 'FCFA', name: 'Franc CFA (CEMAC)', rateFromXof: 1, decimals: 0 },
};

export function formatConvertedAdMoney(
  amountFcfa: number,
  currencyCode: string,
  currenciesMap: Record<string, AdCurrencySpec> = FALLBACK_AD_CURRENCIES
): string {
  const safeFcfa = Number.isFinite(Number(amountFcfa)) ? Number(amountFcfa) : 0;
  const spec = currenciesMap[currencyCode] || FALLBACK_AD_CURRENCIES.XOF;
  const converted = safeFcfa * spec.rateFromXof;
  if (spec.code === 'XOF' || spec.code === 'XAF') {
    return `${Math.round(converted).toLocaleString('fr-FR')} FCFA`;
  }
  const formatted = converted.toLocaleString('fr-FR', {
    minimumFractionDigits: spec.decimals,
    maximumFractionDigits: spec.decimals,
  });
  if (spec.code === 'USD' || spec.code === 'GBP' || spec.code === 'CAD' || spec.code === 'NGN' || spec.code === 'GHS') {
    return `${spec.symbol}${formatted}`;
  }
  return `${formatted} ${spec.symbol}`;
}

export interface AdWalletAllocation {
  id: string;
  name: string;
  ad_format: string;
  billing_model: string;
  approval_status: string;
  status: string;
  total_budget: number;
  spent: number;
  remaining_budget_fcfa: number;
  end_date: string;
}

export interface AdWalletState {
  user_id: string;
  card_bin: string;
  card_number_last4: string;
  gift_balance_fcfa: number;
  paid_balance_fcfa: number;
  available_balance_fcfa: number;
  reserved_balance_fcfa: number;
  total_card_value_fcfa: number;
  total_gifted_fcfa: number;
  total_recharged_fcfa: number;
  total_spent_fcfa: number;
  welcome_credit_granted: boolean;
  welcome_credit_granted_at: string;
  preferred_currency: string;
  is_free_ads_enabled?: boolean;
  active_allocations: AdWalletAllocation[];
}

interface Props {
  wallet: AdWalletState;
  shopName: string;
  currency: string;
  currencies: Record<string, AdCurrencySpec>;
  onChangeCurrency: (code: string) => void;
  onRechargeClick: () => void;
  onViewOffersClick: () => void;
  onViewLedgerClick: () => void;
  isDark: boolean;
}

const FORMAT_LABELS: Record<string, string> = {
  sponsored_product: 'Produit Sponsorisé',
  carousel_banner: 'Bannière Carrousel',
  featured_shop: 'Boutique à la Une',
  flash_deal: 'Vente Flash & Chrono',
  global_campaign: 'Campagne Globale',
};

const BILLING_LABELS: Record<string, string> = {
  pack_duration: 'Forfait Durée',
  pack_views: 'Pack Vues',
  cpc: 'Au Clic (CPC)',
  cpm: 'Aux 1000 Vues (CPM)',
};

export const StudyMarketAdVisaCard: React.FC<Props> = ({
  wallet,
  shopName,
  currency,
  currencies,
  onChangeCurrency,
  onRechargeClick,
  onViewOffersClick,
  onViewLedgerClick,
  isDark,
}) => {
  const currMap = Object.keys(currencies || {}).length > 0 ? currencies : FALLBACK_AD_CURRENCIES;
  const fmt = (val: number) => formatConvertedAdMoney(val, currency, currMap);
  const holder = (shopName || 'BOUTIQUE STUDYMARKET').toUpperCase().slice(0, 26);

  return (
    <div className="space-y-3">
      {/* Carte bancaire virtuelle Visa métallique */}
      <div
        className="relative rounded-2xl p-5 sm:p-6 text-white overflow-hidden border border-white/15 shadow-[0_22px_50px_-14px_rgba(0,0,0,0.65)]"
        style={{
          background:
            'radial-gradient(ellipse 80% 70% at 15% 15%, rgba(234, 88, 12, 0.34) 0%, transparent 55%), radial-gradient(ellipse 70% 60% at 90% 85%, rgba(56, 189, 248, 0.18) 0%, transparent 55%), linear-gradient(135deg, #0b1120 0%, #111827 48%, #1e293b 100%)',
        }}
      >
        {/* Texture géométrique subtile */}
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(125deg, rgba(255,255,255,0.4) 0px, rgba(255,255,255,0.4) 1px, transparent 1px, transparent 14px)',
          }}
        />

        <div className="relative z-10 space-y-4">
          {/* Ligne supérieure : Marque + Sécurité + Logo VISA SVG */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-black tracking-[0.22em] text-orange-400 uppercase">
                  StudyMarket Ads
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[9.5px] font-bold">
                  <ShieldCheck className="w-3 h-3" /> Compte lié
                </span>
                {wallet.is_free_ads_enabled && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 text-[9.5px] font-bold">
                    Pubs gratuites · Priorité basse
                  </span>
                )}
              </div>
              <p className="text-[10.5px] text-slate-400 mt-0.5">
                Carte publicitaire virtuelle · Solde temps réel
              </p>
            </div>

            {/* Wordmark VISA propre SVG */}
            <div className="flex items-center gap-2 shrink-0">
              <svg viewBox="0 0 24 24" className="w-5 h-5 text-white/60" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M8.5 16.5a6.5 6.5 0 0 1 0-9" strokeLinecap="round" />
                <path d="M11.8 18.5a9.5 9.5 0 0 1 0-13" strokeLinecap="round" />
                <path d="M15.2 20.5a12.5 12.5 0 0 1 0-17" strokeLinecap="round" />
              </svg>
              <span className="font-black italic tracking-tight text-xl sm:text-2xl text-white select-none leading-none">
                VISA
              </span>
            </div>
          </div>

          {/* Puce EMV + Numéro masqué + Solde principal */}
          <div className="flex flex-wrap items-end justify-between gap-4 pt-1">
            <div className="space-y-2">
              {/* Puce EMV métallique */}
              <div className="w-10 h-7 rounded-md bg-gradient-to-br from-amber-200 via-amber-400 to-amber-600 border border-amber-200/60 shadow-inner relative overflow-hidden">
                <div className="absolute inset-x-0 top-1/2 h-px bg-amber-900/40" />
                <div className="absolute inset-y-0 left-1/3 w-px bg-amber-900/40" />
                <div className="absolute inset-y-0 right-1/3 w-px bg-amber-900/40" />
              </div>
              <div className="font-mono text-sm sm:text-base tracking-[0.2em] text-slate-200 font-semibold">
                {wallet.card_bin || '4532'} •••• •••• {wallet.card_number_last4 || '0000'}
              </div>
            </div>

            <div className="text-left sm:text-right">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Solde disponible sur la carte
              </div>
              <div className="text-2xl sm:text-3xl font-black tracking-tight tabular-nums text-white mt-0.5">
                {fmt(wallet.available_balance_fcfa)}
              </div>
              {currency !== 'XOF' && (
                <div className="text-[10.5px] font-medium text-slate-400 tabular-nums mt-0.5">
                  Référence base : {Math.round(wallet.available_balance_fcfa).toLocaleString('fr-FR')} FCFA
                </div>
              )}
            </div>
          </div>

          {/* Détail des soldes : Crédit Cadeau / Crédit Rechargé / Engagé en campagnes */}
          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/10">
            <div className="rounded-xl bg-white/[0.05] border border-white/10 px-2.5 py-2">
              <div className="flex items-center gap-1 text-[9.5px] font-bold text-emerald-300 uppercase">
                <Gift className="w-3 h-3 shrink-0" />
                <span className="truncate">Crédit cadeau</span>
              </div>
              <div className="text-xs sm:text-sm font-black tabular-nums mt-0.5 truncate">
                {fmt(wallet.gift_balance_fcfa)}
              </div>
            </div>

            <div className="rounded-xl bg-white/[0.05] border border-white/10 px-2.5 py-2">
              <div className="flex items-center gap-1 text-[9.5px] font-bold text-sky-300 uppercase">
                <Wallet className="w-3 h-3 shrink-0" />
                <span className="truncate">Crédit payé</span>
              </div>
              <div className="text-xs sm:text-sm font-black tabular-nums mt-0.5 truncate">
                {fmt(wallet.paid_balance_fcfa)}
              </div>
            </div>

            <div className="rounded-xl bg-white/[0.05] border border-white/10 px-2.5 py-2">
              <div className="flex items-center gap-1 text-[9.5px] font-bold text-orange-300 uppercase">
                <Layers className="w-3 h-3 shrink-0" />
                <span className="truncate">En campagne</span>
              </div>
              <div className="text-xs sm:text-sm font-black tabular-nums mt-0.5 truncate">
                {fmt(wallet.reserved_balance_fcfa)}
              </div>
            </div>
          </div>

          {/* Convertisseur multi-devises instantané directement sur la carte */}
          <div className="rounded-xl bg-black/30 border border-white/10 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-slate-300">
                <ArrowRightLeft className="w-3 h-3 text-orange-400" />
                Convertisseur en direct
              </span>
              <span className="text-slate-400 truncate">
                {currMap[currency]?.name || 'Franc CFA'}
              </span>
            </div>
            <div className="flex flex-wrap gap-1">
              {Object.values(currMap).map((c) => {
                const active = c.code === currency;
                return (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => onChangeCurrency(c.code)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                      active
                        ? 'bg-orange-500 text-white shadow-sm'
                        : 'bg-white/[0.07] text-slate-300 hover:bg-white/[0.14]'
                    }`}
                  >
                    {c.code === 'XOF' ? 'FCFA' : `${c.code} (${c.symbol})`}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pied de carte : Titulaire + Actions rapides */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="min-w-0">
              <div className="text-[9px] uppercase tracking-widest text-slate-400 font-bold">Titulaire</div>
              <div className="text-xs font-extrabold tracking-wider text-white truncate">{holder}</div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={onRechargeClick}
                className="px-3 py-1.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[11px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" /> Recharger
              </button>
              <button
                type="button"
                onClick={onViewOffersClick}
                className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" /> Offres
              </button>
              <button
                type="button"
                onClick={onViewLedgerClick}
                className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
                title="Historique sécurisé de la carte"
              >
                <History className="w-3.5 h-3.5" /> Relevé
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Suivi en direct des campagnes chargées sur la carte (diminue au fur et à mesure, disparaît à la fin) */}
      <div
        className={`rounded-2xl border p-3.5 space-y-2.5 ${
          isDark ? 'bg-[#111827] border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider opacity-80">
            Campagnes actives sur la carte ({wallet.active_allocations.length})
          </span>
          <span className="text-[11px] font-bold text-orange-500 tabular-nums">
            Restant : {fmt(wallet.reserved_balance_fcfa)}
          </span>
        </div>

        {wallet.active_allocations.length === 0 ? (
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Aucune campagne en cours sur votre carte. Toute campagne payée apparaît ici et diminue en temps réel jusqu’à son terme.
          </p>
        ) : (
          <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
            {wallet.active_allocations.map((alloc) => {
              const pctRemaining =
                alloc.total_budget > 0
                  ? Math.max(0, Math.min(100, Math.round((alloc.remaining_budget_fcfa / alloc.total_budget) * 100)))
                  : 0;
              const isApproved = alloc.approval_status === 'approved';
              return (
                <div
                  key={alloc.id}
                  className={`rounded-xl border p-2.5 space-y-1.5 ${
                    isDark ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold truncate">{alloc.name}</div>
                      <div className="text-[10.5px] opacity-70 truncate">
                        {FORMAT_LABELS[alloc.ad_format] || alloc.ad_format} · {BILLING_LABELS[alloc.billing_model] || alloc.billing_model}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-black text-orange-500 tabular-nums">{fmt(alloc.remaining_budget_fcfa)}</div>
                      <div className="text-[10px] opacity-65 tabular-nums">sur {fmt(alloc.total_budget)}</div>
                    </div>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-500/20 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isApproved ? 'bg-gradient-to-r from-orange-500 to-emerald-500' : 'bg-amber-500'
                      }`}
                      style={{ width: `${Math.max(4, pctRemaining)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] opacity-75">
                    <span className="inline-flex items-center gap-1">
                      {isApproved ? (
                        <>
                          <CheckCircle2 className="w-3 h-3 text-emerald-500" /> Diffusion en cours
                        </>
                      ) : (
                        <>
                          <Clock className="w-3 h-3 text-amber-500" /> En validation Admin
                        </>
                      )}
                    </span>
                    <span>Fin : {alloc.end_date || '—'} · {pctRemaining}% restant</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
