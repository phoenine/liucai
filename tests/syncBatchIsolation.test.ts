import assert from "node:assert/strict";
import test from "node:test";
import { isDataRejectionError, runBatchWithIsolation } from "../src/sync/batchIsolation.ts";
import type { OutboxMutation, PageRecord } from "../src/shared/types.ts";

function makePageMutation(id: string): OutboxMutation {
  const payload: PageRecord = {
    id,
    canonicalUrl: `https://example.com/${id}`,
    originalUrl: `https://example.com/${id}`,
    title: id,
    createdAt: "2026-12-17T00:00:00.000Z",
    updatedAt: "2026-12-17T00:00:00.000Z",
    lastOpenedAt: "2026-12-17T00:00:00.000Z",
  };
  return {
    mutationId: `mut-${id}`,
    entityType: "page",
    entityId: id,
    operation: "upsert",
    payload,
    createdAt: "2026-12-17T00:00:00.000Z",
    retryCount: 0,
  };
}

test("classifies PostgreSQL data/constraint SQLSTATEs as data rejections", () => {
  assert.equal(isDataRejectionError({ code: "22023", message: "highlight tags exceed 100 items" }), true);
  assert.equal(isDataRejectionError({ code: "23503", message: "highlight page does not exist" }), true);
  assert.equal(isDataRejectionError({ message: "TypeError: Failed to fetch" }), false);
  assert.equal(isDataRejectionError({ code: "PGRST301", message: "JWT expired" }), false);
});

test("isolates an invalid mutation via bisection while committing healthy mutations", async () => {
  const batch = [
    makePageMutation("ok-1"),
    makePageMutation("bad-101-tags"),
    makePageMutation("ok-2"),
    makePageMutation("ok-3"),
  ];
  const committedIds: string[] = [];
  const rejected: Array<{ id: string; message: string }> = [];

  const outcome = await runBatchWithIsolation({
    batch,
    sendBatch: async (slice) => {
      if (slice.some((item) => item.entityId === "bad-101-tags")) {
        return { data: null, error: { code: "22023", message: "highlight tags exceed 100 items" } };
      }
      return {
        data: {
          acknowledgedMutationIds: slice.map((item) => item.mutationId),
          changes: [],
          nextCursor: 1,
          hasMore: false,
        },
        error: null,
      };
    },
    parseResult: (response) => response as never,
    onCommitted: async (result) => {
      committedIds.push(...result.acknowledgedMutationIds);
    },
    onRejectedMutation: async (mutation, message) => {
      rejected.push({ id: mutation.entityId, message });
    },
  });

  assert.deepEqual(committedIds, ["mut-ok-1", "mut-ok-2", "mut-ok-3"]);
  assert.deepEqual(rejected, [{ id: "bad-101-tags", message: "highlight tags exceed 100 items" }]);
  assert.deepEqual(outcome.rejectedMessages, ["highlight tags exceed 100 items"]);
});

test("does not bisect on network or transient non-SQLSTATE failures", async () => {
  const batch = [makePageMutation("ok-1"), makePageMutation("ok-2")];
  let rpcCalls = 0;

  await assert.rejects(
    runBatchWithIsolation({
      batch,
      sendBatch: async () => {
        rpcCalls += 1;
        return { data: null, error: { message: "TypeError: Failed to fetch" } };
      },
      parseResult: (response) => response as never,
      onCommitted: async () => undefined,
      onRejectedMutation: async () => {
        throw new Error("should not isolate single mutation on network error");
      },
    }),
    /Failed to fetch/,
  );

  assert.equal(rpcCalls, 1);
});
