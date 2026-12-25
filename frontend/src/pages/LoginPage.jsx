import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogIn, UserPlus, ShieldCheck, Store } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { Field } from '../components/common/ui';

export default function LoginPage() {
  const { login, signup, shop, demo, authDisabled, openWithoutLogin } = useAuth();

  const navigate = useNavigate();

  const [tab, setTab] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const switchTab = (next) => {
    if (busy) return;
    setTab(next);
    setError('');
  };

  const fillDemo = () => {
    if (!demo) return;
    setTab('login');
    setEmail(demo.email);
    setPassword(demo.password);
    setError('');
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const em = email.trim().toLowerCase();
    if (!em) return setError('Enter your email address.');
    if (!/^\S+@\S+\.\S+$/.test(em)) return setError('Enter a valid email address.');
    if (!password) return setError('Enter your password.');
    if (tab === 'signup') {
      if (name.trim().length < 2) return setError('Enter your full name.');
      if (password.length < 6) return setError('Password must be at least 6 characters.');
      if (password !== confirm) return setError('Passwords do not match.');
    }
    setBusy(true);
    setError('');
    // Sign out in a portal keeps its address, and the owner would then land in that portal.
    // Portal staff are sent on to their own portal from the start page.
    if (window.location.pathname.startsWith('/portal/')) navigate('/', { replace: true });
    try {
      if (tab === 'login') await login(em, password);
      else await signup(name.trim(), em, password);
    } catch (err) {
      setError(err?.message || 'Could not sign you in.');
    } finally {
      setBusy(false);
    }
    return undefined;
  };

  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="login-brand">
          <span className="brand-logo" aria-hidden="true">
            <span className="mono-c">C</span>
            <span className="mono-l">L</span>
          </span>
          <div>
            <div className="brand-name">{shop?.name ?? 'Civara Laundry'}</div>
            <div className="brand-sub">{shop?.branch ? `${shop.branch} - Laundry management` : 'Laundry management'}</div>
          </div>
        </div>

        <div>
          <h1>{tab === 'login' ? 'Sign in' : 'Create owner account'}</h1>
          <p className="login-sub" style={{ marginTop: 6 }}>
            {tab === 'login'
              ? 'Use your work email and password to open your workspace.'
              : 'Each account gets its own private workspace with full owner access, separate from other accounts.'}
          </p>
        </div>

        <div className="login-tabs" role="tablist" aria-label="Account">
          <button type="button" role="tab" aria-selected={tab === 'login'} className={`login-tab ${tab === 'login' ? 'active' : ''}`} onClick={() => switchTab('login')}>
            <LogIn size={15} /> Sign in
          </button>
          <button type="button" role="tab" aria-selected={tab === 'signup'} className={`login-tab ${tab === 'signup' ? 'active' : ''}`} onClick={() => switchTab('signup')}>
            <UserPlus size={15} /> Create account
          </button>
        </div>

        <form className="login-form" onSubmit={submit} noValidate>
          {tab === 'signup' && (
            <Field label="Full name *" htmlFor="login-name">
              <input
                id="login-name"
                className="input"
                value={name}
                onChange={(e) => { setName(e.target.value); setError(''); }}
                placeholder="e.g. Ritika Civara"
                autoComplete="name"
                autoFocus
              />
            </Field>
          )}
          <Field label="Email *" htmlFor="login-email">
            <input
              id="login-email"
              className="input"
              type="email"
              value={email}
              onChange={(e) => { setEmail(e.target.value); setError(''); }}
              placeholder="you@civara.com"
              autoComplete="email"
              autoFocus={tab === 'login'}
            />
          </Field>
          <Field label="Password *" htmlFor="login-password">
            <input
              id="login-password"
              className="input"
              type="password"
              value={password}
              onChange={(e) => { setPassword(e.target.value); setError(''); }}
              placeholder={tab === 'signup' ? 'At least 6 characters' : 'Your password'}
              autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
            />
          </Field>
          {tab === 'signup' && (
            <Field label="Confirm password *" htmlFor="login-confirm">
              <input
                id="login-confirm"
                className="input"
                type="password"
                value={confirm}
                onChange={(e) => { setConfirm(e.target.value); setError(''); }}
                placeholder="Type it again"
                autoComplete="new-password"
              />
            </Field>
          )}

          {error && <div className="form-error" role="alert">{error}</div>}

          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {tab === 'login' ? <LogIn size={16} /> : <UserPlus size={16} />}
            {busy ? 'Please wait...' : tab === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        {demo && (
          <div className="login-demo">
            <div className="login-demo-text">
              <ShieldCheck size={16} />
              <div>
                <strong>Demo owner</strong>
                <span>{demo.email} / {demo.password}</span>
              </div>
            </div>
            <button type="button" className="btn btn-sm" onClick={fillDemo}>Use demo</button>
          </div>
        )}

        <p className="login-hint">
          Staff sign in with the email and password set for them on the Staff page. Riders, warehouse staff and washing staff then see only their own portal.
        </p>

        {authDisabled && (
          <button type="button" className="btn btn-block" onClick={() => { navigate('/'); openWithoutLogin(); }} disabled={busy}>
            <Store size={16} /> Open the shop without login
          </button>
        )}
      </div>
    </div>
  );
}
