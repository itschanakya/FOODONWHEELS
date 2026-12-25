import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  CreditCard,
  Delete,
  Minus,
  Plus,
  QrCode,
  Split,
  X,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import { DesignerQrCode } from './DesignerQrCode';
import type { PaymentMode, PaymentSplit } from '../types';
import type { CustomerDisplayItem } from './CustomerDisplayScreen';
import { formatCurrency } from '../utils/inventory';

interface PaymentModalProps {
  grandTotal: number;
  initialMode?: 'Cash' | 'UPI' | 'Card' | 'Split';
  counterId?: string;
  counterName?: string;
  customerName?: string;
  customerPhone?: string;
  orderType?: string;
  subtotal?: number;
  discountPct?: number;
  discountAmount?: number;
  taxAmount?: number;
  pointsRedeemed?: number;
  cashierRole?: string;
  displayItems?: CustomerDisplayItem[];
  onConfirm: (payments: PaymentSplit[]) => void;
  onClose: () => void;
}

export const PaymentModal: React.FC<PaymentModalProps> = ({
  grandTotal,
  initialMode = 'Cash',
  counterId,
  counterName,
  customerName,
  customerPhone,
  orderType,
  subtotal,
  discountPct,
  discountAmount,
  taxAmount,
  pointsRedeemed,
  cashierRole,
  displayItems = [],
  onConfirm,
  onClose,
}) => {
  const { appSettings } = usePos();
  const [mode, setMode] = useState<'Cash' | 'UPI' | 'Card' | 'Split'>(initialMode);
  const [cashTendered, setCashTendered] = useState<string>('');
  const [cashDirty, setCashDirty] = useState(true);
  const cashInputRef = useRef<HTMLInputElement | null>(null);
  const [upiConfirmed, setUpiConfirmed] = useState(false);

  useEffect(() => {
    if (mode === 'Cash') {
      cashInputRef.current?.focus();
    }
  }, [mode]);

  // Split state
  const [splitCash, setSplitCash] = useState<string>(
    String(Math.floor(grandTotal / 2))
  );
  const [splitDirty, setSplitDirty] = useState(false);
  const [splitSecondMode, setSplitSecondMode] = useState<PaymentMode>('UPI');
  const [splitUpiConfirmed, setSplitUpiConfirmed] = useState(false);

  useEffect(() => {
    setSplitUpiConfirmed(false);
  }, [splitCash, splitSecondMode]);

  const tenderedNum = parseFloat(cashTendered) || 0;
  const changeDue = Math.max(0, Number((tenderedNum - grandTotal).toFixed(2)));
  const balanceToCollect = Math.max(0, Number((grandTotal - tenderedNum).toFixed(2)));
  const isExactCash = Math.abs(tenderedNum - grandTotal) < 0.01;
  const isMoreCash = tenderedNum > grandTotal + 0.01;

  const splitCashNum = Math.min(grandTotal, Math.max(0, parseFloat(splitCash) || 0));
  const splitRemaining = Number((grandTotal - splitCashNum).toFixed(2));

  useEffect(() => {
    const ch = new BroadcastChannel('fow_customer_display');
    const baseMsg = {
      counterId,
      counterName,
      storeName: appSettings.cartName,
      storeAddress: appSettings.address,
      gstin: appSettings.gstin,
      fssai: appSettings.fssai,
      upiId: appSettings.upiId,
      payeeName: appSettings.payeeName,
      grandTotal,
      subtotal,
      discountPct,
      discountAmount,
      taxAmount,
      pointsRedeemed,
      cashierRole,
      customerName,
      customerPhone,
      orderType,
      items: displayItems,
    };

    const msg =
      mode === 'UPI'
        ? {
            ...baseMsg,
            type: upiConfirmed ? ('paid' as const) : ('upi_qr' as const),
            payments: upiConfirmed ? [{ mode: 'UPI', amount: grandTotal }] : undefined,
          }
        : mode === 'Cash'
          ? {
              ...baseMsg,
              type: 'cash_payment' as const,
              cashTendered: tenderedNum,
              changeDue,
            }
          : mode === 'Card'
            ? {
                ...baseMsg,
                type: 'card_payment' as const,
              }
            : splitSecondMode === 'UPI' && splitRemaining > 0 && splitUpiConfirmed
              ? {
                  ...baseMsg,
                  type: 'paid' as const,
                  payments: [
                    ...(splitCashNum > 0 ? [{ mode: 'Cash', amount: splitCashNum }] : []),
                    { mode: 'UPI', amount: splitRemaining },
                  ],
                }
              : {
                  ...baseMsg,
                  type: 'split_payment' as const,
                  splitCashAmount: splitCashNum,
                  splitBalanceMode: (splitSecondMode === 'Card' ? 'Card' : 'UPI') as 'UPI' | 'Card',
                  splitBalanceAmount: splitRemaining,
                };

    ch.postMessage(msg);
    localStorage.setItem('fow_customer_display_state', JSON.stringify(msg));
    return () => {
      ch.close();
    };
  }, [
    mode,
    upiConfirmed,
    splitUpiConfirmed,
    tenderedNum,
    changeDue,
    splitCashNum,
    splitSecondMode,
    splitRemaining,
    grandTotal,
    subtotal,
    discountPct,
    discountAmount,
    taxAmount,
    pointsRedeemed,
    cashierRole,
    customerName,
    customerPhone,
    counterId,
    counterName,
    orderType,
    displayItems,
    appSettings.cartName,
    appSettings.address,
    appSettings.gstin,
    appSettings.fssai,
    appSettings.upiId,
    appSettings.payeeName,
  ]);

  const upiUri = useMemo(
    () =>
      `upi://pay?pa=${encodeURIComponent(
        appSettings.upiId
      )}&pn=${encodeURIComponent(
        appSettings.payeeName
      )}&am=${grandTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
        'Food on Wheels POS'
      )}`,
    [grandTotal, appSettings.upiId, appSettings.payeeName]
  );

  const canConfirm =
    (mode === 'Cash' && tenderedNum >= grandTotal - 0.01) ||
    (mode === 'UPI' && upiConfirmed) ||
    mode === 'Card' ||
    (mode === 'Split' &&
      splitCashNum >= 0 &&
      splitRemaining >= 0 &&
      (splitSecondMode !== 'UPI' || splitRemaining <= 0 || splitUpiConfirmed));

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

  const renderTouchKeypad = (
    isDirty: boolean,
    setValue: React.Dispatch<React.SetStateAction<string>>,
    setDirty: React.Dispatch<React.SetStateAction<boolean>>
  ) => {
    const pressKey = (key: string) => {
      if (key === 'C') {
        setValue('');
        setDirty(true);
      } else if (key === 'BACK') {
        setValue((prev) => prev.slice(0, -1));
        setDirty(true);
      } else {
        setValue((prev) => {
          const base = isDirty ? prev : '';
          return base.length < 8 ? base + key : base;
        });
        setDirty(true);
      }
    };

    return (
      <div className="pos-keypad" role="group" aria-label="Cash Numeric Keypad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'BACK'].map(
          (key) => (
            <button
              key={key}
              type="button"
              className={`pos-keypad-btn ${
                key === 'C' || key === 'BACK' ? 'action' : ''
              }`}
              onClick={() => pressKey(key)}
              aria-label={
                key === 'C'
                  ? 'Clear amount'
                  : key === 'BACK'
                    ? 'Backspace'
                    : `Digit ${key}`
              }
            >
              {key === 'BACK' ? <Delete size={24} /> : key === 'C' ? 'Clear' : key}
            </button>
          )
        )}
      </div>
    );
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card pay-modal"
        style={{ maxWidth: 620, width: 'min(620px, 96vw)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h3 style={{ fontSize: 20 }}>Collect Payment</h3>
            <p className="muted" style={{ margin: '2px 0 0' }}>
              Bill Total: <strong>{formatCurrency(grandTotal)}</strong>
            </p>
          </div>
          <div className="row-actions" style={{ gap: 6 }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              Cancel (Esc)
            </button>
            <button type="button" className="icon-btn" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
        </div>

        {mode === 'Cash' ? (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 10,
            }}
          >
            <div
              style={{
                padding: 'clamp(6px, 1vh, 10px) 12px',
                borderRadius: 12,
                border: '2px solid',
                ...(isExactCash || isMoreCash
                  ? {
                      background: '#ecfdf5',
                      borderColor: '#10b981',
                      color: '#065f46',
                    }
                  : {
                      background: '#eff6ff',
                      borderColor: '#3b82f6',
                      color: '#1e3a8a',
                    }),
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                Total Bill
              </div>
              <div style={{ fontSize: 'clamp(19px, 2.5vh, 26px)', fontWeight: 900, lineHeight: 1.15, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
                {formatCurrency(grandTotal)}
              </div>
            </div>

            <div
              style={{
                padding: 'clamp(6px, 1vh, 10px) 12px',
                borderRadius: 12,
                border: '2px solid',
                ...(isExactCash
                  ? {
                      background: '#ecfdf5',
                      borderColor: '#10b981',
                      color: '#065f46',
                    }
                  : isMoreCash
                    ? {
                        background: '#eff6ff',
                        borderColor: '#3b82f6',
                        color: '#1e3a8a',
                      }
                    : {
                        background: '#fffbeb',
                        borderColor: '#f59e0b',
                        color: '#92400e',
                      }),
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                {isExactCash
                  ? 'Exact Cash ✓'
                  : isMoreCash
                    ? 'Change to Return'
                    : 'Balance Left'}
              </div>
              <div style={{ fontSize: 'clamp(19px, 2.5vh, 26px)', fontWeight: 900, lineHeight: 1.15, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
                {isMoreCash
                  ? formatCurrency(changeDue)
                  : formatCurrency(balanceToCollect)}
              </div>
            </div>
          </div>
        ) : (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 12,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              border: '2px solid #3b82f6',
              background: '#eff6ff',
              color: '#1e3a8a',
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
              Amount to be Collected
            </div>
            <div style={{ fontSize: 28, fontWeight: 900, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
              {formatCurrency(grandTotal)}
            </div>
          </div>
        )}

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
            <div className="stack-sm">
              <div className="field">
                <span>Cash Received (₹)</span>
                <div style={{ display: 'flex', alignItems: 'stretch', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ width: 56, fontSize: 22, fontWeight: 800, justifyContent: 'center', flexShrink: 0 }}
                    onClick={() => {
                      setCashDirty(true);
                      const next = Math.max(0, (parseFloat(cashTendered) || 0) - 1);
                      setCashTendered(next === 0 ? '' : String(next));
                    }}
                    aria-label="Decrease cash received"
                  >
                    <Minus size={22} />
                  </button>
                  <input
                    ref={cashInputRef}
                    type="number"
                    inputMode="numeric"
                    placeholder="Enter cash received..."
                    className="input input-lg pos-pin-input"
                    style={{ letterSpacing: '0.04em', fontSize: 22, flex: 1, textAlign: 'center' }}
                    value={cashTendered}
                    autoFocus
                    onChange={(e) => {
                      setCashDirty(true);
                      setCashTendered(e.target.value);
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ width: 56, fontSize: 22, fontWeight: 800, justifyContent: 'center', flexShrink: 0 }}
                    onClick={() => {
                      setCashDirty(true);
                      const next = (parseFloat(cashTendered) || 0) + 1;
                      setCashTendered(String(next));
                    }}
                    aria-label="Increase cash received"
                  >
                    <Plus size={22} />
                  </button>
                </div>
              </div>
              <div className="quick-cash-row">
                {[
                  Math.ceil(grandTotal),
                  Math.ceil(grandTotal / 50) * 50,
                  Math.ceil(grandTotal / 100) * 100,
                  500,
                  2000,
                ]
                  .filter((v, idx, arr) => v >= grandTotal && arr.indexOf(v) === idx)
                  .map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setCashDirty(true);
                        setCashTendered(String(amt));
                      }}
                    >
                      ₹{amt}
                    </button>
                  ))}
              </div>
              {renderTouchKeypad(
                cashDirty,
                setCashTendered,
                setCashDirty
              )}
            </div>
          )}

          {mode === 'UPI' && (
            <div className="upi-box">
              <div className="qr-sim">
                <div
                  style={{
                    padding: 6,
                    background: 'linear-gradient(135deg, #10b981 0%, #2563eb 50%, #dc2626 100%)',
                    borderRadius: 16,
                    boxShadow: '0 8px 20px rgba(16, 185, 129, 0.22)',
                    display: 'inline-block',
                  }}
                >
                  <DesignerQrCode
                    value={upiUri}
                    variant="payment"
                    alt="Dynamic UPI QR"
                    sizeStyle={{ width: 165, height: 165 }}
                  />
                </div>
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
            <div className="stack-sm">
              <div className="field">
                <span>Cash Part (₹)</span>
                <div style={{ display: 'flex', alignItems: 'stretch', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ width: 50, justifyContent: 'center', flexShrink: 0 }}
                    onClick={() => {
                      setSplitDirty(true);
                      const next = Math.max(0, (parseFloat(splitCash) || 0) - 1);
                      setSplitCash(String(next));
                    }}
                    aria-label="Decrease split cash"
                  >
                    <Minus size={18} />
                  </button>
                  <input
                    type="number"
                    inputMode="numeric"
                    className="input pos-pin-input"
                    style={{ letterSpacing: '0.04em', flex: 1, textAlign: 'center' }}
                    value={splitCash}
                    onChange={(e) => {
                      setSplitDirty(true);
                      setSplitCash(e.target.value);
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ width: 50, justifyContent: 'center', flexShrink: 0 }}
                    onClick={() => {
                      setSplitDirty(true);
                      const next = Math.min(grandTotal, (parseFloat(splitCash) || 0) + 1);
                      setSplitCash(String(next));
                    }}
                    aria-label="Increase split cash"
                  >
                    <Plus size={18} />
                  </button>
                </div>
              </div>
              {renderTouchKeypad(splitDirty, setSplitCash, setSplitDirty)}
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
              {splitSecondMode === 'UPI' && splitRemaining > 0 && (
                <button
                  type="button"
                  className={`btn ${splitUpiConfirmed ? 'btn-success' : 'btn-secondary'}`}
                  style={{ width: '100%', justifyContent: 'center' }}
                  onClick={() => setSplitUpiConfirmed(true)}
                >
                  <CheckCircle2 size={16} />
                  {splitUpiConfirmed
                    ? `Webhook Signal: ${formatCurrency(splitRemaining)} UPI Received (Green)`
                    : `Simulate UPI Webhook Confirmation (${formatCurrency(splitRemaining)})`}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="modal-actions" style={{ width: '100%' }}>
          <button
            className="btn btn-primary btn-lg"
            style={{ width: '100%', justifyContent: 'center', fontSize: 17, padding: '14px 18px' }}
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
