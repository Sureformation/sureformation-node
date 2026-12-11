import { ApiConnectionError, SureformationError, type ProblemBody } from './errors.js';

export const VERSION = '0.3.0';
export const LIVE_BASE_URL = 'https://api.sureformation.co.uk/v1';
export const SANDBOX_BASE_URL = 'https://api-sandbox.sureformation.co.uk/v1';

/** The base URL for a key: sf_live_ uses the live host, sf_test_ the sandbox host. */
export function baseUrlFor(key: string): string {
  return key.startsWith('sf_live_') ? LIVE_BASE_URL : SANDBOX_BASE_URL;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface ClientOptions {
  /** Default: the live host for sf_live_ keys, the sandbox host for sf_test_ keys. */
  baseUrl?: string;
  /** Per-attempt timeout in milliseconds. Default 30000. */
  timeout?: number;
  /** Retries on 429, 5xx and network errors. Default 2. */
  maxRetries?: number;
  /** Longest wait between retries in milliseconds, also caps Retry-After. Default 30000. */
  maxRetryDelay?: number;
  /** A fetch implementation. Default globalThis.fetch (Node 18+). */
  fetch?: FetchLike;
  /** Extra headers on every request. */
  headers?: Record<string, string>;
  /** Appended to the User-Agent. */
  userAgent?: string;
  /** For tests: replaces the wait between retries. */
  sleep?: (ms: number) => Promise<void>;
}

export interface RequestOptions {
  /** Your own Idempotency-Key for a POST. Pass null to send none. Default: a new UUID, reused across retries. */
  idempotencyKey?: string | null;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Send the body as multipart/form-data instead of JSON (file uploads). */
  formData?: FormData;
  /** Return the response body as an ArrayBuffer instead of parsing JSON (document downloads). */
  binary?: boolean;
}

export type Query = Record<string, string | number | boolean | null | undefined>;

export interface RawResponse<T = unknown> {
  status: number;
  body: T;
  headers: Record<string, string>;
}

const RETRYABLE = new Set([429, 500, 502, 503, 504]);

export function uuid(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) {
    return c.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (c?.getRandomValues) {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** @internal Sends requests with auth, JSON, retries and idempotency keys. */
export class Transport {
  readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeout: number;
  private readonly maxRetries: number;
  private readonly maxRetryDelay: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly token: string, private readonly options: ClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? baseUrlFor(token)).replace(/\/+$/, '');
    const f = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
    if (!f) {
      throw new Error('No fetch available. Use Node 18+ or pass options.fetch.');
    }
    this.fetchImpl = f;
    this.timeout = options.timeout ?? 30_000;
    this.maxRetries = Math.max(0, options.maxRetries ?? 2);
    this.maxRetryDelay = options.maxRetryDelay ?? 30_000;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  async request<T = unknown>(method: string, path: string, query?: Query, body?: unknown, opts: RequestOptions = {}): Promise<RawResponse<T>> {
    method = method.toUpperCase();
    let url = /^https?:\/\//.test(path) ? path : `${this.baseUrl}/${path.replace(/^\/+/, '')}`;
    if (query) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null) continue;
        params.append(key, String(value));
      }
      const qs = params.toString();
      if (qs) url += (url.includes('?') ? '&' : '?') + qs;
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
      Accept: 'application/json',
      'User-Agent': `sureformation-node/${VERSION}${this.options.userAgent ? ' ' + this.options.userAgent : ''}`,
      ...this.options.headers,
    };
    if (method === 'POST') {
      const key = opts.idempotencyKey === undefined ? uuid() : opts.idempotencyKey;
      if (key) headers['Idempotency-Key'] = key;
    }
    let payload: string | FormData | undefined;
    if (opts.formData) {
      payload = opts.formData;
    } else if (body !== undefined || ['POST', 'PUT', 'PATCH'].includes(method)) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body ?? {});
    }
    Object.assign(headers, opts.headers);

    for (let attempt = 0; ; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeout);
      const onAbort = () => controller.abort();
      opts.signal?.addEventListener('abort', onAbort, { once: true });
      let response: Response;
      try {
        response = await this.fetchImpl(url, { method, headers, body: payload, signal: controller.signal, redirect: 'manual' });
      } catch (error) {
        clearTimeout(timer);
        opts.signal?.removeEventListener('abort', onAbort);
        if (opts.signal?.aborted) {
          throw new ApiConnectionError('The request was aborted.', { cause: error });
        }
        if (attempt < this.maxRetries) {
          await this.sleep(this.backoff(attempt, null));
          continue;
        }
        throw new ApiConnectionError(`Could not reach the Sureformation API: ${(error as Error)?.message ?? error}`, { cause: error });
      }
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);

      if (RETRYABLE.has(response.status) && attempt < this.maxRetries) {
        await this.sleep(this.backoff(attempt, response.headers.get('retry-after')));
        continue;
      }

      return this.decode<T>(response, opts.binary === true);
    }
  }

  private async decode<T>(response: Response, binary = false): Promise<RawResponse<T>> {
    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    if (binary && response.status < 400) {
      return { status: response.status, body: (await response.arrayBuffer()) as T, headers };
    }
    const text = await response.text();
    let parsed: unknown = {};
    if (text !== '') {
      try {
        parsed = JSON.parse(text);
      } catch {
        if (response.status >= 400) {
          throw SureformationError.fromResponse(response.status, { title: `Unexpected non-JSON response (HTTP ${response.status}).` }, headers);
        }
      }
    }
    if (response.status >= 400) {
      throw SureformationError.fromResponse(response.status, parsed && typeof parsed === 'object' ? (parsed as ProblemBody) : {}, headers);
    }
    return { status: response.status, body: parsed as T, headers };
  }

  private backoff(attempt: number, retryAfter: string | null): number {
    if (retryAfter && /^\d+(\.\d+)?$/.test(retryAfter)) {
      return Math.min(this.maxRetryDelay, Number(retryAfter) * 1000);
    }
    const base = Math.min(8000, 500 * 2 ** attempt);
    return Math.min(this.maxRetryDelay, base / 2 + Math.random() * (base / 2));
  }
}
