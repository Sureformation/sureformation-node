/** An RFC 7807 problem document: {type, title, status, detail, code, request_id} plus `errors` on a 422. */
export interface ProblemBody {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  code?: string;
  request_id?: string;
  errors?: Record<string, string[]>;
  [key: string]: unknown;
}

/** Base class for every error the SDK throws. */
export class SureformationError extends Error {
  /** The problem type URL. */
  readonly type: string | null;
  /** The stable code to branch on, for example `formation_not_editable`. */
  readonly code: string | null;
  readonly title: string | null;
  readonly detail: string | null;
  readonly requestId: string | null;
  readonly status: number | null;
  /** Field errors of a 422 validation_failed, keyed by field. */
  readonly errors: Record<string, string[]>;
  readonly problem: ProblemBody;
  readonly headers: Record<string, string>;

  constructor(
    message: string,
    init: { problem?: ProblemBody; requestId?: string | null; status?: number | null; headers?: Record<string, string>; cause?: unknown } = {},
  ) {
    super(message);
    this.name = new.target.name;
    const problem = init.problem ?? {};
    this.problem = problem;
    this.type = problem.type ?? null;
    this.code = problem.code ?? null;
    this.title = problem.title ?? null;
    this.detail = problem.detail ?? null;
    this.requestId = init.requestId ?? null;
    this.status = init.status ?? null;
    this.errors = problem.errors && typeof problem.errors === 'object' ? problem.errors : {};
    this.headers = init.headers ?? {};
    if (init.cause !== undefined) {
      (this as { cause?: unknown }).cause = init.cause;
    }
  }

  /** Build the right subclass from a problem document. */
  static fromResponse(status: number, problem: ProblemBody, headers: Record<string, string> = {}): SureformationError {
    const code = problem.code ?? '';
    const ErrorClass: typeof SureformationError =
      IDEMPOTENCY_CODES.includes(code) ? IdempotencyError
        : status === 401 ? AuthenticationError
          : status === 402 ? PaymentFailedError
            : status === 403 ? PermissionError
              : status === 404 ? NotFoundError
                : status === 409 ? ConflictError
                  : status === 422 && code === 'validation_failed' ? ValidationError
                    : status === 429 ? RateLimitError
                      : status >= 500 ? ApiError
                        : InvalidRequestError;

    const base = problem.title ?? `Sure Formation API error (HTTP ${status})`;

    return new ErrorClass(problem.detail ? `${base} ${problem.detail}` : base, {
      problem,
      requestId: problem.request_id ?? headers['request-id'] ?? null,
      status,
      headers,
    });
  }
}

const IDEMPOTENCY_CODES = ['idempotency_key_reused', 'idempotency_in_progress', 'idempotency_key_required'];

/** The key is missing, wrong, expired or revoked (401). */
export class AuthenticationError extends SureformationError {}
/** The key cannot do this (403): missing_scope, ip_not_allowed, api_access_disabled, market_not_enabled. */
export class PermissionError extends SureformationError {}
/** Not found, or not yours (404). */
export class NotFoundError extends SureformationError {}
/** The resource is not in a state that allows this (409), for example formation_not_editable or order_not_payable. */
export class ConflictError extends SureformationError {}
/** The payment failed (402): insufficient_balance, no_card, card_declined, card_authentication_required. */
export class PaymentFailedError extends SureformationError {}
/** The request is not valid (422 validation_failed): see `errors`. */
export class ValidationError extends SureformationError {}
/** Any other refused request (other 4xx, for example 422 formation_not_ready). Read `code` and `detail`. */
export class InvalidRequestError extends SureformationError {}
/** The Idempotency-Key was reused with a different request, or the first request is still running. */
export class IdempotencyError extends SureformationError {}
/** Too many requests (429), after the SDK's own retries. */
export class RateLimitError extends SureformationError {
  get retryAfter(): number | null {
    const value = this.headers['retry-after'];
    return value !== undefined && /^\d+$/.test(value) ? Number(value) : null;
  }
}
/** Something went wrong on the Sure Formation side (5xx). */
export class ApiError extends SureformationError {}
/** No HTTP response: DNS, TLS, timeout, connection reset. */
export class ApiConnectionError extends SureformationError {}
/** A webhook signature is missing, malformed, too old or does not match. */
export class SignatureVerificationError extends SureformationError {}
