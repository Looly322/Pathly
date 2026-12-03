-- Pathly adapter: atomic snapshots preserve the existing multi-day planner.
-- Cairn remains the authority for trips, membership and invitations.
begin;
create table public.trip_documents (
 trip_id uuid primary key references public.trips(id) on delete cascade,
 revision integer not null default 1,
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 updated_by uuid not null references auth.users(id),
 updated_at timestamptz not null default now()
);
create table public.trip_signals (
 trip_id uuid primary key references public.trips(id) on delete cascade,
 revision integer not null,
 updated_at timestamptz not null default now()
);
alter table public.trip_signals enable row level security;
create policy signals_read on public.trip_signals for select to authenticated using(public.is_trip_member(trip_id,auth.uid()));
revoke all on public.trip_signals from anon,authenticated;
grant select on public.trip_signals to authenticated;
create table public.trip_revisions (
 trip_id uuid not null references public.trips(id) on delete cascade,
 revision integer not null,
 snapshot jsonb not null,
 updated_by uuid not null references auth.users(id),
 updated_at timestamptz not null default now(),
 primary key(trip_id, revision)
);
alter table public.trip_documents enable row level security;
alter table public.trip_revisions enable row level security;
create policy documents_read on public.trip_documents for select to authenticated using(public.is_trip_member(trip_id,auth.uid()));
create policy revisions_read on public.trip_revisions for select to authenticated using(public.is_trip_member(trip_id,auth.uid()));
revoke all on public.trip_documents,public.trip_revisions from anon,authenticated;
grant select on public.trip_documents,public.trip_revisions to authenticated;

create function public.pathly_check_snapshot(s jsonb) returns void language plpgsql set search_path=public as $$
begin
 if s is null or jsonb_typeof(s)<>'object' or jsonb_typeof(s->'plan'->'days') is distinct from 'array' or jsonb_typeof(s->'settings') is distinct from 'object' or jsonb_typeof(s->'destination') is distinct from 'object' or jsonb_typeof(s->'places') is distinct from 'array' or pg_column_size(s)>4000000 then raise exception 'INVALID_SNAPSHOT';end if;
 if jsonb_array_length(s->'plan'->'days') not between 1 and 14 then raise exception 'INVALID_SNAPSHOT';end if;
end;$$;
create function public.pathly_create_trip(p_name text,p_snapshot jsonb) returns public.trip_documents
language plpgsql security definer set search_path=public,auth as $$
declare t public.trips; d public.trip_documents;
begin
 if auth.uid() is null then raise exception 'Not authenticated';end if;
 perform public.pathly_check_snapshot(p_snapshot);
 t:=public.create_trip(left(p_name,160),null,(p_snapshot->'settings'->>'date')::date,null);
 insert into public.trip_documents(trip_id,snapshot,updated_by) values(t.id,p_snapshot,auth.uid()) returning * into d;
 insert into public.trip_revisions(trip_id,revision,snapshot,updated_by) values(t.id,1,p_snapshot,auth.uid());
 insert into public.trip_signals(trip_id,revision) values(d.trip_id,d.revision)
 on conflict(trip_id) do update set revision=excluded.revision,updated_at=now();
 return d;
end;$$;
create function public.pathly_save_trip(p_trip_id uuid,p_expected_revision integer,p_snapshot jsonb) returns public.trip_documents
language plpgsql security definer set search_path=public,auth as $$
declare d public.trip_documents; r text;
begin
 -- Lock membership until commit: a concurrent revocation cannot race a write.
 select role into r from public.trip_members where trip_id=p_trip_id and user_id=auth.uid() for share;
 if r is null or r not in ('owner','editor') then raise exception 'EDIT_FORBIDDEN' using errcode='42501';end if;
 perform public.pathly_check_snapshot(p_snapshot);
 select * into d from public.trip_documents where trip_id=p_trip_id for update;
 if not found then raise exception 'TRIP_NOT_FOUND';end if;
 if p_expected_revision is null or d.revision<>p_expected_revision then raise exception 'REVISION_CONFLICT' using errcode='40001';end if;
 update public.trip_documents set snapshot=p_snapshot,revision=revision+1,updated_by=auth.uid(),updated_at=now() where trip_id=p_trip_id returning * into d;
 insert into public.trip_revisions(trip_id,revision,snapshot,updated_by) values(d.trip_id,d.revision,d.snapshot,auth.uid());
 insert into public.trip_signals(trip_id,revision) values(d.trip_id,d.revision)
 on conflict(trip_id) do update set revision=excluded.revision,updated_at=now();
 return d;
end;$$;
create function public.pathly_member_role(p_trip_id uuid,p_user_id uuid,p_role text) returns void
language plpgsql security definer set search_path=public,auth as $$
begin
 if p_role not in ('editor','viewer') or p_role is null then raise exception 'INVALID_ROLE';end if;
 if not exists(select 1 from public.trips where id=p_trip_id and owner_id=auth.uid() and owner_id<>p_user_id) then raise exception 'OWNER_REQUIRED' using errcode='42501';end if;
 update public.trip_members set role=p_role where trip_id=p_trip_id and user_id=p_user_id and role<>'owner';
end;$$;
revoke execute on function public.pathly_check_snapshot(jsonb) from public,anon,authenticated;
revoke execute on function public.pathly_create_trip(text,jsonb),public.pathly_save_trip(uuid,integer,jsonb),public.pathly_member_role(uuid,uuid,text) from public,anon;
grant execute on function public.pathly_create_trip(text,jsonb),public.pathly_save_trip(uuid,integer,jsonb),public.pathly_member_role(uuid,uuid,text) to authenticated;
alter publication supabase_realtime add table public.trip_signals, public.trip_members, public.trips;
commit;
