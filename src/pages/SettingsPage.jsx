import React, { useEffect, useState } from 'react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { checkHealth, updateProfileApi } from '../api/client';

export function SettingsPage({ user, onSaveUser }) {
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [restaurantName, setRestaurantName] = useState(user?.restaurantName || '');
  const [region, setRegion] = useState(user?.region || '');
  const [savedNotice, setSavedNotice] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [healthStatus, setHealthStatus] = useState(null);

  useEffect(() => {
    setFullName(user?.fullName || '');
    setEmail(user?.email || '');
    setRestaurantName(user?.restaurantName || '');
    setRegion(user?.region || '');
  }, [user]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSavedNotice('');
    setSaving(true);

    try {
      const updated = await updateProfileApi({
        fullName: fullName.trim() || user.fullName,
        email: email.trim() || user.email,
        restaurantName: restaurantName.trim() || user.restaurantName,
        region: region.trim() || user.region,
      });
      onSaveUser(updated);
      setSavedNotice('Saved to SQLite Users DB');
    } catch (err) {
      setError(err.message || 'Could not update profile.');
    } finally {
      setSaving(false);
      window.setTimeout(() => setSavedNotice(''), 3500);
    }
  };

  const handleTestConnections = async () => {
    try {
      const start = performance.now();
      const res = await checkHealth();
      const elapsed = Math.round(performance.now() - start);
      setHealthStatus({
        ok: res.status === 'ok',
        db: res.database,
        label:
          res.database === 'connected'
            ? `Connected (${elapsed}ms)`
            : `Backend Up · DB ${res.database}`,
      });
    } catch {
      setHealthStatus({
        ok: false,
        db: 'offline',
        label: 'Backend Offline',
      });
    }
  };

  return (
    <div className="max-w-4xl w-full mx-auto flex flex-col gap-6">
      <Card as="section" className="flex flex-col gap-5">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-headline text-title-lg text-light-on-surface">
            Restaurant Owner Account
          </h2>
          {savedNotice && <Badge tone="positive">{savedNotice}</Badge>}
        </div>

        {error && (
          <div className="p-3 rounded bg-negative-container text-on-negative-container font-body text-body-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-lg text-light-on-surface">
                Full Name
              </span>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md focus:border-teal-accent focus:ring-1 focus:ring-teal-accent"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-lg text-light-on-surface">
                Email Address
              </span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md focus:border-teal-accent focus:ring-1 focus:ring-teal-accent"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-lg text-light-on-surface">
                Primary Restaurant
              </span>
              <input
                type="text"
                value={restaurantName}
                onChange={(e) => setRestaurantName(e.target.value)}
                className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md focus:border-teal-accent focus:ring-1 focus:ring-teal-accent"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-lg text-light-on-surface">
                City / Region
              </span>
              <input
                type="text"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md focus:border-teal-accent focus:ring-1 focus:ring-teal-accent"
              />
            </label>
          </div>
          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Profile'}
            </Button>
          </div>
        </form>
      </Card>

      <Card as="section" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-headline text-title-lg text-light-on-surface">
            Backend &amp; Dataset Connections
          </h2>
          <Button variant="secondary" size="sm" onClick={handleTestConnections}>
            {healthStatus ? healthStatus.label : 'Test Connections'}
          </Button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 font-mono text-mono-sm">
          <div className="p-4 rounded bg-light-surface-container-low border border-light-outline-variant flex items-center justify-between gap-2">
            <span>FastAPI + SQLite Auth</span>
            <Badge
              tone={
                healthStatus === null
                  ? 'muted'
                  : healthStatus.ok
                  ? 'positive'
                  : 'negative'
              }
              mono
            >
              {healthStatus === null ? 'Ready' : healthStatus.ok ? 'Connected' : 'Offline'}
            </Badge>
          </div>
          <div className="p-4 rounded bg-light-surface-container-low border border-light-outline-variant flex items-center justify-between gap-2">
            <span>Zomato Review Dataset</span>
            <Badge
              tone={
                healthStatus === null
                  ? 'muted'
                  : healthStatus.db === 'connected'
                  ? 'positive'
                  : 'neutral'
              }
              mono
            >
              {healthStatus === null
                ? 'Ready'
                : healthStatus.db === 'connected'
                ? 'Connected'
                : 'Not Connected'}
            </Badge>
          </div>
        </div>
      </Card>
    </div>
  );
}
