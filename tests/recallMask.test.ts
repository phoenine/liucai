import assert from "node:assert/strict";
import test from "node:test";
import { isStorageRequest } from "../src/shared/messages.ts";
import { matchesRecallPage } from "../src/content/url.ts";
import { locateMask, maskConflict, selectOriginalMasks, withoutConflicts } from "../src/content/recallAnchors.ts";
import { reconcileMode, toggleMask } from "../src/content/recallMode.ts";
import {
  loadRecallModeEnabled,
  normalizeRecallModeEnabled,
  saveRecallModeEnabled,
} from "../src/settings/recallPreferences.ts";
import { RECALL_MODE_STORAGE_KEY } from "../src/shared/messages.ts";

const selector = { start: 2, end: 4, exact: "😀", prefix: "ab", suffix: "cd" };
const page = { scope: "guest", canonicalUrl: "https://example.org/" };

test("checks the live top-level tab URL even when pushState leaves sender.url stale", () => {
  const sender = {
    frameId: 0, url: "https://example.org/old",
    tab: { id: 1, url: "https://example.org/current?utm_source=ignored" } as chrome.tabs.Tab,
  };
  const current = "https://example.org/current";
  assert.ok(matchesRecallPage(sender, current));
  assert.ok(!matchesRecallPage(sender, sender.url));
  assert.ok(!matchesRecallPage({ ...sender, frameId: 1 }, current));
  assert.ok(!matchesRecallPage({ ...sender, url: "https://other.org/old" }, current));
  assert.ok(!matchesRecallPage({ ...sender, tab: undefined }, current));
});

test("checks the entire mask request, UTF-16 offsets, trimmed edges and unique IDs", () => {
  const add = { type: "LIUCAI_STORAGE_ADD_RECALL_MASK", page, selector, expectedIds: ["one"] };
  assert.ok(isStorageRequest(add));
  for (const change of [
    { start: -1 }, { end: 3 }, { end: Infinity }, { start: 2.5, end: 4.5 },
    { prefix: "a".repeat(81) }, { suffix: null }, { exact: " x" }, { exact: "  " },
  ]) assert.equal(isStorageRequest({ ...add, selector: { ...selector, ...change } }), false);
  for (const expectedIds of [["one", "one"], [2], undefined]) {
    assert.equal(isStorageRequest({ ...add, expectedIds }), false);
  }
  assert.ok(isStorageRequest({ type: "LIUCAI_STORAGE_GET_RECALL_MASKS", page }));
  assert.ok(!isStorageRequest({ type: "LIUCAI_STORAGE_GET_RECALL_MASKS", page: { ...page, scope: "account:" } }));
  assert.ok(!isStorageRequest({ type: "LIUCAI_STORAGE_DELETE_RECALL_MASK", page, id: "" }));
  assert.ok(isStorageRequest({ type: "LIUCAI_STORAGE_DELETE_RECALL_MASK", page, id: "one" }));
});

test("relocates only confident unambiguous quotes, including overlapping candidates", () => {
  assert.deepEqual(locateMask("zzab😀cd", selector), { start: 4, end: 6 });
  assert.deepEqual(locateMask("zz😀zzab😀cd", selector), { start: 8, end: 10 });
  assert.equal(locateMask("zz😀cdab😀zz", selector), null);
  assert.equal(locateMask("abc😀zz", selector), null);
  assert.equal(locateMask("gone", selector), null);
  assert.equal(locateMask("aaa", { start: 0, end: 2, exact: "aa", prefix: "", suffix: "" }), null);
});

test("page boundaries provide no score and a unique old offset cannot override changed context", () => {
  const first = { exact: "X", prefix: "", suffix: "abc", start: 0, end: 1 };
  const last = { exact: "X", prefix: "abc", suffix: "", start: 3, end: 4 };
  assert.deepEqual(locateMask("Xabc", first), { start: 0, end: 1 });
  assert.deepEqual(locateMask("abcX", last), { start: 3, end: 4 });
  assert.deepEqual(locateMask("XzzzXabc", first), { start: 4, end: 5 });
  assert.deepEqual(locateMask("abcXzzzX", last), { start: 3, end: 4 });
  assert.deepEqual(locateMask("zzzXabcX", last), { start: 7, end: 8 });
  assert.equal(locateMask("zXabcXabc", first), null);
  assert.equal(locateMask("zzabcXabcX", last), null);
  for (const text of ["Xzzz", "zzXzzz", "zzzX", "XzzzX", "X"]) {
    assert.equal(locateMask(text, first), null);
    assert.equal(locateMask(text, last), null);
  }
  assert.equal(locateMask("zz😀zz", selector), null);
  const whole = { ...first, suffix: "" };
  assert.deepEqual(locateMask("X", whole), { start: 0, end: 1 });
  assert.equal(locateMask("zX", whole), null);
});

test("cross-device overlaps pick the same original masks regardless of arrival order", () => {
  const entries: [string, { start: number; end: number }][] = [
    ["short", { start: 1, end: 3 }], ["long", { start: 1, end: 5 }],
    ["overlap", { start: 4, end: 8 }], ["next", { start: 5, end: 9 }],
  ];
  for (const order of [entries, [...entries].reverse()]) {
    assert.deepEqual([...selectOriginalMasks(new Map(order)).keys()], ["long", "next"]);
  }
});

test("isolates nested and chained collisions, allows adjacent and distant identical text", () => {
  const locations = withoutConflicts(new Map([
    ["a", { start: 0, end: 5 }], ["b", { start: 1, end: 2 }],
    ["c", { start: 4, end: 8 }], ["d", { start: 8, end: 10 }],
  ]));
  assert.deepEqual([...locations.keys()], ["d"]);
  const records = [{ ...page, selector, id: "d", createdAt: "" }];
  assert.equal(maskConflict(selector, records, new Map()), "duplicate");
  for (const [start, end, result] of [
    [8, 10, "duplicate"], [7, 11, "overlap"], [9, 10, "overlap"], [9, 12, "overlap"],
    [6, 8, null], [10, 12, null], [15, 17, null],
  ] as const) {
    assert.equal(maskConflict({ ...selector, start, end }, records, locations), result);
  }
});

test("reconcileMode preserves existing mask progress and defaults new ids to hidden", () => {
  let mode = reconcileMode({ enabled: false }, ["a", "b"]);
  assert.deepEqual(mode.enabled && mode.progressById.get("a"), { state: "hidden" });
  assert.deepEqual(mode.enabled && mode.progressById.get("b"), { state: "hidden" });

  mode = toggleMask(mode, "a");
  assert.deepEqual(mode.enabled && mode.progressById.get("a"), { state: "revealed" });

  mode = reconcileMode(mode, ["a", "c"]);
  assert.ok(mode.enabled && !mode.progressById.has("b"));
  assert.deepEqual(mode.enabled && mode.progressById.get("a"), { state: "revealed" });
  assert.deepEqual(mode.enabled && mode.progressById.get("c"), { state: "hidden" });
});

test("toggleMask isolates masks and ignores disabled mode or missing ids", () => {
  const off = { enabled: false } as const;
  assert.equal(toggleMask(off, "a"), off);
  const mode = reconcileMode(off, ["a", "b"]);
  assert.equal(toggleMask(mode, "missing"), mode);
  const shown = toggleMask(mode, "a");
  assert.deepEqual(shown.enabled && shown.progressById.get("a"), { state: "revealed" });
  assert.deepEqual(shown.enabled && shown.progressById.get("b"), { state: "hidden" });
  const hidden = toggleMask(shown, "a");
  assert.deepEqual(hidden.enabled && hidden.progressById.get("a"), { state: "hidden" });
});

test("global recall mode defaults to true and persists boolean state", async () => {
  assert.equal(normalizeRecallModeEnabled(undefined), true);
  assert.equal(normalizeRecallModeEnabled(true), true);
  assert.equal(normalizeRecallModeEnabled(false), false);

  const values: Record<string, unknown> = {};
  const storage = {
    async get(key: string) { return key in values ? { [key]: values[key] } : {}; },
    async set(items: Record<string, unknown>) { Object.assign(values, items); },
  };
  assert.equal(await loadRecallModeEnabled(storage), true);
  await saveRecallModeEnabled(false, storage);
  assert.equal(values[RECALL_MODE_STORAGE_KEY], false);
  assert.equal(await loadRecallModeEnabled(storage), false);
  await saveRecallModeEnabled(true, storage);
  assert.equal(await loadRecallModeEnabled(storage), true);
});
