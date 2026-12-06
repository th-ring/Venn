import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LayerId,
  PoiIconSettings,
  HeatmapSettings,
  RentalOverlaySettings,
  PersonProfile,
  BasemapPlatform,
  MapVariant,
  ApartmentListing,
  ApartmentFilterSettings,
} from '../../types';
import { filterApartmentsInPolygon } from '../../services/apartmentService';
import {
  MAP_VARIANTS,
  OSM_VARIANTS,
  MEMOMAPS_VARIANTS,
  CARTO_VARIANTS,
  GOOGLE_VARIANTS,
} from './MapLayerControls';
import {
  Layers,
  ChevronUp,
  ChevronDown,
  Eye,
  EyeOff,
  RotateCcw,
  X,
  MapPin,
  Users,
  Train,
  Focus,
  Flame,
  Euro,
  Map as MapIcon,
  Globe,
  Home,
  Building2,
  Palette,
  Zap,
} from 'lucide-react';

interface LayerManagerPanelProps {
  isOpen: boolean;
  onClose: () => void;
  showQuickAccess?: boolean;
  onToggleShowQuickAccess?: () => void;
  layerOrder: LayerId[];
  onReorderLayer: (fromIndex: number, toIndex: number) => void;
  onResetLayerOrder: () => void;
  hiddenLayers: Set<LayerId>;
  onToggleLayerVisibility: (layerId: LayerId) => void;
  profiles: PersonProfile[];
  onToggleProfileVisibility?: (id: string) => void;
  hasIntersection: boolean;
  showIntersectionLayer: boolean;
  onToggleIntersectionLayer: () => void;
  showIndividualIsochrones: boolean;
  onToggleIndividualIsochrones: () => void;
  showOnlyIntersection: boolean;
  onToggleOnlyIntersection: () => void;
  onlyResidential: boolean;
  onToggleOnlyResidential: () => void;
  heatmapSettings?: HeatmapSettings;
  onUpdateHeatmap?: (settings: Partial<HeatmapSettings>) => void;
  rentalSettings?: RentalOverlaySettings;
  onUpdateRentalOverlay?: (settings: Partial<RentalOverlaySettings>) => void;
  poiIconSettings: PoiIconSettings;
  onUpdatePoiIcons: (settings: Partial<PoiIconSettings>) => void;
  activePlatform: BasemapPlatform;
  activeVariant: MapVariant;
  onSelectPlatform: (platform: BasemapPlatform) => void;
  onSelectVariant: (variant: MapVariant) => void;
  hasGoogleMapsKey: boolean;
  hasOrsKey: boolean;
  onOpenApiKeySettings?: () => void;
  intersectionAreaKm2?: number;
  showRailwayOverlay?: boolean;
  onToggleRailwayOverlay?: () => void;
  apartmentListings?: ApartmentListing[];
  onOpenApartmentManager?: () => void;
  apartmentFilterSettings?: ApartmentFilterSettings;
  onUpdateApartmentFilter?: (settings: Partial<ApartmentFilterSettings>) => void;
  intersectionFeature?: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon | GeoJSON.GeometryCollection> | null;
}

const EMPTY_APARTMENTS: ApartmentListing[] = [];

export const LayerManagerPanel: React.FC<LayerManagerPanelProps> = React.memo(({
  isOpen,
  onClose,
  layerOrder,
  onReorderLayer,
  onResetLayerOrder,
  hiddenLayers,
  onToggleLayerVisibility,
  profiles,
  onToggleProfileVisibility,
  hasIntersection,
  showIntersectionLayer,
  onToggleIntersectionLayer,
  showIndividualIsochrones,
  onToggleIndividualIsochrones,
  showOnlyIntersection,
  onToggleOnlyIntersection,
  onlyResidential,
  onToggleOnlyResidential,
  heatmapSettings,
  onUpdateHeatmap,
  rentalSettings,
  onUpdateRentalOverlay,
  poiIconSettings,
  onUpdatePoiIcons,
  activePlatform,
  activeVariant,
  onSelectPlatform,
  onSelectVariant,
  hasGoogleMapsKey,
  onOpenApiKeySettings,
  intersectionAreaKm2,
  showRailwayOverlay = false,
  onToggleRailwayOverlay,
  apartmentListings = EMPTY_APARTMENTS,
  onOpenApartmentManager,
  apartmentFilterSettings,
  onUpdateApartmentFilter,
  intersectionFeature = null,
  showQuickAccess = true,
  onToggleShowQuickAccess,
}) => {
  const [expandedLayer, setExpandedLayer] = useState<LayerId | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('[aria-modal="true"]')) return;
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const toggleExpand = useCallback((id: LayerId) => {
    setExpandedLayer((prev) => (prev === id ? null : id));
  }, []);

  const handleToggleVisibility = useCallback(
    (id: LayerId) => {
      if (id === 'intersection') {
        onToggleIntersectionLayer();
      } else if (id === 'isochrones') {
        onToggleIndividualIsochrones();
      } else if (id === 'rental') {
        onUpdateRentalOverlay?.({ enabled: !rentalSettings?.enabled });
      } else if (id === 'poi_icons') {
        onUpdatePoiIcons({ visible: !poiIconSettings.visible });
      } else {
        onToggleLayerVisibility(id);
      }
    },
    [
      onToggleIntersectionLayer,
      onToggleIndividualIsochrones,
      onUpdateRentalOverlay,
      rentalSettings?.enabled,
      onUpdatePoiIcons,
      poiIconSettings.visible,
      onToggleLayerVisibility,
    ]
  );

  // Memoize expensive apartment polygon containment and aggregate stats only while open
  const insideCount = useMemo(() => {
    if (!isOpen || apartmentListings.length === 0) return 0;
    if (!intersectionFeature) return apartmentListings.length;
    return filterApartmentsInPolygon(apartmentListings, intersectionFeature).length;
  }, [isOpen, apartmentListings, intersectionFeature]);

  const avgWarmRent = useMemo(() => {
    if (!isOpen || apartmentListings.length === 0) return null;
    const sum = apartmentListings.reduce((acc, a) => acc + (a.priceWarm || a.priceCold), 0);
    return Math.round(sum / apartmentListings.length);
  }, [isOpen, apartmentListings]);

  const sourceBreakdown = useMemo(() => {
    if (!isOpen || apartmentListings.length === 0) return [];
    const counts = new Map<string, number>();
    for (const apt of apartmentListings) {
      const src = apt.source || 'custom';
      counts.set(src, (counts.get(src) || 0) + 1);
    }
    return Array.from(counts.entries());
  }, [isOpen, apartmentListings]);

  const visibleProfilesCount = useMemo(
    () => (isOpen ? profiles.filter((p) => p.visible).length : 0),
    [isOpen, profiles]
  );

  if (!isOpen) return null;

  const getLayerMeta = (id: LayerId) => {
    switch (id) {
      case 'inspection':
        return {
          title: 'Prüfpunkt & Fahrzeiten',
          subtitle: 'Klick-Inspektor für Wohnortprüfung',
          icon: MapPin,
          color: 'text-rose-600 bg-rose-50 border-rose-200 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800/70',
          canMove: false,
        };
      case 'persons':
        return {
          title: 'Referenzorte (Personen-Pins)',
          subtitle: `${visibleProfilesCount} von ${profiles.length} Pins sichtbar`,
          icon: Users,
          color: 'text-indigo-600 bg-indigo-50 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-400 dark:border-indigo-800/70',
          canMove: true,
        };
      case 'apartments': {
        const total = apartmentListings.length;
        return {
          title: 'Wohnungsangebote (Pins)',
          subtitle:
            total > 0
              ? `${total} Angebote (${insideCount} im Treffbereich)`
              : 'Keine Angebote geladen',
          icon: Building2,
          color: 'text-rose-600 bg-rose-50 border-rose-200 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800/70',
          canMove: true,
        };
      }
      case 'poi_icons':
        return {
          title: 'Haltestellen & Knoten (Icons)',
          subtitle: poiIconSettings.visible
            ? [
                poiIconSettings.showUbahn ? 'U-Bahn' : '',
                poiIconSettings.showSbahn ? 'S-Bahn' : '',
                poiIconSettings.showHighway ? 'Autobahn' : '',
              ]
                .filter(Boolean)
                .join(', ') || 'Keine ausgewählt'
            : 'Icons ausgeblendet',
          icon: Train,
          color: 'text-sky-600 bg-sky-50 border-sky-200 dark:bg-sky-950/40 dark:text-sky-400 dark:border-sky-800/70',
          canMove: true,
        };
      case 'intersection':
        return {
          title: 'Gemeinsamer Treffbereich',
          subtitle: hasIntersection
            ? `${onlyResidential ? 'Wohnbereich' : 'Schnittmenge'} (~${intersectionAreaKm2 ?? 0} km²)`
            : 'Keine Schnittmenge',
          icon: Focus,
          color: 'text-emerald-600 bg-emerald-50 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800/70',
          canMove: true,
        };
      case 'heatmap': {
        const mode = heatmapSettings?.mode || 'none';
        const modeName =
          mode === 'none'
            ? 'Inaktiv'
            : mode === 'ubahn'
            ? 'U-Bahn Nähe'
            : mode === 'sbahn'
            ? 'S-Bahn Nähe'
            : 'Autobahn-Knoten';
        return {
          title: 'Prioritäts-Heatmap',
          subtitle: modeName,
          icon: Flame,
          color: 'text-amber-600 bg-amber-50 border-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800/70',
          canMove: true,
        };
      }
      case 'isochrones':
        return {
          title: 'Einzel-Isochronen',
          subtitle: `${profiles.length} Fahrzeit-Polygone`,
          icon: Layers,
          color: 'text-blue-600 bg-blue-50 border-blue-200 dark:bg-blue-950/40 dark:text-[#8ab4f8] dark:border-blue-800/70',
          canMove: true,
        };
      case 'rental':
        return {
          title: 'Mietspiegel München',
          subtitle: rentalSettings?.enabled
            ? `Ø Kaltmiete (${Math.round((rentalSettings.opacity ?? 0.35) * 100)}% Deckkraft)`
            : 'Mietdaten inaktiv',
          icon: Euro,
          color: 'text-purple-600 bg-purple-50 border-purple-200 dark:bg-purple-950/40 dark:text-purple-400 dark:border-purple-800/70',
          canMove: true,
        };
      case 'basemap': {
        const platformLabel =
          activePlatform === 'google'
            ? 'Google Maps'
            : activePlatform === 'carto'
            ? 'CARTO'
            : activePlatform === 'memomaps' || activePlatform === 'opnv'
            ? 'MemoMaps'
            : 'OpenStreetMap';

        const currentVariants =
          activePlatform === 'google'
            ? GOOGLE_VARIANTS
            : activePlatform === 'carto'
            ? CARTO_VARIANTS
            : activePlatform === 'memomaps' || activePlatform === 'opnv'
            ? MEMOMAPS_VARIANTS
            : OSM_VARIANTS;

        const variantLabel =
          currentVariants.find((v) => v.id === activeVariant)?.label || 'Standard';

        const railwaySuffix = showRailwayOverlay ? ' + Bahnnetz' : '';

        return {
          title: 'Hintergrundkarte',
          subtitle: `${platformLabel} • ${variantLabel}${railwaySuffix}`,
          icon: MapIcon,
          color: 'text-slate-600 bg-slate-100 border-slate-200 dark:bg-slate-800/40 dark:text-slate-300 dark:border-slate-700/70',
          canMove: false,
        };
      }
    }
  };

  const isLayerVisible = (id: LayerId) => {
    if (hiddenLayers.has(id)) return false;
    if (id === 'intersection') return showIntersectionLayer;
    if (id === 'isochrones') return showIndividualIsochrones;
    if (id === 'rental') return !!rentalSettings?.enabled;
    if (id === 'poi_icons') return poiIconSettings.visible;
    return true;
  };

  return (
    <>
      {/* Mobile Backdrop */}
      <div
        id="layer-manager-backdrop"
        className="fixed inset-0 z-35 bg-slate-900/50 dark:bg-black/70 backdrop-blur-xs sm:hidden animate-in fade-in duration-150"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-label="Karten-Ebenen und Filter"
        className="fixed inset-x-0 bottom-0 top-14 sm:top-[max(1rem,env(safe-area-inset-top))] sm:bottom-4 sm:left-auto sm:right-[max(1rem,env(safe-area-inset-right))] sm:w-96 z-40 bg-white/95 dark:bg-[#1e1f20]/95 backdrop-blur-md rounded-t-3xl sm:rounded-2xl shadow-2xl border-t sm:border border-slate-200/90 dark:border-[#3c4043] flex flex-col overflow-hidden animate-in fade-in slide-in-from-bottom-4 sm:slide-in-from-right-4 duration-200 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-0"
      >
        {/* Mobile Grabber Handle */}
        <div className="w-10 h-1 bg-slate-300 dark:bg-[#5f6368] rounded-full mx-auto my-2 sm:hidden shrink-0" />

        {/* Header */}
        <div className="p-3.5 border-b border-slate-200/80 dark:border-[#3c4043] bg-white/80 dark:bg-[#1e1f20]/80 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-xl bg-blue-600 dark:bg-[#8ab4f8] text-white dark:text-[#131314] shadow-xs">
            <Layers className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-xs font-bold text-slate-900 dark:text-[#e3e3e3] leading-tight">
              Karten-Ebenen & Filter
            </h3>
            <p className="text-[10px] text-slate-500 dark:text-[#9aa0a6]">
              Reihenfolge (Z-Index), Sichtbarkeit & Feineinstellungen
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onResetLayerOrder}
            title="Standard-Schichtenreihenfolge wiederherstellen"
            className="p-1.5 text-slate-400 dark:text-[#9aa0a6] hover:text-slate-700 dark:hover:text-[#e3e3e3] hover:bg-slate-100 dark:hover:bg-[#282a2c] rounded-lg transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Schließen"
            className="p-1.5 text-slate-400 dark:text-[#9aa0a6] hover:text-slate-700 dark:hover:text-[#e3e3e3] hover:bg-slate-100 dark:hover:bg-[#282a2c] rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Quick-Access Dock Toggle Bar */}
      {onToggleShowQuickAccess && (
        <div className="px-3.5 py-2.5 bg-slate-50/90 dark:bg-[#18191a] border-b border-slate-200/80 dark:border-[#3c4043] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1 rounded-lg bg-blue-100 dark:bg-blue-950/80 text-blue-600 dark:text-[#8ab4f8]">
              <Zap className="w-3.5 h-3.5" />
            </div>
            <div>
              <div className="text-[11px] font-bold text-slate-800 dark:text-[#e3e3e3] leading-tight flex items-center gap-1.5">
                <span>Quick-Access Schnellzugriff</span>
                <span
                  className={`text-[9px] px-1.5 py-0.2 rounded-full font-bold ${
                    showQuickAccess
                      ? 'bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-[#8ab4f8]'
                      : 'bg-slate-200 dark:bg-[#3c4043] text-slate-600 dark:text-[#9aa0a6]'
                  }`}
                >
                  {showQuickAccess ? 'Aktiv' : 'Aus'}
                </span>
              </div>
              <div className="text-[9px] text-slate-500 dark:text-[#9aa0a6]">
                Schnellzugriffs-Icons am rechten Kartenrand anzeigen
              </div>
            </div>
          </div>

          <button
            id="btn-toggle-quick-access-dock"
            type="button"
            role="switch"
            aria-checked={showQuickAccess}
            onClick={onToggleShowQuickAccess}
            title={
              showQuickAccess
                ? 'Quick-Access Icons auf der Karte ausblenden'
                : 'Quick-Access Icons auf der Karte einblenden'
            }
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
              showQuickAccess
                ? 'bg-blue-600 dark:bg-[#8ab4f8]'
                : 'bg-slate-300 dark:bg-slate-600'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white dark:bg-[#131314] shadow ring-0 transition duration-200 ease-in-out ${
                showQuickAccess ? 'translate-x-4' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      )}

      {/* Info Notice about Z-Order */}
      <div className="px-3.5 py-1.5 bg-blue-50/70 dark:bg-blue-950/40 border-b border-blue-100 dark:border-blue-900/60 text-[10px] text-blue-900 dark:text-[#8ab4f8] flex items-center justify-between">
        <span className="font-medium">Obere Ebenen liegen im Vordergrund</span>
        <span className="text-[9px] text-blue-700 dark:text-[#a8c7fa] font-semibold">Hover-Priorität</span>
      </div>

      {/* Scrollable Layer Stack List */}
      <div className="flex-1 overflow-y-auto touch-scroll-y p-3 space-y-2">
        {layerOrder.map((layerId, index) => {
          const meta = getLayerMeta(layerId);
          const Icon = meta.icon;
          const isVisible = isLayerVisible(layerId);
          const isExpanded = expandedLayer === layerId;
          const canMoveUp = meta.canMove && index > 1; // Don't move above inspection pin
          const canMoveDown = meta.canMove && index < layerOrder.length - 2; // Don't move below basemap

          return (
            <div
              key={layerId}
              className={`rounded-xl border transition-all ${
                isVisible
                  ? 'bg-white dark:bg-[#282a2c] border-slate-200/90 dark:border-[#3c4043] shadow-2xs'
                  : 'bg-slate-50/70 dark:bg-[#131314]/70 border-slate-200/60 dark:border-[#3c4043]/60 opacity-60'
              }`}
            >
              {/* Layer Title Row */}
              <div className="p-2.5 flex items-center justify-between gap-2 select-none">
                {/* Reorder Buttons (Up / Down) */}
                <div className="flex flex-col items-center justify-center gap-0.5 shrink-0">
                  {meta.canMove ? (
                    <>
                      <button
                        type="button"
                        disabled={!canMoveUp}
                        onClick={() => canMoveUp && onReorderLayer(index, index - 1)}
                        title="Nach oben verschieben (höhere Ebene)"
                        className={`p-0.5 rounded transition-colors ${
                          canMoveUp
                            ? 'text-slate-400 dark:text-[#9aa0a6] hover:text-blue-600 dark:hover:text-[#8ab4f8] hover:bg-blue-50 dark:hover:bg-[#3c4043] cursor-pointer'
                            : 'text-slate-200 dark:text-[#3c4043] cursor-not-allowed'
                        }`}
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={!canMoveDown}
                        onClick={() => canMoveDown && onReorderLayer(index, index + 1)}
                        title="Nach unten verschieben (tiefere Ebene)"
                        className={`p-0.5 rounded transition-colors ${
                          canMoveDown
                            ? 'text-slate-400 dark:text-[#9aa0a6] hover:text-blue-600 dark:hover:text-[#8ab4f8] hover:bg-blue-50 dark:hover:bg-[#3c4043] cursor-pointer'
                            : 'text-slate-200 dark:text-[#3c4043] cursor-not-allowed'
                        }`}
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <div className="w-3.5 h-7" />
                  )}
                </div>

                {/* Layer Icon & Labels */}
                <div
                  className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer"
                  onClick={() => toggleExpand(layerId)}
                >
                  <div
                    className={`p-1.5 rounded-lg border shrink-0 ${meta.color}`}
                    title={`Icon für ${meta.title} im Quick-Access`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-800 dark:text-[#e3e3e3] truncate">
                      {meta.title}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-[#9aa0a6] truncate">
                      {meta.subtitle}
                    </div>
                  </div>
                </div>

                {/* Action Buttons: Visibility & Expand Settings */}
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleVisibility(layerId)}
                    title={isVisible ? 'Ebene ausblenden' : 'Ebene einblenden'}
                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                      isVisible
                        ? 'text-blue-600 dark:text-[#8ab4f8] hover:bg-blue-50 dark:hover:bg-[#3c4043]'
                        : 'text-slate-400 dark:text-[#9aa0a6] hover:bg-slate-200/60 dark:hover:bg-[#3c4043]'
                    }`}
                  >
                    {isVisible ? (
                      <Eye className="w-4 h-4" />
                    ) : (
                      <EyeOff className="w-4 h-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleExpand(layerId)}
                    title={isExpanded ? 'Einstellungen einklappen' : 'Einstellungen aufklappen'}
                    className="p-1.5 text-slate-400 dark:text-[#9aa0a6] hover:text-slate-700 dark:hover:text-[#e3e3e3] hover:bg-slate-100 dark:hover:bg-[#3c4043] rounded-lg transition-colors cursor-pointer"
                  >
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {/* Collapsible Layer-Specific Settings Pane */}
              {isExpanded && (
                <div className="px-3 pb-3 pt-1 border-t border-slate-100 dark:border-[#3c4043] bg-slate-50/50 dark:bg-[#131314]/50 rounded-b-xl text-xs space-y-2.5 animate-in fade-in duration-150">
                  {/* 1. HEATMAP SETTINGS */}
                  {layerId === 'heatmap' && onUpdateHeatmap && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-[#e3e3e3]">
                        <span>Ziel-Infrastruktur</span>
                      </div>

                      {/* Mode Pills */}
                      <div className="grid grid-cols-4 gap-1">
                        {(
                          [
                            { id: 'none', label: 'Aus' },
                            { id: 'ubahn', label: 'U-Bahn' },
                            { id: 'sbahn', label: 'S-Bahn' },
                            { id: 'highway', label: 'Autobahn' },
                          ] as const
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => onUpdateHeatmap({ mode: m.id })}
                            className={`py-1 px-1.5 rounded-lg text-[10px] font-semibold text-center transition-colors cursor-pointer ${
                              (heatmapSettings?.mode || 'none') === m.id
                                ? m.id === 'none'
                                  ? 'bg-slate-800 dark:bg-[#3c4043] text-white dark:text-[#e3e3e3] shadow-2xs'
                                  : 'bg-amber-600 text-white shadow-2xs'
                                : 'bg-white dark:bg-[#1e1f20] text-slate-600 dark:text-[#c4c7c5] border border-slate-200 dark:border-[#3c4043] hover:bg-slate-100 dark:hover:bg-[#282a2c]'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>

                      {heatmapSettings && heatmapSettings.mode !== 'none' && (
                        <>
                          {/* Radius Slider */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10px] text-slate-600 dark:text-[#9aa0a6]">
                              <span>Maximaler Fußweg / Puffer-Radius:</span>
                              <span className="font-bold text-amber-700 dark:text-amber-400">
                                {heatmapSettings.radiusKm || 1.5} km
                              </span>
                            </div>
                            <input
                              type="range"
                              min="0.5"
                              max="4.0"
                              step="0.25"
                              value={heatmapSettings.radiusKm || 1.5}
                              onChange={(e) =>
                                onUpdateHeatmap({ radiusKm: parseFloat(e.target.value) })
                              }
                              className="w-full h-1.5 bg-slate-200 dark:bg-[#3c4043] rounded-lg appearance-none cursor-pointer accent-amber-500"
                            />
                          </div>

                          {/* Intensity Slider */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10px] text-slate-600 dark:text-[#9aa0a6]">
                              <span>Heatmap-Deckkraft:</span>
                              <span className="font-bold text-amber-700 dark:text-amber-400">
                                {Math.round((heatmapSettings.intensity ?? 0.65) * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min="0.2"
                              max="1.0"
                              step="0.05"
                              value={heatmapSettings.intensity ?? 0.65}
                              onChange={(e) =>
                                onUpdateHeatmap({ intensity: parseFloat(e.target.value) })
                              }
                              className="w-full h-1.5 bg-slate-200 dark:bg-[#3c4043] rounded-lg appearance-none cursor-pointer accent-amber-500"
                            />
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* APARTMENTS SETTINGS */}
                  {layerId === 'apartments' && (
                    <div className="space-y-2.5">
                      {/* Summary Badges */}
                      <div className="grid grid-cols-2 gap-1.5 p-2 bg-white dark:bg-[#1e1f20] rounded-lg border border-slate-200/80 dark:border-[#3c4043]">
                        <div>
                          <div className="text-[10px] text-slate-500 dark:text-[#9aa0a6]">Wohnungsangebote</div>
                          <div className="text-xs font-bold text-slate-800 dark:text-[#e3e3e3] flex items-baseline gap-1">
                            <span>{apartmentListings.length} gesamt</span>
                            {intersectionFeature && (
                              <span className="text-[10.5px] font-semibold text-rose-600 dark:text-rose-400">
                                ({insideCount} Treffer)
                              </span>
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500 dark:text-[#9aa0a6]">Ø Warmmiete</div>
                          <div className="text-xs font-bold text-slate-800 dark:text-[#e3e3e3]">
                            {avgWarmRent !== null ? `${avgWarmRent} € / Monat` : '—'}
                          </div>
                        </div>
                      </div>

                      {/* Filter: Nur im Treffbereich anzeigen */}
                      {onUpdateApartmentFilter && hasIntersection && (
                        <div className="flex items-center justify-between p-1.5 rounded-lg hover:bg-slate-100/60 dark:hover:bg-[#282a2c]/60 transition-colors">
                          <div className="flex flex-col">
                            <span className="text-[11px] font-medium text-slate-800 dark:text-[#e3e3e3]">
                              Nur im Treffbereich anzeigen
                            </span>
                            <span className="text-[10px] text-slate-500 dark:text-[#9aa0a6]">
                              Blendet Angebote außerhalb des Schnittbereichs aus
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateApartmentFilter({
                                onlyWithinIntersection: !apartmentFilterSettings?.onlyWithinIntersection,
                              })
                            }
                            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                              apartmentFilterSettings?.onlyWithinIntersection
                                ? 'bg-rose-600'
                                : 'bg-slate-300 dark:bg-slate-600'
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                                apartmentFilterSettings?.onlyWithinIntersection
                                  ? 'translate-x-4'
                                  : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      )}

                      {/* Filter: Zimmerzahl */}
                      {onUpdateApartmentFilter && (
                        <div className="space-y-1">
                          <div className="text-[10px] font-semibold text-slate-600 dark:text-[#9aa0a6]">
                            Mindest-Zimmerzahl filtern
                          </div>
                          <div className="grid grid-cols-4 gap-1">
                            {[
                              { id: 0, label: 'Alle' },
                              { id: 2, label: '2+ Zi.' },
                              { id: 3, label: '3+ Zi.' },
                              { id: 4, label: '4+ Zi.' },
                            ].map((item) => {
                              const isSelected = (apartmentFilterSettings?.minRooms || 0) === item.id;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() =>
                                    onUpdateApartmentFilter({
                                      minRooms: item.id === 0 ? undefined : item.id,
                                    })
                                  }
                                  className={`py-1 px-1 text-[10.5px] font-medium rounded-lg border text-center transition-colors cursor-pointer ${
                                    isSelected
                                      ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 font-bold'
                                      : 'bg-white dark:bg-[#1e1f20] border-slate-200 dark:border-[#3c4043] text-slate-600 dark:text-[#9aa0a6] hover:bg-slate-50 dark:hover:bg-[#282a2c]'
                                  }`}
                                >
                                  {item.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Portal Sources Breakdown */}
                      {apartmentListings.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[10px] font-semibold text-slate-600 dark:text-[#9aa0a6]">
                            Quellen der Angebote
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {sourceBreakdown.map(([src, count]) => {
                              const labels: Record<string, string> = {
                                immoscout24: 'ImmoScout24',
                                immowelt: 'Immowelt',
                                'wg-gesucht': 'WG-Gesucht',
                                kleinanzeigen: 'Kleinanzeigen',
                                custom: 'Manuell / CSV',
                              };
                              return (
                                <span
                                  key={src}
                                  className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 dark:bg-[#282a2c] text-slate-700 dark:text-[#c4c7c5] border border-slate-200/80 dark:border-[#3c4043]"
                                >
                                  {labels[src] || src}: <strong>{count}</strong>
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Action: Open Apartment Manager */}
                      {onOpenApartmentManager && (
                        <button
                          type="button"
                          onClick={onOpenApartmentManager}
                          className="w-full mt-1.5 py-1.5 px-2.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Building2 className="w-3.5 h-3.5" />
                          <span>Wohnungs-Manager öffnen (Suche & Import)</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* 2. POI ICONS SETTINGS */}
                  {layerId === 'poi_icons' && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold text-slate-700 dark:text-[#c4c7c5]">
                        Angezeigte Haltestellen- & Knoten-Typen
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdatePoiIcons({ showUbahn: !poiIconSettings.showUbahn })
                          }
                          className={`py-1 px-2 rounded-lg text-[10px] font-bold border transition-all flex items-center justify-center gap-1 cursor-pointer ${
                            poiIconSettings.showUbahn
                              ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-300'
                              : 'bg-white dark:bg-[#1e1f20] border-slate-200 dark:border-[#3c4043] text-slate-400 dark:text-[#9aa0a6]'
                          }`}
                        >
                          <span className="w-2 h-2 rounded-full bg-blue-600" />
                          <span>U-Bahn (U)</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onUpdatePoiIcons({ showSbahn: !poiIconSettings.showSbahn })
                          }
                          className={`py-1 px-2 rounded-lg text-[10px] font-bold border transition-all flex items-center justify-center gap-1 cursor-pointer ${
                            poiIconSettings.showSbahn
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300'
                              : 'bg-white dark:bg-[#1e1f20] border-slate-200 dark:border-[#3c4043] text-slate-400 dark:text-[#9aa0a6]'
                          }`}
                        >
                          <span className="w-2 h-2 rounded-full bg-emerald-600" />
                          <span>S-Bahn (S)</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onUpdatePoiIcons({ showHighway: !poiIconSettings.showHighway })
                          }
                          className={`py-1 px-2 rounded-lg text-[10px] font-bold border transition-all flex items-center justify-center gap-1 cursor-pointer ${
                            poiIconSettings.showHighway
                              ? 'bg-orange-50 dark:bg-orange-950/40 border-orange-300 dark:border-orange-700 text-orange-800 dark:text-orange-300'
                              : 'bg-white dark:bg-[#1e1f20] border-slate-200 dark:border-[#3c4043] text-slate-400 dark:text-[#9aa0a6]'
                          }`}
                        >
                          <span className="w-2 h-2 rounded-full bg-orange-600" />
                          <span>Autobahn (A)</span>
                        </button>
                      </div>

                      {poiIconSettings.showHighway && (
                        <div className="pt-2 pb-1 border-t border-slate-100 dark:border-[#3c4043] space-y-1.5 pl-0.5">
                          <label className="flex items-center gap-2 text-[10px] text-slate-700 dark:text-[#c4c7c5] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={poiIconSettings.showHighwayRamps !== false}
                              onChange={(e) =>
                                onUpdatePoiIcons({
                                  showHighwayRamps: e.target.checked,
                                })
                              }
                              className="rounded text-orange-600 focus:ring-orange-500 cursor-pointer"
                            />
                            <span>Rampen als Straßenlinien</span>
                          </label>

                          <label className="flex items-center gap-2 text-[10px] text-slate-700 dark:text-[#c4c7c5] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={poiIconSettings.showHighwayAreas !== false}
                              onChange={(e) =>
                                onUpdatePoiIcons({
                                  showHighwayAreas: e.target.checked,
                                })
                              }
                              className="rounded text-orange-600 focus:ring-orange-500 cursor-pointer"
                            />
                            <span>Knotenpunkte hervorheben</span>
                          </label>
                        </div>
                      )}

                      <label className="flex items-center gap-2 text-[10px] text-slate-600 dark:text-[#9aa0a6] cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={poiIconSettings.onlyWithinIntersection}
                          onChange={(e) =>
                            onUpdatePoiIcons({
                              onlyWithinIntersection: e.target.checked,
                            })
                          }
                          className="rounded text-sky-600 focus:ring-sky-500 cursor-pointer"
                        />
                        <span>Nur Knoten im oder nahe am Treffbereich anzeigen</span>
                      </label>
                    </div>
                  )}

                  {/* 3. INTERSECTION SETTINGS */}
                  {layerId === 'intersection' && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-[#c4c7c5]">
                        <span>Treffbereichs-Modus</span>
                        {intersectionAreaKm2 !== undefined && (
                          <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                            ca. {intersectionAreaKm2} km²
                          </span>
                        )}
                      </div>

                      {/* Residential Filter Toggle */}
                      <button
                        type="button"
                        onClick={onToggleOnlyResidential}
                        className={`w-full p-2 rounded-xl border text-left transition-all flex items-center justify-between cursor-pointer ${
                          onlyResidential
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 font-semibold ring-1 ring-emerald-300 dark:ring-emerald-700'
                            : 'bg-white dark:bg-[#1e1f20] border-slate-200 dark:border-[#3c4043] text-slate-700 dark:text-[#c4c7c5] hover:bg-slate-50 dark:hover:bg-[#282a2c]'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <Home className="w-4 h-4 text-emerald-600" />
                          <div>
                            <div className="text-[11px] font-bold">Auf Wohnbereiche begrenzen</div>
                            <div className="text-[9px] text-slate-500 dark:text-[#9aa0a6]">
                              Filtert Forste, Seen & reine Industriegebiete aus
                            </div>
                          </div>
                        </div>
                        <span
                          className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${
                            onlyResidential ? 'bg-emerald-200 dark:bg-emerald-900/60 text-emerald-900 dark:text-emerald-200' : 'bg-slate-100 dark:bg-[#282a2c] text-slate-500 dark:text-[#9aa0a6]'
                          }`}
                        >
                          {onlyResidential ? 'Aktiv' : 'Aus'}
                        </span>
                      </button>

                      {/* Only Intersection Toggle */}
                      <button
                        type="button"
                        onClick={onToggleOnlyIntersection}
                        className={`w-full p-2 rounded-xl border text-left transition-all flex items-center justify-between cursor-pointer ${
                          showOnlyIntersection
                            ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-700 text-blue-900 dark:text-blue-200 font-semibold ring-1 ring-blue-300 dark:ring-blue-700'
                            : 'bg-white dark:bg-[#1e1f20] border-slate-200 dark:border-[#3c4043] text-slate-700 dark:text-[#c4c7c5] hover:bg-slate-50 dark:hover:bg-[#282a2c]'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <Focus className="w-4 h-4 text-blue-600" />
                          <div>
                            <div className="text-[11px] font-bold">Fokus: Nur Treffbereich</div>
                            <div className="text-[9px] text-slate-500 dark:text-[#9aa0a6]">
                              Blendet Einzel-Isochronen vorübergehend aus
                            </div>
                          </div>
                        </div>
                        <span
                          className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${
                            showOnlyIntersection ? 'bg-blue-200 dark:bg-blue-900/60 text-blue-900 dark:text-blue-200' : 'bg-slate-100 dark:bg-[#282a2c] text-slate-500 dark:text-[#9aa0a6]'
                          }`}
                        >
                          {showOnlyIntersection ? 'Aktiv' : 'Aus'}
                        </span>
                      </button>
                    </div>
                  )}

                  {/* 4. RENTAL SETTINGS */}
                  {layerId === 'rental' && onUpdateRentalOverlay && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-[#c4c7c5]">
                        <span>Mietspiegel München (Open Data)</span>
                        <span className="text-[10px] text-purple-700 dark:text-purple-400 font-bold">
                          Ø {Math.round((rentalSettings?.opacity ?? 0.35) * 100)}% Deckkraft
                        </span>
                      </div>

                      <input
                        type="range"
                        min="0.15"
                        max="0.75"
                        step="0.05"
                        value={rentalSettings?.opacity ?? 0.35}
                        onChange={(e) =>
                          onUpdateRentalOverlay({ opacity: parseFloat(e.target.value) })
                        }
                        className="w-full h-1.5 bg-slate-200 dark:bg-[#3c4043] rounded-lg appearance-none cursor-pointer accent-purple-600"
                      />

                      <div className="p-2 bg-white dark:bg-[#1e1f20] rounded-lg border border-slate-200 dark:border-[#3c4043] text-[10px] text-slate-600 dark:text-[#9aa0a6] flex items-center justify-between">
                        <span>Datensatz:</span>
                        <span className="font-semibold text-slate-800 dark:text-[#e3e3e3]">25 Münchner Stadtbezirke</span>
                      </div>
                    </div>
                  )}

                  {/* 5. ISOCHRONES (INDIVIDUAL) */}
                  {layerId === 'isochrones' && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-700 dark:text-[#c4c7c5] mb-1">
                        Sichtbarkeit je Person ({profiles.length})
                      </div>
                      <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                        {profiles.map((p) => (
                          <div
                            key={p.id}
                            onClick={() => onToggleProfileVisibility?.(p.id)}
                            className="flex items-center justify-between p-1.5 bg-white dark:bg-[#1e1f20] rounded-lg border border-slate-200 dark:border-[#3c4043] hover:bg-slate-50 dark:hover:bg-[#282a2c] cursor-pointer"
                          >
                            <div className="flex items-center gap-2 truncate">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: p.color }}
                              />
                              <span className="font-medium text-slate-800 dark:text-[#e3e3e3] truncate">
                                {p.name}
                              </span>
                            </div>
                            <span className="text-[9px] text-slate-500 dark:text-[#9aa0a6] shrink-0 font-medium">
                              {p.travelTimeMinutes} Min
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 6. PERSONS PINS */}
                  {layerId === 'persons' && (
                    <div className="p-2 bg-white dark:bg-[#1e1f20] rounded-lg border border-slate-200 dark:border-[#3c4043] text-[10px] text-slate-600 dark:text-[#9aa0a6] space-y-1">
                      <p className="font-medium text-slate-800 dark:text-[#e3e3e3]">
                        Interaktive Standort-Pins
                      </p>
                      <p className="text-slate-500 dark:text-[#9aa0a6]">
                        Jeder Pin kann per Drag & Drop verschoben werden, um sofort eine neue Isochrone zu berechnen.
                      </p>
                    </div>
                  )}

                  {/* 7. INSPECTION PIN */}
                  {layerId === 'inspection' && (
                    <div className="p-2 bg-white dark:bg-[#1e1f20] rounded-lg border border-slate-200 dark:border-[#3c4043] text-[10px] text-slate-600 dark:text-[#9aa0a6] space-y-1">
                      <p className="font-medium text-slate-800 dark:text-[#e3e3e3]">
                        Standort-Inspektor
                      </p>
                      <p className="text-slate-500 dark:text-[#9aa0a6]">
                        Klicke an eine beliebige Stelle auf der Karte, um die exakten Fahrzeiten aller Personen und die Kaltmiete dort anzuzeigen.
                      </p>
                    </div>
                  )}

                  {/* 8. BASEMAP SETTINGS */}
                  {layerId === 'basemap' && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-[#c4c7c5]">
                        <span>Anbieter (Hintergrundkarte)</span>
                        <span className="text-[9px] text-slate-400 dark:text-[#9aa0a6] font-normal">
                          {activePlatform === 'google' ? 'Maps JS API' : 'OpenStreetMap'}
                        </span>
                      </div>

                      {/* 4-way Provider Tabs */}
                      <div className="grid grid-cols-4 gap-1 bg-slate-200/70 dark:bg-[#131314] p-1 rounded-xl">
                        <button
                          type="button"
                          onClick={() => onSelectPlatform('osm')}
                          className={`py-1.5 px-1 rounded-lg text-[10px] font-bold text-center transition-all cursor-pointer flex items-center justify-center gap-1 ${
                            activePlatform === 'osm'
                              ? 'bg-white dark:bg-[#282a2c] text-blue-900 dark:text-blue-300 shadow-2xs'
                              : 'text-slate-600 dark:text-[#9aa0a6] hover:text-slate-900 dark:hover:text-[#e3e3e3]'
                          }`}
                        >
                          <Globe className="w-3 h-3 shrink-0 text-blue-600" />
                          <span className="truncate">OSM</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onSelectPlatform('memomaps')}
                          className={`py-1.5 px-1 rounded-lg text-[10px] font-bold text-center transition-all cursor-pointer flex items-center justify-center gap-1 ${
                            activePlatform === 'memomaps' || activePlatform === 'opnv'
                              ? 'bg-white dark:bg-[#282a2c] text-emerald-900 dark:text-emerald-300 shadow-2xs'
                              : 'text-slate-600 dark:text-[#9aa0a6] hover:text-slate-900 dark:hover:text-[#e3e3e3]'
                          }`}
                        >
                          <Train className="w-3 h-3 shrink-0 text-emerald-600" />
                          <span className="truncate">MemoMaps</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onSelectPlatform('carto')}
                          className={`py-1.5 px-1 rounded-lg text-[10px] font-bold text-center transition-all cursor-pointer flex items-center justify-center gap-1 ${
                            activePlatform === 'carto'
                              ? 'bg-white dark:bg-[#282a2c] text-purple-900 dark:text-purple-300 shadow-2xs'
                              : 'text-slate-600 dark:text-[#9aa0a6] hover:text-slate-900 dark:hover:text-[#e3e3e3]'
                          }`}
                        >
                          <Palette className="w-3 h-3 shrink-0 text-purple-600" />
                          <span className="truncate">CARTO</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onSelectPlatform('google')}
                          className={`py-1.5 px-1 rounded-lg text-[10px] font-bold text-center transition-all cursor-pointer flex items-center justify-center gap-1 ${
                            activePlatform === 'google'
                              ? 'bg-white dark:bg-[#282a2c] text-blue-900 dark:text-blue-300 shadow-2xs'
                              : 'text-slate-600 dark:text-[#9aa0a6] hover:text-slate-900 dark:hover:text-[#e3e3e3]'
                          }`}
                        >
                          <MapIcon className="w-3 h-3 shrink-0 text-amber-600" />
                          <span className="truncate">Google</span>
                        </button>
                      </div>

                      {/* Map Variant Selection tailored to activePlatform */}
                      <div className="space-y-1.5 pt-0.5">
                        <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-[#9aa0a6] font-medium">
                          <span>
                            Optionen für{' '}
                            <strong>
                              {activePlatform === 'google'
                                ? 'Google Maps'
                                : activePlatform === 'carto'
                                ? 'CARTO'
                                : activePlatform === 'memomaps' || activePlatform === 'opnv'
                                ? 'MemoMaps (ÖPNV)'
                                : 'OpenStreetMap'}
                            </strong>
                          </span>
                          {activePlatform !== 'google' && (
                            <span className="text-[9px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-semibold px-1.5 py-0.2 rounded border border-emerald-200/60 dark:border-emerald-800">
                              Ohne API-Key
                            </span>
                          )}
                        </div>

                        <div className={`grid ${activePlatform === 'memomaps' || activePlatform === 'opnv' ? 'grid-cols-1' : 'grid-cols-2'} gap-1`}>
                          {(activePlatform === 'google'
                            ? GOOGLE_VARIANTS
                            : activePlatform === 'carto'
                            ? CARTO_VARIANTS
                            : activePlatform === 'memomaps' || activePlatform === 'opnv'
                            ? MEMOMAPS_VARIANTS
                            : OSM_VARIANTS
                          ).map((v) => {
                            const VIcon = v.icon;
                            const isSel = activeVariant === v.id;
                            return (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() => onSelectVariant(v.id)}
                                title={v.subLabel}
                                className={`p-1.5 rounded-lg border text-left transition-all cursor-pointer flex items-center gap-1.5 ${
                                  isSel
                                    ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-400 dark:border-blue-600 text-blue-900 dark:text-blue-200 font-bold ring-1 ring-blue-300 dark:ring-blue-800'
                                    : 'bg-white dark:bg-[#1e1f20] border-slate-200 dark:border-[#3c4043] text-slate-700 dark:text-[#c4c7c5] hover:bg-slate-50 dark:hover:bg-[#282a2c]'
                                }`}
                              >
                                <VIcon className="w-3 h-3 shrink-0 text-slate-600 dark:text-[#9aa0a6]" />
                                <span className="text-[10px] truncate">{v.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* OpenRailwayMap Overlay Toggle */}
                      {onToggleRailwayOverlay && (
                        <div className="pt-1.5 border-t border-slate-100 dark:border-[#3c4043]">
                          <button
                            type="button"
                            onClick={onToggleRailwayOverlay}
                            className={`w-full p-2 rounded-xl border text-left transition-all flex items-center justify-between cursor-pointer ${
                              showRailwayOverlay
                                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-200 ring-1 ring-amber-300 dark:ring-amber-700'
                                : 'bg-white dark:bg-[#1e1f20] border-slate-200 dark:border-[#3c4043] text-slate-700 dark:text-[#c4c7c5] hover:bg-slate-50 dark:hover:bg-[#282a2c]'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <Train className="w-4 h-4 text-amber-600 shrink-0" />
                              <div>
                                <div className="text-[11px] font-bold flex items-center gap-1.5">
                                  <span>Schienennetz-Overlay</span>
                                  <span className="text-[9px] font-normal text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-900/60 px-1 py-0.2 rounded">
                                    OpenRailwayMap
                                  </span>
                                </div>
                                <div className="text-[9px] text-slate-500 dark:text-[#9aa0a6]">
                                  Gleise, S-/U-Bahn & Tram über jede Basemap legen
                                </div>
                              </div>
                            </div>
                            <span
                              className={`text-[9px] px-1.5 py-0.5 rounded font-bold shrink-0 ${
                                showRailwayOverlay
                                  ? 'bg-amber-200 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200'
                                  : 'bg-slate-100 dark:bg-[#282a2c] text-slate-500 dark:text-[#9aa0a6]'
                              }`}
                            >
                              {showRailwayOverlay ? 'Aktiv' : 'Aus'}
                            </span>
                          </button>
                        </div>
                      )}

                      {activePlatform === 'google' && !hasGoogleMapsKey && onOpenApiKeySettings && (
                        <div className="pt-1 flex items-center justify-between text-[10px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 p-1.5 rounded border border-amber-200 dark:border-amber-800">
                          <span>Google Key fehlt</span>
                          <button
                            type="button"
                            onClick={onOpenApiKeySettings}
                            className="underline font-bold text-amber-900 dark:text-amber-200 cursor-pointer"
                          >
                            Eintragen
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Footer info bar */}
      <div className="px-3.5 py-2 border-t border-slate-200/80 dark:border-[#3c4043] bg-white/90 dark:bg-[#1e1f20]/90 text-[10px] text-slate-500 dark:text-[#9aa0a6] flex items-center justify-between shrink-0">
        <span>Karten-Schichten frei sortierbar</span>
        {onOpenApiKeySettings && (
          <button
            type="button"
            onClick={onOpenApiKeySettings}
            className="text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 font-medium cursor-pointer"
          >
            Einstellungen
          </button>
        )}
      </div>
    </div>
  </>
  );
});
