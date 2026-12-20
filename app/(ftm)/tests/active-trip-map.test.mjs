import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
const module = { exports: {} };
const source = fs.readFileSync(new URL('../lib/activeTripMap.ts', import.meta.url), 'utf8');
vm.runInThisContext(`(function(exports,module){${ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText}\n})`)(module.exports,module);
const { buildActiveTripMapState: project, isActiveMapTrip } = module.exports;
const trip = { id: 'T1', status: 'In Transit', vehicle_id: 'V1', driver_id: 'D1' };
const vehicle = { id: 'V1' }, driver = { id: 'D1', role: 'driver' };
const workflow = { is_active_trip: true, display_status: 'In Transit', stops: [], active_stops: [], active_return_tasks: [] };
const map = (t = trip, w = workflow, v = vehicle, d = driver, a = null, p = null) => project(t,w,v,d,a,p);
test('both map consumers accept only the backend eligibility flag', () => {
  for (const file of ['../(pages)/ftm-dashboard/components/MapSection.tsx', '../(pages)/vrds/missions/page.tsx']) {
    assert.match(fs.readFileSync(new URL(file, import.meta.url), 'utf8'), /filter\(.*isActiveMapTrip/);
  }
  assert.equal(isActiveMapTrip(map()), true);
  assert.equal(isActiveMapTrip(trip), false);
});
test('pending, unapproved, unassigned, closed and unactivated trips are excluded', () => {
  for (const status of ['Pending', 'Pending Approval', 'Unassigned', 'Draft', 'Cancelled', 'Completed', 'Returned', 'Returned to Origin', 'Delivered']) assert.equal(map({...trip,status}).active_map_eligible,false,status);
  assert.equal(map({...trip,driver_id:null}).active_map_eligible,false);
  assert.equal(map(trip,workflow,null).active_map_eligible,false);
  assert.equal(map(trip,workflow,vehicle,{...driver,role:'admin'}).active_map_eligible,false);
  for (const status of ['pending','unapproved','cancelled','completed']) assert.equal(map(trip,workflow,vehicle,driver,{vehicle_id:'V1',driver_id:'D1',status}).active_map_eligible,false);
  for (const status of ['draft','optimized','pending','planned']) assert.equal(map(trip,workflow,vehicle,driver,null,{status}).active_map_eligible,false);
  assert.equal(map(trip,{...workflow,is_active_trip:false}).active_map_eligible,false);
  assert.equal(map(trip,workflow,vehicle,driver,{vehicle_id:'V2',driver_id:'D1',status:'assigned'}).active_map_eligible,false);
});
test('exceptions retain unaffected stops, substitute authorized return and invalidate old route', () => {
  const unaffected = {name:'Customer B',status:'upcoming',lat:14,lng:121};
  const affected = {name:'Failed customer',status:'failed',hidden_from_active_deliveries:true};
  const w = {...workflow,stops:[unaffected,affected],active_stops:[unaffected],active_return_tasks:[{return_destination:{name:'Warehouse',lat:15,lng:120}}]};
  const result = map(trip,w);
  assert.equal(result.active_map_eligible,true);
  assert.deepEqual(result.active_map_stops.map(s=>s.name),['Customer B','Warehouse']);
  assert.equal(result.active_map_route_changed,true);
  assert.equal(w.stops.length,2);
});
