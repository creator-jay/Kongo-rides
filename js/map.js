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
