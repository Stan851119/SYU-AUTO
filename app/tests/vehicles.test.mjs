import {test} from 'node:test';
import assert from 'node:assert/strict';
import {catalog,fits,popular} from '../lib/vehicles.ts';
import {readSavedSearches,encodeSavedSearches} from '../lib/saved-searches.ts';

test('seed has no fabricated counts; inventory extends it and merges aliases',()=>{
  const rows=catalog([{make:"VW",model:"Golf"},{make:"Volkswagen",model:"GOLF"},{make:"Rare",model:"One"}]);
  for(const name of popular) assert.ok(rows.some(row=>row.name===name));
  assert.equal(rows.find(r=>r.name==="Volkswagen").models.find(m=>m.name==="Golf").count,2);
  assert.equal(rows.find(r=>r.name==="Tesla").count,0);
  assert.equal(rows.find(r=>r.name==="Rare").count,1);
});
test('saved pairs keep models scoped to their make',()=>{
  const vehicles=[{make:"Tesla",model:"Model 3"},{make:"BMW",model:"X5"}];
  const [stored]=readSavedSearches(encodeSavedSearches([{vehicles}]));
  assert.deepEqual(stored.vehicles,vehicles);
  const match=(make,model)=>stored.vehicles.some(v=>fits({make,model},v));
  assert.ok(match("tesla","Model 3")&&match("BMW","X5"));
  assert.ok(!match("BMW","Model 3")&&!match("Tesla","Model Y"));
  assert.ok(fits({make:"Skoda",model:"Superb"},{make:"Škoda",model:""}));
  assert.deepEqual(readSavedSearches(encodeSavedSearches([{vehicles:[null]}])),[]);
});
