-- Additive personal archive. Existing Cairn trips and local data are untouched.
begin;
create table if not exists public.personal_library (
 user_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('history','favorites','preferences')),
 id text not null check(length(id) between 1 and 150),
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 revision bigint not null default 1,
 deleted boolean not null default false,
 updated_at timestamptz not null default now(),
 primary key(user_id,kind,id)
);
alter table public.personal_library enable row level security;
create policy personal_library_read on public.personal_library for select to authenticated using(user_id=auth.uid());
revoke all on public.personal_library from anon,authenticated;
grant select on public.personal_library to authenticated;
create or replace function public.pathly_save_personal(p_kind text,p_id text,p_payload jsonb,p_revision bigint,p_deleted boolean default false)
returns public.personal_library language plpgsql security definer set search_path=public,pg_temp as $$
declare result public.personal_library;
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 if p_kind not in ('history','favorites','preferences') or p_revision<0 or p_revision is null
 or jsonb_typeof(p_payload)<>'object' or p_payload is null or octet_length(p_payload::text)>2500000 then
 raise exception 'INVALID_PERSONAL_RECORD'; end if;
 if p_revision=0 then
  insert into public.personal_library(user_id,kind,id,payload,deleted) values(auth.uid(),p_kind,p_id,p_payload,p_deleted)
  on conflict do nothing returning * into result;
 else
  update public.personal_library set payload=p_payload,deleted=p_deleted,revision=revision+1,updated_at=now()
  where user_id=auth.uid() and kind=p_kind and id=p_id and revision=p_revision returning * into result;
 end if;
 if result.user_id is null then raise exception 'REVISION_CONFLICT' using errcode='40001'; end if;
 return result;
end; $$;
revoke all on function public.pathly_save_personal(text,text,jsonb,bigint,boolean) from public,anon;
grant execute on function public.pathly_save_personal(text,text,jsonb,bigint,boolean) to authenticated;
commit;
