import assert from "node:assert/strict";
import test from "node:test";
import { RecallSession, readMaskCount } from "../src/content/recallSession.ts";
import { LOCAL_DATABASE_SCOPE_STORAGE_KEY, RECALL_MODE_STORAGE_KEY } from "../src/shared/messages.ts";
import type { RecallMask } from "../src/shared/types.ts";

const href = "https://example.org/";
const selector = { start: 0, end: 3, exact: "abc", prefix: "", suffix: "" };
const mask = { id: "one", canonicalUrl: href, selector, createdAt: "" };
const session = (changed = () => {}, modeChanged?: (enabled: boolean) => void) => new RecallSession(href, () => ({
  added: "added", duplicate: "duplicate", failed: "failed", hint: "hint",
} as never), changed, modeChanged);

// A single text node is enough to exercise the real selection, verification and retry paths.
class Parent {
  closest() { return null; }
}
const text = { parentElement: new Parent(), nodeValue: "abc", before() {} };
const range = {
  commonAncestorContainer: text, startContainer: text, startOffset: 0,
  setStart() {}, setEnd() {}, intersectsNode: () => true, toString: () => "abc",
};

let rows: RecallMask[];
let scope: string;
let globalRecallEnabled: boolean | undefined;

test.beforeEach(() => {
  rows = [];
  scope = "guest";
  globalRecallEnabled = undefined;
  const window = { clearTimeout() {}, setTimeout() {}, removeEventListener() {} };
  Object.assign(window, { top: window });
  Object.assign(globalThis, {
    window, location: { href }, Element: Parent, NodeFilter: { SHOW_TEXT: 4 },
    document: {
      body: { contains: () => true, append() {} }, contentType: "text/html", querySelector: () => null,
      createElement: () => ({
        style: {}, childNodes: [], remove() {}, before() {}, replaceWith() {},
        append(child) { this.childNodes.push(child); },
      }),
      createRange: () => range,
      createTreeWalker: () => {
        let done = false;
        return { currentNode: text, nextNode() { if (done) return false; done = true; return true; } };
      },
    },
    chrome: {
      storage: {
        local: {
          get: async () => ({
            [LOCAL_DATABASE_SCOPE_STORAGE_KEY]: scope,
            ...(globalRecallEnabled === undefined ? {} : { [RECALL_MODE_STORAGE_KEY]: globalRecallEnabled }),
          }),
          set: async (items: Record<string, unknown>) => {
            if (RECALL_MODE_STORAGE_KEY in items) {
              globalRecallEnabled = Boolean(items[RECALL_MODE_STORAGE_KEY]);
            }
          },
        },
      },
      runtime: {
        sendMessage: async ({ type, id, page }) => {
          assert.equal(page.scope, scope);
          if (type === "LIUCAI_STORAGE_GET_RECALL_MASKS") return { ok: true, data: structuredClone(rows) };
          if (type === "LIUCAI_STORAGE_ADD_RECALL_MASK") {
            rows.push(mask);
            return { ok: true, data: mask };
          }
          assert.equal(type, "LIUCAI_STORAGE_DELETE_RECALL_MASK");
          rows = rows.filter((row) => row.id !== id);
          return { ok: true };
        },
      },
    },
  });
});

test("creating a mask enables global recall immediately without focusing any control", async () => {
  globalRecallEnabled = false;
  const tab = session();
  await tab.load();
  assert.equal(tab.enabled, false);

  await tab.create(range as never, "abc");
  assert.ok(tab.enabled);
  assert.equal(globalRecallEnabled, true);
  const mark = (tab.dom as unknown as { marks: Map<string, { pieces: Array<{ className: string }> }> }).marks.get(mask.id)!;
  assert.equal(mark.pieces[0].className, "liucai-recall-mask");
  await tab.syncGlobalMode(false);
  assert.equal((tab.dom as unknown as { marks: Map<string, unknown> }).marks.size, 0);
  assert.deepEqual(rows, [mask]);
});

test("load restores saved masks across navigation when global recall is enabled and preserves intact masks", async () => {
  rows = [mask];
  const tab = session();
  text.nodeValue = "";
  try {
    await tab.load();
    assert.ok(tab.enabled);
    assert.equal((tab.dom as unknown as { marks: Map<string, unknown> }).marks.size, 0);
  } finally {
    text.nodeValue = "abc";
  }
  tab.restoreMissing();
  const marks = (tab.dom as unknown as { marks: Map<string, { pieces: Array<{ className: string; isConnected?: boolean }> }> }).marks;
  const first = marks.get(mask.id)!;
  assert.equal(first.pieces[0].className, "liucai-recall-mask");
  first.pieces[0].isConnected = true;

  // syncGlobalMode(true) when already enabled and attached must NOT re-render intact masks.
  await tab.syncGlobalMode(true);
  assert.equal(marks.get(mask.id), first);

  first.pieces[0].isConnected = false;
  tab.restoreMissing();
  assert.notEqual(marks.get(mask.id), first);

  if (tab.dom.mode.enabled) {
    (tab.dom.mode.progressById as Map<string, { state: "hidden" | "revealed" }>).set(mask.id, { state: "revealed" });
  }
  tab.dom.clear();
  tab.restoreMissing();
  assert.match(marks.get(mask.id)!.pieces[0].className, /liucai-recall-revealed/);

  await tab.syncGlobalMode(false);
  tab.restoreMissing();
  assert.equal(tab.enabled, false);
  assert.equal(marks.size, 0);
});

test("sync reload preserves a revealed mask, avoids echo redraws and removes deleted masks", async () => {
  rows = [mask];
  const tab = session();
  await tab.load();
  const marks = (tab.dom as unknown as { marks: Map<string, unknown> }).marks;
  const original = marks.get(mask.id);
  assert.ok(original);
  await tab.load(true);
  assert.equal(marks.get(mask.id), original);
  assert.ok(tab.dom.mode.enabled);
  (tab.dom.mode.progressById as Map<string, { state: "revealed" }>).set(mask.id, { state: "revealed" });
  rows.push({ ...mask, id: "other", selector: { ...selector, exact: "xyz" } });
  await tab.load(true);
  assert.equal(tab.dom.mode.progressById.get(mask.id)?.state, "revealed");
  rows = [];
  await tab.load(true);
  assert.equal(marks.size, 0);
});

test("deleting a mask removes only that mask and survives across global recall toggles", async () => {
  const a = session(), b = session();
  await b.load();
  await a.create(range as never, "abc");
  await b.load();
  assert.equal((b.dom as unknown as { marks: Map<string, unknown> }).marks.size, 1);

  await a.deleteMask(mask.id);
  assert.deepEqual(rows, []);
  assert.equal((a.dom as unknown as { marks: Map<string, unknown> }).marks.size, 0);

  await b.load();
  assert.equal((b.dom as unknown as { marks: Map<string, unknown> }).marks.size, 0);
});

test("concurrent loads coalesce and never publish stale snapshots", async () => {
  const a = session();
  const b = session();
  await a.create(range as never, "abc");
  await b.load();
  assert.equal((b.dom as unknown as { marks: Map<string, unknown> }).marks.size, 1);

  const started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const send = chrome.runtime.sendMessage;
  chrome.runtime.sendMessage = async (request) => {
    const reply = await send(request);
    if (request.type === "LIUCAI_STORAGE_GET_RECALL_MASKS") {
      started.resolve();
      await release.promise;
    }
    return reply;
  };
  const slow = b.load();
  await started.promise;
  await a.deleteMask(mask.id);
  chrome.runtime.sendMessage = send;
  await b.load();
  release.resolve();
  await slow;
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal((b.dom as unknown as { marks: Map<string, unknown> }).marks.size, 0);
});

test("disposal on account switch discards a late read or committed write", async () => {
  for (const operation of ["GET_RECALL_MASKS", "ADD_RECALL_MASK", "DELETE_RECALL_MASK"]) {
    scope = "guest";
    rows = operation === "ADD_RECALL_MASK" ? [] : [mask];
    let updates = 0;
    const old = session(() => updates++);
    await old.load();
    const send = chrome.runtime.sendMessage;
    const started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    chrome.runtime.sendMessage = async (request) => {
      const reply = await send(request);
      if (request.type === "LIUCAI_STORAGE_" + operation) {
        started.resolve();
        await release.promise;
      }
      return reply;
    };
    const pending = operation === "GET_RECALL_MASKS" ? old.load()
      : operation === "ADD_RECALL_MASK" ? old.create(range as never, "abc") : old.deleteMask(mask.id);
    await started.promise;
    const beforeSwitch = updates;
    old.dispose();
    scope = "account:new";
    rows = [];
    chrome.runtime.sendMessage = send;
    const current = session();
    await current.load();
    release.resolve();
    await pending;
    assert.equal(updates, beforeSwitch);
    assert.equal(old.enabled, false);
    assert.equal((old.dom as unknown as { marks: Map<string, unknown> }).marks.size, 0);
    assert.equal((current.dom as unknown as { marks: Map<string, unknown> }).marks.size, 0);
  }
});

test("lost mutation replies are reconciled by reading storage and retries leave one or zero rows", async () => {
  const tab = session();
  const send = chrome.runtime.sendMessage;
  let adds = 0;
  chrome.runtime.sendMessage = async (request) => {
    const reply = await send(request);
    if (request.type.includes("GET_")) return reply;
    if (request.type.includes("ADD_")) adds++;
    return undefined;
  };
  await tab.create(range as never, "abc");
  assert.equal((tab.dom as unknown as { notice?: { textContent: string } }).notice?.textContent, "added");
  assert.ok(tab.enabled);
  await tab.create(range as never, "abc");
  assert.equal(adds, 1);
  assert.deepEqual(rows, [mask]);
  await tab.deleteMask(mask.id);
  assert.equal((tab.dom as unknown as { marks: Map<string, unknown> }).marks.size, 0);
  await tab.deleteMask(mask.id);
  assert.deepEqual(rows, []);
});

test("mask read failures leave the popup count unknown and never enable cached masks", async () => {
  const tab = session();
  rows = [mask];
  await tab.load();
  assert.equal(await readMaskCount(href), 1);
  chrome.runtime.sendMessage = async () => { throw new Error("offline"); };
  assert.equal(await readMaskCount(href), null);
  await tab.load();
  assert.equal(tab.enabled, false);
  assert.equal((tab.dom as unknown as { marks: Map<string, unknown> }).marks.size, 0);
  chrome.storage.local.get = async () => { throw new Error("scope unavailable"); };
  assert.equal(await readMaskCount(href), null);
});

test("turning recall off while masks load never publishes the earlier enabled state", async () => {
  const changes: boolean[] = [];
  const tab = session(() => {}, enabled => changes.push(enabled));
  const send = chrome.runtime.sendMessage;
  const started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  chrome.runtime.sendMessage = async request => {
    started.resolve();
    await release.promise;
    return send(request);
  };
  const loading = tab.load();
  await started.promise;
  globalRecallEnabled = false;
  await tab.syncGlobalMode(false);
  release.resolve();
  await loading;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(tab.enabled, false);
  assert.deepEqual(changes, []);
});

test("mode transitions notify listeners once per state change", async () => {
  const changes: boolean[] = [];
  const tab = session(() => {}, (enabled) => changes.push(enabled));
  await tab.load();
  assert.deepEqual(changes, [true]);
  await tab.syncGlobalMode(true);
  assert.deepEqual(changes, [true]);
  await tab.syncGlobalMode(false);
  assert.deepEqual(changes, [true, false]);
  await tab.syncGlobalMode(true);
  assert.deepEqual(changes, [true, false, true]);
  tab.dispose();
  assert.deepEqual(changes, [true, false, true]);
});
