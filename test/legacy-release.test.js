import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('release metadata fits the legacy updater limit', () => {
  const bytes = readFileSync(new URL('../public/release.json', import.meta.url));
  assert.ok(bytes.length <= 4096, 'Keep long changelogs separate from release.json');
  const release = JSON.parse(bytes.toString('utf8'));
  assert.match(release.version, /^\d+\.\d+\.\d+$/);
  assert.ok(Array.isArray(release.notes));
  assert.ok(release.notes.every(note => typeof note === 'string'));
});
