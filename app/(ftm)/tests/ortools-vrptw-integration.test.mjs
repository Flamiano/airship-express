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
const root = path.resolve(__dirname, '../../..');

function transpileTs(relativePath, mocks = {}) {
  const fullPath = path.resolve(root, relativePath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const mod = { exports: {} };
  const fn = vm.runInThisContext(`(function (exports, require, module) { ${outputText}\n})`, {
    filename: fullPath,
  });
  fn(
    mod.exports,
    (specifier) => {
      if (Object.prototype.hasOwnProperty.call(mocks, specifier)) return mocks[specifier];
      return cjsRequire(specifier);
    },
    mod
  );
  return mod.exports;
}

const optimizeLib = transpileTs('app/(ftm)/lib/optimize.ts');
const heuristicLib = transpileTs('app/(ftm)/lib/heuristicSolver.ts', {
  './optimize': optimizeLib,
});
const metroManilaGeo = transpileTs('app/(ftm)/lib/metroManilaGeo.ts');

function loadRouteHandler() {
  const ftmPythonOptimizerMock = {
    runFtmPythonOptimizer: async () => {
      throw Object.assign(
        new Error('Windows Application Control blocked the OR-Tools native library (WinError 4551).'),
        { status: 503 }
      );
    },
  };
  return transpileTs('app/(ftm)/api/optimize-route/route.ts', {
    'next/server': {
      NextResponse: {
        json: (body, init = {}) => ({ status: init.status || 200, body }),
      },
    },
    '../../lib/optimize': optimizeLib,
    '../../lib/heuristicSolver': heuristicLib,
    '../../lib/metroManilaGeo': metroManilaGeo,
    '../../lib/server/ftmPythonOptimizer': ftmPythonOptimizerMock,
  });
}

function makeReq(payload) {
  return { json: async () => payload };
}

test('rejects cargo exceeding total fleet capacity with HTTP 400 infeasible flag', async () => {
  const { POST } = loadRouteHandler();
  const res = await POST(
    makeReq({
      origin: { lat: 14.5995, lng: 120.9745 },
      destination: { lat: 14.5995, lng: 120.9745 },
      stops: [{ id: 's1', lat: 14.5547, lng: 121.0244, weightKg: 900 }],
      vehicleCount: 1,
      vehicleCapacityKg: 800,
      cargoWeightKg: 900,
    })
  );
  assert.equal(res.status, 400);
  assert.equal(res.body.infeasible, true);
  assert.match(res.body.error, /exceeds vehicle capacity/i);
});

test('rejects invalid time window bounds (end < start)', async () => {
  const { POST } = loadRouteHandler();
  const res = await POST(
    makeReq({
      origin: { lat: 14.5995, lng: 120.9745 },
      destination: { lat: 14.5995, lng: 120.9745 },
      stops: [
        {
          id: 's1',
          lat: 14.5547,
          lng: 121.0244,
          timeWindowStartMin: 120,
          timeWindowEndMin: 60,
        },
      ],
    })
  );
  assert.equal(res.status, 400);
});

test('returns 422 infeasible when time window cannot be met under supplied travel time', () => {
  const { solveHeuristic } = heuristicLib;
  assert.throws(
    () =>
      solveHeuristic(
        { lat: 14.5995, lng: 120.9745 },
        { lat: 14.651, lng: 121.032 },
        [
          {
            id: 's1',
            name: 'Makati Drop',
            lat: 14.5547,
            lng: 121.0244,
            serviceTimeMinutes: 10,
            timeWindowStartMin: 0,
            timeWindowEndMin: 15,
          },
        ],
        {
          distanceMatrix: [
            [0, 12, 18],
            [12, 0, 10],
            [18, 10, 0],
          ],
          durationMatrix: [
            [0, 35, 50],
            [35, 0, 28],
            [50, 28, 0],
          ],
        }
      ),
    /exceeds time window end/i
  );
});

test('multi-vehicle fallback keeps parcel pickup-before-delivery on same vehicle and computes utilization', () => {
  const { solveHeuristic } = heuristicLib;
  const result = solveHeuristic(
    { lat: 14.5995, lng: 120.9745 },
    { lat: 14.5995, lng: 120.9745 },
    [
      {
        id: 'p1-del',
        lat: 14.63,
        lng: 121.03,
        serviceTimeMinutes: 5,
        parcelEvents: [{ parcelId: 'parcel-A', kind: 'delivery', weightKg: 120 }],
      },
      {
        id: 'p1-pick',
        lat: 14.56,
        lng: 121.02,
        serviceTimeMinutes: 5,
        parcelEvents: [{ parcelId: 'parcel-A', kind: 'pickup', weightKg: 120 }],
      },
      {
        id: 'sup-stop',
        lat: 14.61,
        lng: 121.01,
        weightKg: 80,
        serviceTimeMinutes: 10,
      },
    ],
    {
      vehicleCount: 2,
      availableVehicles: [
        { id: 'VEH-1', capacityKg: 800, fuelEfficiencyKmPerL: 11 },
        { id: 'VEH-2', capacityKg: 800, fuelEfficiencyKmPerL: 11 },
      ],
      distanceMatrix: [
        [0, 8, 4, 5, 0],
        [8, 0, 6, 4, 8],
        [4, 6, 0, 5, 4],
        [5, 4, 5, 0, 5],
        [0, 8, 4, 5, 0],
      ],
      durationMatrix: [
        [0, 22, 12, 15, 0],
        [22, 0, 18, 12, 22],
        [12, 18, 0, 14, 12],
        [15, 12, 14, 0, 15],
        [0, 22, 12, 15, 0],
      ],
    }
  );

  assert.equal(result.isOrToolsOptimized, false);
  assert.equal(result.engine, 'heuristic-fallback');
  assert.equal(result.routes.length, 2);
  const parcelRoute = result.routes.find((r) => r.orderedStopIds.includes('p1-pick'));
  assert(parcelRoute, 'Expected a vehicle route for pickup');
  assert(parcelRoute.orderedStopIds.includes('p1-del'), 'Pickup and delivery must stay on the same vehicle');
  assert(
    parcelRoute.orderedStopIds.indexOf('p1-pick') < parcelRoute.orderedStopIds.indexOf('p1-del'),
    'Pickup must precede delivery'
  );
  assert.ok(result.fleetUtilizationPct > 0);
});

test('requireOrTools=true returns 503 instead of silently substituting fallback', async () => {
  const { POST } = loadRouteHandler();
  // Provide pre-mocked fetch for OSRM table & route
  const origFetch = global.fetch;
  global.fetch = async (url) => {
    const s = String(url);
    if (s.includes('/table/v1/driving/')) {
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            code: 'Ok',
            distances: [
              [0, 5000, 9000, 0],
              [5000, 0, 4000, 5000],
              [9000, 4000, 0, 9000],
              [0, 5000, 9000, 0],
            ],
            durations: [
              [0, 600, 1200, 0],
              [600, 0, 480, 600],
              [1200, 480, 0, 1200],
              [0, 600, 1200, 0],
            ],
          }),
      };
    }
    return { ok: false, status: 503, text: async () => '' };
  };

  try {
    const res = await POST(
      makeReq({
        origin: { lat: 14.5995, lng: 120.9745 },
        destination: { lat: 14.5995, lng: 120.9745 },
        stops: [
          { id: 's1', lat: 14.5547, lng: 121.0244 },
          { id: 's2', lat: 14.651, lng: 121.032 },
        ],
        requireOrTools: true,
      })
    );
    assert.equal(res.status, 503);
    assert.equal(res.body.code, 'ORTOOLS_UNAVAILABLE');
  } finally {
    global.fetch = origFetch;
  }
});
