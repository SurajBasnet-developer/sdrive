import { AlertCircle, ArrowLeft, CheckCircle2, Eye, EyeOff, Lock, Shield } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { apiRequest } from '../api';
import type { PublicSettings, PublicUser } from '../types';

interface AuthViewProps {
  settings: PublicSettings;
  initialMode?: 'login' | 'register' | 'setup';
  onSuccess: (user: PublicUser, token: string) => void;
  onCancel?: () => void;
  onRefreshSettings: () => Promise<void>;
}

const VAULT_PHOTO = '/src/assets/images/personal_vault_minimal_1798650421910.jpg';

export function AuthView({
  settings,
  initialMode,
  onSuccess,
  onCancel,
  onRefreshSettings,
}: AuthViewProps) {
  const defaultMode: 'login' | 'register' | 'setup' =
    initialMode || (settings.setupRequired ? 'setup' : 'login');

  const [mode, setMode] = useState<'login' | 'register' | 'setup'>(defaultMode);
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<'student' | 'faculty'>('faculty');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const resetMessages = () => {
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();

    if (mode === 'setup' || mode === 'register') {
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'setup') {
        const res = await apiRequest<{ user: PublicUser; token: string }>('/api/auth/setup-admin', {
          method: 'POST',
          body: JSON.stringify({
            username,
            email,
            displayName,
            department: 'Personal',
            password,
          }),
        });
        await onRefreshSettings();
        onSuccess(res.user, res.token);
      } else if (mode === 'login') {
        const res = await apiRequest<{ user: PublicUser; token: string }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ identifier, password }),
        });
        onSuccess(res.user, res.token);
      } else {
        const res = await apiRequest<{
          user?: PublicUser;
          token?: string;
          pendingApproval?: boolean;
          message?: string;
        }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            username,
            email,
            displayName,
            department: 'Personal',
            password,
            role,
          }),
        });
        if (res.pendingApproval) {
          setNotice(res.message || 'Account created and awaiting owner approval.');
          setPassword('');
          setConfirmPassword('');
          setMode('login');
        } else if (res.user && res.token) {
          onSuccess(res.user, res.token);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F4F1] px-4 py-8 md:flex md:items-center md:justify-center md:p-10">
      <div className="mx-auto grid w-full max-w-5xl grid-cols-1 items-stretch overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-[0_24px_60px_-24px_rgba(15,23,42,0.18)] lg:grid-cols-12">
        {/* Editorial Personal Studio Panel */}
        <div className="relative hidden min-h-[580px] flex-col justify-between overflow-hidden bg-zinc-950 lg:col-span-5 lg:flex">
          {!imgFailed ? (
            <img
              src={VAULT_PHOTO}
              alt="Minimalist private home workspace desk"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-zinc-900 to-zinc-800">
              <Shield className="h-20 w-20 text-white/20" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-zinc-950/35 to-zinc-950/20" />

          <div className="relative z-10 flex items-center gap-2.5 p-8 text-white">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 backdrop-blur-md">
              <Lock className="h-4 w-4 text-white" />
            </div>
            <span className="font-display text-sm font-semibold tracking-tight text-white">
              {settings.siteName}
            </span>
          </div>

          <div className="relative z-10 p-8 text-white">
            <p className="text-xs font-medium tracking-wide text-stone-300">
              {settings.institutionName}
            </p>
            <h2 className="mt-2 font-display text-2xl font-semibold leading-snug tracking-tight text-white">
              Your private space for every file that matters.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-stone-300">
              Organize folders, preview documents, and download safely from any of your devices —
              accessible only after you sign in.
            </p>
          </div>
        </div>

        {/* Form Column */}
        <div className="flex flex-col justify-center p-7 sm:p-12 lg:col-span-7">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="mb-6 inline-flex w-fit items-center gap-1.5 text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-900 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Drive
            </button>
          )}

          <div>
            <div className="mb-4 flex items-center gap-2 lg:hidden">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-900 text-white">
                <Lock className="h-4 w-4" />
              </div>
              <span className="font-display text-base font-semibold tracking-tight text-zinc-900">
                {settings.siteName}
              </span>
            </div>

            <h1 className="font-display text-2xl font-semibold tracking-tight text-zinc-900">
              {mode === 'setup'
                ? 'Set Up Owner Account'
                : mode === 'register'
                ? 'Create Account'
                : 'Welcome back'}
            </h1>
            <p className="mt-1.5 text-sm text-zinc-500">
              {mode === 'setup'
                ? 'Claim your private owner account. Setup locks automatically once complete.'
                : mode === 'register'
                ? 'Create a private login to browse and download files in this Drive.'
                : 'Sign in to access your folders, previews, and private downloads.'}
            </p>
          </div>

          {/* Mode Switcher */}
          {!settings.setupRequired ? (
            settings.allowSelfRegistration && (
              <div className="mt-6 flex items-center gap-1 rounded-xl bg-stone-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    resetMessages();
                  }}
                  className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
                    mode === 'login'
                      ? 'bg-white text-zinc-900 shadow-sm'
                      : 'text-zinc-500 hover:text-zinc-900'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    resetMessages();
                  }}
                  className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
                    mode === 'register'
                      ? 'bg-white text-zinc-900 shadow-sm'
                      : 'text-zinc-500 hover:text-zinc-900'
                  }`}
                >
                  Create Account
                </button>
              </div>
            )
          ) : (
            <div className="mt-6 flex items-center gap-1 rounded-xl bg-stone-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('setup');
                  resetMessages();
                }}
                className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
                  mode === 'setup'
                    ? 'bg-white text-zinc-900 shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-900'
                }`}
              >
                First-Run Setup
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  resetMessages();
                }}
                className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white text-zinc-900 shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-900'
                }`}
              >
                Sign In
              </button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/80 px-3.5 py-2.5 text-xs text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="mt-5 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2.5 text-xs text-emerald-800"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {mode === 'login' ? (
              <div>
                <label htmlFor="auth-identifier" className="block text-xs font-medium text-zinc-700">
                  Username or Email
                </label>
                <input
                  id="auth-identifier"
                  type="text"
                  required
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Enter your username or email"
                  className="mt-1.5 w-full rounded-xl border border-stone-200 bg-stone-50/60 px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-zinc-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
                />
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="auth-display" className="block text-xs font-medium text-zinc-700">
                      Full Name
                    </label>
                    <input
                      id="auth-display"
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Your name"
                      className="mt-1.5 w-full rounded-xl border border-stone-200 bg-stone-50/60 px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-zinc-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-username" className="block text-xs font-medium text-zinc-700">
                      Username
                    </label>
                    <input
                      id="auth-username"
                      type="text"
                      required
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="e.g. suraj"
                      className="mt-1.5 w-full rounded-xl border border-stone-200 bg-stone-50/60 px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-zinc-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="auth-email" className="block text-xs font-medium text-zinc-700">
                    Email Address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="mt-1.5 w-full rounded-xl border border-stone-200 bg-stone-50/60 px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-zinc-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
                  />
                </div>

                {mode === 'register' && (
                  <div>
                    <label htmlFor="auth-role" className="block text-xs font-medium text-zinc-700">
                      Access Level
                    </label>
                    <select
                      id="auth-role"
                      value={role}
                      onChange={(e) => setRole(e.target.value as 'student' | 'faculty')}
                      className="mt-1.5 w-full rounded-xl border border-stone-200 bg-stone-50/60 px-3.5 py-2.5 text-sm text-zinc-900 focus:border-zinc-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
                    >
                      <option value="student">Viewer (Browse, preview, and download)</option>
                      <option value="faculty">Editor (Upload, organize, and download)</option>
                    </select>
                  </div>
                )}
              </>
            )}

            <div className={mode === 'login' ? '' : 'grid grid-cols-1 gap-4 sm:grid-cols-2'}>
              <div>
                <label htmlFor="auth-password" className="block text-xs font-medium text-zinc-700">
                  Password
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'login' ? 'Enter your password' : 'Minimum 8 characters'}
                    className="w-full rounded-xl border border-stone-200 bg-stone-50/60 py-2.5 pl-3.5 pr-10 text-sm text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-zinc-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {(mode === 'register' || mode === 'setup') && (
                <div>
                  <label htmlFor="auth-confirm" className="block text-xs font-medium text-zinc-700">
                    Confirm Password
                  </label>
                  <input
                    id="auth-confirm"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="mt-1.5 w-full rounded-xl border border-stone-200 bg-stone-50/60 px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-zinc-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
                  />
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="mt-2 w-full rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-all hover:bg-zinc-800 disabled:opacity-60 cursor-pointer"
            >
              {submitting
                ? 'Please wait…'
                : mode === 'setup'
                ? 'Create Owner Account'
                : mode === 'register'
                ? 'Create Account'
                : 'Sign In to Drive'}
            </button>
          </form>

          <p className="mt-6 flex items-center gap-2 text-xs text-zinc-500">
            <Lock className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            Private Drive — downloads and previews require an authenticated sign-in.
          </p>
        </div>
      </div>
    </div>
  );
}
