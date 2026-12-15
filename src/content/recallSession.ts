import type { ContentCopy } from "../shared/localization";
import { LOCAL_DATABASE_SCOPE_STORAGE_KEY, RECALL_MODE_STORAGE_KEY } from "../shared/messages.ts";
import { loadRecallModeEnabled, normalizeRecallModeEnabled, saveRecallModeEnabled } from "../settings/recallPreferences.ts";
import type { RecallMask, RecallMaskPage } from "../shared/types";
import { recallStorage } from "../storage/storageClient.ts";
import { getTextSnapshot } from "./domText.ts";
import { locateMasks, maskConflict, maskSelector, sameSelector } from "./recallAnchors.ts";
import { RecallDom, type RecallDomCallbacks } from "./recallDom.ts";
import { canonicalizeUrl } from "./url.ts";

export function supportsRecall(): boolean {
  return window === window.top && document.contentType === "text/html"
    && !document.querySelector('body > embed[type="application/pdf"]');
}

export async function recallPage(canonicalUrl: string): Promise<RecallMaskPage> {
  const scope = (await chrome.storage.local.get(LOCAL_DATABASE_SCOPE_STORAGE_KEY))[LOCAL_DATABASE_SCOPE_STORAGE_KEY];
  if (typeof scope !== "string") throw new Error("SCOPE_CHANGED");
  return { scope, canonicalUrl };
}

export async function readMaskCount(url: string): Promise<number | null> {
  if (!supportsRecall()) return 0;
  try {
    return (await recallStorage.getRecallMasks(await recallPage(url))).length;
  } catch {
    return null;
  }
}

// One instance per page and active database. Disposed sessions never publish late replies.
export class RecallSession {
  readonly dom: RecallDom;
  private records: RecallMask[] = [];
  private failed = false;
  private loaded = false;
  private disposed = false;
  private busy = false;
  private loading = false;
  private pendingLoad = false;
  private page?: RecallMaskPage;
  private readonly url: string;
  private readonly labels: () => ContentCopy["recall"];
  private readonly changed: () => void;
  private readonly modeChanged?: (enabled: boolean) => void;

  constructor(
    url: string,
    labels: () => ContentCopy["recall"],
    changed: () => void,
    modeChanged?: (enabled: boolean) => void,
    domCallbacks?: RecallDomCallbacks,
  ) {
    this.url = url;
    this.labels = labels;
    this.changed = changed;
    this.modeChanged = modeChanged;
    this.dom = new RecallDom(domCallbacks);
  }

  get active(): boolean {
    return !this.disposed && canonicalizeUrl(location.href) === this.url;
  }

  dispose(): void {
    this.disposed = true;
    this.pendingLoad = false;
    this.loading = false;
    this.loaded = false;
    this.dom.clear();
    this.dom.mode = { enabled: false };
    this.records = [];
  }

  get enabled(): boolean {
    return this.dom.mode.enabled;
  }

  clearFocus(id?: string): void {
    this.dom.clearFocus(id);
  }

  private setMode(enabled: boolean): void {
    if (this.dom.mode.enabled === enabled) return;
    this.dom.mode = enabled ? { enabled: true, progressById: new Map() } : { enabled: false };
    this.modeChanged?.(enabled);
  }

  private render(): void {
    if (!this.active) return;
    this.dom.render(this.records, this.labels());
    this.changed();
  }

  redraw<T>(operation: () => T): T {
    this.dom.clear();
    try {
      return operation();
    } finally {
      this.render();
    }
  }

  restoreMissing(): void {
    const mode = this.dom.mode;
    if (!this.active || !mode.enabled) return;
    const missing = this.records.filter(({ id }) => !this.dom.isAttached(id));
    if (!missing.length) return;
    const locations = locateMasks(getTextSnapshot(), this.records);
    if (missing.some(({ id }) => locations.has(id))) this.render();
  }

  private async readState(): Promise<{ records: RecallMask[]; globalEnabled: boolean }> {
    const stored = await chrome.storage.local.get([LOCAL_DATABASE_SCOPE_STORAGE_KEY, RECALL_MODE_STORAGE_KEY]);
    const scope = stored[LOCAL_DATABASE_SCOPE_STORAGE_KEY];
    if (typeof scope !== "string") throw new Error("SCOPE_CHANGED");
    this.page ??= { scope, canonicalUrl: this.url };
    if (!this.active) throw new Error("PAGE_MISMATCH");
    const records = await recallStorage.getRecallMasks(this.page);
    if (!this.active) throw new Error("PAGE_MISMATCH");
    this.failed = false;
    return { records, globalEnabled: normalizeRecallModeEnabled(stored[RECALL_MODE_STORAGE_KEY]) };
  }

  private async read(): Promise<RecallMask[]> {
    this.page ??= await recallPage(this.url);
    if (!this.active) throw new Error("PAGE_MISMATCH");
    const records = await recallStorage.getRecallMasks(this.page);
    if (!this.active) throw new Error("PAGE_MISMATCH");
    this.failed = false;
    return records;
  }

  private finish(): void {
    this.busy = false;
    const pending = this.pendingLoad;
    this.pendingLoad = false;
    if (pending) void this.load();
  }

  async load(onlyIfChanged = false): Promise<void> {
    if (!this.active) return;
    if (this.busy) {
      this.pendingLoad = true;
      return;
    }
    this.busy = true;
    this.loading = true;
    this.changed();
    try {
      const { records, globalEnabled } = await this.readState();
      if (!this.active) return;
      if (this.pendingLoad) return;
      // An immutable mask echoed by the server should not disturb focus or an active selection.
      if (onlyIfChanged && this.loaded && this.enabled === globalEnabled
        && records.length === this.records.length && records.every((record, i) => record.id === this.records[i].id)) return;
      this.records = records;
      this.loaded = true;
      this.setMode(globalEnabled);
    } catch {
      if (!this.active) return;
      this.failed = true;
      this.records = [];
      this.setMode(false);
    } finally {
      this.loading = false;
      this.finish();
    }
    this.render();
  }

  async syncGlobalMode(enabled?: boolean): Promise<void> {
    if (!this.active) return;
    const target = enabled ?? await loadRecallModeEnabled().catch(() => this.dom.mode.enabled);
    if (!this.active) return;
    // An in-flight load may have captured the previous preference before reading masks.
    if (this.loading && !target) this.pendingLoad = true;
    if (target === this.dom.mode.enabled) {
      if (target && !this.loaded && !this.busy) {
        await this.load();
      } else if (target) {
        this.restoreMissing();
      }
      return;
    }
    if (target) {
      await this.load();
      return;
    }
    this.setMode(false);
    this.render();
  }

  async create(range: Range, selectedText: string): Promise<void> {
    if (!this.active) return;
    const labels = this.labels();
    if (this.busy) return this.dom.show(labels.failed);
    const initial = getTextSnapshot();
    const candidate = maskSelector(range, initial);
    if (!candidate || candidate.exact !== selectedText.trim()) return this.dom.show(labels.invalid);
    this.busy = true;
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const records = await this.read();
        if (!this.active) return;
        const snapshot = getTextSnapshot();
        const current = maskSelector(range, snapshot);
        if (initial.text !== snapshot.text || !current || !sameSelector(current, candidate)) {
          return this.dom.show(labels.invalid);
        }
        const conflict = maskConflict(candidate, records, locateMasks(snapshot, records));
        if (conflict) {
          this.records = records;
          this.render();
          return this.dom.show(labels[conflict]);
        }
        try {
          const saved = await recallStorage.addRecallMask(this.page!, candidate, records.map(({ id }) => id));
          if (!this.active) return;
          this.records = [...records, saved].sort((a, b) => a.selector.start - b.selector.start || a.id.localeCompare(b.id));
        } catch (error) {
          if (error instanceof Error && error.message === "SCOPE_CHANGED") return;
          if (error instanceof Error && error.message === "STALE_MASKS" && !attempt) continue;
          // A lost reply may follow a committed write. Never blindly resubmit.
          const recovered = await this.read();
          if (!this.active) return;
          this.records = recovered;
          if (!this.records.some((mask) => sameSelector(mask.selector, candidate))) {
            this.render();
            return this.dom.show(labels.failed);
          }
        }
        this.loaded = true;
        await saveRecallModeEnabled(true).catch(() => undefined);
        if (!this.active) return;
        this.setMode(true);
        this.render();
        return this.dom.show(labels.added);
      }
    } catch {
      if (this.active) {
        this.failed = true;
        this.changed();
        this.dom.show(labels.failed);
      }
    } finally {
      this.finish();
    }
  }

  async deleteMask(id: string): Promise<void> {
    if (!this.active || !this.page) return;
    if (this.busy) return this.dom.show(this.labels().failed);
    this.busy = true;
    try {
      await recallStorage.deleteRecallMask(this.page, id);
      if (!this.active) return;
      this.records = this.records.filter((record) => record.id !== id);
      this.render();
    } catch {
      if (!this.active) return;
      try {
        const records = await this.read();
        if (!this.active) return;
        if (!records.some((record) => record.id === id)) {
          this.records = records;
          this.render();
          return;
        }
      } catch {
        if (!this.active) return;
        this.failed = true;
        this.changed();
      }
      this.dom.show(this.labels().failed);
    } finally {
      this.finish();
    }
  }
}
