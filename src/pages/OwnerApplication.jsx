import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  FileCheck2,
  FileText,
  ImagePlus,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import Notice from '../components/Notice';

const bucketName = 'owner-application-documents';
const maxFileSize = 10 * 1024 * 1024;
const documentTypes = {
  identity_document: ['application/pdf', 'image/jpeg', 'image/png'],
  ownership_proof: ['application/pdf', 'image/jpeg', 'image/png'],
  authorization_proof: ['application/pdf', 'image/jpeg', 'image/png'],
  property_photo: ['image/jpeg', 'image/png', 'image/webp'],
};

const emptyDeclarations = {
  information_accurate: false,
  documents_authentic: false,
  authorized_to_manage: false,
  owner_responsibilities: false,
};

function emptyFiles() {
  return {
    identity_document: null,
    ownership_proof: null,
    authorization_proof: null,
    property_photo: [],
  };
}

function fileExtension(file) {
  if (file.type === 'application/pdf') return 'pdf';
  if (file.type === 'image/webp') return 'webp';
  if (file.type === 'image/png') return 'png';
  return 'jpg';
}

function validateFile(file, documentType) {
  if (!documentTypes[documentType].includes(file.type)) {
    return 'Choose a PDF, JPEG, or PNG document. Property photos can also be WebP.';
  }
  if (file.size < 1 || file.size > maxFileSize) {
    return 'Each file must be smaller than 10 MB.';
  }
  return '';
}

function FilePicker({ label, description, documentType, multiple = false, files, onChange, onRemove }) {
  const selectedFiles = multiple ? files : files ? [files] : [];
  return (
    <div className="owner-file-field">
      <label className="owner-file-label">
        <span className="owner-file-icon">
          {multiple ? <ImagePlus size={19} /> : <FileText size={19} />}
        </span>
        <span className="owner-file-copy">
          <strong>{label}</strong>
          <small>{description}</small>
        </span>
        <span className="btn ghost owner-file-button">
          <Upload size={15} /> Choose {multiple ? 'photos' : 'file'}
        </span>
        <input
          type="file"
          accept={documentTypes[documentType].join(',')}
          multiple={multiple}
          onChange={onChange}
          aria-label={label}
        />
      </label>
      {selectedFiles.length > 0 && (
        <ul className="owner-file-list">
          {selectedFiles.map((file, index) => (
            <li key={`${file.name}-${file.lastModified}-${index}`}>
              <span>{file.name} <small>({(file.size / (1024 * 1024)).toFixed(2)} MB)</small></span>
              <button type="button" onClick={() => onRemove(documentType, index)} aria-label={`Remove ${file.name}`}>
                <X size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function OwnerApplication() {
  const { user, profile } = useAuth();
  const [application, setApplication] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [fileError, setFileError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [files, setFiles] = useState(emptyFiles);
  const [declarations, setDeclarations] = useState(emptyDeclarations);
  const [form, setForm] = useState({
    applicant_phone: profile?.phone || '',
    applicant_relationship: 'property_owner',
    property_name: '',
    property_address: '',
    property_description: '',
    property_contact: profile?.phone || '',
    number_of_rooms: '',
  });

  useEffect(() => {
    if (!user || !supabase) {
      setLoading(false);
      setLoadError('Sign in to continue with an owner application.');
      return undefined;
    }

    let active = true;
    async function loadApplication() {
      setLoading(true);
      setLoadError('');
      const { data, error } = await supabase
        .from('owner_applications')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle();

      if (!active) return;
      if (error) {
        setLoadError(error.message);
      } else if (data) {
        setApplication(data);
        setForm({
          applicant_phone: data.applicant_phone || profile?.phone || '',
          applicant_relationship: data.applicant_relationship,
          property_name: data.property_name,
          property_address: data.property_address,
          property_description: data.property_description,
          property_contact: data.property_contact,
          number_of_rooms: String(data.number_of_rooms),
        });
      }
      setLoading(false);
    }

    loadApplication();
    return () => {
      active = false;
    };
  }, [user, profile?.phone]);

  function updateForm(event) {
    const { name, value } = event.target;
    setForm(current => ({ ...current, [name]: value }));
    setSubmitError('');
    setSuccess('');
    if (name === 'applicant_relationship' && value === 'property_owner') {
      setFiles(current => ({ ...current, authorization_proof: null }));
    }
  }

  function selectFiles(documentType, event) {
    const selected = Array.from(event.target.files || []);
    event.target.value = '';
    setFileError('');

    if (documentType !== 'property_photo') {
      const file = selected[0];
      if (!file) return;
      const error = validateFile(file, documentType);
      if (error) {
        setFileError(`${file.name}: ${error}`);
        return;
      }
      setFiles(current => ({ ...current, [documentType]: file }));
      return;
    }

    const validFiles = [];
    const errors = [];
    selected.forEach(file => {
      const error = validateFile(file, documentType);
      if (error) errors.push(`${file.name}: ${error}`);
      else validFiles.push(file);
    });
    const combined = [...files.property_photo, ...validFiles];
    if (combined.length > 5) errors.push('You can upload up to 5 property photographs.');
    setFiles(current => ({ ...current, property_photo: combined.slice(0, 5) }));
    if (errors.length > 0) setFileError(errors.join(' '));
  }

  function removeFile(documentType, index) {
    setFiles(current => ({
      ...current,
      [documentType]: documentType === 'property_photo'
        ? current.property_photo.filter((_, fileIndex) => fileIndex !== index)
        : null,
    }));
    setFileError('');
  }

  function validateApplication() {
    if (!files.identity_document) return 'Upload a valid identification document.';
    if (!files.ownership_proof) return 'Upload proof of property ownership.';
    if (form.applicant_relationship === 'property_manager' && !files.authorization_proof) {
      return 'Upload proof that you are authorized to manage the property.';
    }
    if (files.property_photo.length === 0) return 'Upload at least one supporting property photograph.';
    if (!Object.values(declarations).every(Boolean)) {
      return 'Confirm all declarations before submitting.';
    }
    if (!form.applicant_phone.trim()) return 'Enter a contact number for the applicant.';
    return '';
  }

  async function submitApplication(event) {
    event.preventDefault();
    setSubmitError('');
    setSuccess('');
    setFileError('');

    const validationError = validateApplication();
    if (validationError) {
      setSubmitError(validationError);
      return;
    }
    if (!supabase || !user || !profile) {
      setSubmitError('Your account profile could not be loaded. Please sign in again.');
      return;
    }

    const applicationId = application?.id || crypto.randomUUID();
    const uploadFiles = [
      { documentType: 'identity_document', file: files.identity_document },
      { documentType: 'ownership_proof', file: files.ownership_proof },
      ...(form.applicant_relationship === 'property_manager'
        ? [{ documentType: 'authorization_proof', file: files.authorization_proof }]
        : []),
      ...files.property_photo.map(file => ({ documentType: 'property_photo', file })),
    ];
    const uploadedPaths = [];
    const documentRecords = [];

    setBusy(true);
    setUploadProgress({ completed: 0, total: uploadFiles.length });
    try {
      for (let index = 0; index < uploadFiles.length; index += 1) {
        const { documentType, file } = uploadFiles[index];
        const path = `${user.id}/${applicationId}/${crypto.randomUUID()}.${fileExtension(file)}`;
        const { error } = await supabase.storage
          .from(bucketName)
          .upload(path, file, { contentType: file.type, upsert: false });
        if (error) throw new Error(`Could not upload ${file.name}: ${error.message}`);

        uploadedPaths.push(path);
        documentRecords.push({
          document_type: documentType,
          storage_path: path,
          file_name: file.name,
          mime_type: file.type,
          file_size_bytes: file.size,
        });
        setUploadProgress({ completed: index + 1, total: uploadFiles.length });
      }

      const { data, error } = await supabase.rpc('submit_owner_application', {
        p_application_id: applicationId,
        p_applicant_phone: form.applicant_phone.trim(),
        p_applicant_relationship: form.applicant_relationship,
        p_property_name: form.property_name.trim(),
        p_property_address: form.property_address.trim(),
        p_property_description: form.property_description.trim(),
        p_property_contact: form.property_contact.trim(),
        p_number_of_rooms: Number(form.number_of_rooms),
        p_declaration_information_accurate: declarations.information_accurate,
        p_declaration_documents_authentic: declarations.documents_authentic,
        p_declaration_authorized_to_manage: declarations.authorized_to_manage,
        p_declaration_owner_responsibilities: declarations.owner_responsibilities,
        p_documents: documentRecords,
      });

      if (error) throw error;
      if (!data) throw new Error('The application was not saved. Please try again.');

      setApplication({
        ...(application || {}),
        id: data,
        status: 'pending',
        submission_version: (application?.submission_version || 0) + 1,
        created_at: application?.created_at || new Date().toISOString(),
        updated_at: new Date().toISOString(),
        rejection_reason: null,
      });
      setSuccess('Your owner application has been submitted for administrator review.');
      setFiles(emptyFiles());
    } catch (error) {
      let message = error.message || 'Unable to submit your application.';
      if (uploadedPaths.length > 0) {
        const { error: cleanupError } = await supabase.storage
          .from(bucketName)
          .remove(uploadedPaths);
        if (cleanupError) {
          message += ` Temporary uploads could not be removed: ${cleanupError.message}`;
        }
      }
      setSubmitError(message);
    } finally {
      setBusy(false);
      setUploadProgress(null);
    }
  }

  if (loading) return <div className="state">Loading your application…</div>;

  if (application?.status === 'pending' || application?.status === 'approved') {
    const approved = application.status === 'approved';
    return (
      <section className="section owner-application-page">
        <Link className="backlink" to="/account"><ArrowLeft size={16} /> Back to profile</Link>
        <div className="owner-application-status-card">
          <span className={`owner-application-status-icon ${approved ? 'approved' : ''}`}>
            {approved ? <CheckCircle2 size={26} /> : <FileCheck2 size={26} />}
          </span>
          <span className="eyebrow">{approved ? 'APPLICATION APPROVED' : 'APPLICATION RECEIVED'}</span>
          <h1>{approved ? 'Your owner application is approved' : 'Your application is under review'}</h1>
          <p>
            {approved
              ? 'You can now access your Owner Dashboard and publish listings according to the existing platform rules.'
              : 'An administrator will review your information and documents. Your application was not automatically approved.'}
          </p>
          <div className="owner-application-status-meta">
            <span>Status: <strong>{approved ? 'Approved' : 'Under Review'}</strong></span>
            <span>Submitted: <strong>{new Date(application.created_at).toLocaleDateString()}</strong></span>
          </div>
          {!approved && (
            <div className="owner-application-status-meta" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
              <strong>What happens next</strong>
              <span>1. An administrator reviews your details and supporting documents.</span>
              <span>2. The decision is recorded on this application — check back here or on your Profile Dashboard for the updated status.</span>
              <span>3. If approved, owner access is granted automatically and the Owner Dashboard link appears in your navigation. No action is needed from you meanwhile.</span>
            </div>
          )}
          {approved ? (
            <Link className="btn primary" to="/owner">Open Owner Dashboard</Link>
          ) : (
            <Link className="btn ghost" to="/account">Return to Profile Dashboard</Link>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="section owner-application-page">
      <Link className="backlink" to="/account"><ArrowLeft size={16} /> Back to profile</Link>
      <div className="owner-application-heading">
        <span className="eyebrow">OWNER VERIFICATION</span>
        <h1>{application?.status === 'rejected' ? 'Update your owner application' : 'Become a Boarding House Owner'}</h1>
        <p className="muted">
          Submit your details and supporting documents. An administrator will review the application before owner access is granted.
        </p>
      </div>

      {loadError && <Notice type="error">{loadError}</Notice>}
      {application?.status === 'rejected' && (
        <Notice type="warning">
          Your application was rejected. Review the reason below, correct the information or documents, and resubmit.
          <strong className="owner-rejection-reason">{application.rejection_reason}</strong>
        </Notice>
      )}
      {fileError && <Notice type="error">{fileError}</Notice>}
      {submitError && <Notice type="error">{submitError}</Notice>}
      {success && <Notice type="success">{success}</Notice>}

      <form className="form owner-application-form" onSubmit={submitApplication}>
        <section className="owner-application-card">
          <div className="owner-application-section-title">
            <span>01</span>
            <div><h2>Applicant information</h2><p>We use your current profile details for identity and contact.</p></div>
          </div>
          <div className="owner-application-fields">
            <label>
              Full name
              <input value={profile?.full_name || ''} readOnly disabled />
            </label>
            <label>
              Email address
              <input type="email" value={user?.email || ''} readOnly disabled />
            </label>
            <label>
              Applicant contact number
              <input
                type="tel"
                name="applicant_phone"
                value={form.applicant_phone}
                onChange={updateForm}
                maxLength={30}
                autoComplete="tel"
                required
              />
            </label>
            <label>
              Your relationship to the property
              <select
                name="applicant_relationship"
                value={form.applicant_relationship}
                onChange={updateForm}
                required
              >
                <option value="property_owner">Property Owner</option>
                <option value="property_manager">Authorized Property Manager</option>
              </select>
            </label>
          </div>
        </section>

        <section className="owner-application-card">
          <div className="owner-application-section-title">
            <span>02</span>
            <div><h2>Boarding house information</h2><p>These details are for verification and do not create a listing.</p></div>
          </div>
          <div className="owner-application-fields">
            <label>
              Boarding house name
              <input
                name="property_name"
                value={form.property_name}
                onChange={updateForm}
                minLength={2}
                maxLength={160}
                required
              />
            </label>
            <label>
              Property contact number
              <input
                type="tel"
                name="property_contact"
                value={form.property_contact}
                onChange={updateForm}
                maxLength={30}
                required
              />
            </label>
            <label className="owner-field-full">
              Complete property address
              <input
                name="property_address"
                value={form.property_address}
                onChange={updateForm}
                minLength={5}
                maxLength={500}
                required
              />
            </label>
            <label className="owner-field-full">
              Property description
              <textarea
                name="property_description"
                value={form.property_description}
                onChange={updateForm}
                minLength={10}
                maxLength={5000}
                rows={4}
                required
              />
            </label>
            <label>
              Number of rooms
              <input
                type="number"
                name="number_of_rooms"
                value={form.number_of_rooms}
                onChange={updateForm}
                min={1}
                max={500}
                required
              />
            </label>
          </div>
        </section>

        <section className="owner-application-card">
          <div className="owner-application-section-title">
            <span>03</span>
            <div><h2>Verification documents</h2><p>Private uploads; only you and authorized administrators can view them. Maximum 10 MB per file.</p></div>
          </div>
          <div className="owner-file-grid">
            <FilePicker
              label="Valid identification document"
              description="PDF, JPEG, or PNG · required"
              documentType="identity_document"
              files={files.identity_document}
              onChange={event => selectFiles('identity_document', event)}
              onRemove={removeFile}
            />
            <FilePicker
              label="Proof of property ownership"
              description="PDF, JPEG, or PNG · required"
              documentType="ownership_proof"
              files={files.ownership_proof}
              onChange={event => selectFiles('ownership_proof', event)}
              onRemove={removeFile}
            />
            {form.applicant_relationship === 'property_manager' && (
              <FilePicker
                label="Proof of authorization"
                description="PDF, JPEG, or PNG · required for property managers"
                documentType="authorization_proof"
                files={files.authorization_proof}
                onChange={event => selectFiles('authorization_proof', event)}
                onRemove={removeFile}
              />
            )}
            <FilePicker
              label="Supporting property photographs"
              description="JPEG, PNG, or WebP · 1 to 5 photos"
              documentType="property_photo"
              multiple
              files={files.property_photo}
              onChange={event => selectFiles('property_photo', event)}
              onRemove={removeFile}
            />
          </div>
          {uploadProgress && (
            <div className="owner-upload-progress" role="status" aria-live="polite">
              <span>Uploading file {Math.min(uploadProgress.completed + 1, uploadProgress.total)} of {uploadProgress.total}</span>
              <progress max={uploadProgress.total} value={uploadProgress.completed} />
            </div>
          )}
        </section>

        <section className="owner-application-card">
          <div className="owner-application-section-title">
            <span>04</span>
            <div><h2>Applicant declaration</h2><p>All declarations are required to submit.</p></div>
          </div>
          <div className="owner-declarations">
            <label>
              <input
                type="checkbox"
                checked={declarations.information_accurate}
                onChange={event => setDeclarations(value => ({ ...value, information_accurate: event.target.checked }))}
                required
              />
              <span>I confirm the information provided is accurate and complete.</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={declarations.documents_authentic}
                onChange={event => setDeclarations(value => ({ ...value, documents_authentic: event.target.checked }))}
                required
              />
              <span>I confirm the submitted documents are authentic.</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={declarations.authorized_to_manage}
                onChange={event => setDeclarations(value => ({ ...value, authorized_to_manage: event.target.checked }))}
                required
              />
              <span>I confirm I own the property or am authorized to manage it.</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={declarations.owner_responsibilities}
                onChange={event => setDeclarations(value => ({ ...value, owner_responsibilities: event.target.checked }))}
                required
              />
              <span>I agree to follow StayFinder’s owner responsibilities and platform policies.</span>
            </label>
          </div>
        </section>

        <div className="owner-application-submit">
          <span><ShieldCheck size={17} /> Owner access is granted only after administrator approval.</span>
          <button className="btn primary" disabled={busy || Boolean(loadError)}>
            <Upload size={16} /> {busy ? 'Submitting application…' : application?.status === 'rejected' ? 'Resubmit application' : 'Submit application'}
          </button>
        </div>
      </form>

      <div className="owner-application-footer">
        <FileCheck2 size={16} />
        <span>Your application and documents remain private while under review.</span>
      </div>
    </section>
  );
}
