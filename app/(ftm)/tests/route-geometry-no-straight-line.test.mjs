import assert from "node:assert/strict";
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
const { extractOsrmRouteGeometry, sliceOsrmPolylineForLegs } = optimizeHelpers;

test("extractOsrmRouteGeometry builds full and per-leg road polylines and deduplicates vertices", () => {
  const mockOsrmRoute = {
    geometry: {
      type: "LineString",
      coordinates: [
        [120.9745, 14.5995],
        [120.9745, 14.5995], // duplicate consecutive point
        [120.9801, 14.5940],
        [120.9842, 14.5902],
        [121.0010, 14.5850],
        [121.0244, 14.5547],
      ],
    },
    legs: [
      {
        distance: 0,
        duration: 0,
        steps: [
          {
            geometry: {
              type: "LineString",
              coordinates: [[120.9745, 14.5995]],
            },
          },
        ],
      },
      {
        distance: 2450,
        duration: 420,
        steps: [
          {
            geometry: {
              type: "LineString",
              coordinates: [
                [120.9745, 14.5995],
                [120.9801, 14.5940],
              ],
            },
          },
          {
            geometry: {
              type: "LineString",
              coordinates: [
                [120.9801, 14.5940], // shared junction vertex
                [120.9842, 14.5902],
              ],
            },
          },
        ],
      },
      {
        distance: 5120,
        duration: 905,
        steps: [
          {
            geometry: {
              type: "LineString",
              coordinates: [
                [120.9842, 14.5902],
                [121.0010, 14.5850],
                [121.0244, 14.5547],
              ],
            },
          },
        ],
      },
    ],
  };

  const extracted = extractOsrmRouteGeometry(mockOsrmRoute);
  assert.ok(extracted);
  assert.equal(extracted.polyline.length, 5);
  assert.equal(extracted.legPolylines.length, 3);

  // Zero-distance leg must return empty polyline (never a fabricated 2-point straight line)
  assert.deepEqual(extracted.legPolylines[0], {
    distanceKm: 0,
    etaMinutes: 0,
    polyline: [],
  });

  // Leg 1 deduplicates shared junction vertex and rounds distance/ETA
  assert.equal(extracted.legPolylines[1].distanceKm, 2.45);
  assert.equal(extracted.legPolylines[1].etaMinutes, 7);
  assert.deepEqual(extracted.legPolylines[1].polyline, [
    { lat: 14.5995, lng: 120.9745 },
    { lat: 14.5940, lng: 120.9801 },
    { lat: 14.5902, lng: 120.9842 },
  ]);

  // Leg 2 has all 3 road points
  assert.equal(extracted.legPolylines[2].distanceKm, 5.12);
  assert.equal(extracted.legPolylines[2].etaMinutes, 15);
  assert.equal(extracted.legPolylines[2].polyline.length, 3);
});

test("extractOsrmRouteGeometry rejects invalid geometry", () => {
  assert.equal(extractOsrmRouteGeometry(null), null);
  assert.equal(extractOsrmRouteGeometry({ geometry: { type: "Point", coordinates: [120.97, 14.59] } }), null);
  assert.equal(extractOsrmRouteGeometry({ geometry: { type: "LineString", coordinates: [[120.97, 14.59]] } }), null);
});

test("sliceOsrmPolylineForLegs slices monotonically and never fabricates straight lines", () => {
  const fullPolyline = [
    { lat: 14.5995, lng: 120.9745 },
    { lat: 14.5970, lng: 120.9780 },
    { lat: 14.5940, lng: 120.9801 },
    { lat: 14.5902, lng: 120.9842 },
    { lat: 14.5850, lng: 121.0010 },
    { lat: 14.5547, lng: 121.0244 },
  ];

  // Duplicate origin & stop 1 hub point, then mid-point stop 2, then final destination
  const waypoints = [
    { lat: 14.5995, lng: 120.9745 },
    { lat: 14.5995, lng: 120.9745 },
    { lat: 14.5940, lng: 120.9801 },
    { lat: 14.5547, lng: 121.0244 },
  ];

  const sliced = sliceOsrmPolylineForLegs(fullPolyline, waypoints);
  assert.equal(sliced.length, 3);
  assert.deepEqual(sliced[0], []); // identical waypoint -> empty, not [a, b]
  assert.equal(sliced[1].length, 3);
  assert.deepEqual(sliced[1][0], fullPolyline[0]);
  assert.deepEqual(sliced[1][2], fullPolyline[2]);
  assert.equal(sliced[2].length, 4);
  assert.deepEqual(sliced[2][0], fullPolyline[2]);
  assert.deepEqual(sliced[2][3], fullPolyline[5]);

  // Empty polyline must return empty arrays, never [waypointA, waypointB]
  const emptySliced = sliceOsrmPolylineForLegs([], waypoints);
  assert.deepEqual(emptySliced, [[], [], []]);
});

test("optimize-route returns polyline: null for estimated driver approach and fetches OSRM geometry once for single vehicle", async () => {
  const geoPath = path.resolve(directory, "../lib/metroManilaGeo.ts");
  const { isWithinMetroManila } = loadTypeScriptModule(geoPath, {});
  const routePath = path.resolve(directory, "../api/optimize-route/route.ts");

  const { POST } = loadTypeScriptModule(routePath, {
    "next/server": {
      NextResponse: {
        json: (body, init = {}) => ({ body, status: init.status || 200 }),
      },
    },
    "../../lib/optimize": optimizeHelpers,
    "../../lib/metroManilaGeo": { isWithinMetroManila },
    "../../lib/heuristicSolver": {
      solveHeuristic: () => {
        throw new Error("Unexpected heuristic call");
      },
    },
    "../../lib/server/ftmPythonOptimizer": {
      runFtmPythonOptimizer: async () => ({
        engine: "or-tools",
        orderedStopIds: ["stop-1"],
        routes: [{ vehicleId: "veh-1", orderedStopIds: ["stop-1"], distanceMi: 3, etaMinutes: 10 }],
        vehiclesUsed: 1,
        fleetUtilizationPct: 10,
        solverMetadata: { solver: "ortools", formulation: "VRP", status: "OPTIMAL" },
      }),
    },
  });

  const originalFetch = globalThis.fetch;
  let routeGeometryCalls = 0;

  globalThis.fetch = async (input) => {
    const urlStr = String(input);
    if (urlStr.includes("/table/v1/driving/")) {
      return new Response(
        JSON.stringify({
          code: "Ok",
          distances: [
            [0, 3000, 6000],
            [3000, 0, 3000],
            [6000, 3000, 0],
          ],
          durations: [
            [0, 600, 1200],
            [600, 0, 600],
            [1200, 600, 0],
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    if (urlStr.includes("/route/v1/driving/")) {
      // Simulate direct driver-to-pickup call failing (2 coordinates only)
      const coordsPart = urlStr.split("/route/v1/driving/")[1].split("?")[0];
      const coordCount = coordsPart.split(";").length;
      if (coordCount === 2) {
        return new Response("down", { status: 503 });
      }

      routeGeometryCalls += 1;
      assert.ok(urlStr.includes("steps=true"), "Route geometry request must include steps=true");
      return new Response(
        JSON.stringify({
          code: "Ok",
          routes: [
            {
              distance: 6000,
              duration: 1200,
              geometry: {
                type: "LineString",
                coordinates: [
                  [120.9745, 14.5995],
                  [120.9800, 14.5950],
                  [120.9842, 14.5902],
                  [121.0244, 14.5547],
                ],
              },
              legs: [
                {
                  distance: 2000,
                  duration: 400,
                  steps: [
                    {
                      geometry: {
                        type: "LineString",
                        coordinates: [
                          [120.9745, 14.5995],
                          [120.9800, 14.5950],
                          [120.9842, 14.5902],
                        ],
                      },
                    },
                  ],
                },
                {
                  distance: 4000,
                  duration: 800,
                  steps: [
                    {
                      geometry: {
                        type: "LineString",
                        coordinates: [
                          [120.9842, 14.5902],
                          [121.0050, 14.5700],
                          [121.0244, 14.5547],
                        ],
                      },
                    },
                  ],
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }

    throw new Error(`Unexpected fetch: ${urlStr}`);
  };

  try {
    const req = new Request("https://ftm.localhost:3000/api/optimize-route", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        origin: { lat: 14.5995, lng: 120.9745 },
        destination: { lat: 14.5547, lng: 121.0244 },
        driverLocation: { lat: 14.6100, lng: 120.9820, label: "Live Driver" },
        stops: [{ id: "stop-1", lat: 14.5902, lng: 120.9842, serviceTimeMinutes: 5 }],
      }),
    });

    const res = await POST(req);
    assert.equal(res.status, 200);
    assert.equal(routeGeometryCalls, 1, "Single-vehicle route must reuse geometry instead of fetching twice");
    assert.equal(res.body.geometrySource, "osrm");
    assert.equal(res.body.driverToPickup.source, "estimated");
    assert.equal(
      res.body.driverToPickup.polyline,
      null,
      "Estimated driver approach must not emit a 2-point straight polyline"
    );
    assert.equal(res.body.legPolylines.length, 2);
    assert.equal(res.body.legPolylines[0].polyline.length, 3);
    assert.equal(res.body.legPolylines[1].polyline.length, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
