import React, { useState, useRef, useEffect } from 'react';
import { X, Star, ImagePlus, Loader2, CheckCircle2, Trash2 } from 'lucide-react';
import { api } from '../utils/api.js';
import { compressReviewImage, formatBytes } from '../utils/imageCompression.js';
import { useStore } from '../context/StoreContext.jsx';

const FEATURE_OPTIONS = ['Colour', 'Comfort', 'Material Quality', 'Light Weight', 'True to Specs', 'Fit'];
const RATING_LABELS = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Very Good',
  5: 'Excellent',
};

export default function WriteReviewModal({
  open,
  product,
  eligibility,
  cloudinaryConfigured = true,
  onClose,
  onSubmitted,
}) {
  const { customer, notify, refreshProducts } = useStore();
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const [city, setCity] = useState('');
  const [selectedFeatures, setSelectedFeatures] = useState([]);
  const [photos, setPhotos] = useState([]); // { id, previewUrl, uploadedUrl, originalSize, compressedSize, status, error }
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setRating(5);
      setHoverRating(0);
      setTitle('');
      setComment('');
      setCity('');
      setSelectedFeatures([]);
      setPhotos([]);
      setFormError('');
    }
  }, [open, product?.id]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, submitting, onClose]);

  if (!open || !product) return null;

  const toggleFeature = (feat) => {
    setSelectedFeatures((prev) =>
      prev.includes(feat) ? prev.filter((f) => f !== feat) : [...prev, feat]
    );
  };

  const handleSelectFiles = async (e) => {
    const rawFiles = Array.from(e.target.files || []);
    if (e.target) e.target.value = '';
    if (!rawFiles.length) return;

    const remaining = 5 - photos.length;
    if (remaining <= 0) {
      notify('You can attach up to 5 photos per review.', 'info');
      return;
    }

    const batch = rawFiles.slice(0, remaining);
    setFormError('');

    for (const rawFile of batch) {
      const tempId = `ph-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setPhotos((prev) => [
        ...prev,
        {
          id: tempId,
          name: rawFile.name,
          previewUrl: '',
          uploadedUrl: '',
          originalSize: rawFile.size,
          compressedSize: 0,
          status: 'compressing',
          error: '',
        },
      ]);

      try {
        const result = await compressReviewImage(rawFile);
        setPhotos((prev) =>
          prev.map((p) =>
            p.id === tempId
              ? {
                  ...p,
                  previewUrl: result.dataUrl,
                  originalSize: result.originalSize,
                  compressedSize: result.compressedSize,
                  status: 'uploading',
                }
              : p
          )
        );

        const uploaded = await api.uploadReviewImage({
          userId: customer?.id,
          productId: product.id,
          filename: rawFile.name,
          dataUrl: result.dataUrl,
        });

        setPhotos((prev) =>
          prev.map((p) =>
            p.id === tempId
              ? {
                  ...p,
                  uploadedUrl: uploaded.url,
                  publicId: uploaded.publicId || '',
                  compressedSize: uploaded.sizeBytes || result.compressedSize,
                  status: 'done',
                }
              : p
          )
        );
      } catch (err) {
        const msg = err?.message || 'Could not upload photo.';
        setPhotos((prev) =>
          prev.map((p) => (p.id === tempId ? { ...p, status: 'error', error: msg } : p))
        );
        notify(msg, 'error', 'error');
      }
    }
  };

  const removePhoto = (id) => {
    setPhotos((prev) => prev.filter((p) => p.id !== id));
  };

  const busyUploading = photos.some((p) => p.status === 'compressing' || p.status === 'uploading');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!customer) {
      setFormError('Please sign in first.');
      return;
    }
    if (busyUploading) {
      setFormError('Please wait for your photos to finish uploading.');
      return;
    }
    if (comment.trim().length < 4) {
      setFormError('Please write a short review (at least 4 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const uploadedPhotos = photos
        .filter((p) => p.status === 'done' && p.uploadedUrl)
        .map((p) => ({
          url: p.uploadedUrl,
          ...(p.publicId ? { publicId: p.publicId } : {}),
        }));
      const res = await api.submitProductReview(product.id, {
        userId: customer.id,
        rating,
        title: title.trim(),
        comment: comment.trim(),
        city: city.trim(),
        features: selectedFeatures,
        images: uploadedPhotos,
      });
      await refreshProducts();
      notify('Thank you! Your verified review has been published.', 'success', 'otp');
      if (onSubmitted) onSubmitted(res);
      onClose();
    } catch (err) {
      setFormError(err.message || 'Could not submit review.');
      notify(err.message || 'Could not submit review.', 'error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const activeStar = hoverRating || rating;

  return (
    <div
      className="fixed inset-0 z-[130] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="w-full max-w-[540px] bg-white border border-neutral-950 shadow-2xl my-auto max-h-[92vh] overflow-y-auto shine-thin-scroll animate-shine-scale"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Write a product review"
      >
        {/* Header */}
        <div className="sticky top-0 bg-white border-b border-neutral-200 px-6 py-4 flex items-start justify-between gap-4 z-10">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-neutral-950">Write a Review</h2>
            <p className="text-xs text-neutral-500 truncate mt-0.5">{product.name}</p>
            {eligibility?.orderId && (
              <p className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-800 mt-1">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                Verified Purchase · Order {eligibility.orderId}
                {eligibility.variant?.color ? ` · ${eligibility.variant.color}` : ''}
                {eligibility.variant?.size ? ` / ${eligibility.variant.size}` : ''}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close review form"
            className="p-1 text-neutral-500 hover:text-neutral-950 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 text-xs">
          {/* Star Rating Picker */}
          <div>
            <label className="block font-semibold text-neutral-950 mb-2">Overall Rating</label>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onMouseEnter={() => setHoverRating(n)}
                    onMouseLeave={() => setHoverRating(0)}
                    onClick={() => setRating(n)}
                    aria-label={`Rate ${n} star${n > 1 ? 's' : ''}`}
                    className="p-1 transition-transform hover:scale-110"
                  >
                    <Star
                      className={`w-7 h-7 ${
                        n <= activeStar ? 'fill-neutral-950 text-neutral-950' : 'text-neutral-300'
                      }`}
                    />
                  </button>
                ))}
              </div>
              <span className="ml-2 text-xs font-semibold text-neutral-900">
                {activeStar}.0 · {RATING_LABELS[activeStar]}
              </span>
            </div>
          </div>

          {/* Review Title */}
          <div>
            <label className="block font-semibold text-neutral-950 mb-1.5">Headline</label>
            <input
              type="text"
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Worth every penny"
              className="w-full h-10 px-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none text-sm"
            />
          </div>

          {/* Review Body */}
          <div>
            <label className="block font-semibold text-neutral-950 mb-1.5">Your Review *</label>
            <textarea
              required
              rows={4}
              maxLength={1200}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Share details on fit, comfort, fabric quality, and colour..."
              className="w-full p-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none text-sm leading-relaxed resize-y"
            />
            <p className="text-[11px] text-neutral-400 text-right mt-1 tabular-nums">
              {comment.length} / 1200
            </p>
          </div>

          {/* Feature Tags */}
          <div>
            <label className="block font-semibold text-neutral-950 mb-2">Features you loved</label>
            <div className="flex flex-wrap gap-2">
              {FEATURE_OPTIONS.map((feat) => {
                const active = selectedFeatures.includes(feat);
                return (
                  <button
                    key={feat}
                    type="button"
                    onClick={() => toggleFeature(feat)}
                    className={`px-3 py-1.5 border text-xs font-medium transition-colors ${
                      active
                        ? 'bg-neutral-950 text-white border-neutral-950'
                        : 'bg-white text-neutral-700 border-neutral-300 hover:border-neutral-950'
                    }`}
                  >
                    {feat}
                  </button>
                );
              })}
            </div>
          </div>

          {/* City (optional) */}
          <div>
            <label className="block font-semibold text-neutral-950 mb-1.5">City (optional)</label>
            <input
              type="text"
              maxLength={60}
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. Mumbai"
              className="w-full h-10 px-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none text-sm"
            />
          </div>

          {/* Photo Upload with Automatic Compression (<1 MB) + Cloudinary */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <label className="font-semibold text-neutral-950">Add Photos (up to 5)</label>
              <span className="text-[11px] text-neutral-500">Auto-compressed under 1 MB</span>
            </div>

            {!cloudinaryConfigured && (
              <p className="text-[11px] text-neutral-700 bg-neutral-100 border border-neutral-300 px-3 py-2 mb-2.5">
                Photo uploads require Cloudinary credentials (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) in backend/.env. You can still submit a text review now.
              </p>
            )}

            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
              {photos.map((ph) => (
                <div key={ph.id} className="relative group">
                  <div className="aspect-square border border-neutral-200 bg-neutral-100 overflow-hidden relative">
                    {ph.previewUrl ? (
                      <img src={ph.previewUrl} alt={ph.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-neutral-400">
                        <Loader2 className="w-4 h-4 animate-spin" />
                      </div>
                    )}

                    {(ph.status === 'compressing' || ph.status === 'uploading') && (
                      <div className="absolute inset-0 bg-black/55 text-white flex flex-col items-center justify-center gap-1 text-[10px] font-medium px-1 text-center">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{ph.status === 'compressing' ? 'Compressing' : 'Uploading'}</span>
                      </div>
                    )}

                    {ph.status === 'error' && (
                      <div
                        title={ph.error}
                        className="absolute inset-0 bg-black/75 text-white flex items-center justify-center p-1 text-center text-[10px] leading-tight"
                      >
                        Upload failed
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => removePhoto(ph.id)}
                      aria-label="Remove photo"
                      className="absolute top-1 right-1 w-6 h-6 bg-white/95 text-neutral-950 flex items-center justify-center border border-neutral-300 hover:bg-neutral-950 hover:text-white transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>

                  {ph.compressedSize > 0 && (
                    <p className="text-[10px] text-neutral-500 mt-1 truncate tabular-nums">
                      {formatBytes(ph.originalSize)} → <strong className="text-neutral-900">{formatBytes(ph.compressedSize)}</strong>
                    </p>
                  )}
                </div>
              ))}

              {photos.length < 5 && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="aspect-square border border-dashed border-neutral-400 hover:border-neutral-950 bg-neutral-50 hover:bg-neutral-100 flex flex-col items-center justify-center gap-1 text-neutral-600 hover:text-neutral-950 transition-colors"
                >
                  <ImagePlus className="w-5 h-5 stroke-[1.6]" />
                  <span className="text-[10px] font-semibold">Upload</span>
                </button>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={handleSelectFiles}
              className="hidden"
            />
          </div>

          {formError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 px-3 py-2">{formError}</p>
          )}

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 pt-2 border-t border-neutral-200">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="h-10 px-5 border border-neutral-300 text-xs font-semibold text-neutral-800 hover:border-neutral-950 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || busyUploading}
              className="h-10 px-6 bg-neutral-950 text-white text-xs font-bold hover:bg-neutral-800 disabled:opacity-50 transition-colors"
            >
              {submitting ? 'Publishing...' : busyUploading ? 'Uploading Photos...' : 'Submit Review'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
