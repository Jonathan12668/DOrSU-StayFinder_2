import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Building2, CalendarDays, CheckCircle2, CreditCard, Hash,
  Loader2, ShieldAlert, Smartphone, XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { friendlyError } from '../lib/errorMessage';
import { demoAmountPesos, formatDemoAmount, reservationReference } from '../lib/demoCheckout';

const METHODS = [
  { id: 'gcash', label: 'GCash', mark: 'G', tint: '#007DFF', hint: 'Pay with your GCash wallet' },
  { id: 'maya', label: 'Maya', mark: 'M', tint: '#00A651', hint: 'Pay with your Maya account' },
];

/**
 * Simulated checkout (DEMO ONLY). This page replaces the real PayMongo
 * flow in the renter Pay button while USE_DEMO_CHECKOUT is on in
 * AccountPages. It never calls the PayMongo Edge Functions, never
 * writes payments/reservations rows, and never changes any status —
 * "success" here means the demo animation finished, nothing more.
 */
export default function DemoCheckout() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const reservationId = searchParams.get('reservation') || '';
  const [reservation, setReservation] = useState(null);
  const [loadState, setLoadState] = useState('loading'); // loading | ready | error
  const [loadError, setLoadError] = useState('');
  const [method, setMethod] = useState('gcash');
  const [phase, setPhase] = useState('form'); // form | processing | success | failed
  const timerRef = useRef(null);

  useEffect(() => {
    let live = true;
    async function load() {
      if (!supabase || !user) { setLoadState('error'); setLoadError('You need to sign in to view checkout.'); return; }
      if (!reservationId) { setLoadState('error'); setLoadError('No reservation was specified for this checkout.'); return; }
      const { data, error } = await supabase
        .from('reservations')
        .select('*,room:rooms(room_name,boarding_house:boarding_houses(house_name,address))')
        .eq('id', reservationId)
        .eq('renter_id', user.id)
        .maybeSingle();
      if (!live) return;
      if (error) { setLoadError(friendlyError(error, 'Could not load this reservation.')); setLoadState('error'); return; }
      if (!data) { setLoadError('Reservation not found, or it does not belong to your account.'); setLoadState('error'); return; }
      setReservation(data);
      setLoadState('ready');
    }
    load();
    return () => {
      live = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [reservationId, user]);

  function simulate(outcome) {
    setPhase('processing');
    timerRef.current = setTimeout(() => setPhase(outcome), outcome === 'success' ? 1800 : 1400);
  }

  const backLink = (
    <Link className="btn ghost sf-demo-back" to="/account?tab=reservations">
      <ArrowLeft size={16} aria-hidden="true" /> Back to My Reservations
    </Link>
  );

  if (loadState === 'loading') {
    return (
      <section className="section sf-demo-section" aria-label="Demo checkout">
        <div className="state">Loading checkout…</div>
      </section>
    );
  }

  if (loadState === 'error') {
    return (
      <section className="section sf-demo-section" aria-label="Demo checkout">
        <div className="sf-demo-card">
          <p className="sf-demo-badge"><ShieldAlert size={14} aria-hidden="true" /> DEMO PAYMENT</p>
          <h1>Checkout unavailable</h1>
          <p className="muted">{loadError}</p>
          {backLink}
        </div>
      </section>
    );
  }

  const amount = demoAmountPesos(reservation);
  const isDeposit = reservation.deposit_amount != null;
  const windowClosed = reservation.payment_deadline && new Date(reservation.payment_deadline) <= new Date();
  const eligible = reservation.status === 'awaiting_payment' && reservation.payment_status === 'pending' && !windowClosed;
  const houseName = reservation.room?.boarding_house?.house_name || reservation.house_name_snapshot || 'Boarding house';
  const roomName = reservation.room?.room_name || reservation.room_name_snapshot || 'Room option';

  return (
    <section className="section sf-demo-section" aria-label="Demo checkout">
      <div className="sf-demo-card">
        <div className="sf-demo-head">
          <span className="sf-demo-brand">
            <span className="sf-demo-logo" aria-hidden="true">S</span>
            StayFinder
          </span>
          <span className="sf-demo-badge">DEMO PAYMENT</span>
        </div>
        <p className="muted sf-demo-sub">
          Simulated checkout for demonstration only — no real payment is processed
          and your reservation status will not change.
        </p>

        {phase === 'success' ? (
          <div className="sf-demo-result" role="status">
            <CheckCircle2 size={56} className="sf-demo-success-icon" aria-hidden="true" />
            <h1>DEMO PAYMENT SUCCESSFUL — NO REAL MONEY WAS CHARGED.</h1>
            <p className="muted">
              This was a simulation. Your reservation is <strong>not</strong> marked as paid,
              and no payment method was charged. In the real flow, confirmation happens
              only after PayMongo verifies the payment via webhook.
            </p>
            <dl className="sf-demo-summary">
              <div><dt>Method (simulated)</dt><dd>{METHODS.find((m) => m.id === method)?.label}</dd></div>
              <div><dt>Amount (simulated)</dt><dd>{formatDemoAmount(amount)}</dd></div>
              <div><dt>Reference</dt><dd>{reservationReference(reservation.id)}</dd></div>
            </dl>
            <Link className="btn primary" to="/account?tab=reservations">Return to My Reservations</Link>
          </div>
        ) : phase === 'failed' ? (
          <div className="sf-demo-result" role="status">
            <XCircle size={56} className="sf-demo-failed-icon" aria-hidden="true" />
            <h1>Demo payment failed</h1>
            <p className="muted">
              The simulated payment did not go through — no money was moved and your
              reservation is unchanged. You can try again, or return to your reservations.
            </p>
            <div className="sf-demo-actions">
              <button type="button" className="btn primary" onClick={() => setPhase('form')}>Try again (Demo)</button>
              <Link className="btn ghost" to="/account?tab=reservations">Return to My Reservations</Link>
            </div>
          </div>
        ) : phase === 'processing' ? (
          <div className="sf-demo-result" role="status" aria-live="polite">
            <Loader2 size={48} className="sf-demo-spinner" aria-hidden="true" />
            <h1>Processing simulated payment…</h1>
            <p className="muted">Contacting {METHODS.find((m) => m.id === method)?.label} (demo only — nothing is sent anywhere).</p>
          </div>
        ) : (
          <>
            <div className="sf-demo-summarybox">
              <h2>Reservation summary</h2>
              <dl className="sf-demo-summary">
                <div>
                  <dt><Building2 size={14} aria-hidden="true" /> Boarding house</dt>
                  <dd>{houseName}</dd>
                </div>
                <div>
                  <dt><CreditCard size={14} aria-hidden="true" /> Room</dt>
                  <dd>{roomName}</dd>
                </div>
                <div>
                  <dt><CalendarDays size={14} aria-hidden="true" /> Move-in date</dt>
                  <dd>{reservation.move_in_date || 'Not set'}</dd>
                </div>
                <div>
                  <dt><Hash size={14} aria-hidden="true" /> Reservation reference</dt>
                  <dd>{reservationReference(reservation.id)}</dd>
                </div>
              </dl>
            </div>

            <div className="sf-demo-summarybox">
              <h2>Payment summary</h2>
              <dl className="sf-demo-summary">
                <div>
                  <dt>{isDeposit ? 'Deposit amount' : 'Required payment amount'}</dt>
                  <dd>{formatDemoAmount(amount)}</dd>
                </div>
                <div className="sf-demo-total">
                  <dt>Total amount to pay</dt>
                  <dd>{formatDemoAmount(amount)}</dd>
                </div>
              </dl>
              {reservation.payment_deadline && (
                <p className="muted sf-demo-deadline">
                  Complete payment before {new Date(reservation.payment_deadline).toLocaleString('en-PH')}.
                </p>
              )}
            </div>

            {!eligible && (
              <p className="sf-demo-notice" role="status">
                {windowClosed
                  ? 'The payment window for this reservation has closed.'
                  : 'This reservation is not currently awaiting payment.'}{' '}
                Simulated payment is disabled — your reservation status is unchanged.
              </p>
            )}

            <fieldset className="sf-demo-methods" disabled={!eligible}>
              <legend><Smartphone size={15} aria-hidden="true" /> Payment method</legend>
              {METHODS.map((m) => (
                <label key={m.id} className={`sf-demo-method${method === m.id ? ' is-selected' : ''}`}>
                  <input
                    type="radio"
                    name="demo-payment-method"
                    value={m.id}
                    checked={method === m.id}
                    onChange={() => setMethod(m.id)}
                  />
                  <span className="sf-demo-method-mark" style={{ background: m.tint }} aria-hidden="true">{m.mark}</span>
                  <span>
                    <strong>{m.label}</strong>
                    <small>{m.hint} (simulated)</small>
                  </span>
                </label>
              ))}
            </fieldset>

            <div className="sf-demo-actions">
              <button
                type="button"
                className="btn primary sf-demo-pay"
                disabled={!eligible || amount <= 0}
                onClick={() => simulate('success')}
              >
                <CreditCard size={17} aria-hidden="true" /> Pay Now (Demo) · {formatDemoAmount(amount)}
              </button>
              <button
                type="button"
                className="btn ghost"
                disabled={!eligible}
                onClick={() => simulate('failed')}
              >
                Simulate failed payment
              </button>
              {backLink}
            </div>
            <p className="muted sf-demo-footnote">
              Demo checkout — no PayMongo request is sent, no payment is recorded,
              and your reservation stays exactly as it is.
            </p>
          </>
        )}
      </div>
    </section>
  );
}
