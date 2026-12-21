import {
  activateLocalDatabase,
  localDatabaseScope,
  applySyncBatch,
  bindLocalDatabaseToUser,
  getOutboxBatch,
  getOutboxCount,
  getSyncCursor,
  getSyncState,
  isActiveLocalDatabase,
  recordSyncFailure,
  recordSyncStateError,
  resetOutboxRetries,
} from "../storage/db";
import {
  AI_AUTH_STATE_STORAGE_KEY,
  LOCAL_DATABASE_SCOPE_STORAGE_KEY,
  RECALL_SYNC_STORAGE_KEY,
  type SyncStatus,
} from "../shared/messages";
import { runBatchWithIsolation } from "./batchIsolation";
import { getSupabaseClient } from "./supabaseClient";
import { parseMaskBatchResult, parseSyncBatchResult, toRemoteMutations } from "./syncProtocol";
import type { SyncStream } from "../shared/types";

const ALARM_NAME = "liucai-sync";
/** Passed to `getOutboxBatch` as `now` to make it disregard every recorded backoff. */
const IGNORE_BACKOFF = new Date(8640000000000000);
let activeSync: Promise<void> | null = null;
/** A mutation may arrive after its stream has finished while the other stream is still running. */
let rerun: "normal" | "force" | undefined;
let initialization: Promise<void> | null = null;
let accountTransition: Promise<unknown> = Promise.resolve();

export function initializeSync(): Promise<void> {
  // `chrome.alarms.create` replaces an alarm of the same name and restarts its countdown, and this
  // runs on every service-worker wake-up — including the ones each content-script message causes.
  // Creating unconditionally meant an active browsing session kept pushing the periodic sync away.
  void chrome.alarms.get(ALARM_NAME).then((existing) => {
    if (!existing) chrome.alarms.create(ALARM_NAME, { periodInMinutes: 5 });
  });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM_NAME) void triggerSync().catch(() => undefined);
  });
  initialization ??= initializeLocalDatabase();
  void initialization
    .then(() => triggerSync())
    .catch(() => undefined);
  return initialization;
}

export async function initializeLocalDatabase(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    await activateLocalDatabase(null);
    await publishLocalDatabaseScope(null);
    return;
  }
  const { data } = await client.auth.getSession();
  const user = data.session?.user ?? null;
  await activateLocalDatabase(user?.id ?? null);
  await publishLocalDatabaseScope(user);
}

export async function getSyncStatus(): Promise<SyncStatus> {
  const client = getSupabaseClient();
  if (!client) {
    return { configured: false, signedIn: false, pendingCount: await getOutboxCount(), syncing: false };
  }
  const { data, error } = await client.auth.getSession();
  const user = data.session?.user;
  const state = user ? await getSyncState(user.id) : undefined;
  return {
    configured: true,
    signedIn: Boolean(user),
    email: user?.email,
    pendingCount: await getOutboxCount(),
    syncing: activeSync !== null,
    lastSyncedAt: state?.lastSyncedAt,
    error: error?.message ?? state?.lastError,
  };
}

export function signIn(email: string, password: string): Promise<SyncStatus> {
  return serializeAccountTransition(() => performSignIn(email, password));
}

async function performSignIn(email: string, password: string): Promise<SyncStatus> {
  await settleActiveSync();
  const client = requireClient();
  const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error(error.message);
  if (!data.user) throw new Error("登录失败：Supabase 未返回用户信息。");
  await bindOrSignOut(data.user.id);
  await publishLocalDatabaseScope(data.user);
  await triggerSync(true);
  return getSyncStatus();
}

export function signUp(email: string, password: string): Promise<SyncStatus> {
  return serializeAccountTransition(() => performSignUp(email, password));
}

async function performSignUp(email: string, password: string): Promise<SyncStatus> {
  await settleActiveSync();
  const client = requireClient();
  const { data, error } = await client.auth.signUp({ email: email.trim(), password });
  if (error) throw new Error(error.message);
  if (data.user && data.session) {
    await bindOrSignOut(data.user.id);
    await publishLocalDatabaseScope(data.user);
    await triggerSync(true);
  }
  return getSyncStatus();
}

export function signOut(): Promise<SyncStatus> {
  return serializeAccountTransition(performSignOut);
}

async function performSignOut(): Promise<SyncStatus> {
  await settleActiveSync();
  const client = requireClient();
  const { error } = await client.auth.signOut({ scope: "local" });
  if (error) throw new Error(error.message);
  await activateLocalDatabase(null);
  await publishLocalDatabaseScope(null);
  return getSyncStatus();
}

export async function retrySync(): Promise<SyncStatus> {
  await resetOutboxRetries();
  await triggerSync(true);
  return getSyncStatus();
}

export function triggerSync(force = false): Promise<void> {
  if (activeSync) {
    if (force) rerun = "force";
    else rerun ??= "normal";
    return activeSync;
  }
  activeSync = (async () => {
    try {
      await runSync(force);
      while (rerun) {
        const nextForce = rerun === "force";
        rerun = undefined;
        await runSync(nextForce);
      }
    } finally {
      activeSync = null;
      rerun = undefined;
    }
  })();
  return activeSync;
}

async function runSync(force: boolean): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { data, error: sessionError } = await client.auth.getSession();
  const user = data.session?.user;
  if (sessionError || !user) return;

  const database = await bindLocalDatabaseToUser(user.id);
  // Each stream owns its cursor and retries. A missing mask migration cannot block library sync.
  const syncStream = async (stream: SyncStream) => {
    const masks = stream === "masks";
    let lastBatchIds: string[] = [];
    const failedInRun = new Set<string>();
    let firstRejectedMessage: string | null = null;
    let pullMore = true;
    try {
      for (let round = 0; round < 20; round += 1) {
        if (!isActiveLocalDatabase(database, user.id)) return;
        const candidates = await getOutboxBatch(100, force ? IGNORE_BACKOFF : new Date(), database, stream);
        const batch = candidates.filter((mutation) => !failedInRun.has(mutation.mutationId));
        lastBatchIds = batch.map((mutation) => mutation.mutationId);
        if (batch.length === 0 && !pullMore) {
          if (firstRejectedMessage) throw new Error(firstRejectedMessage);
          return;
        }

        let attemptCursor = 0;
        const outcome = await runBatchWithIsolation({
          batch,
          sendBatch: async (mutations) => {
            attemptCursor = await getSyncCursor(user.id, database, stream);
            return client.rpc(masks ? "apply_recall_mask_batch" : "apply_sync_batch", {
              ...(masks ? { p_expected_user_id: user.id } : {}),
              p_mutations: toRemoteMutations(mutations),
              p_after_sequence: attemptCursor,
              p_batch_limit: 500,
            });
          },
          parseResult: (response, batchIds) => (
            masks ? parseMaskBatchResult(response, attemptCursor, batchIds) : parseSyncBatchResult(response)
          ),
          onCommitted: async (result) => {
            if (!isActiveLocalDatabase(database, user.id)) return;
            if (masks) await applySyncBatch(user.id, result, database, stream);
            else await applySyncBatch(user.id, result, database);
          },
          onRejectedMutation: async (mutation, message) => {
            failedInRun.add(mutation.mutationId);
            firstRejectedMessage ??= message;
            await recordSyncFailure([mutation.mutationId], message, database);
          },
        });
        if (!isActiveLocalDatabase(database, user.id)) return;
        if (outcome.committedCount > 0) {
          const key = masks ? RECALL_SYNC_STORAGE_KEY : "liucai.sync.changedAt";
          await chrome.storage.local.set({ [key]: Date.now() });
        }
        pullMore = outcome.hasMore;
        if (!pullMore && batch.length === 0) {
          if (firstRejectedMessage) throw new Error(firstRejectedMessage);
          return;
        }
        if (!pullMore && outcome.rejectedMessages.length === batch.length) {
          throw new Error(firstRejectedMessage ?? outcome.rejectedMessages[0]);
        }
      }
      if (firstRejectedMessage) throw new Error(firstRejectedMessage);
      // The round cap bounds a single wake-up. Work is still pending, so schedule a prompt follow-up
      // rather than stalling quietly until the next regular interval.
      chrome.alarms.create(ALARM_NAME, { when: Date.now() + 1_000, periodInMinutes: 5 });
    } catch (error) {
      const message = masks ? "回忆遮罩同步失败，请稍后重试。" : error instanceof Error ? error.message : String(error);
      lastBatchIds = lastBatchIds.filter((id) => !failedInRun.has(id));
      if (lastBatchIds.length > 0) await recordSyncFailure(lastBatchIds, message, database);
      throw new Error(message);
    }
  };
  const streams = await Promise.allSettled([syncStream("library"), syncStream("masks")]);
  const failed = streams.find((result) => result.status === "rejected");
  if (failed) {
    const message = failed.reason.message;
    await recordSyncStateError(user.id, message, database);
    if (streams[0].status === "rejected") throw failed.reason;
  }
}

function requireClient() {
  const client = getSupabaseClient();
  if (!client) throw new Error("尚未配置 Supabase URL 和 publishable key。");
  return client;
}

async function bindOrSignOut(userId: string): Promise<void> {
  try {
    await bindLocalDatabaseToUser(userId);
  } catch (error) {
    await requireClient().auth.signOut({ scope: "local" });
    await activateLocalDatabase(null);
    await publishLocalDatabaseScope(null);
    throw error;
  }
}

async function settleActiveSync(): Promise<void> {
  if (!activeSync) return;
  try {
    await activeSync;
  } catch {
    // A failed sync must not prevent the user from changing accounts.
  }
}

function serializeAccountTransition<T>(operation: () => Promise<T>): Promise<T> {
  const result = accountTransition.then(operation, operation);
  accountTransition = result.then(() => undefined, () => undefined);
  return result;
}

async function publishLocalDatabaseScope(user: { id: string } | null): Promise<void> {
  await chrome.storage.local.set({
    [AI_AUTH_STATE_STORAGE_KEY]: Boolean(user),
    [LOCAL_DATABASE_SCOPE_STORAGE_KEY]: localDatabaseScope(user?.id ?? null),
  });
}
