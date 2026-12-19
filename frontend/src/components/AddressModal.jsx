import React, { useState, useEffect } from 'react';
import { X } from 'lucide-react';

const EMPTY = {
  name: '',
  phone: '',
  pincode: '',
  city: '',
  state: '',
  locality: '',
  building: '',
  landmark: '',
  type: 'Home',
  isDefault: false,
};

export default function AddressModal({ open, initial = null, onClose, onSave }) {
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setForm(initial ? { ...EMPTY, ...initial } : EMPTY);
  }, [open, initial]);

  if (!open) return null;

  const set = (k, v) => setForm((prev) => ({ ...prev, [k]: v }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(form);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl bg-white p-6 sm:p-7 shadow-2xl max-h-[90vh] overflow-y-auto animate-shine-scale">
        <div className="flex items-center justify-between mb-5">
          <h2 className="font-display text-lg font-bold text-neutral-950">
            {initial ? 'Edit Delivery Address' : 'Add New Delivery Address'}
          </h2>
          <button onClick={onClose} aria-label="Close modal" className="text-neutral-500 hover:text-neutral-950">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 text-xs">
          {/* Contact Info */}
          <div>
            <h3 className="font-bold text-neutral-950 mb-2.5">Contact Info</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-neutral-600 mb-1">
                  Name <span className="text-red-500">*</span>
                </label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => set('name', e.target.value)}
                  className="w-full h-9 px-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-neutral-600 mb-1">
                  Phone Number (+91) <span className="text-red-500">*</span>
                </label>
                <input
                  required
                  type="tel"
                  value={form.phone}
                  onChange={(e) => set('phone', e.target.value)}
                  className="w-full h-9 px-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Address Info */}
          <div className="space-y-3">
            <h3 className="font-bold text-neutral-950">Address Info</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-neutral-600 mb-1">
                  Pincode <span className="text-red-500">*</span>
                </label>
                <input
                  required
                  maxLength={6}
                  value={form.pincode}
                  onChange={(e) => set('pincode', e.target.value.replace(/\D/g, ''))}
                  className="w-full h-9 px-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-neutral-600 mb-1">
                  City <span className="text-red-500">*</span>
                </label>
                <input
                  required
                  value={form.city}
                  onChange={(e) => set('city', e.target.value)}
                  className="w-full h-9 px-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-neutral-600 mb-1">
                  State <span className="text-red-500">*</span>
                </label>
                <input
                  required
                  value={form.state}
                  onChange={(e) => set('state', e.target.value)}
                  className="w-full h-9 px-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-neutral-600 mb-1">
                Locality / Area / Street <span className="text-red-500">*</span>
              </label>
              <input
                required
                value={form.locality}
                onChange={(e) => set('locality', e.target.value)}
                className="w-full h-9 px-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] text-neutral-600 mb-1">
                Flat no. / Building name <span className="text-red-500">*</span>
              </label>
              <input
                required
                value={form.building}
                onChange={(e) => set('building', e.target.value)}
                className="w-full h-9 px-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] text-neutral-600 mb-1">Landmark (optional)</label>
              <input
                value={form.landmark}
                onChange={(e) => set('landmark', e.target.value)}
                className="w-full h-9 px-3 border border-neutral-300 focus:border-neutral-950 focus:outline-none"
              />
            </div>
          </div>

          {/* Address Type */}
          <div className="space-y-3">
            <h3 className="font-bold text-neutral-950">Type of Address</h3>
            <div className="flex items-center gap-5">
              {['Home', 'Office', 'Other'].map((t) => (
                <label key={t} className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="addrType"
                    checked={form.type === t}
                    onChange={() => set('type', t)}
                    className="accent-neutral-950"
                  />
                  <span>{t}</span>
                </label>
              ))}
            </div>

            <label className="flex items-center gap-2 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={form.isDefault}
                onChange={(e) => set('isDefault', e.target.checked)}
                className="accent-neutral-950"
              />
              <span>Mark default address</span>
            </label>
          </div>

          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-6 h-9 border border-neutral-300 font-semibold text-neutral-800 hover:border-neutral-950"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-7 h-9 bg-neutral-950 text-white font-semibold hover:bg-neutral-800 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
