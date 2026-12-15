import assert from "node:assert/strict";
import test from "node:test";
import { buildFocusOutlinePath, mergeMaskLineRects, RecallDom, recallDeleteAnchorRect } from "../src/content/recallDom.ts";

class FakeElement {
  tagName: string;
  className = "";
  ariaHidden = "";
  title = "";
  dataset: Record<string, string> = {};
  childNodes: unknown[] = [];
  replaced = false;
  isConnected = true;
  style = {};
  rects = [{ left: 0, right: 40, top: 20, bottom: 38, width: 40, height: 18 }];
  getClientRects() { return this.rects; }

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  append(...nodes: unknown[]) { this.childNodes.push(...nodes); }
  before() {}
  replaceWith() { this.replaced = true; }
  remove() {}
  removeAttribute(name: string) { delete (this as unknown as Record<string, unknown>)[name]; }
  closest() { return null; }
  querySelectorAll() { return []; }
  contains() { return true; }
  getBoundingClientRect() { return this.rects[0]; }
}

function setup() {
  const parent = new FakeElement("div");
  const textNode = {
    nodeValue: "abcdef",
    parentElement: parent,
    splitText(offset: number) {
      const rest = this.nodeValue.slice(offset);
      this.nodeValue = this.nodeValue.slice(0, offset);
      return { nodeValue: rest, parentElement: parent, before() {} };
    },
    before() {},
  };
  const window = {
    clearTimeout() {},
    setTimeout() { return 0; },
    addEventListener() {},
    removeEventListener() {},
  };
  Object.assign(globalThis, {
    window, innerWidth: 1024,
    Element: FakeElement,
    NodeFilter: { SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 1 },
    document: {
      body: { contains: () => true, append() {} },
      designMode: "off",
      createElement: (tagName: string) => new FakeElement(tagName),
      createRange: () => ({
        start: 0,
        end: 0,
        commonAncestorContainer: parent,
        setStart(_node: unknown, offset: number) { this.start = offset; },
        setEnd(_node: unknown, offset: number) { this.end = offset; },
        toString() { return "abcdef".slice(this.start, this.end); },
      }),
      createTreeWalker: () => {
        let done = false;
        return {
          currentNode: textNode,
          nextNode() {
            if (done) return false;
            done = true;
            return true;
          },
        };
      },
      elementFromPoint: () => null,
    },
  });
  return { textNode };
}

const labels = { hint: "hint" } as never;
const record = {
  id: "one", canonicalUrl: "https://example.org/", createdAt: "",
  selector: { start: 1, end: 3, exact: "bc", prefix: "a", suffix: "def" },
};

test("hover is visual only and click toggles reveal without focus controls", () => {
  setup();
  const events: string[] = [];
  const dom = new RecallDom({
    onReveal: (id) => events.push(`reveal:${id}`),
    onHide: (id) => events.push(`hide:${id}`),
    onClear: () => events.push("clear"),
  });
  dom.mode = { enabled: true, progressById: new Map() };
  dom.render([record], labels);
  const marks = (dom as unknown as { marks: Map<string, { pieces: Array<FakeElement & Record<string, (e: unknown) => void>> }> }).marks;
  const piece = marks.get("one")!.pieces[0];
  const base = { isTrusted: true, preventDefault() {}, stopPropagation() {} };
  const hover = { ...base, pointerType: "mouse", buttons: 0 };

  piece.onpointerenter({ ...hover, isTrusted: false });
  piece.onpointerenter({ ...hover, pointerType: "touch" });
  piece.onclick({ ...base, isTrusted: false });
  assert.equal(piece.className, "liucai-recall-mask");
  assert.deepEqual(events, ["clear"]);

  piece.onpointerenter(hover);
  assert.match(piece.className, /liucai-recall-peek/);
  assert.equal(piece.ariaHidden, "true");
  assert.deepEqual(events, ["clear"]);

  piece.onpointerleave(hover);
  assert.equal(piece.className, "liucai-recall-mask");

  piece.onpointerenter(hover);
  piece.onclick(base);
  piece.onpointerleave(hover);
  assert.equal(dom.mode.enabled && dom.mode.progressById.get("one")?.state, "revealed");
  assert.match(piece.className, /liucai-recall-revealed/);
  assert.match(piece.className, /liucai-recall-focused/);
  assert.equal(piece.ariaHidden, "false");
  assert.deepEqual(events, ["clear", "reveal:one"]);

  dom.clearFocus("one");
  assert.match(piece.className, /liucai-recall-revealed/);
  assert.doesNotMatch(piece.className, /liucai-recall-focused/);

  piece.onclick(base);
  assert.equal(dom.mode.enabled && dom.mode.progressById.get("one")?.state, "hidden");
  assert.equal(piece.className, "liucai-recall-mask");
  assert.equal(piece.ariaHidden, "true");
  assert.deepEqual(events, ["clear", "reveal:one", "hide:one"]);
});

test("stale mask pieces cannot toggle the current mark", () => {
  const { textNode } = setup();
  const dom = new RecallDom();
  dom.mode = { enabled: true, progressById: new Map() };
  dom.render([record], labels);
  const marks = (dom as unknown as { marks: Map<string, { pieces: Array<FakeElement & { onclick: (e: unknown) => void }> }> }).marks;
  const stale = marks.get("one")!.pieces[0];
  textNode.nodeValue = "abcdef";
  dom.render([record], labels);
  const click = { isTrusted: true, preventDefault() {}, stopPropagation() {} };
  stale.onclick(click);
  assert.equal(dom.mode.enabled && dom.mode.progressById.get("one")?.state, "hidden");
  marks.get("one")!.pieces[0].onclick(click);
  assert.equal(dom.mode.enabled && dom.mode.progressById.get("one")?.state, "revealed");
});

test("removeMask unwraps only the deleted mask and keeps remaining marks intact", () => {
  setup();
  const events: string[] = [];
  const dom = new RecallDom({
    onReveal: (id) => events.push(`reveal:${id}`),
    onHide: (id) => events.push(`hide:${id}`),
  });
  const second = {
    id: "two", canonicalUrl: "https://example.org/", createdAt: "",
    selector: { start: 4, end: 6, exact: "ef", prefix: "abcd", suffix: "" },
  };
  dom.mode = { enabled: true, progressById: new Map() };
  dom.render([record, second], labels);
  const marks = (dom as unknown as { marks: Map<string, { pieces: Array<FakeElement & { onclick: (e: unknown) => void }> }> }).marks;
  const firstPiece = marks.get("one")!.pieces[0];
  const secondPiece = marks.get("two")!.pieces[0];
  secondPiece.onclick({ isTrusted: true, preventDefault() {}, stopPropagation() {} });
  assert.equal(secondPiece.ariaHidden, "false");

  dom.removeMask("one");
  assert.equal(firstPiece.replaced, true);
  assert.equal(secondPiece.replaced, false);
  assert.equal(marks.has("one"), false);
  assert.equal(marks.get("two")?.pieces[0], secondPiece);
  assert.equal(dom.located.has("one"), false);
  assert.equal(dom.located.has("two"), true);
  assert.deepEqual(events, ["reveal:two", "hide:one"]);
});

test("recallDeleteAnchorRect chooses the top-right rect of the first line", () => {
  const first = new FakeElement("span");
  first.rects = [
    { left: 120, right: 320, top: 40, bottom: 58, width: 200, height: 18 },
    { left: 40, right: 160, top: 64, bottom: 82, width: 120, height: 18 },
  ];
  const lines = mergeMaskLineRects([first as unknown as HTMLElement]);
  const anchor = recallDeleteAnchorRect(lines);
  assert.deepEqual(anchor, first.rects[0]);
  const path = buildFocusOutlinePath(lines);
  assert.equal(path.match(/Z/g)?.length, 1);
  assert.doesNotMatch(path, /NaN|Infinity/);
  assert.match(path, /Q324\.0,38\.0 /);
  assert.match(path, /Q36\.0,84\.0 /);
});

function fragment(left: number, right: number, top = 40, height = 18): HTMLElement {
  const piece = new FakeElement("span");
  piece.rects = [{ left, right, top, height, width: right - left, bottom: top + height }];
  return piece as unknown as HTMLElement;
}

test("inline punctuation, spaces and a final word share one outline and delete anchor", () => {
  const lines = mergeMaskLineRects([
    fragment(10, 100), fragment(100, 104, 42, 14), fragment(109, 200), fragment(200, 200), fragment(200, 248),
  ]);
  assert.deepEqual(lines, [{ left: 10, right: 248, top: 40, bottom: 58, width: 238, height: 18 }]);
  assert.equal(recallDeleteAnchorRect(lines)?.right, 248);
  assert.equal(buildFocusOutlinePath(lines), buildFocusOutlinePath(mergeMaskLineRects([fragment(10, 248)])));
});

test("separate columns and distant paragraphs do not enclose unrelated text", () => {
  const lines = mergeMaskLineRects([fragment(10, 90), fragment(160, 240), fragment(10, 300, 130)]);
  assert.equal(buildFocusOutlinePath(lines).match(/Z/g)?.length, 3);
  assert.equal(recallDeleteAnchorRect(lines)?.right, 240);
  assert.equal(recallDeleteAnchorRect(mergeMaskLineRects([fragment(10, 10)])), null);
  assert.equal(buildFocusOutlinePath([]), "");
});
