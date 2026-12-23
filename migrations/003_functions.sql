create unique index if not exists rides_one_open_per_rider on public.rides(rider_id)
  where status in ('requested','searching','accepted','arrived','in_progress');
create unique index if not exists rides_one_active_per_driver on public.rides(driver_id)
  where status in ('accepted','arrived','in_progress');

create or replace function public.update_driver_location(p_lat float8, p_lng float8)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Invalid location';
  end if;
  update drivers set lat = p_lat, lng = p_lng,
    location = st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography,
    location_updated_at = now()
  where profile_id = auth.uid();
  if not found then raise exception 'Only drivers can send a location'; end if;
end $$;

create or replace function public.set_driver_online(p_online boolean)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare d drivers;
begin
  select * into d from drivers where profile_id = auth.uid() for update;
  if not found then raise exception 'Only drivers can go online'; end if;
  if p_online and not d.approved then raise exception 'Driver is waiting for approval'; end if;
  update drivers set is_online = coalesce(p_online, false) where profile_id = d.profile_id;
end $$;

-- Internal: offer the ride to the next nearest free driver
create or replace function public.offer_next_driver(p_ride_id uuid)
returns ride_status language plpgsql security definer set search_path = public, extensions as $$
declare r rides; s fare_settings; v_driver uuid;
begin
  select * into r from rides where id = p_ride_id for update;
  if r.status not in ('requested','searching') then return r.status; end if;
  -- one matcher at a time, so two rides cannot grab the same driver
  perform pg_advisory_xact_lock(hashtext('kongo_matching'));
  update ride_offers set response = 'expired'
    where ride_id = r.id and response is null and expires_at <= now();
  if exists (select 1 from ride_offers where ride_id = r.id and response is null) then
    return r.status;
  end if;
  select * into s from fare_settings where id = 1;
  select d.profile_id into v_driver from drivers d
  where d.is_online and d.approved
    and d.location_updated_at > now() - interval '60 seconds'
    and st_dwithin(d.location, st_setsrid(st_makepoint(r.pickup_lng, r.pickup_lat), 4326)::geography, s.search_radius_km * 1000)
    and not exists (select 1 from rides x where x.driver_id = d.profile_id and x.status in ('accepted','arrived','in_progress'))
    and not exists (select 1 from ride_offers o where o.driver_id = d.profile_id
                    and (o.ride_id = r.id or (o.response is null and o.expires_at > now())))
  order by st_distance(d.location, st_setsrid(st_makepoint(r.pickup_lng, r.pickup_lat), 4326)::geography)
  limit 1;
  if v_driver is null then
    update rides set status = 'no_drivers_found' where id = r.id;
    return 'no_drivers_found';
  end if;
  insert into ride_offers(ride_id, driver_id, expires_at)
    values (r.id, v_driver, now() + make_interval(secs => s.offer_seconds));
  update rides set status = 'searching' where id = r.id;
  return 'searching';
end $$;

create or replace function public.advance_ride(p_ride_id uuid)
returns ride_status language plpgsql security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from rides where id = p_ride_id and rider_id = auth.uid()) then
    raise exception 'Ride not found';
  end if;
  return offer_next_driver(p_ride_id);
end $$;

create or replace function public.request_ride(
  p_pickup_lat float8, p_pickup_lng float8, p_pickup_text text,
  p_drop_lat float8, p_drop_lng float8, p_drop_text text,
  p_distance_km numeric, p_duration_min numeric)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare s fare_settings; v_id uuid;
begin
  if not exists (select 1 from profiles where id = auth.uid() and role = 'rider') then
    raise exception 'Only riders can request a ride';
  end if;
  if p_distance_km is null or p_duration_min is null
     or p_distance_km not between 0.05 and 1000 or p_duration_min not between 0 and 1440 then
    raise exception 'Invalid trip';
  end if;
  if exists (select 1 from rides where rider_id = auth.uid()
             and status in ('requested','searching','accepted','arrived','in_progress')) then
    raise exception 'You already have a ride in progress';
  end if;
  select * into s from fare_settings where id = 1;
  insert into rides(rider_id, pickup_lat, pickup_lng, pickup_text, drop_lat, drop_lng, drop_text,
                    est_distance_km, est_duration_min, est_fare)
  values (auth.uid(), p_pickup_lat, p_pickup_lng, p_pickup_text, p_drop_lat, p_drop_lng, p_drop_text,
          p_distance_km, p_duration_min,
          round(greatest(s.base_fare + s.per_km * p_distance_km + s.per_min * p_duration_min, s.min_fare)))
  returning id into v_id;
  perform offer_next_driver(v_id);
  return v_id;
end $$;

create or replace function public.respond_to_offer(p_offer_id uuid, p_accept boolean)
returns ride_status language plpgsql security definer set search_path = public, extensions as $$
declare o ride_offers; r rides;
begin
  select * into o from ride_offers where id = p_offer_id and driver_id = auth.uid();
  if not found then raise exception 'Offer not found'; end if;
  select * into r from rides where id = o.ride_id for update;
  select * into o from ride_offers where id = p_offer_id for update;
  if o.response is not null or o.expires_at <= now() or r.status <> 'searching' then
    raise exception 'This offer is no longer available';
  end if;
  if p_accept then
    if not exists (select 1 from drivers where profile_id = auth.uid() and approved and is_online) then
      raise exception 'You must be online to accept';
    end if;
    update ride_offers set response = 'accepted' where id = o.id;
    update rides set status = 'accepted', driver_id = o.driver_id, accepted_at = now() where id = r.id;
    return 'accepted';
  end if;
  update ride_offers set response = 'declined' where id = o.id;
  return offer_next_driver(r.id);
end $$;

create or replace function public.set_ride_status(p_ride_id uuid, p_new_status ride_status, p_reason text default null)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare r rides; s fare_settings; ok boolean := false; v_minutes numeric;
begin
  select * into r from rides where id = p_ride_id for update;
  if not found then raise exception 'Ride not found'; end if;
  if r.rider_id = auth.uid() then
    ok := p_new_status = 'cancelled_by_rider' and r.status in ('requested','searching','accepted','arrived');
  elsif r.driver_id = auth.uid() then
    ok := (r.status = 'accepted' and p_new_status in ('arrived','cancelled_by_driver'))
       or (r.status = 'arrived' and p_new_status in ('in_progress','cancelled_by_driver'))
       or (r.status = 'in_progress' and p_new_status = 'completed');
  else
    raise exception 'Ride not found';
  end if;
  if not coalesce(ok, false) then
    raise exception 'Cannot change ride from % to %', r.status, p_new_status;
  end if;
  update rides set status = p_new_status,
    arrived_at = case when p_new_status = 'arrived' then now() else arrived_at end,
    started_at = case when p_new_status = 'in_progress' then now() else started_at end,
    completed_at = case when p_new_status = 'completed' then now() else completed_at end,
    cancelled_at = case when p_new_status in ('cancelled_by_rider','cancelled_by_driver') then now() else cancelled_at end,
    cancel_reason = case when p_new_status in ('cancelled_by_rider','cancelled_by_driver') then p_reason else cancel_reason end
  where id = r.id;
  if p_new_status = 'cancelled_by_rider' then
    update ride_offers set response = 'expired' where ride_id = r.id and response is null;
  elsif p_new_status = 'completed' then
    select * into s from fare_settings where id = 1;
    v_minutes := extract(epoch from (now() - r.started_at)) / 60;
    update rides set final_fare = least(
      round(greatest(s.base_fare + s.per_km * r.est_distance_km + s.per_min * v_minutes, s.min_fare)),
      floor(r.est_fare * (1 + s.max_overrun_pct / 100.0)))
    where id = r.id;
  end if;
end $$;

revoke execute on function
  public.update_driver_location(float8, float8), public.set_driver_online(boolean),
  public.offer_next_driver(uuid), public.advance_ride(uuid),
  public.request_ride(float8, float8, text, float8, float8, text, numeric, numeric),
  public.respond_to_offer(uuid, boolean), public.set_ride_status(uuid, ride_status, text)
from public, anon, authenticated;
grant execute on function
  public.update_driver_location(float8, float8), public.set_driver_online(boolean),
  public.advance_ride(uuid),
  public.request_ride(float8, float8, text, float8, float8, text, numeric, numeric),
  public.respond_to_offer(uuid, boolean), public.set_ride_status(uuid, ride_status, text)
to authenticated;
