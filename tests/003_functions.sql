-- Run in the Supabase SQL editor. Everything is rolled back.
begin;
create function pg_temp.act(u uuid) returns void language sql as $f$ select set_config('request.jwt.claims', json_build_object('sub',u)::text, true); select set_config('request.jwt.claim.sub', u::text, true); $f$;
create function pg_temp.fails(q text) returns boolean language plpgsql as $f$ begin execute q; return false; exception when others then return true; end $f$;
create function pg_temp.req(u uuid) returns uuid language plpgsql as $f$ begin perform pg_temp.act(u); return public.request_ride(-1.2860,36.8170,'A',-1.2600,36.8000,'B',5,15); end $f$;
do $t$
declare
  r1 uuid := gen_random_uuid(); r2 uuid := gen_random_uuid(); d1 uuid := gen_random_uuid(); d2 uuid := gen_random_uuid();
  a uuid; b uuid; o uuid;
begin
  insert into auth.users(id, email, raw_user_meta_data)
  select u, u||'@test.local', jsonb_build_object('role', role, 'full_name', 'T')
  from (values (r1,'rider'),(r2,'rider'),(d1,'driver'),(d2,'driver')) v(u, role);
  update drivers set approved = true where profile_id in (d1,d2);
  -- keep real drivers out of the test (rolled back afterwards)
  update drivers set is_online = false where profile_id not in (d1,d2);
  perform pg_temp.act(d1); perform set_driver_online(true); perform update_driver_location(-1.2861,36.8171);

  -- one free driver, two riders
  a := pg_temp.req(r1); b := pg_temp.req(r2);
  assert (select status from rides where id=a)='searching', 'first ride searching';
  assert (select status from rides where id=b)='no_drivers_found', 'second ride gets no driver';
  assert pg_temp.fails(format('select pg_temp.req(%L)', r1)), 'rider cannot request twice';

  -- happy path and fare
  select id into o from ride_offers where ride_id=a;
  perform pg_temp.act(d1);
  assert respond_to_offer(o,true)='accepted', 'accept';
  assert pg_temp.fails(format('select respond_to_offer(%L,true)', o)), 'cannot accept twice';
  perform set_ride_status(a,'arrived'); perform set_ride_status(a,'in_progress');
  update rides set started_at = now() - interval '3 hours' where id=a;
  perform set_ride_status(a,'completed');
  assert (select final_fare from rides where id=a)=342, 'fare capped at 285 + 20%';

  -- rider cancels while offer pending
  a := pg_temp.req(r1); select id into o from ride_offers where ride_id=a;
  perform set_ride_status(a,'cancelled_by_rider');
  perform pg_temp.act(d1);
  assert pg_temp.fails(format('select respond_to_offer(%L,true)', o)), 'no accept after cancel';

  -- stale and far drivers are skipped
  update drivers set location_updated_at = now() - interval '2 minutes' where profile_id=d1;
  a := pg_temp.req(r1);
  assert (select status from rides where id=a)='no_drivers_found', 'stale driver skipped';
  perform pg_temp.act(d1); perform update_driver_location(-1.40,36.95);
  a := pg_temp.req(r1);
  assert (select status from rides where id=a)='no_drivers_found', 'far driver skipped';

  -- expired offer and decline move on
  perform pg_temp.act(d1); perform update_driver_location(-1.2861,36.8171);
  perform pg_temp.act(d2); perform set_driver_online(true); perform update_driver_location(-1.2900,36.8200);
  a := pg_temp.req(r1);
  assert (select driver_id from ride_offers where ride_id=a)=d1, 'nearest first';
  update ride_offers set expires_at = now() - interval '1 second' where ride_id=a;
  perform advance_ride(a);
  select id into o from ride_offers where ride_id=a and driver_id=d2 and response is null;
  assert o is not null, 'expired offer goes to next driver';
  perform pg_temp.act(d2);
  assert respond_to_offer(o,false)='no_drivers_found', 'decline with nobody left';
end $t$;
rollback;
select 'all tests passed' as result;
