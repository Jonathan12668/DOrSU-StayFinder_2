import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  MapPin,
  SlidersHorizontal,
  ArrowUpRight,
  List,
  Map as MapIcon,
  LocateFixed,
  House
} from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import '../styles/discover-map.css';

import { supabase } from '../lib/supabase';
import Notice from '../components/Notice';

const MATI_CENTER = [6.9547, 126.2166];
const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

function hasValidCoordinates(property) {
  const latitude = Number(property.latitude);
  const longitude = Number(property.longitude);

  return property.latitude !== null
    && property.latitude !== undefined
    && property.longitude !== null
    && property.longitude !== undefined
    && Number.isFinite(latitude)
    && Number.isFinite(longitude)
    && latitude >= -90
    && latitude <= 90
    && longitude >= -180
    && longitude <= 180;
}

function createPopupContent(property) {
  // Build popup content with DOM text nodes so property data is never
  // interpreted as HTML.
  const container = document.createElement('div');
  container.className = 'stayfinder-map-popup';

  const title = document.createElement('strong');
  title.className = 'stayfinder-map-popup-title';
  title.textContent = property.house_name || 'Boarding house';
  container.appendChild(title);

  const location = document.createElement('p');
  location.className = 'stayfinder-map-popup-location';
  location.textContent = property.barangay || property.address || 'Mati, Davao Oriental';
  container.appendChild(location);

  const link = document.createElement('a');
  link.className = 'stayfinder-map-popup-link';
  link.href = `/property/${encodeURIComponent(property.id)}`;
  link.textContent = 'View property';
  container.appendChild(link);

  return container;
}

function PropertyMap({ properties }) {
  const mapElement = useRef(null);
  const mapInstance = useRef(null);
  const markersLayer = useRef(null);
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');

  useEffect(() => {
    if (!mapElement.current || mapInstance.current) return undefined;

    const map = L.map(mapElement.current, {
      center: MATI_CENTER,
      zoom: 14,
      scrollWheelZoom: false,
      zoomControl: true
    });

    L.tileLayer(OSM_TILE_URL, {
      attribution: OSM_ATTRIBUTION,
      maxZoom: 19
    }).addTo(map);

    mapInstance.current = map;
    markersLayer.current = L.featureGroup().addTo(map);

    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 150);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapInstance.current = null;
      markersLayer.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapInstance.current;
    const layer = markersLayer.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const visibleCoordinates = [];

    properties.filter(hasValidCoordinates).forEach(property => {
      const position = [Number(property.latitude), Number(property.longitude)];
      const marker = L.circleMarker(position, {
        radius: 10,
        color: '#ffffff',
        weight: 3,
        opacity: 1,
        fillColor: '#2563eb',
        fillOpacity: 0.96
      });

      marker.bindPopup(() => createPopupContent(property));
      marker.addTo(layer);
      visibleCoordinates.push(position);
    });

    if (visibleCoordinates.length === 1) {
      map.setView(visibleCoordinates[0], 16);
    } else if (visibleCoordinates.length > 1) {
      map.fitBounds(L.latLngBounds(visibleCoordinates), {
        padding: [36, 36],
        maxZoom: 16
      });
    } else {
      map.setView(MATI_CENTER, 14);
    }

    window.setTimeout(() => map.invalidateSize(), 80);
  }, [properties]);

  function locateMe() {
    if (!navigator.geolocation) { setLocationMessage('Location is not supported by this browser.'); return; }
    setLocating(true); setLocationMessage('');
    navigator.geolocation.getCurrentPosition(
      position => {
        const point = [position.coords.latitude, position.coords.longitude];
        mapInstance.current?.setView(point, 16);
        L.circleMarker(point, { radius: 8, color: '#fff', weight: 3, fillColor: '#16a34a', fillOpacity: 1 })
          .bindPopup('Your current location').addTo(mapInstance.current);
        setLocating(false);
      },
      error => { setLocationMessage(error.code === 1 ? 'Location permission was denied.' : 'Unable to determine your location.'); setLocating(false); },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }

  return (
    <div className="stayfinder-map-frame">
      <div
        className="stayfinder-property-map"
        ref={mapElement}
        aria-label="Map showing boarding house locations around Mati, Davao Oriental"
      />
      <div className="stayfinder-map-controls">
        <button type="button" className="stayfinder-map-locate" onClick={locateMe} disabled={locating}>
          <LocateFixed size={16} /> {locating ? 'Locating…' : 'My location'}
        </button>
        {locationMessage && <span role="status">{locationMessage}</span>}
      </div>
      <div className="stayfinder-map-attribution-note">Select a blue pin to view a property</div>
    </div>
  );
}

export default function Discover() {
  const [rows, setRows] = useState([]);
  const [areas, setAreas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState('map');
  const [retryCount, setRetryCount] = useState(0);

  const [q, setQ] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [barangay, setBarangay] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;

    async function load() {
      setLoading(true);
      setError('');

      if (!supabase) {
        setRows([]);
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

        setRows(listingResult.data || []);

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
        setRows([]);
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
            pricing_type
          ),
          house_photos (
            image_path
          ),
          house_amenities (
            amenities ( amenity_name )
          ),
          reviews (
            rating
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

  const mappedProperties = useMemo(
    () => rows.filter(hasValidCoordinates),
    [rows]
  );
  const propertiesWithoutCoordinates = rows.length - mappedProperties.length;

  function handleSearch(event) {
    event.preventDefault();
    setSearchTerm(q);
  }

  function clearFilters() {
    setQ('');
    setSearchTerm('');
    setBarangay('');
  }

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
          <span className="resultcount">{rows.length} properties</span>
        </div>

        <form className="filter-panel" onSubmit={handleSearch}>
          <div className="filter-grid">
            <label className="filter-field search-field">
              <span>Search property or location</span>
              <div className="input-icon">
                <Search size={18} />
                <input
                  value={q}
                  onChange={event => setQ(event.target.value)}
                  onBlur={() => setSearchTerm(q)}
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
          </div>
          <div className="filter-bottom">
            <span />
            <span />
            <button type="submit" className="reset-btn" disabled={loading}>
              <Search size={15} /> Search listings
            </button>
          </div>
        </form>

        {!supabase && (
          <Notice type="warning">
            Connect Supabase to load live property listings. Configure your environment variables first.
          </Notice>
        )}
        {error && <Notice type="error">{error}</Notice>}

        {(searchTerm || barangay) && (
          <div className="filter-summary">
            <span>
              {searchTerm && `Search: ${searchTerm}`}
              {searchTerm && barangay && ' · '}
              {barangay && `Barangay: ${barangay}`}
            </span>
            <button type="button" className="text-link" onClick={clearFilters}>
              Clear filters
            </button>
          </div>
        )}

        {loading ? (
          <div className="state">Loading properties…</div>
        ) : error ? (
          <div className="empty">
            <h3>Unable to load listings</h3>
            <p>Please check your connection and try again.</p>
            <button className="btn primary" onClick={() => setRetryCount(value => value + 1)}>
              Try again
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="empty">
            <div className="emptyicon">⌂</div>
            <h3>No listings found</h3>
            <p>
              Try another search or remove your filters. Published properties will appear here when available.
            </p>
            <button className="btn primary" onClick={clearFilters}>Clear search</button>
          </div>
        ) : (
          <>
            <div className="discover-view-toolbar">
              <div className="discover-view-copy">
                <strong>Find a place on the map</strong>
                <span>Choose a pin to preview a boarding house, or browse the property cards.</span>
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
              <div className="discover-map-layout">
                <div className="discover-map-main">
                  <PropertyMap properties={mappedProperties} />
                  {propertiesWithoutCoordinates > 0 && (
                    <div className="discover-map-notice" role="status">
                      <MapPin size={17} />
                      <span>
                        {propertiesWithoutCoordinates} {propertiesWithoutCoordinates === 1 ? 'property does' : 'properties do'} not have a saved map location yet, so {propertiesWithoutCoordinates === 1 ? 'it does' : 'they do'} not appear as pins.
                      </span>
                    </div>
                  )}
                </div>
                <aside className="discover-map-sidepanel">
                  <div className="discover-map-sidepanel-head">
                    <div>
                      <span className="eyebrow">MAPPED PROPERTIES</span>
                      <h3>{mappedProperties.length} locations</h3>
                    </div>
                    <MapPin size={20} />
                  </div>

                  {mappedProperties.length ? (
                    <div className="discover-map-property-list">
                      {mappedProperties.map(property => (
                        <Link
                          className="discover-map-property-item"
                          to={`/property/${property.id}`}
                          key={property.id}
                        >
                          <span className="discover-map-property-pin"><MapPin size={16} /></span>
                          <span className="discover-map-property-text">
                            <strong>{property.house_name}</strong>
                            <small>{property.barangay || property.address || 'Mati, Davao Oriental'}</small>
                          </span>
                          <ArrowUpRight size={17} />
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <div className="discover-map-empty">
                      <MapPin size={25} />
                      <strong>No mapped properties yet</strong>
                      <p>Listings will appear here when their owners save a location for the property.</p>
                    </div>
                  )}
                </aside>
              </div>
            ) : (
              <div className="propertygrid">
                {rows.map(property => {
                  const image = property.cover_image || property.house_photos?.[0]?.image_path;
                  const prices = (property.rooms || []).map((r) => Number(r.price)).filter((p) => p > 0);
                  const lowPrice = prices.length ? Math.min(...prices) : 0;
                  const facilities = (property.house_amenities || []).map((h) => h.amenities?.amenity_name).filter(Boolean).slice(0, 3);
                  return (
                    <article className="propertycard" key={property.id}>
                      <div className="propertyphoto">
                        {image ? (
                          <img src={image} alt={property.house_name} loading="lazy" />
                        ) : (
                          <div className="photo-placeholder">⌂</div>
                        )}
                        <span className="photo-label">Available listing</span>
                      </div>
                      <div className="propertybody">
                        <div className="propertylocation">
                          <MapPin size={14} />
                          {property.barangay || property.address || 'Mati, Davao Oriental'}
                        </div>
                        <h3>{property.house_name}</h3>
                        <p>{(property.description || 'Student accommodation near DOrSU.').slice(0, 115)}</p>
                        {facilities.length > 0 && (
                          <div className="property-facilities" aria-label="Property facilities">
                            {facilities.map((name) => <span className="facility-chip" key={name}>{name}</span>)}
                          </div>
                        )}
                        <div className="propertyfoot">
                          <span>
                            {property.rooms?.length
                              ? `${property.rooms.length} room option${property.rooms.length > 1 ? 's' : ''}`
                              : 'Room details available'}
                          </span>
                          {lowPrice > 0 && <strong>₱{lowPrice.toLocaleString('en-PH')}<small> /month</small></strong>}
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
    </>
  );
}
