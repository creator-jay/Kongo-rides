export class RouteError extends Error {}

const metres = (a, b) => Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos(a.lat * Math.PI / 180)) * 111320;

// Public OSRM demo server: development only
export async function getRoute(from, to) {
  if (metres(from, to) < 50) throw new RouteError('Pickup and destination are the same place.');
  const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`);
  const route = (await res.json()).routes?.[0];
  if (!route) throw new RouteError('No road route found.');
  return {
    distanceKm: route.distance / 1000,
    durationMin: route.duration / 60,
    path: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
  };
}
