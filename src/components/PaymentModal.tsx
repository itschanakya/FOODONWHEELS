import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Banknote,
  CheckCircle2,
  CreditCard,
  QrCode,
  Split,
  X,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import type { PaymentMode, PaymentSplit } from '../types';
import { formatCurrency } from '../utils/inventory';

interface PaymentModalProps {
  grandTotal: number;
  initialMode?: 'Cash' | 'UPI' | 'Card' | 'Split';
  onConfirm: (payments: PaymentSplit[]) => void;
  onClose: () => void;
}

export const PaymentModal: React.FC<PaymentModalProps> = ({
  grandTotal,
  initialMode = 'Cash',
  onConfirm,
  onClose,
}) => {
  const { appSettings } = usePos();
  const [mode, setMode] = useState<'Cash' | 'UPI' | 'Card' | 'Split'>(initialMode);
  const [cashTendered, setCashTendered] = useState<string>(
    String(Math.ceil(grandTotal))
  );
  const [upiConfirmed, setUpiConfirmed] = useState(false);
  const [upiQrUrl, setUpiQrUrl] = useState('');

  useEffect(() => {
    const ch = new BroadcastChannel('fow_customer_display');
    if (mode === 'UPI') {
      const msg = {
        type: 'upi_qr' as const,
        storeName: appSettings.cartName,
        upiId: appSettings.upiId,
        payeeName: appSettings.payeeName,
        grandTotal,
        items: [],
      };
      ch.postMessage(msg);
      localStorage.setItem('fow_customer_display_state', JSON.stringify(msg));
    }
    return () => {
      ch.close();
    };
  }, [mode, grandTotal, appSettings.cartName, appSettings.upiId, appSettings.payeeName]);

  useEffect(() => {
    if (mode !== 'UPI') return;
    const upiUri = `upi://pay?pa=${encodeURIComponent(
      appSettings.upiId
    )}&pn=${encodeURIComponent(
      appSettings.payeeName
    )}&am=${grandTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
      'Food on Wheels POS'
    )}`;
    QRCode.toDataURL(upiUri, { width: 200, margin: 1 })
      .then((url) => setUpiQrUrl(url))
      .catch(() => setUpiQrUrl(''));
  }, [mode, grandTotal, appSettings.upiId, appSettings.payeeName]);

  // Split state
  const [splitCash, setSplitCash] = useState<string>(
    String(Math.floor(grandTotal / 2))
  );
  const [splitSecondMode, setSplitSecondMode] = useState<PaymentMode>('UPI');

  const tenderedNum = parseFloat(cashTendered) || 0;
  const changeDue = Math.max(0, Number((tenderedNum - grandTotal).toFixed(2)));

  const splitCashNum = Math.min(grandTotal, Math.max(0, parseFloat(splitCash) || 0));
  const splitRemaining = Number((grandTotal - splitCashNum).toFixed(2));

  const canConfirm =
    (mode === 'Cash' && tenderedNum >= grandTotal - 0.01) ||
    (mode === 'UPI' && upiConfirmed) ||
    mode === 'Card' ||
    (mode === 'Split' && splitCashNum >= 0 && splitRemaining >= 0);

  const handleConfirm = () => {
    if (!canConfirm) return;
    if (mode === 'Cash') {
      onConfirm([{ mode: 'Cash', amount: grandTotal }]);
    } else if (mode === 'UPI') {
      onConfirm([
        {
          mode: 'UPI',
          amount: grandTotal,
          reference: `UPI-${Math.floor(100000 + Math.random() * 900000)}`,
        },
      ]);
    } else if (mode === 'Card') {
      onConfirm([
        {
          mode: 'Card',
          amount: grandTotal,
          reference: `CARD-${Math.floor(1000 + Math.random() * 9000)}`,
        },
      ]);
    } else {
      const splits: PaymentSplit[] = [];
      if (splitCashNum > 0) splits.push({ mode: 'Cash', amount: splitCashNum });
      if (splitRemaining > 0)
        splits.push({ mode: splitSecondMode, amount: splitRemaining });
      onConfirm(splits);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card pay-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>Collect Payment</h3>
            <p className="muted">
              Total Payable: <strong>{formatCurrency(grandTotal)}</strong>
            </p>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="pay-mode-grid">
          <button
            className={`pay-mode-btn ${mode === 'Cash' ? 'active' : ''}`}
            onClick={() => setMode('Cash')}
          >
            <Banknote size={20} />
            <span>Cash</span>
          </button>
          <button
            className={`pay-mode-btn ${mode === 'UPI' ? 'active' : ''}`}
            onClick={() => setMode('UPI')}
          >
            <QrCode size={20} />
            <span>UPI QR</span>
          </button>
          <button
            className={`pay-mode-btn ${mode === 'Card' ? 'active' : ''}`}
            onClick={() => setMode('Card')}
          >
            <CreditCard size={20} />
            <span>Card</span>
          </button>
          <button
            className={`pay-mode-btn ${mode === 'Split' ? 'active' : ''}`}
            onClick={() => setMode('Split')}
          >
            <Split size={20} />
            <span>Split</span>
          </button>
        </div>

        <div className="pay-body">
          {mode === 'Cash' && (
            <div className="stack-md">
              <label className="field">
                <span>Cash Received (₹)</span>
                <input
                  type="number"
                  className="input input-lg"
                  value={cashTendered}
                  onChange={(e) => setCashTendered(e.target.value)}
                  autoFocus
                />
              </label>
              <div className="quick-cash-row">
                {[
                  Math.ceil(grandTotal),
                  Math.ceil(grandTotal / 50) * 50,
                  Math.ceil(grandTotal / 100) * 100,
                  500,
                ]
                  .filter((v, idx, arr) => v >= grandTotal && arr.indexOf(v) === idx)
                  .map((amt) => (
                    <button
                      key={amt}
                      className="btn btn-secondary btn-sm"
                      onClick={() => setCashTendered(String(amt))}
                    >
                      ₹{amt}
                    </button>
                  ))}
              </div>
              <div className="change-box">
                <span>Change to Return:</span>
                <strong>{formatCurrency(changeDue)}</strong>
              </div>
            </div>
          )}

          {mode === 'UPI' && (
            <div className="upi-box">
              <div className="qr-sim">
                {upiQrUrl ? (
                  <img
                    src={upiQrUrl}
                    alt="Dynamic UPI QR"
                    style={{ width: 165, height: 165, borderRadius: 8 }}
                  />
                ) : (
                  <QrCode size={84} strokeWidth={1.5} />
                )}
                <div className="qr-amount">{formatCurrency(grandTotal)}</div>
                <div className="muted">
                  UPI: <strong>{appSettings.upiId}</strong>
                </div>
                <div className="muted">GPay • PhonePe • Paytm • BHIM UPI</div>
              </div>
              <button
                className={`btn ${upiConfirmed ? 'btn-success' : 'btn-secondary'}`}
                onClick={() => setUpiConfirmed(true)}
              >
                <CheckCircle2 size={16} />
                {upiConfirmed
                  ? 'Webhook Signal: Money Received (Green)'
                  : 'Simulate UPI Webhook Confirmation'}
              </button>
            </div>
          )}

          {mode === 'Card' && (
            <div className="info-banner">
              Tap or swipe card on POS terminal for{' '}
              <strong>{formatCurrency(grandTotal)}</strong>, then confirm below.
            </div>
          )}

          {mode === 'Split' && (
            <div className="stack-md">
              <label className="field">
                <span>Cash Part (₹)</span>
                <input
                  type="number"
                  className="input"
                  value={splitCash}
                  onChange={(e) => setSplitCash(e.target.value)}
                />
              </label>
              <div className="split-row">
                <label className="field">
                  <span>Balance Mode</span>
                  <select
                    className="input"
                    value={splitSecondMode}
                    onChange={(e) =>
                      setSplitSecondMode(e.target.value as PaymentMode)
                    }
                  >
                    <option value="UPI">UPI</option>
                    <option value="Card">Card</option>
                  </select>
                </label>
                <div className="field">
                  <span>Balance Amount</span>
                  <div className="split-balance">
                    {formatCurrency(splitRemaining)}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel (Esc)
          </button>
          <button
            className="btn btn-primary btn-lg"
            disabled={!canConfirm}
            onClick={handleConfirm}
          >
            Confirm &amp; Deduct Stock ({formatCurrency(grandTotal)})
          </button>
        </div>
      </div>
    </div>
  );
};
