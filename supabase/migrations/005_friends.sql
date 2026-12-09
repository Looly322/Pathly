begin;
create table public.pathly_friend_codes (
 user_id uuid primary key references auth.users on delete cascade,
 code uuid unique not null default gen_random_uuid()
);
create table public.pathly_friendships (
 low_id uuid references auth.users on delete cascade,
 high_id uuid references auth.users on delete cascade,
 sender uuid not null references auth.users on delete cascade,
 accepted boolean not null default false,
 primary key(low_id,high_id),
 check(low_id < high_id and sender in (low_id,high_id))
);
create table public.pathly_friend_trip_invites (
 id uuid primary key default gen_random_uuid(),
 trip_id uuid not null references public.trips on delete cascade,
 sender uuid not null references auth.users on delete cascade,
 recipient uuid not null references auth.users on delete cascade,
 role text not null check(role in ('editor','viewer')),
 expires_at timestamptz not null default (now()+interval '7 days'),
 unique(trip_id,recipient)
);
alter table public.pathly_friend_codes enable row level security;
alter table public.pathly_friendships enable row level security;
alter table public.pathly_friend_trip_invites enable row level security;
revoke all on public.pathly_friend_codes,public.pathly_friendships,public.pathly_friend_trip_invites from public,anon,authenticated;

create function public.pathly_friend_profile(p_id uuid)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('nickname',coalesce(nullif(left(raw_user_meta_data->>'nickname',40),''),'旅行者'),
 'avatar',case when raw_user_meta_data->>'avatar' in ('🌿','🏔️','🌊','🌻','🧭') then raw_user_meta_data->>'avatar' else '🌿' end)
 from auth.users where id=p_id
$$;
revoke all on function public.pathly_friend_profile(uuid) from public,anon,authenticated;

create function public.pathly_friends(p_action text,p_code uuid default null,p_peer uuid default null,
 p_trip uuid default null,p_role text default null,p_invite uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 me uuid := auth.uid();
 peer uuid := p_peer;
 my_code uuid;
 invitation public.pathly_friend_trip_invites%rowtype;
begin
 if me is null then raise exception 'AUTH_REQUIRED'; end if;
 if p_action='list' then
  insert into public.pathly_friend_codes(user_id) values(me) on conflict(user_id) do nothing;
  select code into my_code from public.pathly_friend_codes where user_id=me;
  return jsonb_build_object('code',my_code,'relationships',coalesce((
   select jsonb_agg(public.pathly_friend_profile(other_id)||jsonb_build_object('id',other_id,'accepted',accepted,'incoming',sender<>me))
   from (select case when low_id=me then high_id else low_id end other_id, accepted, sender
   from public.pathly_friendships where me in (low_id,high_id)) f
  ),'[]'::jsonb),'invites',coalesce((
   select jsonb_agg(public.pathly_friend_profile(i.sender)||jsonb_build_object('id',i.id,'trip',t.name,'role',i.role))
   from public.pathly_friend_trip_invites i join public.trips t on t.id=i.trip_id and t.owner_id=i.sender
   where i.recipient=me and i.expires_at>now()
  ),'[]'::jsonb));
 end if;
 if p_action in ('lookup','request') then
  select user_id into peer from public.pathly_friend_codes where code=p_code;
  if peer is null or peer=me then raise exception 'FRIEND_CODE_NOT_FOUND'; end if;
  if p_action='lookup' then return public.pathly_friend_profile(peer); end if;
  insert into public.pathly_friendships as f(low_id,high_id,sender)
  values(least(me,peer),greatest(me,peer),me)
  on conflict(low_id,high_id) do update set accepted=f.accepted or f.sender<>me;
 elsif p_action in ('accept','decline','withdraw','remove') then
  if p_action='accept' then
   update public.pathly_friendships set accepted=true where low_id=least(me,peer) and high_id=greatest(me,peer)
    and me in (low_id,high_id) and not accepted and sender=peer;
  else
   delete from public.pathly_friendships where low_id=least(me,peer) and high_id=greatest(me,peer)
    and me in (low_id,high_id) and ((p_action='remove' and accepted)
     or (not accepted and ((p_action='decline' and sender=peer) or (p_action='withdraw' and sender=me))));
  end if;
  if not found then raise exception 'FRIENDSHIP_CHANGED'; end if;
 elsif p_action='invite' then
  if p_role is null or p_role not in ('editor','viewer') then raise exception 'INVALID_ROLE'; end if;
  perform 1 from public.trips where id=p_trip and owner_id=me for update;
  if not found then raise exception 'TRIP_OWNER_REQUIRED'; end if;
  perform 1 from public.pathly_friendships where low_id=least(me,peer) and high_id=greatest(me,peer)
   and me in (low_id,high_id) and accepted for update;
  if not found then raise exception 'FRIEND_REQUIRED'; end if;
  if exists(select 1 from public.trip_members where trip_id=p_trip and user_id=peer) then raise exception 'ALREADY_MEMBER'; end if;
  insert into public.pathly_friend_trip_invites(trip_id,sender,recipient,role) values(p_trip,me,peer,p_role)
  on conflict(trip_id,recipient) do update set role=excluded.role,sender=me,expires_at=now()+interval '7 days';
 elsif p_action in ('join','ignore') then
  delete from public.pathly_friend_trip_invites where id=p_invite and recipient=me and expires_at>now()
  returning * into invitation;
  if not found then raise exception 'INVITATION_UNAVAILABLE'; end if;
  if p_action='join' then
   if not exists(select 1 from public.trips where id=invitation.trip_id and owner_id=invitation.sender) then
    raise exception 'INVITATION_UNAVAILABLE';
   end if;
   insert into public.trip_members(trip_id,user_id,role)
   values(invitation.trip_id,me,invitation.role) on conflict(trip_id,user_id) do nothing;
   return to_jsonb(invitation.trip_id);
  end if;
 else raise exception 'INVALID_ACTION';
 end if;
 return '{}'::jsonb;
end;
$$;
revoke all on function public.pathly_friends(text,uuid,uuid,uuid,text,uuid) from public,anon;
grant execute on function public.pathly_friends(text,uuid,uuid,uuid,text,uuid) to authenticated;
commit;
