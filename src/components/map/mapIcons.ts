import L from 'leaflet';
import { PersonProfile } from '../../types';

const personPinIconCache = new Map<string, L.DivIcon>();
const MAX_PERSON_ICON_CACHE = 100;
const inspectionPinIconCache: { true?: L.DivIcon; false?: L.DivIcon } = {};
const priorityTargetIconCache: Partial<Record<'ubahn' | 'sbahn' | 'highway', L.DivIcon>> = {};
const apartmentIconCache = new Map<string, L.DivIcon>();
const MAX_APARTMENT_ICON_CACHE = 500;

/**
 * Creates a draggable vector teardrop pin for a person profile
 */
export function createPersonPinIcon(name: string, color: string): L.DivIcon {
  const cacheKey = `${name}\0${color}`;
  const cached = personPinIconCache.get(cacheKey);
  if (cached) return cached;

  const initial = (name.trim().charAt(0) || 'P').toUpperCase();
  const markerHtml = `
    <div style="cursor: grab; display: inline-block; filter: drop-shadow(0 3px 6px rgba(15,23,42,0.34)); transition: transform 0.15s ease;" title="${name} (Verschieben um Standort zu ändern)">
      <svg width="32" height="40" viewBox="0 0 32 40" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M16 39C14 34 3 24 3 15C3 7.82 8.82 2 16 2C23.18 2 29 7.82 29 15C29 24 18 34 16 39Z" fill="${color}" stroke="#FFFFFF" stroke-width="2" stroke-linejoin="round"/>
        <circle cx="16" cy="14.5" r="8.2" fill="#FFFFFF" />
        <text x="16" y="18.2" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="10.5" font-weight="800" fill="${color}" text-anchor="middle">${initial}</text>
      </svg>
    </div>
  `;

  const icon = L.divIcon({
    className: 'custom-person-pin',
    html: markerHtml,
    iconSize: [32, 40],
    iconAnchor: [16, 40],
    popupAnchor: [0, -38],
  });

  if (personPinIconCache.size >= MAX_PERSON_ICON_CACHE) {
    personPinIconCache.clear();
  }
  personPinIconCache.set(cacheKey, icon);
  return icon;
}

/**
 * Creates an inspection point pin icon (vector teardrop pin with green checkmark or red alert)
 */
export function createInspectionPinIcon(allWithinLimit: boolean): L.DivIcon {
  const cached = allWithinLimit ? inspectionPinIconCache.true : inspectionPinIconCache.false;
  if (cached) return cached;

  const pinBg = allWithinLimit ? '#16803c' : '#dc2626';
  const iconMarkup = allWithinLimit
    ? `<path d="M12 14.5L14.8 17.5L20 11.5" stroke="#16803c" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`
    : `<path d="M16 10.2V14.8M16 17.8V18.4" stroke="#dc2626" stroke-width="2.5" stroke-linecap="round" fill="none"/>`;

  const pinIconHtml = `
    <div style="filter: drop-shadow(0 3px 6px rgba(15,23,42,0.36)); display: inline-block; transition: transform 0.15s ease;">
      <svg width="32" height="40" viewBox="0 0 32 40" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M16 39C14 34 3 24 3 15C3 7.82 8.82 2 16 2C23.18 2 29 7.82 29 15C29 24 18 34 16 39Z" fill="${pinBg}" stroke="#FFFFFF" stroke-width="2" stroke-linejoin="round"/>
        <circle cx="16" cy="14.5" r="8.2" fill="#FFFFFF"/>
        ${iconMarkup}
      </svg>
    </div>
  `;

  const icon = L.divIcon({
    className: 'custom-inspection-pin',
    html: pinIconHtml,
    iconSize: [32, 40],
    iconAnchor: [16, 40],
    popupAnchor: [0, -38],
  });

  if (allWithinLimit) {
    inspectionPinIconCache.true = icon;
  } else {
    inspectionPinIconCache.false = icon;
  }
  return icon;
}

/**
 * Creates a circular station/junction badge for priority heatmap points
 */
export function createPriorityTargetIcon(type: 'ubahn' | 'sbahn' | 'highway'): L.DivIcon {
  const cached = priorityTargetIconCache[type];
  if (cached) return cached;

  const bg =
    type === 'ubahn' ? '#1a73e8' : type === 'sbahn' ? '#1e8e3e' : '#e37400';
  const letter = type === 'ubahn' ? 'U' : type === 'sbahn' ? 'S' : 'A';

  const markerHtml = `
    <div style="
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: ${bg};
      border: 1.8px solid #ffffff;
      box-shadow: 0 2px 5px rgba(0,0,0,0.28);
      display: flex;
      align-items: center;
      justify-content: center;
      color: white;
      font-size: 10.5px;
      font-weight: 700;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    ">
      ${letter}
    </div>
  `;

  const icon = L.divIcon({
    html: markerHtml,
    className: 'priority-target-marker',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    popupAnchor: [0, -11],
  });
  priorityTargetIconCache[type] = icon;
  return icon;
}

/**
 * Builds HTML markup for the person marker popup
 */
export function createPersonPopupHtml(profile: PersonProfile): string {
  const modeLabel =
    profile.mode === 'transit'
      ? 'ÖPNV'
      : profile.mode === 'driving'
      ? 'Auto'
      : profile.mode === 'cycling'
      ? 'Fahrrad'
      : 'Zu Fuß';

  return `
    <div class="min-w-[180px] text-slate-800 dark:text-[#e3e3e3] p-0.5">
      <div class="flex items-center gap-1.5 pr-6 mb-0.5">
        <span class="inline-block w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-black/10 dark:ring-white/20" style="background-color: ${profile.color};"></span>
        <span class="font-semibold text-sm text-slate-900 dark:text-[#f1f3f4] truncate">${profile.name}</span>
      </div>
      <div class="text-[11px] text-slate-600 dark:text-[#b0b5ba] mb-1.5 leading-snug">
        ${profile.address || 'Gewählter Standort'}
      </div>
      <div class="flex gap-1.5 items-center text-[11px] font-medium text-slate-700 dark:text-[#c4c7c5]">
        <span>Max. ${profile.travelTimeMinutes} Min</span>
        <span>•</span>
        <span>${modeLabel}</span>
      </div>
      <div class="text-[10px] text-slate-500 dark:text-[#9aa0a6] mt-2 border-t border-slate-100 dark:border-[#3c4043] pt-1.5">
        Pin verschieben, um Standort anzupassen
      </div>
    </div>
  `;
}

/**
 * Creates an elegant price badge pin icon for an apartment listing on the map
 */
export function createApartmentMarkerIcon(
  price: number,
  isSelected = false,
  isDark = false
): L.DivIcon {
  const formattedPrice = price >= 1000 ? `${(price / 1000).toFixed(price % 1000 === 0 ? 0 : 1)}k €` : `${price} €`;
  const cacheKey = `${formattedPrice}|${isSelected ? 1 : 0}|${isDark ? 1 : 0}`;
  const cached = apartmentIconCache.get(cacheKey);
  if (cached) return cached;

  const bg = isSelected
    ? '#0284c7'
    : (isDark ? '#f43f5e' : '#e11d48');
  const textColor = '#ffffff';
  const boxShadow = isSelected
    ? (isDark
        ? '0 0 0 4px rgba(56, 189, 248, 0.45), 0 6px 18px rgba(0, 0, 0, 0.55)'
        : '0 0 0 4px rgba(2, 132, 199, 0.35), 0 6px 16px rgba(2, 132, 199, 0.3), 0 2px 6px rgba(0, 0, 0, 0.25)')
    : '0 3px 8px rgba(0, 0, 0, 0.32)';

  const markerHtml = `
    <div style="
      display: inline-flex;
      align-items: center;
      gap: 3.5px;
      padding: 3px 7px;
      background: ${bg};
      color: ${textColor};
      border: ${isSelected ? '2px' : '1.8px'} solid #ffffff;
      border-radius: 12px;
      box-shadow: ${boxShadow};
      font-size: 10.5px;
      font-weight: 800;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      white-space: nowrap;
      cursor: pointer;
      transform: ${isSelected ? 'scale(1.18)' : 'scale(1)'};
      transition: transform 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
    ">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
        <polyline points="9 22 9 12 15 12 15 22"/>
      </svg>
      <span>${formattedPrice}</span>
    </div>
  `;

  const icon = L.divIcon({
    html: markerHtml,
    className: 'apartment-price-marker',
    iconSize: [60, 24],
    iconAnchor: [30, 12],
    popupAnchor: [0, -14],
  });

  if (apartmentIconCache.size >= MAX_APARTMENT_ICON_CACHE) {
    apartmentIconCache.clear();
  }
  apartmentIconCache.set(cacheKey, icon);
  return icon;
}

