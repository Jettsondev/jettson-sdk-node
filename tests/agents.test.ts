import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentTimeoutError, JettsonAuthError, Jettson } from "../src/index.js";

const BASE = "https://test.jettson.invalid/api/v1";
type MockHandler = (req: Request) => Promise<Response> | Response;

function setFetchMock(handler: MockHandler): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(typeof input === "string" ? input : input.toString(), init);
      return handler(req);
    }),
  );
}

function jsonOk(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("AgentsResource.spawn", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("POSTs to /agents with the right headers + body", async () => {
    const seen: { url: string; method: string; auth: string; ct: string; body: unknown } = {
      url: "",
      method: "",
      auth: "",
      ct: "",
      body: null,
    };
    setFetchMock(async (req) => {
      const body = await req.json().catch(() => null);
      seen.url = req.url;
      seen.method = req.method;
      seen.auth = req.headers.get("authorization") ?? "";
      seen.ct = req.headers.get("content-type") ?? "";
      seen.body = body;
      return jsonOk({
        agent_id: "ag_test",
        name: "Untitled",
        status: "spawning",
        task: "say hi",
        created_at: new Date().toISOString(),
        final_result: null,
        error: null,
        model: "jettson-6.0",
      }, 201);
    });

    const j = new Jettson({ apiKey: "jett_sk_live_x", baseUrl: BASE });
    const agent = await j.agents.spawn({ task: "say hi", region: "iad" });

    expect(agent.agent_id).toBe("ag_test");
    expect(seen.method).toBe("POST");
    expect(seen.url).toBe(`${BASE}/agents`);
    expect(seen.auth).toBe("Bearer jett_sk_live_x");
    expect(seen.ct).toBe("application/json");
    expect(seen.body).toEqual({ task: "say hi", region: "iad" });
  });

  it("forwards X-Idempotency-Key when provided", async () => {
    let headerSeen: string | null = null;
    setFetchMock((req) => {
      headerSeen = req.headers.get("x-idempotency-key");
      return jsonOk({
        agent_id: "ag_test",
        name: "Untitled",
        status: "spawning",
        task: "t",
        created_at: new Date().toISOString(),
        final_result: null,
        error: null,
        model: "jettson-6.0",
      }, 201);
    });
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    await j.agents.spawn({ task: "t", idempotencyKey: "key-abc" });
    expect(headerSeen).toBe("key-abc");
  });
});

describe("AgentsResource.get + list + cancel", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it("get() returns the agent", async () => {
    setFetchMock(() =>
      jsonOk({
        agent_id: "ag_1",
        name: "n",
        status: "completed",
        task: "t",
        created_at: "x",
        final_result: "done",
        error: null,
        model: "jettson-6.0",
      }),
    );
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    const agent = await j.agents.get("ag_1");
    expect(agent.status).toBe("completed");
    expect(agent.final_result).toBe("done");
  });

  it("list() passes limit + cursor as query params", async () => {
    let urlSeen = "";
    setFetchMock((req) => {
      urlSeen = req.url;
      return jsonOk({ data: [], next_cursor: null });
    });
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    await j.agents.list({ limit: 7, cursor: "ag_x" });
    expect(urlSeen).toContain("limit=7");
    expect(urlSeen).toContain("cursor=ag_x");
  });

  it("cancel() issues a DELETE", async () => {
    let methodSeen = "";
    setFetchMock((req) => {
      methodSeen = req.method;
      return new Response(null, { status: 204 });
    });
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    await j.agents.cancel("ag_1");
    expect(methodSeen).toBe("DELETE");
  });
});

describe("AgentsResource.wait", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it("polls until terminal and returns the final agent", async () => {
    const statuses = ["spawning", "running", "completed"] as const;
    let call = 0;
    setFetchMock(() =>
      jsonOk({
        agent_id: "ag_x",
        name: "n",
        status: statuses[call++] ?? "completed",
        task: "t",
        created_at: "x",
        final_result: "yes",
        error: null,
        model: "jettson-6.0",
      }),
    );
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    const agent = await j.agents.wait("ag_x", { pollIntervalMs: 1, maxPollIntervalMs: 5 });
    expect(agent.status).toBe("completed");
    expect(agent.final_result).toBe("yes");
    expect(call).toBe(3);
  });

  it("throws AgentTimeoutError if the deadline lapses", async () => {
    setFetchMock(() =>
      jsonOk({
        agent_id: "ag_x",
        name: "n",
        status: "running",
        task: "t",
        created_at: "x",
        final_result: null,
        error: null,
        model: "jettson-6.0",
      }),
    );
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    await expect(
      j.agents.wait("ag_x", { timeoutMs: 20, pollIntervalMs: 5, maxPollIntervalMs: 5 }),
    ).rejects.toBeInstanceOf(AgentTimeoutError);
  });
});

describe("error mapping", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it("401 → JettsonAuthError", async () => {
    setFetchMock(() =>
      jsonOk(
        { error: { code: "invalid_api_key", message: "no" } },
        401,
      ),
    );
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    await expect(j.agents.get("ag_x")).rejects.toBeInstanceOf(JettsonAuthError);
  });

  it("404 → returns null on memory.get (handled specially)", async () => {
    setFetchMock(() =>
      jsonOk(
        { error: { code: "not_found", message: "no" } },
        404,
      ),
    );
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    const got = await j.memory.get("missing_key");
    expect(got).toBeNull();
  });
});
