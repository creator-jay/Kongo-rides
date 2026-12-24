import { supabase } from './supabaseClient.js';
import { getProfile, signOut } from './auth.js';
import { $, say, rpc, rows, safely } from './ui.js';

$('out').onclick = signOut;
safely(async () => {
  const me = await getProfile();
  if (!me) return location.replace('index.html');
  const { data: { user } } = await supabase.auth.getUser();
  $('name').value = me.full_name; $('phone').value = me.phone ?? ''; $('email').value = user.email;
  if (me.avatar_url) $('photo').src = me.avatar_url;
  if (me.role === 'driver') {
    const d = await rows(supabase.from('drivers').select('category,vehicle,plate').eq('profile_id', me.id).single());
    $('category').value = d.category; $('vehicle').value = d.vehicle ?? ''; $('plate').value = d.plate ?? '';
    $('car').hidden = $('car').disabled = false;
  }
  const saveProfile = (values) => rows(supabase.from('profiles').update(values).eq('id', me.id));

  $('file').onchange = safely(async () => {
    const file = $('file').files[0];
    if (!file) return;
    if (file.size > 2097152) throw new Error('Choose a photo under 2 MB.');
    const bucket = supabase.storage.from('avatars');
    const { error } = await bucket.upload(`${me.id}/photo`, file, { upsert: true, contentType: file.type });
    if (error) throw error;
    const url = `${bucket.getPublicUrl(`${me.id}/photo`).data.publicUrl}?v=${Date.now()}`;
    await saveProfile({ avatar_url: url });
    $('photo').src = url; say('Photo saved.');
  });

  $('details').onsubmit = safely(async () => {
    await saveProfile({ full_name: $('name').value.trim(), phone: $('phone').value.trim() });
    if (me.role === 'driver') {
      await rows(supabase.from('drivers').update({ vehicle: $('vehicle').value.trim(), plate: $('plate').value.trim() }).eq('profile_id', me.id));
      await rpc('set_vehicle_category', { p_category: $('category').value });
    }
    say(me.role === 'driver' ? 'Saved. A new vehicle type needs approval before you go online.' : 'Saved.');
  });

  $('security').onsubmit = safely(async () => {
    const changes = {};
    if ($('email').value !== user.email) changes.email = $('email').value;
    if ($('password').value) changes.password = $('password').value;
    if (!Object.keys(changes).length) return say('Nothing to change.');
    const check = await supabase.auth.signInWithPassword({ email: user.email, password: $('current').value });
    if (check.error) throw new Error('Current password is wrong.');
    const { error } = await supabase.auth.updateUser(changes);
    if (error) throw error;
    $('password').value = $('current').value = '';
    say(changes.email ? 'Updated. Check your email to confirm the new address.' : 'Password updated.');
  });
})();
