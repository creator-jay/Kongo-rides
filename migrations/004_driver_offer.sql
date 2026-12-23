create or replace function public.get_my_offer()
returns table(offer_id uuid, seconds_left int, pickup_text text, drop_text text,
  pickup_lat float8, pickup_lng float8, drop_lat float8, drop_lng float8, est_fare int)
language sql security definer set search_path = public as $$
  select o.id, ceil(extract(epoch from o.expires_at - now()))::int, r.pickup_text, r.drop_text,
         r.pickup_lat, r.pickup_lng, r.drop_lat, r.drop_lng, r.est_fare
  from ride_offers o join rides r on r.id = o.ride_id
  where o.driver_id = auth.uid() and o.response is null and o.expires_at > now() and r.status = 'searching'
  limit 1
$$;
revoke execute on function public.get_my_offer() from public, anon;
grant execute on function public.get_my_offer() to authenticated;
