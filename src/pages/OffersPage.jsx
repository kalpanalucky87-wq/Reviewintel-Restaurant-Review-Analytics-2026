import React, { useCallback, useEffect, useState } from 'react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import {
  createOfferApi,
  deleteOfferApi,
  fetchOffersApi,
  getStoredToken,
  updateOfferApi,
} from '../api/client';

const FESTIVAL_PRESETS = [
  {
    name: 'Diwali',
    title: 'Diwali Unlimited Meals',
    description: 'Unlimited festive veg thali & sweets',
    priceOrDiscount: '₹499 per person',
    terms: 'Dine-in only, one offer per bill',
    startDate: '2026-11-08',
    endDate: '2026-11-10',
  },
  {
    name: 'Pongal',
    title: 'Pongal Harvest Feast',
    description: 'Traditional Pongal combo with sweet & filter coffee',
    priceOrDiscount: '20% off',
    terms: 'Valid for breakfast & lunch, dine-in only',
    startDate: '2027-01-14',
    endDate: '2027-01-16',
  },
  {
    name: 'Ugadi',
    title: 'Ugadi Special Bhojana',
    description: 'Festive banana-leaf meal with Obbattu & Kosambari',
    priceOrDiscount: '₹399 per meal',
    terms: 'Limited festive batches, dine-in only',
    startDate: '2027-03-29',
    endDate: '2027-03-31',
  },
  {
    name: 'Eid',
    title: 'Eid Family Biryani Platter',
    description: 'Signature Dum Biryani family pack with dessert',
    priceOrDiscount: '25% off',
    terms: 'Valid on dine-in & takeaway',
    startDate: '2027-03-10',
    endDate: '2027-03-12',
  },
  {
    name: 'Christmas',
    title: 'Christmas Eve Special Combo',
    description: 'Holiday platter with complimentary warm beverage',
    priceOrDiscount: '15% off',
    terms: 'One offer per table',
    startDate: '2026-12-24',
    endDate: '2026-12-26',
  },
  {
    name: 'New Year',
    title: 'New Year Celebration Offer',
    description: 'Group dining special for friends & family',
    priceOrDiscount: '20% off on bills above ₹1,000',
    terms: 'Dine-in only',
    startDate: '2026-12-31',
    endDate: '2027-01-02',
  },
];

function formatShortDateRange(startIso, endIso) {
  try {
    const opts = { day: 'numeric', month: 'short' };
    const s = new Date(`${startIso}T00:00:00`).toLocaleDateString('en-IN', opts);
    const e = new Date(`${endIso}T00:00:00`).toLocaleDateString('en-IN', opts);
    return s === e ? s : `${s} – ${e}`;
  } catch {
    return `${startIso} to ${endIso}`;
  }
}

export function buildOfferShareMessage(offer, restaurantName) {
  const occasion = offer.festival_name ? `Celebrate ${offer.festival_name} with us! ` : 'Special offer! ';
  const range = formatShortDateRange(offer.start_date, offer.end_date);
  return `${occasion}${offer.title} — ${offer.description} for ${offer.price_or_discount}, ${range} at ${restaurantName}. See you there!`;
}

export function OffersPage({
  restaurantId,
  restaurantName = 'Selected Restaurant',
  initialPrefill = null,
  onClearPrefill,
  onReplyWithOffer,
}) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [offers, setOffers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [editingId, setEditingId] = useState(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priceOrDiscount, setPriceOrDiscount] = useState('');
  const [festivalName, setFestivalName] = useState('');
  const [startDate, setStartDate] = useState(todayIso);
  const [endDate, setEndDate] = useState(todayIso);
  const [terms, setTerms] = useState('');

  const [shareOffer, setShareOffer] = useState(null);
  const [shareText, setShareText] = useState('');
  const [copiedNotice, setCopiedNotice] = useState('');

  useEffect(() => {
    if (initialPrefill) {
      setEditingId(null);
      if (initialPrefill.title) setTitle(initialPrefill.title);
      if (initialPrefill.description) setDescription(initialPrefill.description);
      if (initialPrefill.priceOrDiscount) setPriceOrDiscount(initialPrefill.priceOrDiscount);
      onClearPrefill?.();
    }
  }, [initialPrefill, onClearPrefill]);

  const loadOffers = useCallback(async () => {
    if (!getStoredToken() || !restaurantId) {
      setOffers([]);
      return;
    }
    setLoading(true);
    try {
      const rows = await fetchOffersApi(restaurantId);
      setOffers(rows || []);
    } catch {
      setOffers([]);
    } finally {
      setLoading(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    loadOffers();
  }, [loadOffers]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setDescription('');
    setPriceOrDiscount('');
    setFestivalName('');
    setStartDate(todayIso);
    setEndDate(todayIso);
    setTerms('');
    setErrorMsg('');
  };

  const handleApplyFestival = (preset) => {
    setFestivalName(preset.name);
    setTitle(preset.title);
    setDescription(preset.description);
    setPriceOrDiscount(preset.priceOrDiscount);
    setTerms(preset.terms);
    setStartDate(preset.startDate);
    setEndDate(preset.endDate);
    setErrorMsg('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!title.trim() || !description.trim() || !priceOrDiscount.trim()) {
      setErrorMsg('Please fill in offer title, description, and price or discount.');
      return;
    }
    if (!startDate || !endDate || endDate < startDate) {
      setErrorMsg('End date cannot be before start date.');
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        await updateOfferApi(editingId, {
          title: title.trim(),
          description: description.trim(),
          price_or_discount: priceOrDiscount.trim(),
          festival_name: festivalName.trim() || null,
          start_date: startDate,
          end_date: endDate,
          terms: terms.trim() || null,
        });
      } else {
        await createOfferApi({
          restaurantId,
          title: title.trim(),
          description: description.trim(),
          priceOrDiscount: priceOrDiscount.trim(),
          festivalName: festivalName.trim(),
          startDate,
          endDate,
          terms: terms.trim(),
        });
      }
      resetForm();
      await loadOffers();
    } catch (err) {
      setErrorMsg(err.message || 'Unable to save offer.');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (offer) => {
    setEditingId(offer.id);
    setTitle(offer.title);
    setDescription(offer.description);
    setPriceOrDiscount(offer.price_or_discount);
    setFestivalName(offer.festival_name || '');
    setStartDate(offer.start_date);
    setEndDate(offer.end_date);
    setTerms(offer.terms || '');
    setErrorMsg('');
  };

  const handleTogglePause = async (offer) => {
    try {
      await updateOfferApi(offer.id, { is_paused: !offer.is_paused });
      await loadOffers();
    } catch (err) {
      setErrorMsg(err.message || 'Unable to update offer status.');
    }
  };

  const handleDelete = async (offerId) => {
    try {
      await deleteOfferApi(offerId);
      if (editingId === offerId) resetForm();
      await loadOffers();
    } catch (err) {
      setErrorMsg(err.message || 'Unable to delete offer.');
    }
  };

  const openShareModal = (offer) => {
    setShareOffer(offer);
    setShareText(buildOfferShareMessage(offer, offer.restaurant_name || restaurantName));
    setCopiedNotice('');
  };

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopiedNotice('Copied to clipboard!');
    } catch {
      setCopiedNotice('Copy failed — please select and copy manually.');
    }
  };

  const statusTone = (statusStr) => {
    if (statusStr === 'Active') return 'violet';
    return 'muted';
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Festival Calendar Helper & Create/Edit Form */}
      <Card as="section" className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
              {editingId ? 'Edit Offer' : 'Create Offer & Festival Promotion'}
            </h2>
            <p className="font-body text-body-sm text-[var(--text-secondary)]">
              Create promotions for {restaurantName} and share them cleanly with guests.
            </p>
          </div>
          {editingId && (
            <Button variant="secondary" size="sm" onClick={resetForm}>
              Cancel Edit
            </Button>
          )}
        </div>

        {/* Festival Calendar Quick-Pick */}
        <div className="p-4 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex flex-col gap-2.5">
          <span className="font-label text-label-sm font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
            <Icon name="celebration" size={16} className="text-[var(--accent-primary)]" />
            <span>Festival Calendar Quick-Pick</span>
          </span>
          <div className="flex flex-wrap gap-2">
            {FESTIVAL_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => handleApplyFestival(preset)}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] hover:bg-[var(--accent-tint)] font-label text-label-sm text-[var(--text-primary)] transition-colors"
              >
                {preset.name}
              </button>
            ))}
          </div>
        </div>

        {errorMsg && (
          <div role="alert" className="p-3 rounded-xl bg-[var(--sentiment-negative-bg)] text-[var(--sentiment-negative)] text-body-sm">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1">
            <label htmlFor="offer-title" className="font-label text-label-sm text-[var(--text-secondary)]">
              Offer Title *
            </label>
            <input
              id="offer-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Diwali Unlimited Meals"
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-body-md text-[var(--text-primary)]"
              required
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="offer-price" className="font-label text-label-sm text-[var(--text-secondary)]">
              Price or Discount *
            </label>
            <input
              id="offer-price"
              type="text"
              value={priceOrDiscount}
              onChange={(e) => setPriceOrDiscount(e.target.value)}
              placeholder="e.g. ₹500 per person or 20% off"
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-body-md text-[var(--text-primary)]"
              required
            />
          </div>

          <div className="md:col-span-2 flex flex-col gap-1">
            <label htmlFor="offer-desc" className="font-label text-label-sm text-[var(--text-secondary)]">
              Description *
            </label>
            <input
              id="offer-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Unlimited veg thali"
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-body-md text-[var(--text-primary)]"
              required
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="offer-festival" className="font-label text-label-sm text-[var(--text-secondary)]">
              Festival or Occasion (optional)
            </label>
            <input
              id="offer-festival"
              type="text"
              value={festivalName}
              onChange={(e) => setFestivalName(e.target.value)}
              placeholder="e.g. Diwali"
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-body-md text-[var(--text-primary)]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="offer-start" className="font-label text-label-sm text-[var(--text-secondary)]">
                Start Date *
              </label>
              <input
                id="offer-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="min-h-[40px] px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-body-sm text-[var(--text-primary)]"
                required
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="offer-end" className="font-label text-label-sm text-[var(--text-secondary)]">
                End Date *
              </label>
              <input
                id="offer-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="min-h-[40px] px-3 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-body-sm text-[var(--text-primary)]"
                required
              />
            </div>
          </div>

          <div className="md:col-span-2 flex flex-col gap-1">
            <label htmlFor="offer-terms" className="font-label text-label-sm text-[var(--text-secondary)]">
              Terms
            </label>
            <input
              id="offer-terms"
              type="text"
              value={terms}
              onChange={(e) => setTerms(e.target.value)}
              placeholder="e.g. Dine-in only, one offer per bill"
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-body-md text-[var(--text-primary)]"
            />
          </div>

          <div className="md:col-span-2 flex justify-end">
            <Button type="submit" variant="primary" disabled={saving || !restaurantId} className="min-h-[40px]">
              {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Offer'}
            </Button>
          </div>
        </form>
      </Card>

      {/* Offers List */}
      <section className="flex flex-col gap-4">
        <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
          Restaurant Offers ({offers.length})
        </h2>

        {loading ? (
          <Card className="text-center text-[var(--text-secondary)]">Loading offers...</Card>
        ) : offers.length === 0 ? (
          <Card className="text-center text-[var(--text-secondary)]">
            No offers created yet for {restaurantName}. Use the form or Festival Calendar above to add one.
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {offers.map((offer) => (
              <Card key={offer.id} interactive className="flex flex-col justify-between gap-4">
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
                        {offer.title}
                      </h3>
                      <span className="font-label text-label-sm text-[var(--accent-primary)] font-semibold">
                        {offer.price_or_discount}
                      </span>
                    </div>
                    <Badge tone={statusTone(offer.status)}>{offer.status}</Badge>
                  </div>

                  <p className="font-body text-body-md text-[var(--text-primary)]">
                    {offer.description}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Icon name="calendar_today" size={14} />
                      <span>
                        {offer.start_date} to {offer.end_date}
                      </span>
                    </span>
                    <Badge tone="muted">{offer.countdown_label}</Badge>
                    <Badge tone="muted">
                      Used in {offer.used_in_replies_count ?? 0}{' '}
                      {(offer.used_in_replies_count ?? 0) === 1 ? 'reply' : 'replies'}
                    </Badge>
                    {offer.festival_name && <Badge tone="violet">{offer.festival_name}</Badge>}
                  </div>

                  {offer.terms && (
                    <p className="font-body text-body-sm text-[var(--text-secondary)]">
                      Terms: {offer.terms}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    icon="share"
                    onClick={() => openShareModal(offer)}
                    className="min-h-[40px]"
                  >
                    Share
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleEdit(offer)}
                    className="min-h-[40px]"
                  >
                    Edit
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleTogglePause(offer)}
                    className="min-h-[40px]"
                  >
                    {offer.is_paused ? 'Resume' : 'Pause'}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleDelete(offer.id)}
                    className="min-h-[40px]"
                  >
                    Delete
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Share Offer Modal */}
      {shareOffer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          role="dialog"
          aria-modal="true"
          aria-label={`Share ${shareOffer.title}`}
        >
          <div className="w-full max-w-lg ri-card p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
              <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
                Share Offer — {shareOffer.title}
              </h3>
              <button
                type="button"
                onClick={() => setShareOffer(null)}
                aria-label="Close share modal"
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--accent-tint)]"
              >
                <Icon name="close" size={20} />
              </button>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="share-message-box" className="font-label text-label-sm text-[var(--text-secondary)]">
                Edit message before sharing
              </label>
              <textarea
                id="share-message-box"
                rows={4}
                value={shareText}
                onChange={(e) => setShareText(e.target.value)}
                className="w-full p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-body-md text-[var(--text-primary)]"
              />
            </div>

            {copiedNotice && (
              <p className="text-xs text-[var(--accent-primary)] font-medium">{copiedNotice}</p>
            )}

            <div className="flex flex-wrap gap-2">
              <Button variant="primary" size="sm" icon="content_copy" onClick={handleCopyShare} className="min-h-[40px]">
                Copy text
              </Button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:bg-[var(--accent-tint)] font-label text-label-sm text-[var(--text-primary)]"
              >
                <Icon name="chat" size={16} />
                <span>WhatsApp</span>
              </a>
              <a
                href={`mailto:?subject=${encodeURIComponent(shareOffer.title)}&body=${encodeURIComponent(shareText)}`}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:bg-[var(--accent-tint)] font-label text-label-sm text-[var(--text-primary)]"
              >
                <Icon name="mail" size={16} />
                <span>Email</span>
              </a>
              <a
                href={`sms:?body=${encodeURIComponent(shareText)}`}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:bg-[var(--accent-tint)] font-label text-label-sm text-[var(--text-primary)]"
              >
                <Icon name="sms" size={16} />
                <span>SMS</span>
              </a>
              {onReplyWithOffer && (
                <Button
                  variant="secondary"
                  size="sm"
                  icon="reply"
                  onClick={() => {
                    onReplyWithOffer(shareText);
                    setShareOffer(null);
                  }}
                  className="min-h-[40px]"
                >
                  Reply with this offer
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
