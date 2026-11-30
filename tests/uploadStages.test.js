import { test } from 'node:test';
import assert from 'node:assert/strict';
import { uploadStage } from '../src/lib/uploadStages.js';

test('upload stages by elapsed time', () => {
  assert.equal(uploadStage(0), 'Reading your PDF…');
  assert.equal(uploadStage(2999), 'Reading your PDF…');
  assert.equal(uploadStage(3000), 'Finding topics, quizzes and exam dates…');
  assert.equal(uploadStage(7000), 'Checking every date against the PDF…');
  assert.equal(uploadStage(60_000), 'Checking every date against the PDF…');
});
