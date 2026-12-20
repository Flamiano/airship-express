import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const cjsRequire = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const helperPath = path.resolve(__dirname, '../lib/tripWorkflow.ts');
const source = fs.readFileSync(helperPath, 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const wf = { exports: {} };
const loadModule = vm.runInThisContext(`(function (exports, require, module) { ${outputText}\n})`, {
  filename: helperPath,
});
loadModule(wf.exports, cjsRequire, wf);

const {
  stripStopMeta,
  deriveTripWorkflowState,
  isTripActiveWorkflow,
  isTripReturningWorkflow,
  isTripReturnedWorkflow,
  isTripCancelledWorkflow,
  isTripMissingWorkflow,
  isTripClosedHistoryWorkflow,
} = wf.exports;

function makeStopEvent(statusText, meta, createdAt = '2026-12-12T08:00:00Z') {
  return {
    status: statusText,
    remarks: `${statusText} [stop_meta:${JSON.stringify(meta)}]`,
    created_at: createdAt,
  };
}

test('pre-pickup cancellation cancels linked pickup + drop-off and preserves unaffected multi-item legs', () => {
  const stops = [
    { sequence: 1, stop_type: 'pickup', name: 'Warehouse A', address: 'Manila', parcel_ids: ['p-1'], status: 'upcoming' },
    { sequence: 2, stop_type: 'dropoff', name: 'Customer A', address: 'QC', parcel_ids: ['p-1'], status: 'upcoming' },
    { sequence: 3, stop_type: 'pickup', name: 'Warehouse B', address: 'Pasig', parcel_ids: ['p-2'], status: 'upcoming' },
    { sequence: 4, stop_type: 'dropoff', name: 'Customer B', address: 'Makati', parcel_ids: ['p-2'], status: 'upcoming' },
  ];

  // Single-item pre-pickup cancel moves whole trip out of active and into history
  const singleStops = stops.slice(0, 2);
  const singleEvents = [
    makeStopEvent('Pickup Cancelled', {
      stop_sequence: 1,
      stop_type: 'pickup',
      status: 'cancelled',
      issue_type: 'weather',
      failure_reason: 'Heavy flooding on access road',
      completed_at: '2026-12-12T08:15:00Z',
    }),
    makeStopEvent('Drop-off Auto-Cancelled', {
      stop_sequence: 2,
      stop_type: 'dropoff',
      status: 'cancelled',
      issue_type: 'weather',
      failure_reason: 'Cancelled automatically because linked Pickup Stop #1 was cancelled',
      completed_at: '2026-12-12T08:15:01Z',
    }),
  ];
  const singleTrip = { id: 'trip-cancel-1', status: 'Cancelled', progress: 100 };
  const singleWf = deriveTripWorkflowState(singleTrip, singleStops, singleEvents);

  assert.equal(singleWf.display_status, 'Cancelled');
  assert.equal(singleWf.is_active_trip, false);
  assert.equal(singleWf.active_stops.length, 0);
  assert.equal(singleWf.archived_stops.length, 2);
  assert.equal(singleWf.outcome_summary.cancellation_reason, 'Heavy flooding on access road');
  assert.equal(isTripCancelledWorkflow({ ...singleTrip, ...singleWf }), true);
  assert.equal(isTripClosedHistoryWorkflow({ ...singleTrip, ...singleWf }), true);

  // Multi-item partial cancel keeps stops 3 & 4 active
  const multiTrip = { id: 'trip-partial-cancel', status: 'Pickup Assigned', progress: 25 };
  const multiWf = deriveTripWorkflowState(multiTrip, stops, singleEvents);
  assert.equal(multiWf.is_active_trip, true);
  assert.deepEqual(
    multiWf.active_stops.map((s) => s.sequence),
    [3, 4]
  );
});

test('post-pickup delivery failure removes only affected drop-off, keeps completed pickup as Returning, and tracks active return task', () => {
  const stops = [
    { sequence: 1, stop_type: 'pickup', name: 'Binondo Hub', address: 'Manila', parcel_ids: ['p-10'], status: 'completed', completed_at: '2026-12-12T07:30:00Z' },
    { sequence: 2, stop_type: 'dropoff', name: 'Buyer X', address: 'Cavite', parcel_ids: ['p-10'], status: 'failed' },
    { sequence: 3, stop_type: 'pickup', name: 'Pasig Hub', address: 'Pasig', parcel_ids: ['p-20'], status: 'completed', completed_at: '2026-12-12T07:50:00Z' },
    { sequence: 4, stop_type: 'dropoff', name: 'Buyer Y', address: 'Taguig', parcel_ids: ['p-20'], status: 'upcoming' },
  ];
  const events = [
    makeStopEvent('Delivery Attempt Failed', {
      stop_sequence: 2,
      stop_type: 'dropoff',
      status: 'failed',
      issue_type: 'recipient_refused',
      return_state: 'pending_return',
      failure_reason: 'Recipient rejected damaged outer box',
      return_location: { sequence: 1, name: 'Binondo Hub', address: 'Manila', latitude: 14.6, longitude: 120.97 },
      affected_parcel_ids: ['p-10'],
    }),
  ];

  const wfState = deriveTripWorkflowState(
    { id: 'trip-ret-1', status: 'Delayed', progress: 50, pickup_status: 'confirmed' },
    stops,
    events
  );

  const pickup1 = wfState.stops.find((s) => s.sequence === 1);
  const drop2 = wfState.stops.find((s) => s.sequence === 2);

  assert.equal(pickup1.status, 'completed');
  assert.equal(pickup1.item_return_state, 'returning');
  assert.equal(drop2.hidden_from_active_deliveries, true);
  assert.equal(wfState.has_active_returns, true);
  assert.equal(wfState.active_return_tasks.length, 1);
  assert.equal(wfState.active_return_tasks[0].return_destination.name, 'Binondo Hub');
  assert.equal(wfState.display_status, 'Returning');
  assert.equal(wfState.is_active_trip, true);
  // Unaffected drop-off #4 stays in active_stops while failed drop-off #2 is removed
  assert.deepEqual(
    wfState.active_stops.map((s) => s.sequence),
    [1, 3, 4]
  );
  assert.equal(isTripReturningWorkflow(wfState), true);
  assert.equal(isTripActiveWorkflow(wfState), true);
});

test('verified Return to Origin (scanned or controlled fallback) closes trip and records evidence in history', () => {
  const stops = [
    { sequence: 1, stop_type: 'pickup', name: 'Binondo Hub', address: 'Manila', parcel_ids: ['p-10'], status: 'completed' },
    { sequence: 2, stop_type: 'dropoff', name: 'Buyer X', address: 'Cavite', parcel_ids: ['p-10'], status: 'failed' },
  ];
  const fallbackEvents = [
    makeStopEvent('Return Confirmed', {
      stop_sequence: 2,
      stop_type: 'dropoff',
      status: 'returned',
      return_state: 'returned',
      returned_parcel_ids: ['p-10'],
      receiver_name: 'Ana Cruz (Warehouse Supervisor)',
      receiver_confirmed: true,
      driver_confirmed: true,
      proof_url: 'https://cdn.example/return-photo.jpg',
      scan_result: 'fallback',
      scan_unavailable: true,
      scan_fallback_reason: 'Barcode label torn in transit rain',
      completed_at: '2026-12-12T10:20:00Z',
      failure_reason: 'Recipient unreachable',
      return_info: {
        confirmed_at: '2026-12-12T10:20:00Z',
        receiver_name: 'Ana Cruz (Warehouse Supervisor)',
        proof_url: 'https://cdn.example/return-photo.jpg',
        scan_result: 'fallback',
        scan_fallback_reason: 'Barcode label torn in transit rain',
        delivery_issue_reason: 'Recipient unreachable',
        returned_parcel_ids: ['p-10'],
      },
    }),
  ];

  const baseTrip = { id: 'trip-ret-done', status: 'Delayed', progress: 100 };
  const wfState = deriveTripWorkflowState(baseTrip, stops, fallbackEvents);
  const merged = { ...baseTrip, ...wfState };

  assert.equal(wfState.display_status, 'Returned to Origin');
  assert.equal(wfState.is_active_trip, false);
  assert.equal(wfState.has_active_returns, false);
  assert.equal(wfState.outcome_summary.return_receiver_name, 'Ana Cruz (Warehouse Supervisor)');
  assert.equal(wfState.outcome_summary.return_proof_url, 'https://cdn.example/return-photo.jpg');
  assert.equal(wfState.outcome_summary.scan_fallback_reason, 'Barcode label torn in transit rain');
  assert.deepEqual(wfState.outcome_summary.returned_parcel_ids, ['p-10']);
  assert.equal(isTripReturnedWorkflow(merged), true);
  assert.equal(isTripActiveWorkflow(merged), false);
  assert.equal(isTripClosedHistoryWorkflow(merged), true);
});

test('missing parcel incident tracks missing_parcel_ids separately from remaining returnable items', () => {
  const stops = [
    { sequence: 1, stop_type: 'pickup', name: 'Main Depot', parcel_ids: ['p-missing', 'p-intact'], status: 'completed' },
    { sequence: 2, stop_type: 'dropoff', name: 'Client Z', parcel_ids: ['p-missing', 'p-intact'], status: 'failed' },
  ];
  const events = [
    makeStopEvent('Missing Parcel Incident', {
      stop_sequence: 2,
      stop_type: 'dropoff',
      status: 'failed',
      issue_type: 'missing_parcel',
      return_state: 'pending_return',
      missing_parcel_ids: ['p-missing'],
      affected_parcel_ids: ['p-missing', 'p-intact'],
      failure_reason: '1 of 2 boxes missing upon unloading',
      return_info: {
        missing_parcel_ids: ['p-missing'],
        return_parcel_ids: ['p-intact'],
      },
    }),
  ];

  const wfState = deriveTripWorkflowState({ id: 'trip-missing-split', status: 'Delayed', progress: 50 }, stops, events);
  assert.equal(wfState.has_active_returns, true);
  assert.deepEqual(wfState.active_return_tasks[0].missing_parcel_ids, ['p-missing']);
  assert.deepEqual(wfState.active_return_tasks[0].parcel_ids, ['p-intact']);
  assert.deepEqual(wfState.outcome_summary.missing_parcel_ids, ['p-missing']);
  assert.deepEqual(wfState.outcome_summary.returned_parcel_ids, []);

  // All-missing case closes without false Return to Origin state
  const allMissingEvents = [
    makeStopEvent('Missing Parcel Incident', {
      stop_sequence: 2,
      stop_type: 'dropoff',
      status: 'failed',
      issue_type: 'missing_parcel',
      return_state: 'missing_reported',
      missing_parcel_ids: ['p-missing', 'p-intact'],
      failure_reason: 'Parcel lost in transit',
    }),
  ];
  const closedMissing = deriveTripWorkflowState({ id: 'trip-all-missing', status: 'Delayed', progress: 100 }, stops, allMissingEvents);
  assert.equal(closedMissing.display_status, 'Missing Parcel Reported');
  assert.equal(closedMissing.is_active_trip, false);
  assert.equal(isTripMissingWorkflow(closedMissing), true);
  assert.equal(isTripClosedHistoryWorkflow(closedMissing), true);
});

test('legacy pre-pickup failure on all stops with pending pickup is treated as Cancelled', () => {
  const trip = {
    id: 'TRIP-BK-35e3f1f2-1c4b-4786-8a8a-93fee40c2d06',
    status: 'Delayed',
    progress: 99,
    pickup_status: 'pending',
    delay_reason: '[PREMISES_CLOSED] Customer Unavailable / Premises Closed',
  };
  const stops = [
    { sequence: 1, name: 'Airship Express Hub - Binondo, Manila', parcel_ids: [], status: 'failed' },
    { sequence: 2, name: 'Final Destination', parcel_ids: [], status: 'failed' },
  ];
  const events = [
    makeStopEvent('Stop Failed', {
      stop_sequence: 1,
      stop_type: 'pickup',
      status: 'failed',
      issue_type: 'other',
      failure_reason: "Late delivery's",
    }),
    makeStopEvent('Stop Failed', {
      stop_sequence: 2,
      stop_type: 'dropoff',
      status: 'failed',
      issue_type: 'premises_closed',
      failure_reason: 'Customer Unavailable / Premises Closed',
    }),
  ];

  const wfState = deriveTripWorkflowState(trip, stops, events);
  const merged = { ...trip, ...wfState };
  assert.equal(wfState.display_status, 'Cancelled');
  assert.equal(wfState.is_active_trip, false);
  assert.equal(wfState.active_stops.length, 0);
  assert.equal(isTripCancelledWorkflow(merged), true);
  assert.equal(isTripClosedHistoryWorkflow(merged), true);
  assert.equal(wfState.outcome_summary.cancellation_reason, "Late delivery's");
});

test('stripStopMeta removes embedded [stop_meta] JSON markers cleanly', () => {
  assert.equal(
    stripStopMeta('Stop #2 returned [stop_meta:{"status":"returned","return_state":"returned"}]'),
    'Stop #2 returned'
  );
  assert.equal(stripStopMeta(null), '');
});
