# Kongo Rides
Ride hailing (car and boda, electric or fuel) and parcel delivery. HTML, CSS, JavaScript, Supabase, Leaflet.

## Publish
Upload everything in this folder to the top level of the repo, then GitHub: Settings, Pages, branch main, folder / (root).

## Pages
index (sign in), rider (client), driver, account, history (activity), admin.

## Database
Already live in Supabase. supabase/migrations holds 003 to 005. Changes 001, 002, 006 and 007 are recorded in Supabase under Database, Migrations. To copy them out, run in the SQL editor:
    select version, name, array_to_string(statements, E';\n') from supabase_migrations.schema_migrations order by version;

## Make an admin (SQL editor, use your email)
    insert into public.admins select id from auth.users where email = 'you@example.com';

## Test on two devices
1. Driver: Go online, keep the screen on.
2. Client: choose Car or Boda (matching the driver's vehicle), pick a destination, Request.
3. Driver: Accept, Arrived, Start trip, End trip, confirm cash.
4. Client: rate the driver. Both: check Activity.

## Before real customers
Turn on email confirmation, review automatic driver approval, replace the free map, search and route services, and have the fares confirmed.

## Not built yet
M-Pesa payments, notifications while the app is fully closed.
