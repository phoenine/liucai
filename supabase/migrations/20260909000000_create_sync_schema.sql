-- Complete installation for an empty Supabase project. Existing deployments use incremental migrations.
create extension if not exists pgcrypto with schema extensions;

create sequence public.sync_sequence as bigint;

create table public.pages (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  canonical_url text not null,
  canonical_url_hash bytea generated always as (extensions.digest(canonical_url, 'sha256')) stored,
  original_url text not null,
  title text not null default '',
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  revision bigint not null,
  constraint pages_canonical_url_length check (char_length(canonical_url) between 1 and 8192),
  constraint pages_original_url_length check (char_length(original_url) between 1 and 8192),
  constraint pages_title_length check (char_length(title) <= 4096),
  constraint pages_revision_positive check (revision > 0),
  constraint pages_deleted_at_null check (deleted_at is null),
  constraint pages_user_canonical_unique unique (user_id, canonical_url_hash)
);

create table public.highlights (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  page_id uuid not null references public.pages (id),
  canonical_url text not null,
  text text not null,
  color text not null,
  note text not null default '',
  tags text[] not null default '{}'::text[],
  selector jsonb not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  revision bigint not null,
  constraint highlights_canonical_url_length check (char_length(canonical_url) between 1 and 8192),
  constraint highlights_text_length check (char_length(text) between 1 and 1048576),
  constraint highlights_note_length check (char_length(note) <= 1048576),
  constraint highlights_color_valid check (color in ('gold', 'mint', 'coral')),
  constraint highlights_tags_count check (cardinality(tags) <= 100),
  constraint highlights_selector_object check (jsonb_typeof(selector) = 'object'),
  constraint highlights_revision_positive check (revision > 0)
);

create table public.highlight_tombstones (
  user_id uuid not null references auth.users (id) on delete cascade,
  highlight_id uuid not null,
  deleted_at timestamptz not null,
  revision bigint not null,
  primary key (user_id, highlight_id),
  constraint highlight_tombstones_revision_positive check (revision > 0)
);

create table public.sync_mutations (
  user_id uuid not null references auth.users (id) on delete cascade,
  mutation_id uuid not null,
  sequence bigint not null,
  received_at timestamptz not null default now(),
  primary key (user_id, mutation_id)
);

create table public.sync_changes (
  sequence bigint primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  entity_type text not null,
  entity_id uuid not null,
  operation text not null,
  revision bigint not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  constraint sync_changes_entity_type_valid check (entity_type in ('page', 'highlight')),
  constraint sync_changes_operation_valid check (operation in ('upsert', 'delete')),
  constraint sync_changes_revision_matches_sequence check (revision = sequence)
);

create index pages_user_updated_idx on public.pages (user_id, updated_at);
create index highlights_user_updated_idx on public.highlights (user_id, updated_at);
create index highlight_tombstones_deleted_idx on public.highlight_tombstones (deleted_at);
create index sync_mutations_user_received_idx on public.sync_mutations (user_id, received_at);
create index sync_changes_user_sequence_idx on public.sync_changes (user_id, sequence);
create index sync_changes_entity_latest_idx
  on public.sync_changes (user_id, entity_type, entity_id, sequence desc);

alter table public.pages enable row level security;
alter table public.highlights enable row level security;
alter table public.highlight_tombstones enable row level security;
alter table public.sync_mutations enable row level security;
alter table public.sync_changes enable row level security;

create policy pages_select_own
  on public.pages
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy highlights_select_own
  on public.highlights
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy sync_changes_select_own
  on public.sync_changes
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

revoke all on table public.pages from anon, authenticated;
revoke all on table public.highlights from anon, authenticated;
revoke all on table public.highlight_tombstones from anon, authenticated;
revoke all on table public.sync_mutations from anon, authenticated;
revoke all on table public.sync_changes from anon, authenticated;
revoke all on sequence public.sync_sequence from anon, authenticated;

grant select on table public.pages to authenticated;
grant select on table public.highlights to authenticated;
grant select on table public.sync_changes to authenticated;

create or replace function public.prevent_deleted_highlight_resurrection()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted_at timestamptz;
begin
  if new.entity_type = 'highlight' and new.operation = 'upsert' then
    select deleted_at into v_deleted_at
    from public.highlight_tombstones
    where user_id = new.user_id and highlight_id = new.entity_id;

    if found then
      new.operation := 'delete';
      delete from public.highlights
      where user_id = new.user_id
        and id = new.entity_id
        and revision = new.revision;
    end if;
  end if;
  if new.entity_type = 'highlight' and new.operation = 'delete' then
    v_deleted_at := coalesce(
      v_deleted_at,
      (new.payload ->> 'deletedAt')::timestamptz,
      new.created_at
    );
    new.payload := jsonb_build_object(
      'id', new.entity_id,
      'deletedAt', v_deleted_at
    );
  end if;
  return new;
end;
$$;

revoke all on function public.prevent_deleted_highlight_resurrection() from public, anon, authenticated;

create trigger prevent_deleted_highlight_resurrection_before_change
before insert on public.sync_changes
for each row
execute function public.prevent_deleted_highlight_resurrection();

create or replace function public.record_deleted_highlight()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.entity_type = 'highlight' and new.operation = 'delete' then
    insert into public.highlight_tombstones (
      user_id,
      highlight_id,
      deleted_at,
      revision
    ) values (
      new.user_id,
      new.entity_id,
      (new.payload ->> 'deletedAt')::timestamptz,
      new.revision
    )
    on conflict (user_id, highlight_id) do update set
      revision = excluded.revision;

    delete from public.highlights
    where user_id = new.user_id
      and id = new.entity_id
      and deleted_at is not null
      and revision = new.revision;
  end if;
  return new;
end;
$$;

revoke all on function public.record_deleted_highlight() from public, anon, authenticated;

create trigger record_deleted_highlight_after_change
after insert on public.sync_changes
for each row
execute function public.record_deleted_highlight();

comment on table public.highlight_tombstones is
  'Minimal deletion metadata used to prevent stale clients from resurrecting highlights.';
comment on function public.prevent_deleted_highlight_resurrection() is
  'Turns a stale upsert for a deleted highlight into a fresh delete change.';
comment on function public.record_deleted_highlight() is
  'Records one durable tombstone per deleted highlight and removes its business row.';

create or replace function public.compact_sync_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.sync_changes
  where user_id = new.user_id
    and entity_type = new.entity_type
    and entity_id = new.entity_id
    and sequence < new.sequence;
  return new;
end;
$$;

revoke all on function public.compact_sync_changes() from public, anon, authenticated;

create trigger compact_sync_changes_after_change
after insert on public.sync_changes
for each row
execute function public.compact_sync_changes();

create or replace function public.prune_old_sync_mutations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.sync_mutations
  where user_id = new.user_id
    and received_at < new.received_at - interval '180 days';
  return new;
end;
$$;

revoke all on function public.prune_old_sync_mutations() from public, anon, authenticated;

create trigger prune_old_sync_mutations_after_insert
after insert on public.sync_mutations
for each row
execute function public.prune_old_sync_mutations();

comment on function public.compact_sync_changes() is
  'Keeps only the latest sync snapshot for each user entity.';
comment on function public.prune_old_sync_mutations() is
  'Retains a rolling 180-day mutation idempotency window per active user.';

create or replace function public.apply_sync_batch(
  p_mutations jsonb default '[]'::jsonb,
  p_after_sequence bigint default 0,
  p_batch_limit integer default 500
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_mutation jsonb;
  v_mutation_id uuid;
  v_entity_type text;
  v_entity_id uuid;
  v_operation text;
  v_payload jsonb;
  v_revision bigint;
  v_now timestamptz;
  v_created_at timestamptz;
  v_page public.pages%rowtype;
  v_highlight public.highlights%rowtype;
  v_page_id uuid;
  v_tags text[];
  v_change_payload jsonb;
  v_acknowledged jsonb := '[]'::jsonb;
  v_changes jsonb;
  v_next_cursor bigint;
  v_has_more boolean;
begin
  if v_user_id is null then
    raise exception using errcode = '42501', message = 'Authentication required';
  end if;
  if jsonb_typeof(p_mutations) <> 'array' then
    raise exception using errcode = '22023', message = 'mutations must be a JSON array';
  end if;
  if jsonb_array_length(p_mutations) > 100 then
    raise exception using errcode = '22023', message = 'mutation batch exceeds 100 items';
  end if;
  if p_after_sequence < 0 then
    raise exception using errcode = '22023', message = 'after_sequence must be non-negative';
  end if;
  if p_batch_limit < 1 or p_batch_limit > 1000 then
    raise exception using errcode = '22023', message = 'batch_limit must be between 1 and 1000';
  end if;

  for v_mutation in
    select item from jsonb_array_elements(p_mutations) as mutations(item)
  loop
    if jsonb_typeof(v_mutation) <> 'object' then
      raise exception using errcode = '22023', message = 'each mutation must be a JSON object';
    end if;

    begin
      v_mutation_id := nullif(v_mutation ->> 'mutationId', '')::uuid;
      v_entity_id := nullif(v_mutation ->> 'entityId', '')::uuid;
    exception when invalid_text_representation then
      raise exception using errcode = '22023', message = 'mutationId and entityId must be UUIDs';
    end;
    if v_mutation_id is null or v_entity_id is null then
      raise exception using errcode = '22023', message = 'mutationId and entityId are required';
    end if;

    v_entity_type := v_mutation ->> 'entityType';
    v_operation := v_mutation ->> 'operation';
    v_payload := v_mutation -> 'payload';
    if v_entity_type not in ('page', 'highlight') then
      raise exception using errcode = '22023', message = 'unsupported entityType';
    end if;
    if v_operation not in ('upsert', 'delete') then
      raise exception using errcode = '22023', message = 'unsupported operation';
    end if;
    if jsonb_typeof(v_payload) <> 'object' then
      raise exception using errcode = '22023', message = 'payload must be a JSON object';
    end if;
    if v_payload ? 'id' and nullif(v_payload ->> 'id', '')::uuid <> v_entity_id then
      raise exception using errcode = '22023', message = 'payload id must match entityId';
    end if;

    if exists (
      select 1
      from public.sync_mutations
      where user_id = v_user_id and mutation_id = v_mutation_id
    ) then
      v_acknowledged := v_acknowledged || jsonb_build_array(v_mutation_id::text);
      continue;
    end if;

    v_now := clock_timestamp();
    v_revision := nextval('public.sync_sequence');

    begin
      v_created_at := coalesce(nullif(v_payload ->> 'createdAt', '')::timestamptz, v_now);
    exception when invalid_datetime_format then
      raise exception using errcode = '22023', message = 'createdAt must be an ISO timestamp';
    end;

    if v_entity_type = 'page' then
      if coalesce(v_payload ->> 'canonicalUrl', '') = '' then
        raise exception using errcode = '22023', message = 'page canonicalUrl is required';
      end if;
      if coalesce(v_payload ->> 'originalUrl', '') = '' then
        raise exception using errcode = '22023', message = 'page originalUrl is required';
      end if;
      if exists (
        select 1 from public.pages where id = v_entity_id and user_id <> v_user_id
      ) then
        raise exception using errcode = '23505', message = 'entity id is unavailable';
      end if;

      insert into public.pages (
        id,
        user_id,
        canonical_url,
        original_url,
        title,
        created_at,
        updated_at,
        deleted_at,
        revision
      ) values (
        v_entity_id,
        v_user_id,
        v_payload ->> 'canonicalUrl',
        v_payload ->> 'originalUrl',
        coalesce(v_payload ->> 'title', ''),
        v_created_at,
        v_now,
        case when v_operation = 'delete' then v_now else null end,
        v_revision
      )
      on conflict on constraint pages_user_canonical_unique do update set
        original_url = excluded.original_url,
        title = excluded.title,
        updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at,
        revision = excluded.revision
      returning * into v_page;

      v_entity_id := v_page.id;
      v_change_payload := jsonb_build_object(
        'id', v_page.id,
        'canonicalUrl', v_page.canonical_url,
        'originalUrl', v_page.original_url,
        'title', v_page.title,
        'createdAt', v_page.created_at,
        'updatedAt', v_page.updated_at,
        'deletedAt', v_page.deleted_at,
        'revision', v_page.revision
      );
    else
      if coalesce(v_payload ->> 'canonicalUrl', '') = '' then
        raise exception using errcode = '22023', message = 'highlight canonicalUrl is required';
      end if;
      select id into v_page_id
      from public.pages
      where user_id = v_user_id
        and canonical_url_hash = extensions.digest(v_payload ->> 'canonicalUrl', 'sha256')
        and canonical_url = v_payload ->> 'canonicalUrl'
        and deleted_at is null;
      if v_page_id is null then
        raise exception using errcode = '23503', message = 'highlight page does not exist';
      end if;
      if coalesce(v_payload ->> 'text', '') = '' then
        raise exception using errcode = '22023', message = 'highlight text is required';
      end if;
      if coalesce(v_payload ->> 'color', '') not in ('gold', 'mint', 'coral') then
        raise exception using errcode = '22023', message = 'highlight color is invalid';
      end if;
      if jsonb_typeof(v_payload -> 'selector') <> 'object' then
        raise exception using errcode = '22023', message = 'highlight selector must be an object';
      end if;
      if jsonb_typeof(coalesce(v_payload -> 'tags', '[]'::jsonb)) <> 'array' then
        raise exception using errcode = '22023', message = 'highlight tags must be an array';
      end if;
      select coalesce(array_agg(tag), '{}'::text[]) into v_tags
      from jsonb_array_elements_text(coalesce(v_payload -> 'tags', '[]'::jsonb)) as tags(tag);
      if cardinality(v_tags) > 100 then
        raise exception using errcode = '22023', message = 'highlight tags exceed 100 items';
      end if;

      insert into public.highlights (
        id,
        user_id,
        page_id,
        canonical_url,
        text,
        color,
        note,
        tags,
        selector,
        created_at,
        updated_at,
        deleted_at,
        revision
      ) values (
        v_entity_id,
        v_user_id,
        v_page_id,
        v_payload ->> 'canonicalUrl',
        v_payload ->> 'text',
        v_payload ->> 'color',
        coalesce(v_payload ->> 'note', ''),
        v_tags,
        v_payload -> 'selector',
        v_created_at,
        v_now,
        case when v_operation = 'delete' then v_now else null end,
        v_revision
      )
      on conflict (id) do update set
        page_id = excluded.page_id,
        canonical_url = excluded.canonical_url,
        text = excluded.text,
        color = excluded.color,
        note = excluded.note,
        tags = excluded.tags,
        selector = excluded.selector,
        updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at,
        revision = excluded.revision
      where public.highlights.user_id = v_user_id
      returning * into v_highlight;

      if v_highlight.id is null then
        raise exception using errcode = '23505', message = 'entity id is unavailable';
      end if;
      v_change_payload := jsonb_build_object(
        'id', v_highlight.id,
        'pageId', v_highlight.page_id,
        'canonicalUrl', v_highlight.canonical_url,
        'text', v_highlight.text,
        'color', v_highlight.color,
        'note', v_highlight.note,
        'tags', to_jsonb(v_highlight.tags),
        'selector', v_highlight.selector,
        'createdAt', v_highlight.created_at,
        'updatedAt', v_highlight.updated_at,
        'deletedAt', v_highlight.deleted_at,
        'revision', v_highlight.revision
      );
    end if;

    insert into public.sync_changes (
      sequence,
      user_id,
      entity_type,
      entity_id,
      operation,
      revision,
      payload,
      created_at
    ) values (
      v_revision,
      v_user_id,
      v_entity_type,
      v_entity_id,
      v_operation,
      v_revision,
      v_change_payload,
      v_now
    );

    insert into public.sync_mutations (user_id, mutation_id, sequence, received_at)
    values (v_user_id, v_mutation_id, v_revision, v_now);
    v_acknowledged := v_acknowledged || jsonb_build_array(v_mutation_id::text);
  end loop;

  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'sequence', changes.sequence,
          'entityType', changes.entity_type,
          'entityId', changes.entity_id,
          'operation', changes.operation,
          'revision', changes.revision,
          'payload', changes.payload
        ) order by changes.sequence
      ),
      '[]'::jsonb
    ),
    coalesce(max(changes.sequence), p_after_sequence)
  into v_changes, v_next_cursor
  from (
    select *
    from public.sync_changes
    where user_id = v_user_id and sequence > p_after_sequence
    order by sequence
    limit p_batch_limit
  ) as changes;

  select exists (
    select 1
    from public.sync_changes
    where user_id = v_user_id and sequence > v_next_cursor
  ) into v_has_more;

  return jsonb_build_object(
    'acknowledgedMutationIds', v_acknowledged,
    'changes', v_changes,
    'nextCursor', v_next_cursor,
    'hasMore', v_has_more
  );
end;
$$;

revoke all on function public.apply_sync_batch(jsonb, bigint, integer) from public, anon;
grant execute on function public.apply_sync_batch(jsonb, bigint, integer) to authenticated;

comment on function public.apply_sync_batch(jsonb, bigint, integer) is
  'Idempotently applies a local mutation batch and returns ordered changes after a client cursor.';

-- Standalone copy of 20261215000000_sync_recall_masks.sql for fresh installations.
-- Keep the mask feed separate: 1.1.0 rejects unknown entities in apply_sync_batch.
create sequence if not exists public.recall_mask_sequence as bigint;

create table if not exists public.recall_masks (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  canonical_url text,
  selector jsonb,
  created_at timestamptz,
  deleted_at timestamptz,
  merged_into uuid,
  sequence bigint not null default nextval('public.recall_mask_sequence'),
  primary key (user_id, id),
  unique (user_id, sequence),
  check (
    (deleted_at is null and canonical_url is not null and selector is not null
      and created_at is not null and merged_into is null)
    or (deleted_at is not null and canonical_url is null and selector is null and created_at is null)
  )
);

create index if not exists recall_masks_page on public.recall_masks
  (user_id, (extensions.digest(canonical_url, 'sha256'))) where deleted_at is null;

alter table public.recall_masks enable row level security;
do $policy$
begin
  if not exists (
    select from pg_catalog.pg_policies where schemaname = 'public'
      and tablename = 'recall_masks' and policyname = 'recall_masks_select_own'
  ) then
    create policy recall_masks_select_own on public.recall_masks for select to authenticated
      using (user_id = (select auth.uid()));
  end if;
end;
$policy$;
revoke all on public.recall_masks from public, anon, authenticated;
revoke all on sequence public.recall_mask_sequence from public, anon, authenticated;
grant select on public.recall_masks to authenticated;

create or replace function public.apply_recall_mask_batch(
  p_expected_user_id uuid, p_mutations jsonb, p_after_sequence bigint, p_batch_limit integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  mutation jsonb;
  mask_id uuid;
  target_id uuid;
  body jsonb;
  anchor jsonb;
  page_url text;
  acknowledged uuid[] := '{}';
  changes jsonb;
  next_cursor bigint;
begin
  if owner_id is null or owner_id is distinct from p_expected_user_id then
    raise exception 'Invalid mask sync account' using errcode = '42501';
  end if;
  if jsonb_typeof(p_mutations) is distinct from 'array' or jsonb_array_length(p_mutations) > 100
    or p_after_sequence is null or p_after_sequence < 0
    or p_batch_limit is null or p_batch_limit not between 1 and 500 then
    raise exception 'Invalid mask batch';
  end if;

  -- Serialize allocation and reads per account so a later commit cannot skip a lower sequence.
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 1));
  for mutation in select jsonb_array_elements(p_mutations) loop
    mask_id := (mutation->>'entityId')::uuid;
    body := mutation->'payload';
    if mutation->>'entityType' is distinct from 'recall_mask' or mask_id is null
      or mutation->>'mutationId' is null or body->>'id' is distinct from mask_id::text then
      raise exception 'Invalid mask mutation';
    end if;
    acknowledged := array_append(acknowledged, (mutation->>'mutationId')::uuid);

    if mutation->>'operation' = 'delete' then
      -- A client can delete the duplicate before it learns of the merge.
      select coalesce(merged_into, id) into target_id from public.recall_masks
        where user_id = owner_id and id = mask_id;
      insert into public.recall_masks as existing (user_id, id, deleted_at)
        values (owner_id, coalesce(target_id, mask_id), now())
        on conflict (user_id, id) do update set canonical_url = null, selector = null,
          created_at = null, deleted_at = excluded.deleted_at, sequence = excluded.sequence
        where existing.deleted_at is null;
    elsif mutation->>'operation' = 'upsert' then
      -- Creates are immutable. Re-emit a tombstone to repair a stale device even past its cursor.
      if exists (select from public.recall_masks where user_id = owner_id and id = mask_id) then
        update public.recall_masks set sequence = nextval('public.recall_mask_sequence')
          where user_id = owner_id and id = mask_id and deleted_at is not null;
        continue;
      end if;

      anchor := body->'selector';
      page_url := body->>'canonicalUrl';
      if (jsonb_typeof(body->'canonicalUrl') = 'string' and page_url ~ '^(https?://[^/[:space:]]+|file://)'
        and char_length(page_url) <= 8192 and jsonb_typeof(body->'createdAt') = 'string'
        and isfinite((body->>'createdAt')::timestamptz)
        and jsonb_typeof(anchor) = 'object'
        and anchor - array['exact','prefix','suffix','start','end'] = '{}'::jsonb
        and jsonb_typeof(anchor->'exact') = 'string' and char_length(anchor->>'exact') between 1 and 1048576
        and (anchor->>'exact') !~ '^[[:space:]]|[[:space:]]$'
        and jsonb_typeof(anchor->'prefix') = 'string' and jsonb_typeof(anchor->'suffix') = 'string'
        and jsonb_typeof(anchor->'start') = 'number' and jsonb_typeof(anchor->'end') = 'number'
        and (anchor->>'start') ~ '^[0-9]+$' and (anchor->>'end') ~ '^[0-9]+$'
        and (anchor->>'end')::bigint <= 9007199254740991
        -- JavaScript offsets and context lengths count UTF-16 code units.
        and char_length(regexp_replace(anchor->>'prefix', '[^\u0001-\uFFFF]', 'xx', 'g')) <= 80
        and char_length(regexp_replace(anchor->>'suffix', '[^\u0001-\uFFFF]', 'xx', 'g')) <= 80
        and (anchor->>'end')::bigint - (anchor->>'start')::bigint =
          char_length(regexp_replace(anchor->>'exact', '[^\u0001-\uFFFF]', 'xx', 'g'))) is not true then
        raise exception 'Invalid mask content';
      end if;

      select id into target_id from public.recall_masks where user_id = owner_id and deleted_at is null
        and extensions.digest(canonical_url, 'sha256') = extensions.digest(page_url, 'sha256')
        and canonical_url = page_url and selector = anchor;
      if found then
        insert into public.recall_masks (user_id, id, deleted_at, merged_into)
          values (owner_id, mask_id, now(), target_id);
        update public.recall_masks set sequence = nextval('public.recall_mask_sequence')
          where user_id = owner_id and id = target_id;
      else
        insert into public.recall_masks (user_id, id, canonical_url, selector, created_at)
          values (owner_id, mask_id, page_url, anchor, (body->>'createdAt')::timestamptz);
      end if;
    else
      raise exception 'Invalid mask operation';
    end if;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object(
    'sequence', m.sequence, 'entityType', 'recall_mask', 'entityId', m.id,
    'operation', case when m.deleted_at is null then 'upsert' else 'delete' end,
    'payload', case when m.deleted_at is null then jsonb_build_object(
      'id', m.id, 'canonicalUrl', m.canonical_url, 'selector', m.selector, 'createdAt', m.created_at)
      else jsonb_build_object('id', m.id, 'deletedAt', m.deleted_at) end
  ) order by m.sequence), '[]'::jsonb), coalesce(max(m.sequence), p_after_sequence)
  into changes, next_cursor from (
    select * from public.recall_masks where user_id = owner_id and sequence > p_after_sequence
    order by sequence limit p_batch_limit
  ) m;
  return jsonb_build_object('acknowledgedMutationIds', acknowledged, 'changes', changes,
    'nextCursor', next_cursor, 'hasMore', exists (
      select from public.recall_masks where user_id = owner_id and sequence > next_cursor));
end;
$$;

revoke all on function public.apply_recall_mask_batch(uuid, jsonb, bigint, integer) from public, anon;
grant execute on function public.apply_recall_mask_batch(uuid, jsonb, bigint, integer) to authenticated;
