import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  RotateCw,
  ExternalLink,
  Search,
  ChevronDown,
  ZoomIn,
  ZoomOut,
  Wrench,
  Play,
  Loader2,
  CheckCircle2,
  ShieldCheck,
  Tablet,
  RotateCcw,
  Paintbrush,
  Sparkles,
  Palette,
  MousePointerClick,
  Check,
  X,
} from 'lucide-react';
import { BlueGlobeIcon, ComputerPhoneIcon, TvMonitorIcon } from './UserOriginalIcons';
import { STUDIO_DEVICES, StudioDeviceConfig } from './deviceConfigs';
import { StudioPlanStep } from './types';

export interface VisualDesignElementInfo {
  tagName: string;
  text: string;
  className: string;
  color: string;
  backgroundColor: string;
  fontSize: string;
  padding: string;
  borderRadius: string;
}

export interface VisualThemeTokens {
  primary: string;
  accent: string;
  bg: string;
  surface: string;
  ink: string;
  displayFont: string;
}

const DESIGN_FONT_CHOICES = [
  'Space Grotesk',
  'Plus Jakarta Sans',
  'Outfit',
  'Bricolage Grotesque',
  'Playfair Display',
  'Syne',
  'DM Sans',
];

function rgbToHexSafe(value: string, fallback = '#ffffff'): string {
  const v = String(value || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v;
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n) || 0)).toString(16).padStart(2, '0');
  const m = /rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i.exec(v);
  if (m) {
    return `#${toHex(Number(m[1]))}${toHex(Number(m[2]))}${toHex(Number(m[3]))}`;
  }
  const srgb = /color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/i.exec(v);
  if (srgb) {
    return `#${toHex(Number(srgb[1]) * 255)}${toHex(Number(srgb[2]) * 255)}${toHex(Number(srgb[3]) * 255)}`;
  }
  return fallback;
}

interface PreviewPaneProps {
  compiledHtml: string;
  livePreviewUrl?: string | null;
  livePreviewPort?: number | null;
  isStartingPreview?: boolean;
  isAgentBuilding?: boolean;
  agentBuildPhase?: string;
  agentBuildMessage?: string;
  agentPlanSteps?: StudioPlanStep[];
  onStartServer?: () => void;
  projectName: string;
  publishedUrl: string | null;
  isPublished: boolean;
  refreshNonce: number;
  onRefresh: () => void;
  recentErrors: string[];
  onFixErrorsWithAi: (errText: string) => void;
  themeTokens?: VisualThemeTokens;
  selectedDesignElement?: VisualDesignElementInfo | null;
  onClearSelectedElement?: () => void;
  onApplyThemeTokens?: (tokens: VisualThemeTokens) => void;
  onApplyElementEdit?: (edit: {
    original: VisualDesignElementInfo;
    newText?: string;
    color?: string;
    backgroundColor?: string;
    padding?: string;
    borderRadius?: string;
    instruction?: string;
  }) => void;
}

type ViewportMode = 'desktop' | 'tablet' | 'mobile';

export const PreviewPane: React.FC<PreviewPaneProps> = ({
  compiledHtml,
  livePreviewUrl = null,
  livePreviewPort: _livePreviewPort = null,
  isStartingPreview = false,
  isAgentBuilding = false,
  agentBuildPhase = '',
  agentBuildMessage = '',
  agentPlanSteps = [],
  onStartServer,
  projectName,
  publishedUrl,
  isPublished,
  refreshNonce,
  onRefresh,
  recentErrors,
  onFixErrorsWithAi,
  themeTokens,
  selectedDesignElement = null,
  onClearSelectedElement,
  onApplyThemeTokens,
  onApplyElementEdit,
}) => {
  const [viewportMode, setViewportMode] = useState<ViewportMode>('desktop');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('iphone-16-pro');
  const [isLandscape, setIsLandscape] = useState(false);
  const [deviceDropdownOpen, setDeviceDropdownOpen] = useState(false);
  const [deviceSearch, setDeviceSearch] = useState('');
  const [zoomPercent, setZoomPercent] = useState<number>(75);

  // Phase 9 — Mode Design Visuel (clic élément + éditeur de tokens CSS en direct)
  const [designMode, setDesignMode] = useState(false);
  const [designTab, setDesignTab] = useState<'element' | 'theme'>('theme');
  const [draftTokens, setDraftTokens] = useState<VisualThemeTokens>(
    themeTokens || {
      primary: '#2563EB',
      accent: '#0D9488',
      bg: '#09090B',
      surface: '#121216',
      ink: '#FAFAFA',
      displayFont: 'Space Grotesk',
    }
  );
  const [draftElText, setDraftElText] = useState('');
  const [draftElColor, setDraftElColor] = useState('#ffffff');
  const [draftElBg, setDraftElBg] = useState('#18181b');
  const [draftElPadding, setDraftElPadding] = useState('');
  const [draftElRadius, setDraftElRadius] = useState('');
  const [draftElPrompt, setDraftElPrompt] = useState('');
  const [elBgTouched, setElBgTouched] = useState(false);
  const [elColorTouched, setElColorTouched] = useState(false);
  const [dismissedErrorText, setDismissedErrorText] = useState<string>('');
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const deviceMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (deviceMenuRef.current && !deviceMenuRef.current.contains(e.target as Node)) {
        setDeviceDropdownOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDeviceDropdownOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    if (themeTokens) setDraftTokens(themeTokens);
  }, [themeTokens]);

  useEffect(() => {
    if (selectedDesignElement) {
      setDesignTab('element');
      setDraftElText(selectedDesignElement.text || '');
      setDraftElColor(rgbToHexSafe(selectedDesignElement.color, '#ffffff'));
      setDraftElBg(rgbToHexSafe(selectedDesignElement.backgroundColor, '#18181b'));
      setDraftElPadding(selectedDesignElement.padding || '');
      setDraftElRadius(selectedDesignElement.borderRadius || '');
      setDraftElPrompt('');
      setElBgTouched(false);
      setElColorTouched(false);
    }
  }, [selectedDesignElement]);

  const postToPreview = (msg: Record<string, unknown>) => {
    try {
      iframeRef.current?.contentWindow?.postMessage(msg, '*');
    } catch {}
  };

  useEffect(() => {
    postToPreview({ type: 'DKD_DESIGN_MODE_SET', enabled: designMode });
    if (!designMode) onClearSelectedElement?.();
  }, [designMode]);

  const deriveContrastingTokens = (base: VisualThemeTokens) => {
    const lum = (hex: string) => {
      const c = String(hex || '').replace(/^#/, '');
      const full = c.length === 3 ? c.split('').map((x) => x + x).join('') : c;
      if (!/^[0-9a-f]{6}$/i.test(full)) return 0.5;
      const toLin = (v: number) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
      return (
        0.2126 * toLin(parseInt(full.slice(0, 2), 16) / 255) +
        0.7152 * toLin(parseInt(full.slice(2, 4), 16) / 255) +
        0.0722 * toLin(parseInt(full.slice(4, 6), 16) / 255)
      );
    };
    const isDarkBg = lum(base.bg) < 0.28;
    return {
      ...base,
      // Seuil WCAG AA cohérent avec goldenTemplate.ts & DkdReplitStudio.tsx (0.22)
      primaryFg: lum(base.primary) > 0.22 ? '#09090B' : '#FFFFFF',
      accentFg: lum(base.accent) > 0.22 ? '#09090B' : '#FFFFFF',
      muted: isDarkBg ? '#A1A1AA' : '#475569',
      border: isDarkBg ? '#27272A' : '#E2E8F0',
    };
  };

  const handleThemeDraftChange = (patch: Partial<VisualThemeTokens>) => {
    const next = { ...draftTokens, ...patch };
    setDraftTokens(next);
    postToPreview({ type: 'DKD_DESIGN_THEME_TOKENS', tokens: deriveContrastingTokens(next) });
  };

  const handleElementLivePatch = (patch: Record<string, string>) => {
    postToPreview({ type: 'DKD_DESIGN_LIVE_STYLE', ...patch });
  };

  const selectedDevice: StudioDeviceConfig = useMemo(() => {
    if (viewportMode === 'tablet') {
      return STUDIO_DEVICES.find((d) => d.id === 'ipad-air') || STUDIO_DEVICES[0];
    }
    return STUDIO_DEVICES.find((d) => d.id === selectedDeviceId) || STUDIO_DEVICES[0];
  }, [viewportMode, selectedDeviceId]);

  const filteredDevices = useMemo(() => {
    const q = deviceSearch.trim().toLowerCase();
    const list = STUDIO_DEVICES.filter((d) => d.brand !== 'Tablette');
    if (!q) return list;
    return list.filter(
      (d) => d.label.toLowerCase().includes(q) || d.brand.toLowerCase().includes(q)
    );
  }, [deviceSearch]);

  const effectiveLiveUrl = useMemo(() => {
    if (!livePreviewUrl) return null;
    const sep = livePreviewUrl.includes('?') ? '&' : '?';
    return `${livePreviewUrl}${sep}_r=${refreshNonce}`;
  }, [livePreviewUrl, refreshNonce]);

  const frameWidth = isLandscape ? selectedDevice.height : selectedDevice.width;
  const frameHeight = isLandscape ? selectedDevice.width : selectedDevice.height;
  const externalPreviewHref = (isPublished && publishedUrl) || livePreviewUrl || null;

  const displaySlug =
    (projectName || 'mon-projet')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'mon-projet';

  const iframeProps = effectiveLiveUrl
    ? { src: effectiveLiveUrl }
    : { srcDoc: compiledHtml };

  return (
    <div className="flex flex-col h-full w-full min-h-0 bg-[#121212] text-neutral-100 relative">
      {/* Barre supérieure fidèle avec BlueGlobeIcon, TvMonitorIcon, ComputerPhoneIcon */}
      <div className="px-3 py-2 border-b border-neutral-800 bg-[#161618] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 bg-[#1e1e22] p-0.5 rounded-lg border border-[#2d2d35]">
          <button
            type="button"
            onClick={() => {
              setViewportMode('desktop');
              setDeviceDropdownOpen(false);
            }}
            className={`p-1.5 rounded-md cursor-pointer transition-colors ${
              viewportMode === 'desktop'
                ? 'bg-neutral-700 text-white'
                : 'text-neutral-400 hover:text-white'
            }`}
            title="Vue Bureau"
          >
            <TvMonitorIcon className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setViewportMode('tablet');
              setDeviceDropdownOpen(false);
              setZoomPercent(65);
            }}
            className={`p-1.5 rounded-md cursor-pointer transition-colors ${
              viewportMode === 'tablet'
                ? 'bg-neutral-700 text-white'
                : 'text-neutral-400 hover:text-white'
            }`}
            title="Vue Tablette"
          >
            <Tablet className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setViewportMode('mobile');
              setZoomPercent(75);
            }}
            className={`p-1.5 rounded-md cursor-pointer transition-colors ${
              viewportMode === 'mobile'
                ? 'bg-neutral-700 text-white'
                : 'text-neutral-400 hover:text-white'
            }`}
            title="Émulateur Mobile"
          >
            <ComputerPhoneIcon className="w-4 h-4" />
          </button>
        </div>

        <div
          className="flex-1 min-w-0 flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#1e1e22] border border-[#2d2d35] text-[11px] text-neutral-300 truncate"
          title={effectiveLiveUrl ? 'Aperçu privé en direct isolé pour votre compte' : 'Prévisualisation instantanée'}
        >
          {effectiveLiveUrl ? (
            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" title="Serveur privé en direct" />
          ) : (
            <BlueGlobeIcon className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="truncate font-mono">
            {isPublished && publishedUrl
              ? publishedUrl.replace(/^https?:\/\//, '')
              : effectiveLiveUrl
                ? `aperçu-privé · ${displaySlug}`
                : `aperçu-local · ${displaySlug}`}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onStartServer && !effectiveLiveUrl && (
            <button
              type="button"
              onClick={onStartServer}
              disabled={isStartingPreview}
              className="px-2 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              title="Démarrer le serveur Linux"
            >
              {isStartingPreview ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Play className="w-3 h-3 fill-current" />
              )}
              <span className="hidden sm:inline">Démarrer</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setDesignMode((d) => !d)}
            className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
              designMode
                ? 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                : 'bg-[#1e1e22] hover:bg-[#27272c] border-[#2d2d35] text-neutral-300 hover:text-white'
            }`}
            title="Mode Design Visuel : cliquez sur un élément ou ajustez le thème en direct"
          >
            <Paintbrush className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Design</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="p-1.5 rounded-lg bg-[#1e1e22] hover:bg-[#27272c] border border-[#2d2d35] text-neutral-300 hover:text-white cursor-pointer"
            title="Recharger"
          >
            <RotateCw className={`w-3.5 h-3.5 ${isStartingPreview ? 'animate-spin text-sky-400' : ''}`} />
          </button>
          {externalPreviewHref && (
            <a
              href={externalPreviewHref}
              target="_blank"
              rel="noopener noreferrer"
              className="p-1.5 rounded-lg bg-[#1e1e22] hover:bg-[#27272c] border border-[#2d2d35] text-neutral-300 hover:text-white cursor-pointer inline-flex items-center justify-center"
              title="Ouvrir dans un nouvel onglet"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* Sélecteur d'appareil & orientation (en mode mobile ou tablette) */}
      {viewportMode !== 'desktop' && (
        <div className="px-3 py-1.5 border-b border-neutral-800 bg-[#141416] flex items-center justify-between gap-2 text-xs shrink-0 relative">
          <div className="relative flex items-center gap-1.5" ref={deviceMenuRef}>
            {viewportMode === 'mobile' ? (
              <button
                type="button"
                onClick={() => setDeviceDropdownOpen((o) => !o)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1e1e22] border border-[#2d2d35] text-neutral-200 text-[11px] font-medium cursor-pointer"
              >
                <span>{selectedDevice.label}</span>
                <span className="text-neutral-500">
                  ({frameWidth}×{frameHeight})
                </span>
                <ChevronDown className="w-3 h-3 text-neutral-400" />
              </button>
            ) : (
              <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1e1e22] border border-[#2d2d35] text-neutral-200 text-[11px] font-medium">
                <span>{selectedDevice.label}</span>
                <span className="text-neutral-500">
                  ({frameWidth}×{frameHeight})
                </span>
              </span>
            )}
            <button
              type="button"
              onClick={() => setIsLandscape((l) => !l)}
              className={`px-2 py-1 rounded-lg border text-[11px] flex items-center gap-1 cursor-pointer transition-colors ${
                isLandscape
                  ? 'bg-neutral-700 border-neutral-600 text-white'
                  : 'bg-[#1e1e22] border-[#2d2d35] text-neutral-400 hover:text-white'
              }`}
              title="Basculer Portrait / Paysage"
            >
              <RotateCcw className="w-3 h-3" />
              <span className="hidden sm:inline">{isLandscape ? 'Paysage' : 'Portrait'}</span>
            </button>

            {deviceDropdownOpen && (
              <div className="absolute left-0 top-full mt-1 w-64 rounded-xl bg-[#18181b] border border-neutral-700 shadow-2xl z-40 p-2">
                <div className="relative mb-2">
                  <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={deviceSearch}
                    onChange={(e) => setDeviceSearch(e.target.value)}
                    placeholder="iPhone, Samsung, Pixel, Tecno..."
                    className="w-full rounded-lg bg-[#121214] border border-neutral-700 pl-8 pr-2 py-1 text-xs text-white focus:outline-none"
                  />
                </div>
                <div className="max-h-56 overflow-y-auto space-y-0.5">
                  {filteredDevices.map((dev) => (
                    <button
                      key={dev.id}
                      type="button"
                      onClick={() => {
                        setSelectedDeviceId(dev.id);
                        setDeviceDropdownOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-left text-xs cursor-pointer ${
                        dev.id === selectedDeviceId
                          ? 'bg-neutral-800 text-white font-semibold'
                          : 'text-neutral-300 hover:bg-neutral-800/60'
                      }`}
                    >
                      <span className="truncate">{dev.label}</span>
                      <span className="text-[10px] text-neutral-500">
                        {dev.width}×{dev.height}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setZoomPercent((z) => Math.max(45, z - 10))}
              className="p-1 rounded hover:bg-neutral-800 text-neutral-400 cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] font-mono text-neutral-400 w-9 text-center">{zoomPercent}%</span>
            <button
              type="button"
              onClick={() => setZoomPercent((z) => Math.min(110, z + 10))}
              className="p-1 rounded hover:bg-neutral-800 text-neutral-400 cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Zone de rendu Iframe + Inspecteur Mode Design Visuel */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden relative bg-[#0d0d0f]">
      <div className="flex-1 min-h-0 min-w-0 overflow-auto relative flex items-center justify-center bg-[#0d0d0f]">
        {isAgentBuilding && !effectiveLiveUrl ? (
          <div className="w-full h-full flex items-center justify-center p-6 bg-[#0d0d0f]">
            <div className="max-w-md w-full rounded-2xl border border-neutral-800 bg-[#141418] p-6 shadow-2xl space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-500/10 border border-sky-500/25 flex items-center justify-center shrink-0">
                  <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">
                    Construction et vérification en cours
                  </p>
                  <p className="text-xs text-neutral-400 truncate mt-0.5">
                    {agentBuildMessage || 'L’aperçu s’affichera automatiquement dès que tous les tests seront validés.'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-1.5 text-[10px] font-medium">
                {[
                  { key: 'design', label: 'Architecture', active: ['booting', 'planning', 'installing'].includes(agentBuildPhase) },
                  { key: 'code', label: 'Code', active: agentBuildPhase === 'coding' },
                  { key: 'build', label: 'Compilation', active: agentBuildPhase === 'building' },
                  { key: 'qa', label: 'Vérification', active: ['preview', 'qa', 'fixing'].includes(agentBuildPhase) },
                ].map((stage, idx) => {
                  const order = ['booting', 'planning', 'installing', 'coding', 'building', 'preview', 'qa', 'fixing', 'done'];
                  const curIdx = order.indexOf(agentBuildPhase);
                  const stageThreshold = [0, 3, 4, 5][idx];
                  const isPassed = curIdx > stageThreshold && !stage.active;
                  return (
                    <div
                      key={stage.key}
                      className={`px-2 py-1.5 rounded-lg border text-center truncate transition-colors ${
                        stage.active
                          ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                          : isPassed
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                            : 'bg-[#1a1a1f] border-neutral-800 text-neutral-500'
                      }`}
                    >
                      {stage.label}
                    </div>
                  );
                })}
              </div>

              {agentPlanSteps.length > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-neutral-800/80">
                  {agentPlanSteps.slice(0, 5).map((step) => (
                    <div key={step.id} className="flex items-start gap-2 text-[11px]">
                      {step.status === 'done' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      ) : step.status === 'in_progress' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0 mt-0.5" />
                      ) : (
                        <span className="w-3.5 h-3.5 rounded-full border border-neutral-700 shrink-0 mt-0.5" />
                      )}
                      <span
                        className={
                          step.status === 'done'
                            ? 'text-neutral-400 line-through decoration-neutral-600'
                            : step.status === 'in_progress'
                              ? 'text-neutral-100 font-medium'
                              : 'text-neutral-500'
                        }
                      >
                        {step.label}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2 text-[11px] text-neutral-400 bg-[#18181d] border border-neutral-800/80 rounded-xl px-3 py-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  Contrôle qualité automatique actif : l&apos;application ne s&apos;affiche qu&apos;une fois compilée et vérifiée sans erreur.
                </span>
              </div>
            </div>
          </div>
        ) : isStartingPreview ? (
          <div className="flex flex-col items-center justify-center gap-3 text-neutral-300 p-6 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
            <p className="text-xs font-medium">Démarrage du serveur de développement Linux…</p>
          </div>
        ) : (
          <div
            className={
              viewportMode === 'desktop'
                ? 'w-full h-full flex items-stretch justify-stretch'
                : 'p-4 flex items-center justify-center min-h-full'
            }
          >
            <div
              style={
                viewportMode === 'desktop'
                  ? undefined
                  : {
                      width: `${Math.round((frameWidth * zoomPercent) / 100)}px`,
                      height: `${Math.round((frameHeight * zoomPercent) / 100)}px`,
                      borderRadius: `${Math.round((selectedDevice.radius * zoomPercent) / 100)}px`,
                    }
              }
              className={
                viewportMode === 'desktop'
                  ? 'w-full h-full overflow-hidden bg-[#0d0d0f]'
                  : 'relative bg-neutral-950 border-[8px] border-[#1f1f23] shadow-2xl overflow-hidden shrink-0'
              }
            >
              <iframe
                ref={iframeRef}
                onLoad={() => {
                  if (designMode) postToPreview({ type: 'DKD_DESIGN_MODE_SET', enabled: true });
                }}
                key={`${refreshNonce}-${effectiveLiveUrl || 'srcdoc'}`}
                {...iframeProps}
                title={viewportMode === 'desktop' ? 'Aperçu en direct' : selectedDevice.label}
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
                style={
                  viewportMode === 'desktop'
                    ? undefined
                    : {
                        width: `${frameWidth}px`,
                        height: `${frameHeight}px`,
                        transform: `scale(${zoomPercent / 100})`,
                        transformOrigin: 'top left',
                      }
                }
                className={viewportMode === 'desktop' ? 'w-full h-full border-0 bg-[#0d0d0f]' : 'border-0 bg-[#0d0d0f]'}
              />
            </div>
          </div>
        )}

        {isAgentBuilding && effectiveLiveUrl && (
          <div className="absolute top-3 right-3 z-30 flex items-center gap-2 rounded-full bg-[#141418]/95 border border-sky-500/35 px-3 py-1.5 shadow-xl text-[11px] text-sky-200">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
            <span>Mise à jour et vérification en cours…</span>
          </div>
        )}

        {!isAgentBuilding && recentErrors.length > 0 && recentErrors[recentErrors.length - 1] !== dismissedErrorText && (
          <div className="absolute bottom-3 left-3 right-3 z-30 flex justify-center pointer-events-none">
            <div className="pointer-events-auto flex items-center gap-2.5 rounded-xl bg-[#1a1a1e] border border-rose-500/40 px-3.5 py-2 shadow-2xl max-w-md w-full">
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-semibold text-rose-400">Erreur détectée</p>
                <p className="text-[11px] text-neutral-300 truncate font-mono">
                  {recentErrors[recentErrors.length - 1]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onFixErrorsWithAi(recentErrors.slice(-3).join('\n'))}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white text-neutral-900 hover:bg-neutral-200 text-[11px] font-bold shrink-0 cursor-pointer"
              >
                <Wrench className="w-3 h-3" />
                Corriger
              </button>
              <button
                type="button"
                onClick={() => setDismissedErrorText(recentErrors[recentErrors.length - 1] || '')}
                aria-label="Fermer l'alerte d'erreur"
                title="Fermer"
                className="p-1 rounded-md text-neutral-400 hover:text-white hover:bg-neutral-800 shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Inspecteur Mode Design Visuel (façon Lovable / v0) */}
      {designMode && (
        <aside className="w-full md:w-64 max-h-[46%] md:max-h-none border-t md:border-t-0 md:border-l border-neutral-800 bg-[#141418] flex flex-col shrink-0 overflow-hidden">
          <div className="px-3 py-2 border-b border-neutral-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setDesignTab('theme')}
                className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
                  designTab === 'theme' ? 'bg-sky-500/20 text-sky-300' : 'text-neutral-400 hover:text-white'
                }`}
              >
                <Palette className="w-3 h-3" />
                Thème
              </button>
              <button
                type="button"
                onClick={() => setDesignTab('element')}
                className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
                  designTab === 'element' ? 'bg-sky-500/20 text-sky-300' : 'text-neutral-400 hover:text-white'
                }`}
              >
                <MousePointerClick className="w-3 h-3" />
                Élément
              </button>
            </div>
            <button
              type="button"
              onClick={() => setDesignMode(false)}
              className="p-1 rounded text-neutral-400 hover:text-white cursor-pointer"
              title="Fermer le mode Design"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
            {designTab === 'theme' ? (
              <>
                <p className="text-[11px] text-neutral-400 leading-relaxed">
                  Ajustez les tokens du thème en direct puis enregistrez dans <code className="text-sky-300">src/index.css</code> (0 crédit IA).
                </p>
                {[
                  { key: 'primary' as const, label: 'Couleur principale' },
                  { key: 'accent' as const, label: 'Couleur accent' },
                  { key: 'bg' as const, label: 'Fond principal' },
                  { key: 'surface' as const, label: 'Surface cartes' },
                  { key: 'ink' as const, label: 'Texte principal' },
                ].map((item) => (
                  <label key={item.key} className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-neutral-300">{item.label}</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-mono text-neutral-500">{draftTokens[item.key]}</span>
                      <input
                        type="color"
                        value={/^#[0-9a-f]{6}$/i.test(draftTokens[item.key]) ? draftTokens[item.key] : '#2563eb'}
                        onChange={(e) => handleThemeDraftChange({ [item.key]: e.target.value })}
                        className="w-6 h-6 rounded border border-neutral-700 bg-transparent cursor-pointer"
                      />
                    </div>
                  </label>
                ))}

                <div className="space-y-1">
                  <span className="text-[11px] text-neutral-300 block">Police des titres</span>
                  <select
                    value={draftTokens.displayFont}
                    onChange={(e) => handleThemeDraftChange({ displayFont: e.target.value })}
                    className="w-full rounded-lg bg-[#1d1d23] border border-neutral-700 px-2.5 py-1.5 text-xs text-white focus:outline-none"
                  >
                    {DESIGN_FONT_CHOICES.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => onApplyThemeTokens?.(draftTokens)}
                  className="w-full py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Appliquer dans le code
                </button>
              </>
            ) : !selectedDesignElement ? (
              <div className="py-6 text-center space-y-2 text-neutral-400">
                <MousePointerClick className="w-6 h-6 mx-auto text-sky-400" />
                <p className="text-xs font-medium text-neutral-200">Sélectionnez un élément</p>
                <p className="text-[11px] leading-relaxed">
                  Cliquez directement sur un titre, un bouton ou une carte dans l&apos;aperçu pour modifier son texte ou son style.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between bg-[#1b1b21] border border-neutral-800 rounded-lg px-2.5 py-1.5">
                  <span className="font-mono text-[11px] text-sky-300">&lt;{selectedDesignElement.tagName}&gt;</span>
                  <button
                    type="button"
                    onClick={() => onClearSelectedElement?.()}
                    className="text-[10px] text-neutral-400 hover:text-white cursor-pointer"
                  >
                    Désélectionner
                  </button>
                </div>

                {selectedDesignElement.text && (
                  <div className="space-y-1">
                    <span className="text-[11px] text-neutral-300 block">Texte</span>
                    <textarea
                      rows={2}
                      value={draftElText}
                      onChange={(e) => {
                        setDraftElText(e.target.value);
                        handleElementLivePatch({ text: e.target.value });
                      }}
                      className="w-full rounded-lg bg-[#1d1d23] border border-neutral-700 p-2 text-xs text-white focus:outline-none resize-none"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] text-neutral-400 block">Couleur texte</span>
                    <input
                      type="color"
                      value={draftElColor}
                      onChange={(e) => {
                        setDraftElColor(e.target.value);
                        setElColorTouched(true);
                        handleElementLivePatch({ color: e.target.value });
                      }}
                      className="w-full h-7 rounded border border-neutral-700 bg-transparent cursor-pointer"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-neutral-400 block">Couleur fond</span>
                    <input
                      type="color"
                      value={draftElBg}
                      onChange={(e) => {
                        setDraftElBg(e.target.value);
                        setElBgTouched(true);
                        handleElementLivePatch({ backgroundColor: e.target.value });
                      }}
                      className="w-full h-7 rounded border border-neutral-700 bg-transparent cursor-pointer"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] text-neutral-400 block">Padding</span>
                    <input
                      value={draftElPadding}
                      onChange={(e) => {
                        setDraftElPadding(e.target.value);
                        handleElementLivePatch({ padding: e.target.value });
                      }}
                      placeholder="12px 20px"
                      className="w-full rounded-lg bg-[#1d1d23] border border-neutral-700 px-2 py-1 text-[11px] text-white font-mono focus:outline-none"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-neutral-400 block">Arrondi</span>
                    <input
                      value={draftElRadius}
                      onChange={(e) => {
                        setDraftElRadius(e.target.value);
                        handleElementLivePatch({ borderRadius: e.target.value });
                      }}
                      placeholder="12px"
                      className="w-full rounded-lg bg-[#1d1d23] border border-neutral-700 px-2 py-1 text-[11px] text-white font-mono focus:outline-none"
                    />
                  </label>
                </div>

                <div className="space-y-1">
                  <span className="text-[10px] text-neutral-400 block">Instruction rapide (optionnel)</span>
                  <input
                    value={draftElPrompt}
                    onChange={(e) => setDraftElPrompt(e.target.value)}
                    placeholder="Ex: Ajoute un effet glassmorphism..."
                    className="w-full rounded-lg bg-[#1d1d23] border border-neutral-700 px-2.5 py-1.5 text-[11px] text-white focus:outline-none"
                  />
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onApplyElementEdit?.({
                      original: selectedDesignElement,
                      newText: draftElText !== selectedDesignElement.text ? draftElText : undefined,
                      color: elColorTouched ? draftElColor : undefined,
                      backgroundColor: elBgTouched ? draftElBg : undefined,
                      padding: draftElPadding !== selectedDesignElement.padding ? draftElPadding : undefined,
                      borderRadius: draftElRadius !== selectedDesignElement.borderRadius ? draftElRadius : undefined,
                      instruction: draftElPrompt.trim() || undefined,
                    })
                  }
                  className="w-full py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Appliquer dans le code
                </button>
              </>
            )}
          </div>
        </aside>
      )}
      </div>
    </div>
  );
};
