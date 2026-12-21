import type { PageStatus } from "./shared/messages";

export type PageCardMode = "disabled" | "empty" | "stats";

export interface PageCardPresentation {
  mode: PageCardMode;
  totalMarks: number;
}

export function getPageTotalMarks(
  page: Pick<PageStatus, "highlightCount" | "maskCount">,
): number {
  return page.highlightCount + (page.maskCount ?? 0);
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
    return { mode: "disabled", totalMarks };
  }
  if (isPageEmpty(page)) {
    return { mode: "empty", totalMarks: 0 };
  }
  return { mode: "stats", totalMarks };
}
