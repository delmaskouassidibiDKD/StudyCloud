import React from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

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
  tone: 'error' | 'success' | 'info';
  message: string;
  onClose?: () => void;
  action?: React.ReactNode;
}> = ({ tone, message, onClose, action }) => {
  const styles =
    tone === 'error'
      ? 'border-red-300 bg-red-50 text-red-900'
      : tone === 'success'
      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
      : 'border-orange-300 bg-orange-50 text-orange-950';

  return (
    <div className={`rounded-md border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs font-medium ${styles}`}>
      <div className="flex items-center gap-2 min-w-0">
        {tone === 'error' ? (
          <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
        ) : (
          <CheckCircle2 className={`w-4 h-4 shrink-0 ${tone === 'success' ? 'text-emerald-600' : 'text-[#EA580C]'}`} />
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
