import { Camera, ImagePlus } from 'lucide-react';

// Shared social-profile header: cover banner, overlapping circular
// avatar, identity row (name, badge, role/tagline, bio, stats) and an
// actions slot. Used by the BH public page (/property/:id) and the
// account pages (/account). Purely presentational — data and actions
// come from the parent page.
export default function ProfileHeader({
  coverSrc,
  coverAlt = '',
  avatarSrc,
  avatarAlt = '',
  initials = '',
  name,
  nameLevel = 'h1',
  badge,
  roleLine,
  bio,
  stats,
  actions,
  onEditCover,
  onEditAvatar,
  editCoverLabel = 'Edit cover photo',
  changePhotoLabel = 'Change photo',
}) {
  const Heading = nameLevel === 'h2' ? 'h2' : 'h1';
  return (
    <div className="sf-profile-head">
      <div className="sf-profile-cover">
        {coverSrc ? (
          <img className="sf-profile-cover-img" src={coverSrc} alt={coverAlt} />
        ) : (
          <div className="sf-profile-cover-brand" aria-hidden="true">
            <span className="sf-profile-cover-mark">S</span>
            <span className="sf-profile-cover-word">StayFinder</span>
          </div>
        )}
        {onEditCover && (
          <button type="button" className="btn ghost sf-profile-edit-cover" onClick={onEditCover}>
            <ImagePlus size={15} aria-hidden="true" /> {editCoverLabel}
          </button>
        )}
      </div>
      <div className="sf-profile-headrow">
        <div className="sf-profile-avatar-wrap">
          {avatarSrc ? (
            <img className="sf-profile-avatar" src={avatarSrc} alt={avatarAlt} />
          ) : (
            <span className="sf-profile-avatar sf-profile-avatar-fallback" aria-hidden="true">{initials || 'S'}</span>
          )}
          {onEditAvatar && (
            <button type="button" className="sf-profile-change-photo" onClick={onEditAvatar} aria-label={changePhotoLabel}>
              <Camera size={13} aria-hidden="true" /> {changePhotoLabel}
            </button>
          )}
        </div>
        <div className="sf-profile-identity">
          <Heading className="sf-profile-name">
            {name}
            {badge && <span className="sf-profile-vbadge">{badge}</span>}
          </Heading>
          {roleLine && <p className="sf-profile-roleline">{roleLine}</p>}
          {bio && <p className="sf-profile-bio">{bio}</p>}
          {stats && <div className="sf-profile-stats">{stats}</div>}
        </div>
        {actions && <div className="sf-profile-actions">{actions}</div>}
      </div>
    </div>
  );
}
