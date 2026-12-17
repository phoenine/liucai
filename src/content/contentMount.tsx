import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { clientRectNearPoint, placeTooltip } from "./highlightTooltip";
import type { HighlightColor } from "../shared/types";

import contentCss from "../../public/content.css?raw";

type MountedRoot = { root: Root; node: HTMLElement; host: HTMLElement } | null;
let styles: CSSStyleSheet | undefined;

/**
 * Viewport size excluding classic scrollbars.
 *
 * `window.innerWidth` counts the scrollbar, so anything clamped against it can still land underneath
 * one. `documentElement.clientWidth` is the space actually available to us.
 */
function viewportWidth(): number {
  return document.documentElement.clientWidth;
}

function viewportHeight(): number {
  return document.documentElement.clientHeight;
}

export class ContentMounts {
  private toolbar: MountedRoot = null;
  private popover: MountedRoot = null;
  private sidebar: MountedRoot = null;
  private miniSidebar: MountedRoot = null;
  private highlightTooltip: MountedRoot = null;
  private recallDelete: { mounted: Exclude<MountedRoot, null>; maskId: string } | null = null;
  private tooltipDismissal?: number;

  showToolbar(centerX: number, top: number, width: number, stateClass: string, children: ReactNode): void {
    this.hideToolbar();
    const node = document.createElement("div");
    node.className = `liucai-toolbar ${stateClass}`;
    node.style.left = `${Math.min(Math.max(8, centerX - width / 2), viewportWidth() - width - 8)}px`;
    node.style.top = `${Math.min(Math.max(8, top), viewportHeight() - 58)}px`;
    this.toolbar = this.renderInto(node, children);
  }

  showPopover(
    left: number,
    top: number,
    children: ReactNode,
    stateClass = "liucai-editor-popover",
  ): HTMLElement {
    this.hidePopover();
    const node = document.createElement("div");
    node.className = `liucai-popover ${stateClass}`;
    node.style.left = `${Math.min(Math.max(8, left), Math.max(8, viewportWidth() - 336))}px`;
    node.style.top = `${Math.min(Math.max(8, top), Math.max(8, viewportHeight() - 328))}px`;
    node.style.visibility = "hidden";
    this.popover = this.renderInto(node, children);
    return node;
  }

  updatePopover(children: ReactNode): HTMLElement | null {
    if (!this.popover) return null;
    this.popover.root.render(children);
    return this.popover.node;
  }

  fitPopoverInViewport(node: HTMLElement): void {
    window.requestAnimationFrame(() => {
      const margin = 8;
      const rect = node.getBoundingClientRect();
      const nextLeft = Math.min(Math.max(margin, rect.left), Math.max(margin, viewportWidth() - rect.width - margin));
      const nextTop = Math.min(Math.max(margin, rect.top), Math.max(margin, viewportHeight() - rect.height - margin));
      node.style.left = `${nextLeft}px`;
      node.style.top = `${nextTop}px`;
      node.style.visibility = "visible";
    });
  }

  restoreSidebarHosts(): void {
    for (const mounted of [this.miniSidebar, this.sidebar]) {
      if (mounted && !mounted.host.isConnected) document.body.append(mounted.host);
    }
  }

  renderMiniSidebar(children: ReactNode): void {
    if (this.miniSidebar) {
      this.miniSidebar.root.render(children);
      return;
    }
    const node = document.createElement("div");
    node.className = "liucai-mini-sidebar-root";
    this.miniSidebar = this.renderInto(node, children);
  }

  renderSidebar(children: ReactNode): void {
    if (this.sidebar) {
      this.sidebar.root.render(children);
      return;
    }
    const node = document.createElement("div");
    node.className = "liucai-sidebar-root";
    this.sidebar = this.renderInto(node, children);
  }

  showHighlightTooltip(
    anchor: HTMLElement,
    color: HighlightColor,
    children: ReactNode,
    pointer?: { x: number; y: number },
  ): void {
    this.hideHighlightTooltip();
    const node = document.createElement("div");
    node.className = "liucai-highlight-tooltip liucai-transient-ui";
    node.onpointerenter = () => window.clearTimeout(this.tooltipDismissal);
    node.dataset.color = color;
    node.style.visibility = "hidden";
    const mounted = this.renderInto(node, children);
    this.highlightTooltip = mounted;

    window.requestAnimationFrame(() => {
      if (this.highlightTooltip !== mounted || !node.isConnected || !anchor.isConnected) {
        return;
      }
      const anchorRect = pointer
        ? clientRectNearPoint(anchor.getClientRects(), pointer.x, pointer.y) ?? anchor.getBoundingClientRect()
        : anchor.getBoundingClientRect();
      const position = placeTooltip(
        anchorRect,
        node.getBoundingClientRect(),
        { width: viewportWidth(), height: viewportHeight() },
      );
      node.dataset.placement = position.placement;
      node.style.left = `${position.left}px`;
      node.style.top = `${position.top}px`;
      node.style.visibility = "visible";
    });
  }

  hideToolbar(): void {
    this.toolbar = this.unmount(this.toolbar);
  }

  hidePopover(): void {
    this.popover = this.unmount(this.popover);
  }

  hasPopover(): boolean {
    return this.popover !== null;
  }

  hideSidebar(): void {
    this.sidebar = this.unmount(this.sidebar);
  }

  hideMiniSidebar(): void {
    this.miniSidebar = this.unmount(this.miniSidebar);
  }

  isTooltipHost(target: EventTarget | null): boolean {
    return target === this.highlightTooltip?.host;
  }

  scheduleTooltipDismissal(): void {
    if (!this.highlightTooltip) return;
    // Give the pointer time to cross the gap between the text and the floating note.
    window.clearTimeout(this.tooltipDismissal);
    this.tooltipDismissal = window.setTimeout(() => this.hideHighlightTooltip(), 180);
  }

  hideHighlightTooltip(): void {
    window.clearTimeout(this.tooltipDismissal);
    this.highlightTooltip = this.unmount(this.highlightTooltip);
  }

  showRecallDelete(maskId: string, anchorRect: Pick<DOMRect, "right" | "top">, children: ReactNode): void {
    this.hideRecallDelete();
    const size = 20;
    const margin = 6;
    const node = document.createElement("div");
    node.className = "liucai-recall-delete-root";
    node.style.left = `${Math.min(Math.max(margin, anchorRect.right - 7), Math.max(margin, viewportWidth() - size - margin))}px`;
    node.style.top = `${Math.min(Math.max(margin, anchorRect.top - 13), Math.max(margin, viewportHeight() - size - margin))}px`;
    this.recallDelete = { mounted: this.renderInto(node, children), maskId };
  }

  hideRecallDelete(maskId?: string): void {
    if (!this.recallDelete || (maskId && this.recallDelete.maskId !== maskId)) return;
    this.unmount(this.recallDelete.mounted);
    this.recallDelete = null;
  }

  isRecallDeleteHost(target: EventTarget | null): boolean {
    return target === this.recallDelete?.mounted.host;
  }

  hideAll(): void {
    this.hideToolbar();
    this.hidePopover();
    this.hideSidebar();
    this.hideMiniSidebar();
    this.hideHighlightTooltip();
    this.hideRecallDelete();
  }

  private renderInto(node: HTMLElement, children: ReactNode): Exclude<MountedRoot, null> {
    // Only the empty host is shared with the page. Keep React and its event delegation inside.
    const host = document.createElement("div");
    host.className = "liucai-transient-ui";
    host.style.setProperty("display", "contents", "important");
    const shadow = host.attachShadow({ mode: "closed" });
    if (!styles) {
      styles = new CSSStyleSheet();
      styles.replaceSync(contentCss);
    }
    shadow.adoptedStyleSheets = [styles];
    shadow.append(node);
    // Stop composed keyboard/IME events at the shadow boundary so host-page global shortcuts
    // (such as GitHub's `/` or `s`) do not fire on the retargeted DIV host while typing here.
    if (typeof shadow.addEventListener === "function") {
      for (const eventType of [
        "keydown",
        "keyup",
        "keypress",
        "compositionstart",
        "compositionupdate",
        "compositionend",
      ]) {
        shadow.addEventListener(eventType, (event) => event.stopPropagation());
      }
    }
    document.body.append(host);
    const root = createRoot(node);
    root.render(children);
    return { root, node, host };
  }

  private unmount(mounted: MountedRoot): null {
    mounted?.root.unmount();
    mounted?.host.remove();
    return null;
  }
}
