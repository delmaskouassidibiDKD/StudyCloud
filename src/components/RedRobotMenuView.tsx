import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ArrowLeft,
  RefreshCw,
  Maximize2,
  Minimize2,
  UserCheck,
} from 'lucide-react';
import { DelmasRobot } from './DelmasRobot';
import { getCurrentUserId } from '../services/userSync';
import { ViewerSuperExpandButton } from './ViewerSuperExpandButton';
import { useViewerExpandLevel, setViewerExpandLevel, resetViewerExpand } from '../utils/viewerExpandManager';

interface RedRobotMenuViewProps {
  onBack: () => void;
}

const DEFAULT_DKD_STUDIO_URL = 'https://router.delmaskouassidibi.workers.dev';

function getStoredStudyCloudAuthToken(): string {
  if (typeof localStorage === 'undefined') return '';
  return (
    localStorage.getItem('sc_auth_token') ||
    localStorage.getItem('unifolder_auth_token') ||
    localStorage.getItem('auth_token') ||
    ''
  ).trim();
}

export const RedRobotMenuView: React.FC<RedRobotMenuViewProps> = ({ onBack }) => {
  const [serverUrl] = useState<string>(() => {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('studycloud_cloudflare_os_url') : null;
    if (!saved || saved.includes('localhost') || saved.includes('127.0.0.1')) {
      return DEFAULT_DKD_STUDIO_URL;
    }
    return saved;
  });
  const [iframeKey, setIframeKey] = useState<number>(0);
  const [isLoadingIframe, setIsLoadingIframe] = useState<boolean>(true);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const viewerExpandLevel = useViewerExpandLevel();

  const targetOrigin = React.useMemo(() => {
    try {
      return new URL(serverUrl).origin;
    } catch {
      return DEFAULT_DKD_STUDIO_URL;
    }
  }, [serverUrl]);

  // Nettoyage complet de l'agrandissement au démontage du composant
  useEffect(() => {
    return () => {
      resetViewerExpand();
    };
  }, []);

  // Gestion de la touche Échap pour réduire la vue
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && viewerExpandLevel >= 1) {
        resetViewerExpand();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewerExpandLevel]);

  // Identité de l'utilisateur StudyCloud connecté (jamais de token dans l'URL !)
  const currentUserId = getCurrentUserId() || (typeof localStorage !== 'undefined' ? localStorage.getItem('unifolder_user_id') : '') || 'etudiant';
  const currentUserName = (typeof localStorage !== 'undefined' ? localStorage.getItem('unifolder_user_name') : '') || 'Étudiant StudyCloud';
  const currentUserEmail = (typeof localStorage !== 'undefined' ? localStorage.getItem('unifolder_user_email') : '') || '';

  const iframeUrl = React.useMemo(() => {
    try {
      const url = new URL(serverUrl);
      url.searchParams.set('sc_hint_uid', currentUserId);
      return url.toString();
    } catch {
      return serverUrl;
    }
  }, [serverUrl, currentUserId]);

  const sendVerifiedAuthToIframe = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    const authToken = getStoredStudyCloudAuthToken();
    if (!win || !authToken || !currentUserId || currentUserId === 'etudiant') return;
    win.postMessage(
      {
        type: 'STUDYCLOUD_AUTH',
        userId: currentUserId,
        userName: currentUserName,
        userEmail: currentUserEmail,
        authToken,
      },
      targetOrigin
    );
  }, [currentUserId, currentUserName, currentUserEmail, targetOrigin]);

  // Écoute sécurisée des messages venant de DKD Studio (handshake SSO + redirection Crédits/Stockage)
  useEffect(() => {
    const handleMessage = (e: MessageEvent) => {
      if (e.origin !== targetOrigin) return;
      if (e.data?.type === 'DKD_STUDIO_READY') {
        sendVerifiedAuthToIframe();
      } else if (e.data?.type === 'DKD_STUDIO_OPEN_CREDITS') {
        const tab = e.data.tab === 'storage' ? 'storage' : 'ai';
        resetViewerExpand();
        window.dispatchEvent(new CustomEvent('studycloud_open_authentic_pricing', { detail: { tab } }));
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [targetOrigin, sendVerifiedAuthToIframe]);

  const handleRefreshIframe = () => {
    setIsLoadingIframe(true);
    setIframeKey((prev) => prev + 1);
  };

  const handleBack = () => {
    resetViewerExpand();
    onBack();
  };

  return (
    <div
      className={`w-full flex-1 flex flex-col bg-[#090d16] text-[#f1f5f9] transition-all duration-300 overflow-hidden ${
        viewerExpandLevel >= 2
          ? 'fixed inset-0 z-50 w-screen h-screen min-h-screen'
          : viewerExpandLevel === 1
            ? 'relative w-full h-dvh min-h-dvh'
            : 'relative w-full h-[calc(100dvh-64px)] md:h-[calc(100dvh-68px)]'
      }`}
    >
      {/* En-tête compact et moderne */}
      <div className="w-full h-11 sm:h-12 flex items-center justify-between px-2.5 sm:px-4 bg-[#0d1322] border-b border-white/10 shrink-0 z-30 shadow-md select-none">
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
          <button
            onClick={handleBack}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 bg-stone-800/90 hover:bg-stone-700 text-stone-200 font-bold text-xs rounded-xl border border-stone-700/80 shadow-xs transition-all cursor-pointer active:scale-95 shrink-0"
            title="Retour à l'accueil"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#ff4801] shrink-0" />
            <span className="leading-none">Retour</span>
          </button>

          <div className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-xl bg-stone-900 border border-stone-800/80 shadow-2xs shrink-0">
            <DelmasRobot size={18} variant="red" floating={false} />
            <span className="text-xs font-bold text-stone-200 tracking-tight whitespace-nowrap">
              DKD <span className="text-[#ff4801] font-black">Studio</span>
            </span>
          </div>

          <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-stone-900/80 border border-stone-800 text-xs text-stone-300">
            <UserCheck className="w-3.5 h-3.5 text-[#ff4801] shrink-0" />
            <span className="font-semibold text-white truncate max-w-[140px]">{currentUserName}</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            onClick={handleRefreshIframe}
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-stone-800 hover:bg-stone-700 text-stone-300 flex items-center justify-center border border-stone-700 transition-colors cursor-pointer shrink-0 active:scale-95"
            title="Rafraîchir DKD Studio"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingIframe ? 'animate-spin text-[#ff4801]' : ''}`} />
          </button>

          <ViewerSuperExpandButton
            expandLevel={viewerExpandLevel}
            onExpandChange={() => {
              if (viewerExpandLevel >= 2) {
                setViewerExpandLevel(1);
              } else {
                setViewerExpandLevel(2);
              }
            }}
          />

          <button
            type="button"
            onClick={() => {
              const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
              if (isMobile) {
                if (viewerExpandLevel >= 1) resetViewerExpand();
                else setViewerExpandLevel(2);
              } else {
                if (viewerExpandLevel >= 1) resetViewerExpand();
                else setViewerExpandLevel(1);
              }
            }}
            className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center border transition-all cursor-pointer shadow-sm active:scale-95 shrink-0 ${
              viewerExpandLevel >= 1
                ? 'bg-blue-600 hover:bg-blue-500 text-white border-blue-400 ring-2 ring-blue-400/40'
                : 'bg-black/60 hover:bg-blue-600/80 text-white border-white/10'
            }`}
            title={
              viewerExpandLevel >= 1
                ? 'Réduire'
                : (typeof window !== 'undefined' && window.innerWidth < 768 ? 'Plein écran' : "Agrandir l'espace central")
            }
          >
            {viewerExpandLevel >= 1 ? (
              <Minimize2 className="w-3.5 h-3.5 stroke-[2.2]" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5 stroke-[2.2]" />
            )}
          </button>
        </div>
      </div>

      {/* Zone principale : iframe DKD Studio */}
      <div className="flex-1 w-full overflow-hidden flex flex-col relative bg-[#060a12] min-h-0">
        {isLoadingIframe && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#070b14]/90 backdrop-blur-xs pointer-events-none transition-opacity duration-300">
            <div className="p-4 bg-stone-900/90 border border-stone-800 rounded-2xl shadow-xl flex flex-col items-center gap-3">
              <DelmasRobot size={48} variant="red" floating={true} />
              <div className="flex items-center gap-2 text-stone-300 text-xs font-semibold">
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#ff4801]" />
                <span>Chargement de DKD Studio...</span>
              </div>
            </div>
          </div>
        )}

        <div className="w-full h-full flex flex-col relative flex-1 min-h-0">
          <iframe
            key={iframeKey}
            ref={iframeRef}
            src={iframeUrl}
            title="DKD Studio — StudyCloud"
            onLoad={() => {
              setIsLoadingIframe(false);
              sendVerifiedAuthToIframe();
            }}
            className="w-full h-full flex-1 border-0"
            allow="clipboard-read; clipboard-write; camera; microphone; fullscreen; payment"
            sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-modals allow-downloads"
          />
        </div>
      </div>
    </div>
  );
};
