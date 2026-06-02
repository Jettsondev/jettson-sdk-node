/**
 * SDK error hierarchy.
 *
 * Every HTTP failure response from Jettson lands as one of these. The
 * server's `{ error: { code, message, details } }` envelope maps to
 * specific subclasses based on HTTP status + the `code` field — so
 * callers can `catch (e) { if (e instanceof JettsonRateLimitError) ... }`
 * without parsing the response body.
 *
 * `details` carries the structured context the API surfaces (e.g.
 * `{ used, limit, plan }` on quota errors). It's typed loosely on the
 * base class because each subclass narrows the useful fields.
 */

export class JettsonError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: Record<string, unknown> | undefined;
  constructor(opts: {
    message: string;
    code: string;
    status: number;
    details?: Record<string, unknown>;
  }) {
    super(opts.message);
    this.name = "JettsonError";
    this.code = opts.code;
    this.status = opts.status;
    this.details = opts.details;
  }
}

/** HTTP 401 — missing, expired, or revoked API key. */
export class JettsonAuthError extends JettsonError {
  constructor(opts: {
    message: string;
    code: string;
    details?: Record<string, unknown>;
  }) {
    super({ ...opts, status: 401 });
    this.name = "JettsonAuthError";
  }
}

/** HTTP 429 — per-key spawn rate cap exceeded. */
export class JettsonRateLimitError extends JettsonError {
  readonly retryAfterSeconds: number;
  constructor(opts: {
    message: string;
    code: string;
    retryAfterSeconds: number;
    details?: Record<string, unknown>;
  }) {
    super({ ...opts, status: 429 });
    this.name = "JettsonRateLimitError";
    this.retryAfterSeconds = opts.retryAfterSeconds;
  }
}

/** HTTP 402 — plan quota hit (memory pool, agent-hours, etc). */
export class JettsonQuotaExceededError extends JettsonError {
  readonly used: number;
  readonly limit: number;
  readonly plan: string;
  constructor(opts: {
    message: string;
    code: string;
    used: number;
    limit: number;
    plan: string;
    details?: Record<string, unknown>;
  }) {
    super({ ...opts, status: 402 });
    this.name = "JettsonQuotaExceededError";
    this.used = opts.used;
    this.limit = opts.limit;
    this.plan = opts.plan;
  }
}

/** HTTP 400 — body or query failed validation. */
export class JettsonValidationError extends JettsonError {
  constructor(opts: {
    message: string;
    code: string;
    details?: Record<string, unknown>;
  }) {
    super({ ...opts, status: 400 });
    this.name = "JettsonValidationError";
  }
}

/** HTTP 404 — resource doesn't exist (or doesn't belong to the caller). */
export class JettsonNotFoundError extends JettsonError {
  constructor(opts: {
    message: string;
    code: string;
    details?: Record<string, unknown>;
  }) {
    super({ ...opts, status: 404 });
    this.name = "JettsonNotFoundError";
  }
}

/** HTTP 5xx — transient server-side issue. SDK retries automatically. */
export class JettsonServerError extends JettsonError {
  constructor(opts: {
    message: string;
    code: string;
    status: number;
    details?: Record<string, unknown>;
  }) {
    super(opts);
    this.name = "JettsonServerError";
  }
}

/** Network connection failure — could not reach the API at all. */
export class JettsonNetworkError extends JettsonError {
  constructor(message: string) {
    super({ message, code: "network_error", status: 0 });
    this.name = "JettsonNetworkError";
  }
}

/** `agents.wait()` timed out without reaching a terminal status. */
export class AgentTimeoutError extends JettsonError {
  readonly agentId: string;
  readonly elapsedMs: number;
  constructor(agentId: string, elapsedMs: number) {
    super({
      message: `Agent ${agentId} did not reach a terminal state within ${elapsedMs}ms.`,
      code: "agent_timeout",
      status: 0,
    });
    this.name = "AgentTimeoutError";
    this.agentId = agentId;
    this.elapsedMs = elapsedMs;
  }
}

/**
 * Translate a parsed server error response (or a thrown network error)
 * into the right subclass. Called by the HTTP client; users don't need
 * to invoke this directly.
 */
export function errorFromResponse(input: {
  status: number;
  body: { error?: { code?: string; message?: string; details?: Record<string, unknown> } } | null;
  retryAfterHeader: string | null;
}): JettsonError {
  const status = input.status;
  const code = input.body?.error?.code ?? "unknown_error";
  const message =
    input.body?.error?.message ?? `Request failed with status ${status}`;
  const details = input.body?.error?.details;

  // Quota errors (402) — carry used/limit/plan in details.
  if (status === 402) {
    return new JettsonQuotaExceededError({
      message,
      code,
      used: numField(details, "used") ?? 0,
      limit: numField(details, "limit") ?? numField(details, "limitHours") ?? 0,
      plan: strField(details, "plan") ?? "unknown",
      details,
    });
  }
  if (status === 401) return new JettsonAuthError({ message, code, details });
  if (status === 404) return new JettsonNotFoundError({ message, code, details });
  if (status === 400 || status === 422) {
    return new JettsonValidationError({ message, code, details });
  }
  if (status === 429) {
    const retryAfter = parseRetryAfter(input.retryAfterHeader, details);
    return new JettsonRateLimitError({
      message,
      code,
      retryAfterSeconds: retryAfter,
      details,
    });
  }
  if (status >= 500) {
    return new JettsonServerError({ message, code, status, details });
  }
  // Everything else — keep the original shape; bare JettsonError.
  return new JettsonError({ message, code, status, details });
}

function parseRetryAfter(
  header: string | null,
  details: Record<string, unknown> | undefined,
): number {
  if (header) {
    const n = Number.parseInt(header, 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const detail = numField(details, "retryAfterSeconds");
  return detail ?? 1;
}

function numField(
  obj: Record<string, unknown> | undefined,
  key: string,
): number | null {
  const v = obj?.[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function strField(
  obj: Record<string, unknown> | undefined,
  key: string,
): string | null {
  const v = obj?.[key];
  return typeof v === "string" ? v : null;
}
