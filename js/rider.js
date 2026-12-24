import { supabase } from './supabaseClient.js';
import { requireRole } from './auth.js';
import { createMap, setPin, removePin, showMe } from './map.js';
import { notify } from './notify.js';
import { getRoute } from './routing.js';
import { searchPlace } from './geocode.js';
import { estimateFare } from './fare.js';
import { syncChat } from './chat.js';
import { $, say, show, rpc, rows, every, safely } from './ui.js';

const me = await requireRole('rider');
const categories = await rows(supabase.from('ride_categories').select('*').order('sort'));
const map = createMap('map');
const OPEN = ['requested', 'searching', 'accepted', 'arrived', 'in_progress'];
const STEP = { requested: 0, searching: 0, accepted: 1, arrived: 2, in_progress: 3, completed: 4 };
const TEXT = {
  requested: 'Finding your driver...', searching: 'Finding your driver...', accepted: 'Your driver is on the way',
  arrived: 'Your driver has arrived', in_progress: 'Trip in progress', completed: 'You have arrived',
  cancelled_by_rider: 'You cancelled the ride', cancelled_by_driver: 'The driver cancelled. Please request again',
  no_drivers_found: 'No drivers nearby. Try again shortly',
};
let pickup, drop, route, line, rideId, category, type = 'car', stars = 0, last, shareText = '';
const el = (tag, props) => Object.assign(document.createElement(tag), props);
const view = (name) => ['home', 'choose', 'trip'].forEach((v) => show(v, v === name));
const inType = (c) => c.code.startsWith(type);

$('hello').textContent = `Hello, ${me.full_name.split(' ')[0]}`;

function renderOptions() {
  const list = categories.filter(inType);
  if (!list.includes(category)) category = list[0];
  $('options').replaceChildren(...list.map((c) => {
    const b = el('button', { type: 'button', className: 'option' });
    b.setAttribute('aria-pressed', c === category);
    const name = el('span', { textContent: c.name });
    name.append(el('small', { textContent: `${route.distanceKm.toFixed(1)} km, KES ${c.per_km} per km` }));
    b.append(name, el('span', { textContent: `KES ${estimateFare(route.distanceKm, route.durationMin, c)}` }));
    b.onclick = () => { category = c; renderOptions(); };
    return b;
  }));
  show('parcel', type === 'parcel');
  $('request').textContent = `Request ${category.name}, pay cash`;
}

async function plan() {
  if (!pickup || !drop) return view('home');
  const asked = drop;
  const found = await getRoute(pickup, drop);
  if (asked !== drop) return;
  route = found;
  line?.remove();
  line = L.polyline(route.path, { color: '#000', weight: 4 }).addTo(map);
  map.fitBounds(line.getBounds(), { paddingTopLeft: [30, 90], paddingBottomRight: [30, 40] });
  $('summary').textContent = `${drop.label.split(',')[0]}: ${route.distanceKm.toFixed(1)} km, about ${Math.ceil(route.durationMin)} min`;
  renderOptions();
  view('choose');
}
async function choose(kind, point) {
  if (rideId) return;
  if (kind === 'pickup') pickup = point; else drop = point;
  setPin(map, kind, point.lat, point.lng, kind === 'pickup' ? 'Pickup' : 'Destination');
  await plan();
}

document.querySelectorAll('.tiles button').forEach((b) => {
  b.onclick = safely(async () => {
    type = b.dataset.type;
    document.querySelectorAll('.tiles button').forEach((x) => x.setAttribute('aria-pressed', x === b));
    if (drop) await plan(); else $('query').focus();
  });
});
$('back').onclick = () => { drop = null; line?.remove(); removePin(map, 'drop'); view('home'); };
map.on('click', (e) => safely(() => choose($('set-pickup').checked ? 'pickup' : 'drop', { lat: e.latlng.lat, lng: e.latlng.lng, label: 'Point on map' }))());
let located = false;
navigator.geolocation.watchPosition(
  ({ coords }) => {
    showMe(map, coords.latitude, coords.longitude);
    if (located) return;
    located = true;
    map.setView([coords.latitude, coords.longitude], 16);
    if (!pickup && !rideId) safely(() => choose('pickup', { lat: coords.latitude, lng: coords.longitude, label: 'My location' }))();
  },
  () => { if (located) return; $('set-pickup').checked = true; say('Location is off. Tap the map to set your pickup, then untick the box.'); },
  { enableHighAccuracy: true },
);

const shortcut = (title, point) => el('button', { type: 'button', className: 'option', textContent: title, onclick: safely(() => choose('drop', point)) });
$('search').onsubmit = safely(async () => {
  const found = await searchPlace($('query').value, me.country);
  if (!found.length) say('No place found. Tap the map instead.');
  $('places').replaceChildren(...found.map((p) => shortcut(p.label, p)));
});

async function loadShortcuts() {
  const saved = await rows(supabase.from('saved_places').select('*'));
  const recent = await rows(supabase.from('rides').select('drop_lat,drop_lng,drop_text').eq('rider_id', me.id).order('requested_at', { ascending: false }).limit(10));
  const unique = [...new Map(recent.filter((r) => r.drop_text !== 'Point on map').map((r) => [r.drop_text, r])).values()].slice(0, 3);
  $('places').replaceChildren(
    ...saved.map((s) => shortcut(`★ ${s.label}: ${s.address.split(',')[0]}`, { lat: s.lat, lng: s.lng, label: s.address })),
    ...unique.map((r) => shortcut(`🕘 ${r.drop_text.split(',')[0]}`, { lat: r.drop_lat, lng: r.drop_lng, label: r.drop_text })),
  );
  const next = await rows(supabase.from('reservations').select('*').order('ride_at'));
  $('due').replaceChildren(...next.map((r) => {
    const card = el('div', { className: 'row' });
    card.append(el('span', { textContent: `📅 ${new Date(r.ride_at).toLocaleString('en-KE')}, ${r.dropoff.label.split(',')[0]}` }),
      el('button', { type: 'button', className: 'chip', textContent: 'Book now', onclick: safely(async () => {
        type = r.category.split('_')[0]; category = categories.find((c) => c.code === r.category);
        pickup = r.pickup; setPin(map, 'pickup', pickup.lat, pickup.lng, 'Pickup');
        await choose('drop', r.dropoff);
        await rows(supabase.from('reservations').delete().eq('id', r.id));
      }) }),
      el('button', { type: 'button', className: 'chip', textContent: 'Remove', onclick: safely(async () => {
        await rows(supabase.from('reservations').delete().eq('id', r.id)); await loadShortcuts();
      }) }));
    return card;
  }));
}
for (const [id, label] of [['save-home', 'Home'], ['save-work', 'Work']]) {
  $(id).onclick = safely(async () => {
    await rows(supabase.from('saved_places').upsert({ user_id: me.id, label, lat: drop.lat, lng: drop.lng, address: drop.label }));
    say(`${label} saved.`); await loadShortcuts();
  });
}
$('reserve').onclick = safely(async () => {
  const at = new Date($('when').value);
  if (!(at > new Date())) throw new Error('Choose a time in the future.');
  await rows(supabase.from('reservations').insert({ ride_at: at.toISOString(), pickup, dropoff: drop, category: category.code }));
  await loadShortcuts(); $('back').onclick();
  say(category.code === 'parcel' ? 'Saved. Tap Book now to send your parcel.' : 'Reserved. We look for a driver 10 minutes before your time.');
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
    view('trip');
  } finally { $('request').disabled = false; }
});
$('cancel').onclick = safely(async () => {
  if (confirm('Cancel this ride?')) await rpc('set_ride_status', { p_ride_id: rideId, p_new_status: 'cancelled_by_rider' });
});
$('share').onclick = safely(async () => {
  if (navigator.share) await navigator.share({ text: shareText }).catch(() => {});
  else { await navigator.clipboard.writeText(shareText); say('Trip details copied.'); }
});
$('stars').replaceChildren(...[1, 2, 3, 4, 5].map((n) => el('button', { type: 'button', className: 'chip', textContent: `${n} ★`, onclick: (e) => {
  stars = n;
  [...$('stars').children].forEach((b) => b.setAttribute('aria-pressed', b === e.target));
} })));
const findOpen = () => rows(supabase.from('rides').select('id').eq('rider_id', me.id).in('status', OPEN).limit(1));
$('again').onclick = safely(async () => {
  if (stars) await rows(supabase.from('ratings').insert({ ride_id: rideId, stars, comment: $('comment').value.trim() || null }));
  location.reload();
});

const open = await rows(supabase.from('rides').select('id').eq('rider_id', me.id).in('status', OPEN).limit(1));
if (open.length) { rideId = open[0].id; view('trip'); }
await safely(loadShortcuts)();

every(3000, async () => {
  if (!rideId) {
    const [next] = await findOpen();
    if (!next) return;
    rideId = next.id; view('trip'); await loadShortcuts();
  }
  const read = () => rows(supabase.from('rides').select('*').eq('id', rideId).single());
  let ride = await read();
  if (['requested', 'searching'].includes(ride.status)) { await rpc('advance_ride', { p_ride_id: rideId }); ride = await read(); }
  const live = OPEN.includes(ride.status);
  const assigned = ['accepted', 'arrived', 'in_progress'].includes(ride.status);
  if (last && last !== ride.status) notify(TEXT[ride.status]);
  last = ride.status;
  setPin(map, 'pickup', ride.pickup_lat, ride.pickup_lng, 'Pickup');
  setPin(map, 'drop', ride.drop_lat, ride.drop_lng, 'Destination');
  show('cancel', live && ride.status !== 'in_progress');
  show('again', !live); show('rate', ride.status === 'completed'); show('safety', assigned);
  $('steps').value = STEP[ride.status] ?? 0;
  $('status').textContent = TEXT[ride.status] + (ride.status === 'completed' ? `. Pay KES ${ride.final_fare} cash` : '');
  await syncChat(assigned ? rideId : null, me.id);
  if (!assigned) { removePin(map, 'car'); $('driver').textContent = ''; show('face', false); return; }
  const d = await rows(supabase.from('drivers').select('vehicle,plate,lat,lng').eq('profile_id', ride.driver_id).maybeSingle());
  const p = await rows(supabase.from('profiles').select('full_name,phone,avatar_url').eq('id', ride.driver_id).maybeSingle());
  if (!d || !p) return;
  $('driver').textContent = `${p.full_name}, ${d.vehicle}, ${d.plate}`;
  shareText = `My Kongo Rides trip: ${p.full_name}, ${d.vehicle}, plate ${d.plate}. Going to ${ride.drop_text}.` + (d.lat != null ? ` Driver location: https://maps.google.com/?q=${d.lat},${d.lng}` : '');
  if (p.avatar_url && $('face').getAttribute('src') !== p.avatar_url) $('face').src = p.avatar_url;
  show('face', !!p.avatar_url); show('call', !!p.phone);
  if (p.phone) $('call').href = `tel:${p.phone}`;
  if (d.lat != null) setPin(map, 'car', d.lat, d.lng, 'Driver');
});
