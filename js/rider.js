import { supabase } from './supabaseClient.js';
import { requireRole, signOut } from './auth.js';
import { createMap, setPin, removePin } from './map.js';
import { getRoute } from './routing.js';
import { searchPlace } from './geocode.js';
import { estimateFare } from './fare.js';
import { $, say, show, rpc, rows, every, safely } from './ui.js';

$('out').onclick = signOut;
const me = await requireRole('rider');
const categories = await rows(supabase.from('ride_categories').select('*').order('sort'));
let category = categories[0];
function renderOptions() {
  const nodes = [];
  let group;
  for (const c of categories) {
    const name = c.code.startsWith('boda') ? 'Boda' : c.code.startsWith('car') ? 'Car' : 'Delivery';
    if (name !== group) { const h = document.createElement('h2'); h.textContent = group = name; nodes.push(h); }
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'option'; b.setAttribute('aria-pressed', c === category);
    b.append(c.name, Object.assign(document.createElement('span'), { textContent: `KES ${estimateFare(route.distanceKm, route.durationMin, c)}` }));
    b.onclick = () => { category = c; renderOptions(); };
    nodes.push(b);
  }
  $('options').replaceChildren(...nodes);
  show('parcel', category.code === 'parcel');
  $('request').textContent = `Request ${category.name} (cash)`;
}
const map = createMap('map');
$('query').placeholder = `Where to, ${me.full_name.split(' ')[0]}?`;
const OPEN = ['requested', 'searching', 'accepted', 'arrived', 'in_progress'];
const TEXT = {
  requested: 'Finding a driver...', searching: 'Finding a driver...', accepted: 'Your driver is on the way.',
  arrived: 'Your driver has arrived.', in_progress: 'Trip in progress.', completed: 'Trip complete.',
  cancelled_by_rider: 'You cancelled the ride.', cancelled_by_driver: 'The driver cancelled. Please request again.',
  no_drivers_found: 'No drivers nearby right now. Try again shortly.',
};
let pickup, drop, route, line, rideId;

async function choose(kind, point) {
  if (rideId) return;
  if (kind === 'pickup') pickup = point; else drop = point;
  setPin(map, kind, point.lat, point.lng, kind === 'pickup' ? 'Pickup' : 'Destination');
  route = null; line?.remove(); show('request', false); show('parcel', false); $('options').replaceChildren();
  if (!pickup || !drop) return;
  const found = await getRoute(pickup, drop);
  if (pickup !== point && drop !== point) return; // a newer choice replaced this one
  route = found;
  line?.remove();
  line = L.polyline(route.path, { color: '#000', weight: 4 }).addTo(map);
  map.fitBounds(line.getBounds(), { padding: [30, 30] });
  renderOptions();
  show('request', true);
}

map.on('click', (e) => {
  const point = { lat: e.latlng.lat, lng: e.latlng.lng, label: 'Point on map' };
  safely(() => choose($('set-pickup').checked ? 'pickup' : 'drop', point))();
});
navigator.geolocation.getCurrentPosition(
  ({ coords }) => {
    if (pickup || rideId) return;
    map.setView([coords.latitude, coords.longitude], 15);
    safely(() => choose('pickup', { lat: coords.latitude, lng: coords.longitude, label: 'My location' }))();
  },
  () => { $('set-pickup').checked = true; say('Location is off. Tap the map to set your pickup, then untick the box.'); },
);

$('search').onsubmit = safely(async () => {
  const found = await searchPlace($('query').value);
  if (!found.length) say('No place found. Tap the map instead.');
  $('results').replaceChildren(...found.map((p) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = p.label;
    b.onclick = safely(async () => { $('results').replaceChildren(); map.setView([p.lat, p.lng], 15); await choose('drop', p); });
    return b;
  }));
});

$('request').onclick = safely(async () => {
  $('request').disabled = true;
  try {
    rideId = await rpc('request_ride', {
      p_pickup_lat: pickup.lat, p_pickup_lng: pickup.lng, p_pickup_text: pickup.label,
      p_drop_lat: drop.lat, p_drop_lng: drop.lng, p_drop_text: drop.label,
      p_distance_km: +route.distanceKm.toFixed(2), p_duration_min: +route.durationMin.toFixed(1), p_category: category.code,
      p_recipient_name: $('to-name').value, p_recipient_phone: $('to-phone').value, p_note: $('note').value,
    });
    show('plan', false);
  } finally { $('request').disabled = false; }
});
$('cancel').onclick = safely(() => rpc('set_ride_status', { p_ride_id: rideId, p_new_status: 'cancelled_by_rider' }));
$('again').onclick = () => location.reload();

const open = await rows(supabase.from('rides').select('id').eq('rider_id', me.id).in('status', OPEN).limit(1));
if (open.length) { rideId = open[0].id; show('plan', false); }

every(3000, async () => {
  if (!rideId) return;
  let ride = await rows(supabase.from('rides').select('*').eq('id', rideId).single());
  if (['requested', 'searching'].includes(ride.status)) {
    await rpc('advance_ride', { p_ride_id: rideId });
    ride = await rows(supabase.from('rides').select('*').eq('id', rideId).single());
  }
  const live = OPEN.includes(ride.status);
  setPin(map, 'pickup', ride.pickup_lat, ride.pickup_lng, 'Pickup');
  setPin(map, 'drop', ride.drop_lat, ride.drop_lng, 'Destination');
  show('trip', true);
  show('cancel', live && ride.status !== 'in_progress');
  show('again', !live);
  $('status').textContent = TEXT[ride.status] + (ride.status === 'completed' ? ` Pay KES ${ride.final_fare} in cash.` : '');
  $('driver').textContent = ''; show('face', false); show('call', false);
  if (['accepted', 'arrived', 'in_progress'].includes(ride.status)) {
    const d = await rows(supabase.from('drivers').select('vehicle,plate,lat,lng').eq('profile_id', ride.driver_id).maybeSingle());
    const p = await rows(supabase.from('profiles').select('full_name,phone,avatar_url').eq('id', ride.driver_id).maybeSingle());
    if (d && p) {
      $('driver').textContent = `${p.full_name}, ${d.vehicle}, ${d.plate}. Phone: ${p.phone ?? 'not given'}`;
      if (p.avatar_url) { if ($('face').getAttribute('src') !== p.avatar_url) $('face').src = p.avatar_url; show('face', true); }
      if (p.phone) { $('call').href = `tel:${p.phone}`; show('call', true); }
      if (d.lat != null) setPin(map, 'car', d.lat, d.lng, 'Driver');
    }
  } else removePin(map, 'car');
});
