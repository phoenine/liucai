import type { OutboxMutation, SyncBatchResult } from "../shared/types";

export interface RpcErrorLike {
  code?: string;
  message: string;
}

export function isDataRejectionError(error: RpcErrorLike): boolean {
  return typeof error.code === "string" && /^(?:22|23)[0-9A-Z]{3}$/.test(error.code);
}

/**
 * Splits a failing batch on PostgreSQL data/constraint errors (SQLSTATE 22xxx/23xxx)
 * so one invalid mutation cannot keep valid highlights behind it out of sync.
 */
export async function runBatchWithIsolation(options: {
  batch: OutboxMutation[];
  sendBatch: (mutations: OutboxMutation[]) => Promise<{ data: unknown; error: RpcErrorLike | null }>;
  parseResult: (response: unknown, batchIds: string[]) => SyncBatchResult;
  onCommitted: (result: SyncBatchResult) => Promise<void>;
  onRejectedMutation: (mutation: OutboxMutation, message: string) => Promise<void>;
}): Promise<{ hasMore: boolean; committedCount: number; rejectedMessages: string[] }> {
  const { batch, sendBatch, parseResult, onCommitted, onRejectedMutation } = options;
  let hasMore = false;
  let committedCount = 0;
  const rejectedMessages: string[] = [];

  async function processSlice(slice: OutboxMutation[]): Promise<void> {
    const sliceIds = slice.map((mutation) => mutation.mutationId);
    const { data: response, error } = await sendBatch(slice);
    if (!error) {
      const result = parseResult(response, sliceIds);
      await onCommitted(result);
      hasMore ||= result.hasMore;
      committedCount += result.changes.length;
      return;
    }

    if (slice.length > 1 && isDataRejectionError(error)) {
      const midpoint = Math.ceil(slice.length / 2);
      await processSlice(slice.slice(0, midpoint));
      await processSlice(slice.slice(midpoint));
      return;
    }

    if (isDataRejectionError(error) && slice.length === 1) {
      await onRejectedMutation(slice[0], error.message);
      rejectedMessages.push(error.message);
      return;
    }

    throw new Error(error.message);
  }

  await processSlice(batch);
  return { hasMore, committedCount, rejectedMessages };
}
