import { isMaskSelector } from "../shared/messages.ts";
import type {
  HighlightDeletePayload,
  HighlightRecord,
  OutboxMutation,
  PageRecord,
  RemoteChange,
  RecallMask,
  SyncBatchResult,
} from "../shared/types";

export function toRemoteMutations(mutations: OutboxMutation[]) {
  return mutations.map(({ mutationId, entityType, entityId, operation, payload }) => ({
    mutationId,
    entityType,
    entityId,
    operation,
    payload: entityType === "recall_mask" && operation === "upsert"
      ? maskSnapshot(payload as RecallMask) : payload,
  }));
}

function maskSnapshot({ id, canonicalUrl, createdAt, selector }: RecallMask): RecallMask {
  const { start, end, exact, prefix, suffix } = selector;
  // The 80-code-unit context slice in 1.1.0 can split an emoji. PostgreSQL JSON rejects lone surrogates.
  return { id, canonicalUrl, createdAt, selector: {
    start, end, exact, prefix: prefix.replace(/^[\uDC00-\uDFFF]/, ""), suffix: suffix.replace(/[\uD800-\uDBFF]$/, ""),
  } };
}

export function parseSyncBatchResult(value: unknown): SyncBatchResult {
  return parseBatch(value, parseRemoteChange);
}

export function parseMaskBatchResult(value: unknown, cursor: number, sent: string[]): SyncBatchResult {
  const result = parseBatch(value, parseMaskChange);
  const acknowledged = new Set(result.acknowledgedMutationIds);
  if (result.acknowledgedMutationIds.length !== sent.length || !sent.every((id) => acknowledged.has(id))) {
    throw new Error("遮罩同步确认列表与请求不符。");
  }
  for (const change of result.changes) {
    if (change.sequence <= cursor) throw new Error("遮罩同步顺序无效。");
    cursor = change.sequence;
  }
  if (cursor !== result.nextCursor || (result.hasMore && !result.changes.length)) {
    throw new Error("遮罩同步游标无效。");
  }
  return result;
}

function parseMaskChange(value: unknown): RemoteChange {
  if (!isObject(value) || value.entityType !== "recall_mask" || !isNonNegativeInteger(value.sequence)
    || !isString(value.entityId) || !isObject(value.payload) || value.payload.id !== value.entityId) {
    throw new Error("遮罩同步记录无效。");
  }
  const { sequence, entityId, operation, payload } = value;
  const base = { sequence, revision: sequence, entityId, entityType: "recall_mask" } as const;
  if (operation === "delete" && isString(payload.deletedAt)) {
    return { ...base, operation, payload: { id: entityId, deletedAt: payload.deletedAt } };
  }
  const { canonicalUrl, createdAt, selector } = payload;
  if (operation !== "upsert" || !isString(canonicalUrl) || !URL.canParse(canonicalUrl)
    || !/^(https?|file):/.test(canonicalUrl) || !isString(createdAt) || !isMaskSelector(selector)) {
    throw new Error("遮罩同步内容无效。");
  }
  return { ...base, operation, payload: maskSnapshot({ id: entityId, canonicalUrl, createdAt, selector }) };
}

function parseBatch(value: unknown, parseChange: (value: unknown) => RemoteChange): SyncBatchResult {
  if (!isObject(value)) throw new Error("同步服务返回了无效响应。");
  const acknowledgedMutationIds = value.acknowledgedMutationIds;
  const changes = value.changes;
  if (!Array.isArray(acknowledgedMutationIds) || !acknowledgedMutationIds.every(isString)) {
    throw new Error("同步服务返回了无效的确认列表。");
  }
  if (!Array.isArray(changes)) throw new Error("同步服务返回了无效的变更列表。");
  if (!isNonNegativeInteger(value.nextCursor) || typeof value.hasMore !== "boolean") {
    throw new Error("同步服务返回了无效的游标。");
  }

  return {
    acknowledgedMutationIds,
    changes: changes.map(parseChange),
    nextCursor: value.nextCursor,
    hasMore: value.hasMore,
  };
}

function parseRemoteChange(value: unknown): RemoteChange {
  if (!isObject(value)
    || !isNonNegativeInteger(value.sequence)
    || !isNonNegativeInteger(value.revision)
    || !isString(value.entityId)
    || (value.entityType !== "page" && value.entityType !== "highlight")
    || (value.operation !== "upsert" && value.operation !== "delete")
    || (value.entityType === "page" && value.operation === "delete")) {
    throw new Error("同步服务返回了无效的变更记录。");
  }

  const payload = value.entityType === "page"
    ? parsePagePayload(value.payload)
    : value.operation === "delete"
      ? parseHighlightDeletePayload(value.payload)
      : parseHighlightPayload(value.payload);
  return {
    sequence: value.sequence,
    entityType: value.entityType,
    entityId: value.entityId,
    operation: value.operation,
    revision: value.revision,
    payload,
  };
}

function parseHighlightDeletePayload(value: unknown): HighlightDeletePayload {
  if (!isObject(value) || !isString(value.id) || !isString(value.deletedAt)) {
    throw new Error("同步服务返回了无效的高亮删除记录。");
  }
  return { id: value.id, deletedAt: value.deletedAt };
}

function parsePagePayload(value: unknown): PageRecord {
  if (!isObject(value)
    || !isString(value.id)
    || !isString(value.canonicalUrl)
    || !isString(value.originalUrl)
    || !isString(value.title)
    || !isString(value.createdAt)
    || !isString(value.updatedAt)) {
    throw new Error("同步服务返回了无效的页面记录。");
  }
  return {
    id: value.id,
    canonicalUrl: value.canonicalUrl,
    originalUrl: value.originalUrl,
    title: value.title,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    lastOpenedAt: isString(value.lastOpenedAt) ? value.lastOpenedAt : value.updatedAt,
  };
}

function parseHighlightPayload(value: unknown): HighlightRecord {
  if (!isObject(value)
    || !isString(value.id)
    || !isString(value.pageId)
    || !isString(value.canonicalUrl)
    || !isString(value.text)
    || (value.color !== "gold" && value.color !== "mint" && value.color !== "coral")
    || !isString(value.note)
    || !Array.isArray(value.tags)
    || !value.tags.every(isString)
    || !isSelector(value.selector)
    || !isString(value.createdAt)
    || !isString(value.updatedAt)) {
    throw new Error("同步服务返回了无效的高亮记录。");
  }
  return {
    id: value.id,
    pageId: value.pageId,
    canonicalUrl: value.canonicalUrl,
    text: value.text,
    color: value.color,
    note: value.note,
    tags: value.tags,
    selector: value.selector,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    ...(isString(value.deletedAt) ? { deletedAt: value.deletedAt } : {}),
  };
}

function isSelector(value: unknown): value is HighlightRecord["selector"] {
  return isObject(value)
    && isString(value.exact)
    && isString(value.prefix)
    && isString(value.suffix)
    && typeof value.start === "number"
    && typeof value.end === "number";
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
