/**
 * Internal HTTP client used by every resource.
 *
 * - Native `fetch` (Node 18+) — zero runtime deps.
 * - Auto-retry on 429 (honors `Retry-After`) and 5xx (exponential backoff).
 * - Adds `User-Agent: jettson-node/<version>` and forwards an optional
 *   `X-Idempotency-Key` so callers can dedupe accidental retries on
 *   non-idempotent endpoints (spawn).
 * - Translates HTTP failures into the typed error hierarchy in `errors.ts`.
 *
 * The client intentionally does NOT support a custom fetch implementation
 * — when callers want testability we make the test mock `globalThis.fetch`
 * (Vitest's `vi.spyOn` works on the global directly). Adding an injection
 * point would invite divergence between prod and tests.
 */

import { JettsonError, JettsonNetworkError, errorFromResponse } from "./errors.js";

export const SDK_VERSION = "0.1.0";

export interface HttpClientOptions {
  apiKey: string;
  baseUrl: string;
  /** Max retries on 429 / 5xx. Total attempts = 1 + maxRetries. */
  maxRetries?: number;
  /** Initial backoff in ms for 5xx (doubles each retry). */
  initialBackoffMs?: number;
}

export interface RequestOptions {
  method: "GET" | "POST" | "DELETE" | "PUT" | "PATCH";
  path: string;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  idempotencyKey?: string;
}

export class HttpClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly maxRetries: number;
  private readonly initialBackoffMs: number;

  constructor(opts: HttpClientOptions) {
    if (!opts.apiKey) {
      throw new JettsonError({
        message: "Missing `apiKey` — pass one when constructing `new Jettson()`.",
        code: "missing_api_key",
        status: 0,
      });
    }
    this.apiKey = opts.apiKey;
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
    this.maxRetries = opts.maxRetries ?? 3;
    this.initialBackoffMs = opts.initialBackoffMs ?? 1_000;
  }

  async request<T>(req: RequestOptions): Promise<T> {
    const url = this.buildUrl(req.path, req.query);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      "User-Agent": `jettson-node/${SDK_VERSION}`,
      Accept: "application/json",
    };
    if (req.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (req.idempotencyKey) {
      headers["X-Idempotency-Key"] = req.idempotencyKey;
    }

    let lastError: JettsonError | null = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      let res: Response;
      try {
        res = await fetch(url, {
          method: req.method,
          headers,
          body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
        });
      } catch (err) {
        // Network-level failure. Retry once at most for these.
        lastError = new JettsonNetworkError(
          err instanceof Error ? err.message : "Network request failed",
        );
        if (attempt === 0 && this.maxRetries > 0) {
          await sleep(this.initialBackoffMs);
          continue;
        }
        throw lastError;
      }

      if (res.ok) {
        // 204 No Content — return undefined cast to T.
        if (res.status === 204) return undefined as T;
        const text = await res.text();
        if (text.length === 0) return undefined as T;
        try {
          return JSON.parse(text) as T;
        } catch {
          throw new JettsonError({
            message: "Server returned malformed JSON.",
            code: "invalid_response",
            status: res.status,
          });
        }
      }

      // Build a JettsonError from the body.
      const body = await safeJson(res);
      const error = errorFromResponse({
        status: res.status,
        body: body as {
          error?: {
            code?: string;
            message?: string;
            details?: Record<string, unknown>;
          };
        } | null,
        retryAfterHeader: res.headers.get("retry-after"),
      });
      lastError = error;

      // Retry rules.
      const retryable =
        (res.status === 429 && attempt < this.maxRetries) ||
        (res.status >= 500 && attempt < this.maxRetries);
      if (!retryable) throw error;

      const delayMs =
        res.status === 429
          ? Math.max(1, ("retryAfterSeconds" in error
              ? (error as { retryAfterSeconds: number }).retryAfterSeconds
              : 1)) * 1000
          : this.initialBackoffMs * 2 ** attempt;
      await sleep(delayMs);
    }
    // Shouldn't reach here, but keeps TypeScript happy.
    throw (
      lastError ??
      new JettsonError({
        message: "Request failed after retries.",
        code: "max_retries_exceeded",
        status: 0,
      })
    );
  }

  private buildUrl(
    path: string,
    query?: Record<string, string | number | boolean | undefined>,
  ): string {
    const url = `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    if (!query) return url;
    const search = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null) continue;
      search.append(k, String(v));
    }
    const qs = search.toString();
    return qs.length === 0 ? url : `${url}?${qs}`;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function safeJson(res: Response): Promise<unknown> {
  try {
    const text = await res.text();
    if (text.length === 0) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}
