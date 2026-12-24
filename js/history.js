import { supabase } from './supabaseClient.js';
import { getProfile } from './auth.js';
import { $, say, rows, safely } from './ui.js';

safely(async () => {
  const me = await getProfile();
  if (!me) return location.replace('index.html');
  const rides = await rows(supabase.from('rides').select('*')
    .in('status', ['completed', 'cancelled_by_rider', 'cancelled_by_driver'])
    .order('requested_at', { ascending: false }));
  say(rides.length ? '' : 'No trips yet.');
  $('list').replaceChildren(...rides.map((r) => {
    const li = document.createElement('li');
    const fare = r.status === 'completed' ? `KES ${r.final_fare}` : r.status.replaceAll('_', ' ').replace('rider', 'client');
    li.textContent = `${new Date(r.requested_at).toLocaleString('en-KE')}: ${r.pickup_text} to ${r.drop_text}. ${fare}`;
    return li;
  }));
})();
