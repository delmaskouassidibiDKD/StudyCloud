import React, { useMemo, useState } from 'react';
import {
  Monitor,
  Smartphone,
  Tablet,
  RotateCw,
  ExternalLink,
  Search,
  ChevronDown,
  Sparkles,
  Globe,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { STUDIO_DEVICES, StudioDeviceConfig } from './deviceConfigs';

interface PreviewPaneProps {
  compiledHtml: string;
  projectName: string;
  publishedUrl: string | null;
  isPublished: boolean;
  refreshNonce: number;
  onRefresh: () => void;
  recentErrors: string[];
  onFixErrorsWithAi: (errText: string) => void;
}

type ViewportMode = 'desktop' | 'tablet' | 'mobile';

export const PreviewPane: React.FC<PreviewPaneProps> = ({
  compiledHtml,
  projectName,
  publishedUrl,
  isPublished,
  refreshNonce,
  onRefresh,
  recentErrors,
  onFixErrorsWithAi,
}) => {
  const [viewportMode, setViewportMode] = useState<ViewportMode>('desktop');
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('iphone-16-pro');
  const [deviceDropdownOpen, setDeviceDropdownOpen] = useState(false);
  const [deviceSearch, setDeviceSearch] = useState('');
  const [zoomPercent, setZoomPercent] = useState<number>(80);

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

  const handleOpenInNewTab = () => {
    if (isPublished && publishedUrl) {
      window.open(publishedUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    const blob = new Blob([compiledHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank', 'noopener,noreferrer');
    setTimeout(() => URL.revokeObjectURL(url), 15_000);
  };

  const displaySlug = (projectName || 'mon-projet')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'mon-projet';

  return (
    <div className="flex flex-col h-full w-full min-h-0 bg-[#0b0d13] text-neutral-100 relative">
      {/* Barre de navigation Preview */}
      <div className="px-2.5 py-2 border-b border-white/10 bg-[#141720] flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* Sélecteur Bureau / Tablette / Smartphone */}
        <div className="flex items-center gap-1 bg-[#0d0f15] p-0.5 rounded-lg border border-white/10">
          <button
            type="button"
            onClick={() => { setViewportMode('desktop'); setDeviceDropdownOpen(false); }}
            className={`p-1.5 rounded-md cursor-pointer transition-colors ${
              viewportMode === 'desktop' ? 'bg-orange-500 text-white' : 'text-neutral-400 hover:text-white'
            }`}
            title="Aperçu Ordinateur"
          >
            <Monitor className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => { setViewportMode('tablet'); setDeviceDropdownOpen(false); }}
            className={`p-1.5 rounded-md cursor-pointer transition-colors ${
              viewportMode === 'tablet' ? 'bg-orange-500 text-white' : 'text-neutral-400 hover:text-white'
            }`}
            title="Aperçu Tablette"
          >
            <Tablet className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setViewportMode('mobile')}
            className={`p-1.5 rounded-md cursor-pointer transition-colors ${
              viewportMode === 'mobile' ? 'bg-orange-500 text-white' : 'text-neutral-400 hover:text-white'
            }`}
            title="Émulateur Smartphones"
          >
            <Smartphone className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Barre URL / État live */}
        <div className="flex-1 min-w-[140px] flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#0d0f15] border border-white/10 text-[11px] text-neutral-300 truncate">
          <Globe className={`w-3.5 h-3.5 shrink-0 ${isPublished ? 'text-emerald-400' : 'text-sky-400'}`} />
          <span className="truncate font-mono">
            {isPublished && publishedUrl ? publishedUrl.replace(/^https?:\/\//, '') : `dkd.studio/${displaySlug}`}
          </span>
        </div>

        {/* Boutons Refresh & Nouvel onglet */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            title="Recharger l'aperçu"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleOpenInNewTab}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            title="Ouvrir dans un nouvel onglet"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Sous-barre sélecteur d'appareil (en mode mobile/tablette) */}
      {viewportMode !== 'desktop' && (
        <div className="px-3 py-1.5 border-b border-white/5 bg-[#10131b] flex items-center justify-between gap-2 text-xs shrink-0 relative">
          {viewportMode === 'mobile' ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setDeviceDropdownOpen((o) => !o)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-200 text-[11px] font-medium cursor-pointer"
              >
                <Smartphone className="w-3 h-3 text-orange-400" />
                <span>{selectedDevice.label}</span>
                <span className="text-neutral-500">({selectedDevice.width}×{selectedDevice.height})</span>
                <ChevronDown className="w-3 h-3 text-neutral-400" />
              </button>

              {deviceDropdownOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-64 rounded-xl bg-[#181b25] border border-white/15 shadow-2xl z-40 p-2">
                  <div className="relative mb-2">
                    <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      value={deviceSearch}
                      onChange={(e) => setDeviceSearch(e.target.value)}
                      placeholder="iPhone, Samsung, Pixel, Tecno..."
                      className="w-full rounded-lg bg-[#0d0f15] border border-white/10 pl-8 pr-2 py-1.5 text-xs text-white focus:outline-none focus:border-orange-500"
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
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left text-xs cursor-pointer transition-colors ${
                          dev.id === selectedDeviceId
                            ? 'bg-orange-500/20 text-orange-300 font-semibold'
                            : 'text-neutral-300 hover:bg-white/5'
                        }`}
                      >
                        <span className="truncate">{dev.label}</span>
                        <span className="text-[10px] text-neutral-500">{dev.width}×{dev.height}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <span className="text-[11px] text-neutral-400">
              iPad Air ({selectedDevice.width}×{selectedDevice.height})
            </span>
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setZoomPercent((z) => Math.max(45, z - 10))}
              className="p-1 rounded hover:bg-white/10 text-neutral-400 hover:text-white cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] font-mono text-neutral-400 w-9 text-center">{zoomPercent}%</span>
            <button
              type="button"
              onClick={() => setZoomPercent((z) => Math.min(110, z + 10))}
              className="p-1 rounded hover:bg-white/10 text-neutral-400 hover:text-white cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Zone de rendu Iframe Sandboxée (origine opaque -> 100 % isolée de StudyCloud) */}
      <div className="flex-1 min-h-0 overflow-auto relative flex items-center justify-center bg-[#090b10]">
        {viewportMode === 'desktop' ? (
          <iframe
            key={refreshNonce}
            srcDoc={compiledHtml}
            title="Aperçu DKD Studio"
            sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads"
            className="w-full h-full border-0 bg-white"
          />
        ) : (
          <div className="p-4 flex items-center justify-center min-h-full">
            <div
              style={{
                width: `${Math.round((selectedDevice.width * zoomPercent) / 100)}px`,
                height: `${Math.round((selectedDevice.height * zoomPercent) / 100)}px`,
                borderRadius: `${Math.round((selectedDevice.radius * zoomPercent) / 100)}px`,
              }}
              className="relative bg-neutral-950 border-[6px] border-neutral-800 shadow-[0_24px_80px_rgba(0,0,0,0.7)] overflow-hidden ring-1 ring-white/15 shrink-0"
            >
              {selectedDevice.notch === 'dynamic-island' && (
                <div className="absolute top-2 left-1/2 -translate-x-1/2 w-20 h-4 rounded-full bg-black z-20 pointer-events-none" />
              )}
              {selectedDevice.notch === 'punch' && (
                <div className="absolute top-2 left-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-black z-20 pointer-events-none" />
              )}
              <iframe
                key={refreshNonce}
                srcDoc={compiledHtml}
                title={`Aperçu ${selectedDevice.label}`}
                sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads"
                style={{
                  width: `${selectedDevice.width}px`,
                  height: `${selectedDevice.height}px`,
                  transform: `scale(${zoomPercent / 100})`,
                  transformOrigin: 'top left',
                }}
                className="border-0 bg-white"
              />
            </div>
          </div>
        )}

        {/* Bouton flottant Auto-Fix si erreur détectée dans la preview */}
        {recentErrors.length > 0 && (
          <div className="absolute bottom-3 left-3 right-3 z-30 flex justify-center pointer-events-none">
            <div className="pointer-events-auto flex items-center gap-2.5 rounded-xl bg-[#181219]/95 border border-rose-500/40 px-3.5 py-2 shadow-2xl backdrop-blur-md max-w-md w-full">
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-bold text-rose-300">Erreur détectée dans l'aperçu</p>
                <p className="text-[11px] text-neutral-300 truncate">{recentErrors[recentErrors.length - 1]}</p>
              </div>
              <button
                type="button"
                onClick={() => onFixErrorsWithAi(recentErrors.slice(-3).join('\n'))}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-[11px] font-bold shrink-0 cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                Corriger
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
