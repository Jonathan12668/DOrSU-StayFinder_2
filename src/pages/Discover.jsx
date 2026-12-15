import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Search,
  MapPin,
  SlidersHorizontal,
  ArrowUpRight,
  List,
  Map as MapIcon,
  Heart,
  Star,
  X,
  Navigation,
  House,
} from 'lucide-react';
import InteractivePropertyMap from '../components/InteractivePropertyMap';
import '../styles/discover-map.css';

import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { assertPageSession } from '../lib/sessionGuard';
import {
  enrichProperty,
  formatDistance,
  formatPeso,
  hasValidCoordinates,
  isInsideBounds,
  routeToDorsuUrl,
} from '../lib/map';
import Notice from '../components/Notice';

const SORT_LABELS = {
  newest: 'Newest listings',
  nearest: 'Nearest to DOrSU',
  'price-asc': 'Lowest price',
  'rating-desc': 'Highest rated',
};

const AVAILABILITY_LABELS = {
  all: 'All properties',
  available: 'Available now',
  unavailable: 'Fully occupied',
};

function parseAreaParam(value) {
  if (!value) return null;
  const parts = value.split(',').map(Number);
  if (parts.length !== 4 || !parts.every(Number.isFinite)) return null;
  const [north, south, east, west] = parts;
  if (north <= south || east <= west) return null;
  return { north, south, east, west };
}

function areaToParam(area) {
  return [area.north, area.south, area.east, area.west].join(',');
}

function clampRadius(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(5, Math.round(num * 2) / 2);
}

function AvailabilityBadge({ property }) {
  if (property.availabilityStatus === 'available') {
    return <span className="availability-badge">{property.availableUnits} available</span>;
  }
  if (property.availabilityStatus === 'unavailable') {
    return <span className="availability-badge is-unavailable">Fully occupied</span>;
  }
  return null;
}

function SelectedPreview({ property, isRenter, isFavorite, onToggleFavorite, onClose }) {
  const route = routeToDorsuUrl(property);
  const priceText = property.lowestPrice
    ? (property.highestPrice && property.highestPrice !== property.lowestPrice
      ? `${formatPeso(property.lowestPrice)} – ${formatPeso(property.highestPrice)}`
      : formatPeso(property.lowestPrice))
    : 'Price on request';
  return (
    <article className="sf-selected-preview" aria-live="polite" aria-label={`Preview for ${property.house_name}`}>
      <div className="sf-selected-preview-media">
        {property.image
          ? <img src={property.image} alt={property.house_name} loading="lazy" />
          : <div className="photo-placeholder">⌂</div>}
      </div>
      <div className="sf-selected-preview-head">
        <h4>{property.house_name}</h4>
        <button type="button" className="sf-selected-preview-close" onClick={onClose} aria-label="Close preview">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="sf-selected-preview-meta">
        <span className="sf-preview-price">{priceText}<small> /month</small></span>
        <span>{property.barangay || property.address || 'Mati, Davao Oriental'}</span>
        {property.ratingCount > 0 && (
          <span className="sf-preview-rating">
            <Star size={14} fill="currentColor" aria-hidden="true" />
            {property.ratingAverage.toFixed(1)} ({property.ratingCount} review{property.ratingCount === 1 ? '' : 's'})
          </span>
        )}
        <span>
          {property.hasCoordinates
            ? `${formatDistance(property.distanceKm)} from DOrSU (straight line)`
            : 'Location not set'}
        </span>
      </div>
      <div className="sf-preview-badges">
        <span className={`is-${property.availabilityStatus}`}>
          {property.availabilityStatus === 'available'
            ? `${property.availableUnits} unit${property.availableUnits === 1 ? '' : 's'} available`
            : property.availabilityStatus === 'unavailable' ? 'Fully occupied' : 'Availability on property page'}
        </span>
        {!property.hasCoordinates && <span className="is-unknown">Location not set</span>}
      </div>
      <div className="sf-selected-preview-actions">
        {isRenter && (
          <button
            type="button"
            className={`sf-preview-fav${isFavorite ? ' is-saved' : ''}`}
            onClick={() => onToggleFavorite(property)}
            aria-pressed={isFavorite}
            aria-label={isFavorite ? `Remove ${property.house_name} from favorites` : `Save ${property.house_name} to favorites`}
          >
            <Heart size={16} fill={isFavorite ? 'currentColor' : 'none'} aria-hidden="true" />
            {isFavorite ? 'Saved' : 'Save'}
          </button>
        )}
        {route && (
          <a
            className="sf-preview-fav"
            href={route}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open directions from ${property.house_name} to DOrSU on OpenStreetMap`}
          >
            <Navigation size={15} aria-hidden="true" /> Route
          </a>
        )}
        <Link className="btn primary" to={`/property/${property.id}`}>View property</Link>
      </div>
    </article>
  );
}

export default function Discover() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, profile } = useAuth();
  const isRenter = profile?.role === 'renter';

  // URL state is read once on mount so a shared/refreshed link restores the
  // same search, filters, map position and selected property.
  const initial = useMemo(() => ({
    q: searchParams.get('q') || '',
    barangay: searchParams.get('barangay') || '',
    view: searchParams.get('view') === 'list' ? 'list' : 'map',
    radius: clampRadius(searchParams.get('radius') || 0),
    sort: SORT_LABELS[searchParams.get('sort')] ? searchParams.get('sort') : 'newest',
    availability: AVAILABILITY_LABELS[searchParams.get('avail')]
      ? searchParams.get('avail')
      : 'all',
    min: searchParams.get('min') || '',
    max: searchParams.get('max') || '',
    selected: searchParams.get('selected') || null,
    area: parseAreaParam(searchParams.get('area')),
    lat: searchParams.get('lat') || '',
    lng: searchParams.get('lng') || '',
    zoom: searchParams.get('z') || '',
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);

  const [rows, setRows] = useState([]);
  const rowsRef = useRef([]);
  const [areas, setAreas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState(initial.view);
  const [retryCount, setRetryCount] = useState(0);

  const [q, setQ] = useState(initial.q);
  const [searchTerm, setSearchTerm] = useState(initial.q);
  const [barangay, setBarangay] = useState(initial.barangay);
  const [availability, setAvailability] = useState(initial.availability);
  const [sort, setSort] = useState(initial.sort);
  const [minPrice, setMinPrice] = useState(initial.min);
  const [maxPrice, setMaxPrice] = useState(initial.max);
  const [radiusKm, setRadiusKm] = useState(initial.radius);
  const [appliedArea, setAppliedArea] = useState(initial.area);
  const [selectedId, setSelectedId] = useState(initial.selected);
  const [hoveredId, setHoveredId] = useState(null);
  const [focusRequest, setFocusRequest] = useState(null);
  const [mapView, setMapView] = useState(
    initial.lat && initial.lng
      ? { lat: Number(initial.lat), lng: Number(initial.lng), zoom: Number(initial.zoom) || 14 }
      : null,
  );
  const [sheet, setSheet] = useState('half');
  const sheetDragRef = useRef(null);
  const initialFocusSentRef = useRef(false);

  const [favoriteIds, setFavoriteIds] = useState(() => new Set());
  const [mapToast, setMapToast] = useState('');
  const [error, setError] = useState('');

  function applyRows(data) {
    rowsRef.current = data;
    setRows(data);
  }

  // Debounced instant search (the submit button still searches immediately).
  useEffect(() => {
    const timer = window.setTimeout(() => setSearchTerm(q.trim()), 400);
    return () => window.clearTimeout(timer);
  }, [q]);

  // Keep filters, selection and map position shareable in the URL.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams();
      if (q.trim()) next.set('q', q.trim());
      if (barangay) next.set('barangay', barangay);
      if (viewMode === 'list') next.set('view', 'list');
      if (radiusKm > 0) next.set('radius', String(radiusKm));
      if (sort !== 'newest') next.set('sort', sort);
      if (availability !== 'all') next.set('avail', availability);
      if (minPrice) next.set('min', String(minPrice));
      if (maxPrice) next.set('max', String(maxPrice));
      if (selectedId) next.set('selected', selectedId);
      if (appliedArea) next.set('area', areaToParam(appliedArea));
      if (mapView) {
        next.set('lat', String(mapView.lat));
        next.set('lng', String(mapView.lng));
        next.set('z', String(mapView.zoom));
      }
      setSearchParams(next, { replace: true });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [q, barangay, viewMode, radiusKm, sort, availability, minPrice, maxPrice, selectedId, appliedArea, mapView, setSearchParams]);

  useEffect(() => {
    let live = true;

    async function load() {
      // Silent refreshes (window focus) keep the current results on screen.
      setLoading(rowsRef.current.length === 0);
      setError('');

      if (!supabase) {
        applyRows([]);
        setAreas([]);
        setLoading(false);
        return;
      }

      try {
        const [listingResult, areaResult] = await Promise.all([
          loadListings(),
          supabase
            .from('boarding_houses')
            .select('barangay')
            .eq('listing_status', 'active')
        ]);

        if (!live) return;
        if (listingResult.error) throw listingResult.error;
        if (areaResult.error) throw areaResult.error;

        applyRows(listingResult.data || []);

        const uniqueAreas = [
          ...new Set(
            (areaResult.data || [])
              .map(item => item.barangay)
              .filter(Boolean)
          )
        ];
        setAreas(uniqueAreas.sort());
      } catch (err) {
        if (!live) return;
        setError(err.message || 'Unable to load property listings.');
        if (rowsRef.current.length === 0) applyRows([]);
      } finally {
        if (live) setLoading(false);
      }
    }

    async function loadListings() {
      let query = supabase
        .from('boarding_houses')
        .select(`
          id,
          house_name,
          description,
          address,
          barangay,
          cover_image,
          latitude,
          longitude,
          created_at,
          rooms (
            id,
            price,
            pricing_type,
            total_units,
            external_occupied_units
          ),
          house_photos (
            image_path
          ),
          house_amenities (
            amenities ( amenity_name )
          ),
          reviews (
            rating,
            review_status
          )
        `)
        .eq('listing_status', 'active')
        .order('created_at', { ascending: false });

      const safeSearch = searchTerm
        .trim()
        .replace(/[^\p{L}\p{N}\s.-]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (safeSearch) {
        query = query.or(
          `house_name.ilike.%${safeSearch}%,address.ilike.%${safeSearch}%,barangay.ilike.%${safeSearch}%`
        );
      }

      if (barangay) query = query.eq('barangay', barangay);
      return await query;
    }

    const timer = window.setTimeout(load, 200);

    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [searchTerm, barangay, retryCount]);

  // Refetch quietly when the tab regains focus so pins reflect owner edits.
  useEffect(() => {
    let timer;
    const refresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setRetryCount((value) => value + 1), 300);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    if (!user || !isRenter || !supabase) {
      setFavoriteIds(new Set());
      return undefined;
    }
    let live = true;
    (async () => {
      const { data } = await supabase
        .from('favorites')
        .select('house_id')
        .eq('renter_id', user.id);
      if (live) setFavoriteIds(new Set((data || []).map((row) => row.house_id)));
    })();
    return () => { live = false; };
  }, [user, isRenter]);

  useEffect(() => {
    if (!mapToast) return undefined;
    const timer = window.setTimeout(() => setMapToast(''), 4200);
    return () => window.clearTimeout(timer);
  }, [mapToast]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const enriched = useMemo(() => rows.map(enrichProperty), [rows]);

  const priceBounds = useMemo(() => {
    const prices = enriched.map((p) => p.lowestPrice).filter(Boolean);
    return prices.length
      ? { min: Math.floor(Math.min(...prices)), max: Math.ceil(Math.max(...prices)) }
      : { min: 0, max: 0 };
  }, [enriched]);

  const filtered = useMemo(() => {
    let list = enriched;
    if (availability === 'available') list = list.filter((p) => p.availabilityStatus === 'available');
    if (availability === 'unavailable') list = list.filter((p) => p.availabilityStatus === 'unavailable');

    const min = Number(minPrice);
    const max = Number(maxPrice);
    if (minPrice !== '') list = list.filter((p) => p.highestPrice != null && p.highestPrice >= min);
    if (maxPrice !== '') list = list.filter((p) => p.lowestPrice != null && p.lowestPrice <= max);

    if (radiusKm > 0) list = list.filter((p) => p.hasCoordinates && p.distanceKm <= radiusKm);
    if (appliedArea) list = list.filter((p) => isInsideBounds(p, appliedArea));

    if (sort === 'nearest') {
      list = [...list].sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
    } else if (sort === 'price-asc') {
      list = [...list].sort((a, b) => (a.lowestPrice ?? Infinity) - (b.lowestPrice ?? Infinity));
    } else if (sort === 'rating-desc') {
      list = [...list].sort((a, b) => (b.ratingAverage ?? -1) - (a.ratingAverage ?? -1));
    }
    return list;
  }, [enriched, availability, minPrice, maxPrice, radiusKm, appliedArea, sort]);

  const mappedFiltered = useMemo(() => filtered.filter(hasValidCoordinates), [filtered]);
  const propertiesWithoutCoordinates = enriched.filter((p) => !p.hasCoordinates).length;
  const selectedProperty = filtered.find((p) => p.id === selectedId) || null;

  const sliderMin = minPrice === '' ? priceBounds.min : Number(minPrice);
  const sliderMax = maxPrice === '' ? priceBounds.max : Number(maxPrice);
  const priceSpan = Math.max(1, priceBounds.max - priceBounds.min);
  const fillLeft = ((sliderMin - priceBounds.min) / priceSpan) * 100;
  const fillRight = 100 - ((sliderMax - priceBounds.min) / priceSpan) * 100;

  // Restore a selected property from a shared URL once data arrives.
  useEffect(() => {
    if (initialFocusSentRef.current || loading || !initial.selected) return;
    initialFocusSentRef.current = true;
    if (enriched.some((p) => p.id === initial.selected && p.hasCoordinates)) {
      setFocusRequest({ id: initial.selected, nonce: 1 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, enriched]);

  function selectProperty(id) {
    setSelectedId(id);
    setFocusRequest({ id, nonce: Date.now() });
    setSheet((current) => (current === 'collapsed' ? 'half' : current));
  }

  function showOnMap(id) {
    setViewMode('map');
    selectProperty(id);
  }

  function handleSearch(event) {
    event.preventDefault();
    setSearchTerm(q.trim());
  }

  function clearFilters() {
    setQ('');
    setSearchTerm('');
    setBarangay('');
    setAvailability('all');
    setSort('newest');
    setMinPrice('');
    setMaxPrice('');
    setRadiusKm(0);
    setAppliedArea(null);
    setSelectedId(null);
  }

  async function toggleFavorite(property) {
    if (!user || !isRenter || !supabase) return;
    const isFavorite = favoriteIds.has(property.id);
    const previous = new Set(favoriteIds);
    const next = new Set(favoriteIds);
    if (isFavorite) next.delete(property.id); else next.add(property.id);
    setFavoriteIds(next);
    setMapToast(isFavorite
      ? `${property.house_name} removed from your favorites.`
      : `${property.house_name} added to favorites.`);
    try {
      await assertPageSession();
      const { error: favError } = isFavorite
        ? await supabase.from('favorites').delete().eq('renter_id', user.id).eq('house_id', property.id)
        : await supabase.from('favorites').upsert({ renter_id: user.id, house_id: property.id });
      if (favError) throw favError;
    } catch (err) {
      setFavoriteIds(previous);
      setMapToast(err.message || 'Could not update favorites. Please try again.');
    }
  }

  const chips = [];
  if (q.trim()) chips.push({
    key: 'q', label: `Search: ${q.trim()}`,
    clear: () => { setQ(''); setSearchTerm(''); },
  });
  if (barangay) chips.push({ key: 'barangay', label: `Barangay: ${barangay}`, clear: () => setBarangay('') });
  if (minPrice !== '') chips.push({ key: 'min', label: `From ${formatPeso(Number(minPrice))}`, clear: () => setMinPrice('') });
  if (maxPrice !== '') chips.push({ key: 'max', label: `Up to ${formatPeso(Number(maxPrice))}`, clear: () => setMaxPrice('') });
  if (availability !== 'all') chips.push({ key: 'avail', label: AVAILABILITY_LABELS[availability], clear: () => setAvailability('all') });
  if (radiusKm > 0) chips.push({ key: 'radius', label: `Within ${formatDistance(radiusKm)} of DOrSU`, clear: () => setRadiusKm(0) });
  if (appliedArea) chips.push({ key: 'area', label: 'Current map area', clear: () => setAppliedArea(null) });
  if (sort !== 'newest') chips.push({ key: 'sort', label: SORT_LABELS[sort], clear: () => setSort('newest') });

  function cycleSheet() {
    setSheet((current) => (current === 'collapsed' ? 'half' : current === 'half' ? 'full' : 'collapsed'));
  }

  const showUnmappedNotice = viewMode === 'map' && propertiesWithoutCoordinates > 0 && !radiusKm && !appliedArea;

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <span className="hero-kicker">
            <MapPin size={15} /> NEAR DORSU MAIN CAMPUS · MATI CITY
          </span>
          <h1>Find a place<br /><em>to call home.</em></h1>
          <p>
            Explore student-friendly boarding houses, compare room options,
            and find a space that fits your life near Davao Oriental State University.
          </p>

          <div className="hero-actions">
            <a href="#discover-results" className="btn amber">
              Explore listings <ArrowUpRight size={17} />
            </a>
            <Link className="btn glass" to="/my-reservations">
              Track my reservations
            </Link>
          </div>

          <div className="hero-trust">
            <span><SlidersHorizontal size={16} /> Available property listings</span>
            <span><MapPin size={16} /> Mati City locations</span>
          </div>
        </div>

        <div className="hero-visual" aria-hidden="true">
          <div className="hero-orbit orbit-one" />
          <div className="hero-orbit orbit-two" />
          <div className="hero-house"><House aria-hidden="true" /></div>
          <div className="hero-float float-top">
            <span className="float-dot" /> Student-friendly stays
          </div>
          <div className="hero-float float-bottom">
            <MapPin size={15} /> Find your next chapter
          </div>
        </div>
      </section>

      <section className="section discover-section" id="discover-results">
        <div className="sectionhead discover-section-heading">
          <div>
            <span className="eyebrow">EXPLORE STAY OPTIONS</span>
            <h2>Places to call home</h2>
            <p className="muted">Explore available student accommodations.</p>
          </div>
          <span className="resultcount">{filtered.length} {filtered.length === 1 ? 'property' : 'properties'}</span>
        </div>

        <form className="filter-panel" onSubmit={handleSearch}>
          <div className="filter-grid sf-filter-grid-extra">
            <label className="filter-field search-field">
              <span>Search property or location</span>
              <div className="input-icon">
                <Search size={18} />
                <input
                  value={q}
                  onChange={event => setQ(event.target.value)}
                  placeholder="Try Dahican, Guang-guang..."
                  aria-label="Search properties"
                />
              </div>
            </label>
            <label className="filter-field">
              <span>Barangay</span>
              <div className="select-wrap">
                <MapPin size={16} />
                <select
                  value={barangay}
                  onChange={event => setBarangay(event.target.value)}
                  aria-label="Filter by barangay"
                >
                  <option value="">All locations</option>
                  {areas.map(area => (
                    <option key={area} value={area}>{area}</option>
                  ))}
                </select>
              </div>
            </label>
            <label className="filter-field">
              <span>Availability</span>
              <div className="select-wrap">
                <select
                  value={availability}
                  onChange={event => setAvailability(event.target.value)}
                  aria-label="Filter by availability"
                >
                  <option value="all">All properties</option>
                  <option value="available">Available now</option>
                  <option value="unavailable">Fully occupied</option>
                </select>
              </div>
            </label>
            <label className="filter-field">
              <span>Sort by</span>
              <div className="select-wrap">
                <select
                  value={sort}
                  onChange={event => setSort(event.target.value)}
                  aria-label="Sort properties"
                >
                  <option value="newest">Newest listings</option>
                  <option value="nearest">Nearest to DOrSU</option>
                  <option value="price-asc">Lowest price</option>
                  <option value="rating-desc">Highest rated</option>
                </select>
              </div>
            </label>
          </div>

          <div className="filter-grid sf-filter-grid-extra sf-filter-row-2">
            <label className="filter-field sf-price-field">
              <span>Monthly price</span>
              <div className="sf-price-range">
                <div className="sf-dual-range">
                  <div className="sf-dual-track" />
                  <div className="sf-dual-fill" style={{ left: `${fillLeft}%`, right: `${fillRight}%` }} />
                  <input
                    type="range"
                    min={priceBounds.min}
                    max={priceBounds.max}
                    step={10}
                    value={sliderMin}
                    disabled={!priceBounds.max}
                    aria-label="Minimum monthly price"
                    onChange={event => {
                      const value = Math.min(Number(event.target.value), sliderMax);
                      setMinPrice(value <= priceBounds.min ? '' : String(value));
                    }}
                  />
                  <input
                    type="range"
                    min={priceBounds.min}
                    max={priceBounds.max}
                    step={10}
                    value={sliderMax}
                    disabled={!priceBounds.max}
                    aria-label="Maximum monthly price"
                    onChange={event => {
                      const value = Math.max(Number(event.target.value), sliderMin);
                      setMaxPrice(value >= priceBounds.max ? '' : String(value));
                    }}
                  />
                </div>
                <div className="sf-price-inputs">
                  <label>
                    Min (₱)
                    <input
                      type="number"
                      min="0"
                      inputMode="numeric"
                      value={minPrice}
                      placeholder={priceBounds.min ? String(priceBounds.min) : 'Any'}
                      aria-label="Minimum price in pesos"
                      onChange={event => setMinPrice(event.target.value)}
                    />
                  </label>
                  <label>
                    Max (₱)
                    <input
                      type="number"
                      min="0"
                      inputMode="numeric"
                      value={maxPrice}
                      placeholder={priceBounds.max ? String(priceBounds.max) : 'Any'}
                      aria-label="Maximum price in pesos"
                      onChange={event => setMaxPrice(event.target.value)}
                    />
                  </label>
                </div>
              </div>
            </label>

            <label className="filter-field sf-radius-field">
              <span>Distance from DOrSU: <strong>{radiusKm === 0 ? 'Any distance' : `within ${formatDistance(radiusKm)}`}</strong></span>
              <input
                type="range"
                min="0"
                max="5"
                step="0.5"
                value={radiusKm}
                aria-label="Maximum distance from DOrSU in kilometers"
                onChange={event => setRadiusKm(Number(event.target.value))}
              />
              <span className="sf-radius-labels" aria-hidden="true">
                <span>Any</span><span>500 m</span><span>1 km</span><span>2 km</span><span>5 km</span>
              </span>
            </label>

            <div className="filter-field">
              <span>Map area</span>
              <button
                type="button"
                className="reset-btn"
                onClick={() => setAppliedArea(null)}
                disabled={!appliedArea}
              >
                {appliedArea ? 'Clear map area' : 'Using all mapped places'}
              </button>
            </div>
          </div>

          <div className="filter-bottom">
            <span />
            <span className="muted">Filters update the map and the list together.</span>
            <span style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="reset-btn" onClick={clearFilters} disabled={loading}>
                Clear all
              </button>
              <button type="submit" className="reset-btn" disabled={loading}>
                <Search size={15} /> Search listings
              </button>
            </span>
          </div>
        </form>

        {!supabase && (
          <Notice type="warning">
            Connect Supabase to load live property listings. Configure your environment variables first.
          </Notice>
        )}
        {error && <Notice type="error">{error}</Notice>}

        {chips.length > 0 && (
          <div className="sf-filter-chips" aria-label="Active filters">
            {chips.map(chip => (
              <span className="sf-filter-chip" key={chip.key}>
                {chip.label}
                <button type="button" onClick={chip.clear} aria-label={`Remove filter ${chip.label}`}>
                  <X size={13} aria-hidden="true" />
                </button>
              </span>
            ))}
            <button type="button" className="text-link sf-clear-all" onClick={clearFilters}>
              Clear all
            </button>
          </div>
        )}

        {loading && enriched.length === 0 ? (
          <div className="sf-discover-skeleton" role="status" aria-label="Loading properties">
            <div className="sf-skeleton-map" />
            <div className="sf-skeleton-cards">
              <div className="sf-skeleton-card" /><div className="sf-skeleton-card" /><div className="sf-skeleton-card" />
            </div>
          </div>
        ) : error && rows.length === 0 ? (
          <div className="empty">
            <h3>Unable to load listings</h3>
            <p>Please check your connection and try again.</p>
            <button type="button" className="btn primary" onClick={() => setRetryCount(value => value + 1)}>
              Try again
            </button>
          </div>
        ) : filtered.length === 0 && rows.length > 0 ? (
          <div className="empty">
            <div className="emptyicon"><MapPin size={26} /></div>
            <h3>No properties match these filters</h3>
            <p>Try widening the price or distance range, or clear the map area.</p>
            <button type="button" className="btn primary" onClick={clearFilters}>Reset filters</button>
          </div>
        ) : (
          <>
            <div className="discover-view-toolbar">
              <div className="discover-view-copy">
                <strong>Find a place on the map</strong>
                <span>
                  {filtered.length} matching · {mappedFiltered.length} with map pins · hover a card or pin to highlight both.
                </span>
              </div>
              <div className="discover-view-switch" role="group" aria-label="Choose property view">
                <button
                  type="button"
                  className={viewMode === 'map' ? 'active' : ''}
                  aria-pressed={viewMode === 'map'}
                  onClick={() => setViewMode('map')}
                >
                  <MapIcon size={16} /> Map
                </button>
                <button
                  type="button"
                  className={viewMode === 'list' ? 'active' : ''}
                  aria-pressed={viewMode === 'list'}
                  onClick={() => setViewMode('list')}
                >
                  <List size={16} /> List
                </button>
              </div>
            </div>

            {viewMode === 'map' ? (
              <div className={`discover-map-layout sf-sheet-${sheet}`}>
                <div className="discover-map-main">
                  <InteractivePropertyMap
                    properties={mappedFiltered}
                    selectedId={selectedId}
                    hoveredId={hoveredId}
                    focusRequest={focusRequest}
                    radiusKm={radiusKm}
                    appliedArea={appliedArea}
                    initialView={mapView}
                    onSelect={selectProperty}
                    onHover={setHoveredId}
                    onViewChange={setMapView}
                    onSearchArea={setAppliedArea}
                  />
                  {showUnmappedNotice && (
                    <div className="discover-map-notice" role="status">
                      <MapPin size={17} />
                      <span>
                        {propertiesWithoutCoordinates} {propertiesWithoutCoordinates === 1 ? 'property does' : 'properties do'} not have a saved map location yet, so {propertiesWithoutCoordinates === 1 ? 'it does' : 'they do'} not appear as pins. Switch to List view to browse them.
                      </span>
                    </div>
                  )}
                </div>
                <aside className="discover-map-sidepanel" aria-label="Mapped properties">
                  <button
                    type="button"
                    className="sf-sheet-handle"
                    aria-expanded={sheet !== 'collapsed'}
                    aria-label={
                      sheet === 'collapsed'
                        ? 'Expand property list panel'
                        : sheet === 'half'
                          ? 'Expand property list panel to full height'
                          : 'Collapse property list panel'
                    }
                    onClick={() => {
                      if (!sheetDragRef.current?.moved) cycleSheet();
                    }}
                    onPointerDown={event => {
                      sheetDragRef.current = { y: event.clientY, moved: false };
                      event.currentTarget.setPointerCapture?.(event.pointerId);
                    }}
                    onPointerMove={event => {
                      const drag = sheetDragRef.current;
                      if (!drag) return;
                      const dy = event.clientY - drag.y;
                      if (Math.abs(dy) > 10) drag.moved = true;
                      if (dy < -60) setSheet('full');
                      else if (dy > 60) setSheet('collapsed');
                      else if (Math.abs(dy) > 18) setSheet('half');
                    }}
                    onPointerUp={() => {
                      const moved = sheetDragRef.current?.moved;
                      sheetDragRef.current = null;
                      if (moved) window.setTimeout(() => { sheetDragRef.current = null; }, 60);
                    }}
                    onPointerCancel={() => { sheetDragRef.current = null; }}
                  >
                    <span />
                  </button>
                  <div className="discover-map-sidepanel-head">
                    <div>
                      <span className="eyebrow">MAPPED PROPERTIES</span>
                      <h3>{appliedArea
                        ? `${mappedFiltered.length} in this area`
                        : `${mappedFiltered.length} ${mappedFiltered.length === 1 ? 'location' : 'locations'}`}</h3>
                    </div>
                    <MapPin size={20} />
                  </div>

                  {selectedProperty && (
                    <SelectedPreview
                      property={selectedProperty}
                      isRenter={isRenter}
                      isFavorite={favoriteIds.has(selectedProperty.id)}
                      onToggleFavorite={toggleFavorite}
                      onClose={() => setSelectedId(null)}
                    />
                  )}

                  {mappedFiltered.length ? (
                    <div className="discover-map-property-list">
                      {mappedFiltered.map(property => (
                        <div
                          className={`discover-map-property-item${property.id === selectedId ? ' is-selected' : ''}${property.id === hoveredId ? ' is-hovered' : ''}`}
                          key={property.id}
                          onMouseEnter={() => setHoveredId(property.id)}
                          onMouseLeave={() => setHoveredId(null)}
                          onFocus={() => setHoveredId(property.id)}
                          onBlur={() => setHoveredId(null)}
                        >
                          <button
                            type="button"
                            className="discover-map-property-main"
                            onClick={() => selectProperty(property.id)}
                            aria-pressed={property.id === selectedId}
                            aria-label={`Preview ${property.house_name}`}
                          >
                            <span className="discover-map-property-pin"><MapPin size={16} /></span>
                            <span className="discover-map-property-text">
                              <strong>{property.house_name}</strong>
                              <small>
                                {property.barangay || property.address || 'Mati, Davao Oriental'}
                                {` · ${formatDistance(property.distanceKm)}`}
                                {property.lowestPrice ? ` · ${formatPeso(property.lowestPrice)}/mo` : ''}
                              </small>
                            </span>
                          </button>
                          <Link
                            className="discover-map-property-view"
                            to={`/property/${property.id}`}
                            aria-label={`View ${property.house_name}`}
                          >
                            <ArrowUpRight size={17} />
                          </Link>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="discover-map-empty">
                      <MapPin size={25} />
                      <strong>{rows.length === 0 ? 'No active listings yet' : 'No mapped properties here'}</strong>
                      <p>{rows.length === 0
                        ? 'Published boarding houses with saved locations will appear on this map.'
                        : 'Pan the map and use “Search this area”, or clear the area filter to see every pin.'}</p>
                    </div>
                  )}
                </aside>
              </div>
            ) : rows.length === 0 ? (
              <div className="empty">
                <div className="emptyicon">⌂</div>
                <h3>No listings found</h3>
                <p>Try another search or remove your filters. Published properties will appear here when available.</p>
                <button type="button" className="btn primary" onClick={clearFilters}>Clear search</button>
              </div>
            ) : (
              <div className="propertygrid">
                {filtered.map(property => {
                  const facilities = (property.house_amenities || []).map((h) => h.amenities?.amenity_name).filter(Boolean).slice(0, 3);
                  const isFavorite = favoriteIds.has(property.id);
                  return (
                    <article
                      className={`propertycard${property.id === selectedId ? ' is-selected' : ''}${property.id === hoveredId ? ' is-hovered' : ''}`}
                      key={property.id}
                      onMouseEnter={() => setHoveredId(property.id)}
                      onMouseLeave={() => setHoveredId(null)}
                    >
                      <div className="propertyphoto">
                        <Link className="photo-link" to={`/property/${property.id}`} aria-label={`View ${property.house_name}`}>
                          {property.image ? (
                            <img src={property.image} alt={property.house_name} loading="lazy" />
                          ) : (
                            <div className="photo-placeholder">⌂</div>
                          )}
                        </Link>
                        <span className="photo-badges">
                          {property.hasCoordinates
                            ? <span className="distance-badge">{formatDistance(property.distanceKm)} from DOrSU</span>
                            : <span className="distance-badge is-missing">Location not set</span>}
                          <AvailabilityBadge property={property} />
                        </span>
                        {isRenter && (
                          <button
                            type="button"
                            className={`favorite-float${isFavorite ? ' is-saved' : ''}`}
                            onClick={() => toggleFavorite(property)}
                            aria-pressed={isFavorite}
                            aria-label={isFavorite ? `Remove ${property.house_name} from favorites` : `Save ${property.house_name} to favorites`}
                          >
                            <Heart size={17} fill={isFavorite ? 'currentColor' : 'none'} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      <div className="propertybody">
                        <div className="propertylocation">
                          <MapPin size={14} />
                          <span>{property.barangay || property.address || 'Mati, Davao Oriental'}</span>
                        </div>
                        <div className="property-title-row">
                          <Link to={`/property/${property.id}`} aria-label={`View ${property.house_name}`}>
                            <h3>{property.house_name}</h3>
                          </Link>
                          {property.ratingCount > 0 && (
                            <span className="rating">
                              <Star size={14} fill="currentColor" aria-hidden="true" />
                              {property.ratingAverage.toFixed(1)} ({property.ratingCount})
                            </span>
                          )}
                        </div>
                        <p className="property-description">{(property.description || 'Student accommodation near DOrSU.').slice(0, 115)}</p>
                        {facilities.length > 0 && (
                          <div className="facility-preview" aria-label="Property facilities">
                            <span className="facility-label">PROPERTY FACILITIES</span>
                            <div>
                              {facilities.map((name) => <span className="facility-chip" key={name}>{name}</span>)}
                            </div>
                          </div>
                        )}
                        {property.hasCoordinates && (
                          <button type="button" className="sf-card-map-btn" onClick={() => showOnMap(property.id)}>
                            <Navigation size={14} aria-hidden="true" /> Show on map
                          </button>
                        )}
                        <div className="propertyfoot">
                          <span>
                            {property.rooms?.length
                              ? `${property.rooms.length} room option${property.rooms.length > 1 ? 's' : ''}`
                              : 'Room details available'}
                          </span>
                          {property.lowestPrice ? (
                            <span className="price-block">
                              <strong>{formatPeso(property.lowestPrice)}<small> /month</small></strong>
                              {property.highestPrice > property.lowestPrice && (
                                <small>up to {formatPeso(property.highestPrice)}</small>
                              )}
                            </span>
                          ) : (
                            <span>Price on request</span>
                          )}
                          <Link to={`/property/${property.id}`} aria-label={`View ${property.house_name}`}>
                            <ArrowUpRight />
                          </Link>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </section>

      {mapToast && (
        <div className="sf-map-toast" role="status">
          <span>{mapToast}</span>
          <button type="button" onClick={() => setMapToast('')} aria-label="Dismiss message">
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}
