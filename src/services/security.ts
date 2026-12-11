export const PBKDF2_ITERATIONS = 600_000;
export const SECURITY_SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 小時自動失效
export const MAX_AUTH_FAILURES = 5;
export const AUTH_LOCKOUT_MS = 15 * 60 * 1000; // 連續失敗 5 次鎖定 15 分鐘

const SESSION_KEY = 'para_security_session_v1';
const LOCKOUT_KEY = 'para_security_lockout_v1';

export interface ParaSecurityConfig {
  version: 1;
  iterations: number;
  pwSaltHex: string;
  pwVerifierHex: string;
  encSaltHex: string;
  totpIvHex: string;
  totpCipherHex: string;
  recoveryCodeHashes: string[];
  updatedAt: string;
}

interface LockoutState {
  failures: number;
  lockedUntil: number;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function randomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  window.crypto.getRandomValues(buf);
  return buf;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const data =
    typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const buf = new Uint8Array(data).buffer;
  const digest = await window.crypto.subtle.digest('SHA-256', buf);
  return bytesToHex(new Uint8Array(digest));
}

async function derivePbkdf2Raw(
  password: string,
  saltHex: string,
  iterations: number
): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const bits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: new Uint8Array(saltBytes).buffer,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return new Uint8Array(bits);
}

async function deriveAesKeyFromPassword(
  password: string,
  encSaltHex: string,
  iterations: number
): Promise<CryptoKey> {
  const raw = await derivePbkdf2Raw(password, encSaltHex, iterations);
  return window.crypto.subtle.importKey(
    'raw',
    new Uint8Array(raw).buffer,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt']
  );
}

export function generateTotpBase32Secret(byteLength = 20): string {
  const bytes = randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32ToBytes(base32: string): Uint8Array {
  const clean = base32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

async function generateTotpCodeForCounter(
  secretBase32: string,
  counter: number
): Promise<string> {
  const keyBytes = base32ToBytes(secretBase32);
  const hmacKey = await window.crypto.subtle.importKey(
    'raw',
    new Uint8Array(keyBytes).buffer,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );

  const counterBuf = new ArrayBuffer(8);
  const view = new DataView(counterBuf);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  view.setUint32(0, high, false);
  view.setUint32(4, low, false);

  const sig = new Uint8Array(
    await window.crypto.subtle.sign('HMAC', hmacKey, counterBuf)
  );
  const offset = sig[sig.length - 1] & 0x0f;
  const binary =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export async function verifyTotpCode(
  secretBase32: string,
  inputCode: string
): Promise<boolean> {
  const clean = inputCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  const currentStep = Math.floor(Date.now() / 1000 / 30);
  for (const delta of [-1, 0, 1]) {
    const expected = await generateTotpCodeForCounter(
      secretBase32,
      currentStep + delta
    );
    if (constantTimeEqual(clean, expected)) {
      return true;
    }
  }
  return false;
}

export function buildTotpOtpAuthUri(
  secretBase32: string,
  accountLabel = 'PARA 個人工作空間'
): string {
  const issuer = encodeURIComponent('PARA Workspace');
  const label = encodeURIComponent(`PARA Workspace:${accountLabel}`);
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

export function generateRecoveryCodes(count = 6): string[] {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = randomBytes(12);
    const raw = Array.from(bytes)
      .map((b) => chars[b % chars.length])
      .join('');
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`);
  }
  return codes;
}

export async function createSecurityConfig(
  masterPassword: string,
  totpSecretBase32: string,
  recoveryCodes: string[]
): Promise<ParaSecurityConfig> {
  const pwSaltHex = bytesToHex(randomBytes(16));
  const derivedPw = await derivePbkdf2Raw(
    masterPassword,
    pwSaltHex,
    PBKDF2_ITERATIONS
  );
  const pwVerifierHex = await sha256Hex(derivedPw);

  const encSaltHex = bytesToHex(randomBytes(16));
  const aesKey = await deriveAesKeyFromPassword(
    masterPassword,
    encSaltHex,
    PBKDF2_ITERATIONS
  );
  const iv = randomBytes(12);
  const encrypted = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv).buffer },
    aesKey,
    new TextEncoder().encode(totpSecretBase32)
  );

  const recoveryCodeHashes = await Promise.all(
    recoveryCodes.map((c) => sha256Hex(c.trim().toUpperCase()))
  );

  return {
    version: 1,
    iterations: PBKDF2_ITERATIONS,
    pwSaltHex,
    pwVerifierHex,
    encSaltHex,
    totpIvHex: bytesToHex(iv),
    totpCipherHex: bytesToHex(new Uint8Array(encrypted)),
    recoveryCodeHashes,
    updatedAt: new Date().toISOString(),
  };
}

export async function verifySecurityCredentials(
  config: ParaSecurityConfig,
  masterPassword: string,
  secondFactorInput: string
): Promise<{ ok: boolean; updatedConfig?: ParaSecurityConfig; error?: string }> {
  const derivedPw = await derivePbkdf2Raw(
    masterPassword,
    config.pwSaltHex,
    config.iterations || PBKDF2_ITERATIONS
  );
  const candidateVerifier = await sha256Hex(derivedPw);
  if (!constantTimeEqual(candidateVerifier, config.pwVerifierHex)) {
    return { ok: false, error: '主管理密碼或第二因素驗證碼錯誤' };
  }

  const trimmedCode = secondFactorInput.trim().toUpperCase();

  // 檢查是否為 6 位數 TOTP
  if (/^\d{6}$/.test(trimmedCode.replace(/\s+/g, ''))) {
    try {
      const aesKey = await deriveAesKeyFromPassword(
        masterPassword,
        config.encSaltHex,
        config.iterations || PBKDF2_ITERATIONS
      );
      const ivBytes = hexToBytes(config.totpIvHex);
      const cipherBytes = hexToBytes(config.totpCipherHex);
      const decrypted = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: new Uint8Array(ivBytes).buffer },
        aesKey,
        new Uint8Array(cipherBytes).buffer
      );
      const secretBase32 = new TextDecoder().decode(decrypted);
      const validTotp = await verifyTotpCode(secretBase32, trimmedCode);
      if (validTotp) {
        return { ok: true };
      }
      return { ok: false, error: '6 位數動態驗證碼不正確或已過期，請重新輸入' };
    } catch {
      return { ok: false, error: '解密驗證金鑰失敗，請確認密碼正確' };
    }
  }

  // 檢查是否為單次緊急恢復碼 (XXXX-XXXX-XXXX)
  const recoveryHash = await sha256Hex(trimmedCode);
  const matchIdx = config.recoveryCodeHashes.findIndex((h) =>
    constantTimeEqual(h, recoveryHash)
  );
  if (matchIdx !== -1) {
    const nextHashes = config.recoveryCodeHashes.filter((_, i) => i !== matchIdx);
    return {
      ok: true,
      updatedConfig: {
        ...config,
        recoveryCodeHashes: nextHashes,
        updatedAt: new Date().toISOString(),
      },
    };
  }

  return { ok: false, error: '請輸入正確的 6 位數動態驗證碼或單次緊急恢復碼' };
}

export function isSecuritySessionValid(): boolean {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { expiresAt?: number };
    if (!parsed.expiresAt || Date.now() >= parsed.expiresAt) {
      sessionStorage.removeItem(SESSION_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function grantSecuritySession(): void {
  sessionStorage.setItem(
    SESSION_KEY,
    JSON.stringify({ expiresAt: Date.now() + SECURITY_SESSION_TTL_MS })
  );
}

export function clearSecuritySession(): void {
  sessionStorage.removeItem(SESSION_KEY);
}

export function readLockoutState(): LockoutState {
  try {
    const raw = localStorage.getItem(LOCKOUT_KEY);
    if (!raw) return { failures: 0, lockedUntil: 0 };
    const parsed = JSON.parse(raw) as Partial<LockoutState>;
    const lockedUntil = Number(parsed.lockedUntil || 0);
    if (lockedUntil > 0 && Date.now() >= lockedUntil) {
      localStorage.removeItem(LOCKOUT_KEY);
      return { failures: 0, lockedUntil: 0 };
    }
    return {
      failures: Number(parsed.failures || 0),
      lockedUntil,
    };
  } catch {
    return { failures: 0, lockedUntil: 0 };
  }
}

export function recordAuthFailure(): LockoutState {
  const current = readLockoutState();
  const nextFailures = current.failures + 1;
  const lockedUntil =
    nextFailures >= MAX_AUTH_FAILURES ? Date.now() + AUTH_LOCKOUT_MS : 0;
  const next: LockoutState = { failures: nextFailures, lockedUntil };
  localStorage.setItem(LOCKOUT_KEY, JSON.stringify(next));
  return next;
}

export function resetAuthFailures(): void {
  localStorage.removeItem(LOCKOUT_KEY);
}

// ── 單一項目進入密碼保護（專案 / 領域 / 資源） ──
const ITEM_LOCK_ITERATIONS = 100_000;

export async function createItemLockCredentials(password: string): Promise<{
  lockPasswordHash: string;
  lockPasswordSalt: string;
}> {
  const saltHex = bytesToHex(randomBytes(16));
  const rawHash = await derivePbkdf2Raw(
    password,
    saltHex,
    ITEM_LOCK_ITERATIONS
  );
  return {
    lockPasswordHash: bytesToHex(rawHash),
    lockPasswordSalt: saltHex,
  };
}

export async function verifyItemLockPassword(
  password: string,
  hashHex: string,
  saltHex: string
): Promise<boolean> {
  if (!password || !hashHex || !saltHex) return false;
  try {
    const rawHash = await derivePbkdf2Raw(
      password,
      saltHex,
      ITEM_LOCK_ITERATIONS
    );
    return constantTimeEqual(bytesToHex(rawHash), hashHex);
  } catch {
    return false;
  }
}
