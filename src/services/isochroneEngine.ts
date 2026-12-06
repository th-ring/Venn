import { cleanCoords, destination, point, polygon } from '@turf/turf';
import {
  PersonProfile,
  CommuteSchedule,
  TransportMode,
  BasemapProvider,
  BasemapPlatform,
  MapVariant,
  CommuteRouteDetails,
  DEFAULT_TRANSIT_SUBMODES,
  TransitSubMode,
  DEFAULT_ROUTING_PARAMETERS,
} from '../types';
import { generateMvvTransitIsochrone, calculateReachableStations, findShortestTransitTrip, getTransitRegion } from './mvvMatrixService';
import { fillPolygonHoles } from './geometry';
import { encryptSensitiveValue, decryptSensitiveValue } from '../utils/crypto';
import { loadStationWalksheds } from './stationWalkshedService.ts';

interface IsochroneCacheKey {
  lat: number;
  lng: number;
  time: number;
  mode: string;
  direction: string;
  transfers?: number;
  walkToStation?: number;
  walkFromStation?: number;
  transferWait?: number;
  liveTraffic?: boolean;
  smoothing?: boolean;
  fidelity?: string;
  fillHoles?: boolean;
  transitModes?: string;
  walkingSpeedKmh?: number;
  urbanDetourFactor?: number;
  minTransferBufferMin?: number;
  transferRiskBufferMin?: number;
  enableHeadwayPenalty?: boolean;
  cyclingSpeedKmh?: number;
  drivingParkingBufferMin?: number;
  stationCatchmentMode?: string;
}

const isochroneCache = new Map<string, GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>>();
const MAX_ISOCHRONE_CACHE_SIZE = 120;

function setIsochroneCache(
  key: string,
  value: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>
): void {
  if (isochroneCache.size >= MAX_ISOCHRONE_CACHE_SIZE) {
    const oldestKey = isochroneCache.keys().next().value;
    if (oldestKey) isochroneCache.delete(oldestKey);
  }
  isochroneCache.set(key, value);
}

export function clearIsochroneCache(): void {
  isochroneCache.clear();
}

function makeCacheKey(k: IsochroneCacheKey): string {
  const currentRegion = getTransitRegion();
  return `${currentRegion.id}_${currentRegion.version}_${k.lat.toFixed(4)}_${k.lng.toFixed(4)}_${k.time}_${k.mode}_${k.direction}_${k.transfers ?? 'any'}_wTo:${k.walkToStation ?? 5}_wFrom:${k.walkFromStation ?? 5}_${k.transferWait ?? 'any'}_lt:${k.liveTraffic ? 1 : 0}_sm:${k.smoothing ? 1 : 0}_fi:${k.fidelity ?? 'auto'}_fh:${k.fillHoles !== false ? 1 : 0}_tm:${k.transitModes ?? 'all'}_wsk:${k.walkingSpeedKmh ?? 'd'}_udf:${k.urbanDetourFactor ?? 'd'}_mtb:${k.minTransferBufferMin ?? 'd'}_trb:${k.transferRiskBufferMin ?? 'd'}_ehp:${k.enableHeadwayPenalty !== false ? 1 : 0}_csk:${k.cyclingSpeedKmh ?? 'd'}_dpb:${k.drivingParkingBufferMin ?? 'd'}_scm:${k.stationCatchmentMode ?? 'h'}`;
}

export type IsochroneProvider = 'google' | 'ors' | 'calibrated';

export function getSelectedProvider(): IsochroneProvider {
  if (typeof localStorage === 'undefined') return 'google';
  const stored = localStorage.getItem('isochrone_provider') as IsochroneProvider;
  if (stored === 'google' || stored === 'ors') return stored;
  return 'google';
}

export function setSelectedProvider(provider: IsochroneProvider): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('isochrone_provider', provider);
  }
}

export function hasGoogleMapsApiKey(): boolean {
  return !!getGoogleMapsApiKey();
}

export function hasOrsApiKey(): boolean {
  return !!getOrsApiKey();
}

export function getBasemapPlatform(): BasemapPlatform {
  if (typeof localStorage === 'undefined') return 'osm';
  const stored = localStorage.getItem('basemap_platform');
  if (stored === 'google' || stored === 'osm' || stored === 'carto' || stored === 'memomaps') return stored;
  if (stored === 'opnv') return 'memomaps';
  // Fallback to older basemap_provider if present
  const oldProvider = localStorage.getItem('basemap_provider');
  if (oldProvider && oldProvider.startsWith('google')) return 'google';
  if (oldProvider && oldProvider.startsWith('carto')) return 'carto';
  if (oldProvider && (oldProvider.startsWith('memomaps') || oldProvider.startsWith('opnv'))) return 'memomaps';
  return 'osm';
}

export function setBasemapPlatform(platform: BasemapPlatform): void {
  if (typeof localStorage !== 'undefined') {
    const normalized = platform === 'opnv' ? 'memomaps' : platform;
    localStorage.setItem('basemap_platform', normalized);
    localStorage.setItem('basemap_provider', `${normalized}_${getMapVariant()}`);
  }
}

export function getMapVariant(): MapVariant {
  if (typeof localStorage === 'undefined') return 'normal';
  const stored = localStorage.getItem('map_variant') as MapVariant;
  const validVariants: MapVariant[] = [
    'normal',
    'satellite',
    'streets',
    'transit',
    'memomaps',
    'topo',
    'railway',
    'carto_light',
    'carto_dark',
    'carto_voyager',
  ];
  if (stored && validVariants.includes(stored)) {
    return stored;
  }
  // Fallback check from old basemap_provider
  const oldProvider = localStorage.getItem('basemap_provider');
  if (oldProvider === 'google_satellite') return 'satellite';
  if (oldProvider === 'google_terrain') return 'normal';
  return 'normal';
}

export function setMapVariant(variant: MapVariant): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('map_variant', variant);
    localStorage.setItem('basemap_provider', `${getBasemapPlatform()}_${variant}`);
  }
}

export function getSelectedBasemap(): BasemapProvider {
  return `${getBasemapPlatform()}_${getMapVariant()}` as BasemapProvider;
}

export function setSelectedBasemap(provider: BasemapProvider): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('basemap_provider', provider);
    if (provider.startsWith('google')) {
      localStorage.setItem('basemap_platform', 'google');
      if (provider.includes('satellite')) localStorage.setItem('map_variant', 'satellite');
      else if (provider.includes('transit')) localStorage.setItem('map_variant', 'transit');
      else if (provider.includes('streets')) localStorage.setItem('map_variant', 'streets');
      else localStorage.setItem('map_variant', 'normal');
    } else if (provider.startsWith('carto')) {
      localStorage.setItem('basemap_platform', 'carto');
      if (provider.includes('dark')) localStorage.setItem('map_variant', 'carto_dark');
      else if (provider.includes('voyager')) localStorage.setItem('map_variant', 'carto_voyager');
      else localStorage.setItem('map_variant', 'carto_light');
    } else if (provider.startsWith('memomaps') || provider.startsWith('opnv')) {
      localStorage.setItem('basemap_platform', 'memomaps');
      localStorage.setItem('map_variant', 'memomaps');
    } else {
      localStorage.setItem('basemap_platform', 'osm');
      if (provider.includes('satellite')) localStorage.setItem('map_variant', 'satellite');
      else if (provider.includes('transit')) localStorage.setItem('map_variant', 'transit');
      else if (provider.includes('streets')) localStorage.setItem('map_variant', 'streets');
      else if (provider.includes('memomaps')) localStorage.setItem('map_variant', 'memomaps');
      else if (provider.includes('topo')) localStorage.setItem('map_variant', 'topo');
      else localStorage.setItem('map_variant', 'normal');
    }
  }
}

export function getRailwayOverlayEnabled(): boolean {
  if (typeof localStorage === 'undefined') return false;
  return localStorage.getItem('railway_overlay_enabled') === 'true';
}

export function setRailwayOverlayEnabled(enabled: boolean): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('railway_overlay_enabled', enabled ? 'true' : 'false');
  }
}

/**
 * Checks whether user has configured a Google Maps API key in localStorage
 */
export function getGoogleMapsApiKey(): string {
  if (typeof localStorage === 'undefined') return '';
  const stored = localStorage.getItem('google_maps_api_key');
  if (stored) return decryptSensitiveValue(stored);
  // In development mode only, allow .env fallback for local debugging without leaking into production builds
  if ((import.meta as any).env?.DEV) {
    return ((import.meta as any).env?.VITE_GOOGLE_MAPS_API_KEY as string) || '';
  }
  return '';
}

export function setGoogleMapsApiKey(key: string): void {
  if (typeof localStorage === 'undefined') return;
  const trimmed = key ? key.trim() : '';
  if (trimmed) {
    localStorage.setItem('google_maps_api_key', encryptSensitiveValue(trimmed));
  } else {
    localStorage.removeItem('google_maps_api_key');
  }
}

/**
 * Checks whether user has configured an OpenRouteService API key in localStorage
 */
export function getOrsApiKey(): string {
  if (typeof localStorage === 'undefined') return '';
  const stored = localStorage.getItem('ors_api_key');
  if (stored) return decryptSensitiveValue(stored);
  // In development mode only, allow .env fallback for local debugging without leaking into production builds
  if ((import.meta as any).env?.DEV) {
    return ((import.meta as any).env?.VITE_ORS_API_KEY as string) || '';
  }
  return '';
}

export function setOrsApiKey(key: string): void {
  if (typeof localStorage === 'undefined') return;
  const trimmed = key ? key.trim() : '';
  if (trimmed) {
    localStorage.setItem('ors_api_key', encryptSensitiveValue(trimmed));
  } else {
    localStorage.removeItem('ors_api_key');
  }
}

export interface IsochroneFetchResult {
  feature: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null;
  error?: string;
  statusCode?: number;
}

/**
 * Calls the official Google Maps Isochrones API (https://developers.google.com/maps/documentation/isochrones)
 * Currently in Public Preview!
 * Note: Google Maps Isochrones API currently supports DRIVE, BICYCLE, WALK, TWO_WHEELER.
 */
async function fetchGoogleIsochrone(
  profile: PersonProfile,
  schedule: CommuteSchedule,
  apiKey: string
): Promise<IsochroneFetchResult> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    return {
      feature: null,
      error: 'Kein Google Maps API-Key hinterlegt',
    };
  }

  // Google Isochrones API limits:
  // DRIVE: max 3600s (60 min), WALK / BICYCLE: max 7200s (120 min)
  const durationSeconds = Math.min(
    profile.travelTimeMinutes * 60,
    profile.mode === 'driving' ? 3600 : 7200
  );

  let googleMode = 'DRIVE';
  if (profile.mode === 'cycling') googleMode = 'BICYCLE';
  if (profile.mode === 'walking') googleMode = 'WALK';

  const opts = schedule.options ?? {
    liveTraffic: false,
    enableSmoothing: true,
    fidelity: 'AUTOMATIC',
  };

  let routingPreference = 'TRAFFIC_UNAWARE';
  if (opts.liveTraffic && googleMode === 'DRIVE') {
    routingPreference = 'TRAFFIC_AWARE';
  }

  let polygonFidelity = 'POLYGON_FIDELITY_UNSPECIFIED';
  if (opts.fidelity === 'LOW') polygonFidelity = 'LOW';
  if (opts.fidelity === 'MEDIUM') polygonFidelity = 'MEDIUM';
  if (opts.fidelity === 'HIGH') polygonFidelity = 'HIGH';

  const payload = {
    location: {
      latitude: Number(profile.lat),
      longitude: Number(profile.lng),
    },
    travelDuration: `${durationSeconds}s`,
    travelMode: googleMode,
    travelDirection: schedule.direction === 'to_work' ? 'TO' : 'FROM',
    routingPreference: routingPreference,
    enableSmoothing: opts.enableSmoothing,
    polygonFidelity: polygonFidelity,
  };

  // Attempt proxy endpoint first (avoids CORS issues), then direct API endpoint
  // API key is strictly passed in headers ('X-Goog-Api-Key') to avoid leak in URL query logs
  const endpoints = [
    '/api/google-isochrone',
    'https://isochrones.googleapis.com/v1/isochrones:generate',
  ];

  let lastError = 'Google Maps Isochronen API nicht erreichbar';
  let lastStatus: number | undefined;

  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': trimmedKey,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        lastStatus = res.status;
        const errText = await res.text().catch(() => '');
        let errJson: any = null;
        try {
          errJson = JSON.parse(errText);
        } catch {}
        const serverMsg = errJson?.error?.message || errText || '';

        if (res.status === 400) {
          lastError = `Google Maps: Ungültige Parameter (${serverMsg || 'HTTP 400'})`;
        } else if (res.status === 403) {
          lastError = `Google Maps API-Key abgewiesen oder Isochrones API nicht aktiviert (${serverMsg || 'HTTP 403'})`;
        } else if (res.status === 429) {
          lastError = `Google Maps Kontingent/Rate-Limit erreicht (HTTP 429)`;
        } else {
          lastError = `Google Maps Fehler (HTTP ${res.status}): ${serverMsg || 'Unbekannter Serverfehler'}`;
        }
        continue;
      }

      const data = await res.json();
      if (data.isochrone && data.isochrone.geoJson) {
        let feature: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> = {
          type: 'Feature',
          geometry: data.isochrone.geoJson,
          properties: {
            source: 'google',
            provider: 'google',
            isFallback: false,
            travelTimeMinutes: profile.travelTimeMinutes,
            mode: profile.mode,
          },
        };

        // If hole-filling is enabled (default true), eliminate artificial interior void artifacts
        if (opts.fillHoles !== false) {
          feature = fillPolygonHoles(feature);
        }

        return { feature };
      }
    } catch (err: any) {
      lastError = `Netzwerkfehler Google Maps Isochrones API: ${err?.message || 'Verbindung fehlgeschlagen'}`;
    }
  }

  return {
    feature: null,
    error: lastError,
    statusCode: lastStatus,
  };
}

/**
 * Calls OpenRouteService (HeiGIT) Isochrones API v2
 * Supports: driving-car, cycling-regular, foot-walking
 */
async function fetchOrsIsochrone(
  profile: PersonProfile,
  schedule: CommuteSchedule,
  apiKey: string
): Promise<IsochroneFetchResult> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    return {
      feature: null,
      error: 'Kein OpenRouteService API-Key hinterlegt',
    };
  }

  let orsProfile = 'driving-car';
  if (profile.mode === 'cycling') orsProfile = 'cycling-regular';
  if (profile.mode === 'walking') orsProfile = 'foot-walking';

  // Range clamping based on ORS free tier limits:
  // foot-walking: max 1800s (30 min)
  // driving-car: max 3000s (50 min)
  // cycling-regular: max 3600s (60 min)
  let maxSeconds = 3000;
  if (profile.mode === 'walking') maxSeconds = 1800;
  if (profile.mode === 'cycling') maxSeconds = 3600;

  const rawSeconds = profile.travelTimeMinutes * 60;
  const clampedSeconds = Math.min(rawSeconds, maxSeconds);

  const opts = schedule.options ?? {
    liveTraffic: false,
    enableSmoothing: true,
    fidelity: 'AUTOMATIC',
  };

  const url = `https://api.heigit.org/openrouteservice/v2/isochrones/${orsProfile}`;
  const payload = {
    locations: [[profile.lng, profile.lat]],
    range: [clampedSeconds],
    range_type: 'time',
  };

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': trimmedKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      const data = await res.json();
      if (data.features && data.features.length > 0) {
        let feature = data.features[0] as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>;
        if (opts.fillHoles !== false) {
          feature = fillPolygonHoles(feature);
        }
        feature.properties = {
          ...feature.properties,
          source: 'ors',
          provider: 'ors',
          isFallback: false,
          travelTimeMinutes: profile.travelTimeMinutes,
          mode: profile.mode,
        };
        return { feature };
      }
      return {
        feature: null,
        error: 'OpenRouteService hat keine Isochrone zurückgegeben',
        statusCode: res.status,
      };
    }

    const errData = await res.json().catch(() => null);
    const serverMessage =
      errData?.error?.message ||
      errData?.error ||
      (typeof errData === 'string' ? errData : '');

    let readableError = `OpenRouteService HTTP ${res.status}`;
    if (res.status === 401 || res.status === 403) {
      readableError = `OpenRouteService API-Key ungültig oder abgewiesen (HTTP ${res.status})`;
    } else if (res.status === 429) {
      readableError = `OpenRouteService Rate-Limit überschritten (HTTP 429)`;
    } else if (serverMessage) {
      readableError = `OpenRouteService: ${serverMessage} (HTTP ${res.status})`;
    }

    return {
      feature: null,
      error: readableError,
      statusCode: res.status,
    };
  } catch (err: any) {
    return {
      feature: null,
      error: `Netzwerkfehler beim Erreichen von OpenRouteService: ${err?.message || 'Verbindung fehlgeschlagen'}`,
    };
  }
}

/**
 * Generates an isochrone polygon for a person profile.
 * Supports:
 * 1. Google Maps Isochrones API (Public Preview)
 * 2. OpenRouteService (ORS)
 * 3. Calibrated multi-modal routing engine (Default, zero setup required)
 */
export async function generateIsochrone(
  profile: PersonProfile,
  schedule: CommuteSchedule,
  overrideConfig?: {
    googleMapsApiKey?: string;
    orsApiKey?: string;
    selectedProvider?: IsochroneProvider;
  }
): Promise<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>> {
  const googleKey = overrideConfig?.googleMapsApiKey ?? getGoogleMapsApiKey();
  const orsKey = overrideConfig?.orsApiKey ?? getOrsApiKey();
  const provider = overrideConfig?.selectedProvider ?? getSelectedProvider();

  const opts = schedule.options ?? {
    liveTraffic: false,
    enableSmoothing: true,
    fidelity: 'AUTOMATIC',
  };

  const effectiveTransitModes =
    profile.transitModes && profile.transitModes.length > 0
      ? profile.transitModes
      : opts.transitModes && opts.transitModes.length > 0
      ? opts.transitModes
      : DEFAULT_TRANSIT_SUBMODES;

  const transitModesStr = [...effectiveTransitModes].sort().join(',');

  const cacheKey = makeCacheKey({
    lat: profile.lat,
    lng: profile.lng,
    time: profile.travelTimeMinutes,
    mode: profile.mode,
    direction: schedule.direction,
    transfers: profile.maxTransfers,
    walkToStation: profile.maxWalkToStationMin,
    walkFromStation: profile.maxWalkFromStationMin,
    transferWait: profile.maxTransferWaitMin,
    liveTraffic: opts.liveTraffic,
    smoothing: opts.enableSmoothing,
    fidelity: opts.fidelity,
    fillHoles: opts.fillHoles !== false,
    transitModes: transitModesStr,
    walkingSpeedKmh: opts.walkingSpeedKmh,
    urbanDetourFactor: opts.urbanDetourFactor,
    minTransferBufferMin: opts.minTransferBufferMin,
    transferRiskBufferMin: opts.transferRiskBufferMin,
    enableHeadwayPenalty: opts.enableHeadwayPenalty,
    cyclingSpeedKmh: opts.cyclingSpeedKmh,
    drivingParkingBufferMin: opts.drivingParkingBufferMin,
    stationCatchmentMode: opts.stationCatchmentMode,
  }) + `_${provider}_${googleKey ? 'g' : ''}_${orsKey ? 'o' : ''}`;

  if (isochroneCache.has(cacheKey)) {
    return isochroneCache.get(cacheKey)!;
  }

  // 1. For Transit: Use official MVV/MVG Haltestellen- & Fahrzeitmatrix
  if (profile.mode === 'transit') {
    try {
      if (opts.stationCatchmentMode === 'walkshed') {
        const currentRegion = getTransitRegion();
        await loadStationWalksheds(currentRegion.id);
      }
      const mvvPolygon = generateMvvTransitIsochrone(profile, effectiveTransitModes, opts, schedule);
      if (mvvPolygon && mvvPolygon.geometry) {
        mvvPolygon.properties = {
          ...mvvPolygon.properties,
          source: 'transit_metro_matrix',
          provider: 'transit_metro_matrix',
          isFallback: false,
        };
        setIsochroneCache(cacheKey, mvvPolygon);
        return mvvPolygon;
      }
    } catch (err: any) {
      console.warn('MVV transit calculation failed:', err);
      const errorPoly: GeoJSON.Feature<GeoJSON.Polygon> = {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [],
        },
        properties: {
          source: 'transit_metro_matrix_error',
          provider: 'transit_metro_matrix',
          requestedProvider: 'transit_metro_matrix',
          isFallback: true,
          fallbackReason: `ÖPNV-Fahrzeitmatrix fehlgeschlagen (${err?.message || 'Unerwarteter Fehler'})`,
        },
      };
      return errorPoly;
    }
  }

  // 2. Google Maps requested (for driving, cycling, walking)
  if (provider === 'google') {
    if (!googleKey) {
      const emptyPoly: GeoJSON.Feature<GeoJSON.Polygon> = {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [],
        },
        properties: {
          source: 'api_key_required',
          provider: 'google',
          requestedProvider: 'google',
          isFallback: true,
          requiresApiKey: true,
          fallbackReason: 'Google Maps gewählt, aber kein API-Key in den Einstellungen hinterlegt.',
        },
      };
      return emptyPoly;
    }

    const res = await fetchGoogleIsochrone(profile, schedule, googleKey);
    if (res.feature) {
      setIsochroneCache(cacheKey, res.feature);
      return res.feature;
    }

    // Google failed -> return empty feature with actual API error (no synthetic fallback)
    const errorPoly: GeoJSON.Feature<GeoJSON.Polygon> = {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [],
      },
      properties: {
        source: 'api_error',
        provider: 'google',
        requestedProvider: 'google',
        isFallback: true,
        requiresApiKey: res.statusCode === 403,
        fallbackReason: res.error || 'Google Maps Isochronen API fehlgeschlagen',
        statusCode: res.statusCode,
      },
    };
    return errorPoly;
  }

  // 3. OpenRouteService requested (for driving, cycling, walking)
  if (provider === 'ors') {
    if (!orsKey) {
      const emptyPoly: GeoJSON.Feature<GeoJSON.Polygon> = {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [],
        },
        properties: {
          source: 'api_key_required',
          provider: 'ors',
          requestedProvider: 'ors',
          isFallback: true,
          requiresApiKey: true,
          fallbackReason: 'OpenRouteService gewählt, aber kein API-Key in den Einstellungen hinterlegt.',
        },
      };
      return emptyPoly;
    }

    const res = await fetchOrsIsochrone(profile, schedule, orsKey);
    if (res.feature) {
      setIsochroneCache(cacheKey, res.feature);
      return res.feature;
    }

    // ORS failed -> return empty feature with actual API error (no synthetic fallback)
    const errorPoly: GeoJSON.Feature<GeoJSON.Polygon> = {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [],
      },
      properties: {
        source: 'api_error',
        provider: 'ors',
        requestedProvider: 'ors',
        isFallback: true,
        requiresApiKey: res.statusCode === 403 || res.statusCode === 401,
        fallbackReason: res.error || 'OpenRouteService API fehlgeschlagen',
        statusCode: res.statusCode,
      },
    };
    return errorPoly;
  }

  // 4. Default / Fallback: Enforce API routing (default to Google Maps)
  if (!googleKey && !orsKey) {
    return {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [],
      },
      properties: {
        source: 'api_key_required',
        provider: 'google',
        requestedProvider: 'google',
        isFallback: true,
        requiresApiKey: true,
        fallbackReason: 'Routing-API-Key erforderlich (Google Maps oder OpenRouteService).',
      },
    };
  }

  if (googleKey) {
    const res = await fetchGoogleIsochrone(profile, schedule, googleKey);
    if (res.feature) {
      setIsochroneCache(cacheKey, res.feature);
      return res.feature;
    }
  }

  if (orsKey) {
    const res = await fetchOrsIsochrone(profile, schedule, orsKey);
    if (res.feature) {
      setIsochroneCache(cacheKey, res.feature);
      return res.feature;
    }
  }

  return {
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [],
    },
    properties: {
      source: 'api_error',
      provider: 'google',
      requestedProvider: 'google',
      isFallback: true,
      requiresApiKey: true,
      fallbackReason: 'Keine funktionierende Routing-API verfügbar.',
    },
  };
}

/**
 * Generates an accurate, topologically sound isochrone polygon.
 * Modeled on empirical transit and road network properties:
 * - Walking: 4.8 km/h, road winding factor 1.33
 * - Cycling: 16 km/h, road winding factor 1.25
 * - Driving: 38 km/h urban core, 75-100 km/h highway corridors, rush hour penalty
 * - Transit: rapid transit radial fingers (52 km/h) + local bus grid (20 km/h) - transfer overhead
 */
function generateCalibratedIsochrone(
  profile: PersonProfile,
  schedule: CommuteSchedule
): GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> {
  const {
    lat,
    lng,
    travelTimeMinutes,
    mode,
    maxTransfers = 1,
    maxWalkToStationMin = 5,
    maxTransferWaitMin = 5,
  } = profile;

  const opts = schedule.options ?? {
    liveTraffic: false,
    enableSmoothing: true,
    fidelity: 'AUTOMATIC',
  };

  // Determine rush hour speed penalty
  const isRushHour =
    opts.liveTraffic &&
    schedule.dayOfWeek === 'workday' &&
    ((schedule.time >= '07:30' && schedule.time <= '09:30') || (schedule.time >= '16:30' && schedule.time <= '18:30'));

  // Number of radial ray samples based on fidelity
  let numRays = 48;
  if (opts.fidelity === 'LOW') numRays = 18;
  if (opts.fidelity === 'MEDIUM') numRays = 36;
  if (opts.fidelity === 'HIGH') numRays = 72;

  const rayAngleStep = (2 * Math.PI) / numRays;

  // Compute maximum distance in km based on modal physics
  let baseRadiusKm = 0;
  let detourFactor = 1.3;

  switch (mode) {
    case 'walking': {
      const walkSpeedKmh = opts.walkingSpeedKmh ?? DEFAULT_ROUTING_PARAMETERS.walkingSpeedKmh;
      const speedKmPerMin = walkSpeedKmh / 60;
      detourFactor = opts.urbanDetourFactor ?? DEFAULT_ROUTING_PARAMETERS.urbanDetourFactor;
      baseRadiusKm = (travelTimeMinutes * speedKmPerMin) / detourFactor;
      break;
    }
    case 'cycling': {
      const cycleSpeedKmh = opts.cyclingSpeedKmh ?? DEFAULT_ROUTING_PARAMETERS.cyclingSpeedKmh;
      const speedKmPerMin = cycleSpeedKmh / 60;
      detourFactor = 1.25;
      baseRadiusKm = (travelTimeMinutes * speedKmPerMin) / detourFactor;
      break;
    }
    case 'driving': {
      const parkingBuffer = opts.drivingParkingBufferMin ?? DEFAULT_ROUTING_PARAMETERS.drivingParkingBufferMin;
      const effectiveDrivingTime = Math.max(1, travelTimeMinutes - parkingBuffer);
      const trafficMultiplier = isRushHour ? 0.74 : (opts.liveTraffic ? 0.88 : 1.0);
      let effectiveSpeedKmh = 38;
      if (effectiveDrivingTime > 10) {
        // Longer travel time taps into autobahns/expressways (speeds up to 76 km/h)
        const highwayPortion = Math.min((effectiveDrivingTime - 10) / 25, 1.0);
        effectiveSpeedKmh = 38 + highwayPortion * 38; // Up to 76 km/h
      }
      detourFactor = 1.28;
      baseRadiusKm = ((effectiveDrivingTime / 60) * effectiveSpeedKmh * trafficMultiplier) / detourFactor;
      break;
    }
    case 'transit': {
      // Transit combines station walk (capped to first mile walk budget), waiting/transfer time, rail speed, and bus network
      const walkTime = Math.min(maxWalkToStationMin, travelTimeMinutes * 0.35);
      const remainingTime = Math.max(0, travelTimeMinutes - walkTime);

      // Deduct transfer penalties using configured buffers and headway toggle
      const estimatedTransfers = Math.min(maxTransfers, Math.floor(travelTimeMinutes / 25));
      const minTransfer = opts.minTransferBufferMin ?? DEFAULT_ROUTING_PARAMETERS.minTransferBufferMin;
      const riskBuffer = opts.transferRiskBufferMin ?? DEFAULT_ROUTING_PARAMETERS.transferRiskBufferMin;
      const headwayAdd = opts.enableHeadwayPenalty !== false ? 2.5 : 0;
      const transferPenaltyPerChange = Math.min(maxTransferWaitMin, minTransfer + riskBuffer + headwayAdd);
      const effectiveRideTime = Math.max(4, remainingTime - estimatedTransfers * transferPenaltyPerChange);

      // Composite transit speed (U/S-Bahn lines vs. bus grid)
      const transitSpeedKmh = 32 + Math.min(effectiveRideTime * 0.35, 20);
      detourFactor = 1.25;
      baseRadiusKm = ((effectiveRideTime / 60) * transitSpeedKmh) / detourFactor;
      break;
    }
  }

  // Ensure positive radius
  baseRadiusKm = Math.max(0.4, baseRadiusKm);

  // Generate radial polygon vertices with realistic directional variability
  // e.g. Major radial axes (corridors at 0°, 45°, 90°, 135°, 180°, etc.)
  const coordinates: [number, number][] = [];

  for (let i = 0; i < numRays; i++) {
    const angle = i * rayAngleStep;

    // Organic structural perturbation based on compass direction and coordinates
    let radialMultiplier = 1.0;

    if (mode === 'driving' || mode === 'transit') {
      const corridorWave1 = Math.cos(4 * angle) * 0.18;
      const corridorWave2 = Math.sin(2 * angle + lat) * 0.12;
      const microVariance = Math.cos(8 * angle + lng) * 0.06;
      radialMultiplier = Math.min(1.0, 1.0 + corridorWave1 + corridorWave2 + microVariance);

      if (mode === 'transit') {
        const railBoost = Math.pow(Math.cos(2 * angle - 0.4), 4) * 0.35;
        radialMultiplier = Math.min(1.0, radialMultiplier + railBoost);
      }
    } else if (mode === 'cycling') {
      const cycleWave = Math.sin(3 * angle) * 0.12 + Math.cos(5 * angle) * 0.05;
      radialMultiplier = Math.min(1.0, 1.0 + cycleWave);
    } else {
      const walkWave = Math.sin(4 * angle) * 0.06 + Math.cos(2 * angle) * 0.04;
      radialMultiplier = Math.min(1.0, 1.0 + walkWave);
    }

    let rayDistanceKm = baseRadiusKm * Math.max(0.65, radialMultiplier);

    // If smoothing is disabled, quantize distance into stepped discrete grid bands
    if (!opts.enableSmoothing) {
      const stepKm = baseRadiusKm * 0.15;
      rayDistanceKm = Math.max(0.3, Math.round(rayDistanceKm / stepKm) * stepKm);
    }

    // Project [lng, lat] from center along bearing
    const bearingDeg = (angle * 180) / Math.PI;
    const originPoint = point([lng, lat]);
    const dest = destination(originPoint, rayDistanceKm, bearingDeg, { units: 'kilometers' });

    coordinates.push(dest.geometry.coordinates as [number, number]);
  }

  // Close the polygon loop
  coordinates.push(coordinates[0]);

  let poly = polygon([coordinates]);

  // Clean and smooth coordinates using turf
  try {
    poly = cleanCoords(poly);
  } catch {
    // Keep original if cleanCoords fails
  }

  return poly;
}

const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;

function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lng2 - lng1) * DEG_TO_RAD;
  const rLat1 = lat1 * DEG_TO_RAD;
  const rLat2 = lat2 * DEG_TO_RAD;
  const sinDLat = Math.sin(dLat * 0.5);
  const sinDLon = Math.sin(dLon * 0.5);
  const a = sinDLat * sinDLat + sinDLon * sinDLon * Math.cos(rLat1) * Math.cos(rLat2);
  return 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * EARTH_RADIUS_KM;
}

/**
 * Accurately estimates the commute time in minutes from any map location (origin)
 * to a specific person's destination.
 */
export function estimateCommuteTime(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  mode: TransportMode,
  schedule: CommuteSchedule,
  maxTransfers = 1,
  maxWalkToStationMin = 5,
  maxWalkFromStationMin = 5,
  transitModes?: TransitSubMode[]
): { travelTimeMinutes: number; distanceKm: number; details?: CommuteRouteDetails } {
  const straightDistKm = haversineDistanceKm(origin.lat, origin.lng, destination.lat, destination.lng);

  const liveTraffic = schedule.options?.liveTraffic ?? false;
  const isRushHour =
    liveTraffic &&
    schedule.dayOfWeek === 'workday' &&
    ((schedule.time >= '07:30' && schedule.time <= '09:30') || (schedule.time >= '16:30' && schedule.time <= '18:30'));

  let roadDistanceKm = straightDistKm;
  let travelTimeMin = 0;
  let details: CommuteRouteDetails | undefined;

  switch (mode) {
    case 'walking': {
      const walkSpeedKmh = schedule.options?.walkingSpeedKmh ?? DEFAULT_ROUTING_PARAMETERS.walkingSpeedKmh;
      const detour = schedule.options?.urbanDetourFactor ?? DEFAULT_ROUTING_PARAMETERS.urbanDetourFactor;
      roadDistanceKm = straightDistKm * detour;
      travelTimeMin = (roadDistanceKm / walkSpeedKmh) * 60;
      details = {
        summary: `Zu Fuß (${roadDistanceKm.toFixed(1)} km)`,
        steps: [
          `ca. ${Math.round(travelTimeMin)} Min Fußweg bei ~${walkSpeedKmh.toFixed(1)} km/h`,
          `Fußgängerpfad & Straßenquerungen (Detour ${detour.toFixed(2)}, ${roadDistanceKm.toFixed(1)} km)`,
        ],
      };
      break;
    }
    case 'cycling': {
      const cycleSpeedKmh = schedule.options?.cyclingSpeedKmh ?? DEFAULT_ROUTING_PARAMETERS.cyclingSpeedKmh;
      roadDistanceKm = straightDistKm * 1.25;
      travelTimeMin = (roadDistanceKm / cycleSpeedKmh) * 60;
      details = {
        summary: `Fahrrad / E-Bike (${roadDistanceKm.toFixed(1)} km)`,
        steps: [
          `ca. ${Math.round(travelTimeMin)} Min bei ~${cycleSpeedKmh.toFixed(1)} km/h`,
          `Befestigte Radwege & Nebenstraßen (${roadDistanceKm.toFixed(1)} km)`,
        ],
      };
      break;
    }
    case 'driving': {
      const parkingBuffer = schedule.options?.drivingParkingBufferMin ?? DEFAULT_ROUTING_PARAMETERS.drivingParkingBufferMin;
      const trafficMultiplier = isRushHour ? 0.74 : (liveTraffic ? 0.88 : 1.0);
      roadDistanceKm = straightDistKm * 1.28;
      let speedKmh = 38;
      if (roadDistanceKm > 6) {
        speedKmh = Math.min(85, 38 + (roadDistanceKm - 6) * 3.5);
      }
      speedKmh *= trafficMultiplier;
      const driveTimeOnly = (roadDistanceKm / speedKmh) * 60;
      travelTimeMin = driveTimeOnly + parkingBuffer;

      details = {
        summary: `Pkw über Straßennetz (${roadDistanceKm.toFixed(1)} km)`,
        steps: [
          `ca. ${Math.round(driveTimeOnly)} Min reine Fahrzeit (${roadDistanceKm.toFixed(1)} km)`,
          isRushHour
            ? `Berufsverkehr-Verzögerung einberechnet`
            : liveTraffic
            ? `Leichte Verkehrsverzögerung einberechnet`
            : `Normaler Verkehrsfluss`,
          `+${parkingBuffer.toFixed(0)} Min Zeitpuffer für Parkplatzsuche & Ampelschaltungen`,
        ],
      };
      break;
    }
    case 'transit': {
      roadDistanceKm = straightDistKm * 1.22;
      const walkSpeedKmh = schedule.options?.walkingSpeedKmh ?? DEFAULT_ROUTING_PARAMETERS.walkingSpeedKmh;
      const detour = schedule.options?.urbanDetourFactor ?? DEFAULT_ROUTING_PARAMETERS.urbanDetourFactor;
      // Direct walking if very close (< 800m)
      const directWalkMin = ((straightDistKm * detour) / walkSpeedKmh) * 60;
      if (straightDistKm <= 0.8) {
        travelTimeMin = directWalkMin;
        details = {
          summary: `Fußweg (< 800m)`,
          steps: [`Direkter Fußweg (${Math.round(straightDistKm * 1000)} m, ca. ${Math.round(travelTimeMin)} Min bei ~${walkSpeedKmh.toFixed(1)} km/h)`],
        };
        break;
      }

      // Check if reachable via Transit network matrix (U-Bahn, S-Bahn, Tram, Bus, Train)
      try {
        const directTrip = findShortestTransitTrip(
          origin,
          destination,
          {
            id: 'temp-calc',
            name: 'Transit Calc',
            address: '',
            visible: true,
            color: '#000',
            lat: destination.lat,
            lng: destination.lng,
            travelTimeMinutes: 90,
            mode: 'transit',
            maxTransfers,
            maxWalkToStationMin,
            maxWalkFromStationMin,
            transitModes,
          },
            transitModes && transitModes.length > 0
            ? transitModes
            : schedule.options?.transitModes && schedule.options.transitModes.length > 0
            ? schedule.options.transitModes
            : DEFAULT_TRANSIT_SUBMODES,
          schedule.options,
          schedule
        );

        if (directTrip && directTrip.routeFound) {
          travelTimeMin = directTrip.travelTimeMinutes;
          details = {
            summary: directTrip.linesUsed.length > 0 ? directTrip.linesUsed.join(' + ') : 'ÖPNV-Verbindung',
            firstMileWalkMin: directTrip.firstMileWalkMin,
            firstMileStationName: directTrip.firstMileStationName,
            firstMileWalkLimitMin: directTrip.firstMileWalkLimitMin ?? maxWalkToStationMin,
            inVehicleMin: directTrip.inVehicleMin,
            linesUsed: directTrip.linesUsed,
            transfersCount: directTrip.transfersCount,
            lastMileWalkMin: directTrip.lastMileWalkMin,
            lastMileStationName: directTrip.lastMileStationName,
            lastMileWalkLimitMin: directTrip.lastMileWalkLimitMin ?? maxWalkFromStationMin,
            steps: directTrip.steps,
            isFallback: false,
          };
          break;
        }
      } catch {
        // Fallback to calibrated transit calculation
      }

      // Walking to/from transit stop (e.g. 5-10 min)
      // Clearly marked as unserviced distance-based approximation when no station in network
      const walkAccessTime = Math.min(maxWalkToStationMin, 7);
      const walkDestTime = Math.min(maxWalkFromStationMin, 6);
      const speedKmh = roadDistanceKm > 4 ? 44 : 24;
      const inVehicleTime = (roadDistanceKm / speedKmh) * 60;
      const transfers = Math.min(maxTransfers, Math.floor(roadDistanceKm / 7));
      const transferDelay = transfers * 4;
      const rawTransitTime = walkAccessTime + inVehicleTime + transferDelay + walkDestTime;
      // Monotonicity guarantee: transit fallback with access/egress cannot be faster than pure walking on short paths
      travelTimeMin = Math.max(directWalkMin, rawTransitTime);

      details = {
        summary: `ÖPNV-Näherung (keine Haltestelle)`,
        isFallback: true,
        fallbackReason: 'Keine Haltestelle im fußläufigen Einzugsbereich gefunden – Berechnung basiert auf Distanz-Näherung',
        firstMileWalkMin: walkAccessTime,
        firstMileWalkLimitMin: maxWalkToStationMin,
        inVehicleMin: Math.round(inVehicleTime),
        transfersCount: transfers,
        lastMileWalkMin: walkDestTime,
        lastMileWalkLimitMin: maxWalkFromStationMin,
        steps: [
          `Hinweis: Keine Haltestelle im Fußweg-Radius gefunden (Netz-Fallback).`,
          `ca. ${walkAccessTime} Min Fußweg zur fiktiven Einstiegshaltestelle (max. ${maxWalkToStationMin} Min)`,
          `ca. ${Math.round(inVehicleTime)} Min Fahrt über Straßennetz (${transfers} ${transfers === 1 ? 'Umstieg' : 'Umstiege'})`,
          `ca. ${walkDestTime} Min Fußweg zum Zielort (max. ${maxWalkFromStationMin} Min)`,
        ],
      };
      break;
    }
  }

  return {
    travelTimeMinutes: Math.max(1, Math.round(travelTimeMin)),
    distanceKm: Math.round(roadDistanceKm * 10) / 10,
    details,
  };
}
