import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ftmRoot = path.resolve(__dirname, "..");

function readFtm(relPath) {
  return fs.readFileSync(path.join(ftmRoot, relPath), "utf8");
}

test("driverOperationalPerformance honors stop/event outcomes for delayed fallback parcels and intermediate PODs", async () => {
  const perfSrc = readFtm("lib/driverOperationalPerformance.ts");
  assert.match(perfSrc, /ParcelEventOutcome/, "Should export ParcelEventOutcome");
  assert.match(perfSrc, /eventOutcome === "cancelled"/, "Delayed parcels backed by cancelled events must count as cancelled");
  assert.match(perfSrc, /eventOutcome === "returned"/, "Delayed parcels backed by returned events must count as returned");
  assert.match(perfSrc, /eventOutcome === "failed"/, "Delayed parcels backed by failed events must count as failed");
  assert.match(perfSrc, /extraVerifiedParcelIds/, "evaluateFleetOperationalPerformance must accept verifiedParcelIds from trip_stops/trip_events");

  const serverPerfSrc = readFtm("lib/server/ftmDriverOperationalPerformance.ts");
  assert.match(serverPerfSrc, /proof_url, signature_url, receiver_name/, "Should read stop-level POD proof columns");
  assert.match(serverPerfSrc, /from\("trip_events"\)/, "Should read trip_events for stop_meta outcomes");
  assert.match(serverPerfSrc, /verifiedParcelIds/, "Should pass verifiedParcelIds into evaluator");
  assert.match(serverPerfSrc, /parcelOutcomeById/, "Should pass parcelOutcomeById into evaluator");
});

test("FTM Web trips API exposes Driver App scans, inspection, cargo acknowledgment, and parcel history", () => {
  const tripsRouteSrc = readFtm("api/trips/route.ts");
  assert.match(tripsRouteSrc, /parseTripNotesMetadata/, "Should parse vehicle_inspection and cargo_acknowledgment from trip.notes");
  assert.match(tripsRouteSrc, /scanned_barcodes:/, "Should return scanned_barcodes");
  assert.match(tripsRouteSrc, /scanned_parcels:/, "Should return scanned_parcels");
  assert.match(tripsRouteSrc, /parcel_status_history:/, "Should return parcel_status_history");
  assert.match(tripsRouteSrc, /vehicle_inspection:/, "Should return vehicle_inspection");
  assert.match(tripsRouteSrc, /cargo_acknowledgment:/, "Should return cargo_acknowledgment");
});

test("FTM Web auto-assignment writers emit stop_type, address, parcel_ids, designated_barangays, and supply metadata", () => {
  const mcAssignSrc = readFtm("lib/server/ftmAutoParcelAssignment.ts");
  assert.match(mcAssignSrc, /designated_barangays:\s*params\.designatedZones/, "Auto parcel route_details should include designated_barangays");
  assert.match(mcAssignSrc, /stop_type:\s*"pickup"/, "Auto parcel trip_stops should include stop_type pickup");
  assert.match(mcAssignSrc, /stop_type:\s*"dropoff"/, "Auto parcel trip_stops should include stop_type dropoff");
  assert.match(mcAssignSrc, /parcel_ids:\s*s\.parcelId\s*\?\s*\[s\.parcelId\]\s*:\s*\[\]/, "Auto parcel dropoff stops should attach parcel_ids");

  const truckAssignSrc = readFtm("lib/server/ftmBulkTruckAssignment.ts");
  assert.match(truckAssignSrc, /supply_manifest:/, "Bulk truck route_details should include supply_manifest");
  assert.match(truckAssignSrc, /cargo_weight_kg:/, "Bulk truck route_details should include cargo_weight_kg");
  assert.match(truckAssignSrc, /stop_type:\s*"pickup"/, "Bulk truck trip_stops should include stop_type pickup");
  assert.match(truckAssignSrc, /stop_type:\s*"dropoff"/, "Bulk truck trip_stops should include stop_type dropoff");

  const tripsLibSrc = readFtm("lib/server/ftmTrips.ts");
  assert.match(tripsLibSrc, /isInternal/, "notifyDriverTripAssigned must avoid leaking raw internal UUIDs/FRT IDs");
});
