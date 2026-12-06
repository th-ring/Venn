import React, { useCallback, useMemo, useState } from 'react';
import {
  BasemapPlatform,
  MapVariant,
  HeatmapSettings,
  PersonProfile,
  RentalOverlaySettings,
  LayerId,
  PoiIconSettings,
  ApartmentListing,
  ApartmentFilterSettings,
} from '../../types';
import { getGoogleMapsApiKey, getOrsApiKey } from '../../services/isochroneEngine';
import { RENTAL_LEGEND_TIERS } from '../../services/rentalService';
import {
  Layers,
  Map as MapIcon,
  Satellite,
  Navigation,
  Train,
  Home,
  Flame,
  Crosshair,
  Euro,
  Mountain,
  Sun,
  Moon,
  Palette,
  Building2,
  MapPin,
  Users,
  Focus,
} from 'lucide-react';
import { LayerManagerPanel } from './LayerManagerPanel';

export interface MapVariantOption {
  id: MapVariant;
  label: string;
  subLabel: string;
  icon: typeof MapIcon;
}

export const OSM_VARIANTS: MapVariantOption[] = [
  {
    id: 'normal',
    label: 'Standard',
    subLabel: 'Klassische OpenStreetMap Kartografie',
    icon: MapIcon,
  },
  {
    id: 'satellite',
    label: 'Satellit',
    subLabel: 'ESRI World Imagery Luftbilder',
    icon: Satellite,
  },
  {
    id: 'streets',
    label: 'Straße',
    subLabel: 'ESRI World Street Map',
    icon: Navigation,
  },
  {
    id: 'transit',
    label: 'ÖPNV & Rad',
    subLabel: 'CyclOSM mit Bahn, Tram & Radwegen',
    icon: Train,
  },
  {
    id: 'topo',
    label: 'Topografie',
    subLabel: 'OpenTopoMap mit Höhenlinien & Relief',
    icon: Mountain,
  },
];

export const MEMOMAPS_VARIANTS: MapVariantOption[] = [
  {
    id: 'memomaps',
    label: 'ÖPNVkarte',
    subLabel: 'memomaps.de – Reines Liniennetz mit Bus, Tram & Bahn',
    icon: Train,
  },
];

export const OPNV_VARIANTS = MEMOMAPS_VARIANTS;

export const CARTO_VARIANTS: MapVariantOption[] = [
  {
    id: 'carto_light',
    label: 'Positron (Hell)',
    subLabel: 'Minimalistisch & dezent (optimal für Daten)',
    icon: Sun,
  },
  {
    id: 'carto_dark',
    label: 'Dark Matter',
    subLabel: 'Eleganter Kontrast-Dunkelmodus',
    icon: Moon,
  },
  {
    id: 'carto_voyager',
    label: 'Voyager',
    subLabel: 'Pastell-Stadtansicht & Parks',
    icon: Palette,
  },
];

export const GOOGLE_VARIANTS: MapVariantOption[] = [
  {
    id: 'normal',
    label: 'Standard',
    subLabel: 'Offizielle Google Roadmap',
    icon: MapIcon,
  },
  {
    id: 'satellite',
    label: 'Satellit',
    subLabel: 'Google Hybrid-Luftbilder mit Straßen',
    icon: Satellite,
  },
  {
    id: 'streets',
    label: 'Straße',
    subLabel: 'Fokussiertes Google Straßennetz',
    icon: Navigation,
  },
  {
    id: 'transit',
    label: 'ÖPNV',
    subLabel: 'Google TransitLayer (U/S-Bahn, Tram)',
    icon: Train,
  },
];

export const MAP_VARIANTS: MapVariantOption[] = [
  ...OSM_VARIANTS,
  ...OPNV_VARIANTS,
  ...CARTO_VARIANTS,
];

interface MapLayerControlsProps {
  activePlatform: BasemapPlatform;
  activeVariant: MapVariant;
  onSelectPlatform: (platform: BasemapPlatform) => void;
  onSelectVariant: (variant: MapVariant) => void;
  isBasemapLoading?: boolean;
  profiles: PersonProfile[];
  onToggleProfileVisibility?: (id: string) => void;
  hasIntersection: boolean;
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
  onFitBounds: () => void;
  onOpenApiKeySettings?: () => void;
  layerOrder: LayerId[];
  onReorderLayer: (fromIndex: number, toIndex: number) => void;
  onResetLayerOrder: () => void;
  hiddenLayers: Set<LayerId>;
  onToggleLayerVisibility: (layerId: LayerId) => void;
  poiIconSettings: PoiIconSettings;
  onUpdatePoiIcons: (settings: Partial<PoiIconSettings>) => void;
  intersectionAreaKm2?: number;
  showRailwayOverlay?: boolean;
  onToggleRailwayOverlay?: () => void;
  apartmentListings?: ApartmentListing[];
  onOpenApartmentManager?: () => void;
  apartmentFilterSettings?: ApartmentFilterSettings;
  onUpdateApartmentFilter?: (settings: Partial<ApartmentFilterSettings>) => void;
  intersectionFeature?: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon | GeoJSON.GeometryCollection> | null;
  isInspectionActive?: boolean;
  showQuickAccess?: boolean;
  onToggleShowQuickAccess?: () => void;
}

const NOOP = () => {};
const EMPTY_APARTMENTS: ApartmentListing[] = [];

export const MapLayerControls: React.FC<MapLayerControlsProps> = React.memo(({
  activePlatform,
  activeVariant,
  onSelectPlatform,
  onSelectVariant,
  showRailwayOverlay = false,
  onToggleRailwayOverlay,
  isBasemapLoading = false,
  profiles,
  onToggleProfileVisibility,
  hasIntersection,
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
  onFitBounds,
  onOpenApiKeySettings,
  layerOrder,
  onReorderLayer,
  onResetLayerOrder,
  hiddenLayers,
  onToggleLayerVisibility,
  poiIconSettings,
  onUpdatePoiIcons,
  intersectionAreaKm2,
  apartmentListings = EMPTY_APARTMENTS,
  onOpenApartmentManager,
  apartmentFilterSettings,
  onUpdateApartmentFilter,
  intersectionFeature = null,
  isInspectionActive = false,
  showQuickAccess: propShowQuickAccess,
  onToggleShowQuickAccess: propOnToggleShowQuickAccess,
}) => {
  const [isLayerPanelOpen, setIsLayerPanelOpen] = useState(false);

  const [internalShowQuickAccess, setInternalShowQuickAccess] = useState<boolean>(() => {
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem('venn_show_quick_access');
      if (stored !== null) return stored === 'true';
    }
    return true;
  });

  const isQuickAccessVisible =
    propShowQuickAccess !== undefined ? propShowQuickAccess : internalShowQuickAccess;

  const handleToggleQuickAccess = useCallback(() => {
    if (propOnToggleShowQuickAccess) {
      propOnToggleShowQuickAccess();
    } else {
      setInternalShowQuickAccess((prev) => {
        const next = !prev;
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('venn_show_quick_access', next ? 'true' : 'false');
        }
        return next;
      });
    }
  }, [propOnToggleShowQuickAccess]);

  const handleToggleLayerPanel = useCallback(() => {
    setIsLayerPanelOpen((prev) => !prev);
  }, []);

  const handleCloseLayerPanel = useCallback(() => {
    setIsLayerPanelOpen(false);
  }, []);

  const hasGoogleMapsKey = useMemo(
    () => (isLayerPanelOpen ? !!getGoogleMapsApiKey() : false),
    [isLayerPanelOpen]
  );
  const hasOrsKey = useMemo(
    () => (isLayerPanelOpen ? !!getOrsApiKey() : false),
    [isLayerPanelOpen]
  );

  const isOnlyIntersectionActive =
    showOnlyIntersection !== undefined
      ? showOnlyIntersection
      : !showIndividualIsochrones && showIntersectionLayer;

  // Calculate active layers count
  const activeLayersCount = useMemo(
    () =>
      [
        !hiddenLayers.has('inspection'),
        !hiddenLayers.has('persons'),
        apartmentListings.length > 0 && !hiddenLayers.has('apartments'),
        poiIconSettings.visible && !hiddenLayers.has('poi_icons'),
        showIntersectionLayer && !hiddenLayers.has('intersection'),
        heatmapSettings && heatmapSettings.mode !== 'none' && !hiddenLayers.has('heatmap'),
        showIndividualIsochrones && !hiddenLayers.has('isochrones'),
        rentalSettings?.enabled && !hiddenLayers.has('rental'),
        !hiddenLayers.has('basemap'),
      ].filter(Boolean).length,
    [
      hiddenLayers,
      apartmentListings.length,
      poiIconSettings.visible,
      showIntersectionLayer,
      heatmapSettings,
      showIndividualIsochrones,
      rentalSettings?.enabled,
    ]
  );

  const renderQuickAccessButton = (layerId: LayerId) => {
    switch (layerId) {
      case 'inspection': {
        const isActive = !hiddenLayers.has('inspection');
        return (
          <button
            key="inspection"
            id="btn-toggle-inspection-layer"
            type="button"
            onClick={() => onToggleLayerVisibility('inspection')}
            title={
              isActive
                ? 'Standort-Inspektor aktiv (Klick zum Ausblenden)'
                : 'Standort-Inspektor einblenden'
            }
            className={`w-9.5 h-9.5 sm:w-10 sm:h-10 flex items-center justify-center transition-colors cursor-pointer ${
              isActive
                ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                : 'text-slate-400 dark:text-[#5f6368] hover:bg-slate-100 dark:hover:bg-[#282a2c] hover:text-slate-700 dark:hover:text-[#e8eaed]'
            }`}
          >
            <MapPin className="w-4 h-4" />
          </button>
        );
      }
      case 'persons': {
        const isActive = !hiddenLayers.has('persons');
        return (
          <button
            key="persons"
            id="btn-toggle-persons-layer"
            type="button"
            onClick={() => onToggleLayerVisibility('persons')}
            title={
              isActive
                ? 'Referenzorte (Personen-Pins) ausblenden'
                : 'Referenzorte (Personen-Pins) einblenden'
            }
            className={`w-9.5 h-9.5 sm:w-10 sm:h-10 flex items-center justify-center transition-colors cursor-pointer ${
              isActive
                ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
                : 'text-slate-400 dark:text-[#5f6368] hover:bg-slate-100 dark:hover:bg-[#282a2c] hover:text-slate-700 dark:hover:text-[#e8eaed]'
            }`}
          >
            <Users className="w-4 h-4" />
          </button>
        );
      }
      case 'apartments': {
        const isActive = apartmentListings.length > 0 && !hiddenLayers.has('apartments');
        return (
          <button
            key="apartments"
            id="btn-toggle-apartments-layer"
            type="button"
            onClick={() => onToggleLayerVisibility('apartments')}
            title={
              !hiddenLayers.has('apartments')
                ? `Wohnungs-Pins ausblenden (${apartmentListings.length} Angebote aktiv)`
                : `Wohnungs-Pins einblenden (${apartmentListings.length} Angebote verfügbar)`
            }
            className={`w-9.5 h-9.5 sm:w-10 sm:h-10 flex items-center justify-center transition-colors cursor-pointer relative ${
              isActive
                ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                : 'text-slate-400 dark:text-[#5f6368] hover:bg-slate-100 dark:hover:bg-[#282a2c] hover:text-slate-700 dark:hover:text-[#e8eaed]'
            }`}
          >
            <Building2 className="w-4 h-4" />
            {apartmentListings.length > 0 && (
              <span className="absolute top-1 right-1 w-3.5 h-3.5 bg-rose-600 text-white rounded-full text-[9px] font-bold flex items-center justify-center leading-none">
                {apartmentListings.length > 9 ? '9+' : apartmentListings.length}
              </span>
            )}
          </button>
        );
      }
      case 'poi_icons': {
        const isActive = poiIconSettings.visible && !hiddenLayers.has('poi_icons');
        return (
          <button
            key="poi_icons"
            id="btn-toggle-poi-icons-layer"
            type="button"
            onClick={() => onUpdatePoiIcons({ visible: !poiIconSettings.visible })}
            title={
              isActive
                ? 'Haltestellen & Knoten (Icons) ausblenden'
                : 'Haltestellen & Knoten (Icons) einblenden'
            }
            className={`w-9.5 h-9.5 sm:w-10 sm:h-10 flex items-center justify-center transition-colors cursor-pointer ${
              isActive
                ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400'
                : 'text-slate-400 dark:text-[#5f6368] hover:bg-slate-100 dark:hover:bg-[#282a2c] hover:text-slate-700 dark:hover:text-[#e8eaed]'
            }`}
          >
            <Train className="w-4 h-4" />
          </button>
        );
      }
      case 'intersection': {
        const isActive = showIntersectionLayer && !hiddenLayers.has('intersection');
        return (
          <button
            key="intersection"
            id="btn-toggle-intersection-layer"
            type="button"
            disabled={!hasIntersection}
            onClick={onToggleIntersectionLayer}
            title={
              !hasIntersection
                ? 'Keine Schnittmenge vorhanden'
                : isActive
                ? 'Gemeinsamen Treffbereich ausblenden'
                : 'Gemeinsamen Treffbereich einblenden'
            }
            className={`w-9.5 h-9.5 sm:w-10 sm:h-10 flex items-center justify-center transition-colors ${
              !hasIntersection
                ? 'text-slate-300 dark:text-[#3c4043] cursor-not-allowed opacity-50'
                : isActive
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 cursor-pointer'
                : 'text-slate-400 dark:text-[#5f6368] hover:bg-slate-100 dark:hover:bg-[#282a2c] hover:text-slate-700 dark:hover:text-[#e8eaed] cursor-pointer'
            }`}
          >
            <Focus className="w-4 h-4" />
          </button>
        );
      }
      case 'heatmap': {
        const isActive =
          heatmapSettings && heatmapSettings.mode !== 'none' && !hiddenLayers.has('heatmap');
        return (
          <button
            key="heatmap"
            id="btn-toggle-heatmap"
            type="button"
            disabled={!hasIntersection && !onUpdateHeatmap}
            onClick={() => {
              if (!onUpdateHeatmap) return;
              const current = heatmapSettings?.mode || 'none';
              const nextMode =
                current === 'none'
                  ? 'ubahn'
                  : current === 'ubahn'
                  ? 'sbahn'
                  : current === 'sbahn'
                  ? 'highway'
                  : 'none';
              onUpdateHeatmap({ mode: nextMode });
            }}
            title={
              isActive
                ? `Treff-Heatmap: ${
                    heatmapSettings?.mode === 'ubahn'
                      ? 'U-Bahn'
                      : heatmapSettings?.mode === 'sbahn'
                      ? 'S-Bahn'
                      : 'Autobahn'
                  } aktiv (Klicken zum Durchschalten)`
                : 'Prioritäts-Heatmap aktivieren (U-Bahn / S-Bahn / Autobahn)'
            }
            className={`w-9.5 h-9.5 sm:w-10 sm:h-10 flex items-center justify-center transition-colors ${
              !hasIntersection && !onUpdateHeatmap
                ? 'text-slate-300 dark:text-[#3c4043] cursor-not-allowed opacity-50'
                : isActive
                ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 cursor-pointer'
                : 'text-slate-400 dark:text-[#5f6368] hover:bg-slate-100 dark:hover:bg-[#282a2c] hover:text-slate-700 dark:hover:text-[#e8eaed] cursor-pointer'
            }`}
          >
            <Flame className="w-4 h-4" />
          </button>
        );
      }
      case 'isochrones': {
        const isActive = showIndividualIsochrones && !hiddenLayers.has('isochrones');
        return (
          <button
            key="isochrones"
            id="btn-toggle-isochrones-layer"
            type="button"
            onClick={onToggleIndividualIsochrones}
            title={
              isActive
                ? 'Einzel-Isochronen ausblenden'
                : 'Einzel-Isochronen einblenden'
            }
            className={`w-9.5 h-9.5 sm:w-10 sm:h-10 flex items-center justify-center transition-colors cursor-pointer ${
              isActive
                ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-[#8ab4f8]'
                : 'text-slate-400 dark:text-[#5f6368] hover:bg-slate-100 dark:hover:bg-[#282a2c] hover:text-slate-700 dark:hover:text-[#e8eaed]'
            }`}
          >
            <Layers className="w-4 h-4" />
          </button>
        );
      }
      case 'rental': {
        const isActive = rentalSettings?.enabled && !hiddenLayers.has('rental');
        return (
          <button
            key="rental"
            id="btn-toggle-rental-overlay"
            type="button"
            onClick={() =>
              onUpdateRentalOverlay?.({
                enabled: !rentalSettings?.enabled,
              })
            }
            title={
              rentalSettings?.enabled
                ? 'Mietspiegel-Choropleth ausblenden (München)'
                : 'Mietspiegel & Kaltmiete (€/m²) einblenden (München Open Data)'
            }
            className={`w-9.5 h-9.5 sm:w-10 sm:h-10 flex items-center justify-center transition-colors cursor-pointer ${
              isActive
                ? 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-400'
                : 'text-slate-400 dark:text-[#5f6368] hover:bg-slate-100 dark:hover:bg-[#282a2c] hover:text-slate-700 dark:hover:text-[#e8eaed]'
            }`}
          >
            <Euro className="w-4 h-4" />
          </button>
        );
      }
      case 'basemap': {
        const isActive = !hiddenLayers.has('basemap');
        return (
          <button
            key="basemap"
            id="btn-toggle-basemap-layer"
            type="button"
            onClick={() => onToggleLayerVisibility('basemap')}
            title={
              isActive
                ? 'Hintergrundkarte ausblenden'
                : 'Hintergrundkarte einblenden'
            }
            className={`w-9.5 h-9.5 sm:w-10 sm:h-10 flex items-center justify-center transition-colors cursor-pointer ${
              isActive
                ? 'bg-slate-100 dark:bg-[#3c4043] text-slate-800 dark:text-[#e8eaed]'
                : 'text-slate-400 dark:text-[#5f6368] hover:bg-slate-100 dark:hover:bg-[#282a2c] hover:text-slate-700 dark:hover:text-[#e8eaed]'
            }`}
          >
            <MapIcon className="w-4 h-4" />
          </button>
        );
      }
      default:
        return null;
    }
  };

  return (
    <>
      {/* Floating Map Controls Top-Right */}
      <div className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))] z-20 flex flex-col items-end gap-2">
        {/* Main Layer Panel Trigger Button */}
        <div className="relative">
          <button
            id="btn-layer-manager-toggle"
            type="button"
            onClick={handleToggleLayerPanel}
            title="Karten-Ebenen, Reihenfolge & Filter anpassen"
            className={`px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-full shadow-md border transition-colors flex items-center gap-1.5 sm:gap-2 backdrop-blur-md text-xs font-medium cursor-pointer ${
              isLayerPanelOpen
                ? 'bg-blue-600 text-white border-blue-600 dark:bg-[#8ab4f8] dark:text-[#131314] dark:border-[#8ab4f8]'
                : 'bg-white/95 dark:bg-[#1e1f20]/95 hover:bg-slate-50 dark:hover:bg-[#282a2c] text-slate-800 dark:text-[#e8eaed] border-slate-200/90 dark:border-[#3c4043]'
            }`}
          >
            <Layers className={`w-4 h-4 ${isLayerPanelOpen ? 'text-white dark:text-[#131314]' : 'text-blue-600 dark:text-[#8ab4f8]'}`} />
            <span className="hidden sm:inline">Ebenen & Filter</span>
            <span
              className={`text-[11px] px-1.5 py-0.2 rounded-full font-semibold ${
                isLayerPanelOpen
                  ? 'bg-white/20 text-white dark:bg-[#131314]/20 dark:text-[#131314]'
                  : 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-[#8ab4f8]'
              }`}
            >
              {activeLayersCount}
            </span>
          </button>
        </div>

        {/* Action Controls Column (Floating Dock) */}
        {!isLayerPanelOpen && isQuickAccessVisible && (
          <div className="bg-white/95 dark:bg-[#1e1f20]/95 rounded-2xl shadow-md border border-slate-200/80 dark:border-[#3c4043] flex flex-col divide-y divide-slate-100 dark:divide-[#3c4043] overflow-hidden backdrop-blur-md animate-in fade-in duration-150 max-h-[calc(100vh-6.5rem)] overflow-y-auto scrollbar-none">
            {/* Quick-Access Icon for each layer in layerOrder */}
            {layerOrder.map((layerId) => renderQuickAccessButton(layerId))}

            {/* Quick-Toggle: Wohnbereich-Filter */}
            {onToggleOnlyResidential && hasIntersection && (
              <button
                id="btn-toggle-residential"
                type="button"
                onClick={onToggleOnlyResidential}
                title={
                  onlyResidential
                    ? 'Wohngebiets-Filter aktiv (Klicken für gesamte Fläche)'
                    : 'Auf Wohnbereich reduzieren (Forste, Seen & Industrie ausfiltern)'
                }
                className={`w-9.5 h-9.5 sm:w-10 sm:h-10 flex items-center justify-center transition-colors cursor-pointer ${
                  onlyResidential
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-400 dark:text-[#5f6368] hover:bg-slate-100 dark:hover:bg-[#282a2c] hover:text-slate-700 dark:hover:text-[#e8eaed]'
                }`}
              >
                <Home className="w-4 h-4" />
              </button>
            )}

            {/* Fit Bounds */}
            <button
              id="btn-fit-bounds"
              type="button"
              onClick={onFitBounds}
              title="Gesamten Suchbereich zentrieren"
              className="w-9.5 h-9.5 sm:w-10 sm:h-10 flex items-center justify-center text-slate-600 dark:text-[#9aa0a6] hover:bg-slate-100 dark:hover:bg-[#282a2c] hover:text-slate-900 dark:hover:text-[#e8eaed] transition-colors cursor-pointer"
            >
              <Crosshair className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Layer Management Drawer / Panel */}
      <LayerManagerPanel
        isOpen={isLayerPanelOpen}
        onClose={handleCloseLayerPanel}
        showQuickAccess={isQuickAccessVisible}
        onToggleShowQuickAccess={handleToggleQuickAccess}
        layerOrder={layerOrder}
        onReorderLayer={onReorderLayer}
        onResetLayerOrder={onResetLayerOrder}
        hiddenLayers={hiddenLayers}
        onToggleLayerVisibility={onToggleLayerVisibility}
        profiles={profiles}
        onToggleProfileVisibility={onToggleProfileVisibility}
        hasIntersection={hasIntersection}
        showIntersectionLayer={showIntersectionLayer}
        onToggleIntersectionLayer={onToggleIntersectionLayer}
        showIndividualIsochrones={showIndividualIsochrones}
        onToggleIndividualIsochrones={onToggleIndividualIsochrones || NOOP}
        showOnlyIntersection={isOnlyIntersectionActive}
        onToggleOnlyIntersection={onToggleOnlyIntersection || NOOP}
        onlyResidential={onlyResidential}
        onToggleOnlyResidential={onToggleOnlyResidential || NOOP}
        heatmapSettings={heatmapSettings}
        onUpdateHeatmap={onUpdateHeatmap}
        rentalSettings={rentalSettings}
        onUpdateRentalOverlay={onUpdateRentalOverlay}
        poiIconSettings={poiIconSettings}
        onUpdatePoiIcons={onUpdatePoiIcons}
        activePlatform={activePlatform}
        activeVariant={activeVariant}
        onSelectPlatform={onSelectPlatform}
        onSelectVariant={onSelectVariant}
        hasGoogleMapsKey={hasGoogleMapsKey}
        hasOrsKey={hasOrsKey}
        onOpenApiKeySettings={onOpenApiKeySettings}
        intersectionAreaKm2={intersectionAreaKm2}
        showRailwayOverlay={showRailwayOverlay}
        onToggleRailwayOverlay={onToggleRailwayOverlay}
        apartmentListings={apartmentListings}
        onOpenApartmentManager={onOpenApartmentManager}
        apartmentFilterSettings={apartmentFilterSettings}
        onUpdateApartmentFilter={onUpdateApartmentFilter}
        intersectionFeature={intersectionFeature}
      />

      {/* Active "Nur überlagerter Treffbereich" Floating Banner */}
      {isOnlyIntersectionActive && hasIntersection && onToggleOnlyIntersection && (
        <div
          className={`absolute bottom-[max(3.5rem,calc(env(safe-area-inset-bottom)+3rem))] left-[max(0.75rem,env(safe-area-inset-left))] z-20 bg-white/95 dark:bg-[#1e1f20]/95 backdrop-blur-md px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-full shadow-md border border-emerald-300 dark:border-emerald-700 items-center gap-2 text-xs text-emerald-950 dark:text-emerald-300 animate-in fade-in duration-150 ${
            isInspectionActive ? 'hidden sm:flex' : 'flex'
          }`}
        >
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

      {/* Active Mietspiegel Legend Floating Banner */}
      {rentalSettings?.enabled && (
        <div
          className={`absolute ${
            isOnlyIntersectionActive && hasIntersection && onToggleOnlyIntersection
              ? 'bottom-[max(6.75rem,calc(env(safe-area-inset-bottom)+6.25rem))]'
              : 'bottom-[max(3.5rem,calc(env(safe-area-inset-bottom)+3rem))]'
          } left-[max(0.75rem,env(safe-area-inset-left))] z-20 bg-white/95 dark:bg-[#1e1f20]/95 backdrop-blur-md px-3 py-2 rounded-2xl shadow-lg border border-slate-200/90 dark:border-[#3c4043] flex-col gap-1.5 text-xs text-slate-800 dark:text-[#e3e3e3] animate-in fade-in slide-in-from-bottom-2 duration-150 max-w-[calc(100vw-1.5rem)] sm:max-w-xs ${
            isInspectionActive ? 'hidden sm:flex' : 'flex'
          }`}
        >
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
    </>
  );
});
