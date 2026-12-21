import {
  ArrowUpRightIcon,
  ArrowsClockwiseIcon,
  BookOpenTextIcon,
  CaretLeftIcon,
  CaretRightIcon,
  ChatCircleDotsIcon,
  CloudIcon,
  EyeClosedIcon,
  GearSixIcon,
  GlobeIcon,
  HighlighterIcon,
  InfoIcon,
  ProhibitIcon,
  QuestionIcon,
  TagIcon,
} from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  RECALL_MODE_STORAGE_KEY,
  type PageStatus,
  type PageStatusResponse,
  type StorageResponse,
  type SyncRequest,
  type SyncStatus,
} from "./shared/messages";
import {
  loadRecallModeEnabled,
  normalizeRecallModeEnabled,
  saveRecallModeEnabled,
} from "./settings/recallPreferences";
import {
  getPopupCopy,
  resolveInterfaceLocale,
  type PopupCopy,
} from "./shared/localization";
import {
  DEFAULT_PREFERENCES,
  loadPreferences,
  normalizePreferences,
  PREFERENCES_STORAGE_KEY,
} from "./shared/preferences";
import {
  applySyncStatus,
  canExpandSyncPanel,
  INITIAL_SYNC_PANEL_STATE,
  isSyncPanelExpanded,
  toggleSyncPanel,
  type SyncPanelState,
} from "./popupSyncState";
import {
  resolvePageCardPresentation,
  type DisabledSummary,
} from "./popupPageState";
import "./popup.css";

const HELP_URL = "https://github.com/phoenine/liucai/issues/new";
const ABOUT_URL = "https://github.com/phoenine/liucai";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; page: PageStatus }
  | { status: "unavailable"; message: string };

function PopupApp() {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [updating, setUpdating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [recallEnabled, setRecallEnabled] = useState(true);
  const [recallUpdating, setRecallUpdating] = useState(false);
  const [recallError, setRecallError] = useState<string | null>(null);
  const [syncPanel, setSyncPanel] = useState<SyncPanelState>(INITIAL_SYNC_PANEL_STATE);
  const syncStatus = syncPanel.status;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);
  const [showRawSyncError, setShowRawSyncError] = useState(false);
  const [authAction, setAuthAction] = useState<"auth" | "LIUCAI_SYNC_SIGN_OUT" | "LIUCAI_SYNC_RETRY" | null>(null);
  const authBusy = authAction !== null;
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES);
  const locale = resolveInterfaceLocale(preferences.general.interfaceLanguage);
  const popupTheme = preferences.general.popupTheme;
  const copy = getPopupCopy(locale);
  const version = typeof chrome !== "undefined" && chrome.runtime?.getManifest
    ? chrome.runtime.getManifest().version
    : "1.1.1";

  useEffect(() => {
    void loadRecallModeEnabled()
      .then(setRecallEnabled)
      .catch(() => setRecallEnabled(true));
    void loadPreferences()
      .catch(() => DEFAULT_PREFERENCES)
      .then((loaded) => {
        setPreferences(loaded);
        const loadedCopy = getPopupCopy(resolveInterfaceLocale(loaded.general.interfaceLanguage));
        void loadCurrentPageStatus(loadedCopy).then(setState);
        void sendSyncRequest({ type: "LIUCAI_SYNC_GET_STATUS" }, loadedCopy.syncUnavailable)
          .then((next) => setSyncPanel((current) => applySyncStatus(current, next)))
          .catch((error) => setAuthNotice(error instanceof Error ? error.message : String(error)));
      });
    if (typeof chrome === "undefined" || !chrome.storage?.onChanged) return;
    const handleStorageChange = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
      if (areaName !== "local") return;
      if (changes[RECALL_MODE_STORAGE_KEY]) {
        setRecallEnabled(normalizeRecallModeEnabled(changes[RECALL_MODE_STORAGE_KEY].newValue));
      }
      if (changes[PREFERENCES_STORAGE_KEY]) {
        setPreferences(normalizePreferences(changes[PREFERENCES_STORAGE_KEY].newValue));
      }
    };
    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => chrome.storage.onChanged.removeListener(handleStorageChange);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    document.documentElement.dataset.theme = popupTheme;
  }, [popupTheme]);

  const page = state.status === "ready" ? state.page : null;
  const siteDisabled = page?.disabled === true;

  async function toggleRecallMode(next: boolean): Promise<void> {
    if (recallUpdating) return;
    setRecallUpdating(true);
    setRecallError(null);
    const previous = recallEnabled;
    setRecallEnabled(next);
    try {
      await saveRecallModeEnabled(next);
    } catch (error) {
      setRecallEnabled(previous);
      setRecallError(error instanceof Error ? error.message : copy.recallModeUpdateFailed);
    } finally {
      setRecallUpdating(false);
    }
  }

  async function toggleCurrentSite(): Promise<void> {
    if (!page?.hostname || updating) {
      return;
    }

    setUpdating(true);
    setActionError(null);
    try {
      const updatedPage = await setCurrentSiteDisabled(!siteDisabled, copy);
      setState({ status: "ready", page: updatedPage });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      setUpdating(false);
    }
  }

  async function submitAuth(action: "sign-in" | "sign-up"): Promise<void> {
    if (authBusy) return;
    if (!email.trim() || password.length < 6) {
      setAuthNotice(copy.authValidation);
      return;
    }
    setAuthAction("auth");
    setAuthNotice(null);
    try {
      const next = await sendSyncRequest({
        type: action === "sign-in" ? "LIUCAI_SYNC_SIGN_IN" : "LIUCAI_SYNC_SIGN_UP",
        email,
        password,
      }, copy.syncUnavailable);
      setSyncPanel((current) => applySyncStatus(current, next));
      setPassword("");
      if (next.signedIn) {
        setShowRawSyncError(false);
      }
      if (action === "sign-up" && !next.signedIn) {
        setAuthNotice(copy.signUpConfirmation);
      }
    } catch (error) {
      setAuthNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setAuthAction(null);
    }
  }

  async function runSyncAction(type: "LIUCAI_SYNC_SIGN_OUT" | "LIUCAI_SYNC_RETRY"): Promise<void> {
    if (authBusy) return;
    setAuthAction(type);
    setAuthNotice(null);
    try {
      const next = await sendSyncRequest({ type }, copy.syncUnavailable);
      setSyncPanel((current) => applySyncStatus(current, next));
      if (!next.signedIn) {
        setShowRawSyncError(false);
      }
    } catch (error) {
      setAuthNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setAuthAction(null);
    }
  }

  async function syncNow(button: HTMLButtonElement): Promise<void> {
    if (authBusy) return;
    const icon = button.querySelector("svg");
    const spin = icon && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? icon.animate([{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], {
        duration: 700, iterations: Infinity,
      })
      : null;
    try {
      await runSyncAction("LIUCAI_SYNC_RETRY");
    } finally {
      // Finish the current turn even for instant replies, without delaying the sync result.
      const effect = spin?.effect;
      if (effect) effect.updateTiming({ iterations: (effect.getComputedTiming().currentIteration ?? 0) + 1 });
    }
  }

  if (helpOpen) {
    return <PopupHelp copy={copy} onBack={() => setHelpOpen(false)} popupTheme={popupTheme} />;
  }

  const canExpand = canExpandSyncPanel(syncStatus);
  const syncExpanded = isSyncPanelExpanded(syncPanel);
  const authSyncExpanded = syncExpanded && !syncStatus?.signedIn;
  const rawSyncError = authNotice ?? syncStatus?.error ?? null;
  const syncTone = syncStatus?.signedIn
    ? (rawSyncError ? "error" : "ok")
    : (rawSyncError ? "error" : "local");

  return (
    <main
      className="lc-popup"
      data-sync-expanded={authSyncExpanded ? "auth" : undefined}
      data-theme={popupTheme}
    >
      <header className="lc-popup__header">
        <div className="lc-popup__brand">
          <img alt="" aria-hidden="true" className="lc-popup__logo" src="icon128.png" />
          <h1>六彩 Liucai</h1>
          <span className="lc-popup__version">v{version}</span>
        </div>
        <button
          aria-label={copy.settings}
          className="lc-popup__settings-button"
          onClick={() => void openSettings()}
          title={copy.settings}
          type="button"
        >
          <GearSixIcon aria-hidden="true" size={18} weight="regular" />
        </button>
      </header>

      <div className="lc-popup__body">
        <section
          aria-label={copy.currentPage}
          className="lc-popup__card lc-popup__status"
          data-disabled={siteDisabled ? "true" : undefined}
        >
          <CurrentPageCard
            actionError={actionError}
            copy={copy}
            onToggleSite={() => void toggleCurrentSite()}
            state={state}
            updating={updating}
          />
        </section>

        <button
          className="lc-popup__library-button"
          onClick={() => void openHighlights()}
          type="button"
        >
          <span className="lc-popup__tile lc-popup__tile--library">
            <BookOpenTextIcon aria-hidden="true" size={16} weight="regular" />
          </span>
          <span className="lc-popup__library-copy">
            <span className="lc-popup__library-title">{copy.viewAllHighlights}</span>
            <span className="lc-popup__library-subtitle">{copy.librarySubtitle}</span>
          </span>
          <span className="lc-popup__library-meta">
            <span>{copy.openLibrary}</span>
            <ArrowUpRightIcon aria-hidden="true" size={13} weight="regular" />
          </span>
        </button>

        <section className="lc-popup__card lc-popup__controls">
          <div className="lc-popup__control-row lc-popup__recall">
            <span className="lc-popup__tile lc-popup__tile--recall">
              <EyeClosedIcon aria-hidden="true" size={17} />
            </span>
            <div className="lc-popup__row-body">
              <h2>{copy.recallMode}</h2>
              <p>{recallEnabled ? copy.recallModeDescription : copy.recallOffDescription}</p>
            </div>
            <label className="lc-popup__switch">
              <input
                aria-label={copy.recallMode}
                checked={recallEnabled}
                disabled={recallUpdating}
                onChange={(event) => void toggleRecallMode(event.currentTarget.checked)}
                role="switch"
                type="checkbox"
              />
              <span aria-hidden="true" className="lc-popup__switch-track" />
            </label>
          </div>
          {recallError ? <p className="lc-popup__action-error" role="alert">{recallError}</p> : null}

          <div className="lc-popup__control-row lc-popup__sync">
            <button
              type="button"
              className="lc-popup__disclosure"
              aria-expanded={syncExpanded}
              aria-controls="sync-details"
              disabled={!canExpand}
              onClick={() => setSyncPanel((current) => toggleSyncPanel(current))}
            >
              <span className="lc-popup__tile lc-popup__tile--sync" data-state={syncTone}>
                <CloudIcon aria-hidden="true" size={16} />
              </span>
              <span className="lc-popup__row-body">
                <span className="lc-popup__row-title">{copy.cloudSync}</span>
                <span
                  className="lc-popup__muted"
                  data-tone={syncTone === "error" ? "error" : undefined}
                  aria-live="polite"
                >
                  {syncStatus === null ? (
                    authNotice ? copy.syncUnavailable : copy.checkingSync
                  ) : syncStatus.signedIn ? (
                    formatSyncSummary(syncStatus, copy, locale)
                  ) : syncStatus.configured === false ? (
                    copy.supabaseNotConfigured
                  ) : syncExpanded ? copy.localOnly : copy.signInPrompt}
                </span>
              </span>
            </button>
            <div className="lc-popup__sync-actions">
              {syncStatus?.signedIn ? (
                <button
                  className="lc-popup__retry"
                  aria-label={copy.syncNow}
                  aria-busy={authAction === "LIUCAI_SYNC_RETRY"}
                  title={copy.syncNow}
                  disabled={authBusy}
                  onClick={(event) => void syncNow(event.currentTarget)}
                  type="button"
                >
                  <ArrowsClockwiseIcon aria-hidden="true" size={16} />
                </button>
              ) : null}
              {canExpand ? (
                <button
                  aria-hidden="true"
                  className="lc-popup__chevron-btn"
                  data-expanded={syncExpanded ? "true" : undefined}
                  onClick={() => setSyncPanel((current) => toggleSyncPanel(current))}
                  tabIndex={-1}
                  type="button"
                >
                  <CaretRightIcon size={13} />
                </button>
              ) : null}
            </div>
          </div>

          <div id="sync-details" hidden={!syncExpanded}>
            {syncStatus?.signedIn ? (
              <>
                {rawSyncError ? (
                  <div className="lc-popup__error-box" role="alert">
                    <div className="lc-popup__error-head">
                      <span>{copy.syncErrorFriendly}</span>
                      <button
                        className="lc-popup__error-toggle"
                        onClick={() => setShowRawSyncError(!showRawSyncError)}
                        type="button"
                      >
                        {showRawSyncError ? copy.hideDetails : copy.errorDetails}
                      </button>
                    </div>
                    {showRawSyncError ? <code className="lc-popup__error-raw">{rawSyncError}</code> : null}
                  </div>
                ) : null}
                <div className="lc-popup__account">
                  <div>
                    <span className="lc-popup__account-email">{syncStatus.email ?? copy.signedIn}</span>
                    {syncStatus.lastSyncedAt ? (
                      <p>{copy.syncedAt(new Date(syncStatus.lastSyncedAt).toLocaleString(locale))}</p>
                    ) : null}
                  </div>
                  <button
                    className="lc-popup__signout-button"
                    disabled={authBusy}
                    onClick={() => void runSyncAction("LIUCAI_SYNC_SIGN_OUT")}
                    type="button"
                  >
                    {authAction === "LIUCAI_SYNC_SIGN_OUT" ? copy.working : copy.signOut}
                  </button>
                </div>
              </>
            ) : null}
            {syncStatus && !syncStatus.signedIn && canExpand ? (
              <form onSubmit={(event) => { event.preventDefault(); void submitAuth("sign-in"); }}>
                <input
                  autoComplete="email"
                  disabled={authBusy}
                  onChange={(event) => setEmail(event.target.value)}
                  aria-label={copy.email}
                  placeholder={copy.email}
                  type="email"
                  value={email}
                />
                <input
                  autoComplete="current-password"
                  disabled={authBusy}
                  onChange={(event) => setPassword(event.target.value)}
                  aria-label={copy.password}
                  placeholder={copy.password}
                  type="password"
                  value={password}
                />
                <div className="lc-popup__button-row">
                  <button disabled={authBusy} type="submit">{authBusy ? copy.working : copy.signIn}</button>
                  <button className="lc-popup__button--quiet" disabled={authBusy} onClick={() => void submitAuth("sign-up")} type="button">{copy.signUp}</button>
                </div>
                {rawSyncError ? <p className="lc-popup__action-error" role="alert">{rawSyncError}</p> : null}
              </form>
            ) : null}
          </div>
          {!syncExpanded && authNotice && !syncStatus?.signedIn ? (
            <p className="lc-popup__action-error" role="alert">{authNotice}</p>
          ) : null}
        </section>
      </div>

      <footer className="lc-popup__footer">
        <button onClick={() => setHelpOpen(true)} type="button">
          <QuestionIcon aria-hidden="true" size={15} />
          {copy.helpFeedback}
        </button>
        <button onClick={() => void openExternal(ABOUT_URL)} type="button">
          <InfoIcon aria-hidden="true" size={15} />
          {copy.about}
        </button>
      </footer>
    </main>
  );
}

function PopupHelp({
  copy,
  onBack,
  popupTheme,
}: {
  copy: PopupCopy;
  onBack: () => void;
  popupTheme: "paper" | "daylight";
}) {
  const actions = [
    { icon: HighlighterIcon, tone: "highlight", ...copy.selectionAction },
    { icon: ChatCircleDotsIcon, tone: "note", ...copy.existingHighlightAction },
    { icon: TagIcon, tone: "tag", ...copy.learningSelectionAction },
    { icon: EyeClosedIcon, tone: "mask", ...copy.recallAction },
  ];

  return (
    <main
      className="lc-popup lc-popup__help"
      data-theme={popupTheme}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onBack();
        }
      }}
    >
      <header className="lc-popup__header">
        <div className="lc-popup__brand">
          <button
            type="button"
            autoFocus
            className="lc-popup__settings-button"
            aria-label={copy.back}
            title={copy.back}
            onClick={onBack}
          >
            <CaretLeftIcon aria-hidden="true" size={16} weight="bold" />
          </button>
          <h1>{copy.helpFeedback}</h1>
        </div>
      </header>
      <div className="lc-popup__body">
        <h2 className="lc-popup__help-heading">{copy.quickActions}</h2>
        <ul className="lc-popup__card lc-popup__help-list">
          {actions.map(({ icon: Icon, tone, title, description }) => (
            <li key={tone}>
              <span className={`lc-popup__tile lc-popup__tile--${tone}`}>
                <Icon aria-hidden="true" size={16} />
              </span>
              <div>
                <h3>{title}</h3>
                <p>{description}</p>
              </div>
            </li>
          ))}
        </ul>
        <button className="lc-popup__feedback" type="button" onClick={() => void openExternal(HELP_URL)}>
          <span>{copy.feedback}</span>
          <ArrowUpRightIcon aria-hidden="true" size={15} />
        </button>
        <p className="lc-popup__help-hint">{copy.feedbackHint}</p>
      </div>
    </main>
  );
}

async function openExternal(url: string): Promise<void> {
  if (typeof chrome !== "undefined" && chrome.tabs?.create) {
    await chrome.tabs.create({ url });
    window.close();
    return;
  }
  window.open(url, "_blank", "noopener");
}

async function openSettings(): Promise<void> {
  if (typeof chrome !== "undefined" && chrome.runtime?.openOptionsPage) {
    await chrome.runtime.openOptionsPage();
    return;
  }

  window.location.href = "options.html";
}

async function openHighlights(): Promise<void> {
  const url = typeof chrome !== "undefined" && chrome.runtime?.getURL
    ? chrome.runtime.getURL("highlights.html")
    : "highlights.html";
  if (typeof chrome !== "undefined" && chrome.tabs?.create) {
    await chrome.tabs.create({ url });
    window.close();
    return;
  }
  window.location.href = url;
}

function formatSyncSummary(
  status: SyncStatus,
  copy: PopupCopy,
  locale: "zh-CN" | "en",
): string {
  if (status.syncing) return copy.syncing(status.pendingCount);
  if (status.error) return copy.syncFailed(status.pendingCount);
  if (status.pendingCount > 0) return copy.pendingSync(status.pendingCount);
  if (status.lastSyncedAt) {
    const date = new Date(status.lastSyncedAt);
    const day = date.toDateString() === new Date().toDateString()
      ? copy.today
      : date.toLocaleDateString(locale);
    return copy.syncedAt(`${day} ${date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}`);
  }
  return copy.awaitingFirstSync;
}

async function sendSyncRequest(request: SyncRequest, fallbackError: string): Promise<SyncStatus> {
  if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
    throw new Error(fallbackError);
  }
  const response = await chrome.runtime.sendMessage(request) as StorageResponse<SyncStatus> | undefined;
  if (!response?.ok) throw new Error(response?.error ?? fallbackError);
  return response.data;
}

function CurrentPageCard({
  actionError,
  copy,
  onToggleSite,
  state,
  updating,
}: {
  actionError: string | null;
  copy: PopupCopy;
  onToggleSite: () => void;
  state: LoadState;
  updating: boolean;
}) {
  if (state.status === "loading") {
    return <p className="lc-popup__status-message">{copy.readingPage}</p>;
  }

  if (state.status === "unavailable") {
    return <p className="lc-popup__status-message">{state.message}</p>;
  }

  const { page } = state;

  return (
    <>
      <div className="lc-popup__page-top">
        <div className="lc-popup__page-meta">
          <div className="lc-popup__domain">
            <GlobeIcon aria-hidden="true" size={13} />
            <span className="lc-popup__hostname" title={page.hostname}>{page.hostname}</span>
          </div>
          {page.title ? <h2 className="lc-popup__title" title={page.title}>{page.title}</h2> : null}
        </div>
        {page.hostname ? (
          <button
            aria-busy={updating || undefined}
            aria-checked={!page.disabled}
            aria-label={copy.siteSwitchLabel(page.hostname)}
            className="lc-popup__site-toggle"
            data-checked={!page.disabled ? "true" : undefined}
            disabled={updating}
            onClick={onToggleSite}
            role="switch"
            title={page.disabled ? copy.restoreSite : copy.disableSite}
            type="button"
          >
            <span aria-hidden="true" className="lc-popup__site-dot" />
            <span className="lc-popup__site-label">
              {page.disabled ? copy.siteStatusOff : copy.siteStatusOn}
            </span>
            <span
              aria-hidden="true"
              className="lc-popup__switch-track lc-popup__switch-track--site"
              data-checked={!page.disabled ? "true" : undefined}
            />
          </button>
        ) : null}
      </div>
      <PageBody copy={copy} page={page} />
      {actionError ? <p className="lc-popup__action-error" role="alert">{actionError}</p> : null}
    </>
  );
}

function formatDisabledHint(summary: DisabledSummary, copy: PopupCopy): string {
  switch (summary.kind) {
    case "exact":
      return copy.siteDisabledWithMarksHint(summary.totalMarks);
    case "masks-unavailable":
      return summary.highlightCount > 0
        ? copy.siteDisabledHighlightsOnlyHint(summary.highlightCount)
        : copy.siteDisabledMasksUnavailableHint;
    case "empty":
      return copy.siteDisabledEmptyHint;
  }
}

function PageBody({ copy, page }: { copy: PopupCopy; page: PageStatus }) {
  const presentation = resolvePageCardPresentation(page);

  if (presentation.mode === "disabled") {
    return (
      <div className="lc-popup__disabled-banner" role="status">
        <span className="lc-popup__tile lc-popup__tile--disabled">
          <ProhibitIcon aria-hidden="true" size={16} />
        </span>
        <div className="lc-popup__banner-copy">
          <span className="lc-popup__banner-title">{copy.siteDisabledBannerTitle}</span>
          <p>{formatDisabledHint(presentation.summary, copy)}</p>
        </div>
      </div>
    );
  }

  if (presentation.mode === "empty") {
    return (
      <div className="lc-popup__empty">
        <span className="lc-popup__tile">
          <HighlighterIcon aria-hidden="true" size={16} />
        </span>
        <div className="lc-popup__banner-copy">
          <span className="lc-popup__empty-title">{copy.emptyPage}</span>
          <p>{copy.emptyHint}</p>
        </div>
      </div>
    );
  }

  const items = [
    { icon: HighlighterIcon, tone: "highlight", label: copy.statHighlights, value: page.highlightCount },
    { icon: ChatCircleDotsIcon, tone: "note", label: copy.statNotes, value: page.noteCount },
    { icon: TagIcon, tone: "tag", label: copy.statTags, value: page.tagCount },
    { icon: EyeClosedIcon, tone: "mask", label: copy.statMasks, value: page.maskCount ?? "—" },
  ];

  return (
    <ul aria-label={copy.currentPage} className="lc-popup__stats">
      {items.map((item) => {
        const isMuted = item.value === 0 || item.value === "—";
        return (
          <li data-active={!isMuted ? "true" : undefined} key={item.label}>
            <span className="lc-popup__stat-value" data-muted={isMuted}>
              {item.value}
            </span>
            <span className="lc-popup__stat-label">
              <item.icon aria-hidden="true" className={`lc-popup__stat-icon lc-popup__stat-icon--${item.tone}`} size={13} weight="regular" />
              {item.label}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

async function loadCurrentPageStatus(copy: PopupCopy): Promise<LoadState> {
  if (typeof chrome === "undefined" || !chrome.tabs?.query) {
    return { status: "unavailable", message: copy.scriptUnavailable };
  }
  let tab: chrome.tabs.Tab | undefined;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  } catch {
    return { status: "unavailable", message: copy.tabNotFound };
  }
  if (!tab?.id) {
    return { status: "unavailable", message: copy.tabNotFound };
  }

  try {
    const page = (await chrome.tabs.sendMessage(tab.id, { type: "LIUCAI_GET_PAGE_STATUS" })) as PageStatusResponse | undefined;
    if (!page?.ok) {
      return { status: "unavailable", message: page?.error ?? copy.pageUnavailable };
    }
    return { status: "ready", page };
  } catch {
    return { status: "unavailable", message: copy.scriptUnavailable };
  }
}

async function setCurrentSiteDisabled(disabled: boolean, copy: PopupCopy): Promise<PageStatus> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    throw new Error(copy.tabNotFound);
  }

  const page = (await chrome.tabs.sendMessage(tab.id, {
    type: "LIUCAI_SET_SITE_DISABLED",
    disabled,
  })) as PageStatusResponse | undefined;

  if (!page?.ok) {
    throw new Error(page?.error ?? copy.siteUpdateFailed);
  }

  return page;
}

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(<PopupApp />);
}
