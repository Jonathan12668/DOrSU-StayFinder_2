import { friendlyError } from '../lib/errorMessage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, MapPin, Plus, Tag, Trash2 } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import Notice from '../components/Notice';
import { toast } from '../components/AdminToasts';
import { downloadCsv } from '../lib/adminCharts';
import { useConfirm } from '../components/ConfirmDialog';

function formatDate(value) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

export default function AdminSettings() {
  const { confirm } = useConfirm();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [amenities, setAmenities] = useState([]);
  const [newAmenity, setNewAmenity] = useState('');
  const [barangays, setBarangays] = useState([]);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState('');

  const load = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) { setLoading(false); return; }
    setLoading(true);
    setError('');
    const [amenRes, housesRes] = await Promise.all([
      supabase.from('amenities').select('id,amenity_name').order('amenity_name'),
      supabase.from('boarding_houses').select('barangay').not('barangay', 'is', null).limit(5000),
    ]);
    if (amenRes.error) setError(amenRes.error.message);
    setAmenities(amenRes.data || []);
    const counts = new Map();
    (housesRes.data || []).forEach(h => counts.set(h.barangay, (counts.get(h.barangay) || 0) + 1));
    setBarangays([...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name)));
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function addAmenity(event) {
    event.preventDefault();
    const name = newAmenity.trim();
    if (name.length < 2 || name.length > 80) {
      setError('Amenity name must be 2–80 characters.');
      return;
    }
    setBusy(true);
    setError('');
    const { error: insError } = await supabase.from('amenities').insert({ amenity_name: name });
    setBusy(false);
    if (insError) {
      const hint = /amenities/i.test(insError.message) && /row-level security|policy/i.test(insError.message)
        ? ' Run supabase/admin_dashboard_migration.sql (amenities admin write policy) first.'
        : '';
      setError(`${insError.message}${hint}`);
      toast('Could not add amenity.', 'error');
      return;
    }
    setNewAmenity('');
    toast(`Amenity “${name}” added.`);
    load();
  }

  async function removeAmenity(amenity) {
    await confirm({
      title: 'Remove this facility?',
      tone: 'danger',
      confirmLabel: 'Remove facility',
      message: (<>Remove <strong>{amenity.amenity_name}</strong>? Listings using it will lose this facility tag.</>),
      action: async () => {
        setBusy(true);
        setError('');
        const { error: delError } = await supabase.from('amenities').delete().eq('id', amenity.id);
        setBusy(false);
        if (delError) {
          setError(friendlyError(delError));
          toast('Could not remove amenity.', 'error');
          return;
        }
        toast(`Amenity “${amenity.amenity_name}” removed.`);
        load();
      },
    });
  }

  async function exportCsv(kind) {
    setExporting(kind);
    setError('');
    try {
      if (kind === 'users') {
        const { data, error: qError } = await supabase.from('profiles')
          .select('id,full_name,email,phone,role,account_status,created_at').order('created_at').limit(10000);
        if (qError) throw qError;
        downloadCsv('stayfinder-users.csv', [
          ['id', 'full_name', 'email', 'phone', 'role', 'account_status', 'joined'],
          ...(data || []).map(u => [u.id, u.full_name, u.email, u.phone || '', u.role, u.account_status, formatDate(u.created_at)]),
        ]);
      } else if (kind === 'listings') {
        const { data, error: qError } = await supabase.from('boarding_houses')
          .select('id,house_name,barangay,listing_status,location_verified,owner_id,created_at').order('created_at').limit(10000);
        if (qError) throw qError;
        downloadCsv('stayfinder-listings.csv', [
          ['id', 'name', 'barangay', 'listing_status', 'location_verified', 'owner_id', 'created_at'],
          ...(data || []).map(h => [h.id, h.house_name, h.barangay || '', h.listing_status, h.location_verified, h.owner_id, formatDate(h.created_at)]),
        ]);
      } else {
        const { data, error: qError } = await supabase.from('reservations')
          .select('id,status,payment_status,move_in_date,requested_quantity,renter_name_snapshot,renter_email_snapshot,house_name_snapshot,owner_name_snapshot,created_at')
          .order('created_at').limit(10000);
        if (qError) throw qError;
        downloadCsv('stayfinder-reservations.csv', [
          ['id', 'status', 'payment_status', 'move_in_date', 'requested_quantity', 'tenant', 'tenant_email', 'property', 'owner', 'created_at'],
          ...(data || []).map(r => [r.id, r.status, r.payment_status || '', formatDate(r.move_in_date), r.requested_quantity ?? '', r.renter_name_snapshot || '', r.renter_email_snapshot || '', r.house_name_snapshot || '', r.owner_name_snapshot || '', formatDate(r.created_at)]),
        ]);
      }
      toast(`${kind} CSV downloaded.`);
    } catch (err) {
      setError(friendlyError(err));
      toast('Export failed.', 'error');
    } finally {
      setExporting('');
    }
  }

  const amenityCount = useMemo(() => amenities.length, [amenities]);

  if (loading) return <div className="sf-admin-empty" role="status">Loading settings…</div>;

  return (
    <>
      <div className="sf-admin-heading">
        <div><h2>Settings</h2><p>CSV exports and lookup data management. Exports are generated in your browser from live database rows.</p></div>
      </div>
      {error && <Notice type="error">{error}</Notice>}

      <section className="sf-admin-card" aria-label="Data exports">
        <h3><Download size={17} /> Export data (CSV)</h3>
        <p className="sf-admin-note">Downloads every row currently visible to administrators at click time.</p>
        <div className="sf-admin-card-actions">
          <button type="button" className="btn secondary" disabled={exporting === 'users'} onClick={() => exportCsv('users')}>
            <Download size={16} /> Users CSV
          </button>
          <button type="button" className="btn secondary" disabled={exporting === 'listings'} onClick={() => exportCsv('listings')}>
            <Download size={16} /> Listings CSV
          </button>
          <button type="button" className="btn secondary" disabled={exporting === 'reservations'} onClick={() => exportCsv('reservations')}>
            <Download size={16} /> Reservations CSV
          </button>
        </div>
      </section>

      <div className="sf-admin-columns">
        <section className="sf-admin-card" aria-label="Property facilities lookup">
          <h3><Tag size={17} /> Property Facilities ({amenityCount})</h3>
          <form className="sf-admin-inline-form" onSubmit={addAmenity}>
            <label className="sr-only" htmlFor="new-amenity">New facility name</label>
            <input id="new-amenity" value={newAmenity} onChange={e => setNewAmenity(e.target.value)}
              placeholder="e.g. Study lounge" maxLength={80} required />
            <button type="submit" className="sf-admin-btn" disabled={busy}><Plus size={15} /> Add</button>
          </form>
          {amenities.length === 0 ? (
            <p className="sf-admin-empty-sm">No facilities defined yet.</p>
          ) : (
            <ul className="sf-admin-tag-list">
              {amenities.map(a => (
                <li key={a.id}>
                  <span>{a.amenity_name}</span>
                  <button type="button" className="sf-admin-btn danger" disabled={busy}
                    onClick={() => removeAmenity(a)} aria-label={`Remove ${a.amenity_name}`}><Trash2 size={15} /></button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="sf-admin-card" aria-label="Barangays in use">
          <h3><MapPin size={17} /> Barangays in use ({barangays.length})</h3>
          <p className="sf-admin-note">Derived from listings — there is no separate barangay table. Counts update as listings are added.</p>
          {barangays.length === 0 ? (
            <p className="sf-admin-empty-sm">No listings have a barangay yet.</p>
          ) : (
            <ul className="sf-admin-tag-list">
              {barangays.map(b => (
                <li key={b.name}><span>{b.name}</span><span className="sf-admin-pill muted">{b.count} listing{b.count === 1 ? '' : 's'}</span></li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
