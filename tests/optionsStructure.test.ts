import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("declares a tab-based options page in the extension manifest", async () => {
  const manifest = JSON.parse(await readFile(new URL("../public/manifest.json", import.meta.url), "utf8"));

  assert.deepEqual(manifest.options_ui, {
    page: "options.html",
    open_in_tab: true,
  });
});

test("opens settings from an accessible popup header button", async () => {
  const popup = await readFile(new URL("../src/popup.tsx", import.meta.url), "utf8");

  assert.match(popup, /aria-label=\{copy\.settings\}/);
  assert.match(popup, /chrome\.runtime\.openOptionsPage\(\)/);
  assert.match(popup, /lc-popup__settings-button/);
});

test("uses the extension image icon in popup and settings branding", async () => {
  const popup = await readFile(new URL("../src/popup.tsx", import.meta.url), "utf8");
  const options = await readFile(new URL("../src/options.tsx", import.meta.url), "utf8");

  assert.match(popup, /<img alt="" aria-hidden="true" className="lc-popup__logo" src="icon128\.png"/);
  assert.match(options, /<img alt="" aria-hidden="true" className="lc-options__logo" src="icon128\.png"/);
  assert.doesNotMatch(popup, /className="lc-popup__logo">六/);
  assert.doesNotMatch(options, /className="lc-options__logo">六/);
});

test("summarizes the current page, keeps site toggle at bottom, and anchors header/footer edge-to-edge", async () => {
  const [popup, styles, localization] = await Promise.all([
    readFile(new URL("../src/popup.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/popup.css", import.meta.url), "utf8"),
    readFile(new URL("../src/shared/localization.ts", import.meta.url), "utf8"),
  ]);

  assert.match(popup, /copy\.statHighlights/);
  assert.match(popup, /copy\.statNotes/);
  assert.match(popup, /copy\.statTags/);
  assert.match(popup, /copy\.statMasks/);
  assert.match(popup, /copy\.helpFeedback/);
  assert.match(popup, /copy\.about/);
  assert.match(popup, /const ABOUT_URL = "https:\/\/github\.com\/phoenine\/liucai";/);
  assert.match(popup, /openExternal\(ABOUT_URL\)/);
  assert.doesNotMatch(popup, /lc-popup__count|localStorageAction/);
  assert.match(popup, /state\.page\.hostname/);
  assert.match(popup, /data-theme=\{popupTheme\}/);
  assert.match(popup, /<h1>六彩 Liucai<\/h1>\s*<span className="lc-popup__version">v\{version\}<\/span>/);
  assert.match(styles, /:root\s*\{[^}]*--lc-canvas:\s*#efeae0;/s);
  assert.match(styles, /:root\[data-theme="daylight"\],\s*\.lc-popup\[data-theme="daylight"\]\s*\{[^}]*--lc-canvas:\s*#ebf0f7;/s);
  assert.match(styles, /\.lc-popup__stats\s*\{[^}]*background:\s*var\(--lc-surface\);[^}]*grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\);/s);
  assert.match(styles, /\.lc-popup\s*\{[^}]*background:\s*var\(--lc-canvas\);/s);
  assert.doesNotMatch(styles, /\.lc-popup\s*\{[^}]*border-radius:/s);
  assert.match(styles, /\.lc-popup__card\s*\{[^}]*border-radius:\s*10px;/s);
  assert.match(styles, /\.lc-popup__header\s*\{[^}]*border-bottom:\s*1px solid var\(--lc-line\);/s);
  assert.match(styles, /\.lc-popup__footer\s*\{[^}]*border-top:\s*1px solid var\(--lc-line\);/s);
  assert.match(styles, /\.lc-popup__footer::after\s*\{[^}]*left:\s*50%;[^}]*width:\s*1px;/s);
  assert.match(styles, /\.lc-popup__footer button\s*\{[^}]*flex:\s*1;/s);
  assert.match(localization, /statMasks: "暗记"/);
  assert.doesNotMatch(localization, /数据保存到 Chrome IndexedDB/);
  assert.match(styles, /\.lc-popup__library-button\s*\{[^}]*background:\s*var\(--lc-ink\);/s);
  assert.match(styles, /\.lc-popup__site-button\s*\{[^}]*width:\s*100%;/s);
  assert.match(styles, /\.lc-popup__site-button\[data-disabled="true"\]\s*\{[^}]*background:\s*var\(--lc-amber-surface\);/s);
  assert.match(popup, /lc-popup__sync"[\s\S]*lc-popup__site-button"[\s\S]*lc-popup__footer"/);
  assert.match(popup, /role="switch"[\s\S]*siteDisabledTitle[\s\S]*siteEnabledTitle/);
  assert.match(popup, /HighlighterIcon[\s\S]*ChatCircleDotsIcon[\s\S]*TagIcon[\s\S]*EyeClosedIcon[\s\S]*weight="regular"/);
  assert.match(styles, /\.lc-popup__stat-icon--highlight\s*\{\s*color:\s*var\(--lc-gold\);\s*\}/);
  assert.match(styles, /\.lc-popup__stat-icon--note\s*\{\s*color:\s*var\(--lc-blue\);\s*\}/);
  assert.match(styles, /\.lc-popup__stat-icon--tag\s*\{\s*color:\s*var\(--lc-teal\);\s*\}/);
  assert.match(styles, /\.lc-popup__stat-icon--mask\s*\{\s*color:\s*var\(--lc-violet\);\s*\}/);
  assert.match(popup, /data-active=\{!isMuted \? "true" : undefined\}/);
  assert.match(styles, /\.lc-popup__stat-value\s*\{[^}]*display:\s*block;[^}]*font-size:\s*20px;[^}]*font-weight:\s*700;/s);
  assert.match(styles, /\.lc-popup__stat-label\s*\{[^}]*font-size:\s*11\.5px;[^}]*margin-top:\s*4px;/s);
  assert.match(styles, /\.lc-popup__stats li\[data-active="true"\] \.lc-popup__stat-label\s*\{[^}]*color:\s*var\(--lc-text\);[^}]*font-weight:\s*550;/s);
  assert.match(styles, /\.lc-popup__stats\[data-disabled="true"\] li\[data-active="true"\] \.lc-popup__stat-value\s*\{[^}]*color:\s*var\(--lc-text-sub\);/s);
  assert.match(styles, /\.lc-popup__stats\[data-disabled="true"\] li\[data-active="true"\] \.lc-popup__stat-label\s*\{[^}]*color:\s*var\(--lc-text-sub\);/s);
  assert.match(styles, /\.lc-popup__stats\[data-disabled="true"\] svg\s*\{[^}]*opacity:\s*0\.55;/s);
  assert.match(styles, /\.lc-popup__title\s*\{[^}]*font-weight:\s*600;[^}]*-webkit-line-clamp:\s*2;/s);
  assert.match(localization, /siteDisabled: "划线已禁用"/);
  assert.match(localization, /siteEnabledTitle: "在本站启用划线"/);
  assert.match(localization, /siteDisabledTitle: "本站划线已禁用"/);
  assert.match(styles, /\.lc-popup__disabled-note\s*\{[^}]*color:\s*var\(--lc-amber\);/s);
});

test("quick actions belong to the in-popup help view, not the sign-in form", async () => {
  const popup = await readFile(new URL("../src/popup.tsx", import.meta.url), "utf8");
  const [home, help] = popup.split("function PopupHelp(");
  assert.ok(help);
  assert.match(home, /if \(helpOpen\)[\s\S]*<PopupHelp copy=\{copy\} onBack=\{\(\) => setHelpOpen\(false\)\}/);
  assert.match(home, /<footer[\s\S]*setHelpOpen\(true\)[\s\S]*copy\.helpFeedback/);
  assert.doesNotMatch(home, /copy\.quickActions|openExternal\(HELP_URL\)/);
  assert.match(help, /copy\.quickActions/);
  assert.match(help, /onClick=\{onBack\}/);
  assert.match(help, /openExternal\(HELP_URL\)[\s\S]*copy\.feedbackHint/);
  for (const action of ["selectionAction", "existingHighlightAction", "learningSelectionAction", "recallAction"]) {
    assert.ok(help.includes("copy." + action));
  }
});

test("expands cloud sync by default when signed out and keeps signed-in summary outside the drawer", async () => {
  const [popup, styles] = await Promise.all([
    readFile(new URL("../src/popup.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/popup.css", import.meta.url), "utf8"),
  ]);
  assert.match(popup, /useState<SyncPanelState>\(INITIAL_SYNC_PANEL_STATE\)/);
  assert.match(popup, /const canExpand = canExpandSyncPanel\(syncStatus\);/);
  assert.match(popup, /const syncExpanded = isSyncPanelExpanded\(syncPanel\);/);
  assert.match(popup, /const authSyncExpanded = syncExpanded && !syncStatus\?\.signedIn;/);
  assert.match(popup, /data-sync-expanded=\{authSyncExpanded \? "auth" : undefined\}/);
  assert.match(popup, /aria-expanded=\{syncExpanded\}\s+aria-controls="sync-details"\s+disabled=\{!canExpand\}/);
  assert.match(popup, /data-expanded=\{syncExpanded \? "true" : undefined\}/);
  assert.match(styles, /\.lc-popup__chevron-btn\[data-expanded="true"\] svg\s*\{\s*transform:\s*rotate\(90deg\);\s*\}/);
  const panel = popup.indexOf('<div id="sync-details" hidden={!syncExpanded}>');
  assert.ok(panel > 0);
  assert.match(popup.slice(0, panel), /formatSyncSummary\(syncStatus[\s\S]*aria-label=\{copy.syncNow\}/);
  assert.match(popup.slice(panel), /copy\.signOut[\s\S]*copy\.signIn[\s\S]*rawSyncError/);
});

test("compacts vertical rhythm while the signed-out cloud sync form is expanded so 600px popups keep the footer visible", async () => {
  const styles = await readFile(new URL("../src/popup.css", import.meta.url), "utf8");

  assert.match(styles, /\.lc-popup\[data-sync-expanded="auth"\] \.lc-popup__header\s*\{[^}]*padding:\s*8px 14px;/s);
  assert.match(styles, /\.lc-popup\[data-sync-expanded="auth"\] \.lc-popup__body\s*\{[^}]*gap:\s*7px;[^}]*padding:\s*9px 12px;/s);
  assert.match(styles, /\.lc-popup\[data-sync-expanded="auth"\] \.lc-popup__page-top\s*\{[^}]*padding:\s*9px 13px 8px;/s);
  assert.match(styles, /\.lc-popup\[data-sync-expanded="auth"\] \.lc-popup__stats\s*\{[^}]*padding:\s*8px 6px;/s);
  assert.match(styles, /\.lc-popup\[data-sync-expanded="auth"\] \.lc-popup__library-button\s*\{[^}]*height:\s*36px;/s);
  assert.match(styles, /\.lc-popup\[data-sync-expanded="auth"\] \.lc-popup__control-row\s*\{[^}]*padding:\s*8px 13px;/s);
  assert.match(styles, /\.lc-popup\[data-sync-expanded="auth"\] #sync-details\s*\{[^}]*padding:\s*8px 13px;/s);
  assert.match(styles, /\.lc-popup\[data-sync-expanded="auth"\] #sync-details input\s*\{[^}]*height:\s*30px;[^}]*margin-bottom:\s*6px;/s);
  assert.match(styles, /\.lc-popup\[data-sync-expanded="auth"\] \.lc-popup__button-row button\s*\{[^}]*height:\s*30px;/s);
  assert.match(styles, /\.lc-popup\[data-sync-expanded="auth"\] \.lc-popup__site-button\s*\{[^}]*padding:\s*7px 13px;/s);

  // Scoped compact rules must not override theme tokens for paper/daylight.
  const compactSection = styles.slice(styles.indexOf('.lc-popup[data-sync-expanded="auth"]'));
  const helpSectionStart = compactSection.indexOf("/* Help View */");
  assert.ok(helpSectionStart > 0);
  assert.doesNotMatch(compactSection.slice(0, helpSectionStart), /--lc-|background:|color:/);
});

test("offers paper and daylight popup theme choices in options", async () => {
  const options = await readFile(new URL("../src/options.tsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../src/options.css", import.meta.url), "utf8");

  assert.match(options, /\["paper", "daylight"\]/);
  assert.match(options, /name="popup-theme"/);
  assert.match(options, /selectPopupTheme/);
  assert.match(styles, /\.lc-options__theme-swatch\[data-theme="daylight"\]/);
});

test("keeps cloud auth neutral until the stored session status is loaded", async () => {
  const popup = await readFile(new URL("../src/popup.tsx", import.meta.url), "utf8");
  const localization = await readFile(new URL("../src/shared/localization.ts", import.meta.url), "utf8");

  assert.match(popup, /syncStatus === null \? \([\s\S]*copy\.checkingSync/);
  assert.match(localization, /checkingSync: "正在检查登录状态……"/);
  assert.match(localization, /checkingSync: "Checking sign-in status…"/);
});

test("offers browser, Chinese, and English interface language choices", async () => {
  const options = await readFile(new URL("../src/options.tsx", import.meta.url), "utf8");
  const localization = await readFile(new URL("../src/shared/localization.ts", import.meta.url), "utf8");

  assert.match(options, /\["auto", "zh-CN", "en"\]/);
  assert.match(localization, /Follow browser/);
  assert.match(localization, /跟随浏览器/);
  assert.match(localization, /getPopupCopy/);
  assert.match(options, /lc-options__retry/);
  assert.match(localization, /retry: "Retry"/);
});

test("builds a dedicated options script and stylesheet", async () => {
  const buildScript = await readFile(new URL("../scripts/build.mjs", import.meta.url), "utf8");
  const optionsHtml = await readFile(new URL("../public/options.html", import.meta.url), "utf8");

  assert.match(buildScript, /src\/options\.tsx/);
  assert.match(buildScript, /options\.js/);
  assert.match(buildScript, /options\.css/);
  assert.match(optionsHtml, /href="options\.css"/);
  assert.match(optionsHtml, /src="options\.js"/);
});

test("uses the configured default only for implicit note and tag highlights", async () => {
  const controller = await readFile(new URL("../src/content/contentController.tsx", import.meta.url), "utf8");

  assert.match(controller, /createHighlight\(color, \{ openEditor: false \}\)/);
  assert.match(controller, /createHighlight\(\s*this\.defaultAnnotationColor,\s*\{ openEditor: true, focus: "note" \}/);
  assert.match(controller, /createHighlight\(\s*this\.defaultAnnotationColor,\s*\{ openEditor: true, focus: "tags" \}/);
});

test("offers separate LM Studio and OpenAI direct connection settings", async () => {
  const options = await readFile(new URL("../src/options.tsx", import.meta.url), "utf8");
  const localization = await readFile(new URL("../src/shared/localization.ts", import.meta.url), "utf8");

  assert.match(options, /\["lm-studio", "openai"\]/);
  assert.match(options, /loadLlmSettings/);
  assert.match(options, /saveLlmSettings/);
  assert.match(options, /type="password"/);
  assert.match(options, /OPENAI_BASE_URL/);
  assert.match(options, /llmSettings\.openai\.baseUrl/);
  assert.match(localization, /API Key 会保存在当前浏览器本地/);
  assert.match(localization, /Direct use from a browser extension risks exposing the key/);
});

test("captures LLM input values before queued React state updates", async () => {
  const options = await readFile(new URL("../src/options.tsx", import.meta.url), "utf8");

  assert.doesNotMatch(
    options,
    /setLlmSettings\(\(current\) => \(\{[\s\S]{0,180}event\.currentTarget\.value/,
  );
  assert.equal(options.match(/const value = event\.currentTarget\.value;/g)?.length, 6);
});

test("offers save feedback, a real connection test, and reduced-motion press feedback", async () => {
  const options = await readFile(new URL("../src/options.tsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../src/options.css", import.meta.url), "utf8");
  const localization = await readFile(new URL("../src/shared/localization.ts", import.meta.url), "utf8");

  assert.match(options, /LIUCAI_AI_TEST_CONNECTION/);
  assert.match(options, /llmTestSuccess/);
  assert.match(options, /saveTarget === "llm"/);
  assert.match(localization, /saveLlm: "保存"/);
  assert.match(localization, /testLlm: "测试连接"/);
  assert.match(styles, /transform 140ms var\(--ease-out\)/);
  assert.match(styles, /transform: scale\(0\.97\)/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/);
});

test("uses shared accent colors for default-highlight swatches", async () => {
  const options = await readFile(new URL("../src/options.tsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../src/options.css", import.meta.url), "utf8");

  assert.match(options, /HIGHLIGHT_ACCENT\[color\]/);
  assert.match(styles, /\.lc-options__color-swatch\s*\{[^}]*background:\s*var\(--liucai-accent\);/s);
  assert.doesNotMatch(styles, /color-swatch\[data-color="gold"\]/);
});

test("keeps muted popup stat values readable (>= 4.0:1) on card surface in both themes", async () => {
  const styles = await readFile(new URL("../src/popup.css", import.meta.url), "utf8");
  const paperBlock = styles.match(/:root\s*\{([^}]*)\}/s)?.[1];
  const daylightBlock = styles.match(/:root\[data-theme="daylight"\],\s*\.lc-popup\[data-theme="daylight"\]\s*\{([^}]*)\}/s)?.[1];
  assert.ok(paperBlock);
  assert.ok(daylightBlock);

  for (const [name, block] of [["paper", paperBlock], ["daylight", daylightBlock]] as const) {
    const surface = block.match(/--lc-surface:\s*(#[0-9a-fA-F]{6});/)?.[1];
    const faint = block.match(/--lc-text-faint:\s*(#[0-9a-fA-F]{6});/)?.[1];
    const sub = block.match(/--lc-text-sub:\s*(#[0-9a-fA-F]{6});/)?.[1];
    assert.ok(surface && faint && sub, `missing color tokens in ${name} theme`);
    const faintContrast = contrastRatio(faint, surface);
    const subContrast = contrastRatio(sub, surface);
    assert.ok(faintContrast >= 4.0, `${name} muted stat contrast ${faintContrast.toFixed(2)} should be >= 4.0`);
    assert.ok(faintContrast < subContrast, `${name} muted stat contrast should remain softer than --lc-text-sub`);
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
