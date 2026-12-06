import { bbox as turfBbox, buffer, circle, featureCollection, intersect, lineString, union } from '@turf/turf';
import { PriorityHeatmapMode, PriorityHeatmapItem, HeatmapSettings, HeatmapZoneFeature } from '../types';
import { getTransitRegion } from './mvvMatrixService';
import { MUNICH_HIGHWAY_JUNCTIONS } from '../data/highwayJunctions';
import { getHighwayJunctions, getHighwayRamps } from './highwayService';

export type { HeatmapZoneFeature };

export interface PriorityTarget {
  id: string;
  name: string;
  lat: number;
  lng: number;
  type: 'ubahn' | 'sbahn' | 'highway';
  linesOrRoad?: string;
}

let cachedTransitTargetsKey = '';
let cachedUbahnTargets: PriorityTarget[] = [];
let cachedSbahnTargets: PriorityTarget[] = [];
let cachedOsmJunctionsRef: unknown = null;
let cachedHighwayTargets: PriorityTarget[] = [];

function getCachedTransitTargets(): { ubahn: PriorityTarget[]; sbahn: PriorityTarget[] } {
  const activeRegion = getTransitRegion();
  const key = `${activeRegion.id}@${activeRegion.version}:${activeRegion.stations.length}`;
  if (key === cachedTransitTargetsKey) {
    return { ubahn: cachedUbahnTargets, sbahn: cachedSbahnTargets };
  }

  const ubahn: PriorityTarget[] = [];
  const sbahn: PriorityTarget[] = [];

  for (const s of activeRegion.stations) {
    const hasUbahn = s.types.includes('ubahn');
    const hasSbahn = s.types.includes('sbahn');
    if (hasUbahn) {
      ubahn.push({
        id: s.id,
        name: s.name,
        lat: s.lat,
        lng: s.lng,
        type: 'ubahn',
        linesOrRoad: s.lines.filter((l) => l.startsWith('U')).join(', '),
      });
    }
    if (hasSbahn) {
      sbahn.push({
        id: s.id,
        name: s.name,
        lat: s.lat,
        lng: s.lng,
        type: 'sbahn',
        linesOrRoad: s.lines.filter((l) => l.startsWith('S')).join(', '),
      });
    }
  }

  cachedTransitTargetsKey = key;
  cachedUbahnTargets = ubahn;
  cachedSbahnTargets = sbahn;
  return { ubahn, sbahn };
}

function getCachedHighwayTargets(): PriorityTarget[] {
  try {
    const osmJunctions = getHighwayJunctions();
    if (osmJunctions && osmJunctions.length > 0) {
      if (osmJunctions === cachedOsmJunctionsRef) {
        return cachedHighwayTargets;
      }
      cachedOsmJunctionsRef = osmJunctions;
      cachedHighwayTargets = osmJunctions.map((j) => ({
        id: j.properties.id,
        name: j.properties.name,
        lat: j.properties.lat,
        lng: j.properties.lng,
        type: 'highway' as const,
        linesOrRoad: j.properties.ref
          ? `AS ${j.properties.ref}${j.properties.motorway ? ` (${j.properties.motorway})` : ''}`
          : j.properties.motorway || 'Autobahnanschluss',
      }));
      return cachedHighwayTargets;
    }
  } catch {
    // Fall through to built-in junctions
  }

  if (cachedOsmJunctionsRef !== MUNICH_HIGHWAY_JUNCTIONS) {
    cachedOsmJunctionsRef = MUNICH_HIGHWAY_JUNCTIONS;
    cachedHighwayTargets = MUNICH_HIGHWAY_JUNCTIONS.map((j) => ({
      id: j.id,
      name: j.name,
      lat: j.lat,
      lng: j.lng,
      type: 'highway' as const,
      linesOrRoad: j.autobahn,
    }));
  }
  return cachedHighwayTargets;
}

/**
 * Returns the relevant target stations or motorway junctions for the selected priority modes.
 */
export function getPriorityTargets(
  modeOrItems: PriorityHeatmapMode | PriorityHeatmapItem | (PriorityHeatmapItem | PriorityHeatmapMode)[]
): PriorityTarget[] {
  let items: PriorityHeatmapItem[] = [];
  if (Array.isArray(modeOrItems)) {
    items = modeOrItems.filter((i): i is PriorityHeatmapItem => i !== 'none');
  } else if (modeOrItems && modeOrItems !== 'none') {
    items = [modeOrItems as PriorityHeatmapItem];
  }

  if (items.length === 0) return [];

  const targets: PriorityTarget[] = [];
  if (items.includes('ubahn') || items.includes('sbahn')) {
    const { ubahn, sbahn } = getCachedTransitTargets();
    if (items.includes('ubahn')) targets.push(...ubahn);
    if (items.includes('sbahn')) targets.push(...sbahn);
  }
  if (items.includes('highway')) {
    targets.push(...getCachedHighwayTargets());
  }

  return targets;
}

function generateSingleItemZones(
  intersectionGeometry: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon | GeoJSON.GeometryCollection>,
  settings: HeatmapSettings,
  itemType: PriorityHeatmapItem
): HeatmapZoneFeature[] {
  const targets = getPriorityTargets(itemType);
  if (targets.length === 0) return [];

  let bbox: number[];
  try {
    bbox = turfBbox(intersectionGeometry as any);
  } catch {
    return [];
  }

  const maxRadius = Math.max(0.6, settings.radiusKm || 1.5);
  const latMargin = Math.max(0.02, maxRadius / 110.574);
  const midLat = (bbox[1] + bbox[3]) / 2;
  const lngMargin = Math.max(0.03, maxRadius / (111.32 * Math.max(0.1, Math.cos((midLat * Math.PI) / 180))));

  const searchBbox: [number, number, number, number] = [
    bbox[0] - lngMargin,
    bbox[1] - latMargin,
    bbox[2] + lngMargin,
    bbox[3] + latMargin,
  ];

  const relevantTargets = targets.filter(
    (t) =>
      t.lng >= searchBbox[0] &&
      t.lng <= searchBbox[2] &&
      t.lat >= searchBbox[1] &&
      t.lat <= searchBbox[3]
  );

  // For highway, also find all ramp LineStrings within searchBbox for exact corridor buffering
  let relevantRampLines: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  if (itemType === 'highway') {
    try {
      const allRamps = getHighwayRamps();
      relevantRampLines = allRamps
        .filter((r) => {
          const coords = r.geometry.coordinates;
          return coords.some(
            ([lng, lat]) =>
              lng >= searchBbox[0] &&
              lng <= searchBbox[2] &&
              lat >= searchBbox[1] &&
              lat <= searchBbox[3]
          );
        })
        .map((r) => lineString(r.geometry.coordinates));
    } catch {}
  }

  if (relevantTargets.length === 0 && relevantRampLines.length === 0) {
    return [];
  }

  const r1 = maxRadius * 0.35; // e.g. 0.52 km
  const r2 = maxRadius * 0.70; // e.g. 1.05 km
  const r3 = maxRadius * 1.00; // e.g. 1.50 km

  const makeTierBuffer = (radiusKm: number): GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null => {
    const shapes: Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>> = [];

    if (relevantRampLines.length > 0) {
      try {
        const fcRamps = featureCollection(relevantRampLines);
        const bufferedRamps = buffer(fcRamps, radiusKm, { units: 'kilometers' });
        if (bufferedRamps && bufferedRamps.features) {
          shapes.push(...(bufferedRamps.features as any));
        }
      } catch {}
    }

    for (let i = 0; i < relevantTargets.length; i++) {
      const t = relevantTargets[i];
      shapes.push(circle([t.lng, t.lat], radiusKm, { steps: 20, units: 'kilometers' }));
    }

    if (shapes.length === 0) return null;
    if (shapes.length === 1) return shapes[0];

    try {
      const fc = featureCollection(shapes as any);
      const unified = (union as any)(fc);
      if (unified) return unified;
    } catch {}

    let current: Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>> = [...shapes];
    while (current.length > 1) {
      const next: Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>> = [];
      for (let i = 0; i < current.length; i += 2) {
        if (i + 1 < current.length) {
          try {
            const fc = featureCollection([current[i] as any, current[i + 1] as any]);
            const u = (union as any)(fc);
            next.push(u || current[i]);
          } catch {
            next.push(current[i]);
          }
        } else {
          next.push(current[i]);
        }
      }
      current = next;
    }
    return current[0] || null;
  };

  const zones: HeatmapZoneFeature[] = [];

  let colors = {
    tier1: '#2563eb', // intense blue
    tier2: '#38bdf8', // sky blue
    tier3: '#bae6fd', // light ice blue
    modeLabel: 'U-Bahn',
  };

  if (itemType === 'sbahn') {
    colors = {
      tier1: '#15803d', // intense forest green
      tier2: '#22c55e', // bright green
      tier3: '#86efac', // mint green
      modeLabel: 'S-Bahn',
    };
  } else if (itemType === 'highway') {
    colors = {
      tier1: '#ea580c', // intense orange
      tier2: '#f59e0b', // amber
      tier3: '#fde68a', // light yellow
      modeLabel: 'Autobahnanschluss',
    };
  }

  const baseOpacity = settings.intensity || 0.55;

  // Nested tier clipping: buffer1 ⊂ buffer2 ⊂ buffer3, so each inner tier can clip against
  // the outer clipped result and short-circuit immediately if the outer tier is empty.
  let clipped3: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null = null;
  const buffer3 = makeTierBuffer(r3);
  if (buffer3) {
    try {
      const fc = featureCollection([intersectionGeometry as any, buffer3 as any]);
      clipped3 = (intersect as any)(fc);
      if (clipped3 && clipped3.geometry) {
        zones.push({
          geometry: clipped3.geometry,
          tier: 'tier3',
          color: colors.tier3,
          fillOpacity: baseOpacity * 0.45,
          label: `${colors.modeLabel} Reichweite (< ${(r3 * 1000).toFixed(0)}m)`,
          description: `Gute Erreichbarkeit von ${colors.modeLabel}-Stationen im Treffbereich`,
          itemType,
        });
      }
    } catch {}
  }

  if (!clipped3 || !clipped3.geometry) {
    return zones;
  }

  let clipped2: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null = null;
  const buffer2 = makeTierBuffer(r2);
  if (buffer2) {
    try {
      const fc = featureCollection([clipped3 as any, buffer2 as any]);
      clipped2 = (intersect as any)(fc);
      if (clipped2 && clipped2.geometry) {
        zones.push({
          geometry: clipped2.geometry,
          tier: 'tier2',
          color: colors.tier2,
          fillOpacity: baseOpacity * 0.70,
          label: `${colors.modeLabel} Nahbereich (< ${(r2 * 1000).toFixed(0)}m)`,
          description: `Kurze Wege (ca. 8-10 Min Fußweg) zur nächsten Haltestelle`,
          itemType,
        });
      }
    } catch {}
  }

  if (!clipped2 || !clipped2.geometry) {
    return zones;
  }

  const buffer1 = makeTierBuffer(r1);
  if (buffer1) {
    try {
      const fc = featureCollection([clipped2 as any, buffer1 as any]);
      const clipped1 = (intersect as any)(fc);
      if (clipped1 && clipped1.geometry) {
        zones.push({
          geometry: clipped1.geometry,
          tier: 'tier1',
          color: colors.tier1,
          fillOpacity: baseOpacity * 0.95,
          label: `⭐ Top-Lage: Direkte ${colors.modeLabel}-Nähe (< ${(r1 * 1000).toFixed(0)}m)`,
          description: `Unmittelbare Fußnähe (< 5 Min) zum Einstieg!`,
          itemType,
        });
      }
    } catch {}
  }

  return zones;
}

/**
 * Generates layered, graded proximity zones clipped specifically to the common intersection polygon
 * for the chosen priority modes (U-Bahn, S-Bahn or Autobahn).
 */
export function generatePriorityHeatmapZones(
  intersectionGeometry: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon | GeoJSON.GeometryCollection> | null,
  settings: HeatmapSettings
): HeatmapZoneFeature[] {
  if (!intersectionGeometry) {
    return [];
  }

  const items: PriorityHeatmapItem[] =
    settings.selectedItems && settings.selectedItems.length > 0
      ? settings.selectedItems
      : settings.mode && settings.mode !== 'none'
      ? [settings.mode as PriorityHeatmapItem]
      : [];

  if (items.length === 0) {
    return [];
  }

  const allZones: HeatmapZoneFeature[] = [];

  for (const item of items) {
    const singleZones = generateSingleItemZones(intersectionGeometry, settings, item);
    allZones.push(...singleZones);
  }

  return allZones;
}
