# Liucai

[简体中文](README.md) · [English](README.en.md)

Liucai is a Chrome extension for highlighting, annotating, and understanding web pages. It is local-first: core features such as highlighting, notes, and export work without an account. Signing in with Supabase adds cloud backup, cross-device sync, and AI understanding after a model service is configured.

> Liucai is currently a development preview and must be installed as an unpacked extension.

![Web highlighting and annotations](images/pic1_en.png)

## Features

- Three highlight colors: gold, mint, and coral
- Notes and tags for every highlight
- Hover previews for notes and tags
- Automatic highlight restoration after reopening a page
- Recall mode is on by default. Turn it off in the popup to reveal the original text and hide the mask button on both selection toolbars. Turning it back on restores saved masks.
- Separate toolbars for a new selection, an existing highlight, and a selection inside a highlight
- A sidebar for locating, editing, copying, and deleting highlights
- With recall mode on, select text on the page or inside a highlight and click Recall mask. Hover to preview or click to toggle the answer. After revealing it, click × in the upper right to delete the mask. Mask creation and deletion sync across devices signed in to the same account.
- Markdown export designed for Obsidian
- Streaming AI explanations and everyday examples for selected text after sign-in, with an option to add them to notes
- Settings for English or Chinese UI, the default highlight color, and model connections
- Per-site enable and disable controls
- Optional Supabase cloud backup and cross-device sync

![Highlight toolbar](images/pic2_en.png)

![Highlights sidebar](images/pic3_en.png)

## AI understanding

After signing in, select text in regular page content or inside an existing highlight and choose AI from the toolbar. Liucai streams a concise explanation grounded in the nearby context and supports basic Markdown emphasis. You can then request a familiar everyday analogy or add the explanation and example to a note.

![AI understanding](images/pic4_en.png)

AI requests run only after an explicit click. Selecting or hovering over text and opening a page never sends page content automatically. Liucai currently connects directly to either:

- LM Studio or another local service compatible with the OpenAI Responses API
- the official OpenAI service or a compatible HTTPS service

Configure the endpoint, model ID, and credentials in Settings, where you can test the connection first. Quick explanations and examples run without reasoning to favor responsiveness. **Thinking card** remains a disabled placeholder for a future feature.

## Settings

The popup header shows “六彩 Liucai” and the extension version. Below it, the popup displays the site, page title, and counts of highlights, notes, distinct tags, and masks. If all four counts are zero, it shows a selection tip. An unknown mask count appears as “—”. Recall mode applies across sites. The site switch bar near the bottom affects only the current site.

Open **Help & feedback** in the popup footer to see how to select text, edit highlights, select words inside highlights, and use recall masks. No sign-in is required. Use the back button to return to the popup. Only **Report an issue** opens the GitHub feedback form.

Open Settings from the button in the popup header to manage preferences across pages:

- interface language: follow the browser, Simplified Chinese, or English
- popup appearance: Warm Paper & Ink (default) or Crisp Daylight
- the default highlight color used when creating a note or tag
- LM Studio and OpenAI-compatible model connections

The language preference applies to the popup, Settings, page toolbars, note editor, and highlights sidebar, and popup appearance changes apply immediately.

## Local-first storage and sync

Highlights, notes, tags, and masks are always committed to the extension's IndexedDB first. Local features continue to work while signed out, offline, or when Supabase is temporarily unavailable.

The first sync after upgrading automatically uploads existing masks for the signed-in account. Guest masks remain local and are never imported at sign-in. Recall mode stays in the browser and reveal progress stays on the page. Identical selectors on the same URL merge. Overlapping masks at their original positions are retained. The earliest start wins, with longer masks taking priority at the same start.

After sign-in, synchronization runs automatically:

- after sign-in, background startup, or opening a regular web page
- after creating, editing, or deleting a highlight, or creating or deleting a mask
- every five minutes as a fallback check

Expand **Cloud sync** in the popup to sign in, check the account, view sync error details, or sign out. When signed in, use the refresh icon to sync now. Sync failure summaries remain visible when the account details are collapsed. A new computer signed in to the same account downloads the cloud data and restores it locally. Local changes that have not reached Supabase cannot be recovered if the local database is deleted.

Highlights, notes, pending mutations, and sync cursors for guests and each Supabase account are stored in separate IndexedDB databases. Signing out or switching accounts changes the active local database, so content data is never shared across accounts. A legacy database already bound to an account is copied automatically into that account's new database, while the original is retained as a recoverable backup. Interface preferences, per-site switches, and model connection settings remain browser-level settings.

## Installation

### Install from a GitHub Release

1. Download `liucai-extension-v<version>.zip` from the Releases page.
2. Extract the ZIP file.
3. Open `chrome://extensions/`.
4. Enable **Developer mode**.
5. Select **Load unpacked** and choose the extracted directory.

To upgrade, extract the new version and reload it from the extensions page. Normal extension upgrades do not delete saved data.

### Install from source

```bash
npm install
cp .env.example .env.local
npm run build
```

To use cloud sync, set the Supabase Project URL and publishable key in `.env.local`. Local highlighting and notes still work without them. After building, load `dist/` in Chrome. Never use a secret or service role key in the client.

## Development

```bash
npm test
npm run typecheck
npm run build
npm run package
```

- `npm run build` creates `dist/`
- `npm run package` creates `artifacts/liucai-extension-v<version>.zip`
- The ZIP root contains `manifest.json` directly and excludes source maps

The `src/` root contains only the background, content, popup, and options build entry points and their styles. Internal modules are grouped by responsibility:

- `content/`: page lifecycle, interactions, DOM, and content UI
- `storage/`: IndexedDB and the content/background storage protocol
- `sync/`: the Supabase client and synchronization protocol
- `ai/`: model requests, streaming responses, and AI notes
- `settings/`: model and site settings
- `shared/`: types, messages, preferences, and localization shared across entry points

## Current limitations

- Desktop Chrome and regular web page content only.
- PDF files, iframes, Shadow DOM, Google Docs, Lark Docs, Notion, and other complex pages are not guaranteed to work.
- Highlights may not be restored if the source page changes substantially.
- Cross-device changes are not pushed in real time; an idle device may take up to about five minutes to pull them.
- AI is available only to signed-in users and requires a model service that supports the OpenAI Responses API.
- Thinking cards are not implemented yet.
- Importing guest data into an account and automatic Obsidian sync are not implemented yet.

## Data and security

- Local records are stored in IndexedDB under the extension origin.
- Signing in automatically syncs existing and new masks to Supabase, including the canonical URL, selected text, offsets, surrounding context (up to 80 UTF-16 code units per side), ID and creation time. After deletion syncs, only identifiers, timestamps and sequence numbers needed for deletion and deduplication remain. Masks do not trigger AI requests.
- The Supabase session and model connection settings are stored in `chrome.storage.local` and are not written into the page DOM.
- The client contains only a Supabase publishable key.
- Cloud writes use an authenticated RPC, with Row Level Security isolating user data.
- When AI is used, Liucai sends the selected text and nearby context directly to the configured model service. It does not send the page title or URL.
- The OpenAI API key is stored locally in the current browser. Direct use from a browser extension risks exposing the key, so use a separate key with a spending limit.
