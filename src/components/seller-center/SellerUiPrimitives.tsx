/**
 * Composants UI réutilisables du DKD Seller Center (Design System Graphite + Orange DKD)
 */
import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical, X } from 'lucide-react';

export interface OverflowAction {
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}

export const ActionOverflowMenu: React.FC<{
  actions: OverflowAction[];
  isDark: boolean;
  buttonLabel?: string;
  align?: 'right' | 'left';
}> = ({ actions, isDark, buttonLabel, align = 'right' }) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number } | null>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const computePosition = () => {
    if (!triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.visualViewport?.height || window.innerHeight;
    const menuW = Math.min(224, vw - 20);
    const estH = Math.min(340, actions.length * 40 + 18);

    const rawLeft = align === 'right' ? rect.right - menuW : rect.left;
    const left = Math.max(10, Math.min(rawLeft, vw - menuW - 10));

    let top = rect.bottom + 6;
    if (top + estH > vh - 12 && rect.top > estH + 14) {
      top = Math.max(12, rect.top - estH - 6);
    } else {
      top = Math.max(12, Math.min(top, vh - estH - 12));
    }
    setCoords({ top, left, width: menuW });
  };

  useEffect(() => {
    if (!open) return;
    computePosition();
    const onDoc = (e: MouseEvent | PointerEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onScrollOrResize = () => setOpen(false);
    document.addEventListener('pointerdown', onDoc);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      document.removeEventListener('pointerdown', onDoc);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open, actions.length, align]);

  return (
    <div className="relative inline-block" ref={triggerRef}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (!open) computePosition();
          setOpen((v) => !v);
        }}
        className={`inline-flex items-center justify-center gap-1 rounded-xl border transition-colors cursor-pointer ${
          buttonLabel ? 'px-2.5 py-1.5 text-xs font-bold' : 'p-2'
        } ${
          isDark
            ? 'bg-[#1a1f2e] hover:bg-[#23293d] border-[#283044] text-slate-200'
            : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700'
        }`}
        aria-label="Plus d'actions"
      >
        <MoreVertical className="w-4 h-4" />
        {buttonLabel && <span>{buttonLabel}</span>}
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              maxHeight: 'min(340px, calc(var(--sc-vv-h, 100dvh) - 24px))',
            }}
            className={`overflow-y-auto rounded-2xl border shadow-2xl py-1.5 z-[100060] animate-fadeIn ${
              isDark
                ? 'bg-[#141824] border-[#262d40] text-slate-100'
                : 'bg-white border-slate-200 text-slate-800'
            }`}
          >
            {actions.map((act, idx) => (
              <button
                key={idx}
                type="button"
                disabled={act.disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  act.onClick();
                }}
                className={`w-full px-3.5 py-2.5 text-left text-xs font-semibold flex items-center gap-2.5 transition-colors cursor-pointer disabled:opacity-40 ${
                  act.danger
                    ? 'text-rose-400 hover:bg-rose-500/10'
                    : isDark
                    ? 'text-slate-200 hover:bg-white/5'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {act.icon && <span className="shrink-0 opacity-85">{act.icon}</span>}
                <span className="truncate">{act.label}</span>
              </button>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
};

export const SellerCard: React.FC<{
  isDark: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({ isDark, className = '', children }) => (
  <div
    className={`rounded-2xl border transition-colors ${
      isDark
        ? 'bg-[#121621] border-[#1f2636] text-slate-100 shadow-[0_8px_28px_rgba(0,0,0,0.28)]'
        : 'bg-white border-slate-200/90 text-slate-900 shadow-xs'
    } ${className}`}
  >
    {children}
  </div>
);

export const SellerModal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  isDark: boolean;
  maxWidthClass?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, isDark, maxWidthClass = 'max-w-2xl', children }) => {
  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[100040] flex items-center justify-center p-2.5 sm:p-4 bg-black/70 backdrop-blur-xs"
      style={{
        paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
        paddingBottom: 'calc(0.75rem + var(--sc-kb-h, 0px))',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          maxHeight: 'calc(var(--sc-vv-h, 92dvh) - 1.5rem)',
        }}
        className={`w-full ${maxWidthClass} max-h-[92dvh] flex flex-col rounded-2xl sm:rounded-3xl border shadow-2xl overflow-hidden ${
          isDark
            ? 'bg-[#10141e] border-[#252d40] text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div
          className={`px-4 sm:px-6 py-3.5 border-b flex items-center justify-between gap-3 shrink-0 ${
            isDark ? 'border-[#1f2636] bg-[#0d1018]' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-black truncate">{title}</h3>
            {subtitle && (
              <p className={`text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`p-2 rounded-xl cursor-pointer transition-colors shrink-0 ${
              isDark ? 'bg-white/5 hover:bg-white/15 text-slate-300' : 'bg-slate-200/70 hover:bg-slate-200 text-slate-700'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div
          className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
};

export const EmptySellerState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  isDark: boolean;
}> = ({ icon, title, description, actionLabel, onAction, isDark }) => (
  <div
    className={`rounded-2xl border border-dashed p-8 text-center flex flex-col items-center justify-center gap-3 ${
      isDark ? 'border-[#252d40] bg-[#111520]/60' : 'border-slate-300 bg-slate-50/70'
    }`}
  >
    <div className="w-12 h-12 rounded-2xl bg-orange-500/15 border border-orange-500/30 text-orange-400 flex items-center justify-center">
      {icon}
    </div>
    <div>
      <div className="text-sm font-extrabold">{title}</div>
      <p className={`text-xs mt-1 max-w-md mx-auto ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
        {description}
      </p>
    </div>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-1 px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white font-bold text-xs shadow-md shadow-orange-500/25 cursor-pointer transition active:scale-95"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

export function sellerInputClass(isDark: boolean): string {
  return `w-full rounded-xl border px-3 py-2 text-xs font-medium outline-none transition ${
    isDark
      ? 'bg-[#0b0e16] border-[#252d40] text-slate-100 placeholder:text-slate-500 focus:border-orange-500'
      : 'bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-orange-500'
  }`;
}
