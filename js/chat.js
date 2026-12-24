import { supabase } from './supabaseClient.js';
import { $, rows, safely } from './ui.js';
let current, seen;
// Call on every refresh; pass null to hide the chat
export async function syncChat(rideId, myId) {
  const box = $('chat');
  box.hidden = !rideId;
  if (!rideId) return;
  if (current !== rideId) { current = rideId; seen = null; $('log').replaceChildren(); }
  $('send').onsubmit = safely(async () => {
    const body = $('text').value.trim();
    if (!body) return;
    await rows(supabase.from('messages').insert({ ride_id: rideId, body }));
    $('text').value = '';
  });
  const list = await rows(supabase.from('messages').select('id,sender,body').eq('ride_id', rideId).order('id'));
  if (list.length === seen) return;
  if (seen !== null && list.at(-1)?.sender !== myId) navigator.vibrate?.(150);
  seen = list.length;
  $('log').replaceChildren(...list.map((m) => Object.assign(document.createElement('p'), { textContent: m.body, className: m.sender === myId ? 'me' : 'them' })));
}
