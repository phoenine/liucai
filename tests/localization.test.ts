import assert from "node:assert/strict";
import test from "node:test";
import {
  getHighlightsCopy,
  getOptionsCopy,
  getPopupCopy,
  getContentCopy,
  resolveInterfaceLocale,
} from "../src/shared/localization.ts";

test("resolves explicit and browser-following interface languages", () => {
  assert.equal(resolveInterfaceLocale("zh-CN", "en-US"), "zh-CN");
  assert.equal(resolveInterfaceLocale("en", "zh-CN"), "en");
  assert.equal(resolveInterfaceLocale("auto", "zh-TW"), "zh-CN");
  assert.equal(resolveInterfaceLocale("auto", "fr-FR"), "en");
});

test("provides matching settings and popup copy for both locales", () => {
  assert.equal(getOptionsCopy("zh-CN").settings, "设置");
  assert.equal(getOptionsCopy("en").settings, "Settings");
  assert.equal(getOptionsCopy("zh-CN").popupThemes.paper.label, "暖纸深墨");
  assert.equal(getOptionsCopy("zh-CN").popupThemes.daylight.label, "清朗冷白");
  assert.equal(getOptionsCopy("en").popupThemes.paper.label, "Warm Paper & Ink");
  assert.equal(getOptionsCopy("en").popupThemes.daylight.label, "Crisp Daylight");
  assert.equal(getPopupCopy("zh-CN").currentPage, "当前页面");
  assert.equal(getPopupCopy("en").currentPage, "Current page");
  assert.equal(getPopupCopy("zh-CN").siteStatusOn, "已开启");
  assert.equal(getPopupCopy("zh-CN").siteStatusOff, "已停用");
  assert.equal(getPopupCopy("en").siteStatusOn, "Enabled");
  assert.equal(getPopupCopy("en").siteStatusOff, "Paused");
  assert.equal(getPopupCopy("zh-CN").siteDisabledBannerTitle, "当前网站已停用划线");
  assert.equal(getPopupCopy("en").siteDisabledBannerTitle, "Highlighting paused on this site");
  assert.equal(
    getPopupCopy("zh-CN").siteDisabledWithMarksHint(3),
    "本页已有 3 条标记，开启右上角开关后恢复显示",
  );
  assert.equal(
    getPopupCopy("en").siteDisabledWithMarksHint(1),
    "1 mark saved on this page. Turn on the switch above to show it.",
  );
  assert.equal(
    getPopupCopy("en").siteDisabledWithMarksHint(4),
    "4 marks saved on this page. Turn on the switch above to show them.",
  );
  assert.equal(
    getPopupCopy("zh-CN").siteDisabledMasksUnavailableHint,
    "划词工具栏已隐藏（暗记数量暂不可用），开启右上角开关即可恢复",
  );
  assert.equal(
    getPopupCopy("zh-CN").siteDisabledHighlightsOnlyHint(3),
    "本页已有 3 条高亮（暗记数量暂不可用），开启右上角开关后恢复显示",
  );
  assert.equal(
    getPopupCopy("en").siteDisabledMasksUnavailableHint,
    "Selection toolbar is hidden (mask count unavailable). Turn on the switch above to resume.",
  );
  assert.equal(
    getPopupCopy("en").siteDisabledHighlightsOnlyHint(1),
    "1 highlight saved on this page (mask count unavailable). Turn on the switch above to show it.",
  );
  assert.equal(
    getPopupCopy("en").siteDisabledHighlightsOnlyHint(3),
    "3 highlights saved on this page (mask count unavailable). Turn on the switch above to show them.",
  );
  assert.equal(getPopupCopy("zh-CN").librarySubtitle, "在知识库浏览、检索与导出");
  assert.equal(getPopupCopy("en").librarySubtitle, "Browse, search, and export");
  assert.equal(getHighlightsCopy("zh-CN").guestScope, "游客本地数据");
  assert.equal(getHighlightsCopy("en").guestScope, "Local guest data");
  assert.equal(getContentCopy("zh-CN").editorTitle, "批注与标签");
  assert.equal(getContentCopy("en").editorTitle, "Note & tags");
  assert.equal(getContentCopy("en").highlightCount(1), "1 highlight");
  assert.equal(getContentCopy("en").highlightCount(2), "2 highlights");
  assert.equal(getContentCopy("zh-CN").tagSeparator, "，");
  assert.equal(getContentCopy("en").tagSeparator, ", ");
});
