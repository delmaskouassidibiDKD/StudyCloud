/**
 * Chiffrement & déchiffrement AES-256-GCM natif (Web Crypto API)
 * pour les messages vocaux ClipTok Business liés au compte et à la conversation.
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
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function isWebCryptoAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean(window.crypto && window.crypto.subtle);
}

async function importAesKey(base64Key: string): Promise<CryptoKey> {
  const raw = base64ToUint8Array(base64Key);
  return await window.crypto.subtle.importKey(
    'raw',
    raw.buffer as ArrayBuffer,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Chiffre un Blob audio (WebM / MP4 / OGG) en AES-256-GCM avant upload vers R2.
 */
export async function encryptVoiceBlob(
  audioBlob: Blob,
  base64Key?: string
): Promise<{ blob: Blob; isEncrypted: boolean; ivBase64: string }> {
  if (!base64Key || !isWebCryptoAvailable()) {
    return { blob: audioBlob, isEncrypted: false, ivBase64: '' };
  }
  const key = await importAesKey(base64Key);
  const iv = new Uint8Array(12);
  window.crypto.getRandomValues(iv);
  const plainBuf = await audioBlob.arrayBuffer();
  const cipherBuf = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plainBuf
  );
  return {
    blob: new Blob([cipherBuf], { type: 'application/octet-stream' }),
    isEncrypted: true,
    ivBase64: uint8ArrayToBase64(iv),
  };
}

/**
 * Déchiffre un ArrayBuffer AES-256-GCM en URL audio locale lisible par le lecteur ClipTok.
 */
export async function decryptVoiceBufferToObjectUrl(
  cipherBuf: ArrayBuffer,
  base64Key: string,
  ivBase64: string,
  mimeType: string
): Promise<string> {
  if (!isWebCryptoAvailable()) {
    throw new Error('Le déchiffrement audio nécessite une connexion sécurisée HTTPS.');
  }
  const key = await importAesKey(base64Key);
  const iv = base64ToUint8Array(ivBase64);
  const plainBuf = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    cipherBuf
  );
  const safeMime = mimeType && mimeType.startsWith('audio/') ? mimeType : 'audio/webm';
  const blob = new Blob([plainBuf], { type: safeMime });
  return URL.createObjectURL(blob);
}
