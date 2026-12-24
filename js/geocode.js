let last = 0;
export async function searchPlace(query, country = 'ke') {
  const wait = last + 1000 - Date.now();
  last = Date.now() + Math.max(wait, 0);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&countrycodes=${country}&limit=5&q=${encodeURIComponent(query)}`);
  if (!res.ok) throw new Error('Search failed. Tap the map instead.');
  return (await res.json()).map((p) => ({ lat: +p.lat, lng: +p.lon, label: p.display_name }));
}
