begin;
create or replace function public.pathly_delete_trip(p_trip_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  delete from public.trips
  where id = p_trip_id and owner_id = auth.uid();
  if not found then
    raise exception 'TRIP_NOT_OWNED_OR_MISSING' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.pathly_delete_trip(uuid) from public, anon;
grant execute on function public.pathly_delete_trip(uuid) to authenticated;
commit;
