import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { Icon } from '../components/Icon';
import { Button } from '../components/Button';
import { ThemeToggle } from '../context/ThemeContext';
import { ReviewsToInsightsBg } from '../components/ReviewsToInsightsBg';
import { loginApi, registerApi } from '../api/client';

const RestaurantLoginScene = lazy(() => import('../components/three/RestaurantLoginScene'));

function SceneLoadingFallback() {
  return (
    <div className="ri-food-scene mx-auto" aria-hidden="true">
      <div className="ri-food-stage">
        <div className="ri-plate-3d">
          <div className="ri-plate-rim-3d" />
          <div className="ri-bowl-3d">
            <div className="ri-curry-3d" />
            <div className="ri-garnish-3d ri-garnish-a" />
            <div className="ri-garnish-3d ri-garnish-b" />
          </div>
        </div>
        <div className="ri-steam-3d ri-steam-1" />
        <div className="ri-steam-3d ri-steam-2" />
        <div className="ri-steam-3d ri-steam-3" />
        <div className="ri-badge-3d">★ 4.8</div>
      </div>
    </div>
  );
}

export function LoginPage({ onAuthenticated }) {
  const pageRef = useRef(null);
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

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return undefined;
    }

    const ctx = gsap.context(() => {
      gsap.from('.gsap-login-brand', {
        opacity: 0,
        y: 16,
        duration: 0.55,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
      });
      gsap.from('.gsap-login-card', {
        opacity: 0,
        y: 18,
        duration: 0.55,
        delay: 0.08,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
      });
    }, pageRef);

    return () => ctx.revert();
  }, []);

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
      const ok = await onAuthenticated(user);
      if (ok === false) {
        setError('Account created, but server data could not be loaded. Please try signing in.');
      }
    } catch (err) {
      setError(err.message || 'Account creation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div ref={pageRef} className="relative min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[var(--bg-page)] text-[var(--text-primary)] overflow-hidden">
      <ReviewsToInsightsBg intensity="full" />
      <aside
        className="relative hidden lg:flex lg:col-span-5 text-[#F8F1F6] p-10 flex-col justify-between min-h-screen overflow-hidden border-r border-[#E9B872]/20"
        style={{ background: 'linear-gradient(155deg, #160A17 0%, #2A1230 58%, #3E1848 100%)' }}
      >
        <div
          className="pointer-events-none absolute -top-24 -left-24 w-72 h-72 rounded-full blur-3xl opacity-30"
          style={{ background: 'radial-gradient(circle, #E9B872 0%, transparent 70%)' }}
          aria-hidden="true"
        />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#E9B872]/15 border border-[#E9B872]/35 backdrop-blur-md flex items-center justify-center text-[#E9B872]">
            <Icon name="restaurant" size={22} />
          </div>
          <div>
            <span className="font-headline text-title-lg block text-[#F8F1F6]">
              ReviewIntel
            </span>
            <span className="font-body text-body-sm text-[#C8B8C8] block">
              Restaurant Review Intelligence
            </span>
          </div>
        </div>

        <div className="gsap-login-brand relative z-10 flex flex-col gap-5 max-w-md">
          <div className="w-full h-56 rounded-2xl bg-[#160A17]/55 backdrop-blur-md border border-[#E9B872]/25 shadow-[0_18px_40px_rgba(0,0,0,0.45)] overflow-hidden flex items-center justify-center">
            <Suspense fallback={<SceneLoadingFallback />}>
              <RestaurantLoginScene className="w-full h-full" />
            </Suspense>
          </div>
          <h1 className="font-headline text-display-lg text-[#F8F1F6] text-balance">
            Turn customer feedback into evidence-backed decisions.
          </h1>
          <p className="font-body text-body-lg text-[#C8B8C8] text-pretty">
            Aspect-level sentiment, dish intelligence, and grounded AI answers
            scoped strictly to each restaurant.
          </p>
          <div className="grid grid-cols-2 gap-4 pt-1">
            <div className="p-4 rounded-xl bg-[#2A1230]/65 backdrop-blur-md border border-[#E9B872]/25">
              <span className="font-headline text-headline-md text-[#E9B872] tabular-nums block">
                8 Aspects
              </span>
              <span className="font-body text-body-sm text-[#C8B8C8]">
                Food, staff, wait time &amp; more
              </span>
            </div>
            <div className="p-4 rounded-xl bg-[#2A1230]/65 backdrop-blur-md border border-[#E9B872]/25">
              <span className="font-headline text-headline-md text-[#E9B872] tabular-nums block">
                100% Grounded
              </span>
              <span className="font-body text-body-sm text-[#C8B8C8]">
                Answers cite real reviews only
              </span>
            </div>
          </div>
        </div>

        <p className="relative z-10 font-mono text-mono-sm text-[#C8B8C8]/85">
          ReviewIntel Platform
        </p>
      </aside>

      <main className="relative z-10 lg:col-span-7 flex flex-col items-center justify-center p-4 sm:p-10 min-h-screen gap-4">
        {/* Compact 3D glass banner on mobile/tablet */}
        <div
          className="lg:hidden w-full max-w-md h-40 rounded-2xl border border-[#E9B872]/30 overflow-hidden shadow-lg"
          style={{ background: 'linear-gradient(155deg, #160A17 0%, #2A1230 65%, #3E1848 100%)' }}
        >
          <Suspense fallback={<SceneLoadingFallback />}>
            <RestaurantLoginScene className="w-full h-full" />
          </Suspense>
        </div>

        <div
          className="gsap-login-card w-full max-w-md ri-card backdrop-blur-xl bg-[var(--bg-card)]/95 border border-[var(--accent-border)] p-6 sm:p-8 flex flex-col gap-6"
        >
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-headline text-headline-lg text-[var(--text-primary)]">
                {mode === 'login' ? 'Welcome back' : 'Create owner account'}
              </h2>
              <p className="font-body text-body-md text-[var(--text-secondary)]">
                {mode === 'login'
                  ? 'Sign in to open the ReviewIntel dashboard'
                  : 'Register a new account saved in local SQLite'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <ThemeToggle />
              <div className="lg:hidden w-9 h-9 rounded-xl bg-[var(--accent-primary)] flex items-center justify-center text-white shrink-0">
                <Icon name="restaurant" size={20} />
              </div>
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
