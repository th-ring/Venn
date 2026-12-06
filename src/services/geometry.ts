import {
  area,
  booleanPointInPolygon,
  distance,
  feature,
  featureCollection,
  intersect,
  point,
  pointOnFeature,
} from '@turf/turf';
import type { PersonProfile, FallbackSuggestion } from '../types.ts';

type BBox = [number, number, number, number];
const geometryBboxCache = new WeakMap<GeoJSON.Geometry, BBox>();

function computeBboxFromGeometry(geom: GeoJSON.Geometry): BBox | null {
  const cached = geometryBboxCache.get(geom);
  if (cached) return cached;

  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;

  const visitRing = (ring: number[][]) => {
    for (let i = 0; i < ring.length; i++) {
      const c = ring[i];
      if (c[0] < minLng) minLng = c[0];
      if (c[0] > maxLng) maxLng = c[0];
      if (c[1] < minLat) minLat = c[1];
      if (c[1] > maxLat) maxLat = c[1];
    }
  };

  const visitGeom = (g: GeoJSON.Geometry) => {
    if (g.type === 'Polygon') {
      if (g.coordinates[0]) visitRing(g.coordinates[0]);
    } else if (g.type === 'MultiPolygon') {
      for (let i = 0; i < g.coordinates.length; i++) {
        if (g.coordinates[i][0]) visitRing(g.coordinates[i][0]);
      }
    } else if (g.type === 'GeometryCollection') {
      for (let i = 0; i < g.geometries.length; i++) {
        visitGeom(g.geometries[i]);
      }
    } else if (g.type === 'Point') {
      const c = g.coordinates;
      if (c[0] < minLng) minLng = c[0];
      if (c[0] > maxLng) maxLng = c[0];
      if (c[1] < minLat) minLat = c[1];
      if (c[1] > maxLat) maxLat = c[1];
    }
  };

  visitGeom(geom);
  if (minLng > maxLng || minLat > maxLat) return null;

  const bbox: BBox = [minLng, minLat, maxLng, maxLat];
  geometryBboxCache.set(geom, bbox);
  return bbox;
}

/**
 * Calculates the intersection of an array of GeoJSON Polygons or MultiPolygons.
 * Uses fast AABB pre-filtering and Turf v7 FeatureCollection multi-intersection with pairwise fallback.
 */
export function calculateMultiIntersection(
  polygons: Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>>
): GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon | GeoJSON.GeometryCollection> | null {
  if (!polygons || polygons.length === 0) return null;
  if (polygons.length === 1) return polygons[0];

  // Fast O(N) bounding-box intersection check before expensive polygon boolean ops
  let commonMinLng = -Infinity;
  let commonMinLat = -Infinity;
  let commonMaxLng = Infinity;
  let commonMaxLat = Infinity;

  for (let i = 0; i < polygons.length; i++) {
    const geom = polygons[i]?.geometry;
    if (!geom) return null;
    const b = computeBboxFromGeometry(geom);
    if (!b) return null;
    if (b[0] > commonMinLng) commonMinLng = b[0];
    if (b[1] > commonMinLat) commonMinLat = b[1];
    if (b[2] < commonMaxLng) commonMaxLng = b[2];
    if (b[3] < commonMaxLat) commonMaxLat = b[3];
    if (commonMinLng > commonMaxLng || commonMinLat > commonMaxLat) {
      return null;
    }
  }

  // Turf v7 fast path: intersect all features at once via FeatureCollection
  try {
    const fc = featureCollection(polygons);
    const intersected = intersect(fc);
    if (!intersected || !intersected.geometry) {
      return null;
    }
    return intersected;
  } catch {
    // Pairwise fallback for complex or edge-case geometries
    let currentResult: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon | GeoJSON.GeometryCollection> | null = polygons[0];

    for (let i = 1; i < polygons.length; i++) {
      const nextPoly = polygons[i];
      if (!currentResult) return null;

      try {
        const pair: Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>> = [
          currentResult as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>,
          nextPoly,
        ];
        const step = intersect(featureCollection(pair));
        if (!step || !step.geometry) {
          return null;
        }
        currentResult = step;
      } catch (err) {
        console.warn('Pairwise intersection step failed:', err);
        return null;
      }
    }

    return currentResult;
  }
}

/**
 * Removes interior rings (holes) from a Polygon or MultiPolygon feature.
 * Preserves the outer boundary (coordinates[0]) of each polygon component,
 * effectively filling artificial voids or unreached pockets (e.g. from Google Maps Isochrones API preview artifacts).
 */
export function fillPolygonHoles<T extends GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>>(
  feature: T
): T {
  if (!feature || !feature.geometry) return feature;

  if (feature.geometry.type === 'Polygon') {
    return {
      ...feature,
      geometry: {
        type: 'Polygon',
        coordinates: [feature.geometry.coordinates[0]],
      },
    };
  }

  if (feature.geometry.type === 'MultiPolygon') {
    return {
      ...feature,
      geometry: {
        type: 'MultiPolygon',
        coordinates: feature.geometry.coordinates.map((polyCoords) => [polyCoords[0]]),
      },
    };
  }

  return feature;
}

/**
 * Calculates the area in square kilometers of a GeoJSON feature
 */
export function calculateAreaKm2(
  polyFeature: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon | GeoJSON.GeometryCollection> | null
): number {
  if (!polyFeature) return 0;
  try {
    const areaM2 = area(polyFeature);
    return Math.round((areaM2 / 1_000_000) * 100) / 100;
  } catch {
    return 0;
  }
}

/**
 * Checks if a coordinate [lng, lat] is inside a polygon or multipolygon.
 * Uses cached AABB pre-check before running Turf booleanPointInPolygon.
 */
export function isPointInPolygon(
  coord: [number, number], // [lng, lat]
  polygonFeature: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon | GeoJSON.GeometryCollection> | null
): boolean {
  if (!polygonFeature || !polygonFeature.geometry) return false;
  try {
    const geom = polygonFeature.geometry;
    const bbox = computeBboxFromGeometry(geom);
    if (bbox) {
      const lng = coord[0];
      const lat = coord[1];
      if (lng < bbox[0] || lng > bbox[2] || lat < bbox[1] || lat > bbox[3]) {
        return false;
      }
    }

    if (geom.type === 'Polygon' || geom.type === 'MultiPolygon') {
      return booleanPointInPolygon(coord, polygonFeature as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>);
    }
    if (geom.type === 'GeometryCollection') {
      for (const g of geom.geometries) {
        if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
          const subBbox = computeBboxFromGeometry(g);
          if (subBbox && (coord[0] < subBbox[0] || coord[0] > subBbox[2] || coord[1] < subBbox[1] || coord[1] > subBbox[3])) {
            continue;
          }
          if (booleanPointInPolygon(coord, feature(g) as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>)) {
            return true;
          }
        }
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Calculates distance in kilometers between two coords
 */
export function calculateDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const from = point([lng1, lat1]);
  const to = point([lng2, lat2]);
  return Math.round(distance(from, to, { units: 'kilometers' }) * 10) / 10;
}

/**
 * Calculates a representative interior center point for a polygon or multipolygon.
 * Uses pointOnFeature to ensure the coordinate is guaranteed to lie inside the feature.
 */
export function getPolygonCenter(
  polyFeature: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon | GeoJSON.GeometryCollection> | null
): [number, number] | null {
  if (!polyFeature || !polyFeature.geometry) return null;
  try {
    const pt = pointOnFeature(polyFeature as any);
    if (pt && pt.geometry && pt.geometry.coordinates) {
      return [pt.geometry.coordinates[0], pt.geometry.coordinates[1]]; // [lng, lat]
    }
  } catch (err) {
    console.warn('Failed to calculate polygon center:', err);
  }
  return null;
}

/**
 * Extracts a balanced set of coordinates (up to maxPoints) within and along the perimeter
 * of the polygon feature to evaluate travel time spread (min, max, spread) across the area.
 */
export function samplePolygonPoints(
  polyFeature: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon | GeoJSON.GeometryCollection> | null,
  maxPoints = 20
): Array<[number, number]> {
  if (!polyFeature || !polyFeature.geometry) return [];
  const points: Array<[number, number]> = [];

  try {
    const center = getPolygonCenter(polyFeature);
    if (center) {
      points.push(center);
    }

    const outerRings: GeoJSON.Position[][] = [];
    let totalVertices = 0;

    const collectRings = (geom: GeoJSON.Geometry) => {
      if (geom.type === 'Polygon') {
        const ring = geom.coordinates[0];
        if (ring && ring.length > 0) {
          outerRings.push(ring);
          totalVertices += ring.length;
        }
      } else if (geom.type === 'MultiPolygon') {
        for (let i = 0; i < geom.coordinates.length; i++) {
          const ring = geom.coordinates[i][0];
          if (ring && ring.length > 0) {
            outerRings.push(ring);
            totalVertices += ring.length;
          }
        }
      } else if (geom.type === 'GeometryCollection') {
        for (let i = 0; i < geom.geometries.length; i++) {
          collectRings(geom.geometries[i]);
        }
      }
    };

    collectRings(polyFeature.geometry);

    if (totalVertices > 0 && points.length < maxPoints) {
      const step = Math.max(1, Math.floor(totalVertices / Math.max(1, maxPoints - 1)));
      let globalIdx = 0;
      let nextTarget = 0;

      for (let r = 0; r < outerRings.length && points.length < maxPoints; r++) {
        const ring = outerRings[r];
        while (nextTarget - globalIdx < ring.length && points.length < maxPoints) {
          const c = ring[nextTarget - globalIdx];
          points.push([c[0], c[1]]);
          nextTarget += step;
        }
        globalIdx += ring.length;
      }
    }
  } catch (err) {
    console.warn('Error sampling polygon points:', err);
  }

  return points;
}

/**
 * Generates smart suggestions when the intersection is empty (FR-3.3 Fallback-Handling)
 */
export function generateEmptyIntersectionSuggestions(
  profiles: PersonProfile[]
): FallbackSuggestion[] {
  const active = profiles.filter((p) => p.visible);
  if (active.length < 2) return [];

  const suggestions: FallbackSuggestion[] = [];

  // 1. Calculate pairwise distances between destinations
  let maxPairDist = 0;
  let furthestPair: [PersonProfile, PersonProfile] = [active[0], active[1]];

  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const d = calculateDistanceKm(active[i].lat, active[i].lng, active[j].lat, active[j].lng);
      if (d > maxPairDist) {
        maxPairDist = d;
        furthestPair = [active[i], active[j]];
      }
    }
  }

  const [pA, pB] = furthestPair;

  // Suggestion 1: Check if one profile has a very low travel time
  const lowestTimeProfile = [...active].sort((a, b) => a.travelTimeMinutes - b.travelTimeMinutes)[0];
  if (lowestTimeProfile.travelTimeMinutes < 60) {
    const bump = Math.min(lowestTimeProfile.travelTimeMinutes + 15, 90);
    suggestions.push({
      id: `bump-${lowestTimeProfile.id}`,
      type: 'increase_time',
      title: `Reisezeit für ${lowestTimeProfile.name} anheben`,
      description: `Erhöhe die maximale Zeit von ${lowestTimeProfile.travelTimeMinutes} Min auf ${bump} Min (+15 Min), um das Erreichbarkeitspolygon auszuweiten.`,
      personId: lowestTimeProfile.id,
      suggestedMinutes: bump,
    });
  }

  // Suggestion 2: Check if someone is on foot or bicycle while distance is large
  const slowModeProfile = active.find((p) => p.mode === 'walking' || p.mode === 'cycling');
  if (slowModeProfile && maxPairDist > 8) {
    const targetMode = slowModeProfile.mode === 'walking' ? 'cycling' : 'transit';
    const modeLabel = targetMode === 'cycling' ? 'Fahrrad' : (targetMode === 'transit' ? 'ÖPNV' : 'Pkw');
    suggestions.push({
      id: `mode-${slowModeProfile.id}`,
      type: 'change_mode',
      title: `Verkehrsmittel für ${slowModeProfile.name} wechseln`,
      description: `Die Distanz zwischen den Zielorten beträgt ca. ${maxPairDist} km. Ein Wechsel zu ${modeLabel} vergrößert den Aktionsradius spürbar.`,
      personId: slowModeProfile.id,
      suggestedMode: targetMode,
    });
  }

  // Suggestion 3: Mutual increase
  suggestions.push({
    id: 'mutual-bump',
    type: 'mutual_increase',
    title: 'Reisezeit aller Profile moderat erhöhen',
    description: 'Erhöhe die Reisezeit aller Beteiligten um je +10 Minuten, um einen gemeinsamen Lebensraum zu erschließen.',
  });

  return suggestions;
}
