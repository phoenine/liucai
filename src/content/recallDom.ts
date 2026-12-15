import type { RecallMask, RecallMode } from "../shared/types";
import type { ContentCopy } from "../shared/localization";
import { getTextSnapshot } from "./domText.ts";
import { locateMasks } from "./recallAnchors.ts";
import { reconcileMode, toggleMask } from "./recallMode.ts";

interface Mark {
  pieces: HTMLSpanElement[];
}

type Band = { left: number; top: number; right: number; bottom: number };
type BoxRect = Band & Pick<DOMRect, "width" | "height">;

function sameLine(a: BoxRect, b: BoxRect): boolean {
  const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return overlap > Math.min(a.height, b.height) * 0.4;
}

export interface RecallDomCallbacks {
  onReveal?: (id: string, pieces: HTMLSpanElement[]) => void;
  onHide?: (id: string) => void;
  onClear?: () => void;
}

export function mergeMaskLineRects(pieces: readonly HTMLElement[]): BoxRect[] {
  const raw = pieces
    .flatMap((piece) => Array.from(piece.getClientRects()))
    .filter((rect) => rect.width > 0.5 && rect.height > 0.5);

  // Group fragments that share the same visual line regardless of text-node or inline-tag splits.
  const lines: BoxRect[][] = [];
  for (const rect of raw) {
    const line = lines.find(([first]) => sameLine(first, rect));
    if (line) line.push(rect);
    else lines.push([rect]);
  }

  const merged: BoxRect[] = [];
  for (const line of lines) {
    line.sort((a, b) => a.left - b.left);
    let current = line[0];
    for (let i = 1; i < line.length; i += 1) {
      const next = line[i];
      // Bridge whitespace between inline fragments without filling a column gutter.
      if (next.left - current.right <= Math.min(current.height, next.height) * 0.8) {
        const left = current.left;
        const top = Math.min(current.top, next.top);
        const right = Math.max(current.right, next.right);
        const bottom = Math.max(current.bottom, next.bottom);
        current = { left, top, right, bottom, width: right - left, height: bottom - top };
      } else {
        merged.push(current);
        current = next;
      }
    }
    merged.push(current);
  }

  return merged.sort((a, b) => a.top - b.top || a.left - b.left);
}

export function buildFocusOutlinePath(rects: readonly BoxRect[]): string {
  if (!rects.length) return "";
  const padded = rects.map((rect) => ({
    left: rect.left - 4,
    top: rect.top - 2,
    right: rect.right + 4,
    bottom: rect.bottom + 2,
  }));

  // Group vertically adjacent, horizontally overlapping line bands into single closed shapes.
  const components: Band[][] = [];
  for (const band of padded) {
    const lastComponent = components[components.length - 1];
    const prev = lastComponent?.[lastComponent.length - 1];
    const overlapsX = prev && Math.min(prev.right, band.right) - Math.max(prev.left, band.left) > 4;
    const closeY = prev && band.top - prev.bottom <= 10;
    if (prev && overlapsX && closeY && band.bottom > prev.bottom) {
      prev.bottom = band.top = (prev.bottom + band.top) / 2;
      if (Math.abs(band.left - prev.left) <= 2) band.left = prev.left = Math.min(prev.left, band.left);
      if (Math.abs(band.right - prev.right) <= 2) band.right = prev.right = Math.max(prev.right, band.right);
      lastComponent.push(band);
    } else {
      components.push([band]);
    }
  }

  return components.map((bands) => traceRoundedBands(bands)).join(" ");
}

function traceRoundedBands(bands: readonly Band[]): string {
  const points: Array<{ x: number; y: number }> = [
    { x: bands[0].left, y: bands[0].top },
    { x: bands[0].right, y: bands[0].top },
  ];
  for (let i = 0; i < bands.length - 1; i += 1) {
    points.push({ x: bands[i].right, y: bands[i].bottom });
    if (bands[i].right !== bands[i + 1].right) {
      points.push({ x: bands[i + 1].right, y: bands[i + 1].top });
    }
  }
  const last = bands[bands.length - 1];
  points.push({ x: last.right, y: last.bottom }, { x: last.left, y: last.bottom });
  for (let i = bands.length - 1; i > 0; i -= 1) {
    points.push({ x: bands[i].left, y: bands[i].top });
    if (bands[i].left !== bands[i - 1].left) {
      points.push({ x: bands[i - 1].left, y: bands[i - 1].bottom });
    }
  }
  return roundedPolygonPath(dedupeCollinear(points));
}

function dedupeCollinear(points: Array<{ x: number; y: number }>): Array<{ x: number; y: number }> {
  const clean: Array<{ x: number; y: number }> = [];
  for (const pt of points) {
    const prev = clean[clean.length - 1];
    if (prev && Math.abs(prev.x - pt.x) < 0.1 && Math.abs(prev.y - pt.y) < 0.1) continue;
    clean.push(pt);
  }
  return clean.filter((pt, i) => {
    const prev = clean[(i - 1 + clean.length) % clean.length];
    const next = clean[(i + 1) % clean.length];
    return !(Math.abs(prev.x - pt.x) < 0.1 && Math.abs(pt.x - next.x) < 0.1)
      && !(Math.abs(prev.y - pt.y) < 0.1 && Math.abs(pt.y - next.y) < 0.1);
  });
}

function roundedPolygonPath(points: Array<{ x: number; y: number }>): string {
  const n = points.length;
  if (n < 3) return "";
  const parts: string[] = [];
  for (let i = 0; i < n; i += 1) {
    const prev = points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];
    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const len1 = Math.hypot(dx1, dy1);
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const len2 = Math.hypot(dx2, dy2);
    const r = Math.min(5, len1 / 2, len2 / 2);
    const sx = curr.x - (dx1 / len1) * r;
    const sy = curr.y - (dy1 / len1) * r;
    const ex = curr.x + (dx2 / len2) * r;
    const ey = curr.y + (dy2 / len2) * r;
    parts.push(i === 0 ? `M${sx.toFixed(1)},${sy.toFixed(1)}` : `L${sx.toFixed(1)},${sy.toFixed(1)}`);
    parts.push(`Q${curr.x.toFixed(1)},${curr.y.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`);
  }
  parts.push("Z");
  return parts.join("");
}

export function recallDeleteAnchorRect(lines: readonly BoxRect[]): BoxRect | null {
  if (!lines.length) return null;
  return lines.reduce((anchor, rect) =>
    sameLine(lines[0], rect) && rect.right > anchor.right ? rect : anchor);
}

export class RecallDom {
  mode: RecallMode = { enabled: false };
  located = new Set<string>();
  private marks = new Map<string, Mark>();
  private focusedId?: string;
  private notice?: HTMLElement;
  private timer?: number;
  private readonly callbacks: RecallDomCallbacks;

  constructor(callbacks: RecallDomCallbacks = {}) {
    this.callbacks = callbacks;
  }

  show(message: string): void {
    window.clearTimeout(this.timer);
    const notice = this.notice ?? document.createElement("div");
    notice.className = "liucai-transient-ui liucai-recall-notice";
    notice.role = "status";
    notice.textContent = message;
    notice.style.left = "50%";
    notice.style.top = "12%";
    if (!notice.isConnected) document.body.append(notice);
    this.notice = notice;
    this.timer = window.setTimeout(() => notice.remove(), 3000);
  }

  clear(): void {
    this.focusedId = undefined;
    this.callbacks.onClear?.();
    this.notice?.remove();
    window.clearTimeout(this.timer);
    for (const id of this.marks.keys()) this.unwrap(id);
  }

  clearFocus(id?: string): void {
    if (!this.focusedId || (id && this.focusedId !== id)) return;
    const currentId = this.focusedId;
    this.focusedId = undefined;
    const mark = this.marks.get(currentId);
    if (mark && this.mode.enabled && this.mode.progressById.get(currentId)?.state === "revealed") {
      this.paint(mark, true, false, false);
    }
  }

  removeMask(id: string): void {
    this.unwrap(id);
    this.located.delete(id);
    if (this.mode.enabled) {
      const next = new Map(this.mode.progressById);
      next.delete(id);
      this.mode = { enabled: true, progressById: next };
    }
  }

  private unwrap(id: string): void {
    const mark = this.marks.get(id);
    if (!mark) return;
    if (this.focusedId === id) this.focusedId = undefined;
    this.callbacks.onHide?.(id);
    for (const piece of mark.pieces) piece.replaceWith(...piece.childNodes);
    this.marks.delete(id);
  }

  render(records: RecallMask[], labels: ContentCopy["recall"]): void {
    this.clear();
    this.located.clear();
    if (this.mode.enabled) this.mode = reconcileMode(this.mode, records.map(({ id }) => id));
    if (!records.length) return;
    const snapshot = getTextSnapshot();
    const locations = locateMasks(snapshot, records);
    this.located = new Set(locations.keys());
    if (!this.mode.enabled) return;

    // Split from right to left so earlier offsets in a shared text node stay valid.
    for (const [id, range] of [...locations].sort((a, b) => b[1].start - a[1].start)) {
      const pieces: HTMLSpanElement[] = [];
      const mark: Mark = { pieces };
      this.marks.set(id, mark);
      try {
        for (const { node, start, end } of snapshot.entries) {
          if (start >= range.end) break;
          if (end <= range.start) continue;
          if (range.end < end) node.splitText(range.end - start);
          const text = range.start > start ? node.splitText(range.start - start) : node;
          const piece = document.createElement("span");
          piece.onpointerenter = (event) => {
            if (event.isTrusted && event.pointerType === "mouse" && !event.buttons
              && this.mode.enabled && this.mode.progressById.get(id)?.state === "hidden") {
              this.paint(mark, false, true);
            }
          };
          piece.onpointerleave = (event) => {
            if (!event.isTrusted || mark.pieces.some((other) => other === event.relatedTarget)) return;
            if (this.mode.enabled && this.mode.progressById.get(id)?.state === "hidden") this.paint(mark, false);
          };
          piece.title = labels.hint;
          piece.onclick = (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!event.isTrusted || this.marks.get(id) !== mark) return;
            this.toggle(id);
          };
          pieces.push(piece);
          text.before(piece);
          piece.append(text);
        }
        this.paint(mark, this.mode.progressById.get(id)?.state === "revealed", false, this.focusedId === id);
      } catch {
        this.unwrap(id);
        this.located.delete(id);
      }
    }
  }

  isAttached(id: string): boolean {
    const mark = this.marks.get(id);
    return !!mark && mark.pieces.length > 0 && mark.pieces.every((piece) => piece.isConnected);
  }

  private paint(mark: Mark, revealed: boolean, peek = false, focused = false): void {
    for (const piece of mark.pieces) {
      piece.ariaHidden = String(!revealed);
      piece.className = "liucai-recall-mask" + (
        revealed
          ? " liucai-recall-revealed" + (focused ? " liucai-recall-focused" : "")
          : peek
            ? " liucai-recall-peek"
            : ""
      );
    }
  }

  private toggle(id: string): void {
    const mark = this.marks.get(id);
    const next = toggleMask(this.mode, id);
    if (!mark || !next.enabled || next === this.mode) return;
    this.mode = next;
    const revealed = next.progressById.get(id)?.state === "revealed";
    if (revealed) {
      this.clearFocus();
      this.focusedId = id;
      this.paint(mark, true, false, true);
      this.callbacks.onReveal?.(id, mark.pieces);
    } else {
      if (this.focusedId === id) this.focusedId = undefined;
      this.paint(mark, false);
      this.callbacks.onHide?.(id);
    }
  }
}
