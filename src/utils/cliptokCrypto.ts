/**
 * Chiffrement & déchiffrement AES-256-GCM silencieux en arrière-plan (Web Crypto API)
 * pour tous les messages texte, vocaux, images, vidéos et documents ClipTok Business.
 */

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    for (let j = 0; j < slice.length; j++) {
      bin += String.fromCharCode(slice[j]);
    }
  }
  return btoa(bin);
}

export function isWebCryptoAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean(window.crypto && window.crypto.subtle);
}

export function generateMediaKeyBase64(): string {
  if (typeof window === 'undefined' || !window.crypto) return '';
  const raw = new Uint8Array(32);
  window.crypto.getRandomValues(raw);
  return uint8ArrayToBase64(raw);
}

const importedKeyCache = new Map<string, CryptoKey>();

async function importAesKey(base64Key: string): Promise<CryptoKey> {
  const cached = importedKeyCache.get(base64Key);
  if (cached) return cached;
  const raw = base64ToUint8Array(base64Key);
  const key = await window.crypto.subtle.importKey(
    'raw',
    raw.buffer as ArrayBuffer,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt']
  );
  importedKeyCache.set(base64Key, key);
  return key;
}

/**
 * Chiffre un texte court ou long en enveloppe "enc1:<ivBase64>:<cipherBase64>"
 */
export async function encryptTextMessage(
  plainText: string,
  base64Key?: string
): Promise<{ body: string; isEncrypted: boolean; ivBase64: string }> {
  const clean = String(plainText || '');
  if (!clean || !base64Key || !isWebCryptoAvailable()) {
    return { body: clean, isEncrypted: false, ivBase64: '' };
  }
  try {
    const key = await importAesKey(base64Key);
    const iv = new Uint8Array(12);
    window.crypto.getRandomValues(iv);
    const encoded = new TextEncoder().encode(clean);
    const cipherBuf = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
    const ivB64 = uint8ArrayToBase64(iv);
    const ctB64 = uint8ArrayToBase64(new Uint8Array(cipherBuf));
    return { body: `enc1:${ivB64}:${ctB64}`, isEncrypted: true, ivBase64: ivB64 };
  } catch {
    return { body: clean, isEncrypted: false, ivBase64: '' };
  }
}

const decryptedTextCache = new Map<string, string>();

/**
 * Déchiffre silencieusement un texte "enc1:<iv>:<ct>" (laisse intact tout texte non chiffré).
 */
export async function decryptTextMessage(rawBody?: string, base64Key?: string): Promise<string> {
  const raw = String(rawBody || '');
  if (!raw || !raw.startsWith('enc1:')) return raw;
  if (!base64Key || !isWebCryptoAvailable()) return '';
  const cacheKey = `${base64Key.slice(0, 12)}::${raw}`;
  const cached = decryptedTextCache.get(cacheKey);
  if (cached !== undefined) return cached;

  try {
    const parts = raw.split(':');
    if (parts.length < 3) return raw;
    const iv = base64ToUint8Array(parts[1]);
    const cipher = base64ToUint8Array(parts.slice(2).join(':'));
    const key = await importAesKey(base64Key);
    const plainBuf = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
      key,
      cipher.buffer as ArrayBuffer
    );
    const text = new TextDecoder().decode(plainBuf);
    decryptedTextCache.set(cacheKey, text);
    return text;
  } catch {
    return '';
  }
}

/**
 * Chiffre n'importe quel fichier (vocal, image, vidéo, PDF, Word, Excel, PPT...) en AES-256-GCM.
 */
export async function encryptFileBlob(
  fileBlob: Blob,
  preferredKeyBase64?: string
): Promise<{ blob: Blob; isEncrypted: boolean; ivBase64: string; mediaKeyBase64: string }> {
  if (!isWebCryptoAvailable()) {
    return { blob: fileBlob, isEncrypted: false, ivBase64: '', mediaKeyBase64: '' };
  }
  const keyB64 = preferredKeyBase64 || generateMediaKeyBase64();
  if (!keyB64) {
    return { blob: fileBlob, isEncrypted: false, ivBase64: '', mediaKeyBase64: '' };
  }
  const key = await importAesKey(keyB64);
  const iv = new Uint8Array(12);
  window.crypto.getRandomValues(iv);
  const plainBuf = await fileBlob.arrayBuffer();
  const cipherBuf = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBuf);
  return {
    blob: new Blob([cipherBuf], { type: 'application/octet-stream' }),
    isEncrypted: true,
    ivBase64: uint8ArrayToBase64(iv),
    mediaKeyBase64: keyB64,
  };
}

// Alias rétro-compatible pour les vocaux
export async function encryptVoiceBlob(
  audioBlob: Blob,
  base64Key?: string
): Promise<{ blob: Blob; isEncrypted: boolean; ivBase64: string; mediaKeyBase64: string }> {
  return encryptFileBlob(audioBlob, base64Key || generateMediaKeyBase64());
}

/**
 * Déchiffre un ArrayBuffer AES-256-GCM en Blob lisible (audio, image, vidéo ou document).
 */
export async function decryptMediaBufferToBlob(
  cipherBuf: ArrayBuffer,
  base64Key: string,
  ivBase64: string,
  mimeType: string
): Promise<Blob> {
  if (!isWebCryptoAvailable()) {
    throw new Error('Connexion HTTPS requise pour ouvrir ce fichier.');
  }
  const key = await importAesKey(base64Key);
  const iv = base64ToUint8Array(ivBase64);
  const plainBuf = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    cipherBuf
  );
  return new Blob([plainBuf], { type: mimeType || 'application/octet-stream' });
}

export async function decryptVoiceBufferToObjectUrl(
  cipherBuf: ArrayBuffer,
  base64Key: string,
  ivBase64: string,
  mimeType: string
): Promise<string> {
  const safeMime = mimeType && mimeType.startsWith('audio/') ? mimeType : 'audio/webm';
  const blob = await decryptMediaBufferToBlob(cipherBuf, base64Key, ivBase64, safeMime);
  return URL.createObjectURL(blob);
}
