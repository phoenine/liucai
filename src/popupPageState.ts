import type { PageStatus } from "./shared/messages";

export type DisabledSummary =
  | { kind: "empty" }
  | { kind: "exact"; totalMarks: number }
  | { kind: "masks-unavailable"; highlightCount: number };

export type PageCardPresentation =
  | { mode: "disabled"; summary: DisabledSummary }
  | { mode: "empty"; totalMarks: 0 }
  | { mode: "stats"; totalMarks: number | null };

export function getPageTotalMarks(
  page: Pick<PageStatus, "highlightCount" | "maskCount">,
): number | null {
  if (page.maskCount === null) {
    return null;
  }
  return page.highlightCount + page.maskCount;
}

export function isPageEmpty(
  page: Pick<PageStatus, "highlightCount" | "noteCount" | "tagCount" | "maskCount">,
): boolean {
  return (
    page.highlightCount === 0
    && page.noteCount === 0
    && page.tagCount === 0
    && page.maskCount === 0
  );
}

export function resolvePageCardPresentation(
  page: Pick<PageStatus, "disabled" | "highlightCount" | "noteCount" | "tagCount" | "maskCount">,
): PageCardPresentation {
  const totalMarks = getPageTotalMarks(page);
  if (page.disabled) {
    if (totalMarks === null) {
      return {
        mode: "disabled",
        summary: { kind: "masks-unavailable", highlightCount: page.highlightCount },
      };
    }
    if (totalMarks > 0) {
      return { mode: "disabled", summary: { kind: "exact", totalMarks } };
    }
    return { mode: "disabled", summary: { kind: "empty" } };
  }
  if (isPageEmpty(page)) {
    return { mode: "empty", totalMarks: 0 };
  }
  return { mode: "stats", totalMarks };
}
