import { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  GraduationCap,
  Layers,
  LocateFixed,
  Maximize,
  Minimize,
  Minus,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import {
  AVAILABILITY_LEVELS,
  CARTO_DARK_RASTER_BASEMAP_URL,
  CARTO_KEY_MISSING,
  CARTO_RASTER_BASEMAP_URL,
  DORSU_ADDRESS,
  DORSU_CENTER,
  DORSU_LABEL,
  boundsEqual,
  formatPeso,
  hasValidCoordinates,
  isInsideBounds,
} from '../lib/map';
import { THEME_CHANGE_EVENT, cssVar, getCurrentTheme } from '../lib/theme';

function prefersDarkMode() {
  return getCurrentTheme() === 'dark';
}

const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const CARTO_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';

if (CARTO_KEY_MISSING) {
  console.warn('[StayFinder] VITE_CARTO_API_KEY is not set. The CARTO basemap needs it — add it to .env.local (see .env.example) and restart the dev server, or to Vercel env vars for production. Falling back to OpenStreetMap tiles meanwhile.');
}

// The standard basemap follows the app theme (data-theme on <html>, set by
// the theme toggle / OS preference): CARTO dark raster in dark mode so the
// map does not glare, voyager raster in light mode. With no CARTO key,
// fall back to keyless OSM tiles; an on-map diagnostic explains what to set.
function standardLayer() {
  if (CARTO_KEY_MISSING) {
    return { label: 'Standard', url: OSM_TILE_URL, attribution: OSM_ATTRIBUTION };
  }
  return prefersDarkMode()
    ? { label: 'Dark', url: CARTO_DARK_RASTER_BASEMAP_URL, attribution: CARTO_ATTRIBUTION }
    : { label: 'Standard', url: CARTO_RASTER_BASEMAP_URL, attribution: CARTO_ATTRIBUTION };
}

const TILE_LAYERS = {
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics',
  },
};

function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function moveMap(map, latlng, zoom) {
  if (!map) return;
  if (prefersReducedMotion()) map.setView(latlng, zoom);
  else map.flyTo(latlng, zoom, { duration: 0.8 });
}

function availabilityLevelOf(property) {
  if (AVAILABILITY_LEVELS[property.availabilityLevel]) return property.availabilityLevel;
  if (property.availabilityStatus === 'available') return 'available';
  if (property.availabilityStatus === 'unavailable') return 'full';
  return 'unavailable';
}

const HOUSE_SVG = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 21v-6h6v6"/></svg>';

function availabilityMarkerIcon(property, { selected = false, hovered = false, entrant = false } = {}) {
  const level = availabilityLevelOf(property);
  const size = selected ? 44 : hovered ? 38 : 34;
  const classes = [
    'sf-avail-pin',
    `level-${level}`,
    hovered ? 'is-hovered' : '',
    selected ? 'is-selected' : '',
    entrant ? 'sf-marker-entrant' : '',
  ].filter(Boolean).join(' ');
  return L.divIcon({
    className: 'sf-avail-pin-wrap',
    html: `<span class="${classes}">${HOUSE_SVG}</span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function createTooltip(property) {
  const box = document.createElement('div');
  box.className = 'sf-marker-tooltip';
  const name = document.createElement('strong');
  name.textContent = property.house_name || 'Boarding house';
  const detail = document.createElement('span');
  const levelLabel = AVAILABILITY_LEVELS[availabilityLevelOf(property)].label;
  const parts = [levelLabel];
  if (property.availableUnits > 0) parts.push(`${property.availableUnits} available`);
  if (property.lowestPrice) parts.push(`${formatPeso(property.lowestPrice)}/mo`);
  detail.textContent = parts.join(' · ');
  box.append(name, detail);
  return box;
}

function createCampusPopup(onRecenter) {
  const box = document.createElement('div');
  box.className = 'sf-campus-popup';
  const title = document.createElement('strong');
  title.textContent = DORSU_LABEL;
  const address = document.createElement('p');
  address.textContent = DORSU_ADDRESS;
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Recenter on campus';
  button.addEventListener('click', onRecenter);
  box.append(title, address, button);
  return box;
}

export default function InteractivePropertyMap({
  properties = [],
  selectedId = null,
  hoveredId = null,
  focusRequest = null,
  radiusKm = 0,
  appliedArea = null,
  initialView = null,
  onSelect,
  onHover,
  onViewChange,
  onSearchArea,
}) {
  const frameRef = useRef(null);
  const mapElementRef = useRef(null);
  const mapRef = useRef(null);
  const clusterRef = useRef(null);
  const markersRef = useRef(new Map());
  const propertyByIdRef = useRef(new Map());
  const baseLayerRef = useRef(null);
  const radiusCircleRef = useRef(null);
  const userMarkerRef = useRef(null);
  const builtSignatureRef = useRef(null);
  const knownIdsRef = useRef(new Set());
  const selectedRef = useRef(selectedId);
  const hoveredRef = useRef(hoveredId);
  const appliedAreaRef = useRef(appliedArea);
  const propertiesRef = useRef(properties);
  const onSelectRef = useRef(onSelect);
  const onHoverRef = useRef(onHover);
  const onViewChangeRef = useRef(onViewChange);
  const viewTimerRef = useRef(null);
  const prevSelectionRef = useRef({ selected: null, hovered: null });

  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  const [layerName, setLayerName] = useState('standard');
  const [tileError, setTileError] = useState(false);
  const [pendingArea, setPendingArea] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [themeTick, setThemeTick] = useState(0);
  const layerNameRef = useRef(layerName);

  layerNameRef.current = layerName;

  // Re-resolve theme-dependent layers (standard basemap, radius circle)
  // whenever the app theme toggles. Pin/cluster colors follow the CSS
  // --map-* tokens automatically.
  useEffect(() => {
    const onTheme = () => setThemeTick((t) => t + 1);
    window.addEventListener(THEME_CHANGE_EVENT, onTheme);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, onTheme);
  }, []);

  useEffect(() => {
    if (themeTick === 0) return;
    const map = mapRef.current;
    if (!map || !baseLayerRef.current || layerNameRef.current !== 'standard') return;
    map.removeLayer(baseLayerRef.current);
    const std = standardLayer();
    const layer = L.tileLayer(std.url, { attribution: std.attribution, maxZoom: 19 });
    layer.on('tileerror', () => setTileError(true));
    layer.on('tileload', () => setTileError(false));
    layer.addTo(map);
    baseLayerRef.current = layer;
    setTileError(false);
  }, [themeTick]);

  // Keep callback/prop mirrors current for Leaflet event handlers that are
  // bound once inside effects (avoids stale closures without rebinding).
  selectedRef.current = selectedId;
  hoveredRef.current = hoveredId;
  appliedAreaRef.current = appliedArea;
  propertiesRef.current = properties;
  onSelectRef.current = onSelect;
  onHoverRef.current = onHover;
  onViewChangeRef.current = onViewChange;

  useEffect(() => {
    propertyByIdRef.current = new Map(properties.map((p) => [p.id, p]));
  }, [properties]);

  useEffect(() => {
    if (!mapElementRef.current || mapRef.current) return undefined;

    const startView = initialView
      && Number.isFinite(Number(initialView.lat)) && Number.isFinite(Number(initialView.lng))
      ? {
        center: [Number(initialView.lat), Number(initialView.lng)],
        zoom: Math.min(18, Math.max(11, Number(initialView.zoom) || 14)),
      }
      : { center: DORSU_CENTER, zoom: 14 };

    const map = L.map(mapElementRef.current, {
      center: startView.center,
      zoom: startView.zoom,
      scrollWheelZoom: false,
      zoomControl: false,
      minZoom: 11,
      maxZoom: 19,
      worldCopyJump: true,
    });

    const std = standardLayer();
    const base = L.tileLayer(std.url, {
      attribution: std.attribution,
      maxZoom: 19,
    });
    base.on('tileerror', () => setTileError(true));
    base.on('tileload', () => setTileError(false));
    base.addTo(map);
    baseLayerRef.current = base;

    const cluster = L.markerClusterGroup({
      chunkedLoading: true,
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
      zoomToBoundsOnClick: true,
      maxClusterRadius: 56,
      iconCreateFunction(clusterGroup) {
        const count = clusterGroup.getChildCount();
        return L.divIcon({
          className: 'sf-cluster-wrap',
          html: `<span class="sf-cluster-marker" aria-label="${count} boarding houses">${count}</span>`,
          iconSize: [42, 42],
          iconAnchor: [21, 21],
        });
      },
    });
    cluster.addTo(map);
    clusterRef.current = cluster;

    const campusMarker = L.marker(DORSU_CENTER, {
      icon: L.divIcon({
        className: 'sf-campus-marker-wrap',
        html: '<span class="sf-campus-marker">DOrSU</span>',
        iconSize: [66, 30],
        iconAnchor: [33, 15],
      }),
      keyboard: false,
      zIndexOffset: 1000,
    }).addTo(map);
    campusMarker.bindPopup(() => createCampusPopup(() => {
      moveMap(map, DORSU_CENTER, 15);
      map.closePopup();
    }));

    const handleMoveEnd = (event) => {
      const center = map.getCenter();
      const view = {
        lat: Number(center.lat.toFixed(6)),
        lng: Number(center.lng.toFixed(6)),
        zoom: map.getZoom(),
      };
      window.clearTimeout(viewTimerRef.current);
      viewTimerRef.current = window.setTimeout(() => onViewChangeRef.current?.(view), 400);

      // Only genuine user pans/zooms (DOM events) offer "Search this area";
      // programmatic fly-to/fit moves must not nag the user.
      if (event?.originalEvent) {
        const bounds = map.getBounds();
        const area = {
          north: Number(bounds.getNorth().toFixed(6)),
          south: Number(bounds.getSouth().toFixed(6)),
          east: Number(bounds.getEast().toFixed(6)),
          west: Number(bounds.getWest().toFixed(6)),
        };
        if (!boundsEqual(area, appliedAreaRef.current)) setPendingArea(area);
      }
    };
    map.on('moveend', handleMoveEnd);

    const handleFullscreen = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      window.setTimeout(() => map.invalidateSize(), 120);
    };
    document.addEventListener('fullscreenchange', handleFullscreen);

    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 150);
    mapRef.current = map;

    return () => {
      window.clearTimeout(resizeTimer);
      window.clearTimeout(viewTimerRef.current);
      document.removeEventListener('fullscreenchange', handleFullscreen);
      map.off('moveend', handleMoveEnd);
      map.remove();
      mapRef.current = null;
      clusterRef.current = null;
      baseLayerRef.current = null;
      radiusCircleRef.current = null;
      userMarkerRef.current = null;
      markersRef.current.clear();
      builtSignatureRef.current = null;
      knownIdsRef.current = new Set();
    };
    // Initialized once from initialView; later URL changes are handled by the
    // parent through focus/filter effects, not by re-creating the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Rebuild price-tag markers when the visible property set changes.
  useEffect(() => {
    const map = mapRef.current;
    const cluster = clusterRef.current;
    if (!map || !cluster) return;

    const mappable = properties.filter(hasValidCoordinates);
    const signature = mappable
      .map((p) => `${p.id}:${p.latitude},${p.longitude}:${p.lowestPrice}:${p.availabilityLevel}:${p.availableUnits}`)
      .join('|');
    if (signature === builtSignatureRef.current) return;

    const firstBuild = builtSignatureRef.current === null;
    const entrantIds = new Set(mappable.map((p) => p.id).filter((id) => !knownIdsRef.current.has(id)));

    cluster.clearLayers();
    markersRef.current.clear();

    mappable.forEach((property) => {
      const marker = L.marker([Number(property.latitude), Number(property.longitude)], {
        icon: availabilityMarkerIcon(property, {
          selected: property.id === selectedRef.current,
          hovered: property.id === hoveredRef.current,
          entrant: entrantIds.has(property.id),
        }),
        keyboard: true,
        title: property.house_name || 'Boarding house',
        riseOnHover: true,
      });

      marker.bindTooltip(createTooltip(property), {
        direction: 'top',
        offset: [0, -36],
        opacity: 1,
        className: 'sf-marker-tooltip-wrap',
      });

      marker.on('click', () => onSelectRef.current?.(property.id));
      marker.on('mouseover', () => onHoverRef.current?.(property.id));
      marker.on('mouseout', () => onHoverRef.current?.(null));
      marker.on('add', () => {
        const el = marker.getElement();
        if (!el || el.dataset.sfBound) return;
        el.dataset.sfBound = '1';
        el.setAttribute('role', 'button');
        el.setAttribute('aria-label', `${property.house_name || 'Boarding house'}, ${AVAILABILITY_LEVELS[availabilityLevelOf(property)].label}. Press Enter to preview.`);
        el.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onSelectRef.current?.(property.id);
          }
        });
        el.addEventListener('focus', () => onHoverRef.current?.(property.id));
        el.addEventListener('blur', () => onHoverRef.current?.(null));
      });

      cluster.addLayer(marker);
      markersRef.current.set(property.id, marker);
    });

    builtSignatureRef.current = signature;
    knownIdsRef.current = new Set(mappable.map((p) => p.id));

    if (mappable.length && !appliedAreaRef.current) {
      const bounds = L.latLngBounds(mappable.map((p) => [Number(p.latitude), Number(p.longitude)]));
      if (firstBuild && initialView) return; // restored URL view wins
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 16 });
      window.setTimeout(() => map.invalidateSize(), 80);
    }
  }, [properties, initialView]);

  // Restyle only the markers whose hover/selection state flipped.
  useEffect(() => {
    const prev = prevSelectionRef.current;
    const changed = new Set([prev.selected, selectedId, prev.hovered, hoveredId].filter(Boolean));
    changed.forEach((id) => {
      const marker = markersRef.current.get(id);
      const property = propertyByIdRef.current.get(id);
      if (!marker || !property) return;
      marker.setIcon(availabilityMarkerIcon(property, {
        selected: id === selectedId,
        hovered: id === hoveredId,
      }));
      marker.setZIndexOffset(id === selectedId ? 1000 : 0);
    });
    prevSelectionRef.current = { selected: selectedId, hovered: hoveredId };
  }, [selectedId, hoveredId]);

  // Fly to a property chosen from the list, a card, or a shared URL.
  useEffect(() => {
    if (!focusRequest?.id) return;
    const map = mapRef.current;
    const cluster = clusterRef.current;
    const property = propertyByIdRef.current.get(focusRequest.id);
    const marker = markersRef.current.get(focusRequest.id);
    if (!map || !property || !hasValidCoordinates(property)) return;

    const point = [Number(property.latitude), Number(property.longitude)];
    const go = () => moveMap(map, point, Math.max(map.getZoom(), 15));
    if (cluster?.zoomToShowLayer && marker) {
      try {
        cluster.zoomToShowLayer(marker, go);
        return;
      } catch {
        go();
        return;
      }
    }
    go();
  }, [focusRequest]);

  // Radius-from-campus circle.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (radiusCircleRef.current) {
      map.removeLayer(radiusCircleRef.current);
      radiusCircleRef.current = null;
    }
    if (radiusKm > 0) {
      const ring = cssVar('--brand-green', prefersDarkMode() ? '#63BD85' : '#14532D');
      radiusCircleRef.current = L.circle(DORSU_CENTER, {
        radius: radiusKm * 1000,
        color: ring,
        weight: 2,
        fillColor: ring,
        fillOpacity: 0.08,
      }).addTo(map);
    }
  }, [radiusKm, themeTick]);

  function switchLayer() {
    const map = mapRef.current;
    if (!map || !baseLayerRef.current) return;
    const next = layerName === 'standard' ? 'satellite' : 'standard';
    const def = next === 'standard' ? standardLayer() : TILE_LAYERS[next];
    map.removeLayer(baseLayerRef.current);
    const layer = L.tileLayer(def.url, {
      attribution: def.attribution,
      maxZoom: 19,
    });
    layer.on('tileerror', () => setTileError(true));
    layer.on('tileload', () => setTileError(false));
    layer.addTo(map);
    baseLayerRef.current = layer;
    setLayerName(next);
    setTileError(false);
  }

  function fitMarkers() {
    const map = mapRef.current;
    if (!map) return;
    const points = propertiesRef.current
      .filter(hasValidCoordinates)
      .map((p) => [Number(p.latitude), Number(p.longitude)]);
    if (!points.length) {
      moveMap(map, DORSU_CENTER, 14);
    } else if (points.length === 1) {
      moveMap(map, points[0], 15);
    } else {
      map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 16 });
    }
  }

  function locateMe() {
    const map = mapRef.current;
    if (!map) return;
    if (!navigator.geolocation) {
      setLocationMessage('Location is not supported by this browser.');
      return;
    }
    setLocating(true);
    setLocationMessage('');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = [position.coords.latitude, position.coords.longitude];
        if (userMarkerRef.current) userMarkerRef.current.remove();
        userMarkerRef.current = L.circleMarker(point, {
          radius: 9,
          color: cssVar('--surface-raised', '#FFFFFF'),
          weight: 3,
          fillColor: cssVar('--info', '#3158D8'),
          fillOpacity: 1,
        }).addTo(map).bindPopup('Your current location');
        moveMap(map, point, 15);
        setLocating(false);
      },
      (error) => {
        setLocationMessage(error.code === 1
          ? 'Location permission denied — the map still works without it.'
          : 'Unable to determine your location.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await frameRef.current?.requestFullscreen();
    } catch {
      setLocationMessage('Fullscreen is not available in this browser.');
    }
  }

  const pendingCount = pendingArea
    ? properties.filter((p) => isInsideBounds(p, pendingArea)).length
    : 0;

  return (
    <div className="stayfinder-map-frame sf-interactive-map-frame" ref={frameRef}>
      <div
        className="stayfinder-property-map"
        ref={mapElementRef}
        aria-label="Interactive map showing boarding house locations around Davao Oriental State University"
      />

      {pendingArea && (
        <button
          type="button"
          className="sf-search-area-btn"
          onClick={() => {
            onSearchArea?.(pendingArea);
            setPendingArea(null);
          }}
        >
          <Search size={15} aria-hidden="true" />
          {pendingCount} in this area · Search this area
        </button>
      )}

      <div className="sf-map-controls-stack" role="group" aria-label="Map controls">
        <button type="button" className="sf-map-control-btn" onClick={() => mapRef.current?.zoomIn()} aria-label="Zoom in">
          <Plus size={17} aria-hidden="true" />
        </button>
        <button type="button" className="sf-map-control-btn" onClick={() => mapRef.current?.zoomOut()} aria-label="Zoom out">
          <Minus size={17} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="sf-map-control-btn"
          onClick={locateMe}
          disabled={locating}
          aria-label="Show my current location"
        >
          <LocateFixed size={16} aria-hidden="true" />
          <span>{locating ? 'Locating…' : 'My location'}</span>
        </button>
        <button type="button" className="sf-map-control-btn" onClick={fitMarkers} aria-label="Fit map to all visible boarding houses">
          <Crosshair size={16} aria-hidden="true" />
          <span>Fit pins</span>
        </button>
        <button
          type="button"
          className="sf-map-control-btn"
          onClick={() => moveMap(mapRef.current, DORSU_CENTER, 14)}
          aria-label="Recenter on DOrSU Main Campus"
        >
          <GraduationCap size={16} aria-hidden="true" />
          <span>DOrSU</span>
        </button>
        <button
          type="button"
          className="sf-map-control-btn"
          onClick={switchLayer}
          aria-pressed={layerName === 'satellite'}
          aria-label={`Map layer: ${layerName === 'standard' ? standardLayer().label : TILE_LAYERS[layerName].label}. Switch layer.`}
        >
          <Layers size={16} aria-hidden="true" />
          <span>{layerName === 'standard' ? standardLayer().label : TILE_LAYERS[layerName].label}</span>
        </button>
        <button
          type="button"
          className="sf-map-control-btn"
          onClick={toggleFullscreen}
          aria-pressed={isFullscreen}
          aria-label={isFullscreen ? 'Exit fullscreen map' : 'Fullscreen map'}
        >
          {isFullscreen ? <Minimize size={16} aria-hidden="true" /> : <Maximize size={16} aria-hidden="true" />}
          <span>{isFullscreen ? 'Exit' : 'Full screen'}</span>
        </button>
      </div>

      {locationMessage && (
        <span className="sf-map-message" role="status">{locationMessage}</span>
      )}

      {CARTO_KEY_MISSING && layerName === 'standard' && (
        <div className="sf-map-tile-error" role="alert">
          <span>Basemap key missing: set VITE_CARTO_API_KEY in .env.local (see .env.example), then restart/redeploy. Showing OpenStreetMap meanwhile.</span>
        </div>
      )}

      {tileError && (
        <div className="sf-map-tile-error" role="alert">
          <span>Map tiles did not load.</span>
          <button
            type="button"
            onClick={() => {
              setTileError(false);
              baseLayerRef.current?.redraw();
            }}
          >
            <RefreshCw size={14} aria-hidden="true" /> Retry
          </button>
        </div>
      )}

      <div className="sf-map-legend" aria-label="Map legend">
        <span><i className="sf-legend-dot is-available" />Available</span>
        <span><i className="sf-legend-dot is-limited" />Limited</span>
        <span><i className="sf-legend-dot is-full" />Fully occupied</span>
        <span><i className="sf-legend-dot is-unavailable" />Unavailable</span>
        <span><i className="sf-legend-dot is-selected-ring" />Selected</span>
        <span><GraduationCap size={13} aria-hidden="true" />DOrSU</span>
      </div>

      <div className="stayfinder-map-attribution-note">Pins show availability · Drag to explore · Scroll with the +/- controls</div>
    </div>
  );
}
