import { useEffect, useMemo, useRef, useState } from 'react';
import { validateImageFile } from '../lib/imageProcessing';
import { supabase } from '../lib/supabase';
import {
  AVATAR_OUTPUT, COVER_OUTPUT, parseHighlights, removeStorageObjects,
  storagePathFromPublicUrl, uploadProfileBlob, validateHighlights,
} from '../lib/profileImages';
import { toast } from './AdminToasts';
import ImageCropDialog from './ImageCropDialog';
import Notice from './Notice';

const BUCKET = 'profile-images';
const ACCEPT = 'image/jpeg,image/png,image/webp';

function extensionFor(blob) {
  return blob?.type === 'image/png' ? 'png' : blob?.type === 'image/jpeg' ? 'jpg' : 'webp';
}

function initials(name, email) {
  const words = (name || email || 'S').trim().split(/\s+/);
  return words.length > 1
    ? `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase()
    : words[0].slice(0, 2).toUpperCase();
}

// Edit-profile modal (bottom sheet on mobile): avatar + cover with
// crop/reposition, display name, bio, optional private details
// (course, year level) and highlights. Saves to `profiles` with the
// column grants from migration #22; failures (including a missing
// migration) surface as an inline error, never a silent loss.
export default function EditProfileDialog({ open, user, profile, onClose, onSaved }) {
  const [fullName, setFullName] = useState('');
  const [bio, setBio] = useState('');
  const [course, setCourse] = useState('');
  const [yearLevel, setYearLevel] = useState('');
  const [highlightsText, setHighlightsText] = useState('');
  const [avatarBlob, setAvatarBlob] = useState(null);
  const [coverBlob, setCoverBlob] = useState(null);
  const [pendingCrop, setPendingCrop] = useState(null); // 'avatar' | 'cover'
  const [pendingFile, setPendingCropFile] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const avatarInputRef = useRef(null);
  const coverInputRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setFullName(profile?.full_name || '');
    setBio(profile?.bio || '');
    setCourse(profile?.course || '');
    setYearLevel(profile?.year_level || '');
    setHighlightsText(Array.isArray(profile?.highlights) ? profile.highlights.join('\n') : '');
    setAvatarBlob(null);
    setCoverBlob(null);
    setPendingCrop(null);
    setError('');
    setProgress(null);
  }, [open, profile]);

  const avatarPreview = useMemo(
    () => (avatarBlob ? URL.createObjectURL(avatarBlob) : (profile?.avatar_url || null)),
    [avatarBlob, profile?.avatar_url],
  );
  const coverPreview = useMemo(
    () => (coverBlob ? URL.createObjectURL(coverBlob) : (profile?.cover_url || null)),
    [coverBlob, profile?.cover_url],
  );
  useEffect(() => {
    if (!avatarBlob) return undefined;
    return () => URL.revokeObjectURL(avatarPreview);
  }, [avatarBlob, avatarPreview]);
  useEffect(() => {
    if (!coverBlob) return undefined;
    return () => URL.revokeObjectURL(coverPreview);
  }, [coverBlob, coverPreview]);

  if (!open) return null;

  function pickFile(kind, file) {
    setError('');
    if (!file) return;
    const problem = validateImageFile(file);
    if (problem) { setError(problem); return; }
    setPendingCrop(kind);
    setPendingCropFile(file);
  }

  function onCropConfirm(blob) {
    if (pendingCrop === 'avatar') setAvatarBlob(blob);
    if (pendingCrop === 'cover') setCoverBlob(blob);
    setPendingCrop(null);
    setPendingCropFile(null);
  }

  function validate() {
    const name = fullName.trim();
    if (name.length < 2 || name.length > 120) return 'Your full name must be between 2 and 120 characters.';
    if (bio.trim().length > 160) return 'Your bio must be 160 characters or fewer.';
    if (course.trim().length > 60) return 'Course must be 60 characters or fewer.';
    if (yearLevel.trim().length > 30) return 'Year level must be 30 characters or fewer.';
    return validateHighlights(parseHighlights(highlightsText));
  }

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    const problem = validate();
    if (problem) { setError(problem); return; }
    if (!user?.id) { setError('Please sign in again to save your profile.'); return; }
    setBusy(true);
    try {
      const stamp = Date.now();
      const updates = {
        full_name: fullName.trim(),
        bio: bio.trim() || null,
        course: course.trim() || null,
        year_level: yearLevel.trim() || null,
        highlights: parseHighlights(highlightsText),
      };
      const replaced = [];
      if (avatarBlob) {
        const path = `${user.id}/avatar-${stamp}.${extensionFor(avatarBlob)}`;
        updates.avatar_url = await uploadProfileBlob({
          bucket: BUCKET, path, blob: avatarBlob,
          onProgress: (f) => setProgress({ label: 'Uploading profile photo', fraction: f }),
        });
        const old = storagePathFromPublicUrl(profile?.avatar_url, BUCKET);
        if (old && old !== path) replaced.push(old);
      }
      if (coverBlob) {
        const path = `${user.id}/cover-${stamp}.${extensionFor(coverBlob)}`;
        updates.cover_url = await uploadProfileBlob({
          bucket: BUCKET, path, blob: coverBlob,
          onProgress: (f) => setProgress({ label: 'Uploading cover photo', fraction: f }),
        });
        const old = storagePathFromPublicUrl(profile?.cover_url, BUCKET);
        if (old && old !== path) replaced.push(old);
      }
      setProgress(null);
      const { data, error: updateError } = await supabase
        .from('profiles')
        .update(updates)
        .eq('id', user.id)
        .select('id')
        .maybeSingle();
      if (updateError) {
        if (/42703|column|schema cache/i.test(`${updateError.message} ${updateError.code || ''}`)) {
          throw new Error('Saving these profile fields needs the profile redesign database migration. Run supabase/profile_redesign_migration.sql (#22) in the Supabase SQL Editor, then try again.', { cause: updateError });
        }
        throw updateError;
      }
      if (!data) throw new Error('No profile was updated. Reload the page and try again.');
      if (replaced.length) removeStorageObjects(BUCKET, replaced);
      await onSaved?.();
      toast('Profile saved.', 'success');
      onClose();
    } catch (err) {
      setError(err.message || 'Unable to save your profile.');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <>
      <div
        className="sf-crop-backdrop"
        role="presentation"
        onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
      >
        <section className="sf-crop-dialog sf-profile-dialog" role="dialog" aria-modal="true" aria-labelledby="sf-edit-profile-title">
          <h2 id="sf-edit-profile-title">Edit profile</h2>
          <p className="muted">
            {profile?.role === 'renter'
              ? 'Your student profile is private — only you (and administrators) can see these details.'
              : 'Your photo and cover appear on your account pages.'}
          </p>
          {error && <Notice type="error">{error}</Notice>}
          <form className="form" onSubmit={save}>
            <div className="sf-edit-media-row">
              {avatarPreview
                ? <img className="sf-edit-avatar-preview" src={avatarPreview} alt="" />
                : <span className="sf-edit-avatar-preview" aria-hidden="true">{initials(fullName, user?.email)}</span>}
              <span>
                <button type="button" className="btn ghost" onClick={() => avatarInputRef.current?.click()} disabled={busy}>Change photo</button>
                <small>Square crop · JPG/PNG/WebP · 5 MB max · auto-compressed</small>
              </span>
              <input
                ref={avatarInputRef}
                type="file"
                accept={ACCEPT}
                className="sf-avatar-input"
                aria-label="Upload profile photo"
                onChange={(e) => { pickFile('avatar', e.target.files?.[0]); e.target.value = ''; }}
              />
            </div>
            <div className="sf-edit-media-row">
              {coverPreview
                ? <img className="sf-edit-cover-preview" src={coverPreview} alt="" />
                : <span className="sf-edit-cover-preview" aria-hidden="true" />}
              <span>
                <button type="button" className="btn ghost" onClick={() => coverInputRef.current?.click()} disabled={busy}>Change cover</button>
                <small>Wide banner crop · drag to reposition</small>
              </span>
              <input
                ref={coverInputRef}
                type="file"
                accept={ACCEPT}
                className="sf-avatar-input"
                aria-label="Upload cover photo"
                onChange={(e) => { pickFile('cover', e.target.files?.[0]); e.target.value = ''; }}
              />
            </div>
            <label>
              Display name
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} autoComplete="name" autoFocus disabled={busy} required />
            </label>
            <label>
              Bio <small>Optional · one line</small>
              <input value={bio} onChange={(e) => setBio(e.target.value)} maxLength={160} disabled={busy} placeholder="A short line about you…" />
            </label>
            <label>
              Course <small>Optional · private</small>
              <input value={course} onChange={(e) => setCourse(e.target.value)} maxLength={60} disabled={busy} placeholder="e.g. BS Information Technology" />
            </label>
            <label>
              Year level <small>Optional · private</small>
              <input value={yearLevel} onChange={(e) => setYearLevel(e.target.value)} maxLength={30} disabled={busy} placeholder="e.g. 3rd year" />
            </label>
            <label>
              Highlights <small>Optional · one per line, up to 5</small>
              <textarea value={highlightsText} onChange={(e) => setHighlightsText(e.target.value)} rows={3} maxLength={300} disabled={busy} placeholder={'Quiet study spot\nFast Wi-Fi'} />
            </label>
            {progress && (
              <div>
                <small>{progress.label}…</small>
                <div className="sf-profile-progress" role="progressbar" aria-valuenow={Math.round(progress.fraction * 100)} aria-valuemin={0} aria-valuemax={100}>
                  <span style={{ width: `${Math.round(progress.fraction * 100)}%` }} />
                </div>
              </div>
            )}
            <div className="sf-crop-actions">
              <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>Cancel</button>
              <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
            </div>
          </form>
        </section>
      </div>
      {pendingCrop && pendingFile && (
        <ImageCropDialog
          file={pendingFile}
          aspect={pendingCrop === 'avatar' ? 1 : 3}
          outputWidth={pendingCrop === 'avatar' ? AVATAR_OUTPUT.width : COVER_OUTPUT.width}
          outputHeight={pendingCrop === 'avatar' ? AVATAR_OUTPUT.height : COVER_OUTPUT.height}
          title={pendingCrop === 'avatar' ? 'Crop profile photo' : 'Reposition cover photo'}
          onConfirm={onCropConfirm}
          onClose={() => { setPendingCrop(null); setPendingCropFile(null); }}
        />
      )}
    </>
  );
}
