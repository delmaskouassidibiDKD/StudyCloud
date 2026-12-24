import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Lock, Star, Zap } from 'lucide-react';
import {
  POWER_LEVEL_OPTIONS,
  getPowerLevelLabel,
  type AiPowerLevel,
  type AppAiModelOption,
} from '../services/appAiModelsService';

export interface AiModelPowerSelectorProps {
  models: AppAiModelOption[];
  selectedModelId: string;
  powerLevel: AiPowerLevel;
  onSelectModel: (model: AppAiModelOption, nextPowerLevel: AiPowerLevel) => void;
  onSelectPowerLevel: (level: AiPowerLevel) => void;
  hasPurchasedCredits?: boolean;
  onRequirePaidCredits?: (model: AppAiModelOption) => void;
  disabled?: boolean;
  direction?: 'up' | 'down';
  align?: 'left' | 'right';
  compact?: boolean;
  theme?: 'dark' | 'adaptive';
  fallbackLabel?: string;
}

export const AiModelPowerSelector: React.FC<AiModelPowerSelectorProps> = ({
  models,
  selectedModelId,
  powerLevel,
  onSelectModel,
  onSelectPowerLevel,
  hasPurchasedCredits = true,
  onRequirePaidCredits,
  disabled = false,
  direction = 'up',
  align = 'left',
  compact = false,
  theme = 'dark',
  fallbackLabel = 'IA StudyCloud',
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [popoverPos, setPopoverPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
  } | null>(null);

  const activeModel =
    models.find((m) => m.model_id === selectedModelId || m.id === selectedModelId) ||
    models.find((m) => Number(m.is_default) === 1) ||
    models[0] ||
    null;

  const updatePopoverPosition = useCallback(() => {
    if (!triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(vw >= 640 ? 315 : 276, vw - 20);
    let left = align === 'right' ? rect.right - width : rect.left;
    if (left + width > vw - 10) left = vw - width - 10;
    if (left < 10) left = 10;

    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp =
      direction === 'up'
        ? spaceAbove >= 180 || spaceAbove >= spaceBelow
        : spaceBelow < 200 && spaceAbove > spaceBelow;

    if (openUp) {
      setPopoverPos({ bottom: Math.max(10, vh - rect.top + 8), left, width });
    } else {
      setPopoverPos({ top: Math.max(10, rect.bottom + 8), left, width });
    }
  }, [align, direction]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePopoverPosition();
  }, [open, updatePopoverPosition, models.length]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    const onViewportChange = () => updatePopoverPosition();
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, updatePopoverPosition]);

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
    }
  }, [disabled, open]);

  const activeLabel = activeModel?.nickname || activeModel?.name || fallbackLabel;
  const activeSupportsPower = Boolean(activeModel?.supports_power_levels);
  const activePowerText = activeSupportsPower ? getPowerLevelLabel(powerLevel) : '';
  const activeLocked = Boolean(activeModel?.paid_credits_only && !hasPurchasedCredits);

  const isAdaptive = theme === 'adaptive';

  const triggerClasses = isAdaptive
    ? 'bg-slate-100 dark:bg-slate-800/90 hover:bg-slate-200/80 dark:hover:bg-slate-700/90 text-slate-900 dark:text-slate-100 border border-slate-300/80 dark:border-slate-700/80'
    : 'bg-zinc-900/85 hover:bg-zinc-800/95 text-zinc-100 border border-zinc-700/70';

  const popoverClasses = isAdaptive
    ? 'bg-white dark:bg-[#141720] text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-700/80 shadow-xl'
    : 'bg-[#161820] text-zinc-100 border border-zinc-700/80 shadow-2xl';

  const handleModelRowClick = (model: AppAiModelOption) => {
    const isLocked = Boolean(model.paid_credits_only && !hasPurchasedCredits);
    if (isLocked) {
      setOpen(false);
      onRequirePaidCredits?.(model);
      return;
    }
    const isSame = activeModel && (activeModel.model_id === model.model_id || activeModel.id === model.id);
    const nextPower: AiPowerLevel = model.supports_power_levels
      ? isSame
        ? powerLevel
        : 'standard'
      : 'standard';
    onSelectModel(model, nextPower);
    if (!model.supports_power_levels) {
      setOpen(false);
    }
  };

  const handlePowerClick = (
    e: React.MouseEvent,
    model: AppAiModelOption,
    level: AiPowerLevel
  ) => {
    e.stopPropagation();
    const isLocked = Boolean(model.paid_credits_only && !hasPurchasedCredits);
    if (isLocked) {
      setOpen(false);
      onRequirePaidCredits?.(model);
      return;
    }
    const isSame = activeModel && (activeModel.model_id === model.model_id || activeModel.id === model.id);
    if (!isSame) {
      onSelectModel(model, level);
    } else {
      onSelectPowerLevel(level);
    }
    setOpen(false);
  };

  const popoverNode =
    open && popoverPos ? (
      <div
        ref={popoverRef}
        role="listbox"
        style={{
          position: 'fixed',
          top: popoverPos.top,
          bottom: popoverPos.bottom,
          left: popoverPos.left,
          width: popoverPos.width,
          zIndex: 99999,
        }}
        className={`rounded-xl p-1.5 ${popoverClasses}`}
      >
        <div
          className={`flex items-center justify-between px-2.5 py-1.5 text-[11px] font-semibold border-b mb-1 ${
            isAdaptive
              ? 'border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400'
              : 'border-zinc-800 text-zinc-400'
          }`}
        >
          <span>Modèle IA</span>
          <span className="tabular-nums opacity-75">
            {models.length} disponible{models.length > 1 ? 's' : ''}
          </span>
        </div>

        {models.length === 0 ? (
          <div className="px-3 py-4 text-center text-xs opacity-65">
            Aucun modèle configuré pour ce menu.
          </div>
        ) : (
          <div className="max-h-[340px] overflow-y-auto space-y-1 pr-0.5 custom-scrollbar">
            {models.map((model) => {
              const isSelected = Boolean(
                activeModel &&
                  (activeModel.model_id === model.model_id || activeModel.id === model.id)
              );
              const isLocked = Boolean(model.paid_credits_only && !hasPurchasedCredits);
              const isDefaultStarred = Number(model.is_default) === 1;
              const metaParts: string[] = [];
              if (isDefaultStarred) metaParts.push('Par défaut');
              metaParts.push(model.direct_file_mode ? 'Fichiers directs' : 'OCR auto');
              metaParts.push(model.paid_credits_only ? 'Crédits payants' : 'Gratuit & payant');

              return (
                <div
                  key={`${model.source}:${model.model_id}`}
                  className={`rounded-lg transition-colors ${
                    isSelected
                      ? isAdaptive
                        ? 'bg-slate-100 dark:bg-zinc-800/90'
                        : 'bg-zinc-800/90'
                      : isAdaptive
                        ? 'hover:bg-slate-50 dark:hover:bg-zinc-800/50'
                        : 'hover:bg-zinc-800/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleModelRowClick(model)}
                    className="w-full text-left px-2.5 py-2 flex items-start justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {isDefaultStarred && (
                          <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                        )}
                        <span
                          className={`text-xs font-bold truncate ${
                            isLocked ? 'opacity-65' : ''
                          }`}
                        >
                          {model.nickname || model.name}
                        </span>
                      </div>
                      <div
                        className={`text-[10.5px] mt-0.5 truncate ${
                          isAdaptive
                            ? 'text-slate-500 dark:text-zinc-400'
                            : 'text-zinc-400'
                        }`}
                      >
                        {metaParts.join(' · ')}
                      </div>
                    </div>
                    <div className="shrink-0 pt-0.5 flex items-center gap-1">
                      {isLocked ? (
                        <Lock className="w-3.5 h-3.5 text-amber-400" />
                      ) : isSelected ? (
                        <Check className="w-3.5 h-3.5 text-sky-400" />
                      ) : null}
                    </div>
                  </button>

                  {model.supports_power_levels && (
                    <div className="px-2.5 pb-2 pt-0.5">
                      <div
                        className={`grid grid-cols-3 gap-1 p-0.5 rounded-lg ${
                          isAdaptive
                            ? 'bg-slate-200/70 dark:bg-zinc-900/90'
                            : 'bg-zinc-900/90'
                        }`}
                      >
                        {POWER_LEVEL_OPTIONS.map((opt) => {
                          const isTierActive = isSelected && powerLevel === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={(e) => handlePowerClick(e, model, opt.id)}
                              className={`px-1.5 py-1 rounded-md text-[11px] font-semibold transition-all whitespace-nowrap cursor-pointer ${
                                isTierActive
                                  ? opt.id === 'ultra'
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : opt.id === 'puissant'
                                      ? 'bg-sky-500/20 text-sky-300'
                                      : isAdaptive
                                        ? 'bg-white dark:bg-zinc-700 text-slate-900 dark:text-white shadow-xs'
                                        : 'bg-zinc-700 text-white shadow-xs'
                                  : isAdaptive
                                    ? 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                                    : 'text-zinc-400 hover:text-zinc-200'
                              }`}
                              title={`${opt.label} (${opt.shortHint})`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    ) : null;

  return (
    <div ref={rootRef} className="relative inline-flex items-center shrink min-w-0 max-w-full">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (disabled) return;
          setOpen((v) => !v);
        }}
        className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-lg font-semibold transition-all duration-150 whitespace-nowrap shrink min-w-0 max-w-full cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none ${
          compact
            ? 'px-1.5 sm:px-2.5 py-1 text-[10.5px] sm:text-xs h-7 sm:h-8'
            : 'px-2.5 py-1.5 text-xs min-h-[34px]'
        } ${triggerClasses}`}
        title={
          activeSupportsPower
            ? `${activeLabel} · Niveau ${activePowerText} — cliquer pour changer de modèle ou de puissance`
            : `${activeLabel} — cliquer pour changer de modèle IA`
        }
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        {activeLocked ? (
          <Lock className="w-3 h-3 text-amber-400 shrink-0" />
        ) : activeSupportsPower && powerLevel !== 'standard' ? (
          <Zap
            className={`w-3 h-3 shrink-0 ${
              powerLevel === 'ultra' ? 'text-amber-400' : 'text-sky-400'
            }`}
          />
        ) : null}
        <span className="truncate max-w-[76px] xs:max-w-[96px] sm:max-w-[155px]">{activeLabel}</span>
        {activeSupportsPower && (
          <>
            <span className="opacity-45 shrink-0" aria-hidden="true">·</span>
            <span
              className={`font-bold shrink-0 text-[10px] sm:text-[11px] ${
                powerLevel === 'ultra'
                  ? 'text-amber-400'
                  : powerLevel === 'puissant'
                    ? 'text-sky-400'
                    : isAdaptive
                      ? 'text-slate-500 dark:text-zinc-400'
                      : 'text-zinc-400'
              }`}
            >
              {activePowerText}
            </span>
          </>
        )}
        <ChevronDown
          className={`w-3 h-3 sm:w-3.5 sm:h-3.5 opacity-70 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {popoverNode && typeof document !== 'undefined' ? createPortal(popoverNode, document.body) : null}
    </div>
  );
};

