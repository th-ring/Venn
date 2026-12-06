import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { bbox as turfBbox, booleanPointInPolygon, center as turfCenter } from '@turf/turf';
import {
  PersonProfile,
  CalculationResult,
  InspectionPoint,
  BasemapProvider,
  BasemapPlatform,
  MapVariant,
  HeatmapSettings,
  RentalOverlaySettings,
  LayerId,
  PoiIconSettings,
  DEFAULT_LAYER_ORDER,
  DEFAULT_POI_ICON_SETTINGS,
  ApartmentListing,
  ApartmentFilterSettings,
  DEFAULT_APARTMENT_FILTER,
  CalculatedRoute,
} from '../types';

import { filterApartmentsInPolygon } from '../services/apartmentService';
import { Loader2, AlertCircle, Key, Euro } from 'lucide-react';
import { getPriorityTargets } from '../services/priorityHeatmapEngine';
import {
  getProfileLineSignature,
  injectMapPatternDefs,
} from '../services/mapPatterns';
import { MapLegend } from './map/MapLegend';
import {
  getHighwayRamps,
  getHighwayAreas,
  subscribeHighwayData,
} from '../services/highwayService';
import {
  loadRentalGeoJson,
  getRentalChoroplethColor,
  getRentalRelativeTier,
  RENTAL_LEGEND_TIERS,
} from '../services/rentalService';
import {
  getGoogleMapsApiKey,
  getBasemapPlatform,
  getMapVariant,
  setBasemapPlatform,
  setMapVariant,
  setSelectedBasemap,
  getRailwayOverlayEnabled,
  setRailwayOverlayEnabled,
} from '../services/isochroneEngine';
import {
  loadGoogleMapsJsApi,
  createBasemapLayer,
  createRailwayOverlayLayer,
} from '../services/googleMapsBasemap';
import {
  createPersonPinIcon,
  createInspectionPinIcon,
  createPriorityTargetIcon,
  createPersonPopupHtml,
  createApartmentMarkerIcon,
} from './map/mapIcons';
import { MapLayerControls } from './map/MapLayerControls';
import { useTheme } from '../hooks/useTheme';

interface MapComponentProps {
  profiles: PersonProfile[];
  result: CalculationResult | null;
  inspectionPoint: InspectionPoint | null;
  isCalculating?: boolean;
  isPending?: boolean;
  onSelectInspectionPoint: (lat: number, lng: number) => void;
  onUpdatePersonPosition: (personId: string, lat: number, lng: number) => void;
  showIntersectionLayer: boolean;
  onToggleIntersectionLayer: () => void;
  showIndividualIsochrones?: boolean;
  onToggleIndividualIsochrones?: () => void;
  showOnlyIntersection?: boolean;
  onToggleOnlyIntersection?: () => void;
  onlyResidential?: boolean;
  onToggleOnlyResidential?: () => void;
  heatmapSettings?: HeatmapSettings;
  onUpdateHeatmap?: (settings: Partial<HeatmapSettings>) => void;
  rentalSettings?: RentalOverlaySettings;
  onUpdateRentalOverlay?: (settings: Partial<RentalOverlaySettings>) => void;
  basemap?: BasemapProvider;
  onBasemapChange?: (provider: BasemapProvider) => void;
  onOpenApiKeySettings?: () => void;
  layerOrder?: LayerId[];
  onReorderLayer?: (fromIndex: number, toIndex: number) => void;
  onResetLayerOrder?: () => void;
  hiddenLayers?: Set<LayerId>;
  onToggleLayerVisibility?: (layerId: LayerId) => void;
  poiIconSettings?: PoiIconSettings;
  onUpdatePoiIcons?: (settings: Partial<PoiIconSettings>) => void;
  onToggleProfileVisibility?: (id: string) => void;
  apartmentListings?: ApartmentListing[];
  selectedApartmentId?: string;
  onSelectApartment?: (apartment: ApartmentListing) => void;
  onOpenApartmentManager?: () => void;
  apartmentFilterSettings?: ApartmentFilterSettings;
  onUpdateApartmentFilter?: (settings: Partial<ApartmentFilterSettings>) => void;
  isInspectionActive?: boolean;
  activeRoutes?: CalculatedRoute[];
  onBasemapErrorChange?: (error: string | null) => void;
}

const NOOP_REORDER = (_fromIndex: number, _toIndex: number) => {};
const NOOP_RESET = () => {};
const NOOP_TOGGLE_LAYER = (_layerId: LayerId) => {};
const NOOP_UPDATE_POI = (_settings: Partial<PoiIconSettings>) => {};
const EMPTY_HIDDEN_LAYERS = new Set<LayerId>();
const EMPTY_APARTMENTS: ApartmentListing[] = [];
const EMPTY_ROUTES: CalculatedRoute[] = [];
const highwayAreaCenterCache = new WeakMap<object, [number, number]>();

export const MapComponent: React.FC<MapComponentProps> = React.memo<MapComponentProps>(({
  profiles,
  result,
  inspectionPoint,
  isCalculating = false,
  isPending = false,
  onSelectInspectionPoint,
  onUpdatePersonPosition,
  showIntersectionLayer,
  onToggleIntersectionLayer,
  showIndividualIsochrones = true,
  onToggleIndividualIsochrones,
  showOnlyIntersection,
  onToggleOnlyIntersection,
  onlyResidential = false,
  onToggleOnlyResidential,
  heatmapSettings,
  onUpdateHeatmap,
  rentalSettings,
  onUpdateRentalOverlay,
  basemap: externalBasemap,
  onBasemapChange,
  onOpenApiKeySettings,
  layerOrder = DEFAULT_LAYER_ORDER,
  onReorderLayer = NOOP_REORDER,
  onResetLayerOrder = NOOP_RESET,
  hiddenLayers = EMPTY_HIDDEN_LAYERS,
  onToggleLayerVisibility = NOOP_TOGGLE_LAYER,
  poiIconSettings = DEFAULT_POI_ICON_SETTINGS,
  onUpdatePoiIcons = NOOP_UPDATE_POI,
  onToggleProfileVisibility,
  apartmentListings = EMPTY_APARTMENTS,
  selectedApartmentId,
  onSelectApartment,
  onOpenApartmentManager,
  apartmentFilterSettings: propApartmentFilter,
  onUpdateApartmentFilter: propOnUpdateApartmentFilter,
  isInspectionActive = false,
  activeRoutes = EMPTY_ROUTES,
  onBasemapErrorChange,
}) => {

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const { isDark } = useTheme();

  // Stable callback & state refs so Leaflet listeners never go stale or trigger full layer rebuilds
  const onSelectInspectionPointRef = useRef(onSelectInspectionPoint);
  onSelectInspectionPointRef.current = onSelectInspectionPoint;
  const onUpdatePersonPositionRef = useRef(onUpdatePersonPosition);
  onUpdatePersonPositionRef.current = onUpdatePersonPosition;
  const onSelectApartmentRef = useRef(onSelectApartment);
  onSelectApartmentRef.current = onSelectApartment;
  const onBasemapChangeRef = useRef(onBasemapChange);
  onBasemapChangeRef.current = onBasemapChange;
  const propOnUpdateApartmentFilterRef = useRef(propOnUpdateApartmentFilter);
  propOnUpdateApartmentFilterRef.current = propOnUpdateApartmentFilter;

  // Apartment layer filter state (with local fallback)
  const [internalApartmentFilter, setInternalApartmentFilter] = useState<ApartmentFilterSettings>(
    () => propApartmentFilter || DEFAULT_APARTMENT_FILTER
  );
  const activeApartmentFilter = propApartmentFilter || internalApartmentFilter;
  const handleUpdateApartmentFilter = useCallback((settings: Partial<ApartmentFilterSettings>) => {
    if (propOnUpdateApartmentFilterRef.current) {
      propOnUpdateApartmentFilterRef.current(settings);
    } else {
      setInternalApartmentFilter((prev) => ({ ...prev, ...settings }));
    }
  }, []);

  // Basemap platform & variant management
  const [activePlatform, setActivePlatform] = useState<BasemapPlatform>(() => getBasemapPlatform());
  const [activeVariant, setActiveVariant] = useState<MapVariant>(() => getMapVariant());
  const activePlatformRef = useRef(activePlatform);
  activePlatformRef.current = activePlatform;
  const activeVariantRef = useRef(activeVariant);
  activeVariantRef.current = activeVariant;

  const [showRailwayOverlay, setShowRailwayOverlay] = useState<boolean>(() => getRailwayOverlayEnabled());
  const [isBasemapLoading, setIsBasemapLoading] = useState(false);
  const [basemapError, setBasemapError] = useState<string | null>(null);
  const [highwayVersion, setHighwayVersion] = useState(0);

  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;
  const resultRef = useRef(result);
  resultRef.current = result;

  // Per-layer visibility booleans so toggling one layer does not rebuild unrelated Leaflet layers
  const isPersonsHidden = hiddenLayers.has('persons');
  const isInspectionHidden = hiddenLayers.has('inspection');
  const isIsochronesHidden = hiddenLayers.has('isochrones');
  const isIntersectionHidden = hiddenLayers.has('intersection');
  const isHeatmapHidden = hiddenLayers.has('heatmap');
  const isPoiHidden = hiddenLayers.has('poi_icons');
  const isApartmentsHidden = hiddenLayers.has('apartments');
  const isRentalHidden = hiddenLayers.has('rental');

  // Visual key for isochrones (used for diffing without unnecessary GeoJSON re-parsing)
  const isochronesRenderKey = useMemo(
    () =>
      `${isDark ? 1 : 0}|${profiles
        .map(
          (p, idx) =>
            `${idx}:${p.id}:${p.visible}:${p.color}:${p.name}:${p.travelTimeMinutes}:${p.mode}`
        )
        .join('|')}`,
    [profiles, isDark]
  );

  // Subscribe to live highway dataset updates
  useEffect(() => {
    return subscribeHighwayData(() => {
      setHighwayVersion((v) => v + 1);
    });
  }, []);

  // Sync if external composite basemap prop changes
  useEffect(() => {
    if (externalBasemap) {
      const isGoogle = externalBasemap.startsWith('google');
      const isCarto = externalBasemap.startsWith('carto');
      const isMemomaps = externalBasemap.startsWith('memomaps') || externalBasemap.startsWith('opnv');
      const platform: BasemapPlatform = isGoogle
        ? 'google'
        : isCarto
        ? 'carto'
        : isMemomaps
        ? 'memomaps'
        : 'osm';
      let variant: MapVariant = 'normal';
      if (platform === 'carto') {
        if (externalBasemap.includes('dark')) variant = 'carto_dark';
        else if (externalBasemap.includes('voyager')) variant = 'carto_voyager';
        else variant = 'carto_light';
      } else if (platform === 'memomaps') {
        variant = 'memomaps';
      } else {
        if (externalBasemap.includes('satellite')) variant = 'satellite';
        else if (externalBasemap.includes('transit')) variant = 'transit';
        else if (externalBasemap.includes('streets') || externalBasemap.includes('terrain')) variant = 'streets';
        else if (externalBasemap.includes('topo')) variant = 'topo';
        else variant = 'normal';
      }

      if (platform !== activePlatform || variant !== activeVariant) {
        setActivePlatform(platform);
        setActiveVariant(variant);
      }
    }
  }, [externalBasemap]);

  // Leaflet Layer groups & Panes
  const basemapLayerRef = useRef<L.Layer | null>(null);
  const railwayLayerRef = useRef<L.Layer | null>(null);
  const rentalLayerRef = useRef<L.LayerGroup | null>(null);
  const isochronesLayerRef = useRef<L.LayerGroup | null>(null);
  const heatmapLayerRef = useRef<L.LayerGroup | null>(null);
  const intersectionLayerRef = useRef<L.LayerGroup | null>(null);
  const apartmentsLayerRef = useRef<L.LayerGroup | null>(null);
  const poiIconsLayerRef = useRef<L.LayerGroup | null>(null);
  const personsLayerRef = useRef<L.LayerGroup | null>(null);
  const routesLayerRef = useRef<L.LayerGroup | null>(null);
  const inspectionMarkerRef = useRef<L.Marker | null>(null);

  // Per-layer diffing / caching refs to prevent redundant DOM & GeoJSON rebuilds
  const personsMarkersRef = useRef<
    Map<string, { marker: L.Marker; lat: number; lng: number; iconKey: string; popupKey: string }>
  >(new Map());
  const isochroneLayersMapRef = useRef<
    Map<string, { poly: any; sigKey: string; layer: L.GeoJSON }>
  >(new Map());
  const renderedIsochronesRef = useRef<{
    isochrones: CalculationResult['isochrones'] | undefined;
    key: string;
  } | null>(null);
  const renderedIntersectionRef = useRef<{
    intersection: any;
    areaKm2: any;
    rawAreaKm2: any;
    onlyResidential: boolean;
    isDark: boolean;
  } | null>(null);
  const heatmapRenderedRef = useRef<{
    zones: any;
    isDark: boolean;
    layers: Array<{ zone: any; layer: L.GeoJSON }>;
  } | null>(null);
  const aptMarkersRef = useRef<
    Map<string, { marker: L.Marker; apt: ApartmentListing; isSelected: boolean; isDark: boolean }>
  >(new Map());
  const rentalOpacityRef = useRef<number>(rentalSettings?.opacity ?? 0.35);
  const rentalStateRef = useRef<{
    regionId: string;
    isDark: boolean;
    layer: L.GeoJSON;
  } | null>(null);

  // Initialize map once with custom panes for deterministic layer ordering & hover hierarchy
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    // Guard against React StrictMode remount or leftover leaflet instance
    if (mapRef.current) {
      try {
        mapRef.current.remove();
      } catch (e) {
        console.warn('[MapComponent] Error removing existing map ref:', e);
      }
      mapRef.current = null;
    }

    if ((container as any)._leaflet_id) {
      delete (container as any)._leaflet_id;
    }

    // Default center: Between Gilching and Munich
    const map = L.map(container, {
      center: [48.14, 11.45],
      zoom: 11,
      zoomControl: false,
      preferCanvas: false,
    });

    L.control
      .zoom({
        position: 'bottomright',
      })
      .addTo(map);

    // Create custom Leaflet panes for deterministic z-ordering and hover hierarchy
    map.createPane('pane-railway');
    const rPane = map.getPane('pane-railway');
    if (rPane) {
      rPane.style.zIndex = '310';
      rPane.style.pointerEvents = 'none';
    }

    map.createPane('pane-rental');
    map.createPane('pane-isochrones');
    map.createPane('pane-heatmap');
    map.createPane('pane-intersection');
    map.createPane('pane-routes');
    const routesPane = map.getPane('pane-routes');
    if (routesPane) {
      routesPane.style.zIndex = '450';
    }
    map.createPane('pane-apartments');
    map.createPane('pane-poi_icons');
    map.createPane('pane-persons');
    map.createPane('pane-inspection');

    // Create dedicated LayerGroups
    const rentalGroup = L.layerGroup().addTo(map);
    const isochronesGroup = L.layerGroup().addTo(map);
    const heatmapGroup = L.layerGroup().addTo(map);
    const intersectionGroup = L.layerGroup().addTo(map);
    const routesGroup = L.layerGroup().addTo(map);
    const apartmentsGroup = L.layerGroup().addTo(map);
    const poiIconsGroup = L.layerGroup().addTo(map);
    const personsGroup = L.layerGroup().addTo(map);

    rentalLayerRef.current = rentalGroup;
    isochronesLayerRef.current = isochronesGroup;
    heatmapLayerRef.current = heatmapGroup;
    intersectionLayerRef.current = intersectionGroup;
    routesLayerRef.current = routesGroup;
    apartmentsLayerRef.current = apartmentsGroup;
    poiIconsLayerRef.current = poiIconsGroup;
    personsLayerRef.current = personsGroup;
    mapRef.current = map;


    // Handle map clicks for inspection
    map.on('click', (e: L.LeafletMouseEvent) => {
      onSelectInspectionPointRef.current(e.latlng.lat, e.latlng.lng);
    });

    // Observe container size changes with debouncing to avoid mobile address-bar jitter
    let lastWidth = 0;
    let lastHeight = 0;
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (Math.abs(width - lastWidth) > 2 || Math.abs(height - lastHeight) > 2) {
          lastWidth = width;
          lastHeight = height;
          if (resizeTimer) clearTimeout(resizeTimer);
          resizeTimer = setTimeout(() => {
            if (mapRef.current) {
              mapRef.current.invalidateSize({ pan: false });
            }
          }, 120);
        }
      }
    });

    if (container) {
      resizeObserver.observe(container);
    }

    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeObserver.disconnect();
      try {
        rentalLayerRef.current?.clearLayers();
        isochronesLayerRef.current?.clearLayers();
        heatmapLayerRef.current?.clearLayers();
        intersectionLayerRef.current?.clearLayers();
        routesLayerRef.current?.clearLayers();
        apartmentsLayerRef.current?.clearLayers();
        poiIconsLayerRef.current?.clearLayers();
        personsLayerRef.current?.clearLayers();
        personsMarkersRef.current.clear();
        isochroneLayersMapRef.current.clear();
        aptMarkersRef.current.clear();
        renderedIsochronesRef.current = null;
        renderedIntersectionRef.current = null;
        heatmapRenderedRef.current = null;
        rentalStateRef.current = null;
        if (inspectionMarkerRef.current) {
          inspectionMarkerRef.current.remove();
          inspectionMarkerRef.current = null;
        }
        if (railwayLayerRef.current && mapRef.current) {
          mapRef.current.removeLayer(railwayLayerRef.current);
          railwayLayerRef.current = null;
        }
        if (basemapLayerRef.current && mapRef.current) {
          mapRef.current.removeLayer(basemapLayerRef.current);
          basemapLayerRef.current = null;
        }
        map.off();
        map.remove();
      } catch (err) {
        console.warn('[MapComponent] Error during map unmount cleanup:', err);
      } finally {
        if (container) {
          delete (container as any)._leaflet_id;
        }
        mapRef.current = null;
        basemapLayerRef.current = null;
        rentalLayerRef.current = null;
        isochronesLayerRef.current = null;
        heatmapLayerRef.current = null;
        intersectionLayerRef.current = null;
        routesLayerRef.current = null;
        apartmentsLayerRef.current = null;
        poiIconsLayerRef.current = null;
        personsLayerRef.current = null;
      }
    };
  }, []);

  // Dynamically adjust Leaflet Pane z-indexes according to layerOrder
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const baseZIndex = 350;
    const total = layerOrder.length;

    layerOrder.forEach((layerId, index) => {
      const paneName = `pane-${layerId}`;
      const pane = map.getPane(paneName);
      if (pane) {
        // index 0 has the highest z-index (top layer)
        const zIndex = baseZIndex + (total - index) * 30;
        pane.style.zIndex = `${zIndex}`;
      }
    });
  }, [layerOrder]);

  // OpenRailwayMap overlay toggle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (showRailwayOverlay) {
      if (!railwayLayerRef.current) {
        const railwayLayer = createRailwayOverlayLayer();
        (railwayLayer as any).options.pane = 'pane-railway';
        railwayLayer.addTo(map);
        railwayLayerRef.current = railwayLayer;
      }
    } else {
      if (railwayLayerRef.current) {
        try {
          map.removeLayer(railwayLayerRef.current);
        } catch (e) {
          console.warn('Error removing railway layer:', e);
        }
        railwayLayerRef.current = null;
      }
    }
  }, [showRailwayOverlay]);

  const handleToggleRailwayOverlay = useCallback(() => {
    setShowRailwayOverlay((prev) => {
      const next = !prev;
      setRailwayOverlayEnabled(next);
      return next;
    });
  }, []);

  // Switch basemap layer dynamically
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    let isCancelled = false;

    async function applyBasemap() {
      setIsBasemapLoading(true);
      setBasemapError(null);

      try {
        let newLayer: L.Layer;

        if (activePlatform === 'google') {
          const apiKey = getGoogleMapsApiKey();
          if (!apiKey) {
            setBasemapError(
              'Kein Google Maps API-Schlüssel hinterlegt. Bitte hinterlege deinen Key in den Einstellungen.'
            );
            newLayer = createBasemapLayer('osm', 'normal');
          } else {
            await loadGoogleMapsJsApi(apiKey);
            if (isCancelled) return;
            newLayer = createBasemapLayer('google', activeVariant);
          }
        } else if (activePlatform === 'carto') {
          newLayer = createBasemapLayer('carto', activeVariant);
        } else if (activePlatform === 'memomaps' || activePlatform === 'opnv') {
          newLayer = createBasemapLayer('memomaps', activeVariant);
        } else {
          newLayer = createBasemapLayer('osm', activeVariant);
        }

        if (isCancelled) return;

        const currentMap = mapRef.current;
        if (!currentMap) return;

        // Remove old basemap layer safely
        if (basemapLayerRef.current) {
          try {
            currentMap.removeLayer(basemapLayerRef.current);
          } catch (e) {
            console.warn('Error removing old basemap layer:', e);
          }
          basemapLayerRef.current = null;
        }

        newLayer.addTo(currentMap);
        if ((newLayer as any).bringToBack) {
          (newLayer as any).bringToBack();
        }
        basemapLayerRef.current = newLayer;
      } catch (err: any) {
        console.error('Failed to initialize basemap:', err);
        setBasemapError(
          err?.message ||
            'Kartenlayer konnte nicht geladen werden. Bitte API-Key und Verbindung prüfen.'
        );
        const fallbackMap = mapRef.current;
        if (!basemapLayerRef.current && fallbackMap) {
          const fallback = createBasemapLayer('osm', 'normal').addTo(fallbackMap);
          if ((fallback as any).bringToBack) (fallback as any).bringToBack();
          basemapLayerRef.current = fallback;
        }
      } finally {
        if (!isCancelled) {
          setIsBasemapLoading(false);
        }
      }
    }

    applyBasemap();

    return () => {
      isCancelled = true;
    };
  }, [activePlatform, activeVariant]);

  const handleSelectPlatform = useCallback((platform: BasemapPlatform) => {
    setActivePlatform(platform);
    setBasemapPlatform(platform);

    const currentVariant = activeVariantRef.current;
    let nextVariant = currentVariant;
    if (platform === 'carto' && !['carto_light', 'carto_dark', 'carto_voyager'].includes(currentVariant)) {
      nextVariant = 'carto_light';
      setActiveVariant('carto_light');
      setMapVariant('carto_light');
    } else if ((platform === 'memomaps' || platform === 'opnv') && currentVariant !== 'memomaps') {
      nextVariant = 'memomaps';
      setActiveVariant('memomaps');
      setMapVariant('memomaps');
    } else if (platform === 'osm' && ['carto_light', 'carto_dark', 'carto_voyager', 'memomaps'].includes(currentVariant)) {
      nextVariant = 'normal';
      setActiveVariant('normal');
      setMapVariant('normal');
    } else if (
      platform === 'google' &&
      ['carto_light', 'carto_dark', 'carto_voyager', 'topo', 'memomaps', 'railway'].includes(currentVariant)
    ) {
      nextVariant = 'normal';
      setActiveVariant('normal');
      setMapVariant('normal');
    }

    const composite = `${platform}_${nextVariant}` as BasemapProvider;
    setSelectedBasemap(composite);
    if (onBasemapChangeRef.current) {
      onBasemapChangeRef.current(composite);
    }
  }, []);

  const handleSelectVariant = useCallback((variant: MapVariant) => {
    setActiveVariant(variant);
    setMapVariant(variant);
    const composite = `${activePlatformRef.current}_${variant}` as BasemapProvider;
    setSelectedBasemap(composite);
    if (onBasemapChangeRef.current) {
      onBasemapChangeRef.current(composite);
    }
  }, []);

  // 1. Render Draggable Person Markers (Pane: pane-persons) with marker reuse/diffing
  useEffect(() => {
    const map = mapRef.current;
    const personsGroup = personsLayerRef.current;
    if (!personsGroup || !map) return;

    if (isPersonsHidden) {
      if (map.hasLayer(personsGroup)) {
        map.removeLayer(personsGroup);
      }
      return;
    }

    if (!map.hasLayer(personsGroup)) {
      personsGroup.addTo(map);
    }

    const existingMap = personsMarkersRef.current;
    const activeIds = new Set<string>();

    profiles.forEach((profile) => {
      if (!profile.visible) return;
      activeIds.add(profile.id);

      const iconKey = `${profile.name}\0${profile.color}`;
      const popupKey = `${profile.name}\0${profile.color}\0${profile.address}\0${profile.travelTimeMinutes}\0${profile.mode}`;
      const existing = existingMap.get(profile.id);

      if (existing) {
        if (existing.lat !== profile.lat || existing.lng !== profile.lng) {
          existing.marker.setLatLng([profile.lat, profile.lng]);
          existing.lat = profile.lat;
          existing.lng = profile.lng;
        }
        if (existing.iconKey !== iconKey) {
          existing.marker.setIcon(createPersonPinIcon(profile.name, profile.color));
          existing.iconKey = iconKey;
        }
        if (existing.popupKey !== popupKey) {
          existing.marker.setPopupContent(createPersonPopupHtml(profile));
          existing.popupKey = popupKey;
        }
        return;
      }

      const customIcon = createPersonPinIcon(profile.name, profile.color);
      const marker = L.marker([profile.lat, profile.lng], {
        icon: customIcon,
        draggable: true,
        pane: 'pane-persons',
        title: `${profile.name} - Ziehen um Standort zu verändern`,
      });

      marker.on('dragend', (e: any) => {
        const newLatLng = e.target.getLatLng();
        onUpdatePersonPositionRef.current(profile.id, newLatLng.lat, newLatLng.lng);
      });

      marker.bindPopup(createPersonPopupHtml(profile));
      marker.addTo(personsGroup);

      existingMap.set(profile.id, {
        marker,
        lat: profile.lat,
        lng: profile.lng,
        iconKey,
        popupKey,
      });
    });

    for (const [id, entry] of existingMap.entries()) {
      if (!activeIds.has(id)) {
        personsGroup.removeLayer(entry.marker);
        existingMap.delete(id);
      }
    }
  }, [profiles, isPersonsHidden]);

  // 2. Render Inspection Point Pin (Pane: pane-inspection)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!inspectionPoint || isInspectionHidden) {
      if (inspectionMarkerRef.current) {
        inspectionMarkerRef.current.remove();
        inspectionMarkerRef.current = null;
      }
      return;
    }

    const customPin = createInspectionPinIcon(inspectionPoint.allWithinLimit);

    if (inspectionMarkerRef.current) {
      inspectionMarkerRef.current.setLatLng([inspectionPoint.lat, inspectionPoint.lng]);
      inspectionMarkerRef.current.setIcon(customPin);
    } else {
      const marker = L.marker([inspectionPoint.lat, inspectionPoint.lng], {
        icon: customPin,
        pane: 'pane-inspection',
        zIndexOffset: 1000,
      }).addTo(map);
      inspectionMarkerRef.current = marker;
    }
  }, [inspectionPoint, isInspectionHidden]);

  // 2b. Render On-Demand Active Routes (Pane: pane-routes)
  useEffect(() => {
    const routesGroup = routesLayerRef.current;
    if (!routesGroup || !mapRef.current) return;

    routesGroup.clearLayers();

    if (!activeRoutes || activeRoutes.length === 0) return;

    activeRoutes.forEach((route) => {
      if (!route.coordinates || route.coordinates.length < 2) return;

      // Glow outline for contrast against light or dark basemaps
      const glowLine = L.polyline(route.coordinates, {
        color: isDark ? '#000000' : '#ffffff',
        weight: 6.5,
        opacity: isDark ? 0.6 : 0.85,
        pane: 'pane-routes',
        lineCap: 'round',
        lineJoin: 'round',
      });
      glowLine.addTo(routesGroup);

      const isTransit = route.mode === 'transit';
      const isWalking = route.mode === 'walking';
      const isCycling = route.mode === 'cycling';

      // Main route polyline with distinct line style per mode
      const mainLine = L.polyline(route.coordinates, {
        color: route.personColor,
        weight: isTransit ? 4.5 : 4,
        opacity: 0.95,
        pane: 'pane-routes',
        dashArray: isTransit ? '8, 8' : isWalking ? '3, 6' : isCycling ? '10, 5' : undefined,
        lineCap: 'round',
        lineJoin: 'round',
      });

      const providerBadge = route.isTrafficAware ? 'Live-Verkehr' : route.providerLabel;
      mainLine.bindTooltip(
        `<div style="font-family: inherit; font-size: 11px; padding: 2px 4px;">
          <div style="font-weight: 700; color: ${route.personColor};">${route.personName}</div>
          <div>${route.durationMinutes} Min · ${route.distanceKm} km</div>
          <div style="font-size: 9.5px; opacity: 0.75; margin-top: 1px;">${providerBadge}</div>
        </div>`,
        { sticky: true, opacity: 0.95 }
      );

      mainLine.addTo(routesGroup);
    });
  }, [activeRoutes, isDark]);

  // 3. Render Individual Person Isochrones (Pane: pane-isochrones)
  useEffect(() => {
    const map = mapRef.current;
    const isochronesGroup = isochronesLayerRef.current;
    if (!isochronesGroup || !map) return;

    if (!result || !showIndividualIsochrones || isIsochronesHidden) {
      if (map.hasLayer(isochronesGroup)) {
        map.removeLayer(isochronesGroup);
      }
      if (!result) {
        isochronesGroup.clearLayers();
        isochroneLayersMapRef.current.clear();
        renderedIsochronesRef.current = null;
      }
      return;
    }

    if (!map.hasLayer(isochronesGroup)) {
      isochronesGroup.addTo(map);
    }

    if (
      renderedIsochronesRef.current?.isochrones === result.isochrones &&
      renderedIsochronesRef.current?.key === isochronesRenderKey
    ) {
      return;
    }

    if (mapContainerRef.current) {
      injectMapPatternDefs(mapContainerRef.current, isDark);
    }

    const existingMap = isochroneLayersMapRef.current;
    const activeIds = new Set<string>();

    profilesRef.current.forEach((profile, profileIdx) => {
      if (!profile.visible) return;
      const poly = result.isochrones[profile.id];
      if (!poly || !poly.geometry || !poly.geometry.coordinates || (poly.geometry.coordinates as any).length === 0) return;

      activeIds.add(profile.id);
      const signature = getProfileLineSignature(profileIdx, isDark);
      const sigKey = `${profileIdx}|${profile.color}|${profile.name}|${profile.travelTimeMinutes}|${profile.mode}|${isDark ? 1 : 0}`;
      const existing = existingMap.get(profile.id);

      if (existing && existing.poly === poly && existing.sigKey === sigKey) {
        return;
      }

      if (existing) {
        isochronesGroup.removeLayer(existing.layer);
      }

      const layer = L.geoJSON(poly as any, {
        pane: 'pane-isochrones',
        style: {
          color: profile.color,
          weight: signature.weight,
          opacity: isDark ? 0.95 : 0.85,
          fillColor: profile.color,
          fillOpacity: isDark ? 0.22 : 0.15,
          dashArray: signature.dashArray,
          lineCap: 'round',
          lineJoin: 'round',
        },
        onEachFeature: (_, fLayer) => {
          fLayer.on({
            click: (e: L.LeafletMouseEvent) => {
              onSelectInspectionPointRef.current(e.latlng.lat, e.latlng.lng);
            },
          });
        },
      });

      layer.bindTooltip(
        `<strong>${profile.name}</strong> (${signature.label})<br/>Max. ${profile.travelTimeMinutes} Min (${
          profile.mode === 'transit'
            ? 'ÖPNV'
            : profile.mode === 'driving'
            ? 'Auto'
            : profile.mode === 'cycling'
            ? 'Rad'
            : 'Fuß'
        })`,
        { sticky: true, className: 'isochrone-tooltip' }
      );

      layer.addTo(isochronesGroup);
      existingMap.set(profile.id, { poly, sigKey, layer });
    });

    for (const [id, entry] of existingMap.entries()) {
      if (!activeIds.has(id)) {
        isochronesGroup.removeLayer(entry.layer);
        existingMap.delete(id);
      }
    }

    renderedIsochronesRef.current = {
      isochrones: result.isochrones,
      key: isochronesRenderKey,
    };
  }, [result?.isochrones, isochronesRenderKey, showIndividualIsochrones, isIsochronesHidden, isDark]);

  // 4. Render Golden Intersection Layer (Pane: pane-intersection)
  useEffect(() => {
    const map = mapRef.current;
    const intersectionGroup = intersectionLayerRef.current;
    if (!intersectionGroup || !map) return;

    const intersection = result?.intersection;
    if (!intersection || !showIntersectionLayer || isIntersectionHidden) {
      if (map.hasLayer(intersectionGroup)) {
        map.removeLayer(intersectionGroup);
      }
      if (!intersection) {
        intersectionGroup.clearLayers();
        renderedIntersectionRef.current = null;
      }
      return;
    }

    if (!map.hasLayer(intersectionGroup)) {
      intersectionGroup.addTo(map);
    }

    const areaKm2 = result?.intersectionAreaKm2;
    const rawAreaKm2 = result?.rawIntersectionAreaKm2;
    const prev = renderedIntersectionRef.current;
    if (
      prev &&
      prev.intersection === intersection &&
      prev.areaKm2 === areaKm2 &&
      prev.rawAreaKm2 === rawAreaKm2 &&
      prev.onlyResidential === onlyResidential &&
      prev.isDark === isDark
    ) {
      return;
    }

    intersectionGroup.clearLayers();

    if (mapContainerRef.current) {
      injectMapPatternDefs(mapContainerRef.current, isDark);
    }

    const intersectionLayer = L.geoJSON(intersection as any, {
      pane: 'pane-intersection',
      style: {
        color: isDark
          ? (onlyResidential ? '#34d399' : '#10b981')
          : (onlyResidential ? '#065f46' : '#047857'),
        weight: isDark ? 4.5 : 4,
        opacity: 1,
        fillColor: isDark
          ? (onlyResidential ? '#10b981' : '#34d399')
          : (onlyResidential ? '#059669' : '#10b981'),
        fillOpacity: isDark
          ? (onlyResidential ? 0.45 : 0.38)
          : (onlyResidential ? 0.48 : 0.42),
        lineJoin: 'round',
      },
      onEachFeature: (_, fLayer) => {
        fLayer.on({
          click: (e: L.LeafletMouseEvent) => {
            onSelectInspectionPointRef.current(e.latlng.lat, e.latlng.lng);
          },
        });
      },
    });

    intersectionLayer.bindTooltip(
      `<div style="font-weight: 600; color: ${isDark ? '#34d399' : '#065f46'}; font-size: 12px;">${
        onlyResidential ? 'Gemeinsamer Wohnbereich' : 'Gemeinsamer Schnittbereich'
      }</div><div style="font-size: 11px; color: ${isDark ? '#a7f3d0' : '#047857'};">Fläche: ca. ${
        areaKm2
      } km²${
        onlyResidential && rawAreaKm2
          ? ` (von ${rawAreaKm2} km² Gesamt)`
          : ''
      }<br/>${
        onlyResidential
          ? 'Gefiltert auf Wohn- und Siedlungsflächen'
          : 'Erreichbar für alle Profile'
      }</div>`,
      { sticky: true }
    );

    intersectionLayer.addTo(intersectionGroup);
    renderedIntersectionRef.current = {
      intersection,
      areaKm2,
      rawAreaKm2,
      onlyResidential,
      isDark,
    };
  }, [
    result?.intersection,
    result?.intersectionAreaKm2,
    result?.rawIntersectionAreaKm2,
    showIntersectionLayer,
    onlyResidential,
    isIntersectionHidden,
    isDark,
  ]);

  // 5. Render Priority Heatmap Layer (Pane: pane-heatmap)
  // Direct render from Web Worker pre-calculated zones (zero main-thread blocking)
  useEffect(() => {
    const map = mapRef.current;
    const heatmapGroup = heatmapLayerRef.current;
    if (!heatmapGroup || !map) return;

    const zones = result?.heatmapZones;
    if (!zones || zones.length === 0 || isHeatmapHidden) {
      if (map.hasLayer(heatmapGroup)) {
        map.removeLayer(heatmapGroup);
      }
      if (!zones || zones.length === 0) {
        heatmapGroup.clearLayers();
        heatmapRenderedRef.current = null;
      }
      return;
    }

    if (!map.hasLayer(heatmapGroup)) {
      heatmapGroup.addTo(map);
    }

    const intensity = heatmapSettings?.intensity ?? 0.65;
    const prev = heatmapRenderedRef.current;
    if (prev && prev.zones === zones && prev.isDark === isDark) {
      // Update opacity styles in-place without re-parsing GeoJSON when intensity slider moves
      prev.layers.forEach(({ zone, layer }) => {
        layer.setStyle({
          opacity: Math.min(0.95, intensity * 1.15),
          fillOpacity: Math.min(
            0.85,
            intensity * (zone.tier === 'tier1' ? 0.75 : zone.tier === 'tier2' ? 0.55 : 0.38)
          ),
        });
      });
      return;
    }

    heatmapGroup.clearLayers();
    const builtLayers: Array<{ zone: any; layer: L.GeoJSON }> = [];

    try {
      zones.forEach((zone) => {
        const zoneLayer = L.geoJSON(zone.geometry as any, {
          pane: 'pane-heatmap',
          style: {
            stroke: true,
            color: zone.color,
            weight: isDark ? 2 : 1.5,
            opacity: Math.min(0.95, intensity * 1.15),
            fillColor: zone.color,
            fillOpacity: Math.min(
              0.85,
              intensity *
                (zone.tier === 'tier1' ? 0.75 : zone.tier === 'tier2' ? 0.55 : 0.38)
            ),
            lineJoin: 'round',
          },
          onEachFeature: (_, fLayer) => {
            fLayer.on({
              click: (e: L.LeafletMouseEvent) => {
                onSelectInspectionPointRef.current(e.latlng.lat, e.latlng.lng);
              },
            });
          },
        });

        zoneLayer.bindTooltip(
          `<div style="font-weight: bold; font-size: 12px; color: ${zone.color};">${zone.label}</div><div style="font-size: 11px; color: ${isDark ? '#cbd5e1' : '#334155'};">${zone.description}</div>`,
          { sticky: true }
        );

        zoneLayer.addTo(heatmapGroup);
        builtLayers.push({ zone, layer: zoneLayer });
      });
      heatmapRenderedRef.current = { zones, isDark, layers: builtLayers };
    } catch (err) {
      console.warn('Error rendering heatmap zones:', err);
    }
  }, [result?.heatmapZones, heatmapSettings?.intensity, isHeatmapHidden, isDark]);

  // 6. Render POI Station & Highway Badges & Vector Ramps (Pane: pane-poi_icons)
  useEffect(() => {
    const currentMap = mapRef.current;
    const poiGroup = poiIconsLayerRef.current;
    if (!poiGroup || !currentMap) return;

    if (!poiIconSettings.visible || isPoiHidden) {
      if (currentMap.hasLayer(poiGroup)) {
        currentMap.removeLayer(poiGroup);
      }
      return;
    }

    if (!currentMap.hasLayer(poiGroup)) {
      poiGroup.addTo(currentMap);
    }

    poiGroup.clearLayers();

    // Collect active target types
    const activeTypes: Array<'ubahn' | 'sbahn' | 'highway'> = [];
    if (poiIconSettings.showUbahn) activeTypes.push('ubahn');
    if (poiIconSettings.showSbahn) activeTypes.push('sbahn');
    if (poiIconSettings.showHighway) activeTypes.push('highway');

    if (activeTypes.length === 0) return;

    const intersection = result?.intersection;
    const relevantRampIds = result?.relevantRampIds;
    const relevantTargetIds = result?.relevantTargetIds;

    // Guard: When configured to show only within intersection, do NOT render all items while calculation is pending
    if (poiIconSettings.onlyWithinIntersection && !intersection) {
      return;
    }

    const currentZoom = currentMap.getZoom();
    const radiusKm = heatmapSettings?.radiusKm || 1.5;

    // Fast BBOX calculation for spatial pre-filtering (< 0.001ms check instead of expensive Turf distance)
    let filterBbox: [number, number, number, number] | null = null;
    if (poiIconSettings.onlyWithinIntersection && intersection) {
      try {
        const rawBbox = turfBbox(intersection as any);
        const latMargin = radiusKm / 110.574;
        const midLat = (rawBbox[1] + rawBbox[3]) / 2;
        const lngMargin = radiusKm / (111.320 * Math.max(0.1, Math.cos((midLat * Math.PI) / 180)));
        filterBbox = [
          rawBbox[0] - lngMargin,
          rawBbox[1] - latMargin,
          rawBbox[2] + lngMargin,
          rawBbox[3] + latMargin,
        ];
      } catch (err) {
        console.warn('Failed to compute intersection bbox:', err);
      }
    }

    // Viewport bounds for when onlyWithinIntersection is false (prevents drawing thousands of out-of-screen geometries)
    const viewportBounds = !poiIconSettings.onlyWithinIntersection
      ? currentMap.getBounds().pad(0.25)
      : null;

    const isPointVisible = (lng: number, lat: number, id?: string, isRamp = false): boolean => {
      if (poiIconSettings.onlyWithinIntersection) {
        if (!intersection) return false;
        // 1. Instant O(1) Web Worker pre-filtered lookup
        if (id) {
          if (isRamp && relevantRampIds) {
            return relevantRampIds.includes(id);
          }
          if (!isRamp && relevantTargetIds) {
            return relevantTargetIds.includes(id);
          }
        }
        // 2. High-speed BBOX rejection
        if (!filterBbox) return false;
        if (
          lng < filterBbox[0] ||
          lng > filterBbox[2] ||
          lat < filterBbox[1] ||
          lat > filterBbox[3]
        ) {
          return false;
        }
        // 3. Fast boolean point-in-polygon (no expensive distance loops)
        try {
          return booleanPointInPolygon([lng, lat], intersection as any);
        } catch {
          return false;
        }
      } else {
        if (viewportBounds) {
          return viewportBounds.contains([lat, lng]);
        }
        return true;
      }
    };

    // A. If Highway is active, render Area Enclosures (Umkreisung)
    if (activeTypes.includes('highway') && poiIconSettings.showHighwayAreas !== false) {
      try {
        const areas = getHighwayAreas();
        areas.forEach((area) => {
          let centerCoord = highwayAreaCenterCache.get(area);
          if (!centerCoord) {
            try {
              const areaCenter = turfCenter(area as any);
              centerCoord = areaCenter.geometry.coordinates as [number, number];
              highwayAreaCenterCache.set(area, centerCoord);
            } catch {
              return;
            }
          }

          if (!isPointVisible(centerCoord[0], centerCoord[1], area.properties.junctionId, false)) return;

          const polyLayer = L.geoJSON(area as any, {
            pane: 'pane-poi_icons',
            style: {
              color: isDark ? '#fb923c' : '#ea580c',
              weight: 1.5,
              dashArray: '5, 5',
              fillColor: isDark ? '#ea580c' : '#fdba74',
              fillOpacity: isDark ? 0.22 : 0.16,
            },
          });
          polyLayer.bindTooltip(
            `<div style="font-size: 11px;">
              <strong>⭕ Autobahnanschluss-Areal</strong><br/>
              ${area.properties.name}${area.properties.ref ? ` (AS ${area.properties.ref})` : ''}
            </div>`,
            { direction: 'center', opacity: 0.95 }
          );
          polyLayer.addTo(poiGroup);
        });
      } catch (err) {
        console.warn('[MapComponent] Error rendering highway areas:', err);
      }
    }

    // B. If Highway is active, render Ramp Vector Lines (straßenmäßig)
    // Only render detailed individual road lines when zoom >= 12 and capped to 35 items to protect mobile GPU & RAM
    if (
      activeTypes.includes('highway') &&
      poiIconSettings.showHighwayRamps !== false &&
      currentZoom >= 12
    ) {
      try {
        const ramps = getHighwayRamps();
        let renderedCount = 0;
        const maxRampsToRender = 35;

        for (const ramp of ramps) {
          if (renderedCount >= maxRampsToRender) break;

          const coords = ramp.geometry.coordinates;
          if (!coords || coords.length < 2) continue;

          const midCoord = coords[Math.floor(coords.length / 2)];
          if (!isPointVisible(midCoord[0], midCoord[1], ramp.properties.id, true)) continue;

          renderedCount++;
          const latLngs = coords.map(([lng, lat]) => [lat, lng] as [number, number]);

          // Casing (outer dark glow for readability over all map basemaps)
          const casing = L.polyline(latLngs, {
            pane: 'pane-poi_icons',
            color: isDark ? '#18181b' : '#7c2d12',
            weight: 4.5,
            opacity: isDark ? 0.9 : 0.7,
            lineCap: 'round',
            lineJoin: 'round',
          });
          casing.addTo(poiGroup);

          // Core road line (vibrant orange/amber)
          const line = L.polyline(latLngs, {
            pane: 'pane-poi_icons',
            color: isDark ? '#fb923c' : '#f97316',
            weight: 2.5,
            opacity: 0.95,
            lineCap: 'round',
            lineJoin: 'round',
          });

          line.bindTooltip(
            `<div style="font-size: 11px;">
              <strong style="color:${isDark ? '#fb923c' : '#c2410c'};">${ramp.properties.name}</strong>
              ${ramp.properties.ref ? `<br/><span style="color:${isDark ? '#e2e8f0' : '#0f172a'}; font-weight:600;">${ramp.properties.ref}</span>` : ''}
              ${ramp.properties.maxspeed ? `<br/><span style="color:${isDark ? '#94a3b8' : '#64748b'};">Tempo: ${ramp.properties.maxspeed} km/h</span>` : ''}
            </div>`,
            { direction: 'top', sticky: true }
          );

          line.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            onSelectInspectionPointRef.current(midCoord[1], midCoord[0]);
          });

          line.addTo(poiGroup);
        }
      } catch (err) {
        console.warn('[MapComponent] Error rendering highway ramps:', err);
      }
    }

    // C. Render Target Node Pins (Station & Junction Badges)
    // On zoom < 12 (overview zoom on iPhone/iPad), only render major interchange hubs and junctions
    // to prevent visual clutter and avoid hundreds of overlapping DOM markers
    const targets = getPriorityTargets(activeTypes);
    if (targets.length > 0) {
      const isOverviewZoom = currentZoom < 12;

      targets.forEach((target) => {
        if (!isPointVisible(target.lng, target.lat, target.id, false)) return;

        if (isOverviewZoom) {
          // At overview zoom, show highway junctions and major transit hubs (multiple lines or U+S interchange)
          const isMajorHub =
            target.type === 'highway' ||
            (target.linesOrRoad && target.linesOrRoad.includes(','));
          if (!isMajorHub) return;
        }

        const markerIcon = createPriorityTargetIcon(target.type);
        const marker = L.marker([target.lat, target.lng], {
          icon: markerIcon,
          pane: 'pane-poi_icons',
        });
        marker.bindTooltip(
          `<div style="font-size: 11px;"><strong>${target.name}</strong><br/>${
            target.linesOrRoad ? `<span style="color:${isDark ? '#94a3b8' : '#64748b'}">${target.linesOrRoad}</span>` : ''
          }</div>`,
          { direction: 'top', offset: [0, -8] }
        );
        marker.on('click', () => {
          onSelectInspectionPointRef.current(target.lat, target.lng);
        });
        marker.addTo(poiGroup);
      });
    }
  }, [
    poiIconSettings,
    result?.intersection,
    result?.relevantRampIds,
    result?.relevantTargetIds,
    heatmapSettings?.radiusKm,
    isPoiHidden,
    highwayVersion,
    isDark,
  ]);

  // Memoize filtered apartment listings separately from selection & dark-mode styling
  const filteredApartments = useMemo(() => {
    if (!apartmentListings || apartmentListings.length === 0) return EMPTY_APARTMENTS;
    let filtered = apartmentListings;
    if (activeApartmentFilter.onlyWithinIntersection && (result?.intersection || result?.rawIntersection)) {
      filtered = filterApartmentsInPolygon(
        filtered,
        result.intersection || result.rawIntersection || null
      );
    }
    if (activeApartmentFilter.minRooms && activeApartmentFilter.minRooms > 0) {
      filtered = filtered.filter((a) => a.rooms >= activeApartmentFilter.minRooms!);
    }
    if (activeApartmentFilter.maxPriceWarm && activeApartmentFilter.maxPriceWarm > 0) {
      filtered = filtered.filter(
        (a) => (a.priceWarm || a.priceCold) <= activeApartmentFilter.maxPriceWarm!
      );
    }
    return filtered;
  }, [apartmentListings, activeApartmentFilter, result?.intersection, result?.rawIntersection]);

  // 6b. Render Apartment Listings Pins (Pane: pane-apartments) with marker reuse & O(1) selection updates
  useEffect(() => {
    const map = mapRef.current;
    const aptGroup = apartmentsLayerRef.current;
    if (!aptGroup || !map) return;

    if (filteredApartments.length === 0 || isApartmentsHidden) {
      if (map.hasLayer(aptGroup)) {
        map.removeLayer(aptGroup);
      }
      if (filteredApartments.length === 0) {
        aptGroup.clearLayers();
        aptMarkersRef.current.clear();
      }
      return;
    }

    if (!map.hasLayer(aptGroup)) {
      aptGroup.addTo(map);
    }

    const existingMap = aptMarkersRef.current;
    const activeIds = new Set<string>();

    const buildAptTooltip = (apt: ApartmentListing) => {
      const rentSqm = apt.sizeSqm > 0 ? (apt.priceCold / apt.sizeSqm).toFixed(1) : null;
      const imgHtml = apt.thumbnailUrl
        ? `<div style="width: 100%; height: 75px; border-radius: 8px; overflow: hidden; margin-bottom: 6px; background: #f1f5f9;">
            <img src="${apt.thumbnailUrl}" style="width: 100%; height: 100%; object-fit: cover;" alt="${apt.title}" />
           </div>`
        : '';

      return `<div style="max-width: 220px; font-family: inherit; font-size: 11.5px; padding: 2px;">
          ${imgHtml}
          <div style="font-weight: 700; color: ${isDark ? '#f1f5f9' : '#0f172a'}; font-size: 12px; line-height: 1.3;">
            ${apt.title}
          </div>
          <div style="color: ${isDark ? '#94a3b8' : '#64748b'}; font-size: 10.5px; margin-top: 2px;">
            ${apt.address}${apt.district ? ` · ${apt.district}` : ''}
          </div>
          <div style="margin-top: 4px; display: flex; align-items: baseline; gap: 6px; font-weight: 800; font-size: 13px; color: ${isDark ? '#38bdf8' : '#0284c7'};">
            <span>${apt.priceWarm || apt.priceCold} € warm</span>
            <span style="font-size: 10.5px; font-weight: 500; color: ${isDark ? '#94a3b8' : '#64748b'};">${apt.rooms} Zi. · ${apt.sizeSqm} m²</span>
          </div>
          ${rentSqm ? `<div style="font-size: 10px; color: ${isDark ? '#64748b' : '#94a3b8'};">Ø ${rentSqm} €/m² Kaltmiete</div>` : ''}
          <div style="margin-top: 4px; font-size: 10px; color: ${isDark ? '#38bdf8' : '#2563eb'}; font-weight: 600;">
            Klicken für Fahrzeit-Details
          </div>
        </div>`;
    };

    filteredApartments.forEach((apt) => {
      activeIds.add(apt.id);
      const isSelected = selectedApartmentId === apt.id;
      const existing = existingMap.get(apt.id);

      if (existing && existing.apt === apt) {
        if (existing.isSelected !== isSelected || existing.isDark !== isDark) {
          existing.marker.setIcon(
            createApartmentMarkerIcon(apt.priceWarm || apt.priceCold, isSelected, isDark)
          );
          existing.isSelected = isSelected;
          if (existing.isDark !== isDark) {
            existing.marker.setTooltipContent(buildAptTooltip(apt));
            existing.isDark = isDark;
          }
        }
        return;
      }

      if (existing) {
        aptGroup.removeLayer(existing.marker);
      }

      const markerIcon = createApartmentMarkerIcon(
        apt.priceWarm || apt.priceCold,
        isSelected,
        isDark
      );

      const marker = L.marker([apt.lat, apt.lng], {
        icon: markerIcon,
        pane: 'pane-apartments',
      });

      marker.bindTooltip(buildAptTooltip(apt), {
        direction: 'top',
        offset: [0, -12],
        opacity: 0.98,
      });

      marker.on('click', () => {
        if (onSelectApartmentRef.current) {
          onSelectApartmentRef.current(apt);
        }
        onSelectInspectionPointRef.current(apt.lat, apt.lng);
      });

      marker.addTo(aptGroup);
      existingMap.set(apt.id, { marker, apt, isSelected, isDark });
    });

    for (const [id, entry] of existingMap.entries()) {
      if (!activeIds.has(id)) {
        aptGroup.removeLayer(entry.marker);
        existingMap.delete(id);
      }
    }
  }, [filteredApartments, selectedApartmentId, isApartmentsHidden, isDark]);

  // 7. Render Rental Choropleth Overlay (Pane: pane-rental)
  useEffect(() => {
    const map = mapRef.current;
    const rentalGroup = rentalLayerRef.current;
    if (!rentalGroup || !map) return;

    const currentOpacity = rentalSettings?.opacity ?? 0.35;
    rentalOpacityRef.current = currentOpacity;

    if (!rentalSettings?.enabled || isRentalHidden) {
      if (map.hasLayer(rentalGroup)) {
        map.removeLayer(rentalGroup);
      }
      return;
    }

    if (!map.hasLayer(rentalGroup)) {
      rentalGroup.addTo(map);
    }

    const regionId = rentalSettings.selectedRegionId || 'munich-mvv';

    // Update opacity in-place without re-parsing the 200 KB district GeoJSON
    if (
      rentalStateRef.current &&
      rentalStateRef.current.regionId === regionId &&
      rentalStateRef.current.isDark === isDark
    ) {
      rentalStateRef.current.layer.setStyle({
        fillOpacity: currentOpacity,
      });
      return;
    }

    rentalGroup.clearLayers();
    rentalStateRef.current = null;

    let isSubscribed = true;

    loadRentalGeoJson(regionId).then((geojson) => {
      if (!isSubscribed || !geojson || !rentalGroup) return;

      const layer = L.geoJSON(geojson as any, {
        pane: 'pane-rental',
        style: (feature) => {
          const price = feature?.properties?.avgRentColdSqm || 18.0;
          const color = getRentalChoroplethColor(price);
          return {
            color: color,
            weight: isDark ? 2 : 1.5,
            opacity: isDark ? 0.95 : 0.85,
            fillColor: color,
            fillOpacity: rentalOpacityRef.current,
            lineJoin: 'round',
          };
        },
        onEachFeature: (feature, fLayer) => {
          const p = feature.properties;
          const color = getRentalChoroplethColor(p.avgRentColdSqm);
          const relativeTier = getRentalRelativeTier(p.avgRentColdSqm);

          fLayer.bindTooltip(
            `<div style="font-family: inherit; font-size: 12px; line-height: 1.35; padding: 2px;">
              <div style="font-weight: 700; color: ${isDark ? '#f1f5f9' : '#0f172a'}; font-size: 13px;">
                ${p.name} <span style="font-weight: 400; color: ${isDark ? '#94a3b8' : '#64748b'};">(Bezirk ${p.districtNumber})</span>
              </div>
              <div style="margin-top: 4px; font-weight: 800; font-size: 14px; color: ${color};">
                Ø ${p.avgRentColdSqm.toFixed(2)} €/m² <span style="font-size: 11px; font-weight: 500; color: ${isDark ? '#94a3b8' : '#475569'};">Kaltmiete</span>
              </div>
              <div style="font-size: 11px; color: ${isDark ? '#94a3b8' : '#64748b'}; margin-top: 2px;">
                Amtliche Spanne: ${p.minRentColdSqm.toFixed(2)} – ${p.maxRentColdSqm.toFixed(2)} €/m²
              </div>
              <div style="font-size: 10px; color: ${relativeTier.color}; font-weight: 600; margin-top: 3px;">
                ${relativeTier.label} • ${p.qualityLabel}
              </div>
              <div style="font-size: 9px; color: ${isDark ? '#64748b' : '#94a3b8'}; margin-top: 4px; border-top: 1px solid ${isDark ? '#334155' : '#f1f5f9'}; padding-top: 2px;">
                ${p.source} (Mietspiegel Bestand/Neuabschlüsse)
              </div>
            </div>`,
            { sticky: true, className: 'rental-choropleth-tooltip' }
          );

          fLayer.on({
            mouseover: (e: any) => {
              const target = e.target;
              target.setStyle({
                weight: isDark ? 3 : 2.5,
                opacity: 1,
                fillOpacity: Math.min(0.85, rentalOpacityRef.current + 0.15),
              });
              // NO target.bringToFront() - Keeps Leaflet Pane hierarchy completely intact!
            },
            mouseout: (e: any) => {
              const target = e.target;
              target.setStyle({
                weight: isDark ? 2 : 1.5,
                opacity: isDark ? 0.95 : 0.85,
                fillOpacity: rentalOpacityRef.current,
              });
            },
            click: (e: L.LeafletMouseEvent) => {
              onSelectInspectionPointRef.current(e.latlng.lat, e.latlng.lng);
            },
          });
        },
      });

      layer.addTo(rentalGroup);
      rentalStateRef.current = { regionId, isDark, layer };
    });

    return () => {
      isSubscribed = false;
    };
  }, [
    rentalSettings?.enabled,
    rentalSettings?.opacity,
    rentalSettings?.selectedRegionId,
    isRentalHidden,
    isDark,
  ]);

  // Center bounds on visible markers / isochrones
  const handleFitBounds = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;

    const visibleProfiles = profilesRef.current.filter((p) => p.visible);
    if (visibleProfiles.length === 0) return;

    const bounds = L.latLngBounds(visibleProfiles.map((p) => [p.lat, p.lng]));

    const currentIntersection = resultRef.current?.intersection;
    if (currentIntersection) {
      try {
        const [minLng, minLat, maxLng, maxLat] = turfBbox(currentIntersection as any);
        bounds.extend([
          [minLat, minLng],
          [maxLat, maxLng],
        ]);
      } catch (e) {
        console.warn('Could not extend bounds by intersection:', e);
      }
    }

    map.fitBounds(bounds, { padding: [60, 60], maxZoom: 14 });
  }, []);

  const hasIntersection = !!result?.intersection && (result?.intersectionAreaKm2 || 0) > 0;
  const intersectionFeature = result?.intersection || result?.rawIntersection || null;
  const isOnlyIntersectionActive =
    showOnlyIntersection !== undefined
      ? showOnlyIntersection
      : !showIndividualIsochrones && showIntersectionLayer;

  useEffect(() => {
    onBasemapErrorChange?.(basemapError);
  }, [basemapError, onBasemapErrorChange]);

  return (
    <div className="relative w-full h-full select-none">
      {/* Map DOM Element */}
      <div id="venn-map-stage" ref={mapContainerRef} className="w-full h-full z-0 bg-slate-100 dark:bg-[#131314]" />

      {/* Calculating overlay spinner */}
      {(isCalculating || isPending) && (
        <div className="absolute top-[max(3.75rem,calc(env(safe-area-inset-top)+3.25rem))] sm:top-[max(4.5rem,calc(env(safe-area-inset-top)+3.5rem))] left-[max(0.75rem,env(safe-area-inset-left))] z-20 bg-white/95 dark:bg-[#1e1f20]/95 backdrop-blur-md px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-full shadow-lg border border-slate-200/90 dark:border-[#3c4043] flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#e3e3e3] animate-in fade-in duration-200">
          <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin text-blue-600 dark:text-blue-400" />
          <span>{isCalculating ? 'Berechne Isochronen...' : 'Aktualisierung...'}</span>
        </div>
      )}

      {/* Standalone Basemap Warning / Error Banner fallback when not coordinated by App */}
      {!onBasemapErrorChange && basemapError && (
        <div className="absolute top-[max(3.75rem,calc(env(safe-area-inset-top)+3.25rem))] sm:top-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 bg-amber-950/90 text-white px-4 py-2 rounded-2xl shadow-xl border border-amber-600/50 backdrop-blur-md text-xs max-w-md w-[94%] animate-in fade-in duration-200">
          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="flex-1 leading-snug">{basemapError}</div>
          {onOpenApiKeySettings && (
            <button
              type="button"
              onClick={onOpenApiKeySettings}
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-3 py-1 rounded-full text-[11px] shrink-0 transition-colors flex items-center gap-1 shadow-xs cursor-pointer"
            >
              <Key className="w-3 h-3" />
              <span>Key eingeben</span>
            </button>
          )}
        </div>
      )}

      {/* Unified Bottom-Left Overlay Stack (prevents collisions when MapLegend expands) */}
      <div
        className={`absolute bottom-[max(1.25rem,calc(env(safe-area-inset-bottom)+0.5rem))] left-[max(0.75rem,env(safe-area-inset-left))] z-20 flex-col items-start gap-2 pointer-events-none ${
          isInspectionActive ? 'hidden sm:flex' : 'flex'
        }`}
      >
        {/* Active Mietspiegel Legend Floating Card */}
        {rentalSettings?.enabled && !isRentalHidden && (
          <div className="pointer-events-auto bg-white/95 dark:bg-[#1e1f20]/95 backdrop-blur-md px-3 py-2 rounded-2xl shadow-lg border border-slate-200/90 dark:border-[#3c4043] flex flex-col gap-1.5 text-xs text-slate-800 dark:text-[#e3e3e3] animate-in fade-in slide-in-from-bottom-2 duration-150 max-w-[calc(100vw-1.5rem)] sm:max-w-xs">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-[#3c4043] pb-1">
              <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-[#e3e3e3] text-[11px]">
                <Euro className="w-3.5 h-3.5 text-blue-600 dark:text-[#8ab4f8]" />
                <span>Mietspiegel München</span>
              </div>
              <span className="text-[10px] text-slate-400 dark:text-[#9aa0a6]">Ø Kaltmiete</span>
            </div>

            <div className="grid grid-cols-5 gap-1 text-[9px] font-semibold text-center">
              {RENTAL_LEGEND_TIERS.map((tier) => (
                <div key={tier.label} className="flex flex-col items-center gap-0.5">
                  <div
                    className="w-full h-2 rounded-full shadow-2xs"
                    style={{ backgroundColor: tier.color }}
                  />
                  <span className="text-slate-600 dark:text-[#9aa0a6] leading-tight truncate w-full" title={tier.label}>
                    {tier.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Active "Nur überlagerter Treffbereich" Floating Pill */}
        {isOnlyIntersectionActive && hasIntersection && onToggleOnlyIntersection && (
          <div className="pointer-events-auto bg-white/95 dark:bg-[#1e1f20]/95 backdrop-blur-md px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-full shadow-md border border-emerald-300 dark:border-emerald-700 flex items-center gap-2 text-xs text-emerald-950 dark:text-emerald-300 animate-in fade-in duration-150">
            <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-300 dark:ring-emerald-700 shrink-0" />
            <span className="font-semibold truncate">Nur Treffbereich (Grün)</span>
            <button
              type="button"
              onClick={onToggleOnlyIntersection}
              className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:text-emerald-950 dark:hover:text-emerald-200 underline cursor-pointer ml-1 shrink-0"
            >
              Alle einblenden
            </button>
          </div>
        )}

        {/* Accessible Map Legend for Laien & Users (ISO 9241-110 & WCAG 1.4.1) */}
        <MapLegend
          embedded
          profiles={profiles}
          hasIntersection={hasIntersection}
          intersectionAreaKm2={result?.intersectionAreaKm2}
          onlyResidential={onlyResidential}
          isInspectionActive={isInspectionActive}
        />
      </div>

      {/* Modular Map Controls Top-Right & Layer Manager Drawer */}
      <MapLayerControls
        activePlatform={activePlatform}
        activeVariant={activeVariant}
        onSelectPlatform={handleSelectPlatform}
        onSelectVariant={handleSelectVariant}
        isBasemapLoading={isBasemapLoading}
        profiles={profiles}
        onToggleProfileVisibility={onToggleProfileVisibility}
        hasIntersection={hasIntersection}
        showIntersectionLayer={showIntersectionLayer}
        onToggleIntersectionLayer={onToggleIntersectionLayer}
        showIndividualIsochrones={showIndividualIsochrones}
        onToggleIndividualIsochrones={onToggleIndividualIsochrones}
        showOnlyIntersection={showOnlyIntersection}
        onToggleOnlyIntersection={onToggleOnlyIntersection}
        onlyResidential={onlyResidential}
        onToggleOnlyResidential={onToggleOnlyResidential}
        heatmapSettings={heatmapSettings}
        onUpdateHeatmap={onUpdateHeatmap}
        rentalSettings={rentalSettings}
        onUpdateRentalOverlay={onUpdateRentalOverlay}
        onFitBounds={handleFitBounds}
        onOpenApiKeySettings={onOpenApiKeySettings}
        layerOrder={layerOrder}
        onReorderLayer={onReorderLayer}
        onResetLayerOrder={onResetLayerOrder}
        hiddenLayers={hiddenLayers}
        onToggleLayerVisibility={onToggleLayerVisibility}
        poiIconSettings={poiIconSettings}
        onUpdatePoiIcons={onUpdatePoiIcons}
        intersectionAreaKm2={result?.intersectionAreaKm2}
        showRailwayOverlay={showRailwayOverlay}
        onToggleRailwayOverlay={handleToggleRailwayOverlay}
        apartmentListings={apartmentListings}
        onOpenApartmentManager={onOpenApartmentManager}
        apartmentFilterSettings={activeApartmentFilter}
        onUpdateApartmentFilter={handleUpdateApartmentFilter}
        intersectionFeature={intersectionFeature}
        isInspectionActive={isInspectionActive}
      />
    </div>
  );
});
