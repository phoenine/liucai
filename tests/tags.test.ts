import assert from "node:assert/strict";
import test from "node:test";
import { MAX_HIGHLIGHT_TAGS, parseTags } from "../src/content/tags.ts";

test("keeps client tag limit aligned with the server cap", () => {
  assert.equal(MAX_HIGHLIGHT_TAGS, 100);
});

test("normalizes and deduplicates tags", () => {
  assert.deepEqual(parseTags("#AI，Agent\nAI, 测试"), ["AI", "Agent", "测试"]);
});

test("ignores empty tag fragments", () => {
  assert.deepEqual(parseTags("，, \n #产品 "), ["产品"]);
});
