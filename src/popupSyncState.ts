import type { SyncStatus } from "./shared/messages";

export interface SyncPanelState {
  status: SyncStatus | null;
  manualOverride: boolean | null;
}

export const INITIAL_SYNC_PANEL_STATE: SyncPanelState = {
  status: null,
  manualOverride: null,
};

export function canExpandSyncPanel(status: SyncStatus | null): boolean {
  return status !== null && status.configured;
}

export function isSyncPanelExpanded(state: SyncPanelState): boolean {
  if (!canExpandSyncPanel(state.status)) {
    return false;
  }
  return state.manualOverride ?? !state.status!.signedIn;
}

export function applySyncStatus(
  current: SyncPanelState,
  nextStatus: SyncStatus,
): SyncPanelState {
  const authChanged = current.status !== null && current.status.signedIn !== nextStatus.signedIn;
  return {
    status: nextStatus,
    manualOverride: authChanged ? null : current.manualOverride,
  };
}

export function toggleSyncPanel(current: SyncPanelState): SyncPanelState {
  if (!canExpandSyncPanel(current.status)) {
    return current;
  }
  return {
    status: current.status,
    manualOverride: !isSyncPanelExpanded(current),
  };
}
