import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '@google/genai';
import { finalError } from '../server/lib/gemini.js';

const daily = () => new ApiError({ message: 'Quota exceeded: requests per day', status: 429 });
const busy = () => new ApiError({ message: 'The model is overloaded', status: 503 });
const MODELS = ['primary', 'fallback'];

test('daily quota only when every model is out for the day', () => {
  const err = finalError(daily(), { models: MODELS, outOfQuota: new Set(MODELS) });
  assert.equal(err.code, 'daily-quota');
  assert.equal(err.status, 503);
});

test('primary busy, fallback out for the day: a passing overload, not a day-long lockout', () => {
  const err = finalError(daily(), { models: MODELS, outOfQuota: new Set(['fallback']) });
  assert.equal(err.code, null);
  assert.equal(err.status, 503);
  assert.match(err.message, /try again in a minute/);
});

test('primary out for the day, fallback busy: also a passing overload', () => {
  const err = finalError(busy(), { models: MODELS, outOfQuota: new Set(['primary']) });
  assert.equal(err.code, null);
  assert.equal(err.status, 503);
});

test('a single configured model out for the day is the daily quota', () => {
  assert.equal(
    finalError(daily(), { models: ['primary'], outOfQuota: new Set(['primary']) }).code,
    'daily-quota',
  );
});
