import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Jettson,
  JettsonAuthError,
  JettsonError,
  JettsonNetworkError,
  JettsonNotFoundError,
  JettsonQuotaExceededError,
  JettsonRateLimitError,
  JettsonServerError,
  JettsonValidationError,
} from "../src/index.js";

const BASE = "https://test.jettson.invalid/api/v1";

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function once(handler: () => Response | Promise<Response>): void {
  vi.stubGlobal("fetch", vi.fn(handler));
}

describe("HTTP status → error class mapping", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it("401 → JettsonAuthError with the right code", async () => {
    once(() => json({ error: { code: "invalid_api_key", message: "no" } }, 401));
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    try {
      await j.agents.get("ag_x");
      expect.fail("expected throw");
    } catch (err) {
      expect(err).toBeInstanceOf(JettsonAuthError);
      expect((err as JettsonAuthError).code).toBe("invalid_api_key");
      expect((err as JettsonAuthError).status).toBe(401);
    }
  });

  it("400 → JettsonValidationError", async () => {
    once(() => json({ error: { code: "invalid_task", message: "bad" } }, 400));
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    await expect(j.agents.spawn({ task: "" })).rejects.toBeInstanceOf(
      JettsonValidationError,
    );
  });

  it("402 → JettsonQuotaExceededError carries used/limit/plan", async () => {
    once(() =>
      json(
        {
          error: {
            code: "memory_quota_exceeded",
            message: "over",
            details: { used: 100, limit: 100, plan: "free" },
          },
        },
        402,
      ),
    );
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    try {
      await j.memory.put({ key: "k", value: "v" });
      expect.fail("expected throw");
    } catch (err) {
      expect(err).toBeInstanceOf(JettsonQuotaExceededError);
      const qe = err as JettsonQuotaExceededError;
      expect(qe.used).toBe(100);
      expect(qe.limit).toBe(100);
      expect(qe.plan).toBe("free");
    }
  });

  it("404 → JettsonNotFoundError on a non-memory.get path", async () => {
    once(() => json({ error: { code: "agent_not_found", message: "no" } }, 404));
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    await expect(j.agents.get("ag_missing")).rejects.toBeInstanceOf(
      JettsonNotFoundError,
    );
  });

  it("429 → JettsonRateLimitError honors Retry-After header", async () => {
    // Need maxRetries: 0 so we get the error instead of retrying.
    once(() =>
      json(
        { error: { code: "rate_limited", message: "slow" } },
        429,
        { "Retry-After": "7" },
      ),
    );
    const j = new Jettson({ apiKey: "k", baseUrl: BASE, maxRetries: 0 });
    try {
      await j.agents.spawn({ task: "t" });
      expect.fail("expected throw");
    } catch (err) {
      expect(err).toBeInstanceOf(JettsonRateLimitError);
      expect((err as JettsonRateLimitError).retryAfterSeconds).toBe(7);
    }
  });

  it("500 → JettsonServerError after retries exhaust", async () => {
    once(() =>
      json(
        { error: { code: "internal_error", message: "oops" } },
        500,
      ),
    );
    const j = new Jettson({ apiKey: "k", baseUrl: BASE, maxRetries: 0 });
    await expect(j.agents.get("ag_x")).rejects.toBeInstanceOf(JettsonServerError);
  });

  it("network failure → JettsonNetworkError after retries exhaust", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    const j = new Jettson({ apiKey: "k", baseUrl: BASE, maxRetries: 0 });
    await expect(j.agents.get("ag_x")).rejects.toBeInstanceOf(JettsonNetworkError);
  });

  it("all custom errors extend JettsonError", () => {
    const cases = [
      new JettsonAuthError({ message: "m", code: "c" }),
      new JettsonValidationError({ message: "m", code: "c" }),
      new JettsonNotFoundError({ message: "m", code: "c" }),
      new JettsonRateLimitError({ message: "m", code: "c", retryAfterSeconds: 1 }),
      new JettsonQuotaExceededError({
        message: "m",
        code: "c",
        used: 0,
        limit: 0,
        plan: "free",
      }),
      new JettsonServerError({ message: "m", code: "c", status: 500 }),
      new JettsonNetworkError("m"),
    ];
    for (const e of cases) {
      expect(e).toBeInstanceOf(JettsonError);
      expect(e.code).toBeTypeOf("string");
      expect(e.status).toBeTypeOf("number");
    }
  });
});
