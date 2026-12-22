type Position = readonly [longitude: number, latitude: number];
type LatLng = { lat: number; lng: number };

export const METRO_MANILA_MAP_CENTER = { lat: 14.5736108, lng: 121.0329706 } as const;
export const METRO_MANILA_MAP_MIN_ZOOM = 10;
export const METRO_MANILA_MAP_DEFAULT_ZOOM = 12;
export const OPENSTREETMAP_TILE_MAX_ZOOM = 19;

export const METRO_MANILA_BOUNDS = {
  minLat: 14.3472554,
  maxLat: 14.7853355,
  minLng: 120.7917034,
  maxLng: 121.1350232,
} as const;

function parseRing(coordinates: string): Position[] {
  return coordinates.trim().split(/\s+/).map((position) => {
    const [longitude, latitude] = position.split(",").map(Number);
    return [longitude, latitude] as const;
  });
}

// Simplified from OpenStreetMap administrative relation 147488 (Metro Manila).
const NCR_RINGS: Position[][] = [
  parseRing(`
    120.7917034,14.6011485 120.7934641,14.58564 120.8816219,14.5606728
    120.9065863,14.5550618 120.937761,14.5339666 120.9420103,14.5220897
    120.9469778,14.5011152 120.9433528,14.4939136 120.97014,14.4756081
    120.9715596,14.4715472 120.9705338,14.4711047 120.9693291,14.4720907
    120.9682878,14.4715325 120.9676816,14.4698533 120.969245,14.4694294
    120.9695475,14.4682284 120.9659993,14.4653505 120.9704276,14.4548152
    120.9697181,14.4530594 120.9699028,14.4467146 120.971961,14.4443857
    120.973923,14.4392814 120.9792601,14.4350467 120.9840825,14.4335181
    120.9842659,14.4294333 120.985839,14.4277944 120.9857053,14.4260457
    120.9871283,14.4263114 120.9868512,14.4226699 120.9889714,14.4227392
    120.989983,14.421839 120.9909845,14.4175389 120.9903806,14.4161266
    120.9934513,14.4135867 120.9948743,14.4110549 120.9952656,14.4093848
    120.9944808,14.4075429 120.9952789,14.4056846 120.9967304,14.4049621
    120.9983201,14.4053821 120.9990142,14.4029469 121.0021211,14.3992236
    121.0029541,14.3973646 121.0019281,14.3939918 121.0055181,14.3926038
    121.0078901,14.390569 121.0065783,14.387481 121.007725,14.3839103
    121.0096853,14.3807803 121.0115722,14.3801806 121.0102624,14.3730674
    121.0086832,14.3708548 121.0073808,14.3704532 121.0069491,14.3683762
    121.0065526,14.3635864 121.0075808,14.3556051 121.0051584,14.3508483
    121.0086933,14.3487295 121.0080065,14.348001 121.0094677,14.3485188
    121.0113193,14.3472554 121.0161096,14.3522458 121.0194504,14.3530526
    121.02073,14.3552413 121.0225049,14.3558678 121.0230827,14.3573604
    121.0257858,14.3592442 121.0266693,14.3623472 121.0285839,14.3634126
    121.0291461,14.365749 121.0324913,14.3653977 121.0352374,14.3667546
    121.0361407,14.3663565 121.0367099,14.3675263 121.041795,14.3699816
    121.0432434,14.3719823 121.04496,14.3683187 121.045589,14.3687553
    121.0454856,14.3673093 121.047374,14.3680381 121.0485434,14.3673677
    121.0496243,14.3690306 121.0515261,14.3696698 121.0528564,14.3738375
    121.0525023,14.3747209 121.0535591,14.3749963 121.0538864,14.3741337
    121.0571723,14.3799196 121.0621047,14.3814971 121.0741853,14.3875455
    121.0931967,14.4009306 121.1045263,14.4065836 121.1160277,14.4100751
    121.1343954,14.4114052 121.1268423,14.4320205 121.122151,14.4513116
    121.1184309,14.4734115 121.1183452,14.4894504 121.1070199,14.5086264
    121.1094993,14.5258455 121.10605,14.5270866 121.1063813,14.53167
    121.1040832,14.5338787 121.1071439,14.5459515 121.1094066,14.5459566
    121.1097446,14.5465986 121.1055438,14.5505617 121.1011906,14.5535188
    121.0992397,14.5533099 121.0980692,14.5547713 121.0981695,14.558572
    121.0962866,14.5602645 121.0980236,14.5624516 121.0958435,14.5640881
    121.0962712,14.5648727 121.0946307,14.5690387 121.0983364,14.5700121
    121.1009791,14.5733309 121.101526,14.5753659 121.1083613,14.5793694
    121.1091205,14.581177 121.1081808,14.5838964 121.1083586,14.5871533
    121.1110273,14.5910769 121.1103043,14.5941063 121.1084271,14.5931151
    121.1029354,14.5974769 121.1034621,14.6004132 121.1058252,14.6008033
    121.1057649,14.6034423 121.1018279,14.6160696 121.0987089,14.6166237
    121.0987248,14.6188825 121.1009287,14.6186568 121.1011321,14.6203623
    121.1062307,14.6198787 121.1062325,14.6210547 121.1053521,14.62107
    121.1044143,14.6224159 121.1048565,14.6234703 121.1038137,14.62684
    121.1054762,14.6303872 121.1054168,14.6326782 121.1083412,14.6364917
    121.111087,14.6359277 121.1136561,14.6379644 121.1156211,14.638365
    121.1170595,14.6370245 121.1185272,14.6368252 121.1192988,14.6355282
    121.1222679,14.6364015 121.1227566,14.637764 121.1237634,14.6378404
    121.1251705,14.6361277 121.1299934,14.6344123 121.1305612,14.6357589
    121.1294732,14.6368527 121.1284613,14.6426782 121.1316676,14.6541782
    121.1332746,14.6536181 121.1346392,14.6548501 121.1346892,14.6587575
    121.1306321,14.6651398 121.1310755,14.6678996 121.1255095,14.6700462
    121.1246356,14.6678149 121.125124,14.6669653 121.1225782,14.6662092
    121.1201048,14.6689639 121.1204257,14.6705457 121.1192572,14.6723396
    121.117268,14.6719103 121.1159295,14.6740089 121.1146302,14.6735872
    121.1152801,14.6725824 121.1142788,14.6718327 121.1115227,14.6726747
    121.1117253,14.6706773 121.1103497,14.6700263 121.1097384,14.6709124
    121.1104521,14.6729642 121.1066178,14.6757895 121.1121169,14.6846502
    121.1111656,14.6897751 121.1114141,14.6957288 121.1124859,14.6976077
    121.1139464,14.6980592 121.1184868,14.7307439 121.118638,14.7327323
    121.1148897,14.7350341 121.1137369,14.7372321 121.1167681,14.7398421
    121.117859,14.739857 121.1183029,14.7434952 121.1176619,14.746133
    121.1186965,14.7475179 121.1181479,14.7495936 121.1206314,14.7520088
    121.1215498,14.7578437 121.123069,14.7579018 121.1235239,14.7598938
    121.1253091,14.7608898 121.125776,14.7626983 121.1237838,14.7653683
    121.1259981,14.7668581 121.1290096,14.7714835 121.1322758,14.771775
    121.1327295,14.7741422 121.1337681,14.7752992 121.1332033,14.7764137
    121.1317064,14.7764085 121.1309266,14.7751283 121.1282731,14.7763691
    121.1253473,14.7758945 121.123635,14.7733002 121.1227424,14.7743387
    121.1204059,14.774863 121.1175027,14.7723201 121.1139187,14.7712492
    121.112593,14.7679537 121.1090833,14.7631436 121.104773,14.7618357
    121.1016249,14.7655348 121.0997995,14.7651862 121.0990606,14.7626015
    121.0951491,14.7687695 121.094936,14.7708776 121.0935424,14.770516
    121.0920556,14.7674429 121.0906882,14.7675626 121.0891695,14.7695585
    121.086827,14.7680724 121.0863327,14.769213 121.0879183,14.7706226
    121.0865815,14.7715877 121.0864917,14.7736372 121.0837185,14.7730757
    121.0831237,14.7746104 121.0822139,14.7748802 121.080957,14.7711678
    121.0805815,14.7731921 121.0777227,14.7735544 121.0782174,14.7750433
    121.0771212,14.7766514 121.0764077,14.7747907 121.0719727,14.7718941
    121.0725853,14.7746714 121.0714861,14.775945 121.06969,14.7744598
    121.066604,14.7738474 121.0670658,14.7763718 121.0656548,14.7775688
    121.0651617,14.7764149 121.0628115,14.7749123 121.0626847,14.7788023
    121.0617261,14.7794224 121.0594069,14.7775344 121.0591272,14.7807909
    121.0573522,14.78027 121.0552245,14.7826606 121.0543616,14.7812579
    121.0535266,14.7828393 121.0498872,14.7831996 121.0488509,14.7818512
    121.0481193,14.7826286 121.0457145,14.7797552 121.041769,14.7818491
    121.0408361,14.7843863 121.0383865,14.7852973 121.0362833,14.7851187
    121.0359071,14.7837094 121.0341049,14.7847274 121.0337214,14.783526
    121.0323674,14.7829144 121.0305199,14.7843271 121.0304097,14.7814718
    121.0283573,14.7819314 121.0278416,14.7799834 121.0248451,14.7792655
    121.0258937,14.778188 121.0280325,14.7779443 121.0258306,14.7764764
    121.0259113,14.7757689 121.0273314,14.775526 121.0272416,14.7747064
    121.0234885,14.7741564 121.0239508,14.7725737 121.0271224,14.7723177
    121.0234359,14.7630988 121.0009133,14.7534132 120.9982151,14.7561006
    120.99779,14.7583971 120.996866,14.7569171 120.9947747,14.7563539
    120.9902158,14.7570377 120.9895771,14.7577426 120.9889395,14.7571511
    120.9895477,14.7560905 120.9886395,14.7545746 120.9891238,14.7535728
    120.9858093,14.7507821 120.9861577,14.7493882 120.9847552,14.7460613
    120.9815152,14.7407873 120.9816197,14.7376989 120.9805138,14.7374257
    120.9810471,14.7359804 120.9794058,14.7352451 120.9778053,14.7356309
    120.9832024,14.7256761 120.9813459,14.7247459 120.9777744,14.7241913
    120.9755775,14.7257627 120.9757667,14.724946 120.9744896,14.7248937
    120.9741675,14.7238759 120.9726704,14.7241847 120.9722979,14.7232143
    120.9699383,14.7219855 120.9678352,14.7240004 120.9631697,14.7214998
    120.9626954,14.7198627 120.9601731,14.7205094 120.959539,14.7199238
    120.9561374,14.7236434 120.9565757,14.7245612 120.9541106,14.7287753
    120.9534695,14.7294285 120.9524625,14.7291274 120.9516529,14.7320068
    120.9495509,14.7340427 120.9442251,14.7337942 120.9428085,14.7347023
    120.9414571,14.7374023 120.9367599,14.7370977 120.9358136,14.7344089
    120.9345981,14.7333934 120.9266896,14.7365862 120.9257944,14.7297406
    120.930927,14.7217088 120.9524492,14.6942028 120.9454556,14.6883685
    120.9335944,14.6981738 120.9188847,14.7128483 120.9176061,14.7121102
    120.9148085,14.7122529 120.9143282,14.7112131 120.9149585,14.7088226
    120.9114711,14.7041824 120.8875279,14.687903 120.8754505,14.6746996
    120.8394927,14.6395473 120.8296741,14.6247032 120.8208015,14.6166622
    120.8086304,14.61112 120.7917034,14.6011485
  `),
  parseRing(`
    121.1159299,14.5209905 121.1166648,14.5201369 121.117302,14.5206591
    121.1165574,14.5215182 121.1159299,14.5209905
  `),
];

function isPointOnSegment(point: LatLng, start: Position, end: Position) {
  const lengthSquared =
    (end[0] - start[0]) ** 2 + (end[1] - start[1]) ** 2;
  if (lengthSquared === 0) {
    return Math.abs(point.lng - start[0]) <= 1e-10 && Math.abs(point.lat - start[1]) <= 1e-10;
  }
  const cross =
    (point.lng - start[0]) * (end[1] - start[1]) -
    (point.lat - start[1]) * (end[0] - start[0]);
  if (Math.abs(cross) > 1e-10) return false;
  const dot =
    (point.lng - start[0]) * (end[0] - start[0]) +
    (point.lat - start[1]) * (end[1] - start[1]);
  if (dot < 0) return false;
  return dot <= lengthSquared;
}

function isPointInRing(point: LatLng, ring: Position[]) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const start = ring[previous];
    const end = ring[index];
    if (isPointOnSegment(point, start, end)) return true;
    const crossesLatitude = (start[1] > point.lat) !== (end[1] > point.lat);
    if (
      crossesLatitude &&
      point.lng < ((end[0] - start[0]) * (point.lat - start[1])) / (end[1] - start[1]) + start[0]
    ) {
      inside = !inside;
    }
  }
  return inside;
}

export function isWithinMetroManila(
  lat: number | null | undefined,
  lng: number | null | undefined
): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  const point = { lat: Number(lat), lng: Number(lng) };
  if (
    point.lat < METRO_MANILA_BOUNDS.minLat ||
    point.lat > METRO_MANILA_BOUNDS.maxLat ||
    point.lng < METRO_MANILA_BOUNDS.minLng ||
    point.lng > METRO_MANILA_BOUNDS.maxLng ||
    (point.lat === 0 && point.lng === 0)
  ) {
    return false;
  }
  return NCR_RINGS.some((ring) => isPointInRing(point, ring));
}

export function getRouteLocationCoordinates(value: unknown): LatLng | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const point = value as Record<string, unknown>;
  const rawLat = point.lat ?? point.latitude;
  const rawLng = point.lng ?? point.lon ?? point.longitude;
  if (rawLat == null || rawLng == null || rawLat === "" || rawLng === "") return null;
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

export const METRO_MANILA_ONLY_ERROR =
  "Airship Express FTM operations are restricted to Metro Manila (NCR) only.";

export const METRO_MANILA_CITIES = [
  "Caloocan",
  "Las Piñas",
  "Makati",
  "Malabon",
  "Mandaluyong",
  "Manila",
  "Marikina",
  "Muntinlupa",
  "Navotas",
  "Parañaque",
  "Pasay",
  "Pasig",
  "Pateros",
  "Quezon City",
  "San Juan",
  "Taguig",
  "Valenzuela",
] as const;

export type MetroManilaCity = (typeof METRO_MANILA_CITIES)[number];

const NCR_CITY_BY_KEY = new Map<string, MetroManilaCity>([
  ["caloocan", "Caloocan"],
  ["las pinas", "Las Piñas"],
  ["makati", "Makati"],
  ["malabon", "Malabon"],
  ["mandaluyong", "Mandaluyong"],
  ["manila", "Manila"],
  ["marikina", "Marikina"],
  ["muntinlupa", "Muntinlupa"],
  ["navotas", "Navotas"],
  ["paranaque", "Parañaque"],
  ["pasay", "Pasay"],
  ["pasig", "Pasig"],
  ["pateros", "Pateros"],
  ["quezon", "Quezon City"],
  ["quezon city", "Quezon City"],
  ["qc", "Quezon City"],
  ["san juan", "San Juan"],
  ["taguig", "Taguig"],
  ["valenzuela", "Valenzuela"],
]);

const NCR_REGION_KEY_SET = new Set([
  "metro manila",
  "ncr",
  "national capital region",
  "metro manila ncr",
  "metropolitan manila",
]);

function normalizeGeoKey(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[()]/g, " ")
    .replace(/[^a-z0-9,\s.-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeMetroManilaCity(
  value: unknown,
  options: { allowRegionLabel?: boolean } = {}
): string | null {
  const raw = normalizeGeoKey(value);
  if (!raw) return null;

  // Reject known look-alike non-NCR cities explicitly
  if (/\bsan\s+juan\s+del\s+monte\b|\bsan\s+juan\b.*\b(la\s+union|batangas|bulacan|abra|ilocos|southern\s+leyte)\b/.test(raw)) {
    return null;
  }
  if (/\bdasmarinas\b/.test(raw) && !/\bdasmarinas\s+village\b/.test(raw)) {
    return null;
  }

  const flat = raw.replace(/[,.]/g, " ").replace(/\s+/g, " ").trim();
  if (NCR_REGION_KEY_SET.has(flat)) {
    return options.allowRegionLabel ? "Metro Manila" : null;
  }

  // Any explicit provincial qualifier disqualifies the value
  if (hasNonMetroManilaLocationText(raw)) return null;

  const cleaned = raw
    .replace(/\b(metro\s+manila|national\s+capital\s+region|ncr|philippines)\b/g, " ")
    .replace(/[,.]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^city\s+of\s+/, "")
    .replace(/^municipality\s+of\s+/, "")
    .replace(/\s+(city|municipality)$/, "")
    .trim();

  return NCR_CITY_BY_KEY.get(cleaned) ?? null;
}

const NON_NCR_LOCATION_PATTERNS: RegExp[] = [
  /\b(cebu|davao|iloilo|bacolod|baguio|cagayan\s+de\s+oro|\bcdo\b|zamboanga|pampanga|angeles|clark|tarlac|pangasinan|nueva\s+ecija|bataan|zambales|palawan|bohol|negros|leyte|samar|albay|bicol|ilocos|calabarzon|central\s+luzon|north\s+luzon|south\s+luzon|visayas|mindanao)\b/i,
  /\b(bulacan|meycauayan|malolos|marilao|bocaue|san\s+jose\s+del\s+monte|sjdm|sta\.?\s*maria\s+bulacan|san\s+juan\s+del\s+monte|balagtas|guiguinto|plaridel|baliuag)\b/i,
  /\b(cavite|bacoor|imus|tagaytay|kawit|general\s+trias|silang|trece\s+martires|naic|tanza|carmona)\b/i,
  /\b(laguna|calamba|santa\s+rosa|sta\.?\s*rosa|binan|san\s+pedro|cabuyao|los\s+banos|san\s+pablo)\b/i,
  /\b(rizal|antipolo|cainta|taytay|rodriguez|montalban|angono|binangonan|san\s+mateo|tanay|morong|teresa)\b/i,
  /\b(batangas|lipa|tanauan|nasugbu|balayan|calatagan|santo\s+tomas)\b/i,
  /\b(quezon\s+province|lucena|tayabas)\b/i,
  /\b(la\s+union|benguet|dagupan|urdaneta\s+city|san\s+fernando\s+(pampanga|la\s+union)|mabalacat|olongapo|subic)\b/i,
  /\b(puerto\s+princesa|tagbilaran|dumaguete|tacloban|ormoc|butuan|general\s+santos|gensan|koronadal|cotabato|iligan|pagadian|dipolog|legazpi\s+city|naga\s+city|roxas\s+city|kalibo|boracay)\b/i,
];

const NCR_ADDRESS_PATTERN =
  /\b(metro\s+manila|national\s+capital\s+region|\bncr\b|metropolitan\s+manila|caloocan|las\s+pinas|makati|malabon|mandaluyong|manila|marikina|muntinlupa|navotas|paranaque|pasay|pasig|pateros|quezon\s+city|\bqc\b|san\s+juan|taguig|valenzuela|binondo|ermita|malate|intramuros|sampaloc|tondo|santa\s+cruz|sta\.?\s*cruz|quiapo|paco|bel-?\s?air|legazpi\s+village|salcedo\s+village|san\s+lorenzo|magallanes|bgc|fort\s+bonifacio|bonifacio\s+global\s+city|kapitolyo|ortigas|bagong\s+ilog|ugong|diliman|cubao|commonwealth|novaliches|eastwood|bagumbayan|kamuning|greenhills|wack-?\s?wack|alabang|bf\s+homes|baclaran|mall\s+of\s+asia|\bmoa\b|barangay\s+76|marikina\s+heights|san\s+roque|grace\s+park|monumento|bagong\s+silang)\b/i;

export function hasNonMetroManilaLocationText(text: unknown): boolean {
  const normalized = normalizeGeoKey(text);
  if (!normalized) return false;

  // Mask known Makati/NCR place names that resemble provincial names
  const masked = normalized
    .replace(/\bdasmarinas\s+village\b/g, " ")
    .replace(/\blegazpi\s+village\b/g, " ")
    .replace(/\bsan\s+lorenzo\b/g, " ")
    .replace(/\bsan\s+antonio\b/g, " ")
    .replace(/\burdaneta\s+village\b/g, " ")
    // Street / landmark names that reuse provincial names (e.g. "Samar Ave", "Dasmarinas St", "Rizal Park")
    .replace(
      /\b[a-z]+(?:\s+[a-z]+)?\s+(st|street|ave|avenue|rd|road|blvd|boulevard|ext|extension|drive|dr|park|medical|memorial|highway|hwy|lane|ln)\b\.?/g,
      " "
    );

  if (/\bdasmarinas\b/.test(masked)) {
    return true;
  }

  // "Metro Manila" contains "manila", check explicit non-NCR patterns
  return NON_NCR_LOCATION_PATTERNS.some((pattern) => pattern.test(masked));
}

export function isMetroManilaAddressText(text: unknown): boolean {
  const normalized = normalizeGeoKey(text);
  if (!normalized) return false;
  if (hasNonMetroManilaLocationText(normalized)) return false;
  return NCR_ADDRESS_PATTERN.test(normalized);
}

function parseFiniteNonZeroCoord(lat: unknown, lng: unknown): LatLng | null {
  if (lat === null || lat === undefined || lng === null || lng === undefined || lat === "" || lng === "") {
    return null;
  }
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng) || (nLat === 0 && nLng === 0)) {
    return null;
  }
  return { lat: nLat, lng: nLng };
}

export function isMetroManilaLocation(input: {
  lat?: unknown;
  lng?: unknown;
  city?: unknown;
  region?: unknown;
  address?: unknown;
  requireExplicitNcrMatch?: boolean;
}): { ok: boolean; canonicalCity: string | null; reason?: string } {
  const coords = parseFiniteNonZeroCoord(input.lat, input.lng);
  if (coords && !isWithinMetroManila(coords.lat, coords.lng)) {
    return {
      ok: false,
      canonicalCity: null,
      reason: "Coordinates are outside Metro Manila (NCR).",
    };
  }

  let canonicalCity: string | null = null;
  const rawCity = String(input.city ?? "").trim();
  if (rawCity) {
    canonicalCity = normalizeMetroManilaCity(rawCity, { allowRegionLabel: true });
    if (!canonicalCity) {
      return {
        ok: false,
        canonicalCity: null,
        reason: `City "${rawCity}" is outside Metro Manila (NCR).`,
      };
    }
  }

  const rawRegion = String(input.region ?? "").trim();
  if (
    rawRegion &&
    hasNonMetroManilaLocationText(rawRegion) &&
    !/metro\s*manila|\bncr\b|national\s+capital\s+region/i.test(rawRegion)
  ) {
    return {
      ok: false,
      canonicalCity: null,
      reason: `Region "${rawRegion}" is outside Metro Manila (NCR).`,
    };
  }

  const rawAddress = String(input.address ?? "").trim();
  if (rawAddress && !coords) {
    if (hasNonMetroManilaLocationText(rawAddress)) {
      return {
        ok: false,
        canonicalCity: null,
        reason: "Address is outside Metro Manila (NCR).",
      };
    }
    if (input.requireExplicitNcrMatch && !canonicalCity && !isMetroManilaAddressText(rawAddress)) {
      return {
        ok: false,
        canonicalCity: null,
        reason: "Address must specify a Metro Manila (NCR) city or barangay.",
      };
    }
  }

  return { ok: true, canonicalCity };
}
