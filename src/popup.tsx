import {
  ArrowUpRightIcon,
  ArrowsClockwiseIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CloudIcon,
  GlobeIcon,
  HighlighterIcon,
  ChatCircleIcon,
  GearSixIcon,
  InfoIcon,
  ListBulletsIcon,
  PencilSimpleIcon,
  QuestionIcon,
  RectangleDashedIcon,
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
import { DEFAULT_PREFERENCES, loadPreferences } from "./shared/preferences";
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
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);
  const [syncExpanded, setSyncExpanded] = useState(false);
  const [authAction, setAuthAction] = useState<"auth" | "LIUCAI_SYNC_SIGN_OUT" | "LIUCAI_SYNC_RETRY" | null>(null);
  const authBusy = authAction !== null;
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES);
  const locale = resolveInterfaceLocale(preferences.general.interfaceLanguage);
  const copy = getPopupCopy(locale);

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
          .then(setSyncStatus)
          .catch((error) => setAuthNotice(error instanceof Error ? error.message : String(error)));
      });
    if (typeof chrome === "undefined" || !chrome.storage?.onChanged) return;
    const handleStorageChange = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
      if (areaName === "local" && changes[RECALL_MODE_STORAGE_KEY]) {
        setRecallEnabled(normalizeRecallModeEnabled(changes[RECALL_MODE_STORAGE_KEY].newValue));
      }
    };
    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => chrome.storage.onChanged.removeListener(handleStorageChange);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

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
      setSyncStatus(next);
      setPassword("");
      if (next.signedIn) setSyncExpanded(false);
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
      setSyncStatus(next);
      if (!next.signedIn) setSyncExpanded(false);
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
    return <PopupHelp copy={copy} onBack={() => setHelpOpen(false)} />;
  }

  const canExpand = !!syncStatus && (syncStatus.signedIn || syncStatus.configured !== false);
  return (
    <main className="lc-popup">
      <header className="lc-popup__header">
        <div className="lc-popup__brand">
          <img alt="" aria-hidden="true" className="lc-popup__logo" src="icon128.png" />
          <h1>六彩 Liucai</h1>
        </div>
        <button
          aria-label={copy.settings}
          className="lc-popup__settings-button"
          onClick={() => void openSettings()}
          title={copy.settings}
          type="button"
        >
          <GearSixIcon aria-hidden="true" size={20} weight="regular" />
        </button>
      </header>

      <section aria-label={copy.currentPage} className="lc-popup__card lc-popup__status">
        {renderStatus(state, copy)}
      </section>

      <section className="lc-popup__card lc-popup__recall">
        <div className="lc-popup__recall-row">
          <span className="lc-popup__tile lc-popup__tile--recall">
            <RectangleDashedIcon aria-hidden="true" size={18} />
          </span>
          <div>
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
      </section>

      <button
        className="lc-popup__library-button"
        onClick={() => void openHighlights()}
        type="button"
      >
        <ListBulletsIcon aria-hidden="true" size={18} weight="regular" />
        {copy.viewAllHighlights}
      </button>

      <section className="lc-popup__card lc-popup__sync">
        <div className="lc-popup__sync-row">
          <button
            type="button"
            className="lc-popup__disclosure"
            aria-expanded={syncExpanded}
            aria-controls="sync-details"
            disabled={!canExpand}
            onClick={() => setSyncExpanded(!syncExpanded)}
          >
            <span className="lc-popup__tile"><CloudIcon aria-hidden="true" size={18} /></span>
            <span>
              {copy.cloudSync}
              <span className="lc-popup__muted" aria-live="polite">
                {syncStatus === null ? (
                  authNotice ? copy.syncUnavailable : copy.checkingSync
                ) : syncStatus.signedIn ? (
                  formatSyncSummary(syncStatus, copy, locale)
                ) : syncStatus.configured === false ? (
                  copy.supabaseNotConfigured
                ) : syncExpanded ? copy.localOnly : `${copy.localOnly} · ${copy.signIn}`}
              </span>
            </span>
            {canExpand && <CaretRightIcon aria-hidden="true" size={14} />}
          </button>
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
              <ArrowsClockwiseIcon aria-hidden="true" size={18} />
            </button>
          ) : null}
        </div>
        <div id="sync-details" hidden={!syncExpanded}>
          {syncStatus?.signedIn ? (
            <div className="lc-popup__account">
              <span>
                {syncStatus.email ?? copy.signedIn}
                {syncStatus.lastSyncedAt ? (
                  <p>{copy.syncedAt(new Date(syncStatus.lastSyncedAt).toLocaleString(locale))}</p>
                ) : null}
              </span>
              <button disabled={authBusy} onClick={() => void runSyncAction("LIUCAI_SYNC_SIGN_OUT")} type="button">
                {authAction === "LIUCAI_SYNC_SIGN_OUT" ? copy.working : copy.signOut}
              </button>
            </div>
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
            </form>
          ) : null}
        </div>
        {authNotice || syncStatus?.error ? (
          <p className="lc-popup__action-error" role="alert">{authNotice ?? syncStatus?.error}</p>
        ) : null}
      </section>

      {page?.hostname ? (
        <>
          <button
            className="lc-popup__site-button"
            data-restore={siteDisabled}
            disabled={updating}
            onClick={() => void toggleCurrentSite()}
            type="button"
          >
            {updating ? copy.updating : siteDisabled ? copy.restoreSite : copy.disableSite}
          </button>
          {actionError ? <p className="lc-popup__action-error" role="alert">{actionError}</p> : null}
        </>
      ) : null}

      <footer className="lc-popup__footer">
        <button onClick={() => setHelpOpen(true)} type="button">
          <QuestionIcon aria-hidden="true" size={16} />
          {copy.helpFeedback}
        </button>
        <button onClick={() => void openExternal(ABOUT_URL)} type="button">
          <InfoIcon aria-hidden="true" size={16} />
          {copy.about}
        </button>
      </footer>
    </main>
  );
}

function PopupHelp({ copy, onBack }: { copy: PopupCopy; onBack: () => void }) {
  const actions = [
    { icon: PencilSimpleIcon, tone: "highlight", ...copy.selectionAction },
    { icon: ChatCircleIcon, tone: "note", ...copy.existingHighlightAction },
    { icon: TagIcon, tone: "tag", ...copy.learningSelectionAction },
    { icon: RectangleDashedIcon, tone: "mask", ...copy.recallAction },
  ];

  return (
    <main
      className="lc-popup lc-popup__help"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onBack();
        }
      }}
    >
      <header>
        <button type="button" autoFocus aria-label={copy.back} onClick={onBack}>
          <CaretLeftIcon aria-hidden="true" size={18} weight="bold" />
        </button>
        <h1>{copy.helpFeedback}</h1>
      </header>
      <h2>{copy.quickActions}</h2>
      <ul className="lc-popup__card">
        {actions.map(({ icon: Icon, tone, title, description }) => (
          <li key={tone}>
            <Icon aria-hidden="true" className={`lc-popup__stat-icon--${tone}`} size={18} />
            <div>
              <h3>{title}</h3>
              <p>{description}</p>
            </div>
          </li>
        ))}
      </ul>
      <button className="lc-popup__feedback" type="button" onClick={() => void openExternal(HELP_URL)}>
        {copy.feedback}
        <ArrowUpRightIcon aria-hidden="true" size={16} />
      </button>
      <p>{copy.feedbackHint}</p>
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

function renderStatus(state: LoadState, copy: PopupCopy) {
  if (state.status === "loading") {
    return <p className="lc-popup__muted">{copy.readingPage}</p>;
  }

  if (state.status === "unavailable") {
    return <p className="lc-popup__muted">{state.message}</p>;
  }

  return (
    <>
      <div className="lc-popup__domain">
        <GlobeIcon aria-hidden="true" size={14} />
        <span title={state.page.hostname}>{state.page.hostname}</span>
        {state.page.disabled ? <span className="lc-popup__disabled-note">{copy.siteDisabled}</span> : null}
      </div>
      {state.page.title ? <h2 className="lc-popup__title" title={state.page.title}>{state.page.title}</h2> : null}
      <PageStats copy={copy} page={state.page} />
    </>
  );
}

function PageStats({ copy, page }: { copy: PopupCopy; page: PageStatus }) {
  const items = [
    { icon: PencilSimpleIcon, tone: "highlight", label: copy.statHighlights, value: page.highlightCount },
    { icon: ChatCircleIcon, tone: "note", label: copy.statNotes, value: page.noteCount },
    { icon: TagIcon, tone: "tag", label: copy.statTags, value: page.tagCount },
    { icon: RectangleDashedIcon, tone: "mask", label: copy.statMasks, value: page.maskCount ?? "—" },
  ];

  if (items.every(({ value }) => value === 0)) {
    return (
      <div className="lc-popup__empty">
        <span className="lc-popup__tile"><HighlighterIcon aria-hidden="true" size={18} /></span>
        <div>
          {copy.emptyPage}
          <p>{page.disabled ? copy.restoreHint : copy.emptyHint}</p>
        </div>
      </div>
    );
  }

  return (
    <ul aria-label={copy.currentPage} className="lc-popup__stats" data-disabled={page.disabled ? "true" : undefined}>
      {items.map((item) => (
        <li key={item.label}>
          <span className="lc-popup__stat-value" data-muted={item.value === 0 || item.value === "—"}>
            {item.value}
          </span>
          <span className="lc-popup__stat-label">
            <item.icon aria-hidden="true" className={`lc-popup__stat-icon lc-popup__stat-icon--${item.tone}`} size={15} weight="regular" />
            {item.label}
          </span>
        </li>
      ))}
    </ul>
  );
}

async function loadCurrentPageStatus(copy: PopupCopy): Promise<LoadState> {
  if (typeof chrome === "undefined" || !chrome.tabs?.query) {
    return { status: "unavailable", message: copy.scriptUnavailable };
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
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
