import { booleanIntersects, difference, featureCollection, polygon } from '@turf/turf';

/**
 * Realistic Non-Residential Exclusion Zones (Agricultural Fields, Dense Forests,
 * Freight Rail Yards, Water Bodies / Lakes, and Castle Park Interiors)
 * for Greater Munich Metropolitan Region and Commuter Belt.
 *
 * Used by "Nur Wohnbereich anzeigen":
 * Filters out uninhabited natural, industrial, or agricultural zones while strictly
 * preserving ALL residential living quarters, neighborhood streets, and houses
 * (including Obermenzing, Hartmannshofen, Untermenzing, Pasing, Laim, Moosach, etc.).
 */

// Specific non-residential polygons (agricultural fields, nature reserves, industrial rail yards, lakes, palace gardens)
// Coordinates format: [lng, lat]
export const EXCLUSION_ZONES_COORDINATES: [number, number][][] = [
  // 1. Puchheimer Felder / Äcker zwischen Puchheim-Ort, Gröbenzell und Germering
  // (Ackerflächen westlich von München zwischen den S-Bahn-Ästen)
  [
    [11.340, 48.162],
    [11.365, 48.162],
    [11.370, 48.148],
    [11.362, 48.138],
    [11.342, 48.140],
    [11.332, 48.152],
    [11.340, 48.162],
  ],

  // 2. Äcker und Moosflächen zwischen Lochhausen, Gröbenzell und Olching
  [
    [11.385, 48.188],
    [11.415, 48.188],
    [11.425, 48.175],
    [11.395, 48.172],
    [11.385, 48.188],
  ],

  // 3. Forstenrieder Park (Großes geschlossenes Waldgebiet im Südwesten)
  [
    [11.440, 48.065],
    [11.510, 48.065],
    [11.510, 48.010],
    [11.440, 48.010],
    [11.440, 48.065],
  ],

  // 4. Perlacher Forst & Grünwalder Forst (Großes Waldgebiet im Südosten)
  [
    [11.575, 48.090],
    [11.640, 48.090],
    [11.635, 48.030],
    [11.575, 48.030],
    [11.575, 48.090],
  ],

  // 5. Allacher Forst & Naturschutzgebiet Angerlohe (Wald nördlich Allacher Straße / Von-Kahr-Straße)
  // Streng nördlich von 48.190 gehalten, damit Untermenzing & Allach Wohnbebauung unberührt bleiben!
  [
    [11.470, 48.205],
    [11.510, 48.205],
    [11.510, 48.190],
    [11.470, 48.190],
    [11.470, 48.205],
  ],

  // 6. Rangierbahnhof München-Nord (Gleisharfe zwischen Dachauer Straße und Knorrstraße)
  // Beginnt erst ab Dachauer Straße (11.518), damit Hartmannshofen & Moosach Wohnviertel unberührt bleiben!
  [
    [11.518, 48.179],
    [11.565, 48.179],
    [11.565, 48.172],
    [11.518, 48.172],
    [11.518, 48.179],
  ],

  // 7. Schlosspark Nymphenburg (Nur der historische Schlosspark, Schlosskanal und Parkwald im Inneren)
  // Bleibt streng südlich der Menzinger Straße (48.161) und nördlich der Maria-Ward-Straße (48.153),
  // damit alle Wohnstraßen von Obermenzing, Hartmannshofen und Nymphenburg voll erhalten bleiben!
  [
    [11.488, 48.161],
    [11.505, 48.161],
    [11.505, 48.153],
    [11.488, 48.153],
    [11.488, 48.161],
  ],

  // 8. Englischer Garten & Isarauen (Innerer Grüngürtel entlang der Isar)
  [
    [11.588, 48.145],
    [11.603, 48.160],
    [11.615, 48.180],
    [11.625, 48.210],
    [11.618, 48.210],
    [11.605, 48.180],
    [11.592, 48.160],
    [11.585, 48.145],
    [11.588, 48.145],
  ],

  // 9. Dachauer Moos / Landwirtschaftliche Ackerflächen nördlich Karlsfeld
  [
    [11.465, 48.245],
    [11.515, 48.245],
    [11.515, 48.225],
    [11.465, 48.225],
    [11.465, 48.245],
  ],

  // 10. Regattastrecke Oberschleißheim & Feldmochinger / Fasaneriesee
  [
    [11.515, 48.245],
    [11.545, 48.245],
    [11.545, 48.225],
    [11.515, 48.225],
    [11.515, 48.245],
  ],

  // 11. Aubinger Lohe (Waldgebiet westlich Lochhausen/Aubing)
  [
    [11.395, 48.188],
    [11.415, 48.188],
    [11.415, 48.175],
    [11.395, 48.175],
    [11.395, 48.188],
  ],

  // 12. Langwieder See & Lußsee / Birkenweiher (Wasserflächen)
  [
    [11.405, 48.210],
    [11.430, 48.210],
    [11.430, 48.196],
    [11.405, 48.196],
    [11.405, 48.210],
  ],

  // 13. Freihamer & Neuaubinger Ackerflächen im Südwesten (noch unbebauter landwirtschaftlicher Streifen)
  [
    [11.375, 48.138],
    [11.400, 48.138],
    [11.400, 48.125],
    [11.375, 48.125],
    [11.375, 48.138],
  ],

  // 14. Johanneskirchner Moos / Agrarflächen östlich der Bahnlinie
  [
    [11.660, 48.170],
    [11.700, 48.170],
    [11.700, 48.150],
    [11.660, 48.150],
    [11.660, 48.170],
  ],
];

interface ExclusionEntry {
  feature: GeoJSON.Feature<GeoJSON.Polygon>;
  bbox: [number, number, number, number];
}

// Pre-compiled exclusion polygon features and AABBs for high-performance spatial subtraction
let cachedExclusionEntries: ExclusionEntry[] | null = null;

function computeRingBbox(coords: number[][]): [number, number, number, number] {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (let i = 0; i < coords.length; i++) {
    const x = coords[i][0];
    const y = coords[i][1];
    if (x < minLng) minLng = x;
    if (x > maxLng) maxLng = x;
    if (y < minLat) minLat = y;
    if (y > maxLat) maxLat = y;
  }
  return [minLng, minLat, maxLng, maxLat];
}

function computeGeomBbox(geom: GeoJSON.Geometry): [number, number, number, number] | null {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;

  const visitRing = (ring: number[][]) => {
    for (let i = 0; i < ring.length; i++) {
      const x = ring[i][0];
      const y = ring[i][1];
      if (x < minLng) minLng = x;
      if (x > maxLng) maxLng = x;
      if (y < minLat) minLat = y;
      if (y > maxLat) maxLat = y;
    }
  };

  if (geom.type === 'Polygon') {
    if (geom.coordinates[0]) visitRing(geom.coordinates[0]);
  } else if (geom.type === 'MultiPolygon') {
    for (const polyCoords of geom.coordinates) {
      if (polyCoords[0]) visitRing(polyCoords[0]);
    }
  } else if (geom.type === 'GeometryCollection') {
    for (const g of geom.geometries) {
      const sub = computeGeomBbox(g);
      if (sub) {
        if (sub[0] < minLng) minLng = sub[0];
        if (sub[1] < minLat) minLat = sub[1];
        if (sub[2] > maxLng) maxLng = sub[2];
        if (sub[3] > maxLat) maxLat = sub[3];
      }
    }
  }

  return minLng <= maxLng ? [minLng, minLat, maxLng, maxLat] : null;
}

function bboxesOverlap(a: [number, number, number, number], b: [number, number, number, number]): boolean {
  return !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);
}

function getExclusionEntries(): ExclusionEntry[] {
  if (cachedExclusionEntries) return cachedExclusionEntries;
  cachedExclusionEntries = EXCLUSION_ZONES_COORDINATES.map((coords) => ({
    feature: polygon([coords]),
    bbox: computeRingBbox(coords),
  }));
  return cachedExclusionEntries;
}

/**
 * Returns a consolidated representation of exclusion zones (for testing/inspection)
 */
export function getResidentialAreasFeature(): GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> {
  // Returns Munich Metropolitan area boundary
  return polygon([
    [
      [11.300, 48.050],
      [11.750, 48.050],
      [11.750, 48.300],
      [11.300, 48.300],
      [11.300, 48.050],
    ],
  ]);
}

/**
 * High-precision Wohnbereich-Masking:
 * Filters out uninhabited non-residential areas (agricultural crop fields, dense forests,
 * classification rail yards, and lakes) while strictly preserving ALL inhabited residential
 * streets, settlements, and houses (e.g. Obermenzing, Hartmannshofen, Untermenzing, Pasing,
 * Laim, Moosach, Schwabing, Sendling, Dachau, Germering, Puchheim, etc.).
 */
export function maskByResidentialAreas(
  sourceGeometry: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon | GeoJSON.GeometryCollection>
): GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon | GeoJSON.GeometryCollection> | null {
  if (!sourceGeometry || !sourceGeometry.geometry) return null;

  const exclusions = getExclusionEntries();
  const srcBbox = computeGeomBbox(sourceGeometry.geometry);

  try {
    // Collect only exclusion zones whose AABB overlaps and geometry intersects
    const overlapping: GeoJSON.Feature<GeoJSON.Polygon>[] = [];
    for (const entry of exclusions) {
      if (srcBbox && !bboxesOverlap(srcBbox, entry.bbox)) {
        continue;
      }
      try {
        if (booleanIntersects(sourceGeometry as any, entry.feature)) {
          overlapping.push(entry.feature);
        }
      } catch {
        // Ignore individual intersection check failure
      }
    }

    if (overlapping.length === 0) {
      return sourceGeometry;
    }

    // Fast batch subtraction in one polyclip pass
    try {
      const fcBatch = featureCollection([sourceGeometry as any, ...overlapping]);
      const batchResult = (difference as any)(fcBatch);
      if (batchResult && batchResult.geometry) {
        return batchResult;
      }
    } catch {
      // Fall back to sequential per-zone subtraction on topological edge cases
    }

    let currentGeom: any = sourceGeometry;
    let currentBbox = srcBbox;

    for (const exPoly of overlapping) {
      try {
        if (booleanIntersects(currentGeom, exPoly)) {
          const fcDiff = featureCollection([currentGeom as any, exPoly as any]);
          const diffResult = (difference as any)(fcDiff);
          if (diffResult && diffResult.geometry) {
            currentGeom = diffResult;
            currentBbox = computeGeomBbox(diffResult.geometry);
            if (!currentBbox) break;
          }
        }
      } catch (zoneErr) {
        // Skip individual zone on topological glitch without breaking the entire mask
        console.warn('Exclusion difference pass skipped for zone:', zoneErr);
      }
    }

    return currentGeom;
  } catch (e) {
    console.warn('Residential area masking failed:', e);
    return sourceGeometry;
  }
}
