import type { HighlightSelector, RecallMask } from "../shared/types";
import { isMaskSelector } from "../shared/messages.ts";
import { LIUCAI_UI_SELECTOR, similarity, type DocumentTextSnapshot } from "./domText.ts";

type Interval = Pick<HighlightSelector, "start" | "end">;

const excluded = [
  LIUCAI_UI_SELECTOR, "script", "style", "noscript",
  "form", "input", "textarea", "select", "button", "img", "picture", "audio", "video",
  "canvas", "svg", "math", "iframe", "object", "embed", "[contenteditable]:not([contenteditable=false])",
].join(",");

function plainText(range: Range): boolean {
  const node = range.commonAncestorContainer;
  const root = node instanceof Element ? node : node.parentElement;
  if (!root || !document.body.contains(root) || root.closest(excluded) || document.designMode === "on") return false;
  if (node instanceof Element) {
    for (const element of node.querySelectorAll(excluded)) {
      if (range.intersectsNode(element)) return false;
    }
  }
  return true;
}

function verifiedRange(snapshot: DocumentTextSnapshot, { start, end }: Interval): Range | null {
  const first = snapshot.entries.find((entry) => entry.end > start);
  const last = snapshot.entries.find((entry) => entry.end >= end);
  if (!first || !last) return null;
  const range = document.createRange();
  range.setStart(first.node, start - first.start);
  range.setEnd(last.node, end - last.start);
  return range.toString() === snapshot.text.slice(start, end) && plainText(range) ? range : null;
}

export function maskSelector(range: Range, snapshot: DocumentTextSnapshot): HighlightSelector | null {
  const raw = range.toString();
  const exact = raw.trim();
  if (!exact || !plainText(range)) return null;
  const first = snapshot.entries.find(({ node }) => range.intersectsNode(node));
  if (!first) return null;
  const offset = first.node === range.startContainer ? range.startOffset : 0;
  const start = first.start + offset + raw.length - raw.trimStart().length;
  const end = start + exact.length;
  if (snapshot.text.slice(start, end) !== exact || !verifiedRange(snapshot, { start, end })) return null;
  return {
    start, end, exact,
    prefix: snapshot.text.slice(Math.max(0, start - 80), start),
    suffix: snapshot.text.slice(end, end + 80),
  };
}

export function locateMask(text: string, selector: HighlightSelector): Interval | null {
  if (!isMaskSelector(selector)) return null;
  const { exact, prefix, suffix, start, end } = selector;
  const original = text.slice(start, end) === exact;
  if (original && text.slice(Math.max(0, start - 80), start) === prefix
    && text.slice(end, end + 80) === suffix) return { start, end };

  let best = -1;
  let match: Interval | null = null;
  for (let i = text.indexOf(exact); i !== -1; i = text.indexOf(exact, i + 1)) {
    const stop = i + exact.length;
    const score = (prefix ? similarity(text.slice(Math.max(0, i - prefix.length), i), prefix) : 0)
      + (suffix ? similarity(text.slice(stop, stop + suffix.length), suffix) : 0);
    if (score > best) {
      best = score;
      match = { start: i, end: stop };
    } else if (score === best) {
      match = null;
    }
  }
  return best >= 0.2 ? match : null;
}

export function withoutConflicts(locations: Map<string, Interval>): Map<string, Interval> {
  const safe = new Map(locations);
  let furthest: [string, Interval] | undefined;
  for (const entry of [...locations].sort((a, b) => a[1].start - b[1].start)) {
    if (furthest && entry[1].start < furthest[1].end) {
      safe.delete(furthest[0]);
      safe.delete(entry[0]);
    }
    if (!furthest || entry[1].end > furthest[1].end) furthest = entry;
  }
  return safe;
}

// Independently created masks may overlap at their original offsets. Prefer the leftmost,
// then longest, then lowest ID. Relocation collisions still require the stricter safety check.
export function selectOriginalMasks(locations: Map<string, Interval>): Map<string, Interval> {
  const selected = new Map<string, Interval>();
  let end = 0;
  for (const [id, interval] of [...locations].sort(([a, x], [b, y]) =>
    x.start - y.start || y.end - x.end || a.localeCompare(b))) {
    if (interval.start < end) continue;
    selected.set(id, interval);
    end = interval.end;
  }
  return selected;
}

export function locateMasks(snapshot: DocumentTextSnapshot, records: RecallMask[]) {
  const original = new Map<string, Interval>();
  const locations = new Map<string, Interval>();
  for (const record of records) {
    const location = locateMask(snapshot.text, record.selector);
    if (!location || !verifiedRange(snapshot, location)) continue;
    const target = location.start === record.selector.start ? original : locations;
    target.set(record.id, location);
  }
  for (const [id, location] of selectOriginalMasks(original)) locations.set(id, location);
  return withoutConflicts(locations);
}

export function sameSelector(a: HighlightSelector, b: HighlightSelector): boolean {
  return a.start === b.start && a.end === b.end && a.exact === b.exact
    && a.prefix === b.prefix && a.suffix === b.suffix;
}

export function maskConflict(
  candidate: HighlightSelector, records: RecallMask[], locations: Map<string, Interval>,
): "duplicate" | "overlap" | null {
  for (const record of records) {
    const match = locations.get(record.id);
    if (sameSelector(candidate, record.selector)
      || (match?.start === candidate.start && match.end === candidate.end)) return "duplicate";
    if (match && candidate.start < match.end && match.start < candidate.end) return "overlap";
  }
  return null;
}
