import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addSavedSearch,
  describeSavedSearch,
  encodeSavedSearches,
  MAX_SAVED_SEARCHES,
  normalizeSearchFilters,
  readSavedSearches,
  removeSavedSearch,
} from '../lib/saved-searches.ts';

const advanced = {
  make: 'Toyota', model: 'Corolla', min: '009000', max: '22000', fuel: 'Хибрид', city: 'Бургас',
  body: 'Седан', year: '2019', yearMax: '2023', mileageMin: '0', mileageMax: '110000',
  originCity: 'Несебър', radiusKm: '50', gearbox: 'Автоматична', emissionClass: 'Euro 6',
};

test('saves and restores all basic and advanced filters as browser storage data', () => {
  const operation = addSavedSearch([], advanced);
  assert.equal(operation.status, 'saved');
  const serialized = encodeSavedSearches(operation.searches);
  assert.deepEqual(readSavedSearches(serialized), [{ ...advanced, min: '9000' }]);
  assert.match(describeSavedSearch(operation.searches[0]).details, /2019 – 2023 г\./);
  assert.match(describeSavedSearch(operation.searches[0]).details, /до 50 км от Несебър/);
});

test('rejects empty filters, malformed persisted values, invalid option values, and inverted ranges', () => {
  assert.equal(addSavedSearch([], {}).status, 'empty');
  for (const candidate of [
    { ...advanced, make: [] },
    { ...advanced, model: 'a'.repeat(81) },
    { ...advanced, model: 'a\n' },
    { ...advanced, min: '1e3' },
    { ...advanced, max: '-3' },
    { ...advanced, fuel: 'Unknown' },
    { ...advanced, yearMax: '1800' },
    { ...advanced, radiusKm: '20' },
    { ...advanced, originCity: '' },
    { ...advanced, originCity: '__proto__' },
    { ...advanced, originCity: 'constructor' },
    { ...advanced, max: '50' },
    { ...advanced, year: '2024' },
    { ...advanced, mileageMin: '110001' },
  ]) assert.equal(normalizeSearchFilters(candidate), null, JSON.stringify(candidate));
});

test('bad storage falls back safely; unknown data is discarded', () => {
  assert.deepEqual(readSavedSearches(null), []);
  assert.deepEqual(readSavedSearches('bad JSON'), []);
  assert.deepEqual(readSavedSearches(' '.repeat(32001)), []);
  assert.deepEqual(readSavedSearches(JSON.stringify({version: 2, searches: [advanced]})), []);
  const storage = JSON.stringify({version: 1, searches: [null, 8, [], advanced, { ...advanced, extraneous: ['private'] }, { make: '' }, {make:'VW'}]});
  const result = readSavedSearches(storage);
  assert.equal(result.length, 2);
  assert.equal(result[0].extraneous, undefined);
  assert.equal(result[1].make, 'VW');
});

test('avoids equivalent searches and deletes just the selected filters', () => {
  const first = addSavedSearch([], advanced);
  assert.equal(addSavedSearch(first.searches, { ...advanced, model: '  COROLLA ', min: '9000' }).status, 'duplicate');
  const second = addSavedSearch(first.searches, { make: 'Mazda' });
  assert.deepEqual(removeSavedSearch(second.searches, first.searches[0]), [
    normalizeSearchFilters({ make: 'Mazda' }),
  ]);
});

test('limits saved searches to ten without evicting earlier ones', () => {
  const source = Array.from({ length: MAX_SAVED_SEARCHES + 2 }, (_, index) => ({ model: String(index) }));
  const current = readSavedSearches(JSON.stringify({version: 1, searches: source}));
  assert.equal(current.length, MAX_SAVED_SEARCHES);
  assert.equal(addSavedSearch(current, { make: 'Dacia' }).status, 'limit');
  assert.equal(current[0].model, '0');
});
