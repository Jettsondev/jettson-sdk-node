/**
 * AgentsResource — every operation on the `/api/v1/agents` surface.
 *
 * The killer feature is `wait()`: spawn → wait → done in three lines.
 * Polling is server-friendly: 1s → 1.5s → 2.25s → up to 5s ceiling.
 */

import type { HttpClient } from "./http.js";
import { AgentTimeoutError } from "./errors.js";
import type {
  Agent,
  AgentListResponse,
  AgentStatus,
  Region,
} from "./types.js";

export interface SpawnInput {
  task: string;
  name?: string;
  region?: Region;
  /** Forwarded to the agent's metadata (server reads `metadata.region` too). */
  metadata?: Record<string, unknown>;
  /**
   * Optional client-provided idempotency key. If you retry a spawn with
   * the same key inside a short window, the server returns the existing
   * agent instead of creating a duplicate. (Server-side idempotency is
   * advisory for now — Day 12 deploy adds the full enforcement.)
   */
  idempotencyKey?: string;
}

export interface ListInput {
  limit?: number;
  cursor?: string;
}

export interface WaitInput {
  /** Max wall-clock to wait. Defaults to 5 minutes. */
  timeoutMs?: number;
  /** Initial poll interval. Backs off to `maxPollIntervalMs`. */
  pollIntervalMs?: number;
  /** Ceiling for backoff. Defaults to 5,000 ms. */
  maxPollIntervalMs?: number;
}

const TERMINAL_STATUSES: ReadonlySet<AgentStatus> = new Set([
  "completed",
  "error",
  "stopped",
]);

export class AgentsResource {
  constructor(private readonly http: HttpClient) {}

  /**
   * Spawn a new agent. Returns immediately with `status: "spawning"`.
   * Use `wait()` to block until the agent finishes.
   */
  async spawn(input: SpawnInput): Promise<Agent> {
    const body: Record<string, unknown> = { task: input.task };
    if (input.name !== undefined) body.name = input.name;
    if (input.region !== undefined) body.region = input.region;
    if (input.metadata !== undefined) body.metadata = input.metadata;
    return this.http.request<Agent>({
      method: "POST",
      path: "/agents",
      body,
      idempotencyKey: input.idempotencyKey,
    });
  }

  /** Fetch one agent by ID. */
  async get(agentId: string): Promise<Agent> {
    return this.http.request<Agent>({
      method: "GET",
      path: `/agents/${encodeURIComponent(agentId)}`,
    });
  }

  /** Paginated list of the caller's agents, newest first. */
  async list(input: ListInput = {}): Promise<AgentListResponse> {
    return this.http.request<AgentListResponse>({
      method: "GET",
      path: "/agents",
      query: { limit: input.limit, cursor: input.cursor },
    });
  }

  /**
   * Cancel a running agent. Idempotent — terminal agents return 200
   * unchanged.
   */
  async cancel(agentId: string): Promise<void> {
    await this.http.request<unknown>({
      method: "DELETE",
      path: `/agents/${encodeURIComponent(agentId)}`,
    });
  }

  /**
   * Poll `get(agentId)` until the agent reaches a terminal status, with
   * gentle exponential backoff. Throws `AgentTimeoutError` if the
   * deadline lapses.
   */
  async wait(agentId: string, opts: WaitInput = {}): Promise<Agent> {
    const timeoutMs = opts.timeoutMs ?? 5 * 60 * 1000;
    const initialInterval = opts.pollIntervalMs ?? 1_000;
    const maxInterval = opts.maxPollIntervalMs ?? 5_000;
    const deadline = Date.now() + timeoutMs;
    let interval = initialInterval;

    while (true) {
      const agent = await this.get(agentId);
      if (TERMINAL_STATUSES.has(agent.status)) return agent;
      if (Date.now() >= deadline) {
        throw new AgentTimeoutError(agentId, timeoutMs);
      }
      const remaining = deadline - Date.now();
      const sleepMs = Math.max(0, Math.min(interval, remaining));
      await sleep(sleepMs);
      interval = Math.min(Math.round(interval * 1.5), maxInterval);
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
