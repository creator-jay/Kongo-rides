import { getProfile } from './auth.js';
import { $, say, rpc, every } from './ui.js';

const row = (...cells) => {
  const tr = document.createElement('tr');
  tr.append(...cells.map((c) => { const td = document.createElement('td'); td.append(c ?? ''); return td; }));
  return tr;
};
if (!(await getProfile())) location.replace('index.html');
every(10000, async () => {
  const data = await rpc('admin_overview');
  say('');
  $('totals').textContent = `${data.clients} clients, ${data.trips} completed trips, KES ${data.fares} in fares`;
  $('drivers').replaceChildren(...data.drivers.map((d) => {
    const b = document.createElement('button');
    b.className = 'chip'; b.textContent = d.approved ? 'Suspend' : 'Approve';
    b.onclick = async () => {
      try { await rpc('admin_set_approved', { p_driver: d.id, p_approved: !d.approved }); b.textContent = 'Saved'; } catch (e) { say(e.message); }
    };
    return row(`${d.name}, ${d.phone ?? ''}`, `${d.category.replace('_', ' ')}, ${d.plate ?? ''}`, d.online ? 'Online' : 'Offline', b);
  }));
  $('rides').replaceChildren(...data.rides.map((r) => row(new Date(r.requested_at).toLocaleString('en-KE'),
    `${r.pickup_text} to ${r.drop_text}`, r.status.replaceAll('_', ' ').replace('rider', 'client'), `KES ${r.final_fare ?? r.est_fare}`)));
});
