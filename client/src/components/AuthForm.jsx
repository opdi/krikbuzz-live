import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiClient, ApiError } from '../api/client.js';
import { useAuthStore } from '../store/useAuthStore.js';

export default function AuthForm({ mode = 'login' }) {
  const isSignup = mode === 'signup';
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAuth);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [details, setDetails] = useState([]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setDetails([]);

    const trimmedEmail = email.trim();
    const trimmedName = name.trim();

    if (!trimmedEmail || !password || (isSignup && !trimmedName)) {
      setError('Please fill in all required fields.');
      return;
    }
    if (isSignup && password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const result = isSignup
        ? await apiClient.signup({ email: trimmedEmail, password, name: trimmedName })
        : await apiClient.login({ email: trimmedEmail, password });

      setAuth(result.token, result.user);
      navigate('/', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setDetails(Array.isArray(err.details) ? err.details : []);
      } else {
        setError('Network error. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl bg-slate-900 border border-slate-800 p-6 space-y-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">
            {isSignup ? 'Create fan account' : 'Sign in to KRikbuzz Live'}
          </h1>
          <p className="text-sm text-slate-400">
            {isSignup
              ? 'Sign up as a fan to submit predictions, chat, and Ask the Match.'
              : 'Enter your email and password to continue.'}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-red-950/60 border border-red-800 text-red-200 text-sm space-y-1"
          >
            <p className="font-medium">{error}</p>
            {details.length > 0 && (
              <ul className="list-disc list-inside text-xs text-red-300">
                {details.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {isSignup && (
            <div className="space-y-1">
              <label htmlFor="auth-name" className="block text-sm font-medium text-slate-200">
                Display name
              </label>
              <input
                id="auth-name"
                type="text"
                autoComplete="name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                placeholder="Virat Fan"
              />
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="auth-email" className="block text-sm font-medium text-slate-200">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              placeholder="fan@example.com"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="auth-password" className="block text-sm font-medium text-slate-200">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={isSignup ? 'new-password' : 'current-password'}
              required
              minLength={isSignup ? 8 : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              placeholder={isSignup ? 'At least 8 characters' : 'Your password'}
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-4 py-2.5 text-sm font-semibold text-white transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            {submitting
              ? (isSignup ? 'Creating account...' : 'Signing in...')
              : (isSignup ? 'Sign up' : 'Log in')}
          </button>
        </form>

        <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-sm text-slate-400">
          {isSignup ? (
            <span>
              Already have an account?{' '}
              <Link to="/login" className="text-emerald-400 hover:underline">
                Log in
              </Link>
            </span>
          ) : (
            <span>
              New here?{' '}
              <Link to="/signup" className="text-emerald-400 hover:underline">
                Sign up
              </Link>
            </span>
          )}
          <Link to="/" className="text-slate-300 hover:underline">
            Back to match
          </Link>
        </div>
      </div>
    </main>
  );
}
