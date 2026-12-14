import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ExternalLink,
  FileCheck2,
  FileText,
  Image,
  Search,
  ShieldCheck,
  X,
  ArrowLeft,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useConfirm } from '../components/ConfirmDialog';
import Notice from '../components/Notice';
import { toast } from '../components/AdminToasts';
import { refreshAdminBadges } from '../lib/adminBadges';

const bucketName = 'owner-application-documents';
const filters = ['pending', 'approved', 'rejected'];

function formatDate(value) {
  if (!value) return 'Not available';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not available' : date.toLocaleString();
}

function relationshipLabel(value) {
  return value === 'property_manager' ? 'Authorized Property Manager' : 'Property Owner';
}

function documentLabel(value) {
  return {
    identity_document: 'Identification',
    ownership_proof: 'Proof of ownership',
    authorization_proof: 'Proof of authorization',
    property_photo: 'Property photograph',
  }[value] || value;
}

function statusLabel(status) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export default function OwnerApplications() {
  const { confirm } = useConfirm();
  const [applications, setApplications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [filter, setFilter] = useState('pending');
  const [search, setSearch] = useState('');
  const [documents, setDocuments] = useState([]);
  const [history, setHistory] = useState([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [decisionSuccess, setDecisionSuccess] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [detailRefresh, setDetailRefresh] = useState(0);

  async function loadApplications() {
    if (!supabase) {
      setListError('Supabase is not configured.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setListError('');
    const { data, error } = await supabase
      .from('owner_applications')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      setListError(error.message);
      setApplications([]);
    } else {
      const rows = data || [];
      setApplications(rows);
      setSelectedId(current =>
        rows.some(application => application.id === current)
          ? current
          : rows.find(application => application.status === 'pending')?.id || rows[0]?.id || ''
      );
    }
    setLoading(false);
  }

  useEffect(() => {
    let active = true;
    async function load() {
      if (!supabase) {
        setListError('Supabase is not configured.');
        setLoading(false);
        return;
      }

      setLoading(true);
      const { data, error } = await supabase
        .from('owner_applications')
        .select('*')
        .order('created_at', { ascending: false });
      if (!active) return;

      if (error) {
        setListError(error.message);
        setApplications([]);
      } else {
        const rows = data || [];
        setApplications(rows);
        setSelectedId(rows.find(application => application.status === 'pending')?.id || rows[0]?.id || '');
      }
      setLoading(false);
    }

    load();
    return () => {
      active = false;
    };
  }, []);

  const selected = applications.find(application => application.id === selectedId) || null;
  const requiredDocumentsPresent = selected && [
    'identity_document',
    'ownership_proof',
    'property_photo',
    ...(selected.applicant_relationship === 'property_manager' ? ['authorization_proof'] : []),
  ].every(documentType => documents.some(document => document.document_type === documentType));

  useEffect(() => {
    if (!selected || !supabase) {
      setDocuments([]);
      setHistory([]);
      setDetailError('');
      return undefined;
    }

    let active = true;
    setDetailLoading(true);
    setDetailError('');
    setDocuments([]);
    setHistory([]);

    async function loadDetails() {
      try {
        const [documentsResult, historyResult] = await Promise.all([
          supabase
            .from('owner_application_documents')
            .select('*')
            .eq('application_id', selected.id)
            .eq('submission_version', selected.submission_version)
            .order('uploaded_at', { ascending: true }),
          supabase
            .from('owner_application_reviews')
            .select('*')
            .eq('application_id', selected.id)
            .order('reviewed_at', { ascending: false }),
        ]);
        if (documentsResult.error) throw documentsResult.error;
        if (historyResult.error) throw historyResult.error;

        const signedDocuments = await Promise.all(
          (documentsResult.data || []).map(async document => {
            const { data, error } = await supabase.storage
              .from(bucketName)
              .createSignedUrl(document.storage_path, 300);
            if (error) throw error;
            return { ...document, signed_url: data.signedUrl };
          })
        );

        if (active) {
          setDocuments(signedDocuments);
          setHistory(historyResult.data || []);
        }
      } catch (error) {
        if (active) setDetailError(error.message || 'Unable to load private application documents.');
      } finally {
        if (active) setDetailLoading(false);
      }
    }

    loadDetails();
    return () => {
      active = false;
    };
  }, [selected?.id, selected?.submission_version, detailRefresh]);

  const counts = useMemo(() => Object.fromEntries(
    filters.map(status => [
      status,
      applications.filter(application => application.status === status).length,
    ])
  ), [applications]);

  const visibleApplications = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return applications.filter(application => {
      if (filter !== 'all' && application.status !== filter) return false;
      if (!normalizedSearch) return true;
      return [
        application.applicant_full_name,
        application.applicant_email,
        application.property_name,
      ].some(value => value?.toLowerCase().includes(normalizedSearch));
    });
  }, [applications, filter, search]);

  async function decide(decision) {
    if (!selected || !supabase) return;
    const reason = rejectionReason.trim();
    if (decision === 'rejected' && !reason) {
      setDecisionError('A rejection reason is required.');
      return;
    }
    // The rejection reason is collected in the page's decision panel above
    // (required + validated) and persisted via review_owner_application.
    await confirm({
      title: decision === 'rejected' ? 'Reject this owner application?' : 'Approve this owner application?',
      tone: decision === 'rejected' ? 'danger' : 'success',
      confirmLabel: decision === 'rejected' ? 'Reject application' : 'Approve application',
      message: decision === 'rejected'
        ? <><strong>{selected.applicant_full_name}</strong>'s owner application will be rejected with the reason given. They will be notified.</>
        : <><strong>{selected.applicant_full_name}</strong> will be granted owner access. They will be notified.</>,
      action: async () => {
        setDecisionBusy(true);
        setDecisionError('');
        setDecisionSuccess('');
        try {
          const { error } = await supabase.rpc('review_owner_application', {
            p_application_id: selected.id,
            p_decision: decision,
            p_rejection_reason: decision === 'rejected' ? reason : null,
          });
          if (error) throw error;

          // Notify the applicant + write the audit-log entry server-side.
          // Non-fatal: the decision itself already succeeded.
          const { error: notifyError } = await supabase.rpc('admin_notify_owner_decision', {
            p_application_id: selected.id,
            p_decision: decision,
          });
          if (notifyError) {
            console.warn('Applicant notification failed:', notifyError.message);
          }
          refreshAdminBadges();
          if (notifyError) {
            toast('Decision saved, but applicant notification failed — run the admin migrations in Supabase.', 'error');
            setDecisionSuccess(`Application ${decision}. Warning: the applicant notification/audit write failed (${notifyError.message}). Check supabase/admin_dashboard_migration.sql + admin_security_hardening_migration.sql were run.`);
          } else {
            toast(`Application ${decision} — applicant notified.`, decision === 'approved' ? 'success' : 'info');
            setDecisionSuccess(`Application ${decision}.`);
          }
          setRejecting(false);
          setRejectionReason('');
          setDetailRefresh(current => current + 1);
          await loadApplications();
        } catch (error) {
          setDecisionError(error.message || `Unable to ${decision} this application.`);
        } finally {
          setDecisionBusy(false);
        }
      },
    });
  }

  return (
    <section className="section owner-admin-page">
      <Link className="backlink" to="/admin"><ArrowLeft size={16} /> Back to administrator dashboard</Link>
      <div className="owner-admin-heading">
        <div>
          <span className="eyebrow">PLATFORM ADMINISTRATION</span>
          <h1>Owner applications</h1>
          <p className="muted">Review applicant details and private verification documents before granting owner access.</p>
        </div>
        <span className="owner-admin-security"><ShieldCheck size={18} /> Administrator review</span>
      </div>

      {listError && <Notice type="error">{listError}</Notice>}
      {decisionSuccess && <Notice type="success">{decisionSuccess}</Notice>}

      <div className="owner-admin-toolbar">
        <div className="owner-admin-filters" aria-label="Filter applications by status">
          {filters.map(status => (
            <button
              key={status}
              type="button"
              className={filter === status ? 'owner-admin-filter active' : 'owner-admin-filter'}
              aria-pressed={filter === status}
              onClick={() => setFilter(status)}
            >
              {statusLabel(status)} <span>{counts[status]}</span>
            </button>
          ))}
          <button
            type="button"
            className={filter === 'all' ? 'owner-admin-filter active' : 'owner-admin-filter'}
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
          >
            All <span>{applications.length}</span>
          </button>
        </div>
        <label className="owner-admin-search">
          <Search size={16} />
          <input
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="Search applicants or properties"
            aria-label="Search applicants or properties"
          />
        </label>
      </div>

      <div className="owner-admin-layout">
        <div className="owner-admin-list">
          {loading ? (
            <div className="state">Loading owner applications…</div>
          ) : visibleApplications.length === 0 ? (
            <div className="empty">
              <h3>No applications found</h3>
              <p>Try a different status filter or search term.</p>
            </div>
          ) : visibleApplications.map(application => (
            <button
              type="button"
              key={application.id}
              className={selectedId === application.id ? 'owner-admin-row selected' : 'owner-admin-row'}
              onClick={() => {
                setSelectedId(application.id);
                setDecisionError('');
                setDecisionSuccess('');
                setRejectionReason('');
                setRejecting(false);
              }}
            >
              <span className={`owner-admin-status ${application.status}`}>{statusLabel(application.status)}</span>
              <strong>{application.applicant_full_name}</strong>
              <span>{application.property_name}</span>
              <small>{formatDate(application.created_at)}</small>
            </button>
          ))}
        </div>

        {selected ? (
          <article className="owner-admin-detail">
            <div className="owner-admin-detail-heading">
              <div>
                <span className={`owner-admin-status ${selected.status}`}>{statusLabel(selected.status)}</span>
                <h2>{selected.property_name}</h2>
                <p>Submitted {formatDate(selected.created_at)} · Revision {selected.submission_version}</p>
              </div>
            </div>

            {decisionError && <Notice type="error">{decisionError}</Notice>}
            {detailError && <Notice type="error">{detailError}</Notice>}

            <div className="owner-admin-info-grid">
              <div><small>Applicant</small><strong>{selected.applicant_full_name}</strong></div>
              <div><small>Email</small><strong>{selected.applicant_email}</strong></div>
              <div><small>Applicant phone</small><strong>{selected.applicant_phone}</strong></div>
              <div><small>Relationship</small><strong>{relationshipLabel(selected.applicant_relationship)}</strong></div>
              <div><small>Property address</small><strong>{selected.property_address}</strong></div>
              <div><small>Property contact</small><strong>{selected.property_contact}</strong></div>
              <div><small>Number of rooms</small><strong>{selected.number_of_rooms}</strong></div>
              <div><small>Reviewed</small><strong>{formatDate(selected.reviewed_at)}</strong></div>
              <div className="owner-admin-info-full"><small>Property description</small><p>{selected.property_description}</p></div>
            </div>

            <div className="owner-admin-documents">
              <h3><FileCheck2 size={17} /> Current verification documents</h3>
              {detailLoading ? (
                <div className="owner-admin-loading">Loading private documents…</div>
              ) : documents.length === 0 ? (
                <p className="muted">No documents are attached to this submission version.</p>
              ) : (
                <div className="owner-admin-document-grid">
                  {documents.map(document => (
                    <div className="owner-admin-document" key={document.id}>
                      {document.mime_type.startsWith('image/') ? (
                        <a href={document.signed_url} target="_blank" rel="noreferrer">
                          <img src={document.signed_url} alt={documentLabel(document.document_type)} />
                        </a>
                      ) : (
                        <span className="owner-admin-document-icon"><FileText size={23} /></span>
                      )}
                      <div>
                        <strong>{documentLabel(document.document_type)}</strong>
                        <small>{document.file_name} · {(document.file_size_bytes / (1024 * 1024)).toFixed(2)} MB</small>
                      </div>
                      <a className="owner-admin-open-document" href={document.signed_url} target="_blank" rel="noreferrer" aria-label={`Open ${documentLabel(document.document_type)}`}>
                        <ExternalLink size={16} />
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {!detailLoading && !detailError && selected.status === 'pending' && !requiredDocumentsPresent && (
              <Notice type="warning">
                The complete required document set is not available for this submission. Approval is disabled until it can be reviewed.
              </Notice>
            )}

            {selected.rejection_reason && (
              <Notice type="warning">
                Previous rejection reason: {selected.rejection_reason}
              </Notice>
            )}

            {history.length > 0 && (
              <div className="owner-admin-history">
                <h3>Review history</h3>
                {history.map(review => (
                  <div className="owner-admin-history-row" key={review.id}>
                    <span className={`owner-admin-status ${review.decision}`}>{statusLabel(review.decision)}</span>
                    <span>Revision {review.submission_version}</span>
                    {review.rejection_reason && <p>{review.rejection_reason}</p>}
                    <small>{formatDate(review.reviewed_at)} · Admin {review.reviewed_by}</small>
                  </div>
                ))}
              </div>
            )}

            {selected.status === 'pending' && (
              <div className="owner-admin-actions">
                {rejecting ? (
                  <form onSubmit={event => {
                    event.preventDefault();
                    decide('rejected');
                  }}>
                    <label>
                      Rejection reason
                      <textarea
                        value={rejectionReason}
                        onChange={event => setRejectionReason(event.target.value)}
                        maxLength={2000}
                        rows={3}
                        required
                      />
                    </label>
                    <div className="owner-admin-action-buttons">
                      <button className="btn primary" disabled={decisionBusy}>
                        {decisionBusy ? 'Submitting…' : 'Confirm rejection'}
                      </button>
                      <button type="button" className="btn ghost" disabled={decisionBusy} onClick={() => setRejecting(false)}>
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="owner-admin-action-buttons">
                    <button className="btn primary" disabled={decisionBusy || detailLoading || Boolean(detailError) || !requiredDocumentsPresent} onClick={() => decide('approved')}>
                      <Check size={16} /> Approve application
                    </button>
                    <button className="btn ghost owner-admin-reject-button" disabled={decisionBusy} onClick={() => setRejecting(true)}>
                      <X size={16} /> Reject application
                    </button>
                  </div>
                )}
              </div>
            )}
          </article>
        ) : (
          <div className="owner-admin-detail owner-admin-empty-detail">
            <Image size={24} />
            <p>Select an application to review its details and documents.</p>
          </div>
        )}
      </div>
    </section>
  );
}
