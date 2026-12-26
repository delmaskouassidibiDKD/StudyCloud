/**
 * Native W3C WebAuthn Level 2 / FIDO2 Passkey cryptographic verification module
 * built exclusively on WebCrypto (crypto.subtle) — zero third-party dependencies.
 * Supports ES256 (ECDSA P-256 + SHA-256, alg -7) and RS256 (RSASSA-PKCS1-v1_5 + SHA-256, alg -257).
 */

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(input: string): Uint8Array {
  const clean = String(input || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
  const binary = atob(clean + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function generateWebAuthnChallenge(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

// ---------------------------------------------------------------------------
// Minimal, bounds-checked CBOR decoder (RFC 8949 subset for WebAuthn authData)
// ---------------------------------------------------------------------------
function readCborUint(data: Uint8Array, offset: number, additionalInfo: number): { value: number; offset: number } {
  if (additionalInfo < 24) return { value: additionalInfo, offset };
  if (additionalInfo === 24) {
    if (offset + 1 > data.length) throw new Error('CBOR_EOF');
    return { value: data[offset], offset: offset + 1 };
  }
  if (additionalInfo === 25) {
    if (offset + 2 > data.length) throw new Error('CBOR_EOF');
    const view = new DataView(data.buffer, data.byteOffset + offset, 2);
    return { value: view.getUint16(0, false), offset: offset + 2 };
  }
  if (additionalInfo === 26) {
    if (offset + 4 > data.length) throw new Error('CBOR_EOF');
    const view = new DataView(data.buffer, data.byteOffset + offset, 4);
    return { value: view.getUint32(0, false), offset: offset + 4 };
  }
  if (additionalInfo === 27) {
    if (offset + 8 > data.length) throw new Error('CBOR_EOF');
    const view = new DataView(data.buffer, data.byteOffset + offset, 8);
    const hi = view.getUint32(0, false);
    const lo = view.getUint32(4, false);
    return { value: hi * 0x100000000 + lo, offset: offset + 8 };
  }
  throw new Error('CBOR_UNSUPPORTED_LEN');
}

export function decodeCbor(data: Uint8Array, startOffset = 0, depth = 0): { value: any; offset: number } {
  if (depth > 16) throw new Error('CBOR_MAX_DEPTH');
  if (startOffset >= data.length) throw new Error('CBOR_EOF');

  const initial = data[startOffset];
  const majorType = initial >> 5;
  const additionalInfo = initial & 0x1f;
  let offset = startOffset + 1;

  if (majorType === 0) {
    return readCborUint(data, offset, additionalInfo);
  }
  if (majorType === 1) {
    const res = readCborUint(data, offset, additionalInfo);
    return { value: -1 - res.value, offset: res.offset };
  }
  if (majorType === 2) {
    const lenRes = readCborUint(data, offset, additionalInfo);
    offset = lenRes.offset;
    if (offset + lenRes.value > data.length) throw new Error('CBOR_BYTES_EOF');
    return { value: data.slice(offset, offset + lenRes.value), offset: offset + lenRes.value };
  }
  if (majorType === 3) {
    const lenRes = readCborUint(data, offset, additionalInfo);
    offset = lenRes.offset;
    if (offset + lenRes.value > data.length) throw new Error('CBOR_STR_EOF');
    const str = new TextDecoder().decode(data.slice(offset, offset + lenRes.value));
    return { value: str, offset: offset + lenRes.value };
  }
  if (majorType === 4) {
    const lenRes = readCborUint(data, offset, additionalInfo);
    offset = lenRes.offset;
    if (lenRes.value > 256) throw new Error('CBOR_ARR_TOO_LARGE');
    const arr: any[] = [];
    for (let i = 0; i < lenRes.value; i++) {
      const item = decodeCbor(data, offset, depth + 1);
      arr.push(item.value);
      offset = item.offset;
    }
    return { value: arr, offset };
  }
  if (majorType === 5) {
    const lenRes = readCborUint(data, offset, additionalInfo);
    offset = lenRes.offset;
    if (lenRes.value > 256) throw new Error('CBOR_MAP_TOO_LARGE');
    const map = new Map<any, any>();
    for (let i = 0; i < lenRes.value; i++) {
      const k = decodeCbor(data, offset, depth + 1);
      const v = decodeCbor(data, k.offset, depth + 1);
      map.set(k.value, v.value);
      offset = v.offset;
    }
    return { value: map, offset };
  }
  if (majorType === 6) {
    const tagRes = readCborUint(data, offset, additionalInfo);
    return decodeCbor(data, tagRes.offset, depth + 1);
  }
  if (majorType === 7) {
    if (additionalInfo === 20) return { value: false, offset };
    if (additionalInfo === 21) return { value: true, offset };
    if (additionalInfo === 22) return { value: null, offset };
    if (additionalInfo === 23) return { value: undefined, offset };
    if (additionalInfo === 25) return { value: 0, offset: offset + 2 };
    if (additionalInfo === 26) return { value: 0, offset: offset + 4 };
    if (additionalInfo === 27) return { value: 0, offset: offset + 8 };
    throw new Error('CBOR_UNSUPPORTED_SIMPLE');
  }

  throw new Error('CBOR_UNSUPPORTED_MAJOR');
}

// ---------------------------------------------------------------------------
// ASN.1 DER helpers & COSE Public Key -> SPKI DER conversion
// ---------------------------------------------------------------------------
function encodeDerLength(len: number): Uint8Array {
  if (len < 0x80) return new Uint8Array([len]);
  if (len < 0x100) return new Uint8Array([0x81, len]);
  return new Uint8Array([0x82, (len >> 8) & 0xff, len & 0xff]);
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function encodeDerInteger(raw: Uint8Array): Uint8Array {
  let start = 0;
  while (start < raw.length - 1 && raw[start] === 0) start++;
  let body = raw.slice(start);
  if (body.length === 0) body = new Uint8Array([0]);
  if (body[0] & 0x80) {
    body = concatBytes(new Uint8Array([0x00]), body);
  }
  return concatBytes(new Uint8Array([0x02]), encodeDerLength(body.length), body);
}

function encodeDerSequence(content: Uint8Array): Uint8Array {
  return concatBytes(new Uint8Array([0x30]), encodeDerLength(content.length), content);
}

function encodeDerBitString(content: Uint8Array): Uint8Array {
  const body = concatBytes(new Uint8Array([0x00]), content);
  return concatBytes(new Uint8Array([0x03]), encodeDerLength(body.length), body);
}

// Exact 27-byte SPKI header for uncompressed ECDSA P-256 (secp256r1) public key
const EC_P256_SPKI_PREFIX = new Uint8Array([
  0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
  0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, 0x04,
]);

// AlgorithmIdentifier SEQUENCE { rsaEncryption OID (1.2.840.113549.1.1.1), NULL }
const RSA_ALGO_ID = new Uint8Array([
  0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
]);

export function coseKeyToSpki(coseMap: Map<any, any>): { alg: number; spkiBytes: Uint8Array } {
  const kty = coseMap.get(1);
  const alg = Number(coseMap.get(3));

  // EC2 (P-256 / ES256)
  if (kty === 2 && alg === -7) {
    const crv = coseMap.get(-1);
    const x = coseMap.get(-2);
    const y = coseMap.get(-3);
    if (crv !== 1 || !(x instanceof Uint8Array) || !(y instanceof Uint8Array)) {
      throw new Error('UNSUPPORTED_EC_KEY');
    }
    if (x.length !== 32 || y.length !== 32) {
      throw new Error('INVALID_P256_COORDINATES');
    }
    return { alg: -7, spkiBytes: concatBytes(EC_P256_SPKI_PREFIX, x, y) };
  }

  // RSA (RS256)
  if (kty === 3 && alg === -257) {
    const n = coseMap.get(-1);
    const e = coseMap.get(-2);
    if (!(n instanceof Uint8Array) || !(e instanceof Uint8Array) || n.length < 128) {
      throw new Error('INVALID_RSA_KEY');
    }
    const rsaPubSeq = encodeDerSequence(concatBytes(encodeDerInteger(n), encodeDerInteger(e)));
    const spkiBytes = encodeDerSequence(concatBytes(RSA_ALGO_ID, encodeDerBitString(rsaPubSeq)));
    return { alg: -257, spkiBytes };
  }

  throw new Error(`UNSUPPORTED_COSE_ALG_${alg}`);
}

/**
 * Converts a WebAuthn ASN.1 DER-encoded ECDSA P-256 signature into the 64-byte IEEE P1363 (r || s)
 * format required by WebCrypto crypto.subtle.verify('ECDSA', ...).
 */
export function derToRawEcdsaP256(der: Uint8Array): Uint8Array {
  if (der.length < 8 || der[0] !== 0x30) throw new Error('INVALID_DER_SIG');
  let offset = 1;
  let seqLen = der[offset++];
  if (seqLen & 0x80) {
    const numBytes = seqLen & 0x7f;
    if (numBytes === 0 || numBytes > 2 || offset + numBytes > der.length) throw new Error('INVALID_DER_LEN');
    seqLen = 0;
    for (let i = 0; i < numBytes; i++) {
      seqLen = (seqLen << 8) | der[offset++];
    }
  }
  if (offset + seqLen !== der.length) throw new Error('INVALID_DER_SEQ_BOUNDS');
  const seqEnd = offset + seqLen;

  const readInt32 = (): Uint8Array => {
    if (offset >= seqEnd || der[offset++] !== 0x02) throw new Error('INVALID_DER_INT_TAG');
    if (offset >= seqEnd) throw new Error('INVALID_DER_INT_LEN');
    const intLen = der[offset++];
    if (intLen === 0 || offset + intLen > seqEnd) throw new Error('INVALID_DER_INT_BOUNDS');
    let slice = der.slice(offset, offset + intLen);
    offset += intLen;
    while (slice.length > 32 && slice[0] === 0x00) {
      slice = slice.slice(1);
    }
    if (slice.length > 32) throw new Error('INVALID_P256_SIG_COMPONENT');
    const padded = new Uint8Array(32);
    padded.set(slice, 32 - slice.length);
    return padded;
  };

  const r = readInt32();
  const s = readInt32();
  if (offset !== seqEnd) throw new Error('INVALID_DER_TRAILING_BYTES');
  return concatBytes(r, s);
}

async function importPasskeyCryptoKey(spkiBytes: Uint8Array, alg: number): Promise<CryptoKey> {
  const keyData = spkiBytes.buffer.slice(spkiBytes.byteOffset, spkiBytes.byteOffset + spkiBytes.byteLength) as ArrayBuffer;
  if (alg === -7) {
    return crypto.subtle.importKey('spki', keyData, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  }
  if (alg === -257) {
    return crypto.subtle.importKey(
      'spki',
      keyData,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
  }
  throw new Error(`UNSUPPORTED_ALG_${alg}`);
}

export async function verifyPasskeyRegistration(params: {
  clientDataJSONB64: string;
  attestationObjectB64: string;
  expectedChallenge: string;
  expectedOrigin: string;
  expectedRpId: string;
}): Promise<{
  credentialId: string;
  publicKeySpkiB64: string;
  publicKeyAlg: number;
  signCount: number;
}> {
  const clientDataBytes = base64UrlDecode(params.clientDataJSONB64);
  const clientData = JSON.parse(new TextDecoder().decode(clientDataBytes));

  if (clientData.type !== 'webauthn.create') {
    throw new Error('INVALID_CLIENT_DATA_TYPE');
  }
  const gotChallenge = new TextEncoder().encode(String(clientData.challenge || ''));
  const expChallenge = new TextEncoder().encode(params.expectedChallenge);
  if (!constantTimeEqualBytes(gotChallenge, expChallenge)) {
    throw new Error('CHALLENGE_MISMATCH');
  }
  if (String(clientData.origin || '') !== params.expectedOrigin) {
    throw new Error('ORIGIN_MISMATCH');
  }

  const attBytes = base64UrlDecode(params.attestationObjectB64);
  const decodedAtt = decodeCbor(attBytes, 0);
  if (!(decodedAtt.value instanceof Map)) {
    throw new Error('INVALID_ATTESTATION_OBJECT');
  }
  const authData = decodedAtt.value.get('authData');
  if (!(authData instanceof Uint8Array) || authData.length < 55) {
    throw new Error('INVALID_AUTH_DATA');
  }

  const expectedRpHash = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(params.expectedRpId))
  );
  if (!constantTimeEqualBytes(authData.slice(0, 32), expectedRpHash)) {
    throw new Error('RP_ID_HASH_MISMATCH');
  }

  const flags = authData[32];
  const userPresent = (flags & 0x01) !== 0;
  const userVerified = (flags & 0x04) !== 0;
  const attestedDataIncluded = (flags & 0x40) !== 0;
  if (!userPresent || !userVerified || !attestedDataIncluded) {
    throw new Error('AUTH_FLAGS_INVALID');
  }

  const view = new DataView(authData.buffer, authData.byteOffset, authData.byteLength);
  const signCount = view.getUint32(33, false);

  // Attested Credential Data: AAGUID (16 bytes: 37..53), credIdLen (2 bytes: 53..55)
  const credIdLen = view.getUint16(53, false);
  if (credIdLen === 0 || credIdLen > 1024 || 55 + credIdLen >= authData.length) {
    throw new Error('INVALID_CREDENTIAL_ID_LEN');
  }
  const credIdBytes = authData.slice(55, 55 + credIdLen);
  const credentialId = base64UrlEncode(credIdBytes);

  const coseDecoded = decodeCbor(authData, 55 + credIdLen);
  if (!(coseDecoded.value instanceof Map)) {
    throw new Error('INVALID_COSE_PUBLIC_KEY');
  }
  const { alg, spkiBytes } = coseKeyToSpki(coseDecoded.value);

  // Confirm key imports cleanly into WebCrypto before persisting in D1
  await importPasskeyCryptoKey(spkiBytes, alg);

  return {
    credentialId,
    publicKeySpkiB64: base64UrlEncode(spkiBytes),
    publicKeyAlg: alg,
    signCount,
  };
}

export async function verifyPasskeyAssertion(params: {
  clientDataJSONB64: string;
  authenticatorDataB64: string;
  signatureB64: string;
  expectedChallenge: string;
  expectedOrigin: string;
  expectedRpId: string;
  storedPublicKeySpkiB64: string;
  storedPublicKeyAlg: number;
  storedSignCount: number;
}): Promise<{ verified: boolean; newSignCount: number }> {
  const clientDataBytes = base64UrlDecode(params.clientDataJSONB64);
  const clientData = JSON.parse(new TextDecoder().decode(clientDataBytes));

  if (clientData.type !== 'webauthn.get') {
    throw new Error('INVALID_CLIENT_DATA_TYPE');
  }
  const gotChallenge = new TextEncoder().encode(String(clientData.challenge || ''));
  const expChallenge = new TextEncoder().encode(params.expectedChallenge);
  if (!constantTimeEqualBytes(gotChallenge, expChallenge)) {
    throw new Error('CHALLENGE_MISMATCH');
  }
  if (String(clientData.origin || '') !== params.expectedOrigin) {
    throw new Error('ORIGIN_MISMATCH');
  }

  const authData = base64UrlDecode(params.authenticatorDataB64);
  if (authData.length < 37) {
    throw new Error('INVALID_AUTH_DATA');
  }

  const expectedRpHash = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(params.expectedRpId))
  );
  if (!constantTimeEqualBytes(authData.slice(0, 32), expectedRpHash)) {
    throw new Error('RP_ID_HASH_MISMATCH');
  }

  const flags = authData[32];
  const userPresent = (flags & 0x01) !== 0;
  const userVerified = (flags & 0x04) !== 0;
  if (!userPresent || !userVerified) {
    throw new Error('USER_VERIFICATION_REQUIRED');
  }

  const view = new DataView(authData.buffer, authData.byteOffset, authData.byteLength);
  const newSignCount = view.getUint32(33, false);

  // W3C anti-clone check: if stored counter > 0, new counter MUST strictly increase (rejects reset-to-0 & replay)
  if (params.storedSignCount > 0 && newSignCount <= params.storedSignCount) {
    throw new Error('CLONED_AUTHENTICATOR_DETECTED');
  }

  const clientDataHash = new Uint8Array(
    await crypto.subtle.digest(
      'SHA-256',
      clientDataBytes.buffer.slice(clientDataBytes.byteOffset, clientDataBytes.byteOffset + clientDataBytes.byteLength) as ArrayBuffer
    )
  );
  const signedData = concatBytes(authData, clientDataHash);
  const signedBuf = signedData.buffer.slice(signedData.byteOffset, signedData.byteOffset + signedData.byteLength) as ArrayBuffer;

  const spkiBytes = base64UrlDecode(params.storedPublicKeySpkiB64);
  const cryptoKey = await importPasskeyCryptoKey(spkiBytes, params.storedPublicKeyAlg);
  const rawSignature = base64UrlDecode(params.signatureB64);

  let verified = false;
  if (params.storedPublicKeyAlg === -7) {
    const ieeeSig = derToRawEcdsaP256(rawSignature);
    const sigBuf = ieeeSig.buffer.slice(ieeeSig.byteOffset, ieeeSig.byteOffset + ieeeSig.byteLength) as ArrayBuffer;
    verified = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, cryptoKey, sigBuf, signedBuf);
  } else if (params.storedPublicKeyAlg === -257) {
    const sigBuf = rawSignature.buffer.slice(rawSignature.byteOffset, rawSignature.byteOffset + rawSignature.byteLength) as ArrayBuffer;
    verified = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, sigBuf, signedBuf);
  } else {
    throw new Error('UNSUPPORTED_ALG');
  }

  return { verified, newSignCount };
}
