/**
 * Jettson SDK for Node.js — top-level export.
 *
 * Build AI agents in 3 lines:
 *
 *     const j = new Jettson({ apiKey: process.env.JETTSON_API_KEY! });
 *     const a = await j.agents.spawn({ task: "Research linear.app" });
 *     const r = await j.agents.wait(a.agent_id);
 */

import { AgentsResource } from "./agents.js";
import { HttpClient } from "./http.js";
import { MemoryResource } from "./memory.js";

export interface JettsonOptions {
  /** Your Jettson API key (begins with `jett_sk_live_…`). Required. */
  apiKey: string;
  /** Override the API base URL — useful for testing against localhost. */
  baseUrl?: string;
  /** Max automatic retries on 429 + 5xx. Defaults to 3. */
  maxRetries?: number;
}

export class Jettson {
  readonly agents: AgentsResource;
  readonly memory: MemoryResource;

  constructor(options: JettsonOptions) {
    const http = new HttpClient({
      apiKey: options.apiKey,
      baseUrl: options.baseUrl ?? "https://jettson.dev/api/v1",
      maxRetries: options.maxRetries,
    });
    this.agents = new AgentsResource(http);
    this.memory = new MemoryResource(http);
  }
}

// Public surface re-exports — callers `import { Jettson, JettsonError } from "@jettson/sdk"`.
export {
  AgentTimeoutError,
  JettsonAuthError,
  JettsonError,
  JettsonNetworkError,
  JettsonNotFoundError,
  JettsonQuotaExceededError,
  JettsonRateLimitError,
  JettsonServerError,
  JettsonValidationError,
} from "./errors.js";

export type {
  Agent,
  AgentListResponse,
  AgentProgressEntry,
  AgentStatus,
  ConsolidateResult,
  ConsolidateSummary,
  DedupePair,
  DedupeResult,
  ImportResult,
  Memory,
  MemoryImportInput,
  MemorySearchMode,
  MemorySearchResult,
  MemorySource,
  NamespaceInfo,
  Region,
} from "./types.js";

export type { AgentsResource, SpawnInput, ListInput, WaitInput } from "./agents.js";
export type {
  ConsolidateInput,
  DedupeInput,
  MemoryDeleteOptions,
  MemoryGetOptions,
  MemoryListInput,
  MemoryPutInput,
  MemoryResource,
  MemorySearchInput,
} from "./memory.js";
