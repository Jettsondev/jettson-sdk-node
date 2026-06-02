/**
 * Public types for the Jettson SDK. Every interface here mirrors a shape
 * the Jettson API actually returns; we don't synthesize anything that the
 * server doesn't ground-truth.
 */

export type AgentStatus =
  | "spawning"
  | "running"
  | "completed"
  | "error"
  | "stopped"
  | "idle";

export type Region = "iad" | "lhr" | "syd";

export type MemorySource = "manual" | "auto_extracted" | "consolidated";

export type MemorySearchMode = "hybrid" | "semantic" | "keyword";

export interface AgentProgressEntry {
  ts: number;
  kind: "info" | "tool_use" | "complete" | "error";
  message: string;
}

export interface Agent {
  agent_id: string;
  name: string;
  status: AgentStatus;
  task: string | null;
  created_at: string;
  updated_at?: string;
  final_result: string | null;
  progress?: AgentProgressEntry[];
  error: string | null;
  model: string;
  container?: { region: string; status: string };
  warm_hit?: boolean;
  spawn_time_ms?: number;
}

export interface AgentListResponse {
  data: Agent[];
  next_cursor: string | null;
}

export interface Memory {
  memory_id: string;
  key: string;
  namespace: string;
  value: string;
  tags: string[];
  importance: number;
  source: MemorySource;
  access_count: number;
  created_at: number;
  updated_at: number;
  expires_at?: number;
}

export interface MemorySearchResult {
  memory_id: string;
  key: string;
  namespace: string;
  value: string;
  tags: string[];
  importance: number;
  source: MemorySource;
  score: number;
  breakdown: {
    semantic?: number;
    keyword?: number;
    importance?: number;
    timeDecay?: number;
  };
  created_at: number;
}

export interface NamespaceInfo {
  namespace: string;
  count: number;
}

export interface DedupePair {
  kept: string;
  removed: string;
  similarity: number;
}

export interface DedupeResult {
  removed: number;
  kept: number;
  pairs: DedupePair[];
}

export interface ConsolidateSummary {
  memory_id: string;
  key: string;
  namespace: string;
  value: string;
  tags: string[];
  importance: number;
}

export interface ConsolidateResult {
  consolidated: number;
  new_summaries: ConsolidateSummary[];
}

export interface ImportResult {
  imported: number;
  failed: number;
  errors: Array<{ index: number; key: unknown; reason: string }>;
  partial?: boolean;
}

/** Subset of `Memory` accepted by `client.memory.import()`. */
export interface MemoryImportInput {
  key: string;
  value: string;
  namespace?: string;
  tags?: string[];
  importance?: number;
  expires_at?: number;
}
