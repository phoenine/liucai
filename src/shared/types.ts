export type HighlightColor = "gold" | "mint" | "coral";

export interface PageRecord {
  id: string;
  canonicalUrl: string;
  originalUrl: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string;
}

export interface HighlightSelector {
  exact: string;
  prefix: string;
  suffix: string;
  start: number;
  end: number;
}

export interface RecallMask {
  id: string;
  canonicalUrl: string;
  selector: HighlightSelector;
  createdAt: string;
}

export type RecallMaskProgress =
  | { state: "hidden"; wipeCount: 0 | 1 | 2 | 3 | 4 }
  | { state: "revealed"; wipeCount: 5; via: "wipe" }
  | { state: "revealed"; wipeCount: 0 | 1 | 2 | 3 | 4; via: "keyboard" };

export type RecallMode =
  | { enabled: false }
  | { enabled: true; progressById: ReadonlyMap<string, RecallMaskProgress> };

export interface RecallMaskPage {
  scope: string;
  canonicalUrl: string;
}

export interface RecallMaskStorage {
  getRecallMasks(page: RecallMaskPage): Promise<RecallMask[]>;
  addRecallMask(page: RecallMaskPage, selector: HighlightSelector, expectedIds: readonly string[]): Promise<RecallMask>;
  deleteRecallMask(page: RecallMaskPage, id: string): Promise<void>;
}

export interface HighlightRecord {
  id: string;
  pageId: string;
  canonicalUrl: string;
  text: string;
  color: HighlightColor;
  note: string;
  tags: string[];
  selector: HighlightSelector;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface HighlightLibraryGroup {
  page: PageRecord;
  highlights: HighlightRecord[];
  latestUpdatedAt: string;
}

export interface HighlightLibrary {
  groups: HighlightLibraryGroup[];
  highlightCount: number;
}

export interface HighlightDeletePayload {
  id: string;
  deletedAt: string;
}

export type SyncEntityType = "page" | "highlight";
export type SyncOperation = "upsert" | "delete";

export interface OutboxMutation {
  mutationId: string;
  entityType: SyncEntityType;
  entityId: string;
  operation: SyncOperation;
  payload: PageRecord | HighlightRecord;
  createdAt: string;
  retryCount: number;
  nextAttemptAt?: string;
  lastError?: string;
}

export interface SyncStateRecord {
  key: string;
  cursor: number;
  userId?: string;
  lastSyncedAt?: string;
  lastError?: string;
}

export interface RemoteChange {
  sequence: number;
  entityType: SyncEntityType;
  entityId: string;
  operation: SyncOperation;
  revision: number;
  payload: PageRecord | HighlightRecord | HighlightDeletePayload;
}

export interface SyncBatchResult {
  acknowledgedMutationIds: string[];
  changes: RemoteChange[];
  nextCursor: number;
  hasMore: boolean;
}
