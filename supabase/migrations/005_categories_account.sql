create table public.ride_categories(code text primary key, name text not null, base_fare int not null, per_km int not null, per_min int not null, min_fare int not null, sort int not null);
insert into public.ride_categories values
 ('boda_electric','Boda Electric',40,15,1,80,1),('boda_fuel','Boda Fuel',40,15,1,80,2),
 ('car_electric','Car Electric',90,30,3,200,3),('car_fuel','Car Fuel',90,30,3,200,4),('parcel','Parcel by boda',60,17,1,120,5);
alter table public.ride_categories enable row level security;
create policy categories_read on public.ride_categories for select to authenticated using (true);
alter table public.drivers add column category text not null default 'car_fuel' references public.ride_categories(code);
alter table public.rides add column category text not null default 'car_fuel' references public.ride_categories(code),
  add column recipient_name text, add column recipient_phone text, add column parcel_note text;
alter table public.profiles add column avatar_url text;
grant update(avatar_url) on public.profiles to authenticated;

do $p$
declare d text; n text;
begin
  d := pg_get_functiondef('public.offer_next_driver(uuid)'::regprocedure);
  n := replace(d, 'where d.is_online and d.approved', $q$where d.is_online and d.approved and (d.category = r.category or (r.category = 'parcel' and d.category like 'boda%'))$q$);
  assert n <> d; execute n;
  d := pg_get_functiondef('public.set_ride_status(uuid,ride_status,text)'::regprocedure);
  n := replace(d, 'select * into s from fare_settings where id = 1;', 'select * into s from fare_settings where id = 1; select base_fare, per_km, per_min, min_fare into s.base_fare, s.per_km, s.per_min, s.min_fare from ride_categories where code = r.category;');
  assert n <> d; execute n;
  d := pg_get_functiondef('public.handle_new_user'::regproc);
  n := replace(d, $q$nullif(new.raw_user_meta_data->>'plate', ''));$q$, $q$nullif(new.raw_user_meta_data->>'plate', ''));
    update public.drivers set category = coalesce((select code from public.ride_categories where code = new.raw_user_meta_data->>'category' and code <> 'parcel'), 'car_fuel') where profile_id = new.id;$q$);
  assert n <> d; execute n;
end $p$;

drop function public.request_ride(float8,float8,text,float8,float8,text,numeric,numeric);
create function public.request_ride(
  p_pickup_lat float8, p_pickup_lng float8, p_pickup_text text, p_drop_lat float8, p_drop_lng float8, p_drop_text text,
  p_distance_km numeric, p_duration_min numeric, p_category text default 'car_fuel',
  p_recipient_name text default null, p_recipient_phone text default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare c ride_categories; v_id uuid;
begin
  if not exists (select 1 from profiles where id = auth.uid() and role = 'rider') then raise exception 'Only clients can request a ride'; end if;
  if p_distance_km is null or p_duration_min is null or p_distance_km not between 0.05 and 1000 or p_duration_min not between 0 and 1440 then raise exception 'Invalid trip'; end if;
  select * into c from ride_categories where code = p_category;
  if not found then raise exception 'Choose a ride type'; end if;
  if p_category = 'parcel' and (coalesce(trim(p_recipient_name),'') = '' or coalesce(trim(p_recipient_phone),'') = '') then
    raise exception 'Enter the receiver name and phone'; end if;
  if exists (select 1 from rides where rider_id = auth.uid() and status in ('requested','searching','accepted','arrived','in_progress')) then
    raise exception 'You already have a ride in progress'; end if;
  insert into rides(rider_id, pickup_lat, pickup_lng, pickup_text, drop_lat, drop_lng, drop_text, est_distance_km, est_duration_min, est_fare, category, recipient_name, recipient_phone, parcel_note)
  values (auth.uid(), p_pickup_lat, p_pickup_lng, p_pickup_text, p_drop_lat, p_drop_lng, p_drop_text, p_distance_km, p_duration_min,
    round(greatest(c.base_fare + c.per_km * p_distance_km + c.per_min * p_duration_min, c.min_fare)), p_category, p_recipient_name, p_recipient_phone, p_note)
  returning id into v_id;
  perform offer_next_driver(v_id);
  return v_id;
end $$;

drop function public.get_my_offer();
create function public.get_my_offer()
returns table(offer_id uuid, seconds_left int, pickup_text text, drop_text text, est_fare int, category_name text)
language sql security definer set search_path = public as $$
  select o.id, ceil(extract(epoch from o.expires_at - now()))::int, r.pickup_text, r.drop_text, r.est_fare, c.name
  from ride_offers o join rides r on r.id = o.ride_id join ride_categories c on c.code = r.category
  where o.driver_id = auth.uid() and o.response is null and o.expires_at > now() and r.status = 'searching' limit 1
$$;

create function public.set_vehicle_category(p_category text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_category = 'parcel' or not exists (select 1 from ride_categories where code = p_category) then raise exception 'Invalid vehicle type'; end if;
  if exists (select 1 from rides where driver_id = auth.uid() and status in ('accepted','arrived','in_progress')) then raise exception 'Finish your trip first'; end if;
  update drivers set category = p_category, approved = false, is_online = false where profile_id = auth.uid() and category <> p_category;
end $$;

revoke execute on function public.request_ride(float8,float8,text,float8,float8,text,numeric,numeric,text,text,text,text), public.get_my_offer(), public.set_vehicle_category(text) from public, anon;
grant execute on function public.request_ride(float8,float8,text,float8,float8,text,numeric,numeric,text,text,text,text), public.get_my_offer(), public.set_vehicle_category(text) to authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('avatars','avatars',true,2097152,array['image/jpeg','image/png','image/webp']) on conflict (id) do nothing;
create policy avatar_select on storage.objects for select to authenticated using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatar_insert on storage.objects for insert to authenticated with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatar_update on storage.objects for update to authenticated using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
