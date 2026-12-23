import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateFare } from '../js/fare.js';

const settings = { base_fare: 90, per_km: 30, per_min: 3, min_fare: 200 };

test('adds base, distance and time', () => assert.equal(estimateFare(5, 15, settings), 285));
test('applies the minimum fare', () => assert.equal(estimateFare(0.5, 2, settings), 200));
test('prices a longer trip', () => assert.equal(estimateFare(10, 30, settings), 480));
test('returns whole shillings', () => assert.equal(estimateFare(5.21, 15, settings), 291));
