import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, Link, useLocation, useNavigate } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  MapPin, Heart, CalendarDays, ArrowLeft, ShieldCheck, Star, Check, House, Users, Clock3, X,
  BedDouble, Car, ChevronLeft, ChevronRight, Droplets, Eye, KeyRound, LayoutGrid, Phone,
  Share2, Shirt, CookingPot, Wifi, Navigation, Flag, CheckCircle2,
} from 'lucide-react';
import { hasStayedThreeDays } from '../lib/rating';
import { assertPageSession } from '../lib/sessionGuard';
import { roomAvailability } from '../lib/analytics';
import { groupFacilities } from '../lib/facilities';
import { REVIEW_SORTS, sortReviews, summarizeReviews } from '../lib/propertyReviews';
import { DORSU_CENTER, DORSU_LABEL, formatDistance, haversineKm, routeToDorsuUrl } from '../lib/map';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import Notice from '../components/Notice';
import { friendlyError } from '../lib/errorMessage';
import { toast } from '../components/AdminToasts';
import ReservationSuccessDialog from '../components/ReservationSuccessDialog';
import {
  ACTIVE_RESERVATION_STATUSES, findActiveRequest, friendlyReservationError,
  isDuplicateReservationError, reservationStatusLabel,
} from '../lib/reservationRequest';
import PhotoViewer from '../components/PhotoViewer';
import PhotoMosaic from '../components/PhotoMosaic';
import { fetchRoomPhotos, roomMosaicPhotos } from '../lib/roomPhotos';

const money = n => `₱${Number(n || 0).toLocaleString('en-PH')}`;

const FACILITY_ICONS = {
  connectivity: Wifi,
  utilities: Droplets,
  kitchen: CookingPot,
  laundry: Shirt,
  security: ShieldCheck,
  shared: LayoutGrid,
  parking: Car,
  other: Check,
};

const REPORT_REASONS = [
  'Incorrect listing information',
  'Wrong location on the map',
  'Inappropriate or misleading photos',
  'Suspected scam or fake listing',
  'Inappropriate review content',
  'Other',
];

// Report dialog (audit F-14): signed-in users only; the reporter id always
// comes from the session, never from form state. Submits to public.reports
// (AdminReports queues it) after a duplicate-open-report pre-check.
function ReportDialog({ user, targetType, targetId, targetLabel, onClose, onReported }) {
  const [reason, setReason] = useState(targetType === 'review' ? 'Inappropriate review content' : 'Incorrect listing information');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (!reason) { setError('Please choose a reason.'); return; }
    if (details.length > 1500) { setError('Details must be 1500 characters or fewer.'); return; }
    if (!supabase || !user) { setError('Please sign in to submit a report.'); return; }
    setBusy(true);
    try {
      const { data: existing, error: dupError } = await supabase
        .from('reports')
        .select('id')
        .eq('reporter_id', user.id)
        .eq('target_id', targetId)
        .eq('report_status', 'open');
      if (dupError) throw dupError;
      if (existing?.length) {
        setError('You already have an open report for this item. An administrator will review it.');
        setBusy(false);
        return;
      }
      const { error: insertError } = await supabase.from('reports').insert({
        reporter_id: user.id,
        target_type: targetType,
        target_id: targetId,
        reason,
        details: details.trim() || null,
      });
      if (insertError) throw insertError;
      onReported();
    } catch (err) {
      setError(friendlyError(err, 'Unable to submit the report. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sf-admin-modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sf-admin-modal" role="dialog" aria-modal="true" aria-labelledby="sf-report-title">
        <button type="button" className="iconbtn" onClick={onClose} aria-label="Close report dialog"><X size={18} /></button>
        <h2 id="sf-report-title">Report this {targetLabel}</h2>
        <p className="muted">Reports go to StayFinder administrators for review. Please describe the problem factually.</p>
        <form className="form" onSubmit={submit}>
          <label>Reason
            <select value={reason} onChange={e => setReason(e.target.value)} required>
              {REPORT_REASONS.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
          <label>Details (optional)
            <textarea value={details} onChange={e => setDetails(e.target.value)} maxLength={1500} rows={4} placeholder="What seems wrong? Include dates, prices or wording you saw…" />
          </label>
          {error && <Notice type="error">{error}</Notice>}
          <div className="sf-owner-dialog-actions">
            <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Submitting…' : 'Submit report'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Stars({ value, size = 16 }) {
  return (
    <span className="sf-prop-stars" role="img" aria-label={`Rated ${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map(n => (
        <Star key={n} size={size} fill={n <= Math.round(value) ? 'currentColor' : 'none'} aria-hidden="true" />
      ))}
    </span>
  );
}

export default function Property() {
  const { id } = useParams();
  const { user, profile } = useAuth();
  const [h, setH] = useState(null);
  const [rooms, setRooms] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [room, setRoom] = useState('');
  const [date, setDate] = useState('');
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const [myActiveRequests, setMyActiveRequests] = useState([]);
  const [showSuccess, setShowSuccess] = useState(false);
  const [successDetail, setSuccessDetail] = useState(null);
  const submitLockRef = useRef(false);
  const submitBtnRef = useRef(null);
  const pendingBannerRef = useRef(null);
  const [saved, setSaved] = useState(false);
  const [myReservationId, setMyReservationId] = useState('');
  const [myRating, setMyRating] = useState(5);
  const [myComment, setMyComment] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewNotice, setReviewNotice] = useState('');
  const [showRatePopup, setShowRatePopup] = useState(false);
  const [hoverRating, setHoverRating] = useState(0);
  const [stayedThreeDays, setStayedThreeDays] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(null);
  const [roomViewer, setRoomViewer] = useState(null);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [descExpanded, setDescExpanded] = useState(false);
  const [reviewSort, setReviewSort] = useState('newest');
  const [shareNote, setShareNote] = useState('');
  const [reportTarget, setReportTarget] = useState(null);
  const navigate = useNavigate();
  const location = useLocation();

  function openReport(targetType, targetId, targetLabel) {
    if (!user) {
      navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
      return;
    }
    setReportTarget({ targetType, targetId, targetLabel });
  }
  const mapRef = useRef(null);
  const mapInstanceRef = useRef(null);

  useEffect(() => {
    let live = true;
    async function load() {
      setNotFound(false);
      setErr('');
      if (!supabase) { setErr('Supabase is not configured. Connect your project to view property details.'); return; }
      const { data, error } = await supabase.from('boarding_houses').select('*,rooms(*),house_amenities(amenities(*)),house_photos(*),reviews(id,rating,comment,created_at,review_status,renter_id,renter_name_snapshot)').eq('id', id).single();
      if (!live) return;
      if (error) {
        // PGRST116 = no matching row: show a friendly not-found state instead
        // of raw PostgREST text. Other failures go through friendlyError().
        if (error.code === 'PGRST116') setNotFound(true);
        else setErr(friendlyError(error, 'This property could not be loaded. Please try again later.'));
        return;
      }
      const initialRooms = data?.rooms || [];
      setH(data); setRooms(initialRooms); setRoom(initialRooms?.[0]?.id || '');
      // Room photos in a separate tolerant fetch (migration #21 may
      // not be applied yet — rooms then simply show no mosaic).
      const byRoom = await fetchRoomPhotos(initialRooms.map((r) => r.id));
      if (live && Object.keys(byRoom).length) {
        setRooms(initialRooms.map((r) => ({ ...r, room_photos: byRoom[r.id] || [] })));
      }
    }
    load();
    return () => { live = false; };
  }, [id]);

  useEffect(() => {
    let live = true;
    async function load() {
      if (!user || !supabase) return;
      const { data } = await supabase.from('favorites').select('house_id').eq('renter_id', user.id).eq('house_id', id).maybeSingle();
      if (live) setSaved(!!data);
    }
    load();
    return () => { live = false; };
  }, [user, id]);

  useEffect(() => {
    let live = true;
    async function checkEligibility() {
      if (!user || !supabase) { return; }
      const { data } = await supabase.from('reservations').select('id,status,move_in_date,room:rooms(house_id)').eq('renter_id', user.id).in('status', ['confirmed', 'completed']).order('created_at', { ascending: false });
      if (!live) return;
      const mine = (data || []).find(r => r.room?.house_id === id);
      if (mine) { setMyReservationId(mine.id); setStayedThreeDays(hasStayedThreeDays(mine.move_in_date)); }
    }
    checkEligibility();
    return () => { live = false; };
  }, [user, id]);

  // This renter's active requests (pending/approved/awaiting payment/
  // confirmed), used to switch the form for an already-requested room into
  // its pending state instead of offering a duplicate submission.
  useEffect(() => {
    let live = true;
    async function loadMine() {
      if (!user || !supabase) return;
      const { data } = await supabase.from('reservations').select('id,room_id,status').eq('renter_id', user.id).in('status', ACTIVE_RESERVATION_STATUSES);
      if (live && data) setMyActiveRequests(data);
    }
    loadMine();
    return () => { live = false; };
  }, [user]);

  async function reloadMyActiveRequests() {
    if (!user || !supabase) return;
    const { data } = await supabase.from('reservations').select('id,room_id,status').eq('renter_id', user.id).in('status', ACTIVE_RESERVATION_STATUSES);
    if (data) setMyActiveRequests(data);
  }

  async function submitReview(event) {
    event.preventDefault();
    if (!user || !supabase || reviewBusy) return;
    setReviewBusy(true); setReviewNotice('');
    try { await assertPageSession(); } catch (x) { setReviewBusy(false); setReviewNotice(x.message); return; }
    const myExisting = (h.reviews || []).find(r => r.renter_id === user.id);
    const payload = { renter_id: user.id, house_id: id, reservation_id: myReservationId || null, rating: Number(myRating), comment: myComment.trim() || null, renter_name_snapshot: profile?.full_name || undefined, house_name_snapshot: h.house_name };
    const { data, error } = myExisting
      ? await supabase.from('reviews').update(payload).eq('id', myExisting.id).select().single()
      : await supabase.from('reviews').insert(payload).select().single();
    setReviewBusy(false);
    if (error) { setReviewNotice(error.message); return; }
    setH(prev => ({ ...prev, reviews: myExisting ? (prev.reviews || []).map(r => r.id === data.id ? data : r) : [data, ...(prev.reviews || [])] }));
    setReviewNotice('Thanks — your rating was saved.');
    setShowRatePopup(false);
  }

  useEffect(() => {
    if (!user || !h || !myReservationId || !stayedThreeDays) return;
    if ((h.reviews || []).some(r => r.renter_id === user.id)) return;
    try { if (localStorage.getItem(`sf-rate-dismissed-${user.id}-${id}`)) return; } catch (e) { /* storage unavailable */ }
    setShowRatePopup(true);
  }, [user, h, myReservationId, stayedThreeDays, id]);

  function dismissRatePopup() {
    try { localStorage.setItem(`sf-rate-dismissed-${user.id}-${id}`, '1'); } catch (e) { /* storage unavailable */ }
    setShowRatePopup(false);
  }

  async function favorite() {
    if (!user) { setErr('Please log in to save a property.'); return; }
    if (profile?.role !== 'renter') { setErr('Only student accounts can save properties.'); return; }
    try { await assertPageSession(); } catch (x) { setErr(x.message); return; }
    const result = saved
      ? await supabase.from('favorites').delete().eq('renter_id', user.id).eq('house_id', id)
      : await supabase.from('favorites').upsert({ renter_id: user.id, house_id: id });
    if (result.error) setErr(result.error.message);
    else { setSaved(!saved); setMsg(saved ? 'Removed from your saved places.' : 'Property saved to your favorites.'); }
  }

  async function reserve(e) {
    e.preventDefault();
    // Synchronous submit lock: a double-click (or Enter spam) must never
    // send a second request while the first is in flight. The busy state
    // alone re-renders too late to stop a same-tick second click.
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setBusy(true); setErr(''); setMsg('');
    try {
      if (!user) throw Error('Please log in before requesting a reservation.');
      if (profile?.role !== 'renter') throw Error('Only student accounts can request reservations.');
      if (!room) throw Error('Please select a room option.');
      if (findActiveRequest(myActiveRequests, room)) {
        throw Error('You already have an active request for this room. Track it in My reservations.');
      }
      await assertPageSession();
      const { data, error } = await supabase.rpc('request_reservation', { p_room_id: room, p_quantity: qty, p_move_in_date: date, p_renter_message: note });
      if (error) throw error;
      // Success: switch this room to its pending state right away (the RPC
      // returns the new reservation id), reset the form, and confirm with
      // both the success dialog and a toast. Form data is only cleared
      // here, never on error.
      if (data) setMyActiveRequests(prev => [...prev, { id: data, room_id: room, status: 'pending' }]);
      else await reloadMyActiveRequests();
      const selectedRoom = rooms.find(r => r.id === room);
      setQty(1); setDate(''); setNote('');
      setSuccessDetail({ roomName: selectedRoom?.room_name || '', propertyName: h?.house_name || '' });
      setShowSuccess(true);
      toast('Reservation requested — the owner will review your request.', 'success');
    } catch (x) {
      // Server-side duplicate rejection (unique index): refresh the local
      // active-request list so the card reflects the existing request.
      if (isDuplicateReservationError(x)) await reloadMyActiveRequests();
      setErr(friendlyReservationError(x, 'Unable to submit reservation. Please try again.'));
    } finally { submitLockRef.current = false; setBusy(false); }
  }

  function closeSuccessDialog() {
    setShowSuccess(false);
    // Focus returns to the successor of the trigger: the pending banner
    // (the submit button is disabled in the pending state), else the button.
    window.setTimeout(() => {
      if (pendingBannerRef.current) pendingBannerRef.current.focus();
      else submitBtnRef.current?.focus();
    }, 0);
  }

  async function shareProperty() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: h.house_name, text: `Check out ${h.house_name} on DOrSU StayFinder`, url });
        setShareNote('Thanks for sharing!');
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        setShareNote('Link copied to clipboard.');
      } else {
        setShareNote(url);
      }
    } catch (shareError) {
      if (shareError?.name !== 'AbortError') setShareNote('Could not share right now — copy the page URL from your address bar.');
    }
  }

  // Leaflet preview from stored coordinates (same OSM pattern as Discover).
  useEffect(() => {
    if (!h || !mapRef.current || mapInstanceRef.current) return undefined;
    const lat = Number(h.latitude);
    const lng = Number(h.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return undefined;
    const map = L.map(mapRef.current, { center: [lat, lng], zoom: 16, scrollWheelZoom: false, attributionControl: true });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    L.marker([lat, lng]).addTo(map).bindPopup(h.house_name);
    L.marker(DORSU_CENTER).addTo(map).bindPopup(`${DORSU_LABEL} — Guang-guang, Dahican, Mati City`);
    mapInstanceRef.current = map;
    return () => { map.remove(); mapInstanceRef.current = null; };
  }, [h]);

  const photos = useMemo(() => (h?.house_photos || []).slice().sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0)), [h]);
  const gallery = useMemo(() => {
    if (!h) return [];
    return [h.cover_image, ...photos.map(x => x.image_path)].filter((x, i, a) => x && a.indexOf(x) === i);
  }, [h, photos]);
  const amenities = useMemo(() => (h?.house_amenities || []).map(x => x.amenities).filter(Boolean), [h]);
  const facilityGroups = useMemo(() => groupFacilities(amenities), [amenities]);
  const reviews = useMemo(() => (h?.reviews || []).filter(r => r.review_status !== 'hidden'), [h]);
  const reviewSummary = useMemo(() => summarizeReviews(reviews), [reviews]);
  const sortedReviews = useMemo(() => sortReviews(reviews, reviewSort), [reviews, reviewSort]);
  const roomInfo = useMemo(
    () => rooms.map(r => ({ room: r, availability: roomAvailability(r, []) })),
    [rooms],
  );
  const totalAvailable = roomInfo.reduce((sum, x) => sum + x.availability.availableUnits, 0);
  const lowestPrice = rooms.length ? Math.min(...rooms.map(r => Number(r.price || 0))) : null;
  const selectedRoomRequest = findActiveRequest(myActiveRequests, room);
  const selectedRoom = rooms.find((r) => r.id === room) || null;
  const selectedRoomPhotos = roomMosaicPhotos(selectedRoom, h?.house_name || '');

  if (!h) {
    return (
      <section className="section">
        {notFound
          ? <><h1>Property not found</h1><p className="muted">This property may have been removed or the link is incorrect.</p><Link to="/" className="backlink"><ArrowLeft size={16} /> Back to listings</Link></>
          : err
          ? <><Notice type="error">{err}</Notice><Link to="/" className="backlink"><ArrowLeft size={16} /> Back to listings</Link></>
          : <div className="sf-prop-skeleton" role="status" aria-label="Loading property details"><div className="sf-prop-skel-line wide" /><div className="sf-prop-skel-line" /><div className="sf-prop-skel-box" /></div>}
      </section>
    );
  }

  const gender = (h.gender_policy || 'coed').replaceAll('_', ' ');
  const description = h.description || '';
  const showDescToggle = description.length > 280;
  const visibleDescription = descExpanded || !showDescToggle ? description : `${description.slice(0, 280).trimEnd()}…`;
  const isOwnListing = profile?.role === 'owner' && h.owner_id === user?.id;
  const hasCoords = Number.isFinite(Number(h.latitude)) && Number.isFinite(Number(h.longitude)) && !(Number(h.latitude) === 0 && Number(h.longitude) === 0);
  const activePhoto = gallery[Math.min(galleryIndex, Math.max(gallery.length - 1, 0))];

  return (
    <section className="section property-detail-section sf-prop-page">
      <Link className="backlink" to="/"><ArrowLeft size={16} /> Back to listings</Link>

      <header className="sf-prop-header">
        <div className="sf-prop-header-main">
          <h1>{h.house_name}</h1>
          <p className="sf-prop-address"><MapPin size={17} aria-hidden="true" />{h.address}{h.barangay ? `, ${h.barangay}` : ''}</p>
          <div className="sf-prop-header-meta">
            <span className="sf-prop-pill">
              {h.location_verified
                ? <><ShieldCheck size={15} aria-hidden="true" /> Location verified</>
                : 'Listed on StayFinder'}
            </span>
            {reviewSummary.count > 0 && (
              <span className="sf-prop-pill rating">
                <Star size={15} fill="currentColor" aria-hidden="true" /> {reviewSummary.average.toFixed(1)} ({reviewSummary.count} review{reviewSummary.count === 1 ? '' : 's'})
              </span>
            )}
            {rooms.length > 0 && (
              <span className={`sf-prop-pill ${totalAvailable > 0 ? 'available' : 'unavailable'}`}>
                <KeyRound size={15} aria-hidden="true" />
                {totalAvailable > 0 ? `${totalAvailable} unit${totalAvailable === 1 ? '' : 's'} available` : 'No units currently available'}
              </span>
            )}
          </div>
          {shareNote && <p className="sf-prop-share-note" role="status">{shareNote}</p>}
          {reportTarget && (
            <ReportDialog
              user={user}
              targetType={reportTarget.targetType}
              targetId={reportTarget.targetId}
              targetLabel={reportTarget.targetLabel}
              onClose={() => setReportTarget(null)}
              onReported={() => { setReportTarget(null); setShareNote('Report submitted. An administrator will review it.'); }}
            />
          )}
        </div>
        <div className="sf-prop-header-actions">
          <button type="button" className="btn ghost sf-prop-action-btn" onClick={shareProperty} aria-label={`Share ${h.house_name}`}>
            <Share2 size={17} /> Share
          </button>
          <button type="button" className="btn ghost sf-prop-action-btn" onClick={favorite} aria-pressed={saved} aria-label={saved ? 'Remove from favorites' : 'Save to favorites'}>
            <Heart size={17} fill={saved ? 'currentColor' : 'none'} /> {saved ? 'Saved' : 'Save'}
          </button>
          {!isOwnListing && (
            <button type="button" className="btn ghost sf-prop-action-btn" onClick={() => openReport('listing', h.id, 'listing')} aria-label={`Report ${h.house_name}`}>
              <Flag size={17} /> Report
            </button>
          )}
        </div>
      </header>

      <div className="detailgrid sf-prop-grid">
        <div className="detail-main">
          {/* ===== Gallery ===== */}
          {gallery.length ? (
            <div className="sf-prop-gallery">
              <button
                type="button"
                className="sf-prop-gallery-main"
                onClick={() => setViewerIndex(galleryIndex)}
                aria-label={`Open photo viewer, photo ${galleryIndex + 1} of ${gallery.length}`}
              >
                <img src={activePhoto} alt={`${h.house_name} — photo ${galleryIndex + 1}`} />
                <span className="sf-prop-gallery-count" aria-hidden="true">{galleryIndex + 1} / {gallery.length}</span>
              </button>
              {gallery.length > 1 && (
                <>
                  <div className="sf-prop-gallery-navrow">
                    <button type="button" className="btn ghost sf-prop-action-btn" onClick={() => setGalleryIndex(i => (i - 1 + gallery.length) % gallery.length)} aria-label="Previous photo">
                      <ChevronLeft size={17} /> Prev
                    </button>
                    <button type="button" className="btn ghost sf-prop-action-btn" onClick={() => setViewerIndex(galleryIndex)}>
                      <Eye size={17} /> View all photos ({gallery.length})
                    </button>
                    <button type="button" className="btn ghost sf-prop-action-btn" onClick={() => setGalleryIndex(i => (i + 1) % gallery.length)} aria-label="Next photo">
                      Next <ChevronRight size={17} />
                    </button>
                  </div>
                  <div className="sf-prop-thumbs" role="group" aria-label="Photo thumbnails">
                    {gallery.map((src, i) => (
                      <button
                        key={src}
                        type="button"
                        className={`sf-prop-thumb${i === galleryIndex ? ' active' : ''}`}
                        onClick={() => setGalleryIndex(i)}
                        aria-label={`Show photo ${i + 1}`}
                        aria-pressed={i === galleryIndex}
                      >
                        <img src={src} alt="" loading="lazy" />
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="sf-prop-gallery-empty">
              <House size={54} aria-hidden="true" />
              <h2>No photos yet</h2>
              <p>The owner hasn&rsquo;t added photos for this property.</p>
            </div>
          )}

          <div className="detailintro sf-prop-main">
            {/* ===== Overview ===== */}
            <section aria-labelledby="sf-prop-overview-title">
              <h2 id="sf-prop-overview-title">Overview</h2>
              <div className="detail-facts sf-prop-facts">
                <span><Users size={16} aria-hidden="true" />{rooms.length} room option{rooms.length === 1 ? '' : 's'}</span>
                <span><Clock3 size={16} aria-hidden="true" />{h.payment_deadline_hours || 24}-hour payment window</span>
                <span><House size={16} aria-hidden="true" />{gender}</span>
              </div>
              {description ? (
                <>
                  <p>{visibleDescription}</p>
                  {showDescToggle && (
                    <button type="button" className="btn ghost sf-prop-action-btn" onClick={() => setDescExpanded(v => !v)} aria-expanded={descExpanded}>
                      {descExpanded ? 'Show less' : 'Show more'}
                    </button>
                  )}
                </>
              ) : (
                <p>Explore room options and property information for this student accommodation.</p>
              )}
            </section>

            {/* ===== Property Facilities ===== */}
            <section aria-labelledby="sf-prop-facilities-title">
              <h2 id="sf-prop-facilities-title">Property Facilities</h2>
              {facilityGroups.length ? (
                <div className="sf-prop-facility-groups">
                  {facilityGroups.map(group => {
                    const Icon = FACILITY_ICONS[group.id] || Check;
                    return (
                      <div className="sf-prop-facility-group" key={group.id}>
                        <h3><Icon size={17} aria-hidden="true" /> {group.label}</h3>
                        <ul>
                          {group.items.map(a => <li key={a.id}><Check size={15} aria-hidden="true" />{a.amenity_name}</li>)}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="muted">No Property Facilities have been added to this listing yet.</p>
              )}
            </section>

            {/* ===== Rooms and pricing ===== */}
            <section aria-labelledby="sf-prop-rooms-title">
              <h2 id="sf-prop-rooms-title">Room options</h2>
              {roomInfo.length ? (
                <div className="sf-prop-roomlist">
                  {roomInfo.map(({ room: r, availability }) => {
                    const photos = roomMosaicPhotos(r, h.house_name);
                    return (
                    <article className="sf-prop-roomrow" key={r.id}>
                      <div className="sf-prop-room-main">
                        <h3><BedDouble size={17} aria-hidden="true" /> {r.room_name}</h3>
                        <p>
                          {String(r.pricing_type || '').replaceAll('_', ' ')} · Capacity {r.capacity} · {availability.availableUnits} of {availability.totalUnits} units available
                        </p>
                        {photos.length > 0 && (
                          <PhotoMosaic
                            className="sf-prop-room-mosaic"
                            photos={photos}
                            aspect="16 / 10"
                            placeholderLabel={`No photos for ${r.room_name}`}
                            onOpen={(index) => setRoomViewer({ photos, index })}
                          />
                        )}
                      </div>
                      <p className="sf-prop-room-price">
                        <strong>{money(r.price)}</strong>
                        <small> / {r.pricing_type === 'per_room' ? 'room' : r.pricing_type === 'per_head' ? 'person' : 'unit'}</small>
                      </p>
                    </article>
                    );
                  })}
                </div>
              ) : (
                <Notice type="info">Room details have not been published yet.</Notice>
              )}
              <p className="sf-note">Final unit availability is confirmed when the owner reviews your request.</p>
            </section>

            {/* ===== Location ===== */}
            <section aria-labelledby="sf-prop-location-title">
              <h2 id="sf-prop-location-title">Location</h2>
              <p className="sf-prop-address"><MapPin size={17} aria-hidden="true" />{h.address}{h.barangay ? `, ${h.barangay}` : ''}</p>
              {hasCoords ? (
                <>
                  <div className="sf-prop-mapwrap">
                    <div ref={mapRef} className="sf-prop-map" role="img" aria-label={`Map showing the location of ${h.house_name}`} />
                  </div>
                  <p className="muted" style={{ marginTop: 10 }}>
                    <Navigation size={15} aria-hidden="true" /> About {formatDistance(haversineKm([Number(h.latitude), Number(h.longitude)], DORSU_CENTER))} from {DORSU_LABEL} (straight line)
                    {routeToDorsuUrl(h) && (
                      <> · <a className="text-link" href={routeToDorsuUrl(h)} target="_blank" rel="noreferrer">Get directions to DOrSU</a></>
                    )}
                  </p>
                </>
              ) : (
                <p className="muted">The owner has not pinned this property on the map yet.</p>
              )}
            </section>

            {/* ===== Reviews (upgraded in commit 3; structure present now) ===== */}
            <section aria-labelledby="sf-prop-reviews-title">
              <h2 id="sf-prop-reviews-title">Student reviews</h2>
              {reviews.length ? (
                <>
                  <div className="sf-prop-rating-summary">
                    <div className="sf-prop-rating-score">
                      <strong>{reviewSummary.average.toFixed(1)}</strong>
                      <Stars value={reviewSummary.average} size={18} />
                      <span>{reviewSummary.count} review{reviewSummary.count === 1 ? '' : 's'}</span>
                    </div>
                    <div className="sf-prop-rating-bars" aria-label="Rating distribution">
                      {[5, 4, 3, 2, 1].map(star => (
                        <div className="sf-prop-rating-bar-row" key={star}>
                          <span>{star}★</span>
                          <span className="sf-prop-rating-bar-track">
                            <span
                              className="sf-prop-rating-bar-fill"
                              style={{ width: reviewSummary.count ? `${(reviewSummary.distribution[star] / reviewSummary.count) * 100}%` : '0%' }}
                            />
                          </span>
                          <span>{reviewSummary.distribution[star]}</span>
                        </div>
                      ))}
                    </div>
                    <label className="sf-prop-review-sort">
                      Sort reviews
                      <select value={reviewSort} onChange={e => setReviewSort(e.target.value)} aria-label="Sort reviews">
                        {REVIEW_SORTS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                      </select>
                    </label>
                  </div>
                  <ul className="sf-prop-review-list">
                    {sortedReviews.map(r => (
                      <li className="sf-prop-review" key={r.id}>
                        <div className="sf-prop-review-head">
                          <strong>{r.renter_name_snapshot || 'StayFinder student'}</strong>
                          <Stars value={r.rating} />
                          <time dateTime={r.created_at}>{r.created_at ? new Date(r.created_at).toLocaleDateString('en-PH') : ''}</time>
                        </div>
                        <p>{r.comment || 'No written comment.'}</p>
                        {user && r.renter_id !== user.id && (
                          <button type="button" className="btn ghost sf-prop-review-report" onClick={() => openReport('review', r.id, 'review')} aria-label="Report this review">
                            <Flag size={14} /> Report review
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="muted">No student reviews yet.</p>
              )}
              {user ? (
                myReservationId ? (
                  <form className="form" onSubmit={submitReview} style={{ marginTop: 14 }} aria-label="Your rating form">
                    <label>Your rating
                      <select value={myRating} onChange={e => setMyRating(e.target.value)}>
                        {[5, 4, 3, 2, 1].map(n => <option key={n} value={n}>{n} star{n > 1 ? 's' : ''}</option>)}
                      </select>
                    </label>
                    <label>Your review
                      <textarea value={myComment} onChange={e => setMyComment(e.target.value)} maxLength="1500" rows="3" placeholder="Share what it is like to live here…" />
                    </label>
                    {reviewNotice && <Notice type={reviewNotice.startsWith('Thanks') ? 'success' : 'error'}>{reviewNotice}</Notice>}
                    <button className="btn primary" disabled={reviewBusy}>{reviewBusy ? 'Saving…' : reviews.some(r => r.renter_id === user.id) ? 'Update my rating' : 'Rate this boarding house'}</button>
                  </form>
                ) : (
                  <p className="muted">You can rate this boarding house once your reservation here is confirmed or completed.</p>
                )
              ) : (
                <p className="muted">Log in to rate this property — only renters who stay here can review.</p>
              )}
            </section>

            {/* ===== Owner (limited by RLS: no name/avatar) ===== */}
            <section aria-labelledby="sf-prop-owner-title" className="sf-prop-owner">
              <h2 id="sf-prop-owner-title">About the owner</h2>
              <p>
                <ShieldCheck size={16} aria-hidden="true" />{' '}
                {h.location_verified ? 'Verified listing — location confirmed by StayFinder.' : 'Listed on StayFinder.'}
              </p>
              {user ? (
                h.contact_number ? (
                  <p><Phone size={16} aria-hidden="true" /> Property contact: <a href={`tel:${h.contact_number}`}>{h.contact_number}</a></p>
                ) : (
                  <p className="muted">No contact number is listed for this property.</p>
                )
              ) : (
                <p className="muted"><Phone size={16} aria-hidden="true" /> Log in to view contact number.</p>
              )}
              {isOwnListing && <p className="sf-note">This is your listing — reservation requests from students will appear in your Owner Workspace.</p>}
            </section>
          </div>
        </div>

        {/* ===== Reservation panel (upgraded in commit 4; previous form carried over) ===== */}
        <aside className="reservebox sf-prop-reserve" aria-label="Reservation panel">
          <span className="eyebrow">MAKE THIS YOUR NEXT HOME</span>
          <h2>Request a reservation</h2>
          {lowestPrice !== null && (
            <p className="sf-prop-panel-price"><strong>{money(lowestPrice)}</strong> <span>from / {rooms.find(r => Number(r.price) === lowestPrice)?.pricing_type === 'per_head' ? 'person' : rooms.find(r => Number(r.price) === lowestPrice)?.pricing_type === 'per_room' ? 'room' : 'unit'}</span></p>
          )}
          <p className="muted">Choose a room option and send your request to the property owner.</p>
          {err && <Notice type="error">{err}</Notice>}
          {msg && <Notice type="success">{msg}</Notice>}
          {rooms.length ? (
            <>
            {selectedRoomPhotos.length > 0 && (
              <button
                type="button"
                className="sf-prop-reserve-thumb"
                onClick={() => setRoomViewer({ photos: selectedRoomPhotos, index: 0 })}
                aria-label={`View photos of ${selectedRoom?.room_name || 'this room'}`}
              >
                <img src={selectedRoomPhotos[0].src} alt="" loading="lazy" />
              </button>
            )}
            {selectedRoomRequest && (
              <div className="sf-prop-pending-banner" ref={pendingBannerRef} tabIndex={-1} role="status">
                <CheckCircle2 size={18} aria-hidden="true" />
                <span>
                  <strong>You have a {reservationStatusLabel(selectedRoomRequest.status)} request for this room.</strong>{' '}
                  <Link to="/my-reservations">Track it in My reservations</Link>
                </span>
              </div>
            )}
            <form className="form" onSubmit={reserve}>
              <label>Room option
                <select value={room} onChange={e => setRoom(e.target.value)} required>
                  {rooms.map(r => <option value={r.id} key={r.id}>{r.room_name} — {money(r.price)}</option>)}
                </select>
              </label>
              <label>Quantity<input type="number" min="1" max={Math.max(1, roomInfo.find(x => x.room.id === room)?.availability.availableUnits || 10)} value={qty} onChange={e => setQty(Number(e.target.value))} /></label>
              <label>Preferred move-in date<input type="date" min={new Date().toISOString().slice(0, 10)} value={date} onChange={e => setDate(e.target.value)} required /></label>
              <label>Message to owner <small>Optional</small><textarea value={note} onChange={e => setNote(e.target.value)} maxLength="1000" rows="3" placeholder="Share any questions or details…" /></label>
              <button ref={submitBtnRef} className="btn primary wide" disabled={busy || !user || profile?.role !== 'renter' || isOwnListing || totalAvailable === 0 || !!selectedRoomRequest}>{busy ? 'Sending…' : selectedRoomRequest ? 'Request sent' : 'Request reservation'}</button>
            </form>
            </>
          ) : (
            <Notice type="warning">Reservations are unavailable until room options are added.</Notice>
          )}
          <button className="btn ghost wide favorite" onClick={favorite} aria-pressed={saved}>
            <Heart size={17} fill={saved ? 'currentColor' : 'none'} />{saved ? 'Saved to favorites' : 'Save to favorites'}
          </button>
          {rooms.length > 0 && totalAvailable === 0 && <Notice type="warning">No units are currently available in this property. You can still save it and check back later.</Notice>}
          {isOwnListing && <Notice type="info">This is your listing. Students&rsquo; requests will appear in your Owner Workspace reservations.</Notice>}
          {user && profile?.role && profile.role !== 'renter' && !isOwnListing && (
            <Notice type="warning">Only student accounts can request reservations. You are signed in as a {profile.role === 'admin' ? 'administrator' : 'boarding house owner'}.</Notice>
          )}
          {!user && (
            <Notice type="warning">
              Reservations and saved places need a student account.{' '}
              <Link to={`/login?next=/property/${id}`}>Log in</Link> or{' '}
              <Link to={`/register?next=/property/${id}`}>create an account</Link> — you will return to this property afterwards.
            </Notice>
          )}
          <div className="reservation-note">
            <CalendarDays size={16} aria-hidden="true" />
            <span>Reservation requests are subject to owner review. Your reservation status can be tracked in your Student Hub.</span>
          </div>
        </aside>
      </div>

      <ReservationSuccessDialog
        open={showSuccess}
        roomName={successDetail?.roomName}
        propertyName={successDetail?.propertyName}
        onClose={closeSuccessDialog}
      />

      {roomViewer && (
        <PhotoViewer
          photos={roomViewer.photos.map((p) => p.src)}
          index={roomViewer.index}
          title={h.house_name}
          onClose={() => setRoomViewer(null)}
          onNavigate={(index) => setRoomViewer((v) => (v ? { ...v, index } : v))}
        />
      )}

      {viewerIndex !== null && gallery.length > 0 && (
        <PhotoViewer
          photos={gallery}
          index={viewerIndex}
          title={h.house_name}
          onClose={() => setViewerIndex(null)}
          onNavigate={setViewerIndex}
        />
      )}

      {showRatePopup && (
        <div className="sf-rate-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) dismissRatePopup(); }}>
          <section className="sf-rate-popup" role="dialog" aria-modal="true" aria-labelledby="sf-rate-title">
            <button type="button" className="iconbtn sf-rate-close" onClick={dismissRatePopup} aria-label="Close rating popup"><X size={18} /></button>
            <span className="eyebrow">YOU&rsquo;VE BEEN HERE A FEW DAYS</span>
            <h2 id="sf-rate-title">How is your stay so far?</h2>
            <p className="muted">You moved in at least 3 days ago — tap the stars to rate {h.house_name}. Your rating helps fellow DOrSU students choose well.</p>
            <form onSubmit={submitReview}>
              <div className="sf-stars" role="radiogroup" aria-label="Star rating">
                {[1, 2, 3, 4, 5].map(n => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={myRating === n}
                    aria-label={`Rate ${n} star${n > 1 ? 's' : ''}`}
                    className={(hoverRating || myRating) >= n ? 'sf-star filled' : 'sf-star'}
                    onClick={() => setMyRating(n)}
                    onMouseEnter={() => setHoverRating(n)}
                    onMouseLeave={() => setHoverRating(0)}
                    onFocus={() => setHoverRating(n)}
                    onBlur={() => setHoverRating(0)}
                  >
                    <Star size={34} fill={(hoverRating || myRating) >= n ? 'currentColor' : 'none'} />
                  </button>
                ))}
              </div>
              <label>Anything to add? <small>Optional</small>
                <textarea value={myComment} onChange={e => setMyComment(e.target.value)} maxLength="1500" rows="3" placeholder="Quiet place, friendly owner, good Wi-Fi…" />
              </label>
              {reviewNotice && <Notice type={reviewNotice.startsWith('Thanks') ? 'success' : 'error'}>{reviewNotice}</Notice>}
              <div className="sf-rate-actions">
                <button type="button" className="btn ghost" onClick={dismissRatePopup}>Maybe later</button>
                <button type="submit" className="btn primary" disabled={reviewBusy}>{reviewBusy ? 'Saving…' : 'Submit rating'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
