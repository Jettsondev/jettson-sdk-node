/**
 * MemoryResource — every operation on the `/api/v1/memory` surface.
 *
 * Memory is user-scoped (all your agents share the same pool), with
 * (key, namespace) as the natural identity. Hybrid search ranks by
 * semantic similarity + keyword overlap + importance + time decay.
 */

import type { HttpClient } from "./http.js";
import type {
  ConsolidateResult,
  DedupeResult,
  ImportResult,
  Memory,
  MemoryImportInput,
  MemorySearchMode,
  MemorySearchResult,
  NamespaceInfo,
} from "./types.js";

export interface MemoryPutInput {
  key: string;
  value: string;
  namespace?: string;
  tags?: string[];
  importance?: number;
  expiresInDays?: number;
}

export interface MemoryGetOptions {
  namespace?: string;
}

export interface MemoryDeleteOptions {
  namespace?: string;
  /** Default soft-deletes. Set true for permanent removal. */
  hardDelete?: boolean;
}

export interface MemorySearchInput {
  query: string;
  namespace?: string;
  tags?: string[];
  limit?: number;
  mode?: MemorySearchMode;
  minScore?: number;
}

export interface MemoryListInput {
  namespace?: string;
  tags?: string[];
  limit?: number;
}

export interface DedupeInput {
  namespace?: string;
  similarityThreshold?: number;
  dryRun?: boolean;
}

export interface ConsolidateInput {
  namespace?: string;
  minClusterSize?: number;
  threshold?: number;
}

export class MemoryResource {
  constructor(private readonly http: HttpClient) {}

  async put(input: MemoryPutInput): Promise<Memory> {
    const body: Record<string, unknown> = {
      key: input.key,
      value: input.value,
    };
    if (input.namespace !== undefined) body.namespace = input.namespace;
    if (input.tags !== undefined) body.tags = input.tags;
    if (input.importance !== undefined) body.importance = input.importance;
    if (input.expiresInDays !== undefined) {
      body.expires_in_days = input.expiresInDays;
    }
    return this.http.request<Memory>({
      method: "POST",
      path: "/memory",
      body,
    });
  }

  /** Returns `null` (not an error) when no memory matches. */
  async get(key: string, opts: MemoryGetOptions = {}): Promise<Memory | null> {
    try {
      return await this.http.request<Memory>({
        method: "GET",
        path: "/memory",
        query: { key, namespace: opts.namespace },
      });
    } catch (err) {
      if ((err as { status?: number })?.status === 404) return null;
      throw err;
    }
  }

  async delete(key: string, opts: MemoryDeleteOptions = {}): Promise<void> {
    await this.http.request<unknown>({
      method: "DELETE",
      path: "/memory",
      query: {
        key,
        namespace: opts.namespace,
        hard: opts.hardDelete ? "true" : undefined,
      },
    });
  }

  async search(input: MemorySearchInput): Promise<MemorySearchResult[]> {
    const body: Record<string, unknown> = { query: input.query };
    if (input.namespace !== undefined) body.namespace = input.namespace;
    if (input.tags !== undefined) body.tags = input.tags;
    if (input.limit !== undefined) body.limit = input.limit;
    if (input.mode !== undefined) body.mode = input.mode;
    if (input.minScore !== undefined) body.min_score = input.minScore;
    const res = await this.http.request<{ results: MemorySearchResult[] }>({
      method: "POST",
      path: "/memory/search",
      body,
    });
    return res.results;
  }

  async list(input: MemoryListInput = {}): Promise<Memory[]> {
    const res = await this.http.request<{ memories: Memory[] }>({
      method: "GET",
      path: "/memory/list",
      query: {
        namespace: input.namespace,
        tags: input.tags?.join(","),
        limit: input.limit,
      },
    });
    return res.memories;
  }

  async dedupe(input: DedupeInput = {}): Promise<DedupeResult> {
    const body: Record<string, unknown> = {};
    if (input.namespace !== undefined) body.namespace = input.namespace;
    if (input.similarityThreshold !== undefined) {
      body.threshold = input.similarityThreshold;
    }
    if (input.dryRun !== undefined) body.dry_run = input.dryRun;
    return this.http.request<DedupeResult>({
      method: "POST",
      path: "/memory/dedupe",
      body,
    });
  }

  async consolidate(
    input: ConsolidateInput = {},
  ): Promise<ConsolidateResult> {
    const body: Record<string, unknown> = {};
    if (input.namespace !== undefined) body.namespace = input.namespace;
    if (input.minClusterSize !== undefined) {
      body.min_cluster_size = input.minClusterSize;
    }
    if (input.threshold !== undefined) body.threshold = input.threshold;
    return this.http.request<ConsolidateResult>({
      method: "POST",
      path: "/memory/consolidate",
      body,
    });
  }

  async namespaces(): Promise<NamespaceInfo[]> {
    const res = await this.http.request<{ namespaces: NamespaceInfo[] }>({
      method: "GET",
      path: "/memory/namespaces",
    });
    return res.namespaces;
  }

  async export(): Promise<{
    version: number;
    exported_at: number;
    count: number;
    memories: Memory[];
  }> {
    return this.http.request({
      method: "GET",
      path: "/memory/export",
    });
  }

  async import(memories: MemoryImportInput[]): Promise<ImportResult> {
    return this.http.request<ImportResult>({
      method: "POST",
      path: "/memory/import",
      body: { memories },
    });
  }
}
