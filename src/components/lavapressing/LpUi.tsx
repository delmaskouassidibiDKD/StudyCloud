import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Coins,
  Search,
  UserPlus,
  WifiOff,
  X,
} from 'lucide-react';
import { LP_CURRENCY_PRESETS } from './assets';
import { LpCustomer } from './types';

export const LP_INPUT =
  'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#EA580C] focus:ring-2 focus:ring-orange-500/20 focus:outline-none transition-colors';

export const LP_SELECT =
  'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#EA580C] focus:ring-2 focus:ring-orange-500/20 focus:outline-none transition-colors';

export const LP_LABEL = 'block text-xs font-semibold text-slate-700 mb-1.5';

export const LP_CARD =
  'rounded-md bg-white border border-slate-300 shadow-[0_1px_2px_rgba(15,23,42,0.06)]';

export const LP_BTN_PRIMARY =
  'inline-flex items-center justify-center gap-2 rounded-md border border-[#C2410C] bg-[#EA580C] px-3.5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-[#C2410C] transition-colors shadow-[0_1px_2px_rgba(234,88,12,0.28)] disabled:opacity-50 whitespace-nowrap cursor-pointer';

export const LP_BTN_SECONDARY =
  'inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 hover:border-slate-400 transition-colors whitespace-nowrap cursor-pointer';

export const LP_BTN_DARK =
  'inline-flex items-center justify-center gap-1.5 rounded-md border border-[#13293D] bg-[#13293D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1C3A54] transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer';

/* ============================================================================
 * CONTEXTE DEVISE GLOBAL DU PRESSING (PRESETS + SAISIE LIBRE)
 * ============================================================================ */
interface LpCurrencyContextValue {
  currency: string;
  setCurrency: (nextCurrency: string) => void;
  canEditCurrency: boolean;
  savingCurrency: boolean;
}

const LpCurrencyContext = createContext<LpCurrencyContextValue>({
  currency: 'FCFA',
  setCurrency: () => {},
  canEditCurrency: false,
  savingCurrency: false,
});

export const LpCurrencyProvider: React.FC<{
  value: LpCurrencyContextValue;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <LpCurrencyContext.Provider value={value}>{children}</LpCurrencyContext.Provider>
);

export function useLpCurrency(): LpCurrencyContextValue {
  return useContext(LpCurrencyContext);
}

const CUSTOM_CURRENCY_SENTINEL = '__custom__';

export const LpCurrencySelector: React.FC<{
  value?: string;
  onChange?: (nextCurrency: string) => void;
  variant?: 'full' | 'compact';
  label?: string;
}> = ({ value, onChange, variant = 'compact', label }) => {
  const ctx = useLpCurrency();
  const activeCurrency = value !== undefined ? value : ctx.currency;
  const handleApply = onChange || ctx.setCurrency;

  const isPreset = LP_CURRENCY_PRESETS.some((p) => p.code === activeCurrency);
  const [customMode, setCustomMode] = useState(!isPreset && Boolean(activeCurrency));
  const [customDraft, setCustomDraft] = useState(isPreset ? '' : activeCurrency);

  useEffect(() => {
    const matchesPreset = LP_CURRENCY_PRESETS.some((p) => p.code === activeCurrency);
    if (!matchesPreset && activeCurrency) {
      setCustomMode(true);
      setCustomDraft(activeCurrency);
    } else if (matchesPreset && customMode && !customDraft) {
      setCustomMode(false);
    }
  }, [activeCurrency]);

  const selectValue = customMode ? CUSTOM_CURRENCY_SENTINEL : isPreset ? activeCurrency : CUSTOM_CURRENCY_SENTINEL;

  const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const v = e.target.value;
    if (v === CUSTOM_CURRENCY_SENTINEL) {
      setCustomMode(true);
      setCustomDraft(isPreset ? '' : activeCurrency);
    } else {
      setCustomMode(false);
      setCustomDraft('');
      handleApply(v);
    }
  };

  const handleCustomCommit = () => {
    const trimmed = customDraft.trim().slice(0, 12);
    if (trimmed) {
      handleApply(trimmed);
    }
  };

  if (variant === 'compact') {
    return (
      <div className="inline-flex flex-wrap items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-xs">
        <span className="inline-flex items-center gap-1 font-semibold text-slate-700 whitespace-nowrap">
          <Coins className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
          <span>{label || 'Devise'} :</span>
        </span>
        <select
          value={selectValue}
          onChange={handleSelectChange}
          aria-label="Choisir la devise"
          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900 focus:border-[#EA580C] focus:outline-none cursor-pointer"
        >
          {LP_CURRENCY_PRESETS.map((p) => (
            <option key={p.code} value={p.code}>
              {p.label}
            </option>
          ))}
          <option value={CUSTOM_CURRENCY_SENTINEL}>Autre (écrire soi-même)...</option>
        </select>
        {customMode && (
          <div className="inline-flex items-center gap-1">
            <input
              type="text"
              maxLength={12}
              value={customDraft}
              onChange={(e) => {
                setCustomDraft(e.target.value);
                if (e.target.value.trim()) {
                  handleApply(e.target.value.trim().slice(0, 12));
                }
              }}
              onBlur={handleCustomCommit}
              placeholder="Ex : $, €, F..."
              aria-label="Saisir une devise personnalisée"
              className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:border-[#EA580C] focus:outline-none"
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {label && <label className={LP_LABEL}>{label}</label>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <select
          value={selectValue}
          onChange={handleSelectChange}
          className={LP_SELECT}
        >
          {LP_CURRENCY_PRESETS.map((p) => (
            <option key={p.code} value={p.code}>
              {p.label}
            </option>
          ))}
          <option value={CUSTOM_CURRENCY_SENTINEL}>Autre (saisie libre)...</option>
        </select>
        <input
          type="text"
          maxLength={12}
          value={customMode ? customDraft : activeCurrency}
          onFocus={() => {
            if (!customMode) {
              setCustomMode(true);
              setCustomDraft(activeCurrency);
            }
          }}
          onChange={(e) => {
            setCustomMode(true);
            setCustomDraft(e.target.value);
            if (e.target.value.trim()) {
              handleApply(e.target.value.trim().slice(0, 12));
            }
          }}
          onBlur={handleCustomCommit}
          placeholder="Ou écrivez votre devise (ex : €, $, DH...)"
          className={LP_INPUT}
        />
      </div>
      <p className="text-[11px] text-slate-500">
        Choisissez dans la liste ou saisissez librement le symbole / code monétaire affiché partout dans votre pressing.
      </p>
    </div>
  );
};

/* ============================================================================
 * CHAMP DATE HYBRIDE : SAISIE MANUELLE (JJ/MM/AAAA) + BOUTON CALENDRIER VISIBLE
 * ============================================================================ */
function isoToDisplayFr(iso: string): string {
  const m = String(iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function parseUserDateToIso(raw: string): string | null {
  const s = String(raw || '').trim();
  if (!s) return '';
  // Format ISO direct : AAAA-MM-JJ
  const mIso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (mIso) {
    const y = Number(mIso[1]);
    const mo = Number(mIso[2]);
    const d = Number(mIso[3]);
    if (y >= 1900 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      const dt = new Date(Date.UTC(y, mo - 1, d));
      if (dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d) {
        return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
    return null;
  }
  // Format français : JJ/MM/AAAA (ou JJ-MM-AAAA, JJ.MM.AAAA)
  const mFr = s.match(/^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{4})$/);
  if (mFr) {
    const d = Number(mFr[1]);
    const mo = Number(mFr[2]);
    const y = Number(mFr[3]);
    if (y >= 1900 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      const dt = new Date(Date.UTC(y, mo - 1, d));
      if (dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d) {
        return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
    return null;
  }
  // 8 chiffres collés : JJMMAAAA
  const mDigits = s.match(/^(\d{2})(\d{2})(\d{4})$/);
  if (mDigits) {
    return parseUserDateToIso(`${mDigits[1]}/${mDigits[2]}/${mDigits[3]}`);
  }
  return null;
}

export const LpDateInput: React.FC<{
  value: string;
  onChange: (isoDate: string) => void;
  required?: boolean;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}> = ({
  value,
  onChange,
  required = false,
  placeholder = 'JJ/MM/AAAA',
  className = '',
  ariaLabel = 'Date',
}) => {
  const [textVal, setTextVal] = useState(() => isoToDisplayFr(value));
  const [invalid, setInvalid] = useState(false);
  const pickerRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setTextVal(isoToDisplayFr(value));
    setInvalid(false);
  }, [value]);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setTextVal(raw);
    const parsed = parseUserDateToIso(raw);
    if (parsed !== null) {
      setInvalid(false);
      if (parsed !== value) onChange(parsed);
    }
  };

  const handleBlur = () => {
    const trimmed = textVal.trim();
    if (!trimmed) {
      setInvalid(false);
      if (value) onChange('');
      return;
    }
    const parsed = parseUserDateToIso(trimmed);
    if (parsed) {
      setInvalid(false);
      setTextVal(isoToDisplayFr(parsed));
      if (parsed !== value) onChange(parsed);
    } else {
      setInvalid(true);
    }
  };

  const openCalendar = () => {
    const el = pickerRef.current;
    if (!el) return;
    try {
      if (typeof (el as any).showPicker === 'function') {
        (el as any).showPicker();
        return;
      }
    } catch {}
    el.focus();
    el.click();
  };

  return (
    <div className={`relative ${className}`}>
      <div
        className={`flex items-stretch rounded-md border bg-white overflow-hidden transition-colors focus-within:border-[#EA580C] focus-within:ring-2 focus-within:ring-orange-500/20 ${
          invalid ? 'border-red-400' : 'border-slate-300'
        }`}
      >
        <input
          type="text"
          inputMode="numeric"
          required={required}
          value={textVal}
          onChange={handleTextChange}
          onBlur={handleBlur}
          placeholder={placeholder}
          aria-label={ariaLabel}
          className="flex-1 min-w-0 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent focus:outline-none tabular-nums"
        />
        <button
          type="button"
          onClick={openCalendar}
          title="Choisir la date dans le calendrier"
          aria-label="Ouvrir le calendrier"
          className="px-2.5 border-l border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 hover:text-[#EA580C] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
        >
          <Calendar className="w-4 h-4" />
        </button>
      </div>
      {/* Input natif caché relié au bouton calendrier pour conserver le sélecteur calendrier */}
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={value || ''}
        onChange={(e) => {
          const next = e.target.value;
          setInvalid(false);
          setTextVal(isoToDisplayFr(next));
          onChange(next);
        }}
        className="sr-only"
      />
      {invalid && (
        <div className="text-[11px] text-red-600 font-medium mt-1">
          Format attendu : JJ/MM/AAAA (ex : 15/02/2027)
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * SÉLECTEUR DE CLIENT AVEC RECHERCHE + BOUTON « AJOUTER UN CLIENT »
 * ============================================================================ */
export const LpCustomerSearchSelect: React.FC<{
  customers: LpCustomer[];
  value: string;
  onChange: (customerId: string) => void;
  onAddCustomer?: () => void;
  placeholder?: string;
  required?: boolean;
}> = ({
  customers,
  value,
  onChange,
  onAddCustomer,
  placeholder = 'Rechercher par nom, téléphone ou code client...',
  required = false,
}) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selected = useMemo(
    () => customers.find((c) => c.id === value) || null,
    [customers, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return customers.slice(0, 50);
    return customers
      .filter((c) => {
        const hay = `${c.first_name || ''} ${c.last_name || ''} ${c.phone || ''} ${c.customer_code || ''} ${c.email || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 50);
  }, [customers, query]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  return (
    <div ref={containerRef} className="space-y-1.5 relative">
      {/* Champ requis discret pour la validation HTML native si aucun client choisi */}
      {required && (
        <input
          type="text"
          required
          tabIndex={-1}
          value={value}
          onChange={() => {}}
          className="sr-only"
          aria-hidden="true"
        />
      )}

      {selected && !open ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-slate-300 bg-slate-50 px-3 py-2">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 truncate">
              {selected.first_name} {selected.last_name}
            </div>
            <div className="text-[11px] text-slate-500 font-mono truncate">
              {selected.phone} · {selected.customer_code}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setOpen(true);
                window.setTimeout(() => inputRef.current?.focus(), 20);
              }}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              Changer
            </button>
            <button
              type="button"
              onClick={() => {
                onChange('');
                setQuery('');
                setOpen(true);
                window.setTimeout(() => inputRef.current?.focus(), 20);
              }}
              aria-label="Retirer le client sélectionné"
              className="p-1 rounded-md border border-slate-300 bg-white text-slate-500 hover:text-red-600 hover:border-red-300 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-stretch rounded-md border border-slate-300 bg-white overflow-hidden focus-within:border-[#EA580C] focus-within:ring-2 focus-within:ring-orange-500/20">
          <input
            ref={inputRef}
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            placeholder={placeholder}
            className="flex-1 min-w-0 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Effacer la recherche"
              className="px-2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setOpen((prev) => !prev);
              inputRef.current?.focus();
            }}
            title="Rechercher dans la liste des clients"
            aria-label="Rechercher un client"
            className="px-3 border-l border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 hover:text-[#EA580C] flex items-center gap-1.5 text-xs font-semibold transition-colors shrink-0 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Rechercher</span>
          </button>
        </div>
      )}

      {/* Liste déroulante des clients filtrés */}
      {open && (
        <div className="absolute left-0 right-0 top-full mt-1 z-40 rounded-md border border-slate-300 bg-white shadow-[0_12px_28px_-6px_rgba(15,23,42,0.22)] overflow-hidden">
          <div className="max-h-56 overflow-y-auto divide-y divide-slate-200">
            {filtered.length === 0 ? (
              <div className="p-4 text-center space-y-2.5">
                <div className="text-xs font-semibold text-slate-700">
                  Aucun client trouvé{query ? ` pour « ${query} »` : ''}
                </div>
                <p className="text-[11px] text-slate-500">
                  Ce client n’est pas encore enregistré. Ajoutez-le d’abord dans votre fichier clients.
                </p>
                {onAddCustomer && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onAddCustomer();
                    }}
                    className={LP_BTN_PRIMARY}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Ajouter un nouveau client
                  </button>
                )}
              </div>
            ) : (
              filtered.map((c) => {
                const isSelected = c.id === value;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      onChange(c.id);
                      setQuery('');
                      setOpen(false);
                    }}
                    className={`w-full px-3 py-2.5 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected ? 'bg-orange-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">
                        {c.first_name} {c.last_name}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono truncate">
                        {c.phone} · {c.customer_code}
                      </div>
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-[#EA580C] shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
          {onAddCustomer && filtered.length > 0 && (
            <div className="border-t border-slate-300 bg-slate-50 px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-600 font-medium">Client non enregistré ?</span>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onAddCustomer();
                }}
                className="inline-flex items-center gap-1 rounded-md border border-[#C2410C] bg-[#EA580C] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#C2410C] transition-colors cursor-pointer"
              >
                <UserPlus className="w-3 h-3" />
                Ajouter un client
              </button>
            </div>
          )}
        </div>
      )}

      {/* Indication directe permanente sous le champ si le client n'est pas encore enregistré */}
      {onAddCustomer && (
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="text-[11px] text-slate-500">Client non enregistré ?</span>
          <button
            type="button"
            onClick={onAddCustomer}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#EA580C] hover:text-[#C2410C] hover:underline cursor-pointer"
          >
            <UserPlus className="w-3 h-3" />
            Ajouter dans Clients
          </button>
        </div>
      )}
    </div>
  );
};

interface LpPageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

export const LpPageHeader: React.FC<LpPageHeaderProps> = ({ title, subtitle, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-300">
    <div className="min-w-0">
      <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">{title}</h1>
      {subtitle && <p className="text-xs sm:text-sm text-slate-600 mt-0.5 leading-relaxed">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);

export function LpSegmentedTabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: ReadonlyArray<{
    id: NoInfer<T>;
    label: string;
    count?: number;
    icon?: React.ComponentType<{ className?: string }>;
  }>;
  value: T;
  onChange: (next: NoInfer<T>) => void;
}) {
  return (
    <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-md bg-slate-100 border border-slate-300">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const active = value === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={`inline-flex items-center gap-1.5 rounded-[4px] px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer border ${
              active
                ? 'bg-[#13293D] text-white border-[#13293D] shadow-xs'
                : 'bg-transparent text-slate-700 border-transparent hover:bg-white hover:border-slate-300 hover:text-slate-900'
            }`}
          >
            {Icon && <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#FB923C]' : 'text-slate-500'}`} />}
            <span>{tab.label}</span>
            {typeof tab.count === 'number' && (
              <span
                className={`text-[11px] font-mono tabular-nums ${
                  active ? 'text-[#FDBA74] font-bold' : 'text-slate-500'
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export const LpBanner: React.FC<{
  tone: 'error' | 'success' | 'info' | 'warning' | 'offline';
  message: string;
  onClose?: () => void;
  action?: React.ReactNode;
}> = ({ tone, message, onClose, action }) => {
  const isConnectionIssue =
    tone === 'offline' ||
    (tone === 'error' && /connexion.*indisponible|hors ligne|réseau|momentanément indisponible/i.test(message || ''));

  const effectiveTone = isConnectionIssue ? 'offline' : tone;

  const styles =
    effectiveTone === 'offline'
      ? 'border-amber-300 bg-amber-50/90 text-amber-950'
      : effectiveTone === 'warning'
      ? 'border-amber-300 bg-amber-50 text-amber-950'
      : effectiveTone === 'error'
      ? 'border-rose-200 bg-rose-50/90 text-rose-900'
      : effectiveTone === 'success'
      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
      : 'border-orange-300 bg-orange-50 text-orange-950';

  return (
    <div className={`rounded-md border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs font-medium ${styles}`}>
      <div className="flex items-center gap-2 min-w-0">
        {effectiveTone === 'offline' ? (
          <WifiOff className="w-4 h-4 shrink-0 text-amber-700" />
        ) : effectiveTone === 'error' || effectiveTone === 'warning' ? (
          <AlertCircle className={`w-4 h-4 shrink-0 ${effectiveTone === 'warning' ? 'text-amber-600' : 'text-rose-600'}`} />
        ) : (
          <CheckCircle2 className={`w-4 h-4 shrink-0 ${effectiveTone === 'success' ? 'text-emerald-600' : 'text-[#EA580C]'}`} />
        )}
        <span className="leading-snug">{message}</span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {action}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md opacity-75 hover:opacity-100 transition-opacity cursor-pointer"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};

export const LpEmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="py-10 px-6 text-center flex flex-col items-center justify-center gap-2.5">
    <div className="w-10 h-10 rounded-md border border-slate-300 bg-slate-100 text-slate-500 flex items-center justify-center">
      {icon}
    </div>
    <div className="text-sm font-semibold text-slate-900">{title}</div>
    {description && <p className="text-xs text-slate-600 max-w-md leading-relaxed">{description}</p>}
    {action && <div className="mt-1.5">{action}</div>}
  </div>
);

export const LpChartTooltip: React.FC<{
  active?: boolean;
  payload?: any[];
  label?: string;
  formatValue?: (val: number, name: string) => string;
  labelMap?: Record<string, string>;
}> = ({ active, payload, label, formatValue, labelMap }) => {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="rounded-md bg-white border border-slate-300 shadow-[0_10px_28px_-6px_rgba(15,23,42,0.2)] px-3 py-2 text-xs min-w-[155px]">
      {label && <div className="font-semibold text-slate-900 mb-1.5 pb-1 border-b border-slate-200">{label}</div>}
      <div className="space-y-1">
        {payload.map((entry: any, idx: number) => {
          const rawName = String(entry.name || entry.dataKey || '');
          const displayName = labelMap?.[rawName] || rawName;
          const color = entry.color || entry.fill || '#EA580C';
          const numVal = Number(entry.value ?? 0);
          return (
            <div key={idx} className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5 text-slate-700">
                <span className="w-2 h-2 rounded-[2px] shrink-0" style={{ backgroundColor: color }} />
                <span>{displayName}</span>
              </span>
              <span className="font-bold text-slate-900 tabular-nums">
                {formatValue ? formatValue(numVal, rawName) : numVal.toLocaleString('fr-FR')}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
