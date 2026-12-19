import React, { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { usePos } from '../store/PosContext';

const MIN_PIN = 6;

/**
 * Shown after sign-in when the account still uses a short/default PIN.
 * - mustChangePin (default Admin PIN): blocking modal until a new PIN is set.
 * - weakPin: dismissible banner with a "Change PIN" shortcut.
 */
export const PinSecurityPrompt: React.FC = () => {
  const { weakPin, mustChangePin, changeOwnPin, dismissWeakPinWarning } = usePos();
  const [open, setOpen] = useState(false);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!weakPin && !mustChangePin) return null;

  const showModal = mustChangePin || open;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d+$/.test(newPin) || newPin.length < MIN_PIN) {
      setError(`New PIN must be at least ${MIN_PIN} digits (numbers only).`);
      return;
    }
    if (newPin !== confirmPin) {
      setError('PINs do not match.');
      return;
    }
    setBusy(true);
    const res = await changeOwnPin(currentPin, newPin);
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Could not change PIN.');
      return;
    }
    setOpen(false);
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setError('');
  };

  return (
    <>
      {!mustChangePin && weakPin && !open && (
        <div
          role="alert"
          style={{
            background: '#fef3c7',
            color: '#92400e',
            padding: '8px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <ShieldAlert size={16} />
          <span>Your PIN is short or a default. Please change it to at least {MIN_PIN} digits.</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
            Change PIN
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={dismissWeakPinWarning}>
            Later
          </button>
        </div>
      )}

      {showModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal-card stack-md" onSubmit={submit} style={{ maxWidth: 380 }}>
            <h3 style={{ margin: 0 }}>
              {mustChangePin ? 'Set a new PIN to continue' : 'Change your PIN'}
            </h3>
            {mustChangePin && (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                This account still uses the shipped default PIN. Choose a private PIN of at least{' '}
                {MIN_PIN} digits.
              </p>
            )}
            <label className="field">
              <span>Current PIN</span>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="current-password"
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 12))}
              />
            </label>
            <label className="field">
              <span>New PIN ({MIN_PIN}+ digits)</span>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 12))}
              />
            </label>
            <label className="field">
              <span>Confirm new PIN</span>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 12))}
              />
            </label>
            {error && <div className="error-text">{error}</div>}
            <div className="modal-actions">
              {!mustChangePin && (
                <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
                  Cancel
                </button>
              )}
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save PIN'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
