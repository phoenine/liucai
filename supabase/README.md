# Liucai Supabase database

This directory contains the reproducible database contract for Liucai remote sync.
It contains no Supabase secret key, database password, access token, or user data.

## Optional local verification

The production service is the hosted Supabase project. A local Supabase stack is
not required to run the extension; it is only an optional isolated environment for
testing migrations and RLS. Docker must be running if you choose to use it.

```bash
npm run supabase:start
npm run supabase:reset
npm run supabase:test
npm run supabase:lint
npm run supabase:stop
```

The local stack is for development only and must not be exposed to external traffic.

## Choose an installation path

- **Empty Supabase project, manual installation** — run `migrations/20260909000000_create_sync_schema.sql` once. It includes page, highlight and recall mask sync.
- **Existing installation with the original page and highlight schema** — run only `migrations/20261215000000_sync_recall_masks.sql`. Never rerun the initial schema on an existing database.
- **Supabase CLI** — keep both files in migration order. The mask migration can run after the complete initial schema without resetting data or sequence values. Check the dry run before deployment, especially if the initial schema was installed manually.

Install the database changes before distributing clients with mask sync.

## Link and deploy

Authenticate using the Supabase CLI's browser login, then link this checkout to the
remote project. The link state is kept under the ignored `supabase/.temp/` folder.

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push --dry-run
npx supabase db push
```

Use the database password when the CLI requests it. Do not substitute a publishable
or secret API key for the database password. Never commit credentials to this folder.

## Security boundary

The authenticated `apply_recall_mask_batch` RPC has its own cursor and latest-state table.
It checks the expected account against `auth.uid()` and serializes batches per account.
The 1.1.0 library RPC and change feed never receive masks. Mask IDs are immutable.
An identical selector on the same canonical URL merges into the first active ID.
Tombstones retain no URL or text. A merged ID points to the original so an in-flight
delete can still reach it. The client keeps failed writes queued for retry.

- Authenticated clients can select only their own `pages`, `highlights`, `recall_masks`, and
  `sync_changes` rows through RLS.
- Clients cannot directly insert, update, or delete sync tables.
- Library mutations are accepted only through `apply_sync_batch`, which derives `user_id`
  from `auth.uid()` and ignores any user identifier supplied in a payload.
- Highlight delete mutations retain one minimal row per highlight in
  `highlight_tombstones`, append a durable delete event to `sync_changes`, and
  physically remove the business row from `highlights`.
- A stale upsert for a tombstoned highlight is acknowledged but converted into
  a fresh delete event, so an offline device cannot resurrect deleted content
  or retry the stale mutation forever.
- `sync_changes` keeps only the latest snapshot per user entity, and highlight
  deletion snapshots contain only `id` and `deletedAt`.
- `sync_mutations` retains a rolling 180-day idempotency window.
- Page deletion is explicitly unsupported while pages remain parent containers
  for highlights.
- Both RPCs use `security definer` with an empty search path and explicit schema
  qualification.
