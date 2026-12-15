import { friendlyError } from '../lib/errorMessage';
import { cssVar } from '../lib/theme';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  MapPin,
  Search,
  Crosshair,
  Save,
  X,
  Building2,
  Plus,
  PencilLine,
  Trash2,
  BedDouble,
  Check,
  FileCheck2,
  ShieldAlert,
  Sparkles,
  BarChart3,
  LayoutDashboard,
  ListChecks,
  Wrench,
  Users,
  Layers,
  ImagePlus,
  ImageOff,
  ChevronLeft,
  ChevronRight,
  Star,
} from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useConfirm } from '../components/ConfirmDialog';
import Notice from '../components/Notice';
import RoomPhotoUploader from '../components/RoomPhotoUploader';
import { fetchRoomPhotos } from '../lib/roomPhotos';
import { ownerTotals, roomAvailability } from '../lib/analytics';
import { DORSU_CENTER, formatDistance, hasValidCoordinates, haversineKm, initialsFor, parseCoordinatePair } from '../lib/map';
import '../styles/discover-map.css';

const MATI_CENTER = [6.9547, 126.2166];
const OSM_TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const SATELLITE_TILE_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const SATELLITE_ATTRIBUTION = 'Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics';

function LocationPicker({ property = null, initialPoint = null, onClose, onSaved, onPick = null }) {
  const pickMode = typeof onPick === 'function';
  const mapNode = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const baseLayerRef = useRef(null);
  const manualTimerRef = useRef(null);
  const searchAbortRef = useRef(null);
  const skipSearchRef = useRef(false);
  const manualActiveRef = useRef(false);
  const [point, setPoint] = useState(
    initialPoint || (property && hasValidCoordinates(property)
      ? [Number(property.latitude), Number(property.longitude)] : null)
  );
  const [query, setQuery] = useState(property?.address || property?.barangay || 'Mati, Davao Oriental');
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [satellite, setSatellite] = useState(false);
  const [latInput, setLatInput] = useState(point ? point[0].toFixed(6) : '');
  const [lngInput, setLngInput] = useState(point ? point[1].toFixed(6) : '');
  const [coordError, setCoordError] = useState('');

  useEffect(() => {
    if (!mapNode.current || mapRef.current) return;
    const map = L.map(mapNode.current, { center: point || MATI_CENTER, zoom: point ? 16 : 14 });
    const baseLayer = L.tileLayer(OSM_TILE_URL, { attribution: OSM_ATTRIBUTION, maxZoom: 19 }).addTo(map);
    baseLayerRef.current = baseLayer;
    L.circleMarker(DORSU_CENTER, { radius: 8, color: cssVar('--surface-raised', '#FFFFFF'), weight: 3, fillColor: cssVar('--brand-green', '#14532D'), fillOpacity: 1 })
      .addTo(map)
      .bindPopup('DOrSU Main Campus (reference point)');
    map.on('click', event => setPoint([event.latlng.lat, event.latlng.lng]));
    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 120);
    return () => { map.remove(); mapRef.current = null; markerRef.current = null; baseLayerRef.current = null; };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (point) {
      if (markerRef.current) {
        markerRef.current.setLatLng(point);
      } else {
        markerRef.current = L.marker(point, { draggable: true }).addTo(map).bindPopup('Selected property location — drag to adjust');
        markerRef.current.on('dragend', () => {
          const latlng = markerRef.current.getLatLng();
          setPoint([latlng.lat, latlng.lng]);
        });
      }
      map.setView(point, Math.max(map.getZoom(), 15));
    } else if (markerRef.current) {
      markerRef.current.remove();
      markerRef.current = null;
    }
    if (!manualActiveRef.current) {
      setLatInput(point ? point[0].toFixed(6) : '');
      setLngInput(point ? point[1].toFixed(6) : '');
    }
  }, [point]);

  // Debounced Nominatim autocomplete (max ~1 request per 650 ms, aborted
  // when superseded) so typing stays polite to the free usage policy.
  useEffect(() => {
    if (skipSearchRef.current) { skipSearchRef.current = false; return undefined; }
    const term = query.trim();
    if (term.length < 3) { setSuggestions([]); return undefined; }
    const timer = setTimeout(async () => {
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(term + ', Mati, Davao Oriental, Philippines')}`;
        const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal });
        if (!response.ok) return;
        const results = await response.json();
        setSuggestions(Array.isArray(results) ? results : []);
        setShowSuggestions(true);
      } catch (error) {
        if (error.name !== 'AbortError') setSuggestions([]);
      }
    }, 650);
    return () => { clearTimeout(timer); searchAbortRef.current?.abort(); };
  }, [query]);

  function selectSuggestion(suggestion) {
    setPoint([Number(suggestion.lat), Number(suggestion.lon)]);
    skipSearchRef.current = true;
    setQuery(suggestion.display_name.split(',').slice(0, 3).join(','));
    setSuggestions([]);
    setShowSuggestions(false);
  }

  async function searchPlace(event) {
    event.preventDefault();
    if (suggestions.length && showSuggestions) { selectSuggestion(suggestions[0]); return; }
    if (!query.trim()) return;
    setSearching(true); setMessage('');
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(query + ', Mati, Davao Oriental, Philippines')}`;
      const response = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('Location search is temporarily unavailable.');
      const results = await response.json();
      if (!results.length) throw new Error('No matching place found. Move the map and select the exact location instead.');
      setPoint([Number(results[0].lat), Number(results[0].lon)]);
    } catch (error) { console.error('[Workspace:searchPlace]', error); setMessage(friendlyError(error, 'Location search is temporarily unavailable.')); }
    finally { setSearching(false); }
  }

  function onManualChange(kind, value) {
    const nextLat = kind === 'lat' ? value : latInput;
    const nextLng = kind === 'lng' ? value : lngInput;
    if (kind === 'lat') setLatInput(value); else setLngInput(value);
    const { point: parsed, error } = parseCoordinatePair(nextLat, nextLng);
    setCoordError(error && nextLat.trim() && nextLng.trim() ? error : '');
    if (parsed) {
      clearTimeout(manualTimerRef.current);
      manualTimerRef.current = setTimeout(() => setPoint(parsed), 400);
    }
  }

  function toggleLayer() {
    const map = mapRef.current;
    if (!map || !baseLayerRef.current) return;
    const next = !satellite;
    map.removeLayer(baseLayerRef.current);
    const layer = L.tileLayer(next ? SATELLITE_TILE_URL : OSM_TILE_URL, {
      attribution: next ? SATELLITE_ATTRIBUTION : OSM_ATTRIBUTION,
      maxZoom: 19,
    }).addTo(map);
    baseLayerRef.current = layer;
    setSatellite(next);
  }

  function useCurrentLocation() {
    if (!navigator.geolocation) { setMessage('Your browser does not support location access.'); return; }
    navigator.geolocation.getCurrentPosition(
      result => setPoint([result.coords.latitude, result.coords.longitude]),
      () => setMessage('Location access was denied or unavailable.'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function saveLocation() {
    if (!point) { setMessage('Select a point on the map first.'); return; }
    if (pickMode) { onPick(point); onClose(); return; }
    setSaving(true); setMessage('');
    try {
      const { data, error } = await supabase.from('boarding_houses')
        .update({ latitude: point[0], longitude: point[1] })
        .eq('id', property.id).select('id,latitude,longitude').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('The location was not saved. Check that you own this listing and try again.');
      onSaved(property.id, point);
      onClose();
    } catch (error) { console.error('[Workspace:saveLocation]', error); setMessage(friendlyError(error, 'Unable to save this location.')); }
    finally { setSaving(false); }
  }

  return <div className="sf-location-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="sf-location-dialog" role="dialog" aria-modal="true" aria-labelledby="sf-location-title">
      <header><div><span className="eyebrow">PROPERTY LOCATION</span><h2 id="sf-location-title">{pickMode ? 'Pick the property on the map' : 'Set map location'}</h2><p>{property ? property.house_name : 'Choose the exact building location'}</p></div><button className="iconbtn" onClick={onClose} aria-label="Close"><X /></button></header>
      <div className="sf-location-search-wrap">
        <form className="sf-location-search" onSubmit={searchPlace}><Search size={18}/><input value={query} onChange={e => { setQuery(e.target.value); setShowSuggestions(true); }} onFocus={() => setShowSuggestions(true)} onBlur={() => setTimeout(() => setShowSuggestions(false), 150)} placeholder="Search a street, landmark, or barangay" aria-label="Search for a place"/><button className="btn ghost" disabled={searching}>{searching ? 'Searching…' : 'Find'}</button></form>
        {showSuggestions && suggestions.length > 0 && (
          <ul className="sf-location-suggestions" role="listbox" aria-label="Location suggestions">
            {suggestions.map((suggestion, index) => (
              <li key={suggestion.place_id ?? index}>
                <button type="button" role="option" aria-selected="false" onMouseDown={event => { event.preventDefault(); selectSuggestion(suggestion); }}>{suggestion.display_name}</button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="sf-location-map" ref={mapNode} />
      <div className="sf-location-coords">
        <label>Latitude<input value={latInput} onChange={e => onManualChange('lat', e.target.value)} onFocus={() => { manualActiveRef.current = true; }} onBlur={() => { manualActiveRef.current = false; }} inputMode="decimal" placeholder="6.933300" aria-label="Latitude" /></label>
        <label>Longitude<input value={lngInput} onChange={e => onManualChange('lng', e.target.value)} onFocus={() => { manualActiveRef.current = true; }} onBlur={() => { manualActiveRef.current = false; }} inputMode="decimal" placeholder="126.252800" aria-label="Longitude" /></label>
        <button className="btn ghost" type="button" onClick={toggleLayer} aria-pressed={satellite}><Layers size={16}/> {satellite ? 'Standard map' : 'Satellite'}</button>
      </div>
      {coordError && <p className="sf-location-message" role="alert">{coordError}</p>}
      <div className="sf-location-actions"><button className="btn ghost" type="button" onClick={useCurrentLocation}><Crosshair size={16}/> Use my location</button><span>{point ? `${point[0].toFixed(6)}, ${point[1].toFixed(6)} · ${formatDistance(haversineKm(point, DORSU_CENTER))} from DOrSU` : 'Click the map to place a pin'}</span><button className="btn primary" type="button" onClick={saveLocation} disabled={!point || saving || Boolean(coordError)}><Save size={16}/>{pickMode ? 'Use this location' : saving ? 'Saving…' : 'Save location'}</button></div>
      {message && <p className="sf-location-message" role="alert">{message}</p>}
      <small className="sf-location-hint">Click the map, drag the pin, or type coordinates. Choose the actual property entrance or building location — the dark marker is DOrSU for reference.</small>
    </section>
  </div>;
}

function AddListing({ onClose, onCreated }) {
  const { user } = useAuth();
  const [form, setForm] = useState({
    houseName: '',
    description: '',
    address: '',
    barangay: '',
    contactNumber: '',
    genderPolicy: 'coed',
    roomName: '',
    pricingType: 'per_room',
    price: '',
    capacity: 1,
    totalUnits: 1
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [locationPoint, setLocationPoint] = useState(null);
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);

  function updateForm(event) {
    const { name, value } = event.target;
    setForm(current => ({ ...current, [name]: value }));
  }

  async function submit(event) {
    event.preventDefault();
    if (!user || !supabase) return;
    if (form.roomName.trim() && !form.price) {
      setMessage('Enter a price when adding an initial room option.');
      return;
    }
    setSaving(true);
    setMessage('');

    try {
      const { data: house, error: houseError } = await supabase
        .from('boarding_houses')
        .insert({
          owner_id: user.id,
          house_name: form.houseName.trim(),
          description: form.description.trim() || null,
          address: form.address.trim(),
          barangay: form.barangay.trim() || null,
          contact_number: form.contactNumber.trim() || null,
          gender_policy: form.genderPolicy,
          listing_status: 'active',
          ...(locationPoint ? { latitude: locationPoint[0], longitude: locationPoint[1] } : {})
        })
        .select('*,rooms(*)')
        .single();

      if (houseError) throw houseError;

      let createdRooms = [];
      if (form.roomName.trim() && form.price) {
        const { data: roomData, error: roomError } = await supabase
          .from('rooms')
          .insert({
            house_id: house.id,
            room_name: form.roomName.trim(),
            pricing_type: form.pricingType,
            price: Number(form.price),
            capacity: Number(form.capacity),
            total_units: Number(form.totalUnits)
          })
          .select('*')
          .single();
        if (roomError) throw roomError;
        if (roomData) createdRooms = [roomData];
      }

      onCreated({ ...house, rooms: createdRooms });
      onClose();
    } catch (error) {
      console.error('[Workspace:createListing]', error);
      setMessage(friendlyError(error, 'Unable to create this boarding house.'));
    } finally {
      setSaving(false);
    }
  }

  return <div className="sf-location-backdrop" role="presentation" onMouseDown={event => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section className="sf-owner-dialog" role="dialog" aria-modal="true" aria-labelledby="sf-add-listing-title">
      <header>
        <div>
          <span className="eyebrow">NEW BOARDING HOUSE</span>
          <h2 id="sf-add-listing-title">Post a property</h2>
        </div>
        <button className="iconbtn" type="button" onClick={onClose} aria-label="Close"><X /></button>
      </header>
      <form className="sf-owner-form" onSubmit={submit}>
        <div className="sf-owner-form-grid">
          <label>
            Boarding house name
            <input name="houseName" value={form.houseName} onChange={updateForm} minLength={2} maxLength={160} required />
          </label>
          <label>
            Property contact number
            <input name="contactNumber" value={form.contactNumber} onChange={updateForm} maxLength={30} />
          </label>
          <label className="sf-owner-field-full">
            Complete address
            <input name="address" value={form.address} onChange={updateForm} minLength={5} required />
          </label>
          <label>
            Barangay
            <input name="barangay" value={form.barangay} onChange={updateForm} />
          </label>
          <label>
            Gender policy
            <select name="genderPolicy" value={form.genderPolicy} onChange={updateForm}>
              <option value="coed">Co-ed</option>
              <option value="male_only">Male only</option>
              <option value="female_only">Female only</option>
            </select>
          </label>
          <label className="sf-owner-field-full">
            Description
            <textarea name="description" value={form.description} onChange={updateForm} rows={4} maxLength={5000} />
          </label>
        </div>

        <div className="sf-owner-room-heading">
          <b>Initial room option</b>
          <small>Optional — you can add or manage rooms later.</small>
        </div>
        <div className="sf-owner-form-grid">
          <label>
            Room name
            <input name="roomName" value={form.roomName} onChange={updateForm} placeholder="e.g. Standard Room" />
          </label>
          <label>
            Pricing type
            <select name="pricingType" value={form.pricingType} onChange={updateForm}>
              <option value="per_room">Per room</option>
              <option value="per_head">Per head</option>
              <option value="bed_spacer">Bed spacer</option>
            </select>
          </label>
          <label>
            Price
            <input name="price" type="number" value={form.price} onChange={updateForm} min="1" step="0.01" />
          </label>
          <label>
            Capacity
            <input name="capacity" type="number" value={form.capacity} onChange={updateForm} min="1" />
          </label>
          <label>
            Total units
            <input name="totalUnits" type="number" value={form.totalUnits} onChange={updateForm} min="1" />
          </label>
        </div>

        <div className="sf-owner-room-heading">
          <b>Property location</b>
          <small>Optional now — you can also set it after posting. A pin helps students find you on the map.</small>
        </div>
        <div className="sf-location-chosen">
          <span>{locationPoint ? `${locationPoint[0].toFixed(6)}, ${locationPoint[1].toFixed(6)} · ${formatDistance(haversineKm(locationPoint, DORSU_CENTER))} from DOrSU` : 'No map pin yet'}</span>
          <span className="sf-location-chosen-actions">
            <button className="btn ghost" type="button" onClick={() => setLocationPickerOpen(true)} disabled={saving}><MapPin size={16}/>{locationPoint ? 'Change on map' : 'Pick on map'}</button>
            {locationPoint && <button className="btn ghost" type="button" onClick={() => setLocationPoint(null)} disabled={saving}>Clear</button>}
          </span>
        </div>

        {message && <p className="sf-location-message" role="alert">{message}</p>}
        <div className="sf-owner-dialog-actions">
          <button className="btn ghost" type="button" onClick={onClose} disabled={saving}>Cancel</button>
          <button className="btn primary" type="submit" disabled={saving}><Plus size={16}/>{saving ? 'Posting…' : 'Post boarding house'}</button>
        </div>
      </form>
      {locationPickerOpen && <LocationPicker initialPoint={locationPoint} onPick={setLocationPoint} onClose={() => setLocationPickerOpen(false)} />}
    </section>
  </div>;
}

// Property photo manager (audit F-08): uploads go to the public
// `property-photos` bucket at {house_id}/{file}; rows live in house_photos
// and drive the gallery order on the property page. The first photo by
// sort_order is the gallery cover; "Set cover" also mirrors the public URL
// into boarding_houses.cover_image for cards that read that column.
function photoPublicUrl(imagePath) {
  if (!imagePath) return '';
  if (/^https?:\/\//i.test(imagePath)) return imagePath;
  if (!supabase) return imagePath;
  const { data } = supabase.storage.from('property-photos').getPublicUrl(imagePath);
  return data?.publicUrl || imagePath;
}

function PhotoManager({ property }) {
  const { confirm } = useConfirm();
  const [photos, setPhotos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const fileInputRef = useRef(null);

  async function loadPhotos() {
    if (!supabase) { setLoading(false); return; }
    const { data, error: loadError } = await supabase
      .from('house_photos')
      .select('id,house_id,image_path,sort_order')
      .eq('house_id', property.id)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (loadError) {
      setError(friendlyError(loadError, 'Unable to load property photos.'));
    } else {
      setPhotos(data || []);
    }
    setLoading(false);
  }

  useEffect(() => { loadPhotos(); }, [property.id]);

  async function handleUpload(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !supabase) return;
    setError(''); setNotice('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Photos must be JPG, PNG or WebP images.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Each photo must be 5 MB or smaller.');
      return;
    }
    setBusyId('upload');
    try {
      const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type] || 'jpg';
      const path = `${property.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from('property-photos')
        .upload(path, file, { contentType: file.type });
      if (uploadError) {
        throw new Error(/bucket not found/i.test(uploadError.message)
          ? 'Photo storage is not set up yet. Run supabase/property_photos_storage_migration.sql, then try again.'
          : uploadError.message);
      }
      const nextOrder = photos.reduce((max, p) => Math.max(max, p.sort_order || 0), 0) + 1;
      const { error: insertError } = await supabase
        .from('house_photos')
        .insert({ house_id: property.id, image_path: path, sort_order: nextOrder });
      if (insertError) {
        await supabase.storage.from('property-photos').remove([path]).catch(() => {});
        throw insertError;
      }
      setNotice('Photo added to the gallery.');
      await loadPhotos();
    } catch (err) {
      setError(friendlyError(err, 'Unable to upload that photo.'));
    } finally {
      setBusyId('');
    }
  }

  async function persistOrder(nextPhotos) {
    const updates = nextPhotos.map((p, i) => ({ id: p.id, sort_order: i + 1 }));
    const { error: updateError } = await supabase
      .from('house_photos')
      .upsert(updates, { onConflict: 'id' });
    if (updateError) throw updateError;
    setPhotos(nextPhotos.map((p, i) => ({ ...p, sort_order: i + 1 })));
  }

  async function movePhoto(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= photos.length) return;
    const next = [...photos];
    [next[index], next[target]] = [next[target], next[index]];
    setBusyId(photos[index].id);
    setError('');
    try { await persistOrder(next); }
    catch (err) { setError(friendlyError(err, 'Unable to reorder photos.')); await loadPhotos(); }
    finally { setBusyId(''); }
  }

  async function setCover(photo) {
    setBusyId(photo.id);
    setError(''); setNotice('');
    try {
      const url = photoPublicUrl(photo.image_path);
      const { error: updateError } = await supabase
        .from('boarding_houses')
        .update({ cover_image: url })
        .eq('id', property.id);
      if (updateError) throw updateError;
      setNotice('Cover photo updated.');
      await loadPhotos();
    } catch (err) {
      setError(friendlyError(err, 'Unable to set the cover photo.'));
    } finally { setBusyId(''); }
  }

  async function deletePhoto(photo) {
    const ok = await confirm({
      title: 'Delete this photo?',
      message: 'The photo will be removed from your property gallery.',
      confirmLabel: 'Delete photo',
      danger: true,
    });
    if (!ok) return;
    setBusyId(photo.id);
    setError(''); setNotice('');
    try {
      const { error: deleteError } = await supabase
        .from('house_photos')
        .delete()
        .eq('id', photo.id);
      if (deleteError) throw deleteError;
      if (!/^https?:\/\//i.test(photo.image_path)) {
        await supabase.storage.from('property-photos').remove([photo.image_path]).catch(() => {});
      }
      setNotice('Photo deleted.');
      await loadPhotos();
    } catch (err) {
      setError(friendlyError(err, 'Unable to delete that photo.'));
    } finally { setBusyId(''); }
  }

  return (
    <section aria-label="Property photos">
      <div className="sf-owner-room-heading">
        <b>Property photos</b>
        <small>Shown in the gallery on your property page, in order. The first photo is the gallery cover.</small>
      </div>
      {error && <p className="sf-location-message" role="alert">{error}</p>}
      {notice && <p className="sf-location-message" role="status">{notice}</p>}
      {loading ? (
        <p>Loading photos…</p>
      ) : photos.length === 0 ? (
        <p className="sf-photo-empty">No photos yet. Add photos of the rooms, common areas and exterior.</p>
      ) : (
        <div className="sf-photo-grid">
          {photos.map((photo, index) => (
            <figure key={photo.id} className="sf-photo-card">
              <img src={photoPublicUrl(photo.image_path)} alt={`Property photo ${index + 1}`} loading="lazy" />
              <figcaption>
                <span>{index === 0 ? 'Cover' : `Photo ${index + 1}`}</span>
                <span className="sf-photo-actions">
                  <button type="button" className="btn ghost" disabled={busyId === photo.id || index === 0} onClick={() => movePhoto(index, -1)} aria-label="Move photo earlier"><ChevronLeft size={15} /></button>
                  <button type="button" className="btn ghost" disabled={busyId === photo.id || index === photos.length - 1} onClick={() => movePhoto(index, 1)} aria-label="Move photo later"><ChevronRight size={15} /></button>
                  <button type="button" className="btn ghost" disabled={busyId === photo.id} onClick={() => setCover(photo)} aria-label="Set as cover photo"><Star size={15} /> Cover</button>
                  <button type="button" className="btn ghost danger" disabled={busyId === photo.id} onClick={() => deletePhoto(photo)} aria-label="Delete photo"><Trash2 size={15} /></button>
                </span>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      <div className="sf-photo-upload-row">
        <button type="button" className="btn ghost" disabled={busyId === 'upload'} onClick={() => fileInputRef.current?.click()}>
          <ImagePlus size={16} /> {busyId === 'upload' ? 'Uploading…' : 'Add photo'}
        </button>
        <small>JPG, PNG or WebP, up to 5 MB each.</small>
        <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="sf-avatar-input" aria-label="Upload property photo" onChange={handleUpload} />
      </div>
    </section>
  );
}

function EditListing({ property, onClose, onUpdated }) {
  const { user } = useAuth();
  const [form, setForm] = useState({
    houseName: property.house_name || '',
    description: property.description || '',
    address: property.address || '',
    barangay: property.barangay || '',
    contactNumber: property.contact_number || '',
    genderPolicy: property.gender_policy || 'coed',
    listingStatus: property.listing_status === 'hidden' ? 'hidden' : 'active',
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [locationPoint, setLocationPoint] = useState(
    hasValidCoordinates(property) ? [Number(property.latitude), Number(property.longitude)] : null
  );
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState(property.avatar_url || '');
  const [avatarError, setAvatarError] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  function updateForm(event) {
    const { name, value } = event.target;
    setForm(current => ({ ...current, [name]: value }));
  }

  function handleAvatarChange(event) {
    const file = event.target.files?.[0];
    setAvatarError('');
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setAvatarError('Profile picture must be a JPG, PNG or WebP image.');
      event.target.value = '';
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setAvatarError('Profile picture must be 2 MB or smaller.');
      event.target.value = '';
      return;
    }
    if (avatarPreview.startsWith('blob:')) URL.revokeObjectURL(avatarPreview);
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  }

  function clearAvatar() {
    if (avatarPreview.startsWith('blob:')) URL.revokeObjectURL(avatarPreview);
    setAvatarFile(null);
    setAvatarPreview('');
    setAvatarError('');
  }

  async function uploadAvatar() {
    if (!avatarFile) return null;
    if (!user) throw new Error('Profile picture: please sign in again before uploading.');
    const byType = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
    const ext = byType[avatarFile.type] || 'jpg';
    const path = `${user.id}/${property.id}-${Date.now()}.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from('house-avatars')
      .upload(path, avatarFile, { contentType: avatarFile.type, upsert: true });
    if (uploadError) {
      throw new Error(`Profile picture could not be uploaded (${uploadError.message}). Run supabase/house_avatar_migration.sql, then try again.`);
    }
    const { data } = supabase.storage.from('house-avatars').getPublicUrl(path);
    return data.publicUrl;
  }

  async function submit(event) {
    event.preventDefault();
    if (!supabase) return;
    setSaving(true);
    setMessage('');

    try {
      const payload = {
        house_name: form.houseName.trim(),
        description: form.description.trim() || null,
        address: form.address.trim(),
        barangay: form.barangay.trim() || null,
        contact_number: form.contactNumber.trim() || null,
        gender_policy: form.genderPolicy,
      };
      if (['active', 'hidden'].includes(property.listing_status)) {
        payload.listing_status = form.listingStatus;
      }
      // Avatar column is only touched when the owner picks/removes a
      // picture, so saving keeps working on projects where
      // house_avatar_migration.sql has not been run yet.
      if (avatarFile) {
        setUploadingAvatar(true);
        try {
          payload.avatar_url = await uploadAvatar();
        } finally {
          setUploadingAvatar(false);
        }
      } else if (!avatarPreview && property.avatar_url) {
        payload.avatar_url = null;
      }
      if (locationPoint) {
        payload.latitude = locationPoint[0];
        payload.longitude = locationPoint[1];
      } else if (hasValidCoordinates(property)) {
        payload.latitude = null;
        payload.longitude = null;
      }

      const { data, error } = await supabase
        .from('boarding_houses')
        .update(payload)
        .eq('id', property.id)
        .select('*')
        .single();

      if (error) throw error;
      onUpdated(data);
      onClose();
    } catch (error) {
      console.error('[Workspace:updateListing]', error);
      setMessage(friendlyError(error, 'Unable to update this property.'));
    } finally {
      setSaving(false);
    }
  }

  return <div className="sf-location-backdrop" role="presentation" onMouseDown={event => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section className="sf-owner-dialog" role="dialog" aria-modal="true" aria-labelledby="sf-edit-listing-title">
      <header>
        <div>
          <span className="eyebrow">UPDATE PROPERTY</span>
          <h2 id="sf-edit-listing-title">Edit {property.house_name}</h2>
        </div>
        <button className="iconbtn" type="button" onClick={onClose} aria-label="Close"><X /></button>
      </header>
      <form className="sf-owner-form" onSubmit={submit}>
        <div className="sf-owner-form-grid">
          <label>
            Boarding house name
            <input name="houseName" value={form.houseName} onChange={updateForm} minLength={2} maxLength={160} required />
          </label>
          <label>
            Property contact number
            <input name="contactNumber" value={form.contactNumber} onChange={updateForm} maxLength={30} />
          </label>
          <label className="sf-owner-field-full">
            Complete address
            <input name="address" value={form.address} onChange={updateForm} minLength={5} required />
          </label>
          <label>
            Barangay
            <input name="barangay" value={form.barangay} onChange={updateForm} />
          </label>
          <label>
            Gender policy
            <select name="genderPolicy" value={form.genderPolicy} onChange={updateForm}>
              <option value="coed">Co-ed</option>
              <option value="male_only">Male only</option>
              <option value="female_only">Female only</option>
            </select>
          </label>
          {['active', 'hidden'].includes(property.listing_status) && (
            <label>
              Visibility status
              <select name="listingStatus" value={form.listingStatus} onChange={updateForm}>
                <option value="active">Active (Visible to students)</option>
                <option value="hidden">Hidden (Draft / Unlisted)</option>
              </select>
            </label>
          )}
          <label className="sf-owner-field-full">
            Description
            <textarea name="description" value={form.description} onChange={updateForm} rows={4} maxLength={5000} />
          </label>
        </div>

        <div className="sf-owner-room-heading">
          <b>Profile picture</b>
          <small>Shown beside your house name on the landing page, profile row and feed. Square images work best.</small>
        </div>
        <div className="sf-avatar-editor">
          {avatarPreview ? (
            <img className="sf-avatar-editor-preview" src={avatarPreview} alt="Boarding house profile picture preview" />
          ) : (
            <span className="sf-avatar-editor-preview sf-avatar-editor-fallback" aria-hidden="true">{initialsFor(property.house_name)}</span>
          )}
          <div className="sf-avatar-editor-actions">
            <label className="btn ghost sf-avatar-upload-btn">
              Upload picture
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sf-avatar-input"
                aria-label="Upload boarding house profile picture"
                onChange={handleAvatarChange}
              />
            </label>
            {(avatarPreview || avatarFile) && (
              <button className="btn ghost" type="button" onClick={clearAvatar} disabled={saving}>Remove</button>
            )}
            <small>{uploadingAvatar ? 'Uploading on save…' : 'JPG, PNG or WebP, up to 2 MB.'}</small>
          </div>
          {avatarError && <p className="sf-location-message" role="alert">{avatarError}</p>}
        </div>

        <PhotoManager property={property} />

        <div className="sf-owner-room-heading">
          <b>Map location</b>
          <small>Students see this pin on the interactive map.</small>
        </div>
        <div className="sf-location-chosen">
          <span>{locationPoint ? `${locationPoint[0].toFixed(6)}, ${locationPoint[1].toFixed(6)} · ${formatDistance(haversineKm(locationPoint, DORSU_CENTER))} from DOrSU` : 'No map pin yet'}</span>
          <span className="sf-location-chosen-actions">
            <button className="btn ghost" type="button" onClick={() => setLocationPickerOpen(true)} disabled={saving}><MapPin size={16}/>{locationPoint ? 'Change on map' : 'Pick on map'}</button>
            {locationPoint && <button className="btn ghost" type="button" onClick={() => setLocationPoint(null)} disabled={saving}>Clear</button>}
          </span>
        </div>

        {message && <p className="sf-location-message" role="alert">{message}</p>}
        <div className="sf-owner-dialog-actions">
          <button className="btn ghost" type="button" onClick={onClose} disabled={saving}>Cancel</button>
          <button className="btn primary" type="submit" disabled={saving}><Save size={16}/>{saving ? 'Saving…' : 'Save changes'}</button>
        </div>
      </form>
      {locationPickerOpen && <LocationPicker property={property} initialPoint={locationPoint} onPick={setLocationPoint} onClose={() => setLocationPickerOpen(false)} />}
    </section>
  </div>;
}

function ManageRooms({ property, onClose, onRoomsChanged }) {
  const { confirm } = useConfirm();
  const [rooms, setRooms] = useState(property.rooms || []);
  const [editingRoomId, setEditingRoomId] = useState('');
  const [form, setForm] = useState({
    roomName: '',
    pricingType: 'per_room',
    price: '',
    capacity: 1,
    totalUnits: 1,
    externalOccupiedUnits: 0,
  });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [roomPhotos, setRoomPhotos] = useState({});
  const [photoState, setPhotoState] = useState({ count: 0, uploading: false });
  const [uploaderSession, setUploaderSession] = useState(0);
  const uploaderRef = useRef(null);

  // Room photos for cover thumbnails. Tolerates the room_photos table
  // not existing yet (migration #21 unapplied) — rooms just show the
  // placeholder thumb.
  useEffect(() => {
    let live = true;
    (async () => {
      const map = await fetchRoomPhotos((property.rooms || []).map((r) => r.id));
      if (live) setRoomPhotos(map);
    })();
    return () => { live = false; };
  }, [property]);

  async function refreshRoomPhotos(roomIds) {
    const map = await fetchRoomPhotos(roomIds);
    setRoomPhotos((current) => {
      const next = { ...current };
      for (const id of roomIds) {
        if (map[id]) next[id] = map[id];
        else delete next[id];
      }
      return next;
    });
  }

  function resetForm() {
    setEditingRoomId('');
    setUploaderSession((s) => s + 1);
    setForm({
      roomName: '',
      pricingType: 'per_room',
      price: '',
      capacity: 1,
      totalUnits: 1,
      externalOccupiedUnits: 0,
    });
  }

  async function startEdit(room) {
    await refreshRoomPhotos([room.id]);
    setEditingRoomId(room.id);
    setUploaderSession((s) => s + 1);
    setMessage('');
    setForm({
      roomName: room.room_name,
      pricingType: room.pricing_type,
      price: String(room.price),
      capacity: room.capacity,
      totalUnits: room.total_units,
      externalOccupiedUnits: room.external_occupied_units || 0,
    });
  }

  async function saveRoom(event) {
    event.preventDefault();
    if (!supabase) return;
    if (photoState.uploading) {
      setMessage('Please wait for the photo uploads to finish.');
      return;
    }
    if (!photoState.count) {
      setMessage('Add at least one photo — every room post needs a picture.');
      return;
    }
    setBusy(true);
    setMessage('');

    try {
      const payload = {
        house_id: property.id,
        room_name: form.roomName.trim(),
        pricing_type: form.pricingType,
        price: Number(form.price),
        capacity: Number(form.capacity),
        total_units: Number(form.totalUnits),
        external_occupied_units: Number(form.externalOccupiedUnits),
      };

      let savedRoom;
      if (editingRoomId) {
        const { data, error } = await supabase
          .from('rooms')
          .update(payload)
          .eq('id', editingRoomId)
          .select('*')
          .single();
        if (error) throw error;
        savedRoom = data;
        const nextRooms = rooms.map(r => (r.id === editingRoomId ? data : r));
        setRooms(nextRooms);
        onRoomsChanged(property.id, nextRooms);
      } else {
        const { data, error } = await supabase
          .from('rooms')
          .insert(payload)
          .select('*')
          .single();
        if (error) throw error;
        savedRoom = data;
        const nextRooms = [...rooms, data];
        setRooms(nextRooms);
        onRoomsChanged(property.id, nextRooms);
      }

      // Upload staged photos and persist their order for the saved room.
      // On failure the room stays saved and the form stays open (now in
      // edit mode for a new room) so photos can be retried in place.
      try {
        await uploaderRef.current?.uploadStagedAndPersist(savedRoom.id);
      } catch (photoError) {
        if (!editingRoomId) setEditingRoomId(savedRoom.id);
        await refreshRoomPhotos([savedRoom.id]);
        setMessage(`Room saved, but its photos could not be uploaded (${friendlyError(photoError, 'upload failed')}). Press Retry on the photo, or save again.`);
        return;
      }
      await refreshRoomPhotos([savedRoom.id]);
      resetForm();
    } catch (error) {
      console.error('[Workspace:saveRoom]', error);
      setMessage(friendlyError(error, 'Unable to save room option.'));
    } finally {
      setBusy(false);
    }
  }

  async function deleteRoom(room) {
    await confirm({
      title: 'Delete this room option?',
      tone: 'danger',
      confirmLabel: 'Delete room option',
      message: (<><strong>{room.room_name}</strong> will be removed from {property.house_name}. This cannot be undone.</>),
      action: async () => {
        setBusy(true);
        setMessage('');
        try {
          const paths = (roomPhotos[room.id] || []).map((p) => p.storage_path).filter(Boolean);
          if (paths.length) {
            await supabase.storage.from('property-photos').remove(paths).catch(() => {});
          }
          const { error } = await supabase.from('rooms').delete().eq('id', room.id);
          if (error) throw error;
          const nextRooms = rooms.filter(r => r.id !== room.id);
          setRooms(nextRooms);
          onRoomsChanged(property.id, nextRooms);
          if (editingRoomId === room.id) resetForm();
        } catch (error) {
          console.error('[Workspace:deleteRoom]', error);
          setMessage(friendlyError(error, 'Unable to delete room option.'));
        } finally {
          setBusy(false);
        }
      },
    });
  }

  return <div className="sf-location-backdrop" role="presentation" onMouseDown={event => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section className="sf-owner-dialog" role="dialog" aria-modal="true" aria-labelledby="sf-manage-rooms-title">
      <header>
        <div>
          <span className="eyebrow">ROOM INVENTORY</span>
          <h2 id="sf-manage-rooms-title">Manage rooms · {property.house_name}</h2>
        </div>
        <button className="iconbtn" type="button" onClick={onClose} aria-label="Close"><X /></button>
      </header>

      <div className="sf-owner-form">
        {message && <p className="sf-location-message" role="alert">{message}</p>}

        {rooms.length > 0 ? (
          <div className="roomlist">
            {rooms.map(room => (
              <div className="roomrow" key={room.id}>
                {roomPhotos[room.id]?.[0]?.url ? (
                  <img className="sf-room-thumb" src={roomPhotos[room.id][0].url} alt="" loading="lazy" />
                ) : (
                  <span className="sf-room-thumb sf-room-thumb-empty" aria-hidden="true"><ImageOff size={18} /></span>
                )}
                <div>
                  <b>{room.room_name}</b>
                  <small>
                    ₱{Number(room.price).toLocaleString('en-PH')} · {room.pricing_type.replaceAll('_', ' ')} · Capacity {room.capacity} · {room.total_units} total units ({room.external_occupied_units || 0} occupied)
                  </small>
                </div>
                <div className="sf-owner-listing-actions">
                  <button type="button" className="btn ghost" disabled={busy} onClick={() => startEdit(room)}>
                    <PencilLine size={15} /> Edit
                  </button>
                  <button type="button" className="btn ghost" disabled={busy} onClick={() => deleteRoom(room)}>
                    <Trash2 size={15} /> Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">No room options configured yet. Add one below so students can request reservations.</p>
        )}

        <form onSubmit={saveRoom} className="sf-owner-form" style={{ padding: 0 }}>
          <div className="sf-owner-room-heading">
            <b>{editingRoomId ? 'Edit room option' : 'Add new room option'}</b>
          </div>
          <div className="sf-owner-form-grid">
            <label>
              Room name
              <input
                value={form.roomName}
                onChange={e => setForm(c => ({ ...c, roomName: e.target.value }))}
                placeholder="e.g. Solo Fan Room"
                required
              />
            </label>
            <label>
              Pricing type
              <select
                value={form.pricingType}
                onChange={e => setForm(c => ({ ...c, pricingType: e.target.value }))}
              >
                <option value="per_room">Per room</option>
                <option value="per_head">Per head</option>
                <option value="bed_spacer">Bed spacer</option>
              </select>
            </label>
            <label>
              Price (₱)
              <input
                type="number"
                min="1"
                step="0.01"
                value={form.price}
                onChange={e => setForm(c => ({ ...c, price: e.target.value }))}
                required
              />
            </label>
            <label>
              Capacity (persons)
              <input
                type="number"
                min="1"
                value={form.capacity}
                onChange={e => setForm(c => ({ ...c, capacity: e.target.value }))}
                required
              />
            </label>
            <label>
              Total units
              <input
                type="number"
                min="1"
                value={form.totalUnits}
                onChange={e => setForm(c => ({ ...c, totalUnits: e.target.value }))}
                required
              />
            </label>
            <label>
              Externally occupied units
              <input
                type="number"
                min="0"
                max={form.totalUnits}
                value={form.externalOccupiedUnits}
                onChange={e => setForm(c => ({ ...c, externalOccupiedUnits: e.target.value }))}
                required
              />
            </label>
          </div>
          <div className="sf-owner-room-heading">
            <b>Room photos</b>
            <small>Required — every room post needs at least one picture. Up to 6 photos; the first is the cover.</small>
          </div>
          <RoomPhotoUploader
            ref={uploaderRef}
            propertyId={property.id}
            roomId={editingRoomId || null}
            existingPhotos={editingRoomId ? (roomPhotos[editingRoomId] || []) : []}
            sessionKey={uploaderSession}
            disabled={busy}
            onItemsChange={setPhotoState}
          />
          <div className="sf-owner-dialog-actions">
            {editingRoomId && (
              <button type="button" className="btn ghost" disabled={busy} onClick={resetForm}>
                Cancel edit
              </button>
            )}
            <button type="submit" className="btn primary" disabled={busy || photoState.uploading}>
              <Plus size={16} /> {busy ? 'Saving…' : photoState.uploading ? 'Uploading photos…' : editingRoomId ? 'Update room' : 'Add room'}
            </button>
          </div>
        </form>
      </div>
    </section>
  </div>;
}

function FacilitiesManager({ property, onClose }) {
  const [amenities, setAmenities] = useState([]);
  const [selected, setSelected] = useState(new Set());
  const [busyId, setBusyId] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let live = true;
    async function load() {
      if (!supabase) return;
      const [{ data: all, error: e1 }, { data: links, error: e2 }] = await Promise.all([
        supabase.from('amenities').select('*').order('amenity_name'),
        supabase.from('house_amenities').select('amenity_id').eq('house_id', property.id),
      ]);
      if (!live) return;
      if (e1) setMessage(e1.message);
      else if (e2) setMessage(e2.message);
      else {
        setAmenities(all || []);
        setSelected(new Set((links || []).map((l) => l.amenity_id)));
      }
    }
    load();
    return () => { live = false; };
  }, [property.id]);

  async function toggle(amenity) {
    if (!supabase || busyId) return;
    setBusyId(amenity.id); setMessage('');
    const has = selected.has(amenity.id);
    const { error } = has
      ? await supabase.from('house_amenities').delete().eq('house_id', property.id).eq('amenity_id', amenity.id)
      : await supabase.from('house_amenities').insert({ house_id: property.id, amenity_id: amenity.id });
    setBusyId('');
    if (error) { console.error('[Workspace:toggleFacility]', error); setMessage(friendlyError(error, 'Unable to update facilities.')); return; }
    setSelected((current) => {
      const next = new Set(current);
      if (has) next.delete(amenity.id); else next.add(amenity.id);
      return next;
    });
  }

  return <div className="sf-location-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="sf-owner-dialog" role="dialog" aria-modal="true" aria-labelledby="sf-facilities-title">
      <header>
        <div><span className="eyebrow">PROPERTY FACILITIES</span><h2 id="sf-facilities-title">Facilities · {property.house_name}</h2></div>
        <button className="iconbtn" type="button" onClick={onClose} aria-label="Close"><X /></button>
      </header>
      <p className="muted">Toggle the facilities shown to students on your public listing. Changes save immediately through database policies.</p>
      {message && <p className="sf-location-message" role="alert">{message}</p>}
      {amenities.length ? <div className="sf-facility-grid">
        {amenities.map((a) => (
          <label key={a.id} className="sf-facility-chip">
            <input type="checkbox" checked={selected.has(a.id)} disabled={busyId === a.id} onChange={() => toggle(a)} />
            {a.amenity_name}
          </label>
        ))}
      </div> : <p className="muted">No facilities are defined in the database yet. Ask an administrator to add entries to the amenities table.</p>}
    </section>
  </div>;
}

export default function Workspace({ role }) {
  const { user, profile } = useAuth();
  const { confirm } = useConfirm();
  const location = useLocation();
  const navigate = useNavigate();
  const ownerSection = location.pathname.replace('/owner', '').split('/')[1] || 'overview';
  const [rows, setRows] = useState([]);
  const [stats, setStats] = useState({});
  const [reports, setReports] = useState([]);
  const [allHouses, setAllHouses] = useState([]);
  const [ownerReservations, setOwnerReservations] = useState([]);
  const [users, setUsers] = useState([]);
  const [managingFacilities, setManagingFacilities] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editingLocation, setEditingLocation] = useState(null);
  const [editingListing, setEditingListing] = useState(null);
  const [managingRooms, setManagingRooms] = useState(null);
  const [addingListing, setAddingListing] = useState(false);

  useEffect(() => {
    if (!supabase || !user) return;
    let live = true;
    async function load() {
      setError('');
      if (role === 'owner') {
        const { data, error } = await supabase
          .from('boarding_houses')
          .select('*,rooms(*)')
          .eq('owner_id', user.id)
          .order('created_at', { ascending: false });
        if (!live) return;
        if (error) setError(friendlyError(error));
        setRows(data || []);
        setStats({ properties: data?.length || 0 });
        const { data: resData } = await supabase
          .from('reservations')
          .select('id,status,requested_quantity,room_id')
          .in('room_id', (data || []).flatMap((h) => (h.rooms || []).map((r) => r.id)));
        if (live) setOwnerReservations(resData || []);
      } else if (role === 'admin') {
        const names = ['profiles', 'boarding_houses', 'reservations', 'reports'];
        const [
          countResults,
          pendingAppsResult,
          reportsResult,
          housesResult,
        ] = await Promise.all([
          Promise.all(names.map(table => supabase.from(table).select('*', { count: 'exact', head: true }))),
          supabase.from('owner_applications').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
          supabase.from('reports').select('*').order('created_at', { ascending: false }).limit(25),
          supabase.from('boarding_houses').select('id,house_name,barangay,listing_status,created_at').order('created_at', { ascending: false }).limit(25),
        ]);
        if (!live) return;
        const baseStats = Object.fromEntries(names.map((name, index) => [name, countResults[index].count || 0]));
        setStats({
          pending_applications: pendingAppsResult.count || 0,
          ...baseStats,
        });
        if (reportsResult.error) { console.error('[Workspace:loadReports]', reportsResult.error); setError(friendlyError(reportsResult.error, 'Unable to load reports.')); }
        else setReports(reportsResult.data || []);
        const { data: usersData } = await supabase.from('profiles')
          .select('id,full_name,email,phone,role,account_status,created_at')
          .order('created_at', { ascending: false }).limit(50);
        if (live) setUsers(usersData || []);
        if (housesResult.error) { console.error('[Workspace:loadHouses]', housesResult.error); setError(friendlyError(housesResult.error, 'Unable to load listings.')); }
        else setAllHouses(housesResult.data || []);
      }
    }
    load();
    return () => { live = false; };
  }, [role, user]);

  // Deep link from the public-page composer (/owner/rooms?new=1&house=<id>):
  // open the room form for that house (or the first house) once rows load,
  // then clear the params so closing the dialog doesn't reopen it.
  useEffect(() => {
    if (role !== 'owner' || ownerSection !== 'rooms' || managingRooms) return;
    const params = new URLSearchParams(location.search);
    if (params.get('new') !== '1' || !rows.length) return;
    const target = rows.find((house) => house.id === params.get('house')) || rows[0];
    setManagingRooms(target);
    params.delete('new');
    params.delete('house');
    const query = params.toString();
    navigate(`${location.pathname}${query ? `?${query}` : ''}`, { replace: true });
  }, [role, ownerSection, location.search, location.pathname, rows, managingRooms, navigate]);

  function handleSaved(id, point) {
    setRows(current => current.map(row => row.id === id ? { ...row, latitude: point[0], longitude: point[1] } : row));
  }

  function handleCreated(house) {
    setRows(current => [house, ...current]);
    setStats(current => ({ ...current, properties: (current.properties || 0) + 1 }));
    setNotice('Boarding house published.');
  }

  function handleUpdated(updatedHouse) {
    setRows(current => current.map(row => row.id === updatedHouse.id ? { ...row, ...updatedHouse } : row));
    setNotice('Boarding house details updated.');
  }

  function handleRoomsChanged(houseId, nextRooms) {
    setRows(current => current.map(row => row.id === houseId ? { ...row, rooms: nextRooms } : row));
  }

  async function deleteListing(house) {
    await confirm({
      title: 'Delete this listing?',
      tone: 'danger',
      confirmLabel: 'Delete listing',
      message: (<><strong>{house.house_name}</strong> will be permanently deleted, along with its room options. <strong>This cannot be undone.</strong></>),
      action: async () => {
        setError('');
        setNotice('');
        const { error } = await supabase.from('boarding_houses').delete().eq('id', house.id);
        if (error) {
          setError(friendlyError(error));
          return;
        }
        setRows(current => current.filter(row => row.id !== house.id));
        setStats(current => ({ ...current, properties: Math.max(0, (current.properties || 1) - 1) }));
        setNotice(`"${house.house_name}" was deleted.`);
      },
    });
  }

  async function updateReportStatus(reportId, reportStatus) {
    setError('');
    setNotice('');
    const { error } = await supabase
      .from('reports')
      .update({ report_status: reportStatus })
      .eq('id', reportId);
    if (error) {
      setError(friendlyError(error));
      return;
    }
    setReports(current => current.map(r => (r.id === reportId ? { ...r, report_status: reportStatus } : r)));
    setNotice(`Report marked as ${reportStatus}.`);
  }

  async function updateHouseStatus(houseId, listingStatus) {
    setError('');
    setNotice('');
    const { error } = await supabase
      .from('boarding_houses')
      .update({ listing_status: listingStatus })
      .eq('id', houseId);
    if (error) {
      setError(friendlyError(error));
      return;
    }
    setAllHouses(current => current.map(h => (h.id === houseId ? { ...h, listing_status: listingStatus } : h)));
    setNotice(`Listing status updated to ${listingStatus}.`);
  }

  const totals = useMemo(() => ownerTotals(rows, ownerReservations), [rows, ownerReservations]);

  return <section className="section">
    <div className="sectionhead"><div><span className="eyebrow">{role === 'owner' ? 'OWNER WORKSPACE' : 'PLATFORM ADMINISTRATION'}</span><h1>{role === 'owner' ? 'Manage your properties' : 'StayFinder overview'}</h1><p className="muted">Welcome, {profile?.full_name || 'user'}.</p></div></div>
    {error && <Notice type="error">{error}</Notice>}
    {notice && <Notice type="success">{notice}</Notice>}
    {role === 'owner' ? <>
      <nav className="sf-owner-nav" aria-label="Owner workspace sections">
        <NavLink to="/owner" end><LayoutDashboard size={16}/>Overview</NavLink>
        <NavLink to="/owner/listings"><ListChecks size={16}/>Your Listings</NavLink>
        <NavLink to="/owner/manage"><Wrench size={16}/>Manage Your Properties</NavLink>
        <NavLink to="/owner/rooms"><BedDouble size={16}/>Room Management</NavLink>
        <NavLink to="/owner/reservations"><FileCheck2 size={16}/>Reservations{totals.pendingRequests ? ` (${totals.pendingRequests} pending)` : ''}</NavLink>
        <NavLink to="/owner/analytics"><BarChart3 size={16}/>Analytics</NavLink>
      </nav>

      {(ownerSection === 'overview' || !['listings', 'manage', 'rooms'].includes(ownerSection)) && <>
        <div className="statgrid">
          <div className="stat"><small>Total properties</small><b>{totals.properties}</b></div>
          <div className="stat"><small>Active listings</small><b>{totals.activeListings}</b></div>
          <div className="stat"><small>Total rooms</small><b>{totals.rooms}</b></div>
          <div className="stat"><small>Available units</small><b>{totals.availableUnits}</b></div>
          <div className="stat"><small>Occupied units</small><b>{totals.occupiedUnits}</b></div>
          <div className="stat"><small>Pending requests</small><b>{totals.pendingRequests}</b></div>
        </div>
        <div className="sf-quick-actions">
          <button className="btn primary" type="button" onClick={() => setAddingListing(true)}><Plus size={16}/>Post boarding house</button>
          <Link className="btn ghost" to="/owner/manage">Manage properties</Link>
          <Link className="btn ghost" to="/owner/rooms">Room inventory</Link>
          <Link className="btn ghost" to="/owner/reservations">Review requests</Link>
          <Link className="btn ghost" to="/owner/analytics">View analytics</Link>
        </div>
        {!rows.length && !error && <div className="empty"><Building2 size={28}/><h3>No properties yet</h3><p>Your approved owner account can manage property listings here.</p></div>}
      </>}

      {ownerSection === 'listings' && <div className="sf-theme-listings">
        <div className="sectionhead compact"><h2>Your Listings</h2><span className="muted">Public-facing view of how students see your properties.</span></div>
        {rows.map(house => (
          <article className="listrow sf-owner-listing sf-listing-readonly" key={house.id}>
            <div>
              <b>{house.house_name}</b>
              <small>{house.address} · {house.listing_status} · {house.rooms?.length || 0} room option{house.rooms?.length === 1 ? '' : 's'}</small>
              <small className={house.latitude != null && house.longitude != null ? 'sf-location-saved' : 'sf-location-missing'}>{house.latitude != null && house.longitude != null ? 'Map location saved' : 'No map location set'}</small>
            </div>
            <div className="sf-owner-listing-actions"><Link className="btn ghost" to={`/property/${house.id}`}>View public page</Link></div>
          </article>
        ))}
        {!rows.length && !error && <div className="empty"><Building2 size={28}/><h3>No listings yet</h3><p>Post a boarding house from Manage Your Properties.</p></div>}
      </div>}

      {ownerSection === 'manage' && <div className="sf-theme-manage">
        <div className="sectionhead compact">
          <h2>Manage Your Properties</h2>
          <div className="sf-owner-heading-actions">
            <span className="muted">Edit details, rooms, facilities, map pins and visibility.</span>
            <button className="btn primary" type="button" onClick={() => setAddingListing(true)}><Plus size={16}/>Post boarding house</button>
          </div>
        </div>
        {rows.map(house => (
          <article className="listrow sf-owner-listing sf-manage-row" key={house.id}>
            <div>
              <b>{house.house_name}</b>
              <small>{house.address} · {house.listing_status} · {house.rooms?.length || 0} room option{house.rooms?.length === 1 ? '' : 's'}</small>
            </div>
            <div className="sf-owner-listing-actions">
              <button className="btn ghost" type="button" onClick={() => setEditingListing(house)}><PencilLine size={16}/>Edit</button>
              <button className="btn ghost" type="button" onClick={() => setManagingRooms(house)}><BedDouble size={16}/>Rooms</button>
              <button className="btn ghost" type="button" onClick={() => setManagingFacilities(house)}><Sparkles size={16}/>Facilities</button>
              <button className="btn ghost" type="button" onClick={() => setEditingLocation(house)}><MapPin size={16}/>{house.latitude != null && house.longitude != null ? 'Update pin' : 'Set pin'}</button>
              <Link className="btn ghost" to={`/property/${house.id}`}>View</Link>
              <button className="btn ghost" type="button" onClick={() => deleteListing(house)} aria-label={`Delete ${house.house_name}`}><Trash2 size={16}/></button>
            </div>
          </article>
        ))}
        {!rows.length && !error && <div className="empty"><Building2 size={28}/><h3>No properties yet</h3><p>Use “Post boarding house” to create your first listing.</p></div>}
      </div>}

      {ownerSection === 'rooms' && <div>
        <div className="sectionhead compact"><h2>Room Management</h2><span className="muted">Availability is computed from room units and reservation records.</span></div>
        {rows.map(house => (
          <div key={house.id} className="sf-room-group">
            <h3>{house.house_name}</h3>
            {(house.rooms || []).length ? house.rooms.map(room => {
              const a = roomAvailability(room, ownerReservations);
              return <article className="listrow sf-owner-listing" key={room.id}>
                <div><b>{room.room_name}</b>
                  <small>₱{Number(room.price).toLocaleString('en-PH')} · {String(room.pricing_type).replaceAll('_', ' ')} · Capacity {room.capacity}</small>
                  <small>{a.availableUnits} of {a.totalUnits} units available · {a.occupiedUnits} occupied{a.pendingRequests ? ` · ${a.pendingRequests} pending request(s)` : ''}</small>
                </div>
                <strong className={a.availableUnits > 0 ? 'sf-avail-yes' : 'sf-avail-no'}>{a.availableUnits > 0 ? 'Available' : 'Full'}</strong>
              </article>;
            }) : <p className="muted">No rooms yet for this property.</p>}
            <button className="btn ghost" type="button" onClick={() => setManagingRooms(house)}><BedDouble size={16}/>Add / edit rooms</button>
          </div>
        ))}
        {!rows.length && !error && <div className="empty"><BedDouble size={28}/><h3>No properties yet</h3><p>Rooms become available after you post a property.</p></div>}
      </div>}
    </> : <>
      <div className="statgrid">
        {Object.entries(stats).map(([key, value]) => (
          <div className="stat" key={key}>
            <small>{key.replaceAll('_', ' ')}</small>
            <b>{value}</b>
          </div>
        ))}
      </div>

      <div className="admin-owner-applications-link">
        <h2>Owner Verification Queue</h2>
        <p className="muted">
          Review submitted identity documents, proof of ownership, and property photos before granting Boarding House Owner access.
        </p>
        <Link className="btn primary" to="/admin/owner-applications">
          <FileCheck2 size={16} /> Review Owner Applications ({stats.pending_applications || 0} pending)
        </Link>
      </div>

      <div className="sectionhead compact">
        <div>
          <h2><Users size={18} style={{ verticalAlign: 'middle' }} /> User Accounts</h2>
          <p className="muted">Accounts read directly from profiles. Roles can only change through trusted database operations, never from this list.</p>
        </div>
      </div>
      {users.length ? <div className="sf-table-scroll"><table className="sf-analytics-table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Joined</th></tr></thead><tbody>
        {users.map(u => <tr key={u.id}><td>{u.full_name}</td><td>{u.email}</td><td>{u.role}</td><td>{u.account_status}</td><td>{u.created_at ? new Date(u.created_at).toLocaleDateString('en-PH') : ''}</td></tr>)}
      </tbody></table></div> : <div className="empty"><h3>No user accounts visible</h3><p>Profiles permitted by RLS will appear here.</p></div>}

      <div className="sectionhead compact">
        <div>
          <h2>Reports & Moderation</h2>
          <p className="muted">Review user-submitted reports and update their investigation status.</p>
        </div>
      </div>
      {reports.length ? reports.map(report => (
        <div className="listrow sf-owner-listing" key={report.id}>
          <div>
            <b>{report.reason} <small style={{ display: 'inline' }}>({report.target_type})</small></b>
            <small>{report.details || 'No additional details provided.'}</small>
            <small>Status: <strong>{report.report_status}</strong> · {new Date(report.created_at).toLocaleDateString()}</small>
          </div>
          <div className="sf-owner-listing-actions">
            {report.report_status !== 'investigating' && (
              <button type="button" className="btn ghost" onClick={() => updateReportStatus(report.id, 'investigating')}>
                <ShieldAlert size={15} /> Investigate
              </button>
            )}
            {report.report_status !== 'resolved' && (
              <button type="button" className="btn primary" onClick={() => updateReportStatus(report.id, 'resolved')}>
                <Check size={15} /> Resolve
              </button>
            )}
            {report.report_status !== 'dismissed' && (
              <button type="button" className="btn ghost" onClick={() => updateReportStatus(report.id, 'dismissed')}>
                Dismiss
              </button>
            )}
          </div>
        </div>
      )) : <div className="empty"><h3>No reports submitted</h3><p>User reports will appear here for moderation.</p></div>}

      <div className="sectionhead compact">
        <div>
          <h2>Property Listings Moderation</h2>
          <p className="muted">Activate, hide, or suspend published boarding house listings.</p>
        </div>
      </div>
      {allHouses.length ? allHouses.map(house => (
        <div className="listrow sf-owner-listing" key={house.id}>
          <div>
            <b>{house.house_name}</b>
            <small>{house.barangay || 'Mati'} · Status: <strong>{house.listing_status}</strong></small>
          </div>
          <div className="sf-owner-listing-actions">
            <Link className="btn ghost" to={`/property/${house.id}`}>View</Link>
            {house.listing_status !== 'active' && (
              <button type="button" className="btn ghost" onClick={() => updateHouseStatus(house.id, 'active')}>
                Activate
              </button>
            )}
            {house.listing_status !== 'suspended' && (
              <button type="button" className="btn ghost" onClick={() => updateHouseStatus(house.id, 'suspended')}>
                Suspend
              </button>
            )}
          </div>
        </div>
      )) : <div className="empty"><h3>No listings yet</h3><p>Published boarding houses will appear here.</p></div>}
    </>}
    {editingLocation && <LocationPicker property={editingLocation} onClose={() => setEditingLocation(null)} onSaved={handleSaved}/>}
    {editingListing && <EditListing property={editingListing} onClose={() => setEditingListing(null)} onUpdated={handleUpdated}/>}
    {managingRooms && <ManageRooms property={managingRooms} onClose={() => setManagingRooms(null)} onRoomsChanged={handleRoomsChanged}/>}
    {managingFacilities && <FacilitiesManager property={managingFacilities} onClose={() => setManagingFacilities(null)}/>}
    {addingListing && <AddListing onClose={() => setAddingListing(false)} onCreated={handleCreated}/>}
  </section>;
}

export function OwnerReservations() {
  const { user } = useAuth();
  const { confirm } = useConfirm();
  const [rows, setRows] = useState([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [propertyFilter, setPropertyFilter] = useState('all');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [decidingId, setDecidingId] = useState('');

  async function loadReservations() {
    if (!supabase || !user) {
      setLoading(false);
      return;
    }

    const { data, error } = await supabase
      .from('reservations')
      .select(`
        id,
        status,
        payment_status,
        requested_quantity,
        move_in_date,
        renter_name_snapshot,
        renter_message,
        created_at,
        room:rooms(
          room_name,
          boarding_house:boarding_houses!inner(
            id,
            house_name,
            owner_id
          )
        )
      `)
      .eq('room.boarding_house.owner_id', user.id)
      .order('created_at', { ascending: false });

    if (error) setError(friendlyError(error));
    else setRows(data || []);
    setLoading(false);
  }

  useEffect(() => {
    let active = true;
    async function init() {
      if (!supabase || !user) {
        if (active) setLoading(false);
        return;
      }
      await loadReservations();
    }
    init();
    return () => { active = false; };
  }, [user]);

  async function decideReservation(reservation, approve) {
    const actionLabel = approve ? 'approve' : 'reject';
    await confirm({
      title: approve ? 'Approve this reservation request?' : 'Reject this reservation request?',
      tone: approve ? 'success' : 'danger',
      confirmLabel: approve ? 'Approve reservation' : 'Reject reservation',
      message: approve
        ? <><strong>{reservation.renter_name_snapshot || 'The renter'}</strong>'s request will be approved and they will be notified.</>
        : <><strong>{reservation.renter_name_snapshot || 'The renter'}</strong>'s request will be rejected and they will be notified.</>,
      action: async () => {
        setDecidingId(reservation.id);
        setError('');
        setNotice('');
        try {
          const { error } = await supabase.rpc('owner_decide_reservation', {
            p_reservation_id: reservation.id,
            p_approve: approve,
          });
          if (error) throw error;
          setNotice(`Reservation request ${approve ? 'approved' : 'rejected'}.`);
          await loadReservations();
        } catch (err) {
          setError(err.message || `Unable to ${actionLabel} this reservation.`);
        } finally {
          setDecidingId('');
        }
      },
    });
  }

  const propertyNames = [...new Set(rows.map((r) => r.room?.boarding_house?.house_name).filter(Boolean))];
  const visibleRows = rows.filter((r) => {
    const haystack = `${r.renter_name_snapshot || ''} ${r.room?.room_name || ''} ${r.room?.boarding_house?.house_name || ''}`.toLowerCase();
    if (query.trim() && !haystack.includes(query.trim().toLowerCase())) return false;
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (propertyFilter !== 'all' && r.room?.boarding_house?.house_name !== propertyFilter) return false;
    return true;
  });
  const hasFilters = query.trim() || statusFilter !== 'all' || propertyFilter !== 'all';

  return <section className="section">
    <span className="eyebrow">OWNER WORKSPACE</span>
    <h1>Reservation requests</h1>
    <p className="muted">Review and approve or reject reservation requests for your properties. Pending requests need your decision first.</p>
    {!loading && rows.length > 0 && <div className="sf-filter-bar">
      <label>Search renter, room or property
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. student name or room" />
      </label>
      <label>Status
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">All statuses</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="awaiting_payment">Awaiting payment</option>
          <option value="confirmed">Confirmed</option>
          <option value="rejected">Rejected</option>
          <option value="cancelled">Cancelled</option>
          <option value="completed">Completed</option>
        </select>
      </label>
      <label>Property
        <select value={propertyFilter} onChange={(e) => setPropertyFilter(e.target.value)}>
          <option value="all">All properties</option>
          {propertyNames.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      {hasFilters && <button type="button" className="btn ghost" onClick={() => { setQuery(''); setStatusFilter('all'); setPropertyFilter('all'); }}>Clear filters</button>}
    </div>}
    {error && <Notice type="error">{error}</Notice>}
    {notice && <Notice type="success">{notice}</Notice>}
    {loading ? <div className="state">Loading reservations…</div> : rows.length ? (visibleRows.length ? visibleRows.map(reservation =>
      <div className="listrow sf-owner-listing" key={reservation.id}>
        <div>
          <b>{reservation.room?.boarding_house?.house_name || 'Property reservation'}</b>
          <small>
            {reservation.room?.room_name || 'Room not specified'} · Qty {reservation.requested_quantity || 1} · {reservation.status} · Move-in: {reservation.move_in_date || 'Not specified'}
          </small>
          {reservation.renter_name_snapshot && (
            <small>Student: {reservation.renter_name_snapshot}{reservation.renter_message ? ` — "${reservation.renter_message}"` : ''}</small>
          )}
        </div>
        <div className="sf-owner-listing-actions">
          {reservation.status === 'pending' ? (
            <>
              <button
                type="button"
                className="btn primary"
                disabled={decidingId === reservation.id}
                onClick={() => decideReservation(reservation, true)}
              >
                <Check size={15} /> {decidingId === reservation.id ? 'Working…' : 'Approve'}
              </button>
              <button
                type="button"
                className="btn ghost"
                disabled={decidingId === reservation.id}
                onClick={() => decideReservation(reservation, false)}
              >
                <X size={15} /> Reject
              </button>
            </>
          ) : (
            <span>{reservation.payment_status || reservation.status}</span>
          )}
        </div>
      </div>
    ) : <div className="empty"><h3>No reservations match your filters</h3><p>Try a different search, status, or property.</p><button type="button" className="btn primary" onClick={() => { setQuery(''); setStatusFilter('all'); setPropertyFilter('all'); }}>Clear filters</button></div>) : <div className="empty"><h3>No reservations yet</h3><p>Reservation requests for your properties will appear here.</p></div>}
  </section>;
}
