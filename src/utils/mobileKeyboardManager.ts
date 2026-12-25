/**
 * Gestionnaire global du clavier virtuel mobile pour StudyCloud (compatible interactive-widget=overlays-content).
 *
 * 1. Expose en temps réel deux variables CSS sur :root :
 *    - `--sc-kb-h` : hauteur exacte du clavier virtuel en px (0px fermé, ex. 290px ouvert)
 *    - `--sc-vv-h` : hauteur visible exacte au-dessus du clavier en px
 * 2. Remonte automatiquement dans la zone visible tout champ de saisie (<input>, <textarea>, <select>)
 *    qui reçoit le focus sur mobile, afin que l'utilisateur voie toujours clairement ce qu'il tape
 *    (sauf les composants qui gèrent déjà leur propre barre fixe via `data-kb-self-managed="true"`).
 */

let initialized = false;
let nativeResizesContentRefCount = 0;
let baselineLayoutHeight = 0;
let baselineViewportWidth = 0;
let triggerGlobalSyncMetrics: (() => void) | null = null;

function refreshBaselineLayoutHeight(): void {
  if (typeof window === 'undefined') return;
  const w = window.innerWidth || 0;
  const h = window.innerHeight || 0;
  if (!h) return;
  if (!baselineLayoutHeight || Math.abs(w - baselineViewportWidth) > 30) {
    baselineViewportWidth = w;
    baselineLayoutHeight = h;
  } else if (h > baselineLayoutHeight) {
    baselineLayoutHeight = h;
  }
}

function applyViewportInteractiveWidget(mode: 'resizes-content' | 'overlays-content'): void {
  if (typeof document === 'undefined') return;
  const meta = document.querySelector('meta[name="viewport"]');
  if (meta) {
    const content = meta.getAttribute('content') || '';
    const next = /interactive-widget=[^,\s]+/i.test(content)
      ? content.replace(/interactive-widget=[^,\s]+/i, `interactive-widget=${mode}`)
      : `${content}${content ? ', ' : ''}interactive-widget=${mode}`;
    if (next !== content) {
      meta.setAttribute('content', next);
    }
  }
  if (typeof navigator !== 'undefined' && 'virtualKeyboard' in navigator) {
    try {
      (navigator as any).virtualKeyboard.overlaysContent = mode === 'overlays-content';
    } catch {}
  }
}

/**
 * Active ou désactive le mode natif Android `interactive-widget=resizes-content`
 * (synchronisation OS directe comme WhatsApp, zéro oscillation JS / zéro décalage au repli du clavier).
 */
export function setNativeResizesContentMode(enabled: boolean): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (enabled) {
    nativeResizesContentRefCount += 1;
  } else {
    nativeResizesContentRefCount = Math.max(0, nativeResizesContentRefCount - 1);
  }
  const active = nativeResizesContentRefCount > 0;
  refreshBaselineLayoutHeight();
  if (active) {
    document.documentElement.dataset.scNativeKb = '1';
    applyViewportInteractiveWidget('resizes-content');
  } else {
    delete document.documentElement.dataset.scNativeKb;
    applyViewportInteractiveWidget('overlays-content');
  }
  triggerGlobalSyncMetrics?.();
}

function readKeyboardHeightPx(): number {
  if (typeof window === 'undefined') return 0;
  refreshBaselineLayoutHeight();

  const isNativeResize =
    typeof document !== 'undefined' && document.documentElement.dataset.scNativeKb === '1';

  let vvDiff = 0;
  if (window.visualViewport) {
    const layoutH = window.innerHeight;
    const visualH = window.visualViewport.height;
    const offsetTop = window.visualViewport.offsetTop || 0;
    vvDiff = Math.max(0, Math.round(layoutH - visualH - offsetTop));
  }

  if (isNativeResize) {
    // En mode resizes-content sur Android Chrome, window.innerHeight rétrécit nativement de la hauteur du clavier.
    // Le seuil > 110px ignore la barre d'adresse dynamique (~56px) tout en détectant tout clavier virtuel (220-380px).
    const layoutDrop = Math.max(0, Math.round(baselineLayoutHeight - window.innerHeight));
    const h = Math.max(layoutDrop, vvDiff);
    return h > 110 ? h : 0;
  }

  let vkH = 0;
  if ('virtualKeyboard' in navigator) {
    try {
      vkH = Math.round((navigator as any).virtualKeyboard?.boundingRect?.height || 0);
    } catch {}
  }
  const h = Math.max(vkH, vvDiff);
  return h > 60 ? h : 0;
}

function isEditableElement(el: Element | null): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const t = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'hidden', 'range', 'color'].includes(t);
  }
  return Boolean(el.isContentEditable);
}

function findScrollableAncestor(el: HTMLElement): HTMLElement | null {
  let cur: HTMLElement | null = el.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const style = window.getComputedStyle(cur);
    const oy = style.overflowY;
    if (
      (oy === 'auto' || oy === 'scroll' || oy === 'overlay') &&
      (cur.scrollHeight > cur.clientHeight + 8 || style.position === 'fixed')
    ) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

function ensureElementVisibleAboveKeyboard(target: HTMLElement) {
  if (typeof window === 'undefined') return;
  if (window.innerWidth >= 1024) return;
  if (target.closest('[data-kb-self-managed="true"]')) return;
  if (!document.contains(target)) return;

  const isAuthLocked = document.documentElement.dataset.scAuth === '1';
  if (isAuthLocked) {
    try {
      if (window.scrollY !== 0) window.scrollTo(0, 0);
    } catch {}
  }

  const kbH = readKeyboardHeightPx();
  const vv = window.visualViewport;
  const visibleTop = (vv?.offsetTop || 0) + 56;
  const vvBottom = vv && vv.height > 120 ? (vv.offsetTop || 0) + vv.height : window.innerHeight;
  const visibleBottom = Math.min(vvBottom, window.innerHeight - kbH) - 22;

  const rect = target.getBoundingClientRect();
  const needsScrollDown = rect.bottom > visibleBottom;
  const needsScrollUp = rect.top < visibleTop;

  if (!needsScrollDown && !needsScrollUp) return;

  const scrollParent = findScrollableAncestor(target);
  if (scrollParent) {
    const parentRect = scrollParent.getBoundingClientRect();
    const desiredCenterY = visibleTop + (visibleBottom - visibleTop) * 0.45;
    const delta = rect.top + rect.height / 2 - desiredCenterY;
    // Vérifie que l'élément appartient bien à ce parent défilable
    if (parentRect.height > 80) {
      scrollParent.scrollBy({ top: delta, behavior: 'smooth' });
      return;
    }
  }

  // Sur iPhone en mode Auth (fixed inset-0), ne jamais appeler scrollIntoView sur window
  // afin d'éviter le soulèvement de la page qui expose le fond du body
  if (isAuthLocked) return;

  try {
    target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
  } catch {}
}

export function initMobileKeyboardManager(): void {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') return;
  initialized = true;

  const root = document.documentElement;
  let lastKbH = -1;
  let scrollTimers: number[] = [];

  const clearScrollTimers = () => {
    scrollTimers.forEach((id) => window.clearTimeout(id));
    scrollTimers = [];
  };

  const syncMetrics = (explicitVkHeight?: number) => {
    const isNativeResize = root.dataset.scNativeKb === '1';
    const detected = readKeyboardHeightPx();
    const kbH =
      !isNativeResize && typeof explicitVkHeight === 'number' && explicitVkHeight > 60
        ? Math.max(explicitVkHeight, detected)
        : detected;
    const rawVvH = window.visualViewport?.height
      ? Math.round(window.visualViewport.height)
      : window.innerHeight;
    const vvTop = Math.max(0, Math.round(window.visualViewport?.offsetTop || 0));
    const vvH = isNativeResize
      ? Math.max(220, Math.min(rawVvH, window.innerHeight))
      : Math.max(220, Math.min(rawVvH, window.innerHeight - kbH));

    root.style.setProperty('--sc-kb-h', `${kbH}px`);
    root.style.setProperty('--sc-vv-h', `${vvH}px`);
    root.style.setProperty('--sc-vv-top', `${vvTop}px`);
    root.dataset.kbOpen = kbH > (isNativeResize ? 110 : 60) ? '1' : '0';

    if (kbH !== lastKbH) {
      lastKbH = kbH;
      try {
        window.dispatchEvent(new CustomEvent('sc-keyboard-change', { detail: { kbH, vvH, vvTop } }));
      } catch {}
      if (!isNativeResize && kbH > 60 && isEditableElement(document.activeElement)) {
        const activeEl = document.activeElement;
        window.requestAnimationFrame(() => ensureElementVisibleAboveKeyboard(activeEl));
      }
    }
  };

  triggerGlobalSyncMetrics = () => syncMetrics();

  if ('virtualKeyboard' in navigator) {
    try {
      (navigator as any).virtualKeyboard.overlaysContent = root.dataset.scNativeKb !== '1';
      (navigator as any).virtualKeyboard.addEventListener('geometrychange', (e: any) => {
        if (root.dataset.scNativeKb === '1') {
          syncMetrics();
          return;
        }
        const h = Math.round(e?.target?.boundingRect?.height || 0);
        syncMetrics(h);
      });
    } catch {}
  }

  window.visualViewport?.addEventListener('resize', () => syncMetrics());
  window.visualViewport?.addEventListener('scroll', () => syncMetrics());
  window.addEventListener('resize', () => syncMetrics());

  document.addEventListener(
    'focusin',
    (e) => {
      const target = e.target as Element | null;
      if (!isEditableElement(target)) return;
      if (window.innerWidth >= 1024) return;
      if (target.closest('[data-kb-self-managed="true"]')) return;

      clearScrollTimers();
      // 2 passes : juste après le début d'ouverture et une fois le clavier totalement déployé
      scrollTimers.push(
        window.setTimeout(() => {
          syncMetrics();
          ensureElementVisibleAboveKeyboard(target);
        }, 150)
      );
      scrollTimers.push(
        window.setTimeout(() => {
          syncMetrics();
          ensureElementVisibleAboveKeyboard(target);
        }, 380)
      );
    },
    true
  );

  document.addEventListener(
    'focusout',
    () => {
      clearScrollTimers();
      window.setTimeout(() => {
        if (!isEditableElement(document.activeElement)) {
          syncMetrics();
        }
      }, 140);
    },
    true
  );

  syncMetrics();
}
