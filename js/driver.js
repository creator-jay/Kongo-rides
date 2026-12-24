import { supabase } from './supabaseClient.js';
import { requireRole, signOut } from './auth.js';
import { createMap, setPin, removePin, showMe } from './map.js';
import { notify } from './notify.js';
import { getRoute } from './routing.js';
import { syncChat } from './chat.js';
import { $, say, show, rpc, rows, every, safely } from './ui.js';

const me = await requireRole('driver');
const map = createMap('map');
let alerted;
navigator.geolocation.getCurrentPosition(({ coords }) => { showMe(map, coords.latitude, coords.longitude); map.setView([coords.latitude, coords.longitude], 16); }, () => {}, { enableHighAccuracy: true });
let client, online = false, position, watch, offer, ride, routeKey, line;

const myRow = () => rows(supabase.from('drivers').select('approved,is_online').eq('profile_id', me.id).single());
const send = () => rpc('update_driver_location', { p_lat: position.latitude, p_lng: position.longitude });

function startWatching() {
  return new Promise((resolve, reject) => {
    watch = navigator.geolocation.watchPosition(
      ({ coords }) => { position = coords; showMe(map, coords.latitude, coords.longitude); resolve(); },
      (err) => { if (err.code === err.PERMISSION_DENIED || !position) reject(new Error('Turn on location to go online.')); },
      { enableHighAccuracy: true },
    );
  });
}
function stopWatching() { navigator.geolocation.clearWatch(watch); position = null; }

async function goOnline() {
  try {
    await startWatching();
    await rpc('set_driver_online', { p_online: true });
    await send();
    map.setView([position.latitude, position.longitude], 15);
    online = true;
  } catch (e) { stopWatching(); throw e; }
}
async function goOffline() {
  await rpc('set_driver_online', { p_online: false });
  online = false; stopWatching();
}

$('toggle').onclick = safely(async () => {
  $('toggle').disabled = true;
  try { await (online ? goOffline() : goOnline()); } finally { $('toggle').disabled = false; }
});
$('out').onclick = safely(async () => { if (online) await goOffline(); await signOut(); });

const answer = (accept) => safely(async () => {
  await rpc('respond_to_offer', { p_offer_id: offer.offer_id, p_accept: accept });
  show('offer', false);
});
$('accept').onclick = answer(true);
$('decline').onclick = answer(false);

const move = (status) => safely(() => rpc('set_ride_status', { p_ride_id: ride.id, p_new_status: status }));
$('arrived').onclick = move('arrived');
$('start').onclick = move('in_progress');
$('cancel').onclick = move('cancelled_by_driver');
$('end').onclick = () => { show('confirm', true); show('end', false); };
$('paid').onclick = async () => { await move('completed')(); show('confirm', false); };

async function drawRoute(r) {
  const key = r.id + (r.status === 'in_progress');
  if (key === routeKey || !position) return;
  const to = r.status === 'in_progress' ? { lat: r.drop_lat, lng: r.drop_lng } : { lat: r.pickup_lat, lng: r.pickup_lng };
  setPin(map, 'goal', to.lat, to.lng, r.status === 'in_progress' ? 'Drop-off' : 'Pickup');
  routeKey = key; line?.remove();
  try {
    const { path } = await getRoute({ lat: position.latitude, lng: position.longitude }, to);
    line = L.polyline(path, { color: '#000', weight: 4 }).addTo(map);
  } catch { /* the pin is enough if no route is found */ }
}

const start = await myRow();
if (start.is_online) await safely(goOnline)();

every(4000, async () => { if (online && position) await send(); });
every(3000, async () => {
  const { approved } = await myRow();
  const active = await rows(supabase.from('rides').select('*').eq('driver_id', me.id).in('status', ['accepted', 'arrived', 'in_progress']).limit(1));
  const previous = ride;
  ride = active[0];
  show('toggle', approved && !ride);
  $('toggle').textContent = online ? 'Go offline' : 'Go online';
  $('status').textContent = !approved ? 'Waiting for approval.' : online ? 'Online. Waiting for requests.' : 'You are offline.';
  show('trip', !!ride);
  await syncChat(ride?.id, me.id);
  if (ride) {
    show('offer', false);
    if (client?.ride !== ride.id) {
      const p = await rows(supabase.from('profiles').select('full_name,phone').eq('id', ride.rider_id).maybeSingle());
      client = { ride: ride.id, name: p?.full_name || 'your client', phone: p?.phone || 'not given' };
    }
    $('status').textContent = { accepted: 'Head to the pickup.', arrived: `Waiting for ${client.name}.`, in_progress: 'Trip in progress.' }[ride.status];
    $('places').textContent = `${client.name}, ${client.phone}. ${ride.pickup_text} to ${ride.drop_text}. About KES ${ride.est_fare}.`;
    if (ride.category === 'parcel') $('places').textContent += ` Parcel: ${ride.parcel_note || 'no description'}. Receiver: ${ride.recipient_name}, ${ride.recipient_phone}.`;
    $('call').href = `tel:${client.phone}`;
    show('arrived', ride.status === 'accepted');
    show('start', ride.status === 'arrived');
    show('cancel', ride.status !== 'in_progress');
    show('end', ride.status === 'in_progress' && $('confirm').hidden);
    await drawRoute(ride);
    return;
  }
  show('confirm', false);
  line?.remove(); routeKey = null; removePin(map, 'goal');
  if (previous) {
    const done = await rows(supabase.from('rides').select('status,final_fare').eq('id', previous.id).single());
    say(done.status === 'completed' ? `Trip complete. Collect KES ${done.final_fare}.` : 'The ride was cancelled.');
  }
  offer = online ? (await rpc('get_my_offer'))[0] : null;
  show('offer', !!offer);
  if (offer && alerted !== offer.offer_id) { alerted = offer.offer_id; notify(`New ${offer.category_name} request, KES ${offer.est_fare}`); }
  if (offer) $('offer-text').textContent = `${offer.category_name}: ${offer.pickup_text} to ${offer.drop_text}. About KES ${offer.est_fare}. ${offer.seconds_left}s left.`;
});
