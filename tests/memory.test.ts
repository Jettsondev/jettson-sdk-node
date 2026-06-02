import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Jettson } from "../src/index.js";

const BASE = "https://test.jettson.invalid/api/v1";

function jsonOk(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function setFetchMock(handler: (req: Request) => Promise<Response> | Response): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(typeof input === "string" ? input : input.toString(), init);
      return handler(req);
    }),
  );
}

const memoryFixture = {
  memory_id: "mem_1",
  key: "brand_color",
  namespace: "user_profile",
  value: "#FF5733",
  tags: ["brand"],
  importance: 8,
  source: "manual",
  access_count: 0,
  created_at: 1715712000000,
  updated_at: 1715712000000,
};

describe("MemoryResource", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it("put() POSTs to /memory with the right body", async () => {
    let body: Record<string, unknown> | null = null;
    setFetchMock(async (req) => {
      body = await req.json();
      return jsonOk(memoryFixture, 201);
    });
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    const m = await j.memory.put({
      key: "brand_color",
      value: "#FF5733",
      namespace: "user_profile",
      importance: 8,
      tags: ["brand"],
    });
    expect(m.memory_id).toBe("mem_1");
    expect(body).toEqual({
      key: "brand_color",
      value: "#FF5733",
      namespace: "user_profile",
      tags: ["brand"],
      importance: 8,
    });
  });

  it("get() round-trips a memory", async () => {
    setFetchMock(() => jsonOk(memoryFixture));
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    const m = await j.memory.get("brand_color", { namespace: "user_profile" });
    expect(m?.value).toBe("#FF5733");
  });

  it("search() unwraps the results array", async () => {
    setFetchMock(() =>
      jsonOk({
        results: [
          {
            memory_id: "mem_1",
            key: "brand_color",
            namespace: "user_profile",
            value: "#FF5733",
            tags: [],
            importance: 8,
            source: "manual",
            score: 0.9,
            breakdown: { semantic: 0.95 },
            created_at: 1,
          },
        ],
      }),
    );
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    const r = await j.memory.search({ query: "brand color" });
    expect(r).toHaveLength(1);
    expect(r[0].score).toBe(0.9);
  });

  it("list() unwraps the memories array", async () => {
    setFetchMock(() => jsonOk({ memories: [memoryFixture] }));
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    const ms = await j.memory.list({ namespace: "user_profile" });
    expect(ms).toHaveLength(1);
  });

  it("delete() issues DELETE with the right query params", async () => {
    let urlSeen = "";
    let methodSeen = "";
    setFetchMock((req) => {
      urlSeen = req.url;
      methodSeen = req.method;
      return new Response(null, { status: 204 });
    });
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    await j.memory.delete("stale", { namespace: "research", hardDelete: true });
    expect(methodSeen).toBe("DELETE");
    expect(urlSeen).toContain("key=stale");
    expect(urlSeen).toContain("namespace=research");
    expect(urlSeen).toContain("hard=true");
  });

  it("dedupe() forwards options", async () => {
    let body: Record<string, unknown> | null = null;
    setFetchMock(async (req) => {
      body = await req.json();
      return jsonOk({ removed: 1, kept: 5, pairs: [] });
    });
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    const r = await j.memory.dedupe({ namespace: "x", similarityThreshold: 0.9, dryRun: true });
    expect(r.removed).toBe(1);
    expect(body).toEqual({
      namespace: "x",
      threshold: 0.9,
      dry_run: true,
    });
  });

  it("namespaces() unwraps the array", async () => {
    setFetchMock(() =>
      jsonOk({ namespaces: [{ namespace: "research", count: 12 }] }),
    );
    const j = new Jettson({ apiKey: "k", baseUrl: BASE });
    const ns = await j.memory.namespaces();
    expect(ns[0].namespace).toBe("research");
  });
});
