import { edgeFunctionErrorMessage, friendlyError } from '../lib/errorMessage';
import { toast } from '../components/AdminToasts';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Heart, CalendarDays, MapPin, ArrowUpRight, House, Clock3, CreditCard, Trash2, XCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { assertPageSession } from '../lib/sessionGuard';
import { useAuth } from '../contexts/AuthContext';
import { useConfirm } from '../components/ConfirmDialog';
import Notice from '../components/Notice';
import { fetchRoomPhotos } from '../lib/roomPhotos';

export function Favorites() {
  const { user } = useAuth();
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;

    async function load() {
      if (!user || !supabase) {
        setLoading(false);
        return;
      }

      const { data, error: loadError } = await supabase
        .from('favorites')
        .select('house:boarding_houses(id,house_name,address,barangay,cover_image,description,rooms(price))')
        .eq('renter_id', user.id);

      if (!live) return;
      if (loadError) setError(friendlyError(loadError));
      setRows(data || []);
      setLoading(false);
    }

    load();
    return () => {
      live = false;
    };
  }, [user]);

  async function remove(item) {
    if (!supabase || !user) return;
    const { error: removeError } = await supabase.from('favorites')
      .delete().eq('renter_id', user.id).eq('house_id', item.house?.id);
    if (removeError) setError(friendlyError(removeError));
    else setRows((current) => current.filter((row) => row !== item));
  }

  return (
    <section className="section account-page">
      <div className="sectionhead">
        <div>
          <span className="eyebrow">YOUR SHORTLIST</span>
          <h1>Saved places</h1>
          <p className="muted">The boarding houses you want to keep an eye on.</p>
        </div>
        <span className="resultcount">{rows.length} saved</span>
      </div>
      {error && <Notice type="error">{error}</Notice>}
      {loading ? (
        <div className="state">Loading saved places…</div>
      ) : rows.length ? (
        <div className="saved-grid">
          {rows.filter((item) => item.house).map((item) => {
            const house = item.house;
            const prices = (house.rooms || []).map((room) => Number(room.price)).filter(Boolean);
            const low = prices.length ? Math.min(...prices) : 0;

            return (
              <article className="saved-card" key={house.id}>
                <div className="saved-photo">
                  {house.cover_image ? <img src={house.cover_image} alt={house.house_name} /> : <House size={36} />}
                </div>
                <div className="saved-content">
                  <span className="propertylocation">
                    <MapPin size={14} />
                    {house.barangay || house.address}
                  </span>
                  <h3>{house.house_name}</h3>
                  <p>{house.description || 'Student accommodation near DOrSU.'}</p>
                  <div className="saved-bottom">
                    <strong>{low ? `₱${low.toLocaleString('en-PH')} / month` : 'View room rates'}</strong>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" className="btn ghost" onClick={() => remove(item)} aria-label={`Remove ${house.house_name} from saved places`}>
                        <Trash2 size={15} /> Remove
                      </button>
                      <Link to={`/property/${house.id}`} className="btn card-cta">
                        View property <ArrowUpRight size={15} />
                      </Link>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="empty">
          <div className="emptyicon"><Heart size={26} /></div>
          <h3>No saved places yet</h3>
          <p>Save properties you like and compare them later.</p>
          <Link className="btn primary" to="/">Explore properties</Link>
        </div>
      )}
    </section>
  );
}

export function Reservations() {
  const { user } = useAuth();
  const { confirm } = useConfirm();
  const [searchParams, setSearchParams] = useSearchParams();
  const [rows, setRows] = useState([]);
  const [roomCoverUrls, setRoomCoverUrls] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [payingId, setPayingId] = useState('');
  const errorRef = useRef(null);

  useEffect(() => {
    let live = true;

    async function load() {
      if (!user || !supabase) {
        setLoading(false);
        return;
      }

      const { data, error: loadError } = await supabase
        .from('reservations')
        .select('*,room:rooms(room_name,boarding_house:boarding_houses(house_name,address,cover_image))')
        .eq('renter_id', user.id)
        .order('created_at', { ascending: false });

      if (!live) return;
      if (loadError) setError(friendlyError(loadError));
      setRows(data || []);
      // Room cover photos (separate tolerant fetch — see roomPhotos.js).
      const roomIds = [...new Set((data || []).map((r) => r.room_id).filter(Boolean))];
      if (roomIds.length) {
        const byRoom = await fetchRoomPhotos(roomIds);
        if (!live) return;
        const covers = {};
        for (const [roomId, photos] of Object.entries(byRoom)) {
          if (photos[0]?.url) covers[roomId] = photos[0].url;
        }
        if (Object.keys(covers).length) setRoomCoverUrls(covers);
      }
      setLoading(false);
    }

    load();
    return () => {
      live = false;
    };
  }, [user]);

  useEffect(() => {
    const payment = searchParams.get('payment');
    if (payment === 'success') {
      setNotice('Payment submitted successfully. Webhook confirmation may take a few moments.');
      setSearchParams({}, { replace: true });
    } else if (payment === 'cancelled') {
      setNotice('Checkout was cancelled. You can try payment again before the deadline.');
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const navigate = useNavigate();

  // DEMO MODE: Pay opens the simulated checkout page instead of calling
  // the PayMongo Edge Function. Flip to false to restore the real flow
  // below (the Edge Functions and webhook are untouched and ready).
  const USE_DEMO_CHECKOUT = true;

  async function pay(reservation) {
    if (USE_DEMO_CHECKOUT) {
      navigate(`/demo-checkout?reservation=${reservation.id}`);
      return;
    }
    if (!supabase) return;

    setPayingId(reservation.id);
    setError('');
    setNotice('');
    try { await assertPageSession(); } catch (x) { setPayingId(''); setError(friendlyError(x)); return; }

    const { data, error: functionError } = await supabase.functions.invoke(
      'create-paymongo-checkout',
      { body: { reservation_id: reservation.id } },
    );

    setPayingId('');

    if (functionError) {
      const message = await edgeFunctionErrorMessage(functionError, 'Unable to start PayMongo checkout.');
      setError(message);
      toast(message, 'error');
      requestAnimationFrame(() => errorRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
      return;
    }
    if (!data?.checkout_url) {
      setError('PayMongo did not return a checkout URL.');
      return;
    }

    window.location.assign(data.checkout_url);
  }

  async function cancel(reservation) {
    if (!supabase) return;
    await confirm({
      title: 'Cancel this reservation request?',
      tone: 'danger',
      confirmLabel: 'Cancel reservation',
      message: (<>Your request will be cancelled and its status will change to <strong>cancelled</strong>. The property owner will be notified.</>),
      action: async () => {
        setError(''); setNotice('');
        try { await assertPageSession(); } catch (x) { setError(friendlyError(x)); return; }
        const { error: cancelError } = await supabase.rpc('cancel_reservation', { p_reservation_id: reservation.id });
        if (cancelError) { setError(friendlyError(cancelError)); return; }
        setNotice('Reservation cancelled.');
        setRows((current) => current.map((r) => (r.id === reservation.id ? { ...r, status: 'cancelled' } : r)));
      },
    });
  }

  function paymentAmount(reservation) {
    const amount = reservation.deposit_amount != null
      ? Number(reservation.deposit_amount)
      : Number(reservation.price_per_unit || 0) * Number(reservation.requested_quantity || 1);
    return amount > 0 ? `₱${amount.toLocaleString('en-PH')}` : 'Amount pending';
  }

  return (
    <section className="section account-page">
      <div className="sectionhead">
        <div>
          <span className="eyebrow">YOUR STAYFINDER ACTIVITY</span>
          <h1>My reservations</h1>
          <p className="muted">Keep track of your reservation requests and payment progress.</p>
        </div>
        <span className="resultcount">{rows.length} requests</span>
      </div>

      {notice && <Notice type="success">{notice}</Notice>}
      {error && (
        <div ref={errorRef}>
          <Notice type="error">{error}</Notice>
        </div>
      )}

      {loading ? (
        <div className="state">Loading reservations…</div>
      ) : rows.length ? (
        <div className="reservation-list">
          {rows.map((reservation) => (
            <article className="reservation-card" key={reservation.id}>
              <div className="reservation-thumb">
                {roomCoverUrls[reservation.room_id] || reservation.room?.boarding_house?.cover_image ? (
                  <img src={roomCoverUrls[reservation.room_id] || reservation.room.boarding_house.cover_image} alt="" loading="lazy" />
                ) : (
                  <House size={28} />
                )}
              </div>
              <div className="reservation-main">
                <h3>{reservation.room?.boarding_house?.house_name || reservation.house_name_snapshot || 'Property reservation'}</h3>
                <p>{reservation.room?.room_name || reservation.room_name_snapshot || 'Room option'} · Move-in {reservation.move_in_date || 'Not set'}</p>
                <small>
                  <Clock3 size={11} /> Requested {reservation.created_at ? new Date(reservation.created_at).toLocaleDateString('en-PH') : ''}
                </small>
                {reservation.status === 'awaiting_payment' && (
                  <span className="payment-deadline">
                    Payment deadline: {reservation.payment_deadline
                      ? new Date(reservation.payment_deadline).toLocaleString('en-PH')
                      : 'Not set'}
                  </span>
                )}
              </div>
              <div className="reservation-actions">
                <div className="reservation-status">
                  <span className={`status-pill status-${String(reservation.status || 'pending').toLowerCase()}`}>
                    {String(reservation.status || 'pending').replaceAll('_', ' ')}
                  </span>
                  <span className={`status-pill payment-${String(reservation.payment_status || 'pending').toLowerCase()}`}>
                    {String(reservation.payment_status || 'pending').replaceAll('_', ' ')}
                  </span>
                </div>
                {['pending', 'approved'].includes(reservation.status) && (
                  <button type="button" className="btn ghost" onClick={() => cancel(reservation)}>
                    <XCircle size={16} /> Cancel request
                  </button>
                )}
                {reservation.status === 'awaiting_payment' && (() => {
                  const windowClosed = reservation.payment_deadline && new Date(reservation.payment_deadline) <= new Date();
                  return (
                    <button
                      type="button"
                      className="btn paymongo-button"
                      onClick={() => pay(reservation)}
                      disabled={payingId === reservation.id || windowClosed || reservation.payment_status !== 'pending'}
                    >
                      <CreditCard size={16} />
                      {windowClosed
                        ? 'Payment window closed'
                        : reservation.payment_status === 'paid'
                          ? 'Paid'
                          : payingId === reservation.id ? 'Opening checkout…' : `Pay ${paymentAmount(reservation)} via GCash or Maya${USE_DEMO_CHECKOUT ? ' (Demo)' : ''}`}
                    </button>
                  );
                })()}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty">
          <div className="emptyicon"><CalendarDays size={26} /></div>
          <h3>No reservations yet</h3>
          <p>When you request a place, your reservation status will appear here.</p>
          <Link className="btn primary" to="/">Find a property</Link>
        </div>
      )}
    </section>
  );
}
