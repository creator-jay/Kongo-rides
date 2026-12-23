import test from 'node:test';
import assert from 'node:assert/strict';
import { canTransition, isActive, isTerminal } from '../js/rideStates.js';

test('driver moves a trip forward', () => {
  assert.ok(canTransition('accepted', 'arrived', 'driver'));
  assert.ok(canTransition('arrived', 'in_progress', 'driver'));
  assert.ok(canTransition('in_progress', 'completed', 'driver'));
});
test('rider may cancel only before the trip starts', () => {
  for (const s of ['searching', 'accepted', 'arrived'])
    assert.ok(canTransition(s, 'cancelled_by_rider', 'rider'));
  assert.equal(canTransition('in_progress', 'cancelled_by_rider', 'rider'), false);
});
test('driver may cancel from accepted and arrived', () => {
  assert.ok(canTransition('accepted', 'cancelled_by_driver', 'driver'));
  assert.ok(canTransition('arrived', 'cancelled_by_driver', 'driver'));
});
test('nobody leaves completed', () => {
  assert.equal(canTransition('completed', 'cancelled_by_rider', 'rider'), false);
  assert.equal(canTransition('completed', 'in_progress', 'driver'), false);
});
test('rider cannot mark arrived', () => assert.equal(canTransition('accepted', 'arrived', 'rider'), false));
test('active and finished states', () => {
  assert.ok(isActive('in_progress'));
  assert.equal(isActive('searching'), false);
  assert.ok(isTerminal('no_drivers_found'));
  assert.equal(isTerminal('accepted'), false);
});
