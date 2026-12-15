import { RECALL_MODE_STORAGE_KEY } from "../shared/messages.ts";

export interface RecallPreferenceStorage {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export function normalizeRecallModeEnabled(value: unknown): boolean {
  return value !== false;
}

export async function loadRecallModeEnabled(
  storage: RecallPreferenceStorage = chrome.storage.local,
): Promise<boolean> {
  const result = await storage.get(RECALL_MODE_STORAGE_KEY);
  return normalizeRecallModeEnabled(result[RECALL_MODE_STORAGE_KEY]);
}

export async function saveRecallModeEnabled(
  enabled: boolean,
  storage: RecallPreferenceStorage = chrome.storage.local,
): Promise<void> {
  await storage.set({ [RECALL_MODE_STORAGE_KEY]: enabled });
}
