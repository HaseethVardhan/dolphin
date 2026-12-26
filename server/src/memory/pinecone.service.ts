import { Inject, Injectable, Logger } from "@nestjs/common";
import { Pinecone } from "@pinecone-database/pinecone";

import { EmbeddingsService } from "./embeddings.service.ts";
import type { MemoryType } from "./memory.types.ts";

export interface VectorSearchHit {
  id: string;
  score: number;
  type?: string;
}

/**
 * Pinecone Document Index wrapper (SDK v10+).
 * Spec Section 9:
 * - One namespace per user (`userId`)
 * - Document `_id` = memory ID
 * - Dense vector field = `embedding` (override via `PINECONE_VECTOR_FIELD`), 768 dims, cosine
 * - Metadata field = `{ type }` (automatically stored & filterable)
 * - Stores active semantic, active episodic, and active topic reminders.
 */
@Injectable()
export class PineconeService {
  private readonly logger = new Logger(PineconeService.name);
  private client: Pinecone | null = null;
  private cachedKey: string | null = null;
  private warnedMissing = false;

  constructor(@Inject(EmbeddingsService) private readonly embeddings: EmbeddingsService) {}

  get isConfigured(): boolean {
    return Boolean(this.apiKey && this.indexName);
  }

  private get apiKey(): string {
    return (process.env.PINECONE_API_KEY || "").trim();
  }

  private get indexName(): string {
    return (process.env.PINECONE_INDEX || "").trim();
  }

  private get vectorField(): string {
    return (process.env.PINECONE_VECTOR_FIELD || "embedding").trim();
  }

  private getDocumentsClient(userId: string) {
    if (!this.isConfigured) {
      if (!this.warnedMissing) {
        this.warnedMissing = true;
        this.logger.warn(
          "Pinecone is not configured (set PINECONE_API_KEY and PINECONE_INDEX). Vector search will fall back to Postgres.",
        );
      }
      return null;
    }
    if (!this.client || this.cachedKey !== this.apiKey) {
      this.client = new Pinecone({ apiKey: this.apiKey });
      this.cachedKey = this.apiKey;
    }
    return this.client.index({ name: this.indexName, namespace: userId }).documents;
  }

  async upsertMemory(
    userId: string,
    id: string,
    type: MemoryType,
    text: string,
  ): Promise<boolean> {
    const documents = this.getDocumentsClient(userId);
    if (!documents) return false;
    const vector = await this.embeddings.embedDocument(text);
    if (!vector) return false;

    try {
      await documents.upsert({
        documents: [
          {
            _id: id,
            [this.vectorField]: vector,
            type,
          },
        ],
      });
      return true;
    } catch (error) {
      this.logger.warn(`Pinecone upsert failed for ${id}: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  async searchMemories(
    userId: string,
    query: string,
    options: { type?: MemoryType; topK?: number } = {},
  ): Promise<VectorSearchHit[] | null> {
    const documents = this.getDocumentsClient(userId);
    if (!documents) return null;
    const vector = await this.embeddings.embedQuery(query);
    if (!vector) return null;

    try {
      const response = await documents.search({
        scoreBy: [
          {
            type: "dense_vector",
            field: this.vectorField,
            values: vector,
          },
        ],
        topK: options.topK ?? 30,
        includeFields: ["type"],
        ...(options.type && { filter: { type: { $eq: options.type } } }),
      });
      return (response.matches ?? []).map((match) => ({
        id: match._id,
        score: match._score ?? 0,
        type: typeof match.type === "string" ? match.type : undefined,
      }));
    } catch (error) {
      this.logger.warn(`Pinecone query failed: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  async deleteMemories(userId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const documents = this.getDocumentsClient(userId);
    if (!documents) return;

    try {
      await documents.delete({ ids });
    } catch (error) {
      this.logger.warn(
        `Pinecone delete failed for ${ids.length} ids: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async deleteUserNamespace(userId: string): Promise<void> {
    const documents = this.getDocumentsClient(userId);
    if (!documents) return;

    try {
      await documents.delete({ deleteAll: true });
    } catch (error) {
      this.logger.warn(
        `Pinecone namespace delete failed for ${userId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
