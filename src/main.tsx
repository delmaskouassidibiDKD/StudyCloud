import React, { Component, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import 'katex/dist/katex.min.css';
import { AuthProvider } from './context/AuthContext';

import { purgeVolatileStorage } from './utils/safeStorage';

class ErrorBoundary extends React.Component {
  props!: { children?: React.ReactNode };
  state = { hasError: false, error: null };
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }
  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("ErrorBoundary caught an error", error, errorInfo);
    // Purge de secours immédiate si l'erreur vient d'un quota de stockage
    if (error?.message?.toLowerCase().includes('quota') || error?.message?.toLowerCase().includes('storage')) {
      try {
        purgeVolatileStorage();
      } catch { }
    }
  }
  render() {
    if (this.state.hasError) {
      try { (window as any).__SC_MARK_APP_MOUNTED__?.(); } catch {}
      return (
        <div className="min-h-screen bg-[#FDFBF7] flex items-center justify-center p-6">
          <div className="bg-white border-3 border-stone-800 rounded-3xl p-8 max-w-md w-full shadow-[8px_8px_0px_0px_#1c1917] text-center space-y-4">
            <div className="w-12 h-12 bg-orange-100 text-orange-600 rounded-2xl border-2 border-stone-800 flex items-center justify-center mx-auto font-extrabold text-xl">
              !
            </div>
            <h2 className="text-xl font-extrabold text-stone-900">Oups, un petit problème est survenu</h2>
            <p className="text-xs text-stone-600 font-medium leading-relaxed">
              {this.state.error?.message || "Une erreur inattendue est survenue lors de l'affichage."}
            </p>
            <div className="flex flex-col gap-2 pt-2">
              <button
                onClick={() => {
                  try {
                    purgeVolatileStorage();
                    const heavyKeys = ['unifolder_shares', 'published_selected_files', 'unifolder_uploaded_items'];
                    heavyKeys.forEach((k) => {
                      const val = localStorage.getItem(k);
                      if (val && (val.includes('data:image') || val.length > 200000)) {
                        localStorage.removeItem(k);
                      }
                    });
                  } catch (e) { }
                  if (typeof caches !== 'undefined') {
                    caches.keys().then((names) => {
                      return Promise.all(names.map((name) => caches.delete(name)));
                    }).finally(() => {
                      window.location.href = window.location.origin + window.location.pathname + '?fresh=' + Date.now();
                    });
                  } else {
                    window.location.href = window.location.origin + window.location.pathname + '?fresh=' + Date.now();
                  }
                }}
                className="w-full py-3 bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-xs rounded-xl border-2 border-stone-800 shadow-[2px_2px_0px_0px_#1c1917] cursor-pointer"
              >
                Recharger l'application
              </button>
              <button
                onClick={() => {
                  try {
                    purgeVolatileStorage();
                    localStorage.clear();
                  } catch { }
                  if (typeof caches !== 'undefined') {
                    caches.keys().then((names) => {
                      return Promise.all(names.map((name) => caches.delete(name)));
                    }).finally(() => {
                      window.location.href = window.location.origin + window.location.pathname + '?clean=' + Date.now();
                    });
                  } else {
                    window.location.href = window.location.origin + window.location.pathname + '?clean=' + Date.now();
                  }
                }}
                className="w-full py-2.5 bg-[#F5F1E9] hover:bg-stone-200 text-stone-800 font-bold text-xs rounded-xl border-2 border-stone-800 shadow-[2px_2px_0px_0px_#1c1917] cursor-pointer"
              >
                Réinitialiser les données (Cache)
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Lock initial viewport height so virtual keyboard doesn't resize the app
const initialHeight = window.innerHeight;
document.documentElement.style.setProperty('--app-height', `${initialHeight}px`);

import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './services/queryClient';
import { LocalSyncReplication } from './services/localSyncReplication';
import { clearAllLocalCaches } from './services/localFileStorage';

// Purge automatique uniquement lorsque l'utilisateur est en ligne (ne jamais effacer les données hors-ligne de l'app installée !)
if (typeof navigator === 'undefined' || navigator.onLine !== false) {
  try { clearAllLocalCaches(); } catch (e) { console.warn('[Boot] clearAllLocalCaches warning:', e); }
}
try { LocalSyncReplication.startAutoReplication(); } catch (e) { console.warn('[Boot] startAutoReplication warning:', e); }

import { GlobalAudioProvider } from './context/GlobalAudioContext';
import { initLanguageObserver } from './services/languageService';
import { initMobileKeyboardManager } from './utils/mobileKeyboardManager';
import { PwaInstallPrompt } from './components/PwaInstallPrompt';
import { AppUpdatePrompt } from './components/AppUpdatePrompt';

try { initLanguageObserver(); } catch (e) { console.warn('[Boot] initLanguageObserver warning:', e); }
try { initMobileKeyboardManager(); } catch (e) { console.warn('[Boot] initMobileKeyboardManager warning:', e); }

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <GlobalAudioProvider>
              <App />
              <AppUpdatePrompt />
              <PwaInstallPrompt />
            </GlobalAudioProvider>
          </AuthProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </React.StrictMode>,
  );
  try { (window as any).__SC_MARK_APP_MOUNTED__?.(); } catch {}
}


