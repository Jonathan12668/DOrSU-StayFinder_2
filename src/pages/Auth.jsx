
import { friendlyError } from '../lib/errorMessage';
import { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { Eye, EyeOff } from 'lucide-react';
import Notice from '../components/Notice';

export default function Auth({ register = false }) {
  const [f, setF] = useState({
    full_name: '',
    email: '',
    phone: '',
    password: ''
  });

  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [confirmTouched, setConfirmTouched] = useState(false);
  const passwordsMismatch = register && confirmPassword.length > 0 && confirmPassword !== f.password;
  const showConfirmError = confirmTouched && confirmPassword !== f.password;

  const { configured } = useAuth();
  const nav = useNavigate();
  const [searchParams] = useSearchParams();
  // Internal return path set by ProtectedRoute (e.g. /property/:id after login).
  const rawNext = searchParams.get('next') || '';
  const nextPath = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/';

  function change(e) {
    setF(prev => ({
      ...prev,
      [e.target.name]: e.target.value
    }));
  }

  async function submit(e) {
    e.preventDefault();

    // Client-side match check: never reach the API with mismatched passwords.
    if (register && f.password !== confirmPassword) {
      setConfirmTouched(true);
      setError('Passwords do not match. Please re-enter your password in both fields.');
      return;
    }

    setBusy(true);
    setError('');
    setMessage('');

    try {
      if (!supabase) {
        throw new Error(
          'Supabase is not configured. Check your environment variables.'
        );
      }

      if (forgot) {
        const { error } = await supabase.auth.resetPasswordForEmail(
          f.email,
          {
            redirectTo: `${window.location.origin}/reset-password`
          }
        );

        if (error) throw error;

        setMessage(
          'If an account exists with this email, password reset instructions will be sent.'
        );

      } else if (register) {
        // Re-validate immediately before the API call. The confirm value is
        // validation-only: it is never sent to Supabase or stored anywhere —
        // the signUp payload below is constructed without it.
        if (f.password !== confirmPassword) {
          setConfirmTouched(true);
          throw new Error('Passwords do not match.');
        }
        const { data, error } = await supabase.auth.signUp({
          email: f.email,
          password: f.password,
          options: {
            data: {
              full_name: f.full_name.trim(),
              phone: f.phone.trim()
            }
          }
        });

        if (error) throw error;

        if (data.session) {
          nav(nextPath);
        } else {
          setMessage(
            'Account created. Check your email if confirmation is required before signing in.'
          );
        }

      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: f.email,
          password: f.password
        });

        if (error) throw error;

        nav(nextPath);
      }

    } catch (x) {
      setError(friendlyError(x, 'Unable to complete your request.'));
    } finally {
      setBusy(false);
    }
  }

  const title = forgot
    ? 'Reset your password'
    : register
      ? 'Join StayFinder'
      : 'Sign in';

  return (
    <section className="authgrid">
      <div className="authvisual">
        <span className="eyebrow">YOUR NEXT CHAPTER STARTS HERE</span>

        <h1>
          Find your place
          <br />
          <em>near campus.</em>
        </h1>

        <p>
          Explore student-friendly boarding houses around DOrSU
          and make your next move with confidence.
        </p>

        <div className="chips">
          <span>Student-first discovery</span>
          <span>Property information</span>
        </div>
      </div>

      <div className="authside">
        <div className="authbox">
          <span className="eyebrow">
            {forgot
              ? 'ACCOUNT RECOVERY'
              : register
                ? 'CREATE YOUR ACCOUNT'
                : 'WELCOME BACK'}
          </span>

          <h2>{title}</h2>

          <p className="muted">
            {forgot
              ? 'Enter your email address to receive password reset instructions.'
              : register
                ? 'Create a student account to discover and save places. Apply to become a Boarding House Owner from your profile.'
                : 'Continue to your StayFinder workspace.'}
          </p>

          {!configured && (
            <Notice type="warning">
              Supabase setup required. Configure your environment variables first.
            </Notice>
          )}

          {error && <Notice type="error">{error}</Notice>}
          {message && <Notice type="success">{message}</Notice>}

          <form className="form" onSubmit={submit}>
            {register && (
              <>
                <label>
                  Full name
                  <input
                    name="full_name"
                    value={f.full_name}
                    onChange={change}
                    required
                    maxLength={120}
                    autoComplete="name"
                  />
                </label>

                <label>
                  Phone number <small>Optional</small>
                  <input
                    name="phone"
                    value={f.phone}
                    onChange={change}
                    maxLength={30}
                    autoComplete="tel"
                  />
                </label>
                <div className="account-type-note">
                  <span className="account-type-icon">✓</span>
                  <span>
                    <b>Student account</b>
                    <small>
                      Every new registration starts as a standard student account.
                      Owner privileges are granted only after an administrator
                      approves an owner application.
                    </small>
                  </span>
                </div>
              </>
            )}

            <label>
              Email address
              <input
                type="email"
                name="email"
                value={f.email}
                onChange={change}
                required
                maxLength={254}
                autoComplete="email"
              />
            </label>

            {!forgot && (
              <label>
                Password
                <span className="password-wrap">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    value={f.password}
                    onChange={change}
                    minLength={8}
                    required
                    autoComplete={register ? 'new-password' : 'current-password'}
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                </span>
              </label>
            )}

            {register && !forgot && (
              <label>
                Confirm Password
                <span className="password-wrap">
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    name="confirm-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    onBlur={() => setConfirmTouched(true)}
                    minLength={8}
                    required
                    autoComplete="new-password"
                    aria-invalid={showConfirmError || passwordsMismatch}
                    aria-describedby={showConfirmError ? 'confirm-password-error' : undefined}
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showConfirmPassword}
                  >
                    {showConfirmPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                </span>
                {(showConfirmError || passwordsMismatch) && (
                  <span className="field-error" id="confirm-password-error" role="alert">
                    Passwords do not match.
                  </span>
                )}
              </label>
            )}

            <button
              className="btn primary wide"
              disabled={busy || !configured}
            >
              {busy
                ? 'Please wait…'
                : forgot
                  ? 'Send reset instructions'
                  : register
                    ? 'Create account'
                    : 'Sign in'}
            </button>
          </form>

          {!register && !forgot && (
            <p className="switch">
              <button
                type="button"
                className="text-link"
                onClick={() => {
                  setForgot(true);
                  setError('');
                  setMessage('');
                }}
              >
                Forgot your password?
              </button>
            </p>
          )}

          {forgot && (
            <p className="switch">
              <button
                type="button"
                className="text-link"
                onClick={() => {
                  setForgot(false);
                  setError('');
                  setMessage('');
                }}
              >
                Back to sign in
              </button>
            </p>
          )}

          {!forgot && (
            <p className="switch">
              {register
                ? 'Already have an account?'
                : 'New to StayFinder?'}{' '}
              <Link to={register ? '/login' : '/register'}>
                {register ? 'Log in' : 'Create an account'}
              </Link>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

// Password reset page
export function ResetPassword() {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  const nav = useNavigate();
  const { signOut } = useAuth();

  useEffect(() => {
    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }

    let active = true;

    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!active) return;

        if (
          event === 'PASSWORD_RECOVERY' ||
          (event === 'SIGNED_IN' && session)
        ) {
          setReady(true);
        }
      }
    );

    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;

      if (error) {
        setError('Unable to verify your password reset session.');
        return;
      }

      if (data.session) {
        setReady(true);
      } else {
        setError(
          'Your password reset link is invalid or has expired. Request a new one.'
        );
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  async function submit(e) {
    e.preventDefault();

    setError('');
    setMessage('');

    if (password.length < 8) {
      setError('Your password must contain at least 8 characters.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Your passwords do not match.');
      return;
    }

    setBusy(true);

    try {
      const { error } = await supabase.auth.updateUser({
        password
      });

      if (error) throw error;

      setMessage('Your password has been updated successfully.');

      await signOut();

      setTimeout(() => {
        nav('/login');
      }, 1500);

    } catch (x) {
      setError(friendlyError(x, 'Unable to update your password.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="authgrid">
      <div className="authvisual">
        <span className="eyebrow">ACCOUNT SECURITY</span>
        <h1>
          A fresh start.
          <br />
          <em>A secure account.</em>
        </h1>
        <p>Choose a new password for your StayFinder account.</p>
      </div>

      <div className="authside">
        <div className="authbox">
          <span className="eyebrow">PASSWORD RECOVERY</span>
          <h2>Create a new password</h2>
          <p className="muted">
            Enter your new password below.
          </p>

          {error && <Notice type="error">{error}</Notice>}
          {message && <Notice type="success">{message}</Notice>}

          {!ready ? (
            <p className="muted">
              Waiting for a valid password reset session.
            </p>
          ) : (
            <form className="form" onSubmit={submit}>
              <label>
                New password
                <input
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  minLength={8}
                  required
                  autoComplete="new-password"
                />
              </label>

              <label>
                Confirm new password
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  minLength={8}
                  required
                  autoComplete="new-password"
                />
              </label>

              <button
                className="btn primary wide"
                disabled={busy}
              >
                {busy ? 'Updating…' : 'Update password'}
              </button>
            </form>
          )}

          <p className="switch">
            <Link to="/login">Back to sign in</Link>
          </p>
        </div>
      </div>
    </section>
  );
}
