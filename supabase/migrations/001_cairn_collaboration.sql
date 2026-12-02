-- Cairn MIT, Thomas Kleinert, commit c464fb493048fbab71f4473ea5a943cb876584d4
-- Complete trip membership / invite subsystem. See third_party/Cairn-MIT.txt.
-- Fresh Supabase project only; transaction prevents partial permission deployment.
begin;
create table public.trips (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  description text,
  -- Free-form trip-wide scratchpad, distinct from `description` (a short
  -- subtitle shown in the trip list). This is where door codes, booking refs
  -- and arrival times land, which is why it is scrubbed from get_shared_trip.
  notes       text,
  start_date  date,
  end_date    date,
  share_token uuid unique default gen_random_uuid(),
  cover_image_url text,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint trips_dates_ordered check (start_date is null or end_date is null or end_date >= start_date)
);

create table public.trip_members (
  id        uuid primary key default gen_random_uuid(),
  trip_id   uuid not null references public.trips(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  role      text not null default 'editor' check (role in ('owner','editor','viewer')),
  joined_at timestamptz not null default now(),
  unique (trip_id, user_id)
);


create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger trips_updated_at before update on public.trips
  for each row execute function public.set_updated_at();


create or replace function public.add_trip_owner_as_member()
returns trigger language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.trip_members (trip_id, user_id, role)
  values (new.id, new.owner_id, 'owner');
  return new;
end;
$$;

create trigger trip_created after insert on public.trips
  for each row execute function public.add_trip_owner_as_member();


create or replace function public.auth_uid()
returns uuid language sql security definer stable
set search_path = extensions, public, auth
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::json->>'sub'
  )::uuid
$$;

grant execute on function public.auth_uid() to anon, authenticated;

create or replace function public.is_trip_member(trip uuid, usr uuid)
returns boolean language sql security definer stable
set search_path = public
as $$
  select exists (
    select 1 from public.trip_members
    where trip_id = trip and user_id = usr
  );
$$;

-- Writes require owner or editor; viewers are genuinely read-only.
create or replace function public.is_trip_editor(trip uuid, usr uuid)
returns boolean language sql security definer stable
set search_path = public
as $$
  select exists (
    select 1 from public.trip_members
    where trip_id = trip and user_id = usr and role in ('owner', 'editor')
  );
$$;


create or replace function public.create_trip(
  p_name        text,
  p_description text default null,
  p_start_date  date default null,
  p_end_date    date default null
)
returns public.trips
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid  uuid;
  v_trip public.trips;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  insert into public.trips (name, description, start_date, end_date, owner_id)
  values (p_name, p_description, p_start_date, p_end_date, v_uid)
  returning * into v_trip;
  return v_trip;
end;
$$;

grant execute on function public.create_trip(text, text, date, date) to authenticated;


alter table public.trips enable row level security;
alter table public.trip_members enable row level security;

create policy "trip_select" on public.trips for select
  using (
    owner_id = public.auth_uid()
    or public.is_trip_member(id, public.auth_uid())
  );

create policy "trip_insert" on public.trips for insert
  with check (owner_id = public.auth_uid());

create policy "trip_update" on public.trips for update
  using (public.is_trip_editor(id, public.auth_uid()))
  with check (public.is_trip_editor(id, public.auth_uid()));

-- Editors may change trip *content* only. owner_id and share_token sit outside
-- this column grant, so a PATCH touching them is rejected outright — without
-- this, an editor could seize ownership by writing owner_id. (updated_at is
-- written by a trigger, which column grants don't constrain.)
revoke update on table public.trips from anon, authenticated;
grant update (name, description, notes, start_date, end_date, cover_image_url)
  on public.trips to authenticated;

-- share_token is likewise excluded from SELECT: it's a bearer credential for
-- the public /shared view, and a viewer-role member must not be able to lift
-- it and publish a trip the owner never shared. The owner reads/rotates it via
-- the RPCs below. Client-side selects must therefore name their columns —
-- select('*') on trips fails with a column permission error by design.
revoke select on table public.trips from anon, authenticated;
grant select (id, name, description, notes, start_date, end_date, cover_image_url,
              owner_id, created_at, updated_at)
  on public.trips to authenticated;


create policy "trip_delete" on public.trips for delete
  using (owner_id = public.auth_uid());

-- trip_members
create policy "tm_select" on public.trip_members for select
  using (public.is_trip_member(trip_id, public.auth_uid()));

create policy "tm_insert" on public.trip_members for insert
  with check (
    exists (
      select 1 from public.trips t
      where t.id = trip_id and t.owner_id = public.auth_uid()
    )
  );

create policy "tm_delete" on public.trip_members for delete
  using (
    user_id = public.auth_uid()
    or exists (
      select 1 from public.trips t
      where t.id = trip_id and t.owner_id = public.auth_uid()
    )
  );


create or replace function public.get_trip_members(p_trip_id uuid)
returns table (
  id        uuid,
  trip_id   uuid,
  user_id   uuid,
  role      text,
  joined_at timestamptz,
  email     text
)
language sql security definer stable
set search_path = public, auth
as $$
  select
    tm.id,
    tm.trip_id,
    tm.user_id,
    tm.role,
    tm.joined_at,
    u.email
  from public.trip_members tm
  join auth.users u on u.id = tm.user_id
  where tm.trip_id = p_trip_id
    and public.is_trip_member(p_trip_id, auth.uid())
  order by
    case tm.role when 'owner' then 0 else 1 end,
    tm.joined_at
$$;

grant execute on function public.get_trip_members(uuid) to authenticated;

-- Remove a collaborator (owner only, cannot remove owner)
create or replace function public.remove_collaborator(
  p_trip_id uuid,
  p_user_id uuid
)
returns void
language plpgsql security definer
set search_path = public, auth
as $$
declare
  v_uid uuid;
begin
  v_uid := auth.uid();
  if v_uid is null then raise exception 'Not authenticated'; end if;

  if not exists (
    select 1 from public.trips where id = p_trip_id and owner_id = v_uid
  ) then
    raise exception 'Only the trip owner can remove collaborators';
  end if;

  if exists (select 1 from public.trips where id = p_trip_id and owner_id = p_user_id) then
    raise exception 'Cannot remove the trip owner';
  end if;

  delete from public.trip_members where trip_id = p_trip_id and user_id = p_user_id;
end;
$$;

grant execute on function public.remove_collaborator(uuid, uuid) to authenticated;

-- ============================================================
-- TRIP INVITES — pending memberships via a copyable link
-- ------------------------------------------------------------
-- Every invite is a token link, whether or not the email already has an
-- account: the owner shares the link, and whoever opens it and signs in
-- redeems the token (acceptance is by token; email is just a label of who it
-- was meant for). Uniform tokens keep two problems out: the RPC's response
-- can't be used to probe which emails have accounts on the instance, and
-- nobody is ever added to a trip without opening the link themselves.
-- ============================================================

create table public.trip_invites (
  id          uuid primary key default gen_random_uuid(),
  trip_id     uuid not null references public.trips(id) on delete cascade,
  email       text,
  role        text not null default 'editor' check (role in ('editor', 'viewer')),
  token       uuid not null unique default gen_random_uuid(),
  invited_by  uuid not null references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null,
  expires_at  timestamptz not null default (now() + interval '30 days')
);
create index trip_invites_trip_id_idx on public.trip_invites(trip_id);

alter table public.trip_invites enable row level security;

-- Tokens are bearer credentials: only the owner (who hands the link out) may
-- read them — a viewer-role member must not be able to lift a pending editor
-- token and pass it to an outsider. All writes go through the SECURITY
-- DEFINER RPCs below; the accept screen's token lookup is its own RPC.
create policy "trip_invites_select" on public.trip_invites for select
  using (
    exists (select 1 from public.trips t
      where t.id = trip_id and t.owner_id = public.auth_uid())
  );

-- Create an invite: always a pending token link (reusing an open one for the
-- same email if present), never an immediate membership — see block comment.
create or replace function public.create_trip_invite(
  p_trip_id uuid,
  p_email   text,
  p_role    text default 'editor'
)
returns jsonb
language plpgsql security definer
set search_path = public, auth
as $$
declare
  v_uid    uuid;
  v_token  uuid;
begin
  v_uid := auth.uid();
  if v_uid is null then raise exception 'Not authenticated'; end if;
  if p_role not in ('editor', 'viewer') then
    raise exception 'Role must be editor or viewer';
  end if;
  if not exists (
    select 1 from public.trips t where t.id = p_trip_id and t.owner_id = v_uid
  ) then
    raise exception 'Only the trip owner can invite collaborators';
  end if;

  select token into v_token
  from public.trip_invites
  where trip_id = p_trip_id and lower(email) = lower(p_email)
    and accepted_at is null and expires_at > now()
  limit 1;

  if v_token is null then
    insert into public.trip_invites (trip_id, email, role, invited_by)
    values (p_trip_id, p_email, p_role, v_uid)
    returning token into v_token;
  else
    update public.trip_invites set role = p_role where token = v_token;
  end if;

  return jsonb_build_object('status', 'invited', 'email', p_email, 'role', p_role, 'token', v_token);
end;
$$;

grant execute on function public.create_trip_invite(uuid, text, text) to authenticated;

-- Public token lookup for the accept screen (name/role/inviter, no row
-- access). Only live invites answer: an expired or already-redeemed token
-- must not keep leaking the trip name and inviter email to whoever replays
-- the old link.
create or replace function public.get_trip_invite(p_token uuid)
returns table (
  trip_id       uuid,
  trip_name     text,
  role          text,
  inviter_email text,
  accepted      boolean
)
language sql security definer stable
set search_path = public, auth
as $$
  select i.trip_id, t.name, i.role, u.email, (i.accepted_at is not null)
  from public.trip_invites i
  join public.trips t on t.id = i.trip_id
  join auth.users u on u.id = i.invited_by
  where i.token = p_token
    and i.accepted_at is null
    and i.expires_at > now();
$$;

grant execute on function public.get_trip_invite(uuid) to anon, authenticated;

-- Redeem an invite for the signed-in user; idempotent if already a member.
create or replace function public.accept_trip_invite(p_token uuid)
returns uuid
language plpgsql security definer
set search_path = public, auth
as $$
declare
  v_uid uuid;
  v_inv public.trip_invites;
begin
  v_uid := auth.uid();
  if v_uid is null then raise exception 'Not authenticated'; end if;

  select * into v_inv from public.trip_invites where token = p_token for update;
  if not found then raise exception 'Invite not found'; end if;

  if exists (
    select 1 from public.trip_members where trip_id = v_inv.trip_id and user_id = v_uid
  ) then
    return v_inv.trip_id;
  end if;

  if v_inv.accepted_at is not null then
    raise exception 'This invite has already been used';
  end if;

  if v_inv.expires_at < now() then
    raise exception 'This invite has expired';
  end if;

  insert into public.trip_members (trip_id, user_id, role)
  values (v_inv.trip_id, v_uid, v_inv.role)
  on conflict (trip_id, user_id) do nothing;

  update public.trip_invites
    set accepted_at = now(), accepted_by = v_uid
  where token = p_token;

  return v_inv.trip_id;
end;
$$;

grant execute on function public.accept_trip_invite(uuid) to authenticated;

-- Revoke a pending invite (owner only).
create or replace function public.revoke_trip_invite(p_token uuid)
returns void
language plpgsql security definer
set search_path = public, auth
as $$
declare
  v_uid uuid;
begin
  v_uid := auth.uid();
  if v_uid is null then raise exception 'Not authenticated'; end if;
  delete from public.trip_invites i
  using public.trips t
  where i.token = p_token and t.id = i.trip_id and t.owner_id = v_uid;
end;
$$;

grant execute on function public.revoke_trip_invite(uuid) to authenticated;


-- Pathly hardening: membership changes only via the owner/invite RPCs.
revoke all on public.trip_members, public.trip_invites from anon, authenticated;
grant select on public.trip_members, public.trip_invites to authenticated;
revoke insert, delete on public.trips from anon, authenticated;
-- No anonymous public-trip/share-token endpoint is installed.
revoke execute on function public.auth_uid() from public, anon;
grant execute on function public.auth_uid() to authenticated;
revoke execute on function public.is_trip_member(uuid, uuid) from public, anon;
grant execute on function public.is_trip_member(uuid, uuid) to authenticated;
revoke execute on function public.is_trip_editor(uuid, uuid) from public, anon;
grant execute on function public.is_trip_editor(uuid, uuid) to authenticated;
revoke execute on function public.create_trip(text, text, date, date) from public, anon;
grant execute on function public.create_trip(text, text, date, date) to authenticated;
revoke execute on function public.get_trip_members(uuid) from public, anon;
grant execute on function public.get_trip_members(uuid) to authenticated;
revoke execute on function public.remove_collaborator(uuid, uuid) from public, anon;
grant execute on function public.remove_collaborator(uuid, uuid) to authenticated;
revoke execute on function public.create_trip_invite(uuid, text, text) from public, anon;
grant execute on function public.create_trip_invite(uuid, text, text) to authenticated;
revoke execute on function public.get_trip_invite(uuid) from public, anon;
grant execute on function public.get_trip_invite(uuid) to authenticated;
revoke execute on function public.accept_trip_invite(uuid) from public, anon;
grant execute on function public.accept_trip_invite(uuid) to authenticated;
revoke execute on function public.revoke_trip_invite(uuid) from public, anon;
grant execute on function public.revoke_trip_invite(uuid) to authenticated;
grant execute on function public.get_trip_invite(uuid) to anon;
commit;
