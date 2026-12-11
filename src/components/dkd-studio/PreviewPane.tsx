import React, { useMemo, useState } from 'react';
import {
  Monitor,
  Smartphone,
  Tablet,
  RotateCw,
  ExternalLink,
  Search,
  ChevronDown,
  Globe,
  ZoomIn,
  ZoomOut,
  Wrench,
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

  const displaySlug =
    (projectName || 'mon-projet')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'mon-projet';

  return (
    <div className="flex flex-col h-full w-full min-h-0 bg-slate-100 dark:bg-[#0b0f19] text-slate-800 dark:text-slate-100 relative">
      {/* Barre URL & format d'affichage */}
      <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111623] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800/80 p-0.5 rounded-md border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => {
              setViewportMode('desktop');
              setDeviceDropdownOpen(false);
            }}
            className={`p-1.5 rounded cursor-pointer transition-colors ${
              viewportMode === 'desktop'
                ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
            title="Vue ordinateur"
          >
            <Monitor className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setViewportMode('tablet');
              setDeviceDropdownOpen(false);
            }}
            className={`p-1.5 rounded cursor-pointer transition-colors ${
              viewportMode === 'tablet'
                ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
            title="Vue tablette"
          >
            <Tablet className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setViewportMode('mobile')}
            className={`p-1.5 rounded cursor-pointer transition-colors ${
              viewportMode === 'mobile'
                ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
            title="Émulateur smartphone"
          >
            <Smartphone className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 min-w-0 flex items-center gap-2 px-2.5 py-1 rounded-md bg-slate-50 dark:bg-[#0d111a] border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 truncate">
          <Globe className={`w-3.5 h-3.5 shrink-0 ${isPublished ? 'text-emerald-500' : 'text-slate-400'}`} />
          <span className="truncate font-mono">
            {isPublished && publishedUrl ? publishedUrl.replace(/^https?:\/\//, '') : `apercu/${displaySlug}`}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            title="Recharger"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleOpenInNewTab}
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            title="Ouvrir dans un nouvel onglet"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Sélecteur d'appareil (tablette/mobile) */}
      {viewportMode !== 'desktop' && (
        <div className="px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#131927] flex items-center justify-between gap-2 text-xs shrink-0 relative">
          {viewportMode === 'mobile' ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setDeviceDropdownOpen((o) => !o)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white dark:bg-[#182032] border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-medium cursor-pointer"
              >
                <Smartphone className="w-3 h-3 text-slate-400" />
                <span>{selectedDevice.label}</span>
                <span className="text-slate-400">
                  ({selectedDevice.width}×{selectedDevice.height})
                </span>
                <ChevronDown className="w-3 h-3 text-slate-400" />
              </button>

              {deviceDropdownOpen && (
                <div className="absolute left-0 top-full mt-1 w-64 rounded-lg bg-white dark:bg-[#161d2e] border border-slate-200 dark:border-slate-700 shadow-xl z-40 p-2">
                  <div className="relative mb-2">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      value={deviceSearch}
                      onChange={(e) => setDeviceSearch(e.target.value)}
                      placeholder="Rechercher un modèle..."
                      className="w-full rounded-md bg-slate-50 dark:bg-[#0d111a] border border-slate-300 dark:border-slate-700 pl-8 pr-2 py-1 text-xs focus:outline-none focus:border-indigo-500"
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
                        className={`w-full flex items-center justify-between px-2 py-1.5 rounded text-left text-xs cursor-pointer ${
                          dev.id === selectedDeviceId
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className="truncate">{dev.label}</span>
                        <span className="text-[10px] text-slate-400">
                          {dev.width}×{dev.height}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              iPad Air ({selectedDevice.width}×{selectedDevice.height})
            </span>
          )}

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setZoomPercent((z) => Math.max(45, z - 10))}
              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] font-mono text-slate-500 w-9 text-center">{zoomPercent}%</span>
            <button
              type="button"
              onClick={() => setZoomPercent((z) => Math.min(110, z + 10))}
              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Zone de rendu Iframe Sandboxée */}
      <div className="flex-1 min-h-0 overflow-auto relative flex items-center justify-center bg-slate-200/70 dark:bg-[#090d16]">
        {viewportMode === 'desktop' ? (
          <iframe
            key={refreshNonce}
            srcDoc={compiledHtml}
            title="Aperçu"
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
              className="relative bg-slate-950 border-[6px] border-slate-800 shadow-2xl overflow-hidden shrink-0"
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
                title={selectedDevice.label}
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

        {recentErrors.length > 0 && (
          <div className="absolute bottom-3 left-3 right-3 z-30 flex justify-center pointer-events-none">
            <div className="pointer-events-auto flex items-center gap-3 rounded-lg bg-white dark:bg-[#161c2c] border border-rose-300 dark:border-rose-800 px-3.5 py-2 shadow-lg max-w-md w-full">
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                  Erreur d&apos;exécution détectée
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate font-mono">
                  {recentErrors[recentErrors.length - 1]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onFixErrorsWithAi(recentErrors.slice(-3).join('\n'))}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
              >
                <Wrench className="w-3 h-3" />
                Corriger
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
