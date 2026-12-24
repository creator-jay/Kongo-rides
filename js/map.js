const pins = new WeakMap();
export function createMap(id, center = [-1.286, 36.817]) {
  const map = L.map(id).setView(center, 14);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
  pins.set(map, {});
  return map;
}
export function setPin(map, key, lat, lng, label) {
  const all = pins.get(map);
  if (all[key]) all[key].setLatLng([lat, lng]);
  else all[key] = L.circleMarker([lat, lng], { radius: 9, color: '#000', fillColor: key === 'car' ? '#000' : '#38bdf8', fillOpacity: 1 })
    .bindTooltip(label).addTo(map);
}
export function removePin(map, key) {
  pins.get(map)[key]?.remove();
  delete pins.get(map)[key];
}

// Pulsing yellow dot for the person using the app
const dots = new WeakMap();
export function showMe(map, lat, lng) {
  if (dots.has(map)) return dots.get(map).setLatLng([lat, lng]);
  dots.set(map, L.marker([lat, lng], { icon: L.divIcon({ className: 'me-dot', iconSize: [18, 18] }), zIndexOffset: 1000 }).addTo(map).bindTooltip('You are here'));
}
