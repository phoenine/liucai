import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import "fake-indexeddb/auto";
import { parseMaskBatchResult, parseSyncBatchResult, toRemoteMutations } from "../src/sync/syncProtocol.ts";
import { RECALL_SYNC_STORAGE_KEY } from "../src/shared/messages.ts";
import type { OutboxMutation, RecallMask } from "../src/shared/types.ts";

const account = "10000000-0000-0000-0000-000000000001";
const page = { scope: "account:" + account, canonicalUrl: "https://example.org/" };
const selector = { start: 0, end: 2, exact: "😀", prefix: "", suffix: "abc" };
const mask: RecallMask = {
  id: crypto.randomUUID(), canonicalUrl: page.canonicalUrl, selector, createdAt: new Date().toISOString(),
};
const change = { entityType: "recall_mask", sequence: 1, entityId: mask.id, operation: "upsert", payload: mask };
const reply = { acknowledgedMutationIds: ["m"], changes: [change], nextCursor: 1, hasMore: false };

test("validates the mask feed before committing acknowledgments or advancing its cursor", () => {
  assert.deepEqual(parseMaskBatchResult(reply, 0, ["m"]).changes[0].payload, mask);
  assert.throws(() => parseSyncBatchResult(reply));
  assert.throws(() => parseMaskBatchResult(reply, 0, ["another"]));
  assert.throws(() => parseMaskBatchResult(reply, 1, ["m"]));
  assert.throws(() => parseMaskBatchResult({ ...reply, nextCursor: 2 }, 0, ["m"]));
  for (const invalid of [
    { ...change, entityType: "page" }, { ...change, entityId: "other" },
    { ...change, payload: { ...mask, selector: { ...selector, end: 1 } } },
  ]) assert.throws(() => parseMaskBatchResult({ ...reply, changes: [invalid] }, 0, ["m"]));
});

test("serializes mask fields only and removes split surrogate pairs at context boundaries", () => {
  const payload = { ...mask, progress: "revealed", selector: { ...selector, prefix: "\uDC00", suffix: "abc\uD800" } };
  const [sent] = toRemoteMutations([{ ...change, payload } as unknown as OutboxMutation]);
  assert.deepEqual(sent.payload, mask);
});

// Share the IndexedDB constructors across bundles, but give each worker its own storage namespace.
const bundle = await build({
  stdin: {
    contents: 'export { default as Dexie } from "dexie"; export * from "./src/storage/db.ts"; export * from "./src/sync/sync.ts";',
    resolveDir: fileURLToPath(new URL("..", import.meta.url)),
  },
  plugins: [{
    name: "mock-supabase",
    setup(builder) {
      builder.onLoad({ filter: /supabaseClient\.ts$/ }, () => ({
        contents: "export const getSupabaseClient = () => globalThis.mockClient",
      }));
    },
  }],
  bundle: true, format: "esm", platform: "node", target: "node24", write: false,
});
async function worker(name: string) {
  const source = bundle.outputFiles[0].text + "\n// device " + name;
  const device = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
  const factory = new IDBFactory();
  const open = factory.open.bind(factory);
  factory.open = (dbName, version) => open(name + ":" + dbName, version);
  // Dexie shares its constructor across bundles. Open the account while this factory is active.
  const previous = device.Dexie.dependencies.indexedDB;
  try {
    device.Dexie.dependencies.indexedDB = factory;
    await device.activateLocalDatabase(account);
  } finally {
    device.Dexie.dependencies.indexedDB = previous;
  }
  return device as typeof import("../src/storage/db.ts") & typeof import("../src/sync/sync.ts");
}

test("account bootstrap, retries, second-device restore and offline deletes share no legacy mutations", async () => {
  const a = await worker("a");
  const b = await worker("b");
  const notifications: string[] = [];
  const feed: unknown[] = [];
  let unavailable = true;
  let uploads = 0;
  let libraryWrites = 0;
  Object.assign(globalThis, {
    chrome: { storage: { local: { set: async (data: object) => notifications.push(...Object.keys(data)) } } },
    mockClient: {
      auth: { getSession: async () => ({ data: { session: { user: { id: account } } } }) },
      rpc: async (name: string, args: { p_after_sequence: number; p_expected_user_id?: string; p_mutations: OutboxMutation[] }) => {
        const { p_after_sequence: cursor, p_mutations: mutations } = args;
        const acknowledgedMutationIds = mutations.map((m) => m.mutationId);
        if (name === "apply_sync_batch") {
          assert.ok(mutations.every((m) => m.entityType !== "recall_mask"));
          libraryWrites += mutations.length;
          return { data: { acknowledgedMutationIds, changes: [], nextCursor: cursor, hasMore: false } };
        }
        assert.equal(name, "apply_recall_mask_batch");
        assert.equal(args.p_expected_user_id, account);
        if (unavailable) return { error: { message: "unavailable" } };
        for (const mutation of mutations) {
          assert.equal(mutation.entityType, "recall_mask");
          if (mutation.operation === "delete") assert.deepEqual(Object.keys(mutation.payload).sort(), ["deletedAt", "id"]);
          feed.push({ ...mutation, sequence: feed.length + 1 });
          uploads++;
        }
        return { data: { acknowledgedMutationIds, changes: feed.slice(cursor), nextCursor: feed.length, hasMore: false } };
      },
    },
  });
  const existing = a.db;
  const fresh = b.db;
  assert.notEqual(existing.backendDB().name, fresh.backendDB().name);
  await existing.recallMasks.add(mask);
  assert.equal(await fresh.recallMasks.count(), 0);
  await existing.syncState.bulkPut([{ key: "bootstrap:" + account, cursor: 0 }, { key: "cursor:" + account, cursor: 42 }]);
  await a.upsertPage(page.canonicalUrl, page.canonicalUrl, "Example");
  await a.triggerSync();
  assert.equal(libraryWrites, 1);
  assert.equal(await a.getSyncCursor(account), 42);
  assert.equal(await a.getSyncCursor(account, existing, "masks"), 0);
  assert.equal((await a.getSyncStatus()).pendingCount, 1);
  assert.match((await a.getSyncStatus()).error!, /遮罩/);
  unavailable = false;
  await a.retrySync();
  await a.triggerSync();
  assert.equal(uploads, 1);
  assert.equal((await a.getSyncStatus()).error, undefined);
  assert.equal(await a.getOutboxCount(), 0);
  assert.equal(await a.getSyncCursor(account, existing, "masks"), 1);
  await b.triggerSync();
  assert.deepEqual(await b.recallStorage.getRecallMasks(page), [mask]);
  assert.equal(await b.db.pages.count(), 0);
  assert.ok(notifications.includes(RECALL_SYNC_STORAGE_KEY));
  await b.recallStorage.deleteRecallMask(page, mask.id);
  await b.triggerSync();
  await a.triggerSync();
  assert.deepEqual(await a.recallStorage.getRecallMasks(page), []);
  assert.equal(uploads, 2);
  assert.equal(await a.getSyncCursor(account), 42);
});

test("a late create response cannot undo a local delete or consume its pending mutation", async () => {
  const device = await worker("late");
  const db = await device.bindLocalDatabaseToUser(account);
  const created = await device.recallStorage.addRecallMask(page, selector, []);
  const [create] = await device.getOutboxBatch(100, new Date(), db, "masks");
  assert.deepEqual(await device.getOutboxBatch(), []);
  await device.recallStorage.deleteRecallMask(page, created.id);
  await device.applySyncBatch(account, {
    ...reply, acknowledgedMutationIds: [create.mutationId],
    changes: [{ ...change, entityId: created.id, payload: created, revision: 1 } as const],
  }, db, "masks");
  assert.equal(await db.recallMasks.count(), 0);
  const [pending] = await db.outbox.toArray();
  assert.equal(pending.operation, "delete");
  assert.deepEqual(Object.keys(pending.payload).sort(), ["deletedAt", "id"]);
  assert.equal(await device.getSyncCursor(account, db, "masks"), 1);
});
