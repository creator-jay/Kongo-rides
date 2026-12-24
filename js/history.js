import { supabase } from './supabaseClient.js';
import { getProfile } from './auth.js';
import { $, say, rows, safely } from './ui.js';

safely(async () => {
  const me = await getProfile();
  if (!me) return location.replace('index.html');
  const driver = me.role === 'driver';
  const rides = await rows(supabase.from('rides').select('*')
    .eq(driver ? 'driver_id' : 'rider_id', me.id)
    .in('status', ['completed', 'cancelled_by_rider', 'cancelled_by_driver'])
    .order('requested_at', { ascending: false }));
  const ratings = await rows(supabase.from('ratings').select('ride_id,stars'));
  const types = await rows(supabase.from('ride_categories').select('code,name'));
  const names = new Map(types.map((t) => [t.code, t.name]));
  const stars = new Map(ratings.map((r) => [r.ride_id, r.stars]));
  const done = rides.filter((r) => r.status === 'completed');
  const total = (list) => list.reduce((sum, r) => sum + (r.final_fare ?? 0), 0);

  if (driver) {
    const today = done.filter((r) => new Date(r.completed_at).toDateString() === new Date().toDateString());
    const mine = done.map((r) => stars.get(r.id)).filter(Boolean);
    const average = mine.length ? (mine.reduce((a, b) => a + b, 0) / mine.length).toFixed(1) + ' ★' : 'no ratings yet';
    say(`Today: KES ${total(today)} from ${today.length} trips. All time: KES ${total(done)} from ${done.length} trips. Rating: ${average}.`);
  } else {
    say(rides.length ? `${done.length} completed trips, KES ${total(done)} spent.` : 'No trips yet.');
  }

  $('list').replaceChildren(...rides.map((r) => {
    const li = document.createElement('li');
    const line = (tag, text) => li.append(Object.assign(document.createElement(tag), { textContent: text }));
    const finished = r.status === 'completed';
    const route = `${r.pickup_text.split(',')[0]} to ${r.drop_text.split(',')[0]}`;
    const when = new Date(r.requested_at).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' });
    const fare = finished ? `KES ${r.final_fare}` : r.status.replaceAll('_', ' ').replace('rider', 'client');
    line('strong', route);
    line('p', `${when} · ${names.get(r.category)} · ${r.est_distance_km} km`);
    line('p', fare + (stars.has(r.id) ? ` · ${stars.get(r.id)} ★` : ''));
    if (finished) {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'chip', textContent: 'Share receipt' });
      b.onclick = safely(async () => {
        const text = `Kongo Rides receipt\n${when}\n${names.get(r.category)}: ${route}\nPaid: KES ${r.final_fare} (cash)`;
        if (navigator.share) await navigator.share({ text }).catch(() => {});
        else { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; }
      });
      li.append(b);
    }
    return li;
  }));
})();
