import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";
import { LOCAL_DATABASE_SCOPE_STORAGE_KEY, RECALL_MODE_STORAGE_KEY } from "../src/shared/messages.ts";

// Run the controller and its JSX handlers, substituting only the browser and React renderer.
const bundle = await build({
  entryPoints: ["src/content/contentController.tsx"],
  bundle: true, write: false, platform: "node", format: "cjs", jsx: "automatic",
  packages: "external", loader: { ".css": "text" },
});
const require = createRequire(import.meta.url);
const exports = {};
new Function("module", "require", bundle.outputFiles[0].text)(exports, (name: string) => {
  if (name === "@phosphor-icons/react") return {};
  if (name === "react") return { ...require(name), useState: (value) => [value, () => {}] };
  if (name === "react-dom/client") return {
    createRoot: (node) => ({
      render(element) { node.tree = element.type(element.props); },
      unmount() { delete node.tree; },
    }),
  };
  return require(name);
});
const { ContentController } = exports.exports;
const location = new URL("https://example.org/");
Object.assign(globalThis, {
  location, window: globalThis, top: globalThis,
  removeEventListener() {},
  Node: class {},
  Element: class {},
  CSSStyleSheet: class { replaceSync(css) { assert.match(css, /\.liucai-sidebar/); } },
  chrome: {
    storage: { local: { get: async () => ({
      [LOCAL_DATABASE_SCOPE_STORAGE_KEY]: "guest", disabledHostnames: [location.hostname],
    }) } },
    runtime: { sendMessage: async ({ type }) => {
      if (type === "LIUCAI_STORAGE_GET_ACTIVE_HIGHLIGHTS") return { ok: true, data: [] };
      throw new Error("mask storage unavailable");
    } },
  },
});

test("mask failure preserves the popup site switch and its disabled state", async () => {
  globalThis.document = { contentType: "text/html", querySelector: () => null };
  const status = await new ContentController().getPageStatus();
  assert.equal(status.ok, true);
  assert.equal(status.disabled, true);
  assert.equal(status.maskCount, null);
  assert.equal(status.highlightCount, 0);
});

function* descendants(element) {
  if (Array.isArray(element)) {
    for (const item of element) yield* descendants(item);
  } else if (element?.props) {
    yield element;
    yield* descendants(element.props.children);
  }
}

test("switching off recall removes only the mask action and its space from either toolbar", () => {
  const controller = new ContentController();
  let toolbar;
  controller.mounts = {
    showToolbar(_x, _y, width, _className, element) {
      const tree = element.type(element.props);
      const actions = [...descendants(tree)].map(node => node.props.kind).filter(Boolean);
      toolbar = { width, actions, mask: element.props.onMask };
    },
  };
  for (const kind of ["create", "learn"]) {
    for (const signedIn of [false, true]) {
      controller.recall = { enabled: true };
      controller.showSelectionToolbar(kind, signedIn, "abc", 300, 100);
      const before = toolbar;
      assert.ok(before.actions.includes("mask"));
      controller.recall.enabled = false;
      const selection = {};
      controller.currentSelectionRange = selection;
      before.mask();
      assert.equal(controller.currentSelectionRange, selection);
      controller.showSelectionToolbar(kind, signedIn, "abc", 300, 100);
      assert.equal(toolbar.mask, undefined);
      assert.equal(toolbar.width, before.width - 32);
      assert.deepEqual(toolbar.actions, before.actions.filter(action => action !== "mask"));
      assert.equal(toolbar.actions.includes("ai"), signedIn);
      assert.ok(toolbar.actions.includes(kind === "learn" ? "copy" : "note"));
    }
  }
});

test("sidebar omits recall switch, mask history, and mask deletion while keeping highlights visible", () => {
  const shared = [], privateNodes = [];
  globalThis.document = {
    title: "page",
    body: { append(node) { shared.push(node); } },
    createElement: () => ({
      style: { setProperty() {} },
      attachShadow(options) {
        assert.equal(options.mode, "closed");
        return { append(node) { privateNodes.push(node); } };
      },
    }),
  };
  const controller = new ContentController();
  const record = Object.freeze({ id: "highlight", text: "original", color: "coral", note: "note", tags: [] });
  const records = Object.freeze([record]);
  controller.renderSidebar(records);
  assert.equal(shared.length, 1);
  assert.equal(shared[0].tree, undefined);
  assert.equal(privateNodes.length, 1);
  const elements = [...descendants(privateNodes[0].tree)];
  assert.ok(!elements.some((element) => element.props.role === "switch"));
  assert.ok(!elements.some((element) => element.props.className === "liucai-recall-toggle"));
  const byClass = (name) => elements.find((e) => e.props.className === name).props;
  assert.equal(byClass("liucai-sidebar__count").children, controller.contentCopy.highlightCount(1));
  assert.ok(!byClass("liucai-sidebar__export").hidden);
  const items = byClass("liucai-sidebar__list").children;
  assert.equal(items.length, 1);
  assert.equal(items[0].props.record, record);
  assert.equal(items[0].type(items[0].props).props["data-color"], "coral");
  for (const action of ["onEdit", "onLocate", "onCopy", "onDelete"]) {
    assert.equal(typeof items[0].props[action], "function");
  }
});

test("opening the sidebar via mini launcher does not reload or refresh recall masks", async () => {
  globalThis.document = { title: "page" };
  const original = chrome.runtime.sendMessage;
  let maskReads = 0;
  chrome.runtime.sendMessage = async ({ type }) => {
    if (type === "LIUCAI_STORAGE_GET_ACTIVE_HIGHLIGHTS") return { ok: true, data: [] };
    if (type === "LIUCAI_STORAGE_GET_RECALL_MASKS") {
      maskReads += 1;
      return { ok: true, data: [] };
    }
    throw new Error(`unexpected ${type}`);
  };
  try {
    const controller = new ContentController();
    controller.pageActive = true;
    controller.mounts = {
      renderMiniSidebar() {},
      renderSidebar() {},
      hideSidebar() {},
    };
    let recallLoadCalls = 0;
    controller.recall = { load: async () => { recallLoadCalls += 1; } };
    await controller.toggleSidebar();
    assert.equal(controller.sidebarOpen, true);
    assert.equal(recallLoadCalls, 0);
    assert.equal(maskReads, 0);
  } finally {
    chrome.runtime.sendMessage = original;
  }
});

test("late text and replaced articles restore missing colored spans without repainting intact ones", () => {
  const controller = new ContentController();
  const spans = [];
  const article = { tagName: "P", closest: () => null };
  const text = { parentElement: article, nodeType: 3, nodeValue: "", length: 3 };
  Object.assign(globalThis, {
    CSS: { escape: (id) => id }, NodeFilter: { SHOW_TEXT: 4 }, Element: class {},
    document: {
      body: {}, querySelectorAll: () => spans, querySelector: () => spans[0],
      createTreeWalker() {
        let pending = !!text.nodeValue;
        return { currentNode: text, nextNode() { const next = pending; pending = false; return next; } };
      },
      createRange: () => ({
        setStart(node, offset) { this.startContainer = node; this.startOffset = offset; },
        setEnd(node, offset) { this.endContainer = node; this.endOffset = offset; },
        toString: () => text.nodeValue,
        surroundContents(span) { span.textContent = text.nodeValue; spans.push(span); },
      }),
      createElement: () => ({ dataset: {}, classList: { add() {} } }),
    },
  });
  Node.TEXT_NODE = 3;
  controller.pageActive = true;
  const tick = () => { controller.articleChanged = true; controller.checkLocation(); };
  for (const color of ["gold", "mint", "coral"]) {
    controller.sidebarRecords = [{ id: color, color, note: "note", tags: [],
      selector: { start: 0, end: 3, exact: "abc", prefix: "", suffix: "" } }];
    spans.length = 0;
    text.nodeValue = "";
    tick();
    assert.equal(spans.length, 0);
    text.nodeValue = "abc";
    tick();
    assert.equal(spans[0].className, "liucai-highlight");
    assert.equal(spans[0].dataset.color, color);
    assert.equal(spans[0].dataset.hasNote, "true");
    tick();
    assert.equal(spans.length, 1);
    spans.length = 0;
    tick();
    assert.equal(spans[0].dataset.color, color);
  }
});

test("enabling recall globally closes an open answer card and invalidates its request", async () => {
  globalThis.document = { contentType: "text/html", querySelector: () => null };
  const calls: string[] = [];
  const hidden: string[] = [];
  let recallGlobalEnabled = false;
  const originalSend = chrome.runtime.sendMessage;
  const originalGet = chrome.storage.local.get;
  chrome.storage.local.get = async () => ({
    [LOCAL_DATABASE_SCOPE_STORAGE_KEY]: "guest",
    [RECALL_MODE_STORAGE_KEY]: recallGlobalEnabled,
  });
  chrome.runtime.sendMessage = async ({ type }) => {
    calls.push(type);
    if (type === "LIUCAI_STORAGE_GET_RECALL_MASKS") return { ok: true, data: [] };
    if (type === "LIUCAI_AI_CANCEL") return { ok: true };
    throw new Error(`unexpected ${type}`);
  };
  try {
    const controller = new ContentController();
    controller.pageActive = true;
    controller.mounts = {
      hideHighlightTooltip: () => hidden.push("tooltip"),
      hidePopover: () => hidden.push("popover"),
      hideToolbar: () => hidden.push("toolbar"),
      hideRecallDelete: () => hidden.push("recallDelete"),
    };
    controller.startRecall();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(controller.recall.enabled, false);
    hidden.length = 0;

    controller.aiRequestId = 4;
    controller.activeAiModelRequestId = "model-1";
    controller.activeAiStreamUpdate = () => {};
    recallGlobalEnabled = true;
    controller.handleStorageChange({ [RECALL_MODE_STORAGE_KEY]: { newValue: true } }, "local");
    await controller.transitions.run(async () => {});

    assert.equal(controller.recall.enabled, true);
    assert.deepEqual(hidden, ["tooltip", "popover", "toolbar", "recallDelete"]);
    assert.equal(controller.aiRequestId, 5);
    assert.equal(controller.activeAiModelRequestId, null);
    assert.equal(controller.activeAiStreamUpdate, null);
    assert.deepEqual(calls, ["LIUCAI_STORAGE_GET_RECALL_MASKS", "LIUCAI_STORAGE_GET_RECALL_MASKS", "LIUCAI_AI_CANCEL"]);

    // Restoring from bfcache re-syncs global recall mode without losing masks.
    recallGlobalEnabled = false;
    controller.handlePageShow({ persisted: true } as PageTransitionEvent);
    await controller.transitions.run(async () => {});
    assert.equal(controller.recall.enabled, false);
  } finally {
    chrome.runtime.sendMessage = originalSend;
    chrome.storage.local.get = originalGet;
  }
});

test("both preview and revealed pieces remain recall targets inside highlights", () => {
  const controller = new ContentController();
  for (const state of ["liucai-recall-peek", "liucai-recall-revealed"]) {
    const classes = ["liucai-recall-mask", state];
    const target = Object.assign(new Element(), {
      closest(selector) { return selector.split(",").some(s => classes.includes(s.trim().slice(1))) ? this : null; },
    });
    assert.equal(controller.isMaskedTarget(target), true);
    assert.equal(controller.isLiucaiUiTarget(target), true);
  }
});

test("recall allows annotated text and tags to preview, except directly on a hidden mask", async (t) => {
  const controller = new ContentController();
  controller.recall = { enabled: true };
  let shown;
  const highlight = { isConnected: true, dataset: { id: "h1", hasNote: "true", hasTags: "true" } };
  const target = (masked: boolean) => Object.assign(new Element(), {
    closest: (selector) => selector === ".liucai-highlight" ? highlight : masked ? {} : null,
  });
  const read = t.mock.method(chrome.runtime, "sendMessage", async () => ({
    ok: true, data: { id: "h1", color: "coral", note: "comment", tags: ["red"] },
  }));
  controller.mounts = {
    showHighlightTooltip(anchor, color, content) { shown = { anchor, color, ...content.props }; },
    hideHighlightTooltip() { shown = undefined; },
  };
  const enter = async (masked: boolean) => {
    controller.handleHighlightPointerOver({ target: target(masked), relatedTarget: null });
    await new Promise((resolve) => setImmediate(resolve));
  };
  await enter(false);
  assert.deepEqual(shown, { anchor: highlight, color: "coral", note: "comment", tags: ["red"] });
  await enter(true);
  assert.equal(shown, undefined);
  assert.equal(read.mock.callCount(), 1);
  await enter(false);
  assert.equal(shown.note, "comment");
});

test("a replaced body recovers the same closed sidebar hosts without duplicating them", () => {
  const controller = new ContentController();
  const appended = [];
  globalThis.document = { body: { append(host) { host.isConnected = true; appended.push(host); } } };
  const mini = { isConnected: false }, sidebar = { isConnected: false };
  controller.mounts.miniSidebar = { host: mini };
  controller.mounts.sidebar = { host: sidebar };
  controller.restoreChangedArticle();
  controller.restoreChangedArticle();
  assert.deepEqual(appended, [mini, sidebar]);
});

test("enabling recall clears in-flight hover requests so late tooltips stay hidden", async () => {
  let resolveHighlight: ((value: unknown) => void) | undefined;
  let shown = 0;
  const original = chrome.runtime.sendMessage;
  chrome.runtime.sendMessage = (_request) => new Promise((resolve) => { resolveHighlight = resolve; });
  try {
    const controller = new ContentController();
    controller.mounts = {
      hideHighlightTooltip() {},
      hidePopover() {},
      hideToolbar() {},
      showHighlightTooltip() { shown += 1; },
    };
    controller.recall = { enabled: false };
    const highlight = { isConnected: true, dataset: { id: "h1", hasNote: "true" } };
    controller.handleHighlightPointerOver({
      target: { closest: () => highlight }, relatedTarget: null, clientX: 0, clientY: 0,
    });
    assert.ok(resolveHighlight);
    const tracker = controller.hoverRequests;
    const request = { id: "h1", revision: tracker.revision };
    assert.ok(tracker.isCurrent(request));

    controller.recall.enabled = true;
    controller.closeAnswerUiForRecall();
    assert.equal(tracker.isCurrent(request), false);
    resolveHighlight({ ok: true, data: { id: "h1", note: "secret", tags: [], color: "gold" } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(shown, 0);
  } finally {
    chrome.runtime.sendMessage = original;
  }
});
