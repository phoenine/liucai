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
