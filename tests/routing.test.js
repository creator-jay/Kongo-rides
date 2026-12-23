import test from 'node:test';
import assert from 'node:assert/strict';
import { getRoute, RouteError } from '../js/routing.js';
const a = { lat: -1.286, lng: 36.817 }, b = { lat: -1.26, lng: 36.8 };
const reply = (routes) => async () => ({ json: async () => ({ routes }) });

test('converts metres and seconds', async () => {
  globalThis.fetch = reply([{ distance: 5200, duration: 900, geometry: { coordinates: [[36.8, -1.26]] } }]);
  const r = await getRoute(a, b);
  assert.deepEqual([r.distanceKm, r.durationMin, r.path[0]], [5.2, 15, [-1.26, 36.8]]);
});
test('rejects identical points', () => assert.rejects(getRoute(a, a), RouteError));
test('rejects when there is no route', async () => { globalThis.fetch = reply([]); await assert.rejects(getRoute(a, b), RouteError); });
