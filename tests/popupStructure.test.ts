import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  getPageTotalMarks,
  isPageEmpty,
  resolvePageCardPresentation,
} from "../src/popupPageState.ts";
import { getPopupCopy } from "../src/shared/localization.ts";

test("derives page card mode and total marks across disabled, empty, stats, and unknown-mask states", () => {
  assert.deepEqual(
    resolvePageCardPresentation({
      disabled: true,
      highlightCount: 0,
      noteCount: 0,
      tagCount: 0,
      maskCount: 0,
    }),
    { mode: "disabled", summary: { kind: "empty" } },
  );

  // Notes and tags belong to highlights and must not be double-counted in totalMarks.
  assert.deepEqual(
    resolvePageCardPresentation({
      disabled: true,
      highlightCount: 3,
      noteCount: 2,
      tagCount: 4,
      maskCount: 1,
    }),
    { mode: "disabled", summary: { kind: "exact", totalMarks: 4 } },
  );

  assert.deepEqual(
    resolvePageCardPresentation({
      disabled: true,
      highlightCount: 0,
      noteCount: 0,
      tagCount: 0,
      maskCount: 2,
    }),
    { mode: "disabled", summary: { kind: "exact", totalMarks: 2 } },
  );

  // Unknown maskCount (null) must never be coerced to 0 in disabled state.
  assert.deepEqual(
    resolvePageCardPresentation({
      disabled: true,
      highlightCount: 0,
      noteCount: 0,
      tagCount: 0,
      maskCount: null,
    }),
    { mode: "disabled", summary: { kind: "masks-unavailable", highlightCount: 0 } },
  );

  assert.deepEqual(
    resolvePageCardPresentation({
      disabled: true,
      highlightCount: 3,
      noteCount: 1,
      tagCount: 2,
      maskCount: null,
    }),
    { mode: "disabled", summary: { kind: "masks-unavailable", highlightCount: 3 } },
  );

  assert.deepEqual(
    resolvePageCardPresentation({
      disabled: false,
      highlightCount: 0,
      noteCount: 0,
      tagCount: 0,
      maskCount: 0,
    }),
    { mode: "empty", totalMarks: 0 },
  );

  // When maskCount is unavailable (null) on an enabled page, show the 4-column stats grid with "—".
  assert.deepEqual(
    resolvePageCardPresentation({
      disabled: false,
      highlightCount: 0,
      noteCount: 0,
      tagCount: 0,
      maskCount: null,
    }),
    { mode: "stats", totalMarks: null },
  );

  assert.deepEqual(
    resolvePageCardPresentation({
      disabled: false,
      highlightCount: 2,
      noteCount: 1,
      tagCount: 1,
      maskCount: 0,
    }),
    { mode: "stats", totalMarks: 2 },
  );

  assert.equal(getPageTotalMarks({ highlightCount: 5, maskCount: null }), null);
  assert.equal(getPageTotalMarks({ highlightCount: 5, maskCount: 2 }), 7);
  assert.equal(
    isPageEmpty({ highlightCount: 0, noteCount: 0, tagCount: 0, maskCount: 0 }),
    true,
  );
  assert.equal(
    isPageEmpty({ highlightCount: 0, noteCount: 0, tagCount: 0, maskCount: 1 }),
    false,
  );
});

test("integrates site switch into top card, removes bottom duplicate card, and omits redundant enable button in disabled banner", async () => {
  const [popup, styles] = await Promise.all([
    readFile(new URL("../src/popup.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/popup.css", import.meta.url), "utf8"),
  ]);

  // Bottom duplicate site switch card is removed.
  assert.doesNotMatch(popup, /lc-popup__site-button|lc-popup__tile--site/);
  assert.doesNotMatch(styles, /\.lc-popup__site-button|\.lc-popup__tile--site/);

  // Top card integrates the accessible switch control next to domain and title.
  assert.match(popup, /className="lc-popup__card lc-popup__status"\s+data-disabled=\{siteDisabled \? "true" : undefined\}/);
  assert.match(
    popup,
    /<div className="lc-popup__page-top">[\s\S]*className="lc-popup__page-meta"[\s\S]*<GlobeIcon[\s\S]*className="lc-popup__hostname"[\s\S]*className="lc-popup__title"[\s\S]*className="lc-popup__site-toggle"/,
  );
  assert.match(
    popup,
    /aria-checked=\{!page\.disabled\}[\s\S]*aria-label=\{copy\.siteSwitchLabel\(page\.hostname\)\}[\s\S]*className="lc-popup__site-toggle"[\s\S]*role="switch"/,
  );
  assert.match(popup, /className="lc-popup__site-dot"[\s\S]*copy\.siteStatusOff : copy\.siteStatusOn/);
  assert.match(styles, /\.lc-popup__page-meta\s*\{[^}]*flex:\s*1;[^}]*min-width:\s*0;/s);
  assert.match(styles, /\.lc-popup__hostname\s*\{[^}]*min-width:\s*0;[^}]*text-overflow:\s*ellipsis;/s);
  assert.match(styles, /\.lc-popup__site-toggle\s*\{[^}]*flex-shrink:\s*0;/s);
  assert.match(styles, /\.lc-popup__site-toggle:focus-visible\s*\{[^}]*outline:/s);

  // Unavailable/system pages return before rendering the site switch.
  const cardFn = popup.slice(popup.indexOf("function CurrentPageCard("), popup.indexOf("function formatDisabledHint("));
  const unavailableReturn = cardFn.indexOf('if (state.status === "unavailable")');
  const toggleMarkup = cardFn.indexOf("lc-popup__site-toggle");
  assert.ok(unavailableReturn > 0 && toggleMarkup > unavailableReturn);

  // Disabled banner clearly informs state (including unknown maskCount) and contains no duplicate "立即开启" button.
  const pageBodyFn = popup.slice(popup.indexOf("function formatDisabledHint("), popup.indexOf("async function loadCurrentPageStatus("));
  const disabledBlock = pageBodyFn.slice(
    pageBodyFn.indexOf('if (presentation.mode === "disabled")'),
    pageBodyFn.indexOf('if (presentation.mode === "empty")'),
  );
  assert.match(disabledBlock, /lc-popup__disabled-banner/);
  assert.match(disabledBlock, /copy\.siteDisabledBannerTitle/);
  assert.match(disabledBlock, /formatDisabledHint\(presentation\.summary, copy\)/);
  assert.match(pageBodyFn, /copy\.siteDisabledWithMarksHint\(summary\.totalMarks\)/);
  assert.match(pageBodyFn, /copy\.siteDisabledHighlightsOnlyHint\(summary\.highlightCount\)/);
  assert.match(pageBodyFn, /copy\.siteDisabledMasksUnavailableHint/);
  assert.match(pageBodyFn, /copy\.siteDisabledEmptyHint/);
  assert.doesNotMatch(disabledBlock, /<button|立即开启|Enable now/i);

  // Enabled empty state is visually distinct from disabled banner.
  assert.match(pageBodyFn, /if \(presentation\.mode === "empty"\)[\s\S]*lc-popup__empty[\s\S]*copy\.emptyPage[\s\S]*copy\.emptyHint/);
  assert.match(styles, /\.lc-popup__empty\s*\{\s*background:\s*var\(--lc-surface-soft\);\s*\}/);
  assert.match(styles, /\.lc-popup__disabled-banner\s*\{[^}]*background:\s*var\(--lc-amber-surface\);/s);

  // Active tab lookup rejections fall back safely instead of leaving the popup stuck in loading.
  const loadFn = popup.slice(popup.indexOf("async function loadCurrentPageStatus("), popup.indexOf("async function setCurrentSiteDisabled("));
  assert.match(loadFn, /try\s*\{[\s\S]*chrome\.tabs\.query[\s\S]*\}\s*catch\s*\{[\s\S]*status:\s*"unavailable"/);
});

test("uses soft theme-matched library card and restrained recall switch with WCAG AA contrast across both themes", async () => {
  const [popup, styles] = await Promise.all([
    readFile(new URL("../src/popup.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/popup.css", import.meta.url), "utf8"),
  ]);

  // Library card uses soft tokens + book icon + subtitle + arrow-up-right, no dark slate background.
  assert.match(popup, /className="lc-popup__library-button"[\s\S]*BookOpenTextIcon[\s\S]*copy\.viewAllHighlights[\s\S]*copy\.librarySubtitle[\s\S]*copy\.openLibrary[\s\S]*ArrowUpRightIcon/);
  assert.match(styles, /\.lc-popup__library-button\s*\{[^}]*background:\s*var\(--lc-library-bg\);[^}]*border:\s*1px solid var\(--lc-library-border\);/s);
  assert.doesNotMatch(styles, /\.lc-popup__library-button\s*\{[^}]*(var\(--lc-ink\)|#1c2333|#0f172a|#ffffff)/s);

  // Recall mode toggle uses restrained accent rather than vivid violet.
  assert.match(styles, /\.lc-popup__tile--recall\s*\{[^}]*background:\s*var\(--lc-recall-bg\);[^}]*color:\s*var\(--lc-recall-icon\);/s);
  assert.match(styles, /\.lc-popup__switch input:checked \+ \.lc-popup__switch-track\s*\{\s*background:\s*var\(--lc-recall-accent\);\s*\}/);

  // Verify WCAG AA contrast (>= 4.5:1) in both Paper and Daylight themes.
  const paperBlock = styles.match(/:root\s*\{([^}]*)\}/s)?.[1];
  const daylightBlock = styles.match(/:root\[data-theme="daylight"\],\s*\.lc-popup\[data-theme="daylight"\]\s*\{([^}]*)\}/s)?.[1];
  assert.ok(paperBlock && daylightBlock);

  for (const [theme, block] of [["paper", paperBlock], ["daylight", daylightBlock]] as const) {
    const token = (name: string): string => {
      const value = block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6});`))?.[1];
      assert.ok(value, `missing hex token ${name} in ${theme} theme`);
      return value;
    };

    const checks: Array<[string, string, string]> = [
      ["library title on bg", token("--lc-library-title"), token("--lc-library-bg")],
      ["library title on hover", token("--lc-library-title"), token("--lc-library-bg-hover")],
      ["library sub on bg", token("--lc-library-sub"), token("--lc-library-bg")],
      ["library sub on hover", token("--lc-library-sub"), token("--lc-library-bg-hover")],
      ["library action on bg", token("--lc-library-action"), token("--lc-library-bg")],
      ["library action on hover", token("--lc-library-action"), token("--lc-library-bg-hover")],
      ["amber title on amber surface", token("--lc-amber"), token("--lc-amber-surface")],
      ["amber title on amber hover", token("--lc-amber"), token("--lc-amber-surface-hover")],
      ["sub text on amber surface", token("--lc-text-sub"), token("--lc-amber-surface")],
      ["site-on label on site-on bg", token("--lc-site-on"), token("--lc-site-on-bg")],
      ["site-on label on site-on hover", token("--lc-site-on"), token("--lc-site-on-bg-hover")],
      ["recall icon on recall bg", token("--lc-recall-icon"), token("--lc-recall-bg")],
    ];

    for (const [label, fg, bg] of checks) {
      const ratio = contrastRatio(fg, bg);
      assert.ok(ratio >= 4.5, `${theme} ${label} contrast ${ratio.toFixed(2)} must be >= 4.5`);
    }
  }
});

test("preserves top version capsule and bottom help/about footer structure", async () => {
  const popup = await readFile(new URL("../src/popup.tsx", import.meta.url), "utf8");

  assert.match(
    popup,
    /<header className="lc-popup__header">[\s\S]*<img alt="" aria-hidden="true" className="lc-popup__logo" src="icon128\.png" \/>[\s\S]*<h1>六彩 Liucai<\/h1>[\s\S]*<span className="lc-popup__version">v\{version\}<\/span>[\s\S]*className="lc-popup__settings-button"/,
  );
  assert.match(
    popup,
    /<footer className="lc-popup__footer">[\s\S]*<QuestionIcon[^>]*\/>[\s\S]*\{copy\.helpFeedback\}[\s\S]*<InfoIcon[^>]*\/>[\s\S]*\{copy\.about\}[\s\S]*<\/footer>/,
  );
});

test("provides complete bilingual copy without leftover bottom-switch phrasing", () => {
  for (const locale of ["zh-CN", "en"] as const) {
    const copy = getPopupCopy(locale);
    assert.ok(copy.siteStatusOn.length > 0);
    assert.ok(copy.siteStatusOff.length > 0);
    assert.ok(copy.siteSwitchLabel("example.com").includes("example.com"));
    assert.ok(copy.siteDisabledBannerTitle.length > 0);
    assert.ok(copy.siteDisabledEmptyHint.length > 0);
    assert.ok(copy.siteDisabledWithMarksHint(2).includes("2"));
    assert.ok(copy.siteDisabledMasksUnavailableHint.length > 0);
    assert.ok(copy.siteDisabledHighlightsOnlyHint(3).includes("3"));
    assert.ok(copy.librarySubtitle.length > 0);
    assert.doesNotMatch(copy.siteDisabledEmptyHint, /下方|below/i);
    assert.doesNotMatch(copy.siteDisabledWithMarksHint(2), /下方|below/i);
    assert.doesNotMatch(copy.siteDisabledMasksUnavailableHint, /下方|below/i);
    assert.doesNotMatch(copy.siteDisabledHighlightsOnlyHint(3), /下方|below/i);
  }
});

function contrastRatio(foregroundHex: string, backgroundHex: string): number {
  const l1 = relativeLuminance(foregroundHex);
  const l2 = relativeLuminance(backgroundHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function relativeLuminance(hex: string): number {
  const channels = hex
    .slice(1)
    .match(/../g)!
    .map((part) => {
      const value = Number.parseInt(part, 16) / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}
