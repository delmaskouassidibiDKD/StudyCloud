import React, { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import { RefreshCw } from 'lucide-react';

// Clé publique Cloudflare Turnstile (domaine officiel StudyCloud — conçue pour être côté client)
export const TURNSTILE_SITE_KEY =
  ((import.meta as any).env?.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim() ||
  '0x4AAAAAAHCUkTQdTYO69pyj';

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, options: Record<string, any>) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
      getResponse: (widgetId?: string) => string | undefined;
    };
  }
}

let turnstileScriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile && typeof window.turnstile.render === 'function') {
    return Promise.resolve();
  }
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-sc-turnstile="1"]'
    );
    if (existing) {
      if (window.turnstile && typeof window.turnstile.render === 'function') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          turnstileScriptPromise = null;
          reject(new Error('TURNSTILE_SCRIPT_LOAD_FAILED'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.dataset.scTurnstile = '1';
    script.onload = () => resolve();
    script.onerror = () => {
      turnstileScriptPromise = null;
      reject(new Error('TURNSTILE_SCRIPT_LOAD_FAILED'));
    };
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

export interface TurnstileGuardHandle {
  getToken: (timeoutMs?: number) => Promise<string>;
  reset: () => void;
}

interface TurnstileGuardProps {
  action: 'register' | 'password_reset';
  className?: string;
}

/**
 * Protection anti-bot silencieuse Cloudflare Turnstile (mode Managed + appearance: 'interaction-only').
 * Totalement invisible (0px) pour ~99 % des vrais utilisateurs ; n'apparaît automatiquement
 * qu'en cas de réseau suspect (VPN/proxy saturé) pour éviter de bloquer un humain légitime.
 */
export const TurnstileGuard = forwardRef<TurnstileGuardHandle, TurnstileGuardProps>(
  ({ action, className = '' }, ref) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const widgetIdRef = useRef<string | null>(null);
    const tokenRef = useRef<string>('');
    const waitersRef = useRef<Array<(tok: string) => void>>([]);
    const [loadError, setLoadError] = useState(false);

    const resolveWaiters = (tok: string) => {
      if (!waitersRef.current.length) return;
      const list = waitersRef.current.splice(0, waitersRef.current.length);
      for (const fn of list) {
        try {
          fn(tok);
        } catch {}
      }
    };

    const mountWidget = async () => {
      setLoadError(false);
      tokenRef.current = '';
      try {
        await loadTurnstileScript();
        if (!containerRef.current || !window.turnstile) return;
        if (widgetIdRef.current) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {}
          widgetIdRef.current = null;
        }
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          action,
          theme: 'dark',
          language: 'fr',
          appearance: 'interaction-only',
          execution: 'render',
          retry: 'auto',
          'retry-interval': 4000,
          'refresh-expired': 'auto',
          'refresh-timeout': 'auto',
          callback: (token: string) => {
            tokenRef.current = String(token || '').trim();
            setLoadError(false);
            if (tokenRef.current) {
              resolveWaiters(tokenRef.current);
            }
          },
          'expired-callback': () => {
            tokenRef.current = '';
          },
          'timeout-callback': () => {
            tokenRef.current = '';
          },
          'error-callback': () => {
            tokenRef.current = '';
            setLoadError(true);
            resolveWaiters('');
          },
        });
      } catch {
        setLoadError(true);
        resolveWaiters('');
      }
    };

    useEffect(() => {
      let active = true;
      if (active) {
        mountWidget();
      }
      return () => {
        active = false;
        resolveWaiters('');
        if (widgetIdRef.current && window.turnstile) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {}
          widgetIdRef.current = null;
        }
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [action]);

    useImperativeHandle(
      ref,
      () => ({
        getToken: async (timeoutMs = 9000): Promise<string> => {
          if (tokenRef.current) {
            return tokenRef.current;
          }
          if (widgetIdRef.current && window.turnstile) {
            try {
              const live = window.turnstile.getResponse(widgetIdRef.current);
              if (live && live.trim()) {
                tokenRef.current = live.trim();
                return tokenRef.current;
              }
            } catch {}
          }
          if (loadError || !widgetIdRef.current) {
            mountWidget();
          }
          return new Promise<string>((resolve) => {
            let done = false;
            const timer = window.setTimeout(() => {
              if (done) return;
              done = true;
              resolve(tokenRef.current || '');
            }, timeoutMs);
            waitersRef.current.push((tok) => {
              if (done) return;
              done = true;
              window.clearTimeout(timer);
              resolve(tok || '');
            });
          });
        },
        reset: () => {
          tokenRef.current = '';
          if (widgetIdRef.current && window.turnstile) {
            try {
              window.turnstile.reset(widgetIdRef.current);
              return;
            } catch {}
          }
          mountWidget();
        },
      }),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [loadError, action]
    );

    return (
      <div className={className}>
        <div ref={containerRef} className="w-full flex justify-center empty:hidden" />
        {loadError && (
          <div className="mt-2 flex items-center justify-between gap-2 px-3 py-2 rounded-[4px] bg-amber-500/12 border border-amber-400/35 text-[11px] text-amber-100">
            <span>Vérification de sécurité momentanément interrompue.</span>
            <button
              type="button"
              onClick={() => mountWidget()}
              className="inline-flex items-center gap-1 font-bold text-amber-200 hover:text-white underline cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Réessayer</span>
            </button>
          </div>
        )}
      </div>
    );
  }
);

TurnstileGuard.displayName = 'TurnstileGuard';
