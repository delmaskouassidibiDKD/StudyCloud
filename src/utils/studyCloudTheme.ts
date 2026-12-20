import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'unifolder_dark_mode';
export const STUDYCLOUD_THEME_EVENT = 'studycloud-theme-change';

export function getStudyCloudDarkMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'true') return true;
    if (stored === 'false') return false;
    return document.documentElement.classList.contains('dark');
  } catch {
    return false;
  }
}

export function setStudyCloudDarkMode(isDark: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, isDark ? 'true' : 'false');
    document.documentElement.classList.toggle('dark', isDark);
    document.body.classList.toggle('dark', isDark);
    window.dispatchEvent(
      new CustomEvent(STUDYCLOUD_THEME_EVENT, { detail: { isDark } })
    );
  } catch {
    // Ignore storage/DOM errors
  }
}

export function toggleStudyCloudDarkMode(): boolean {
  const next = !getStudyCloudDarkMode();
  setStudyCloudDarkMode(next);
  return next;
}

/**
 * Hook réactif synchronisé bidirectionnellement avec le mode Sombre/Clair de StudyCloud.
 */
export function useStudyCloudTheme(): {
  isDark: boolean;
  setDark: (next: boolean) => void;
  toggleDark: () => void;
} {
  const [isDark, setIsDark] = useState<boolean>(() => getStudyCloudDarkMode());

  useEffect(() => {
    const sync = () => setIsDark(getStudyCloudDarkMode());

    const onThemeEvent = (ev: Event) => {
      const custom = ev as CustomEvent<{ isDark?: boolean }>;
      if (typeof custom?.detail?.isDark === 'boolean') {
        setIsDark(custom.detail.isDark);
      } else {
        sync();
      }
    };

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === STORAGE_KEY) sync();
    };

    window.addEventListener(STUDYCLOUD_THEME_EVENT, onThemeEvent as EventListener);
    window.addEventListener('storage', onStorage);

    let observer: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => {
        const domDark = document.documentElement.classList.contains('dark');
        setIsDark((prev) => (prev === domDark ? prev : domDark));
      });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class'],
      });
    }

    return () => {
      window.removeEventListener(STUDYCLOUD_THEME_EVENT, onThemeEvent as EventListener);
      window.removeEventListener('storage', onStorage);
      observer?.disconnect();
    };
  }, []);

  const setDark = useCallback((next: boolean) => {
    setIsDark(next);
    setStudyCloudDarkMode(next);
  }, []);

  const toggleDark = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      setStudyCloudDarkMode(next);
      return next;
    });
  }, []);

  return { isDark, setDark, toggleDark };
}
