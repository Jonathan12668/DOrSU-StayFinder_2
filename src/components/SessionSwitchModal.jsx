// Shown in a tab when another tab signed in as a different user.
// The tab must not quietly keep showing the previous user's data behind
// queries that now run as the new account, so there is deliberately no
// dismiss/close button — pick one of the two actions.
export default function SessionSwitchModal({ label, onContinue, onLoginAgain }) {
  const name = label || 'another account';
  return (
    <div className="sf-session-overlay" role="alertdialog" aria-modal="true" aria-labelledby="sf-session-title">
      <div className="sf-session-dialog">
        <h2 id="sf-session-title">Account changed in another tab</h2>
        <p>
          You've been signed in as <strong>{name}</strong> in another tab.
          This tab still shows the previous account's pages.
        </p>
        <div className="sf-session-actions">
          <button
            type="button"
            className="sf-btn sf-btn-primary"
            autoFocus
            onClick={onContinue}
          >
            Continue as {name}
          </button>
          <button type="button" className="sf-btn sf-btn-secondary" onClick={onLoginAgain}>
            Log in again
          </button>
        </div>
      </div>
    </div>
  );
}
