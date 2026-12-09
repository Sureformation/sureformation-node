import { SignatureVerificationError } from './errors.js';
import type { WebhookEvent } from './types.js';

/**
 * Sureformation-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>" keyed with the endpoint secret>.
 * Uses Web Crypto, so it runs on Node 18+, Deno, Bun, Cloudflare Workers and Vercel Edge.
 * Always pass the RAW body (string or bytes), never JSON.stringify(req.body).
 */
export const SIGNATURE_HEADER = 'Sureformation-Signature';
export const EVENT_ID_HEADER = 'Sureformation-Event-Id';
export const EVENT_TYPE_HEADER = 'Sureformation-Event-Type';
export const DEFAULT_TOLERANCE_SECONDS = 300;

export interface VerifyOptions {
  /** Seconds; 0 turns the check off. Default 300. */
  tolerance?: number;
  /** Unix seconds, for tests. */
  now?: number;
}

const encoder = new TextEncoder();

function subtle(): SubtleCrypto {
  const s = (globalThis.crypto as Crypto | undefined)?.subtle;
  if (!s) {
    throw new Error('Web Crypto (globalThis.crypto.subtle) is not available. Use Node 18+.');
  }
  return s;
}

function toBytes(payload: string | Uint8Array | ArrayBuffer): Uint8Array {
  if (typeof payload === 'string') return encoder.encode(payload);
  return payload instanceof Uint8Array ? payload : new Uint8Array(payload);
}

function toText(payload: string | Uint8Array | ArrayBuffer): string {
  return typeof payload === 'string' ? payload : new TextDecoder().decode(toBytes(payload));
}

/** Hex HMAC-SHA256 of "<timestamp>.<payload>". */
export async function sign(payload: string | Uint8Array | ArrayBuffer, secret: string, timestamp: number): Promise<string> {
  const key = await subtle().importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const body = toBytes(payload);
  const prefix = encoder.encode(`${timestamp}.`);
  const message = new Uint8Array(prefix.length + body.length);
  message.set(prefix, 0);
  message.set(body, prefix.length);
  const mac = new Uint8Array(await subtle().sign('HMAC', key, message));
  return [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time comparison of two strings. */
export function timingSafeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/** Throws SignatureVerificationError unless the header matches the payload. */
export async function verifySignature(payload: string | Uint8Array | ArrayBuffer, header: string | null | undefined, secret: string, options: VerifyOptions = {}): Promise<void> {
  if (!secret) throw new SignatureVerificationError('No webhook signing secret was given.');
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of (header ?? '').split(',')) {
    const [name, value = ''] = part.trim().split(/=(.*)/s, 2) as [string, string?];
    if (name === 't' && /^\d+$/.test(value)) timestamp = Number(value);
    else if (name === 'v1' && value) signatures.push(value.toLowerCase());
  }
  if (timestamp === null || signatures.length === 0) {
    throw new SignatureVerificationError('The Sureformation-Signature header is missing or malformed.');
  }
  const tolerance = options.tolerance ?? DEFAULT_TOLERANCE_SECONDS;
  const now = options.now ?? Math.floor(Date.now() / 1000);
  if (tolerance > 0 && Math.abs(now - timestamp) > tolerance) {
    throw new SignatureVerificationError('The webhook timestamp is outside the tolerance window.');
  }
  const expected = await sign(payload, secret, timestamp);
  let matched = false;
  for (const signature of signatures) {
    matched = timingSafeEqual(expected, signature) || matched;
  }
  if (!matched) throw new SignatureVerificationError('No signature matches the payload.');
}

export async function isValidSignature(payload: string | Uint8Array | ArrayBuffer, header: string | null | undefined, secret: string, options: VerifyOptions = {}): Promise<boolean> {
  try {
    await verifySignature(payload, header, secret, options);
    return true;
  } catch {
    return false;
  }
}

/** Verify, then parse the event. */
export async function constructEvent<T = Record<string, unknown>>(payload: string | Uint8Array | ArrayBuffer, header: string | null | undefined, secret: string, options: VerifyOptions = {}): Promise<WebhookEvent<T>> {
  await verifySignature(payload, header, secret, options);
  let event: unknown;
  try {
    event = JSON.parse(toText(payload));
  } catch {
    throw new SignatureVerificationError('The webhook body is not JSON.');
  }
  if (!event || typeof event !== 'object' || typeof (event as { type?: unknown }).type !== 'string') {
    throw new SignatureVerificationError('The webhook body is not a Sureformation event.');
  }
  return event as WebhookEvent<T>;
}

/** Build a header, for your own tests. */
export async function generateTestHeader(payload: string, secret: string, timestamp = Math.floor(Date.now() / 1000)): Promise<string> {
  return `t=${timestamp},v1=${await sign(payload, secret, timestamp)}`;
}
