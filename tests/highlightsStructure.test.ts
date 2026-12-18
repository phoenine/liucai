import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSource = () => readFile(new URL("../src/highlights.tsx", import.meta.url), "utf8");
const readStyles = () => readFile(new URL("../src/highlights.css", import.meta.url), "utf8");

test("builds a dedicated all-highlights page and opens it from the popup", async () => {
  const [buildScript, html, popup] = await Promise.all([
    readFile(new URL("../scripts/build.mjs", import.meta.url), "utf8"),
    readFile(new URL("../public/highlights.html", import.meta.url), "utf8"),
    readFile(new URL("../src/popup.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(buildScript, /src\/highlights\.tsx/);
  assert.match(buildScript, /highlights\.js/);
  assert.match(buildScript, /highlights\.css/);
  assert.match(html, /href="highlights\.css"/);
  assert.match(html, /src="highlights\.js"/);
  assert.match(popup, /chrome\.runtime\.getURL\("highlights\.html"\)/);
  assert.match(popup, /copy\.viewAllHighlights/);
});

test("loads the active local library without requiring sign-in", async () => {
  const source = await readSource();

  assert.match(source, /LIUCAI_STORAGE_GET_HIGHLIGHT_LIBRARY/);
  assert.match(source, /LIUCAI_SYNC_GET_STATUS/);
  assert.match(source, /LOCAL_DATABASE_SCOPE_STORAGE_KEY/);
  assert.match(source, /copy\.guestScope/);
  assert.doesNotMatch(source, /LIUCAI_SYNC_SIGN_IN|LIUCAI_SYNC_SIGN_UP/);
});

test("offers search, merged filter and sort menus, color chips, and tag selection", async () => {
  const [source, styles] = await Promise.all([readSource(), readStyles()]);

  assert.match(source, /type="search"/);
  assert.match(source, /\["all", "gold", "mint", "coral"\]/);
  assert.match(source, /copy\.filterWithNotes/);
  assert.match(source, /copy\.sorts\[sort\]/);
  assert.match(source, /copy\.allTags/);
  assert.match(source, /copy\.emptyTitle/);
  assert.match(source, /copy\.noResultsTitle/);
  assert.match(source, /copy\.loadFailed/);
  assert.match(source, /lc-browse-sentinel/);
  assert.doesNotMatch(source, /<div[^>]*className="lc-browse"[^>]*data-stuck=/);
  assert.match(styles, /\.lc-browse\s*\{[^}]*position:\s*sticky;[^}]*top:\s*0;/s);
  assert.match(styles, /\.lc-browse\[data-stuck="true"\]\s*\{[^}]*box-shadow:\s*0 1px 0/s);
  assert.match(styles, /\.lc-header\s*\{[^}]*margin-bottom:\s*18px;/s);
  assert.doesNotMatch(styles, /\.lc-header\s*\{[^}]*position:\s*sticky/s);
});

test("navigates by view and recent page from a compact sidebar", async () => {
  const [source, styles] = await Promise.all([readSource(), readStyles()]);

  assert.match(source, /\{ id: "all", icon: StackIcon \}/);
  assert.match(source, /\{ id: "pages", icon: BrowserIcon \}/);
  assert.match(source, /\{ id: "tags", icon: TagIcon \}/);
  assert.match(source, /\{ id: "colors", icon: PaletteIcon \}/);
  assert.match(source, /copy\.recentPages/);
  assert.match(source, /groups\.slice\(0, RECENT_PAGE_LIMIT\)/);
  assert.match(source, /copy\.collapseSidebar/);
  assert.match(source, /data-sidebar=\{sidebarCollapsed \? "collapsed" : "expanded"\}/);
  assert.match(styles, /--sidebar-expanded:\s*274px;/);
  assert.match(styles, /--sidebar-collapsed:\s*64px;/);
  assert.match(source, /SidebarSimpleIcon/);
  assert.match(styles, /\.lc-sidebar__toggle\s*\{[^}]*height:\s*38px;[^}]*width:\s*38px;/s);
  assert.match(styles, /data-sidebar="collapsed"\] \.lc-sidebar__toggle\s*\{[^}]*display:\s*none;/s);
  assert.doesNotMatch(styles, /\.lc-sidebar__toggle::before/);
  assert.match(styles, /\.lc-sidebar\s*\{[^}]*box-shadow:/s);
});

test("lays cards out in a regular auto-fill grid with clamped text", async () => {
  const styles = await readStyles();

  assert.match(styles, /\.lc-grid\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fill, minmax\(320px, 1fr\)\);/s);
  assert.match(styles, /\.lc-card__text\s*\{[^}]*-webkit-line-clamp:\s*6;/s);
  assert.match(styles, /\.lc-card__mark\s*\{[^}]*height:\s*4px;[^}]*width:\s*28px;/s);
  assert.match(styles, /\.lc-card__mark\s*\{[^}]*border-radius:\s*999px;/s);
  assert.match(styles, /\.lc-card__menu\s*\{[^}]*position:\s*absolute;[^}]*right:\s*10px;/s);
  assert.match(styles, /\.lc-card\s*\{[^}]*min-height:\s*170px;/s);
  assert.doesNotMatch(styles, /column-width|masonry/);
  assert.doesNotMatch(styles, /border-left:\s*4px/);
});

test("opens a details drawer with copy, source, and confirmed delete actions", async () => {
  const [source, styles] = await Promise.all([readSource(), readStyles()]);

  assert.match(source, /function DetailDrawer/);
  assert.match(source, /onOpen=\{\(trigger\) => openDrawer\(item\.highlight\.id, trigger\)\}/);
  assert.match(source, /drawerTriggerRef/);
  assert.match(source, /requestAnimationFrame\(\(\) => trigger\.focus\(\{\s*preventScroll:\s*true\s*\}\)\)/);
  assert.match(source, /useEffect\(\(\) => \{\s*closeRef\.current\?\.focus\(\{\s*preventScroll:\s*true\s*\}\);\s*\}, \[\]\);/s);
  assert.match(source, /sidebar\.inert = drawerOpen/);
  assert.match(source, /main\.inert = drawerOpen/);
  assert.match(source, /DRAWER_FOCUSABLE_SELECTOR/);
  assert.match(source, /if \(event\.key !== "Tab"\) return;/);
  assert.match(source, /event\.shiftKey/);
  assert.match(source, /if \(event\.defaultPrevented\) return;/);
  const drawerSource = source.match(/function DetailDrawer[\s\S]*?(?=\ntype AiState)/)?.[0] ?? "";
  const noteSource = source.match(/function NoteSection[\s\S]*?(?=\nfunction TagSection)/)?.[0] ?? "";
  const tagSource = source.match(/function TagSection[\s\S]*?(?=\nfunction Dropdown)/)?.[0] ?? "";
  assert.match(
    drawerSource,
    /if \(event\.isComposing \|\| event\.keyCode === 229\) return;\s*if \(event\.key === "Escape"\)/s,
  );
  assert.match(
    noteSource,
    /if \(event\.nativeEvent\.isComposing \|\| event\.keyCode === 229\) return;\s*if \(event\.key === "Escape"\)/s,
  );
  assert.match(
    tagSource,
    /if \(event\.nativeEvent\.isComposing \|\| event\.keyCode === 229\) return;\s*if \(event\.key === "Enter"\)/s,
  );
  assert.match(source, /LIUCAI_STORAGE_PUT_HIGHLIGHT/);
  assert.match(source, /deleteState === "confirm"/);
  assert.match(source, /event\.key === "Escape"/);
  assert.match(source, /className="lc-drawer__header"/);
  assert.match(source, /className="lc-drawer__action lc-drawer__action--ai"/);
  assert.match(source, /copy\.aiReading[\s\S]*copy\.myNote[\s\S]*copy\.tags/);
  assert.match(source, /LIUCAI_AI_EXPLAIN/);
  assert.match(source, /copy\.previous/);
  assert.match(source, /copy\.next/);
  assert.doesNotMatch(source, /lc-drawer__source|lc-menu__info|lc-drawer__more|syncDrawerTop/);
  assert.match(styles, /\.lc-drawer-scrim\s*\{[^}]*display:\s*block;[^}]*inset:\s*0;[^}]*position:\s*fixed;/s);
  assert.doesNotMatch(styles, /@media \(max-width: 1199px\)\s*\{[^}]*\.lc-drawer-scrim/s);
  const drawerBlock = styles.match(/\.lc-drawer\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.match(drawerBlock, /border-radius:\s*16px;/);
  assert.match(drawerBlock, /height:\s*auto;/);
  assert.match(drawerBlock, /min-height:\s*min\(360px, calc\(100dvh - 24px\)\);/);
  assert.match(drawerBlock, /max-height:\s*calc\(100dvh - 24px\);/);
  assert.match(drawerBlock, /top:\s*12px;/);
  assert.match(drawerBlock, /right:\s*12px;/);
  assert.match(drawerBlock, /width:\s*min\(410px, calc\(100vw - 24px\)\);/);
  assert.doesNotMatch(drawerBlock, /--lc-drawer-top/);
  assert.match(styles, /\.lc-drawer__body\s*\{[^}]*flex:\s*1 1 auto;[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto;/s);
  assert.match(styles, /\.lc-drawer__footer\s*\{[^}]*flex:\s*0 0 auto;/s);
  assert.match(styles, /\.lc-drawer__nav button,\s*\.lc-drawer__close\s*\{[^}]*height:\s*32px;[^}]*width:\s*32px;/s);
  assert.match(styles, /translateX\(24px\) scale\(0\.985\)/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/);
});

test("keeps sticky browse bar height invariant across data-stuck states to avoid scroll trapping", async () => {
  const [source, styles] = await Promise.all([readSource(), readStyles()]);

  const sidebarBlock = styles.match(/\.lc-sidebar\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.match(sidebarBlock, /align-self:\s*start;/);

  const mainBlock = styles.match(/\.lc-main\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.match(mainBlock, /overflow-x:\s*clip;/);
  assert.doesNotMatch(mainBlock, /overflow(?:-x)?:\s*hidden;/);

  const headerBlock = styles.match(/\.lc-header\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.match(headerBlock, /overflow-anchor:\s*none;/);

  const sentinelBlock = styles.match(/\.lc-browse-sentinel\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.match(sentinelBlock, /height:\s*0;/);
  assert.match(sentinelBlock, /overflow-anchor:\s*none;/);
  assert.doesNotMatch(sentinelBlock, /margin-bottom:\s*-1px;/);

  const browseBlock = styles.match(/\.lc-browse\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.ok(browseBlock.length > 0, "expected .lc-browse style block");
  assert.match(browseBlock, /background:\s*var\(--lc-bg\);/);
  assert.match(browseBlock, /overflow-anchor:\s*none;/);
  assert.doesNotMatch(browseBlock, /backdrop-filter\s*:/);
  assert.doesNotMatch(
    browseBlock,
    /transition\s*:[^;]*\b(?:padding|height|margin)\b/,
    ".lc-browse must not transition layout-affecting properties on stick/unstick",
  );

  const stuckRules = Array.from(
    styles.matchAll(/([^{}]*\.lc-browse\[data-stuck="true"\][^{}]*)\{([^}]*)\}/gs),
  );
  assert.ok(stuckRules.length > 0, "expected at least one .lc-browse[data-stuck=\"true\"] rule");
  for (const [, selector, body] of stuckRules) {
    assert.doesNotMatch(
      body,
      /\b(?:height|min-height|max-height|padding|padding-top|padding-bottom|margin|margin-top|margin-bottom|border-width|border-top|border-bottom|gap|row-gap|line-height|font-size)\s*:/,
      `sticky selector "${selector.trim()}" must not alter flow height`,
    );
  }

  const enterMatch = source.match(/const STUCK_ENTER_TOP\s*=\s*(-?\d+);/);
  const exitMatch = source.match(/const STUCK_EXIT_TOP\s*=\s*(-?\d+);/);
  assert.ok(enterMatch && exitMatch, "expected explicit hysteresis thresholds for sticky detection");
  assert.ok(
    Number(exitMatch[1]) - Number(enterMatch[1]) >= 16,
    "hysteresis deadband must be at least 16px to prevent subpixel oscillation",
  );

  assert.doesNotMatch(source, /setToolbarStuck/);
  assert.doesNotMatch(source, /new IntersectionObserver/);
  const stuckWrites = Array.from(source.matchAll(/(?:^|[^=!<>])browse\.dataset\.stuck\s*=\s*(?!=)/gm));
  assert.equal(stuckWrites.length, 1, "browse.dataset.stuck should have exactly one imperative writer");
  assert.doesNotMatch(source, /data-stuck=/, "JSX must not co-write data-stuck alongside imperative dataset writes");
  assert.match(source, /closeRef\.current\?\.focus\(\{\s*preventScroll:\s*true\s*\}\)/);
});

test("renders notes with the same safe Markdown component as the page sidebar", async () => {
  const [source, styles] = await Promise.all([readSource(), readStyles()]);

  assert.match(source, /import \{ SafeMarkdown \} from "\.\/content\/safeMarkdown"/);
  assert.match(source, /<SafeMarkdown>\{note\}<\/SafeMarkdown>/);
  assert.match(styles, /\.liucai-markdown pre code/);
});

test("aligns with Liucai paper/daylight themes and removes nested toolbar chrome", async () => {
  const [source, styles] = await Promise.all([readSource(), readStyles()]);

  assert.match(source, /PREFERENCES_STORAGE_KEY/);
  assert.match(source, /preferences\.general\.popupTheme/);
  assert.match(source, /useLayoutEffect\(\(\) => \{\s*if \(!themeReady\) return;\s*delete document\.documentElement\.dataset\.themePending;\s*document\.documentElement\.dataset\.theme = theme;/s);
  assert.match(source, /document\.documentElement\.dataset\.themePending = "true";/);
  assert.match(styles, /:root\[data-theme-pending="true"\] body\s*\{[^}]*background:\s*transparent;/s);
  assert.match(styles, /:root\[data-theme-pending="true"\] \.lc-app\s*\{[^}]*opacity:\s*0;/s);
  assert.match(source, /data-theme=\{theme\}/);

  const listenerIndex = source.indexOf("chrome.storage.onChanged.addListener(handleStorageChange)");
  const loadPrefIndex = source.indexOf("loadPreferences()");
  assert.ok(listenerIndex > 0 && loadPrefIndex > listenerIndex, "register storage listener before initial loadPreferences");
  assert.match(source, /preferencesRevisionRef\.current !== readRevision/);
  assert.doesNotMatch(source, /loadPreferences\(\)\s*\.catch\(\(\) => DEFAULT_PREFERENCES\)/s);

  assert.match(styles, /:root\[data-theme="daylight"\],\s*\.lc-app\[data-theme="daylight"\]/);
  assert.match(styles, /\.lc-card__note\s*\{[^}]*background:\s*var\(--lc-note-bg\);/s);
  assert.match(styles, /\.lc-note__body\s*\{[^}]*background:\s*var\(--lc-note-bg\);/s);
  assert.doesNotMatch(styles, /#2d56c4/i);

  assert.match(
    styles,
    /\.lc-toolbar\s*\{[^}]*background:\s*transparent;[^}]*border:\s*0;[^}]*padding:\s*0;/s,
  );
  assert.match(styles, /\.lc-search\s*\{[^}]*max-width:\s*680px;/s);
});

test("keeps card reading clean with visible titles, unmasked notes, wrapped short highlights, and constrained widths", async () => {
  const [source, styles] = await Promise.all([readSource(), readStyles()]);

  const noteBodyBlock = styles.match(/\.lc-card__note-body\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.ok(noteBodyBlock.length > 0, "expected .lc-card__note-body style block");
  assert.doesNotMatch(noteBodyBlock, /mask-image/);
  assert.match(noteBodyBlock, /-webkit-line-clamp:\s*4;/);
  assert.match(styles, /\.lc-grid\[data-layout="list"\] \.lc-card__note-body\s*\{[^}]*-webkit-line-clamp:\s*2;/s);

  const cardTitleBlock = styles.match(/\.lc-card__title\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.ok(cardTitleBlock.length > 0, "expected .lc-card__title style block");
  assert.doesNotMatch(cardTitleBlock, /white-space:\s*nowrap/);

  assert.match(source, /lc-card__source-title/);
  assert.match(source, /lc-card__source-host/);
  assert.match(source, /lc-drawer__origin/);
  assert.match(source, /function formatPageTitle/);
  assert.doesNotMatch(source, /page\.title \|\| copy\.untitledPage/);
  assert.match(source, /CARD_TAG_LIMIT/);
  assert.match(source, /className="lc-tags__overflow"/);
  assert.match(source, /aria-expanded=\{tagsExpanded\}/);
  assert.match(source, /lc-card__copy/);

  assert.match(styles, /\.lc-main\s*\{[^}]*max-width:\s*1320px;/s);
  assert.match(styles, /\.lc-grid\[data-layout="list"\]\s*\{[^}]*max-width:\s*860px;/s);
  assert.doesNotMatch(styles, /\.lc-grid\[data-layout="list"\] \.lc-card__source-meta/);
  assert.match(styles, /\.lc-card__source\s*\{[^}]*display:\s*grid;[^}]*flex:\s*1 1 0%;[^}]*grid-template-columns:\s*minmax\(0, 1fr\);[^}]*min-width:\s*0;/s);
  assert.match(styles, /\.lc-card__source-meta\s*\{[^}]*max-width:\s*100%;[^}]*min-width:\s*0;[^}]*overflow:\s*hidden;/s);
  assert.match(styles, /\.lc-card__source-host\s*\{[^}]*flex:\s*0 1 auto;[^}]*min-width:\s*0;[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;/s);
  assert.match(styles, /\.lc-card__source-meta time\s*\{[^}]*flex:\s*0 0 auto;/s);
  assert.match(styles, /\.lc-tags li\s*\{[^}]*max-width:\s*100%;[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere;/s);
  assert.match(styles, /\.lc-drawer__tags li\s*\{[^}]*max-width:\s*100%;[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere;/s);
  assert.match(styles, /\.lc-card__more\s*\{[^}]*height:\s*32px;[^}]*width:\s*32px;/s);
  assert.match(styles, /\.lc-card__copy\s*\{[^}]*height:\s*32px;[^}]*width:\s*32px;/s);

  assert.match(styles, /button,\s*input,\s*select,\s*textarea\s*\{[^}]*font:\s*inherit;/s);
  assert.match(source, /<SidebarSimpleIcon aria-hidden="true" size=\{15\} \/>\s*\{copy\.viewDetails\}/s);
  assert.match(source, /className="lc-menu__check">\s*<XIcon aria-hidden="true" size=\{13\} \/>\s*<\/span>\s*\{copy\.clearFilters\}/s);

  const mobileBlock = styles.match(/@media \(max-width: 820px\)\s*\{([\s\S]*?)\n\}\s*\n+@media \(max-width: 480px\)/)?.[1] ?? "";
  assert.ok(mobileBlock.length > 0, "expected max-width: 820px media block");
  assert.doesNotMatch(mobileBlock, /\.lc-sidebar__settings\s*\{[^}]*display:\s*none;/s);
  assert.match(mobileBlock, /\.lc-sidebar__settings span\s*\{[^}]*display:\s*none;/s);
  assert.match(mobileBlock, /\.lc-toolbar \.lc-menu--end\s*\{[^}]*left:\s*0;[^}]*right:\s*auto;/s);
  assert.match(mobileBlock, /\.lc-app\[data-sidebar="collapsed"\] \.lc-nav-item span/);

  const narrowBlock = styles.match(/@media \(max-width: 480px\)\s*\{([\s\S]*)\n\}\s*$/)?.[1] ?? "";
  assert.ok(narrowBlock.length > 0, "expected max-width: 480px media block");
  assert.doesNotMatch(narrowBlock, /\.lc-drawer\s*\{/);
  assert.match(narrowBlock, /\.lc-drawer__meta\s*\{[^}]*flex-wrap:\s*wrap;/s);
  assert.match(narrowBlock, /\.lc-drawer__meta time\s*\{[^}]*flex:\s*1 0 100%;/s);
  assert.match(
    narrowBlock,
    /\.lc-toolbar \.lc-menu-anchor:last-child \.lc-menu--end\s*\{[^}]*left:\s*auto;[^}]*right:\s*0;/s,
  );
});

test("meets WCAG AA contrast for secondary text and icons in both paper and daylight themes", async () => {
  const styles = await readStyles();

  const extractTokens = (block: string) => Object.fromEntries(
    Array.from(block.matchAll(/(--lc-[a-z-]+):\s*(#[0-9a-fA-F]{6});/g)).map(([, name, hex]) => [name, hex]),
  );
  const luminance = (hex: string) => {
    const [r, g, b] = hex.slice(1).match(/../g)!.map((part) => {
      const channel = Number.parseInt(part, 16) / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (fg: string, bg: string) => {
    const [lighter, darker] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
    return (lighter + 0.05) / (darker + 0.05);
  };

  const paperBlock = styles.match(/:root\s*\{([^}]*)\}/s)?.[1] ?? "";
  const daylightBlock = styles.match(/:root\[data-theme="daylight"\],\s*\.lc-app\[data-theme="daylight"\]\s*\{([^}]*)\}/s)?.[1] ?? "";
  assert.ok(paperBlock && daylightBlock, "expected paper and daylight token blocks");

  for (const [name, tokens] of [
    ["paper", extractTokens(paperBlock)],
    ["daylight", extractTokens(daylightBlock)],
  ] as const) {
    assert.ok(contrast(tokens["--lc-faint"], tokens["--lc-surface"]) >= 4.5, `${name}: card meta & copy icon contrast`);
    assert.ok(contrast(tokens["--lc-faint"], tokens["--lc-surface-soft"]) >= 4.5, `${name}: drawer host contrast`);
    assert.ok(contrast(tokens["--lc-muted"], tokens["--lc-tag-bg"]) >= 4.5, `${name}: +N tag contrast`);
    assert.ok(contrast(tokens["--lc-muted"], tokens["--lc-surface"]) >= 4.5, `${name}: drawer meta & delete contrast`);
    assert.ok(contrast(tokens["--lc-text-soft"], tokens["--lc-surface"]) >= 4.5, `${name}: card title contrast`);
    assert.ok(contrast(tokens["--lc-text-soft"], tokens["--lc-surface-soft"]) >= 4.5, `${name}: drawer action button contrast`);
    assert.ok(contrast(tokens["--lc-ai-accent"], tokens["--lc-ai-bg"]) >= 4.5, `${name}: drawer AI button contrast`);
    assert.ok(contrast(tokens["--lc-danger-text"], tokens["--lc-danger-bg"]) >= 4.5, `${name}: drawer danger confirm contrast`);
  }
});
