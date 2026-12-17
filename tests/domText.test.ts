import assert from "node:assert/strict";
import test from "node:test";
import { locateSelectorOffsets } from "../src/content/domText.ts";
import type { HighlightSelector } from "../src/shared/types.ts";

function buildSelector(text: string, exact: string, occurrence = 0): HighlightSelector {
  const start = occurrence === 0
    ? text.indexOf(exact)
    : text.indexOf(exact, text.indexOf(exact) + exact.length);
  assert.ok(start >= 0);
  const end = start + exact.length;
  return {
    exact,
    prefix: text.slice(Math.max(0, start - 80), start),
    suffix: text.slice(end, end + 80),
    start,
    end,
  };
}

test("relocates a highlight when swapped paragraphs put another identical phrase at the old offset", () => {
  const paragraphA = "Alpha intro before the target sentence. Shared highlight target. Alpha outro after it.";
  const paragraphB = "Bravo intro before the target sentence. Shared highlight target. Bravo outro after it.";
  assert.equal(paragraphA.indexOf("Shared highlight target."), paragraphB.indexOf("Shared highlight target."));

  const originalDoc = `${paragraphA}\n${paragraphB}`;
  const selector = buildSelector(originalDoc, "Shared highlight target.");
  const reorderedDoc = `${paragraphB}\n${paragraphA}`;

  const located = locateSelectorOffsets(reorderedDoc, selector);
  assert.ok(located);
  assert.equal(reorderedDoc.slice(located.start, located.end), "Shared highlight target.");
  assert.ok(
    reorderedDoc.slice(located.start - 15, located.end + 15).includes("Alpha outro"),
    "Highlight must follow Paragraph A rather than attaching to Paragraph B at the old offset",
  );
});

test("returns null rather than attaching to another paragraph when the original paragraph was removed", () => {
  const paragraphA = "Alpha unique context before. Shared sentence. Alpha unique context after.";
  const paragraphB = "Bravo totally different before. Shared sentence. Bravo totally different after.";
  const selector = buildSelector(`${paragraphA}\n${paragraphB}`, "Shared sentence.");

  assert.equal(locateSelectorOffsets(paragraphB, selector), null);
});

test("returns null when multiple relocated candidates tie with identical context", () => {
  const pad = "x".repeat(90);
  const block = `${pad} Repeated context before. Target phrase. Repeated context after. ${pad}`;
  const selector = buildSelector(`Header\n${block}\n${block}`, "Target phrase.");
  const shifted = `Longer header added here\n${block}\n${block}`;

  assert.equal(locateSelectorOffsets(shifted, selector), null);
});

test("still restores at the original offset when only one side of the nearby context changed", () => {
  const original = "Intro wording before. Important takeaway. Trailing context after.";
  const selector = buildSelector(original, "Important takeaway.");
  // Same length replacement in prefix so original offset still holds Important takeaway, while suffix matches.
  const minorEdit = "Intro tweaked before. Important takeaway. Trailing context after.";

  const located = locateSelectorOffsets(minorEdit, selector);
  assert.deepEqual(located, { start: selector.start, end: selector.end });
});
