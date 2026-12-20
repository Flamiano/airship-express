import "server-only";
import { extractOsrmRouteGeometry, type RouteLegGeometry } from "../optimize";

export type OsrmPoint = { lat: number; lng: number };

const OSRM_ROUTE_ENDPOINTS = [
  "https://router.project-osrm.org/route/v1/driving/",
  "https://routing.openstreetmap.de/routed-car/route/v1/driving/",
];

const OSRM_TABLE_ENDPOINTS = [
  "https://router.project-osrm.org/table/v1/driving/",
  "https://routing.openstreetmap.de/routed-car/table/v1/driving/",
];

function isValidOsrmPoint(value: unknown): value is OsrmPoint {
  if (!value || typeof value !== "object") return false;
  const point = value as { lat?: number; lng?: number };
  const lat = Number(point.lat);
  const lng = Number(point.lng);
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    !(lat === 0 && lng === 0) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  );
}

export async function fetchOsrmRouteGeometry(
  origin: OsrmPoint,
  destination: OsrmPoint,
  stops: OsrmPoint[]
): Promise<{ polyline: OsrmPoint[]; legPolylines: RouteLegGeometry[] } | null> {
  const safeStops = stops.filter((stop) => isValidOsrmPoint(stop));
  const coords = [
    [origin.lng, origin.lat],
    ...safeStops.map((stop) => [stop.lng, stop.lat]),
    [destination.lng, destination.lat],
  ].filter(
    ([lng, lat]) =>
      Number.isFinite(lng) && Number.isFinite(lat) && !(lat === 0 && lng === 0)
  );

  if (coords.length < 2) return null;

  const coordString = coords.map((coord) => coord.join(",")).join(";");

  for (const endpoint of OSRM_ROUTE_ENDPOINTS) {
    try {
      const url = new URL(`${endpoint}${coordString}`);
      url.searchParams.set("geometries", "geojson");
      url.searchParams.set("overview", "full");
      url.searchParams.set("steps", "true");

      const res = await fetch(url.toString(), {
        headers: {
          Accept: "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });

      if (!res.ok) continue;

      const json = await res.json();
      if (json?.code !== "Ok") continue;
      const extracted = extractOsrmRouteGeometry(json?.routes?.[0]);
      if (extracted) return extracted;
    } catch (error) {
      console.warn("[ftmOsrmClient] OSRM route geometry endpoint failed", {
        endpoint,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return null;
}

export async function fetchOsrmCostMatrix(
  origin: OsrmPoint,
  destination: OsrmPoint,
  stops: OsrmPoint[]
): Promise<{ distanceMatrix: number[][]; durationMatrix: number[][] } | null> {
  const points = [origin, ...stops, destination];
  const coordinates = points.map((point) => `${point.lng},${point.lat}`).join(";");

  for (const endpoint of OSRM_TABLE_ENDPOINTS) {
    const url = new URL(`${endpoint}${coordinates}`);
    url.searchParams.set("annotations", "distance,duration");

    try {
      const response = await fetch(url, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(7000),
      });
      const responseText = await response.text();
      if (!response.ok) {
        console.warn("[ftmOsrmClient] OSRM table endpoint failed", {
          endpoint,
          status: response.status,
          details: responseText.slice(0, 1000),
        });
        continue;
      }

      const result = JSON.parse(responseText);
      if (result.code !== "Ok" || !Array.isArray(result.distances) || !Array.isArray(result.durations)) {
        console.warn("[ftmOsrmClient] OSRM returned an invalid cost matrix", {
          endpoint,
          code: result.code,
          details: responseText.slice(0, 1000),
        });
        continue;
      }

      const validMatrix = (matrix: unknown[]) =>
        matrix.length === points.length &&
        matrix.every(
          (row) =>
            Array.isArray(row) &&
            row.length === points.length &&
            row.every((value) => typeof value === "number" && Number.isFinite(value) && value >= 0)
        );
      if (!validMatrix(result.distances) || !validMatrix(result.durations)) {
        console.warn("[ftmOsrmClient] OSRM returned null, negative, or non-finite matrix costs", { endpoint });
        continue;
      }
      const distanceMatrix = result.distances.map((row: number[]) => row.map((value) => value / 1609.344));
      const durationMatrix = result.durations.map((row: number[]) => row.map((value) => value / 60));
      return { distanceMatrix, durationMatrix };
    } catch (error) {
      console.warn("[ftmOsrmClient] OSRM table endpoint failed", {
        endpoint,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return null;
}

export async function fetchOsrmPairwiseRoadDistancesKm(
  points: OsrmPoint[]
): Promise<number[][] | null> {
  if (points.length < 2 || points.length > 80) return null;
  if (points.some((p) => !isValidOsrmPoint(p))) return null;

  const coordinates = points.map((p) => `${p.lng},${p.lat}`).join(";");
  for (const endpoint of OSRM_TABLE_ENDPOINTS) {
    const url = new URL(`${endpoint}${coordinates}`);
    url.searchParams.set("annotations", "distance");
    try {
      const response = await fetch(url, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(7000),
      });
      if (!response.ok) continue;
      const result = await response.json();
      if (result?.code !== "Ok" || !Array.isArray(result.distances)) continue;
      const valid =
        result.distances.length === points.length &&
        result.distances.every(
          (row: unknown) =>
            Array.isArray(row) &&
            row.length === points.length &&
            row.every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0)
        );
      if (!valid) continue;
      return result.distances.map((row: number[]) =>
        row.map((meters) => Number((meters / 1000).toFixed(2)))
      );
    } catch {
      // Fallback to next endpoint or null
    }
  }
  return null;
}
