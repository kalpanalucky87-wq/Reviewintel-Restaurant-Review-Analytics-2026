import React, { useState } from 'react';
import { Icon } from '../components/Icon';
import { Button } from '../components/Button';
import { loginApi, registerApi } from '../api/client';

export function LoginPage({ onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [showLoginPwd, setShowLoginPwd] = useState(false);
  const [showRegisterPwd, setShowRegisterPwd] = useState(false);
  const [loginEmail, setLoginEmail] = useState('owner@reviewintel.in');
  const [loginPassword, setLoginPassword] = useState('reviewintel-2026');
  const [regName, setRegName] = useState('');
  const [regRestaurant, setRegRestaurant] = useState('Mane Thindi');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!loginEmail.trim() || !loginPassword.trim()) {
      setError('Please enter your email and password.');
      return;
    }

    setSubmitting(true);
    try {
      const { user } = await loginApi(loginEmail.trim(), loginPassword);
      await onAuthenticated(user);
    } catch (err) {
      setError(err.message || 'Sign in failed. Please check your email and password.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!regName.trim() || !regRestaurant.trim() || !regEmail.trim() || regPassword.length < 8) {
      setError('Please complete all fields with a password of at least 8 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const { user } = await registerApi({
        fullName: regName.trim(),
        restaurantName: regRestaurant.trim(),
        email: regEmail.trim(),
        password: regPassword,
        region: 'Bangalore, IN',
      });
      await onAuthenticated(user);
    } catch (err) {
      setError(err.message || 'Account creation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-gradient-to-br from-[#FEF9C3] via-[#FEF3C7] to-[#FFEDD5] text-stone-900">
      <aside className="hidden lg:flex lg:col-span-5 bg-gradient-to-br from-orange-600 to-amber-600 text-white p-10 flex-col justify-between min-h-screen">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-white/20 flex items-center justify-center text-white">
            <Icon name="restaurant" size={22} />
          </div>
          <div>
            <span className="font-headline text-title-lg block text-white">
              ReviewIntel
            </span>
            <span className="font-body text-body-sm text-orange-100 block">
              Restaurant Review Intelligence
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-6 max-w-md">
          <h1 className="font-headline text-display-lg text-white text-balance">
            Turn Zomato customer feedback into evidence-backed decisions.
          </h1>
          <p className="font-body text-body-lg text-orange-50 text-pretty">
            Aspect-level sentiment, customer review search, and grounded AI answers
            scoped strictly to each restaurant.
          </p>
          <div className="grid grid-cols-2 gap-4 pt-2">
            <div className="p-4 rounded-xl bg-white/15 backdrop-blur-sm">
              <span className="font-headline text-headline-md text-white tabular-nums block">
                8 Aspects
              </span>
              <span className="font-body text-body-sm text-orange-100">
                Food, staff, wait time &amp; more
              </span>
            </div>
            <div className="p-4 rounded-xl bg-white/15 backdrop-blur-sm">
              <span className="font-headline text-headline-md text-white tabular-nums block">
                100% Grounded
              </span>
              <span className="font-body text-body-sm text-orange-100">
                Answers cite real reviews only
              </span>
            </div>
          </div>
        </div>

        <p className="font-mono text-mono-sm text-orange-100">
          ReviewIntel Platform · Zomato Dataset + SQLite Auth
        </p>
      </aside>

      <main className="lg:col-span-7 flex items-center justify-center p-4 sm:p-10 min-h-screen">
        <div className="w-full max-w-md bg-white border border-orange-200/80 shadow-sm rounded-2xl p-6 sm:p-8 flex flex-col gap-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-headline text-headline-lg text-stone-900">
                {mode === 'login' ? 'Welcome back' : 'Create owner account'}
              </h2>
              <p className="font-body text-body-md text-stone-600">
                {mode === 'login'
                  ? 'Sign in to open the ReviewIntel dashboard'
                  : 'Register a new account saved in local SQLite'}
              </p>
            </div>
            <div className="lg:hidden w-9 h-9 rounded-lg bg-orange-600 flex items-center justify-center text-white shrink-0">
              <Icon name="restaurant" size={20} />
            </div>
          </div>

          <div
            role="tablist"
            className="grid grid-cols-2 gap-1 p-1 rounded bg-light-surface-container-low border border-light-outline-variant"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => {
                setMode('login');
                setError('');
                setNotice('');
              }}
              className={`py-2 px-3 rounded-sm font-label text-label-lg transition-colors duration-state-change ${
                mode === 'login'
                  ? 'bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant'
                  : 'text-light-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => {
                setMode('register');
                setError('');
                setNotice('');
              }}
              className={`py-2 px-3 rounded-sm font-label text-label-lg transition-colors duration-state-change ${
                mode === 'register'
                  ? 'bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant'
                  : 'text-light-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded bg-negative-container text-on-negative-container font-body text-body-sm"
            >
              {error}
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="p-3 rounded bg-teal-surface text-on-teal-surface font-body text-body-sm"
            >
              {notice}
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLoginSubmit} className="flex flex-col gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-lg text-light-on-surface">Work Email</span>
                <div className="relative flex items-center">
                  <Icon
                    name="mail"
                    size={18}
                    className="text-light-outline absolute left-3 pointer-events-none"
                  />
                  <input
                    type="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="owner@reviewintel.in"
                    className="w-full pl-9 pr-3 py-2 rounded bg-light-surface-container-lowest border border-light-outline-variant text-body-md text-light-on-surface placeholder:text-light-outline focus:border-teal-accent focus:ring-1 focus:ring-teal-accent"
                  />
                </div>
              </label>

              <label className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-lg text-light-on-surface">Password</span>
                </div>
                <div className="relative flex items-center">
                  <Icon
                    name="lock"
                    size={18}
                    className="text-light-outline absolute left-3 pointer-events-none"
                  />
                  <input
                    type={showLoginPwd ? 'text' : 'password'}
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    className="w-full pl-9 pr-10 py-2 rounded bg-light-surface-container-lowest border border-light-outline-variant text-body-md text-light-on-surface focus:border-teal-accent focus:ring-1 focus:ring-teal-accent"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPwd((prev) => !prev)}
                    aria-label="Toggle password visibility"
                    className="absolute right-3 text-light-outline hover:text-light-on-surface"
                  >
                    <Icon name={showLoginPwd ? 'visibility_off' : 'visibility'} size={18} />
                  </button>
                </div>
              </label>

              <Button
                type="submit"
                variant="primary"
                disabled={submitting}
                className="mt-2 w-full py-2.5"
              >
                {submitting ? 'Signing In...' : 'Sign In to Dashboard'}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="flex flex-col gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-lg text-light-on-surface">
                  Full Name
                </span>
                <input
                  type="text"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Ananya Rao"
                  className="w-full px-3 py-2 rounded bg-light-surface-container-lowest border border-light-outline-variant text-body-md text-light-on-surface placeholder:text-light-outline focus:border-teal-accent focus:ring-1 focus:ring-teal-accent"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-lg text-light-on-surface">
                  Restaurant Name
                </span>
                <input
                  type="text"
                  value={regRestaurant}
                  onChange={(e) => setRegRestaurant(e.target.value)}
                  placeholder="Mane Thindi"
                  className="w-full px-3 py-2 rounded bg-light-surface-container-lowest border border-light-outline-variant text-body-md text-light-on-surface placeholder:text-light-outline focus:border-teal-accent focus:ring-1 focus:ring-teal-accent"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-lg text-light-on-surface">Work Email</span>
                <input
                  type="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="you@restaurant.com"
                  className="w-full px-3 py-2 rounded bg-light-surface-container-lowest border border-light-outline-variant text-body-md text-light-on-surface placeholder:text-light-outline focus:border-teal-accent focus:ring-1 focus:ring-teal-accent"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-lg text-light-on-surface">Password</span>
                <div className="relative flex items-center">
                  <input
                    type={showRegisterPwd ? 'text' : 'password'}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full pl-3 pr-10 py-2 rounded bg-light-surface-container-lowest border border-light-outline-variant text-body-md text-light-on-surface placeholder:text-light-outline focus:border-teal-accent focus:ring-1 focus:ring-teal-accent"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegisterPwd((prev) => !prev)}
                    aria-label="Toggle registration password visibility"
                    className="absolute right-3 text-light-outline hover:text-light-on-surface"
                  >
                    <Icon name={showRegisterPwd ? 'visibility_off' : 'visibility'} size={18} />
                  </button>
                </div>
              </label>
              <Button
                type="submit"
                variant="primary"
                disabled={submitting}
                className="mt-2 w-full py-2.5"
              >
                {submitting ? 'Creating Account...' : 'Create Owner Account'}
              </Button>
            </form>
          )}

          <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant flex items-start gap-2.5">
            <Icon name="info" size={18} className="text-teal-accent shrink-0 mt-0.5" />
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Seeded account: <span className="font-mono">owner@reviewintel.in</span> /{' '}
              <span className="font-mono">reviewintel-2026</span>, or create your own account.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
