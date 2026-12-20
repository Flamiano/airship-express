import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { runInThisContext } from "node:vm";
import { fileURLToPath } from "node:url";
import * as ts from "typescript";

function loadTypeScriptModule(modulePath, dependencies) {
  const source = readFileSync(modulePath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const targetModule = { exports: {} };
  const loadModule = runInThisContext(
    `(function (exports, require, module) { ${outputText}\n})`,
    { filename: modulePath }
  );
  loadModule(
    targetModule.exports,
    (name) => {
      if (Object.hasOwn(dependencies, name)) return dependencies[name];
      throw new Error(`Unexpected dependency: ${name}`);
    },
    targetModule
  );
  return targetModule.exports;
}

const directory = path.dirname(fileURLToPath(import.meta.url));
const optimizePath = path.resolve(directory, "../lib/optimize.ts");
const optimizeHelpers = loadTypeScriptModule(optimizePath, {});
const heuristicPath = path.resolve(directory, "../lib/heuristicSolver.ts");
const { solveHeuristic } = loadTypeScriptModule(heuristicPath, { "./optimize": optimizeHelpers });
const geoPath = path.resolve(directory, "../lib/metroManilaGeo.ts");
const { isWithinMetroManila } = loadTypeScriptModule(geoPath, {});
const pythonScriptPath = path.resolve(directory, "../lib/server/python/optimize.py");

function runPythonOptimize(payload) {
  const command = process.env.PYTHON_EXECUTABLE || (process.platform === "win32" ? "py" : "python3");
  const args = process.platform === "win32" && !process.env.PYTHON_EXECUTABLE ? ["-3", pythonScriptPath] : [pythonScriptPath];
  const proc = spawnSync(command, args, {
    input: JSON.stringify(payload),
    encoding: "utf8",
    timeout: 20_000,
  });
  if (proc.error) throw proc.error;
  if (proc.status !== 0) {
    throw new Error(`Python OR-Tools exited with ${proc.status}: ${proc.stderr}`);
  }
  return JSON.parse(proc.stdout);
}

// Scrambled 5-stop + hub-pickup Metro Manila problem with realistic road matrix (miles & minutes)
const scrambledStops = [
  {
    id: "hub-pickup",
    name: "Binondo Hub Pickup",
    lat: 14.5995,
    lng: 120.9745,
    kind: "pickup",
    serviceTimeMinutes: 5,
    parcelEvents: [
      { parcelId: "p1", kind: "pickup", weightKg: 2 },
      { parcelId: "p2", kind: "pickup", weightKg: 3 },
      { parcelId: "p3", kind: "pickup", weightKg: 4 },
      { parcelId: "p4", kind: "pickup", weightKg: 1.5 },
    ],
  },
  { id: "far-south", name: "Alabang", lat: 14.4216, lng: 121.0413, kind: "delivery", serviceTimeMinutes: 5, parcelEvents: [{ parcelId: "p1", kind: "delivery", weightKg: 2 }] },
  { id: "far-north", name: "Novaliches", lat: 14.7285, lng: 121.0419, kind: "delivery", serviceTimeMinutes: 5, parcelEvents: [{ parcelId: "p2", kind: "delivery", weightKg: 3 }] },
  { id: "makati", name: "Makati CBD", lat: 14.5547, lng: 121.0244, kind: "delivery", serviceTimeMinutes: 5, parcelEvents: [{ parcelId: "p3", kind: "delivery", weightKg: 4 }] },
  { id: "ermita", name: "Ermita", lat: 14.5832, lng: 120.9822, kind: "delivery", serviceTimeMinutes: 5, parcelEvents: [{ parcelId: "p4", kind: "delivery", weightKg: 1.5 }] },
];

// Nodes: 0=origin(Binondo), 1=hub-pickup, 2=far-south, 3=far-north, 4=makati, 5=ermita, 6=dest(Binondo)
const sampleDistMatrix = [
  [0, 0, 16, 12, 6, 1.8, 0],
  [0, 0, 16, 12, 6, 1.8, 0],
  [16, 16, 0, 26, 11, 14.5, 16],
  [12, 12, 26, 0, 16, 12.5, 12],
  [6, 6, 11, 16, 0, 4.5, 6],
  [1.8, 1.8, 14.5, 12.5, 4.5, 0, 1.8],
  [0, 0, 16, 12, 6, 1.8, 0],
];
const sampleDurMatrix = [
  [0, 0, 40, 32, 18, 7, 0],
  [0, 0, 40, 32, 18, 7, 0],
  [40, 40, 0, 68, 25, 36, 40],
  [32, 32, 68, 0, 42, 34, 32],
  [18, 18, 25, 42, 0, 14, 18],
  [7, 7, 36, 34, 14, 0, 7],
  [0, 0, 40, 32, 18, 7, 0],
];

test("Python OR-Tools optimizes scrambled Metro Manila stops across all 4 modes with ROUTING_OPTIMAL and leg metrics", () => {
  const baselineDistMi = 0 + 16 + 26 + 16 + 4.5 + 1.8; // 64.3 mi
  for (const mode of ["fastest", "shortest", "fuel", "balanced"]) {
    const result = runPythonOptimize({
      origin: { lat: 14.5995, lng: 120.9745 },
      destination: { lat: 14.5995, lng: 120.9745 },
      stops: scrambledStops,
      vehicleCount: 1,
      cargoWeightKg: 10.5,
      vehicleCapacityKg: 800,
      optimizationMode: mode,
      distanceMatrix: sampleDistMatrix,
      durationMatrix: sampleDurMatrix,
    });

    assert.equal(result.engine, "or-tools");
    assert.equal(result.isOrToolsOptimized, true);
    assert.equal(result.solverMetadata.status, "ROUTING_OPTIMAL");
    assert.ok(result.distanceMi < baselineDistMi, `Expected ${mode} (${result.distanceMi}) < baseline (${baselineDistMi})`);
    assert.equal(result.orderedStopIds[0], "hub-pickup", "Hub pickup must stay before all deliveries");
    assert.ok(optimizeHelpers.hasValidParcelEventOrder(scrambledStops, result.orderedStopIds));

    const route = result.routes[0];
    assert.equal(route.stopSchedule.length, scrambledStops.length);
    for (const item of route.stopSchedule) {
      assert.equal(typeof item.distanceFromPrevKm, "number");
      assert.equal(typeof item.travelMinutesFromPrev, "number");
      assert.ok(item.distanceFromPrevKm >= 0);
      assert.ok(item.travelMinutesFromPrev >= 0);
    }
    assert.ok(route.stopSchedule.some((item) => item.distanceFromPrevKm > 0));
    assert.equal(typeof route.returnToDestinationKm, "number");
    assert.equal(typeof route.returnToDestinationMin, "number");
    assert.ok(route.returnToDestinationKm > 0);
  }
});

test("optimize-route preserves baselineStopIds across re-optimizations and uses scalar cost in balanced mode", async () => {
  const routePath = path.resolve(directory, "../api/optimize-route/route.ts");
  let mockSolverOrder = ["s1", "s2"];
  let shouldFailOrTools = false;

  const { POST } = loadTypeScriptModule(routePath, {
    "next/server": {
      NextResponse: {
        json: (body, init = {}) => ({ body, status: init.status || 200 }),
      },
    },
    "../../lib/optimize": optimizeHelpers,
    "../../lib/metroManilaGeo": { isWithinMetroManila },
    "../../lib/heuristicSolver": { solveHeuristic },
    "../../lib/server/ftmPythonOptimizer": {
      runFtmPythonOptimizer: async () => {
        if (shouldFailOrTools) throw new Error("Simulated OR-Tools outage");
        return {
          engine: "or-tools",
          isOrToolsOptimized: true,
          orderedStopIds: mockSolverOrder,
          routes: [
            {
              vehicleId: "veh-1",
              orderedStopIds: mockSolverOrder,
              distanceMi: 10,
              etaMinutes: 25,
              stopSchedule: mockSolverOrder.map((id, i) => ({
                stopId: id,
                sequence: i + 1,
                arrivalMin: i * 10,
                departureMin: i * 10 + 5,
                serviceTimeMin: 5,
                distanceFromPrevKm: i === 0 ? 5 : 4,
                travelMinutesFromPrev: i === 0 ? 10 : 8,
              })),
              returnToDestinationKm: 3,
              returnToDestinationMin: 7,
            },
          ],
          vehiclesUsed: 1,
          fleetUtilizationPct: 12,
          solverMetadata: { solver: "Google OR-Tools", formulation: "CVRP-PDPTW-VRPTW", status: "ROUTING_OPTIMAL" },
        };
      },
    },
  });

  // Mock OSRM matrix is indexed by submitted coordinate order (node 1 = first submitted stop, node 2 = second submitted stop)
  let distM = [
    [0, 5, 5, 0],
    [0, 0, 100, 0],
    [0, 30, 0, 0],
    [0, 0, 0, 0],
  ];
  let durM = [
    [0, 5, 5, 0],
    [0, 0, 10, 0],
    [0, 11, 0, 0],
    [0, 0, 0, 0],
  ];

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const urlStr = String(input);
    if (urlStr.includes("/table/v1/driving/")) {
      return new Response(
        JSON.stringify({
          code: "Ok",
          distances: distM.map((r) => r.map((m) => m * 1609.344)),
          durations: durM.map((r) => r.map((min) => min * 60)),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (urlStr.includes("/route/v1/driving/")) {
      return new Response(
        JSON.stringify({
          code: "Ok",
          routes: [
            {
              distance: 50000,
              duration: 1200,
              geometry: {
                type: "LineString",
                coordinates: [
                  [120.9745, 14.5995],
                  [121.0000, 14.5800],
                  [121.0244, 14.5547],
                ],
              },
              legs: [],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected fetch: ${urlStr}`);
  };

  try {
    // 1. Balanced mode must accept s2->s1 (huge distance savings, tiny 1 min uptick)
    mockSolverOrder = ["s2", "s1"];
    const res1 = await POST(
      new Request("https://ftm.localhost:3000/api/optimize-route", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          origin: { lat: 14.5995, lng: 120.9745 },
          destination: { lat: 14.5995, lng: 120.9745 },
          stops: [
            { id: "s1", lat: 14.5547, lng: 121.0244, serviceTimeMinutes: 5 },
            { id: "s2", lat: 14.6091, lng: 121.0223, serviceTimeMinutes: 5 },
          ],
          optimizationMode: "balanced",
          fuelEfficiencyKmPerL: 10,
        }),
      })
    );
    assert.equal(res1.status, 200);
    assert.equal(res1.body.engine, "or-tools");
    assert.equal(res1.body.fallback, false);
    assert.deepEqual(res1.body.orderedStopIds, ["s2", "s1"], "Balanced mode must NOT discard superior scalar order");
    assert.ok(res1.body.distanceSavedMi > 60);
    assert.ok(res1.body.fuelSavedLiters > 10);

    // 2. Re-optimizing already-ordered [s2, s1] with baselineStopIds=["s1", "s2"] MUST preserve original baseline savings
    // Swap nodes 1 & 2 in the mock OSRM matrix to reflect the submitted coordinate order [origin, s2, s1, dest]
    distM = [
      [0, 5, 5, 0],
      [0, 0, 30, 0],
      [0, 100, 0, 0],
      [0, 0, 0, 0],
    ];
    durM = [
      [0, 5, 5, 0],
      [0, 0, 11, 0],
      [0, 10, 0, 0],
      [0, 0, 0, 0],
    ];
    const res2 = await POST(
      new Request("https://ftm.localhost:3000/api/optimize-route", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          origin: { lat: 14.5995, lng: 120.9745 },
          destination: { lat: 14.5995, lng: 120.9745 },
          stops: [
            { id: "s2", lat: 14.6091, lng: 121.0223, serviceTimeMinutes: 5 },
            { id: "s1", lat: 14.5547, lng: 121.0244, serviceTimeMinutes: 5 },
          ],
          baselineStopIds: ["s1", "s2"],
          optimizationMode: "fuel",
          fuelEfficiencyKmPerL: 10,
        }),
      })
    );
    assert.equal(res2.status, 200);
    assert.ok(res2.body.distanceSavedMi > 60, "Re-optimization must preserve savings vs. original baselineStopIds");
    assert.ok(res2.body.fuelSavedLiters > 10, "Re-optimization must preserve fuel saved liters");
    assert.ok(res2.body.fuelSavingsPct > 60);

    // 3. Fallback honesty: when OR-Tools throws, response MUST be marked heuristic-fallback & fallback=true
    shouldFailOrTools = true;
    distM = [
      [0, 5, 5, 0],
      [0, 0, 100, 0],
      [0, 30, 0, 0],
      [0, 0, 0, 0],
    ];
    durM = [
      [0, 5, 5, 0],
      [0, 0, 10, 0],
      [0, 11, 0, 0],
      [0, 0, 0, 0],
    ];
    const res3 = await POST(
      new Request("https://ftm.localhost:3000/api/optimize-route", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          origin: { lat: 14.5995, lng: 120.9745 },
          destination: { lat: 14.5995, lng: 120.9745 },
          stops: [
            { id: "s1", lat: 14.5547, lng: 121.0244, serviceTimeMinutes: 5 },
            { id: "s2", lat: 14.6091, lng: 121.0223, serviceTimeMinutes: 5 },
          ],
          optimizationMode: "fuel",
          fuelEfficiencyKmPerL: 10,
        }),
      })
    );
    assert.equal(res3.status, 200);
    assert.equal(res3.body.engine, "heuristic-fallback");
    assert.equal(res3.body.isOrToolsOptimized, false);
    assert.equal(res3.body.fallback, true);
    assert.match(res3.body.fallbackReason, /Simulated OR-Tools outage/);
    assert.equal(typeof res3.body.routes[0].stopSchedule[0].distanceFromPrevKm, "number");
    assert.equal(typeof res3.body.routes[0].returnToDestinationKm, "number");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
