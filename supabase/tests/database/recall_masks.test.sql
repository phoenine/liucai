begin;
create extension if not exists pgtap with schema extensions;
select plan(1);

insert into auth.users (id) values ('10000000-0000-0000-0000-000000000001'),
  ('20000000-0000-0000-0000-000000000002');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}', true);

do $test$
declare
  account uuid := auth.uid();
  other_account uuid := '20000000-0000-0000-0000-000000000002';
  mask uuid := '30000000-0000-0000-0000-000000000003';
  duplicate uuid := '40000000-0000-0000-0000-000000000004';
  item jsonb := jsonb_build_object('entityType', 'recall_mask', 'entityId', mask, 'operation', 'upsert',
    'mutationId', gen_random_uuid(), 'payload', jsonb_build_object('id', mask, 'canonicalUrl', 'https://example.org/',
    'createdAt', now(), 'selector', '{"start":0,"end":2,"exact":"😀","prefix":"","suffix":"abc"}'::jsonb));
  second jsonb;
  result jsonb;
  pos bigint;
begin
  if has_function_privilege('anon','public.apply_recall_mask_batch(uuid,jsonb,bigint,integer)','execute')
    or has_table_privilege('authenticated','public.recall_masks','insert,update,delete') then
    raise exception 'Invalid grants';
  end if;
  begin
    perform public.apply_recall_mask_batch(other_account, '[]', 0, 100);
    raise exception 'Accepted mismatched account';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.apply_recall_mask_batch(account, jsonb_build_array(jsonb_set(item,'{payload,selector,end}','1')),0,1);
    raise exception 'Accepted incorrect UTF-16 length';
  exception when raise_exception then
    if sqlerrm <> 'Invalid mask content' then raise; end if;
  end;
  result := public.apply_recall_mask_batch(account, jsonb_build_array(item), 0, 100);
  pos := (result->>'nextCursor')::bigint;
  if result#>>'{changes,0,payload,selector,exact}' is distinct from '😀'
    or result#>>'{acknowledgedMutationIds,0}' is distinct from item->>'mutationId' then
    raise exception 'Missing mask or acknowledgment';
  end if;
  result := public.apply_recall_mask_batch(account, jsonb_build_array(item), pos, 100);
  if result->'changes' <> '[]'::jsonb then raise exception 'Replay changed immutable mask'; end if;
  second := jsonb_set(item || jsonb_build_object('entityId', duplicate, 'mutationId', gen_random_uuid()),
    '{payload,id}', to_jsonb(duplicate));
  result := public.apply_recall_mask_batch(account, jsonb_build_array(second), pos, 1);
  if result->>'hasMore' is distinct from 'true' or result#>>'{changes,0,operation}' is distinct from 'delete'
    or (select count(*) from public.recall_masks where deleted_at is null) <> 1 then
    raise exception 'Duplicate not merged';
  end if;
  result := public.apply_recall_mask_batch(account, '[]', (result->>'nextCursor')::bigint, 1);
  if result#>>'{changes,0,entityId}' is distinct from mask::text or result->>'hasMore' <> 'false' then
    raise exception 'Missing canonical mask on second page';
  end if;
  pos := (result->>'nextCursor')::bigint;
  result := public.apply_recall_mask_batch(account, jsonb_build_array(second ||
    jsonb_build_object('mutationId',gen_random_uuid(),'operation','delete','payload',jsonb_build_object('id',duplicate))), pos, 100);
  if result#>>'{changes,0,entityId}' is distinct from mask::text
    or exists (select from public.recall_masks where canonical_url is not null or selector is not null or deleted_at is null) then
    raise exception 'Delete via duplicate retained content';
  end if;
  result := public.apply_recall_mask_batch(account, jsonb_build_array(item), (result->>'nextCursor')::bigint, 100);
  if result#>>'{changes,0,operation}' is distinct from 'delete'
    or (result#>'{changes,0,payload}') - array['id','deletedAt'] <> '{}'::jsonb then
    raise exception 'Stale create resurrected a deleted mask';
  end if;
  if public.apply_sync_batch('[]',0,100)->'changes' <> '[]'::jsonb then raise exception 'Legacy feed polluted'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',other_account,'role','authenticated')::text,true);
  if exists (select from public.recall_masks) or public.apply_recall_mask_batch(other_account,'[]',0,100)->'changes' <> '[]'::jsonb then
    raise exception 'Cross-account read';
  end if;
  perform public.apply_recall_mask_batch(other_account,jsonb_build_array(item),0,100);
  if (select count(*) from public.recall_masks where deleted_at is null) <> 1 then raise exception 'Account ID collision'; end if;
end;
$test$;
select pass('Mask sync preserves account isolation, pagination, deletion and legacy compatibility');
select * from finish();
rollback;
