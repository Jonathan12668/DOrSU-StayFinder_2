import { friendlyError } from '../lib/errorMessage';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  MapPin,
  SlidersHorizontal,
  ArrowUpRight,
  Heart,
  Star,
  X,
  Navigation,
  House,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import InteractivePropertyMap from '../components/InteractivePropertyMap';
import PhotoMosaic from '../components/PhotoMosaic';
import PhotoViewer from '../components/PhotoViewer';
import { fetchRoomPhotos, houseMosaicPhotos } from '../lib/roomPhotos';
import '../styles/discover-map.css';

import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { assertPageSession } from '../lib/sessionGuard';
import {
  AVAILABILITY_LEVELS,
  enrichProperty,
  formatPeso,
  hasValidCoordinates,
  initialsFor,
  isInsideBounds,
  routeToDorsuUrl,
  timeAgo,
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
  available: 'Available properties',
  limited: 'Limited availability',
  full: 'Fully occupied',
  unavailable: 'Unavailable',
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

function SelectedPreview({ property, isRenter, isFavorite, onToggleFavorite, onClose }) {
  const route = routeToDorsuUrl(property);
  const priceText = property.lowestPrice
    ? (property.highestPrice && property.highestPrice !== property.lowestPrice
      ? `${formatPeso(property.lowestPrice)} – ${formatPeso(property.highestPrice)}`
      : formatPeso(property.lowestPrice))
    : 'Price on request';
  const level = AVAILABILITY_LEVELS[property.availabilityLevel] ? property.availabilityLevel : 'unavailable';
  const statusText = level === 'available' || level === 'limited'
    ? `${property.availableUnits} unit${property.availableUnits === 1 ? '' : 's'} available`
    : AVAILABILITY_LEVELS[level].label;
  return (
    <article className="sf-selected-preview" aria-live="polite" aria-label={`Preview for ${property.house_name}`}>
      <div className="sf-selected-preview-media">
        {property.image
          ? <img src={property.image} alt={property.house_name} loading="lazy" />
          : <div className="photo-placeholder">⌂</div>}
      </div>
      <div className="sf-selected-preview-head">
        {property.avatar_url ? (
          <img className="sf-preview-avatar" src={property.avatar_url} alt="" loading="lazy" />
        ) : (
          <span className="sf-preview-avatar sf-preview-avatar-fallback" aria-hidden="true">{initialsFor(property.house_name)}</span>
        )}
        <div className="sf-preview-head-text">
          <h4>{property.house_name}</h4>
          <span>{property.barangay || property.address || 'Mati, Davao Oriental'}</span>
        </div>
        <button type="button" className="sf-selected-preview-close" onClick={onClose} aria-label="Close preview">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="sf-selected-preview-meta">
        <span className="sf-preview-price">{priceText}<small> /month</small></span>
        {property.ratingCount > 0 && (
          <span className="sf-preview-rating">
            <Star size={14} fill="currentColor" aria-hidden="true" />
            {property.ratingAverage.toFixed(1)} ({property.ratingCount} review{property.ratingCount === 1 ? '' : 's'})
          </span>
        )}
      </div>
      <div className="sf-preview-badges">
        <span className={`sf-preview-status level-${level}`}>{statusText}</span>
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

  // URL query params are the single source of truth for search, filters,
  // sort, map area, selection and map position. Header controls and map
  // interactions write them; this page derives its state from them.
  const q = searchParams.get('q') || '';
  const barangay = searchParams.get('barangay') || '';
  const availability = AVAILABILITY_LABELS[searchParams.get('avail')]
    ? searchParams.get('avail')
    : 'all';
  const sort = SORT_LABELS[searchParams.get('sort')]
    ? searchParams.get('sort')
    : 'newest';
  const selectedId = searchParams.get('selected') || null;
  const appliedArea = parseAreaParam(searchParams.get('area'));
  const [initialSelected] = useState(() => searchParams.get('selected'));
  const initialMapView = useMemo(() => {
    const lat = searchParams.get('lat');
    const lng = searchParams.get('lng');
    return lat && lng
      ? { lat: Number(lat), lng: Number(lng), zoom: Number(searchParams.get('z')) || 14 }
      : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [rows, setRows] = useState([]);
  const rowsRef = useRef([]);
  const [loading, setLoading] = useState(true);
  const [retryCount, setRetryCount] = useState(0);
  const [searchTerm, setSearchTerm] = useState(q);
  const [hoveredId, setHoveredId] = useState(null);
  const [focusRequest, setFocusRequest] = useState(null);
  const [mapView, setMapView] = useState(initialMapView);
  const initialFocusSentRef = useRef(false);
  const profileRowRef = useRef(null);
  const profileItemRefs = useRef({});

  const [favoriteIds, setFavoriteIds] = useState(() => new Set());
  const [mapToast, setMapToast] = useState('');
  const [feedViewer, setFeedViewer] = useState(null);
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

  function updateParams(patch) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      Object.entries(patch).forEach(([key, value]) => {
        if (value === null || value === undefined || value === '') next.delete(key);
        else next.set(key, value);
      });
      return next;
    }, { replace: true });
  }

  function setSelectedId(id) {
    updateParams({ selected: id || null });
  }

  function setAppliedArea(area) {
    updateParams({ area: area ? areaToParam(area) : null });
  }

  function handleMapView(view) {
    setMapView(view);
    updateParams({ lat: String(view.lat), lng: String(view.lng), z: String(view.zoom) });
  }

  useEffect(() => {
    let live = true;

    async function load() {
      // Silent refreshes (window focus) keep the current results on screen.
      setLoading(rowsRef.current.length === 0);
      setError('');

      if (!supabase) {
        applyRows([]);
        setLoading(false);
        return;
      }

      try {
        const listingResult = await loadListings();

        if (!live) return;
        if (listingResult.error) throw listingResult.error;

        const listings = listingResult.data || [];
        // Attach room photos in a separate tolerant fetch: embedding
        // room_photos here would fail the whole feed query before
        // migration #21 is applied.
        const roomIds = listings.flatMap((p) => (p.rooms || []).map((r) => r.id));
        if (roomIds.length) {
          const byRoom = await fetchRoomPhotos(roomIds);
          if (!live) return;
          if (Object.keys(byRoom).length) {
            for (const property of listings) {
              for (const room of property.rooms || []) room.room_photos = byRoom[room.id] || [];
            }
          }
        }
        applyRows(listings);
      } catch (err) {
        if (!live) return;
        setError(friendlyError(err, 'Unable to load property listings.'));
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
          avatar_url,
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

  const filtered = useMemo(() => {
    let list = enriched;
    if (availability === 'available') {
      list = list.filter((p) => p.availabilityLevel === 'available' || p.availabilityLevel === 'limited');
    } else if (availability === 'limited') {
      list = list.filter((p) => p.availabilityLevel === 'limited');
    } else if (availability === 'full') {
      list = list.filter((p) => p.availabilityLevel === 'full');
    } else if (availability === 'unavailable') {
      list = list.filter((p) => p.availabilityLevel === 'unavailable');
    }

    if (appliedArea) list = list.filter((p) => isInsideBounds(p, appliedArea));

    if (sort === 'nearest') {
      list = [...list].sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
    } else if (sort === 'price-asc') {
      list = [...list].sort((a, b) => (a.lowestPrice ?? Infinity) - (b.lowestPrice ?? Infinity));
    } else if (sort === 'rating-desc') {
      list = [...list].sort((a, b) => (b.ratingAverage ?? -1) - (a.ratingAverage ?? -1));
    }
    return list;
  }, [enriched, availability, appliedArea, sort]);

  const mappedFiltered = useMemo(() => filtered.filter(hasValidCoordinates), [filtered]);
  const propertiesWithoutCoordinates = enriched.filter((p) => !p.hasCoordinates).length;
  const selectedProperty = filtered.find((p) => p.id === selectedId) || null;

  // Keep the profile row in sync: selecting from the map or feed scrolls
  // the matching house into view in the row.
  useEffect(() => {
    if (!selectedId) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    profileItemRefs.current[selectedId]?.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }, [selectedId]);

  // Restore a selected property from a shared URL once data arrives.
  useEffect(() => {
    if (initialFocusSentRef.current || loading || !initialSelected) return;
    initialFocusSentRef.current = true;
    if (enriched.some((p) => p.id === initialSelected && p.hasCoordinates)) {
      setFocusRequest({ id: initialSelected, nonce: 1 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, enriched]);

  function selectProperty(id) {
    setSelectedId(id);
    setFocusRequest({ id, nonce: Date.now() });
  }

  function toggleSelected(id) {
    if (id === selectedId) setSelectedId(null);
    else selectProperty(id);
  }

  function scrollProfileRow(direction) {
    const row = profileRowRef.current;
    if (!row) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    row.scrollBy({ left: direction * Math.round(row.clientWidth * 0.8), behavior: reduceMotion ? 'auto' : 'smooth' });
  }

  function showOnMap(id) {
    selectProperty(id);
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    document.querySelector('.sf-landing-map-wrap')?.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'center',
    });
  }

  function clearFilters() {
    setSearchTerm('');
    updateParams({ q: null, barangay: null, avail: null, sort: null, area: null, selected: null });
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
    clear: () => { updateParams({ q: null }); setSearchTerm(''); },
  });
  if (barangay) chips.push({ key: 'barangay', label: `Barangay: ${barangay}`, clear: () => updateParams({ barangay: null }) });
  if (availability !== 'all') chips.push({ key: 'avail', label: AVAILABILITY_LABELS[availability], clear: () => updateParams({ avail: null }) });
  if (appliedArea) chips.push({ key: 'area', label: 'Current map area', clear: () => setAppliedArea(null) });
  if (sort !== 'newest') chips.push({ key: 'sort', label: SORT_LABELS[sort], clear: () => updateParams({ sort: null }) });

  const showUnmappedNotice = propertiesWithoutCoordinates > 0 && !appliedArea;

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
        ) : (
          <>
            <div className="sf-landing-map-wrap">
              <InteractivePropertyMap
                properties={mappedFiltered}
                selectedId={selectedId}
                hoveredId={hoveredId}
                focusRequest={focusRequest}
                radiusKm={0}
                appliedArea={appliedArea}
                initialView={mapView}
                onSelect={selectProperty}
                onHover={setHoveredId}
                onViewChange={handleMapView}
                onSearchArea={setAppliedArea}
              />
              {selectedProperty && (
                <SelectedPreview
                  property={selectedProperty}
                  isRenter={isRenter}
                  isFavorite={favoriteIds.has(selectedProperty.id)}
                  onToggleFavorite={toggleFavorite}
                  onClose={() => setSelectedId(null)}
                />
              )}
              {showUnmappedNotice && (
                <div className="discover-map-notice" role="status">
                  <MapPin size={17} />
                  <span>
                    {propertiesWithoutCoordinates} {propertiesWithoutCoordinates === 1 ? 'property does' : 'properties do'} not have a saved map location yet, so {propertiesWithoutCoordinates === 1 ? 'it does' : 'they do'} not appear as a pin. {propertiesWithoutCoordinates === 1 ? 'It is' : 'They are'} still listed in the feed below.
                  </span>
                </div>
              )}
            </div>
            {filtered.length > 0 && (
              <section className="sf-profile-row-section" aria-label="Boarding houses">
                <div className="sf-profile-row-head">
                  <h3>Boarding houses</h3>
                  <div className="sf-profile-row-nav">
                    <button type="button" onClick={() => scrollProfileRow(-1)} aria-label="Scroll boarding houses left">
                      <ChevronLeft size={19} aria-hidden="true" />
                    </button>
                    <button type="button" onClick={() => scrollProfileRow(1)} aria-label="Scroll boarding houses right">
                      <ChevronRight size={19} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="sf-profile-row" ref={profileRowRef}>
                  {filtered.map((property) => {
                    const isSelected = property.id === selectedId;
                    const levelLabel = AVAILABILITY_LEVELS[property.availabilityLevel]?.label || 'Unavailable';
                    return (
                      <button
                        type="button"
                        key={property.id}
                        ref={(el) => { profileItemRefs.current[property.id] = el; }}
                        className={`sf-profile-item level-${property.availabilityLevel}${isSelected ? ' is-selected' : ''}`}
                        aria-pressed={isSelected}
                        aria-label={`${property.house_name}, ${levelLabel}${isSelected ? ', selected' : ''}`}
                        onClick={() => toggleSelected(property.id)}
                        onMouseEnter={() => setHoveredId(property.id)}
                        onMouseLeave={() => setHoveredId(null)}
                        onFocus={() => setHoveredId(property.id)}
                        onBlur={() => setHoveredId(null)}
                      >
                        {property.avatar_url ? (
                          <img className="sf-profile-row-avatar" src={property.avatar_url} alt="" loading="lazy" />
                        ) : (
                          <span className="sf-profile-row-avatar sf-profile-row-avatar-fallback" aria-hidden="true">{initialsFor(property.house_name)}</span>
                        )}
                        <span className="sf-profile-row-name">{property.house_name}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
            {rows.length === 0 ? (
              <div className="empty">
                <div className="emptyicon">⌂</div>
                <h3>No listings found</h3>
                <p>Try another search or remove your filters. Published properties will appear here when available.</p>
                <button type="button" className="btn primary" onClick={clearFilters}>Clear search</button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="empty">
                <div className="emptyicon"><MapPin size={26} /></div>
                <h3>No properties match these filters</h3>
                <p>Try a different search, or clear the map area.</p>
                <button type="button" className="btn primary" onClick={clearFilters}>Reset filters</button>
              </div>
            ) : (
              <div className="sf-feed-grid">
                {filtered.map((property) => {
                  const allFacilities = (property.house_amenities || [])
                    .map((h) => h.amenities?.amenity_name)
                    .filter(Boolean);
                  const facilities = allFacilities.slice(0, 3);
                  const isFavorite = favoriteIds.has(property.id);
                  const level = property.availabilityLevel;
                  const levelLabel = AVAILABILITY_LEVELS[level]?.label || 'Unavailable';
                  const badgeText = level === 'full'
                    ? 'Fully occupied'
                    : level === 'unavailable'
                      ? 'Unavailable'
                      : `${property.availableUnits} available`;
                  const availabilityText = level === 'available' || level === 'limited'
                    ? `${property.availableUnits} of ${property.totalUnits} units available`
                    : levelLabel;
                  const feedPhotos = houseMosaicPhotos(property);
                  return (
                    <article
                      className={`sf-feed-card${property.id === selectedId ? ' is-selected' : ''}${property.id === hoveredId ? ' is-hovered' : ''}`}
                      key={property.id}
                      onMouseEnter={() => setHoveredId(property.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      onFocus={() => setHoveredId(property.id)}
                      onBlur={() => setHoveredId(null)}
                      onClick={(event) => {
                        if (event.target.closest('a, button')) return;
                        toggleSelected(property.id);
                      }}
                    >
                      <header className="sf-feed-card-head">
                        {property.avatar_url ? (
                          <img className="sf-feed-avatar" src={property.avatar_url} alt="" loading="lazy" />
                        ) : (
                          <span className="sf-feed-avatar sf-feed-avatar-fallback" aria-hidden="true">{initialsFor(property.house_name)}</span>
                        )}
                        <div className="sf-feed-identity">
                          <Link className="sf-feed-name" to={`/property/${property.id}`} aria-label={`View ${property.house_name}`}>
                            {property.house_name}
                          </Link>
                          <span className="sf-feed-location">{property.barangay || property.address || 'Mati, Davao Oriental'}</span>
                        </div>
                        <span className="sf-feed-time">
                          <time dateTime={property.created_at || undefined}>{timeAgo(property.created_at)}</time>
                        </span>
                      </header>
                      <p className="sf-feed-desc">{property.description || 'Student accommodation near DOrSU.'}</p>
                      <div className="sf-feed-media">
                        <PhotoMosaic
                          photos={feedPhotos}
                          aspect="4 / 3"
                          placeholderLabel="No photos yet"
                          onOpen={(index) => setFeedViewer({ photos: feedPhotos, index, title: property.house_name })}
                        />
                        <span className={`sf-feed-badge level-${level}`} aria-label={`Availability: ${levelLabel}`}>
                          <i aria-hidden="true" />{badgeText}
                        </span>
                      </div>
                      <div className="sf-feed-meta">
                        <span>{property.rooms?.length ? `${property.rooms.length} room option${property.rooms.length === 1 ? '' : 's'}` : 'Room details available'}</span>
                        <span aria-hidden="true">·</span>
                        {property.ratingCount > 0 ? (
                          <span className="sf-feed-rating">
                            <Star size={14} fill="currentColor" aria-hidden="true" />
                            {property.ratingAverage.toFixed(1)} ({property.ratingCount} review{property.ratingCount === 1 ? '' : 's'})
                          </span>
                        ) : (
                          <span>No ratings yet</span>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{availabilityText}</span>
                      </div>
                      {facilities.length > 0 && (
                        <div className="sf-feed-facilities">
                          <span className="facility-label">Property Facilities</span>
                          <div className="sf-feed-facility-chips">
                            {facilities.map((name) => <span className="facility-chip" key={name}>{name}</span>)}
                            {allFacilities.length > 3 && (
                              <span className="facility-chip sf-more-chip">+${allFacilities.length - 3} more</span>
                            )}
                          </div>
                        </div>
                      )}
                      <div className="sf-feed-actions">
                        {isRenter ? (
                          <button
                            type="button"
                            className={`sf-feed-action-btn${isFavorite ? ' is-saved' : ''}`}
                            onClick={() => toggleFavorite(property)}
                            aria-pressed={isFavorite}
                            aria-label={isFavorite ? `Remove ${property.house_name} from favorites` : `Save ${property.house_name} to favorites`}
                          >
                            <Heart size={16} fill={isFavorite ? 'currentColor' : 'none'} aria-hidden="true" />
                            {isFavorite ? 'Saved' : 'Save'}
                          </button>
                        ) : (
                          <Link
                            className="sf-feed-action-btn"
                            to="/login"
                            aria-label={`Log in to save ${property.house_name} to favorites`}
                          >
                            <Heart size={16} aria-hidden="true" /> Save
                          </Link>
                        )}
                        <button
                          type="button"
                          className="sf-feed-action-btn"
                          onClick={() => showOnMap(property.id)}
                          disabled={!property.hasCoordinates}
                          title={property.hasCoordinates ? 'Show on map' : `${property.house_name} has no saved location yet`}
                        >
                          <Navigation size={15} aria-hidden="true" />
                          {property.hasCoordinates ? 'Show on map' : 'Location not set'}
                        </button>
                        <Link
                          className="sf-view-rooms-btn"
                          to={`/property/${property.id}`}
                          aria-label={`View rooms at ${property.house_name}`}
                        >
                          View rooms
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </section>

      {feedViewer && (
        <PhotoViewer
          photos={feedViewer.photos.map((p) => p.src)}
          index={feedViewer.index}
          title={feedViewer.title}
          onClose={() => setFeedViewer(null)}
          onNavigate={(index) => setFeedViewer((v) => (v ? { ...v, index } : v))}
        />
      )}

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
