import assert from "node:assert/strict";
import test from "node:test";
import {
  applySyncStatus,
  canExpandSyncPanel,
  INITIAL_SYNC_PANEL_STATE,
  isSyncPanelExpanded,
  toggleSyncPanel,
} from "../src/popupSyncState.ts";
import type { SyncStatus } from "../src/shared/messages.ts";

const SIGNED_OUT_CONFIGURED: SyncStatus = {
  configured: true,
  signedIn: false,
  pendingCount: 0,
  syncing: false,
};

const SIGNED_OUT_UNCONFIGURED: SyncStatus = {
  configured: false,
  signedIn: false,
  pendingCount: 0,
  syncing: false,
};

const SIGNED_IN: SyncStatus = {
  configured: true,
  signedIn: true,
  email: "reader@example.com",
  pendingCount: 0,
  syncing: false,
};

test("stays collapsed while auth status is loading and ignores premature toggles", () => {
  assert.equal(canExpandSyncPanel(INITIAL_SYNC_PANEL_STATE.status), false);
  assert.equal(isSyncPanelExpanded(INITIAL_SYNC_PANEL_STATE), false);

  const toggledWhileLoading = toggleSyncPanel(INITIAL_SYNC_PANEL_STATE);
  assert.deepEqual(toggledWhileLoading, INITIAL_SYNC_PANEL_STATE);

  const loadedSignedOut = applySyncStatus(toggledWhileLoading, SIGNED_OUT_CONFIGURED);
  assert.equal(isSyncPanelExpanded(loadedSignedOut), true);
});

test("expands cloud sync by default once confirmed signed out and configured", () => {
  const state = applySyncStatus(INITIAL_SYNC_PANEL_STATE, SIGNED_OUT_CONFIGURED);

  assert.equal(canExpandSyncPanel(state.status), true);
  assert.equal(isSyncPanelExpanded(state), true);
});

test("stays collapsed and non-expandable when Supabase is not configured", () => {
  const signedOut = applySyncStatus(INITIAL_SYNC_PANEL_STATE, SIGNED_OUT_UNCONFIGURED);
  assert.equal(canExpandSyncPanel(signedOut.status), false);
  assert.equal(isSyncPanelExpanded(signedOut), false);
  assert.deepEqual(toggleSyncPanel(signedOut), signedOut);

  const unconfiguredSignedIn = applySyncStatus(INITIAL_SYNC_PANEL_STATE, {
    ...SIGNED_IN,
    configured: false,
  });
  assert.equal(canExpandSyncPanel(unconfiguredSignedIn.status), false);
  assert.equal(isSyncPanelExpanded(unconfiguredSignedIn), false);
  assert.deepEqual(toggleSyncPanel(unconfiguredSignedIn), unconfiguredSignedIn);
});

test("respects manual collapse and re-expand while remaining signed out", () => {
  const signedOut = applySyncStatus(INITIAL_SYNC_PANEL_STATE, SIGNED_OUT_CONFIGURED);
  const collapsed = toggleSyncPanel(signedOut);
  assert.equal(isSyncPanelExpanded(collapsed), false);

  // Subsequent status updates with the same auth state must not force the drawer back open.
  const refreshedSignedOut = applySyncStatus(collapsed, {
    ...SIGNED_OUT_CONFIGURED,
    error: "Temporary network error",
  });
  assert.equal(isSyncPanelExpanded(refreshedSignedOut), false);

  const reopened = toggleSyncPanel(refreshedSignedOut);
  assert.equal(isSyncPanelExpanded(reopened), true);
});

test("starts collapsed when signed in and collapses automatically after sign-in", () => {
  const loadedSignedIn = applySyncStatus(INITIAL_SYNC_PANEL_STATE, SIGNED_IN);
  assert.equal(canExpandSyncPanel(loadedSignedIn.status), true);
  assert.equal(isSyncPanelExpanded(loadedSignedIn), false);

  const signedOut = applySyncStatus(INITIAL_SYNC_PANEL_STATE, SIGNED_OUT_CONFIGURED);
  assert.equal(isSyncPanelExpanded(signedOut), true);

  const afterSignIn = applySyncStatus(signedOut, SIGNED_IN);
  assert.equal(isSyncPanelExpanded(afterSignIn), false);
});

test("re-expands naturally when signing out from a signed-in session", () => {
  const signedIn = applySyncStatus(INITIAL_SYNC_PANEL_STATE, SIGNED_IN);
  assert.equal(isSyncPanelExpanded(signedIn), false);

  const expandedSignedIn = toggleSyncPanel(signedIn);
  assert.equal(isSyncPanelExpanded(expandedSignedIn), true);

  // Retry while still signed in preserves manual expansion.
  const retriedSignedIn = applySyncStatus(expandedSignedIn, {
    ...SIGNED_IN,
    lastSyncedAt: "2026-12-18T10:00:00.000Z",
  });
  assert.equal(isSyncPanelExpanded(retriedSignedIn), true);

  // Signing out resets the override so the signed-out login form is naturally expanded.
  const afterSignOutFromExpanded = applySyncStatus(retriedSignedIn, SIGNED_OUT_CONFIGURED);
  assert.equal(isSyncPanelExpanded(afterSignOutFromExpanded), true);

  // Session expiring while collapsed also naturally expands the signed-out login form.
  const afterSignOutFromCollapsed = applySyncStatus(signedIn, SIGNED_OUT_CONFIGURED);
  assert.equal(isSyncPanelExpanded(afterSignOutFromCollapsed), true);
});

test("keeps sign-up confirmation visible in the expanded form when still signed out", () => {
  const signedOut = applySyncStatus(INITIAL_SYNC_PANEL_STATE, SIGNED_OUT_CONFIGURED);
  const afterSignUp = applySyncStatus(signedOut, SIGNED_OUT_CONFIGURED);

  assert.equal(isSyncPanelExpanded(afterSignUp), true);
});
