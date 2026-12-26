/**
 * Client-side W3C WebAuthn / Passkey helper (Android, iPhone, Windows Hello, macOS Touch ID).
 * Converts base64url <-> ArrayBuffer and invokes navigator.credentials.create / get cleanly.
 */

export function isPasskeySupported(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.isSecureContext &&
      typeof window.PublicKeyCredential !== 'undefined' &&
      navigator.credentials &&
      typeof navigator.credentials.create === 'function' &&
      typeof navigator.credentials.get === 'function'
  );
}

export function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const clean = String(base64Url || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
  const binary = atob(clean + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function arrayBufferToBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function detectFriendlyDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Appareil personnel';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone (Face ID / Touch ID)';
  if (/iPad/i.test(ua)) return 'iPad (Face ID / Touch ID)';
  if (/Android/i.test(ua)) return 'Téléphone Android';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac (Touch ID)';
  if (/Windows/i.test(ua)) return 'PC Windows (Windows Hello)';
  if (/Linux/i.test(ua)) return 'Ordinateur Linux';
  return 'Appareil personnel';
}

export async function createBrowserPasskey(options: {
  challenge: string;
  rp: { name: string; id: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: PublicKeyCredentialParameters[];
  timeout?: number;
  excludeCredentials?: Array<{ id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }>;
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  attestation?: AttestationConveyancePreference;
}) {
  if (!isPasskeySupported()) {
    throw new Error('Votre navigateur ou appareil ne prend pas encore en charge les clés d’accès (Passkey).');
  }

  const publicKey: PublicKeyCredentialCreationOptions = {
    challenge: base64UrlToUint8Array(options.challenge) as BufferSource,
    rp: options.rp,
    user: {
      id: base64UrlToUint8Array(options.user.id) as BufferSource,
      name: options.user.name,
      displayName: options.user.displayName,
    },
    pubKeyCredParams: options.pubKeyCredParams,
    timeout: options.timeout || 300000,
    attestation: options.attestation || 'none',
    authenticatorSelection: options.authenticatorSelection || {
      residentKey: 'required',
      requireResidentKey: true,
      userVerification: 'required',
    },
    excludeCredentials: (options.excludeCredentials || []).map((c) => ({
      id: base64UrlToUint8Array(c.id) as BufferSource,
      type: 'public-key',
      transports: c.transports,
    })),
  };

  const cred = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
  if (!cred) {
    throw new Error('Création de la clé d’accès annulée.');
  }

  const resp = cred.response as AuthenticatorAttestationResponse;
  const transports =
    typeof resp.getTransports === 'function' ? resp.getTransports() : [];

  return {
    id: cred.id,
    rawId: arrayBufferToBase64Url(cred.rawId),
    type: cred.type,
    response: {
      clientDataJSON: arrayBufferToBase64Url(resp.clientDataJSON),
      attestationObject: arrayBufferToBase64Url(resp.attestationObject),
      transports,
    },
  };
}

export async function authenticateWithBrowserPasskey(options: {
  challenge: string;
  rpId: string;
  timeout?: number;
  userVerification?: UserVerificationRequirement;
  allowCredentials?: Array<{ id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }>;
}) {
  if (!isPasskeySupported()) {
    throw new Error('Votre navigateur ou appareil ne prend pas encore en charge la connexion par empreinte / Face ID.');
  }

  const publicKey: PublicKeyCredentialRequestOptions = {
    challenge: base64UrlToUint8Array(options.challenge) as BufferSource,
    rpId: options.rpId,
    timeout: options.timeout || 300000,
    userVerification: options.userVerification || 'required',
    ...(options.allowCredentials && options.allowCredentials.length > 0
      ? {
          allowCredentials: options.allowCredentials.map((c) => ({
            id: base64UrlToUint8Array(c.id) as BufferSource,
            type: 'public-key' as const,
            transports: c.transports,
          })),
        }
      : {}),
  };

  const cred = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
  if (!cred) {
    throw new Error('Connexion par clé d’accès annulée.');
  }

  const resp = cred.response as AuthenticatorAssertionResponse;
  return {
    id: cred.id,
    rawId: arrayBufferToBase64Url(cred.rawId),
    type: cred.type,
    response: {
      clientDataJSON: arrayBufferToBase64Url(resp.clientDataJSON),
      authenticatorData: arrayBufferToBase64Url(resp.authenticatorData),
      signature: arrayBufferToBase64Url(resp.signature),
      userHandle: resp.userHandle ? arrayBufferToBase64Url(resp.userHandle) : null,
    },
  };
}

export function mapWebAuthnErrorToFrench(err: any): string {
  const name = String(err?.name || '');
  const msg = String(err?.message || '');
  if (name === 'NotAllowedError') {
    return 'Vérification annulée ou aucune clé d’accès enregistrée sur cet appareil pour StudyCloud.';
  }
  if (name === 'InvalidStateError') {
    return 'Cet appareil possède déjà une clé d’accès enregistrée pour votre compte.';
  }
  if (name === 'SecurityError') {
    return 'Clé d’accès bloquée : vérifiez que vous êtes bien sur l’adresse officielle studycloud.dkd-technologies.com.';
  }
  if (name === 'NotSupportedError') {
    return 'Votre appareil ne dispose pas encore de verrouillage biométrique ou PIN compatible.';
  }
  return msg || 'Impossible d’utiliser la clé d’accès sur cet appareil.';
}
