import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Delete,
  LogOut,
  Plus,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import { formatCurrency, formatDateTime } from '../utils/inventory';

interface ShiftLoginModalProps {
  onShowToast: (msg: string) => void;
}

export const ShiftLoginModal: React.FC<ShiftLoginModalProps> = ({
  onShowToast,
}) => {
  const {
    role,
    loggedInUser,
    loggedInDisplayName,
    staffUsers,
    activeCounterId,
    locations,
    bills,
    expenses,
    shift,
    shiftCheckPending,
    dismissShiftCheckOnLogin,
    closeShift,
    reopenShift,
    addCashDeposit,
    logoutStaff,
  } = usePos();

  const [countedInput, setCountedInput] = useState('');
  const [openingInput, setOpeningInput] = useState('');
  const [depositTo, setDepositTo] = useState<'Manager' | 'Bank'>('Manager');
  const [depositAmount, setDepositAmount] = useState('');
  const [depositNote, setDepositNote] = useState('');
  const [handedOverOverride, setHandedOverOverride] = useState<string | null>(null);
  const [takenOverOverride, setTakenOverOverride] = useState<string | null>(null);
  const [confirmRestart, setConfirmRestart] = useState(false);

  const counterManagerNames = useMemo(() => {
    const names = new Set<string>();
    const counterUsers = (staffUsers || []).filter(
      (u) =>
        u.role === 'Counter' &&
        ((u.counterId || 'counter-a') === activeCounterId ||
          (u.assignedCounterIds?.includes(activeCounterId) ?? false))
    );
    for (const u of counterUsers) {
      if (u.displayName?.trim()) {
        names.add(u.displayName.trim().toUpperCase());
      }
    }
    if (role === 'Counter' && loggedInDisplayName?.trim()) {
      names.add(loggedInDisplayName.trim().toUpperCase());
    }
    return Array.from(names);
  }, [staffUsers, activeCounterId, role, loggedInDisplayName]);

  const hasMultipleCounterManagers = counterManagerNames.length > 1;
  const rawPrevHandover = (
    shift.openedBy ||
    shift.handedOverBy ||
    shift.closedBy ||
    ''
  )
    .trim()
    .toUpperCase();
  const defaultHandedOver =
    hasMultipleCounterManagers && counterManagerNames.includes(rawPrevHandover)
      ? rawPrevHandover
      : '';
  const handedOverBy = hasMultipleCounterManagers
    ? handedOverOverride !== null
      ? handedOverOverride
      : defaultHandedOver
    : '';
  const takenOverBy = hasMultipleCounterManagers
    ? takenOverOverride || loggedInDisplayName
    : loggedInDisplayName;

  const activeCounterName =
    locations.find((l) => l.id === activeCounterId)?.name || activeCounterId;

  const shiftOpenedMs = shift.openedAt ? new Date(shift.openedAt).getTime() : 0;

  const shiftCashSales = useMemo(() => {
    let total = 0;
    for (const b of bills) {
      if (b.status !== 'Paid') continue;
      if ((b.counterId || 'counter-a') !== activeCounterId) continue;
      if (new Date(b.createdAt).getTime() < shiftOpenedMs) continue;
      for (const p of b.payments) {
        if (p.mode === 'Cash') total += p.amount;
      }
    }
    return total;
  }, [bills, activeCounterId, shiftOpenedMs]);

  const shiftDrawerExpenses = useMemo(() => {
    return expenses
      .filter(
        (e) =>
          e.paidBy === 'Cash Drawer' &&
          (e.counterId || 'counter-a') === activeCounterId &&
          new Date(e.timestamp).getTime() >= shiftOpenedMs
      )
      .reduce((s, e) => s + e.amount, 0);
  }, [expenses, activeCounterId, shiftOpenedMs]);

  const shiftDepositsTotal = useMemo(() => {
    return (shift.deposits || [])
      .filter(
        (d) =>
          d.source !== 'Manager' &&
          (d.type || 'Deposit') === 'Deposit' &&
          d.status !== 'Rejected' &&
          (d.counterId || 'counter-a') === activeCounterId &&
          new Date(d.timestamp).getTime() >= shiftOpenedMs
      )
      .reduce((s, d) => s + d.amount, 0);
  }, [shift.deposits, activeCounterId, shiftOpenedMs]);

  const shiftCashReceivedTotal = useMemo(() => {
    return (shift.deposits || [])
      .filter(
        (d) =>
          d.source !== 'Manager' &&
          d.type === 'Received' &&
          (d.counterId || 'counter-a') === activeCounterId &&
          new Date(d.timestamp).getTime() >= shiftOpenedMs
      )
      .reduce((s, d) => s + d.amount, 0);
  }, [shift.deposits, activeCounterId, shiftOpenedMs]);

  const expectedDrawerCash =
    shift.openingCash +
    shiftCashSales +
    shiftCashReceivedTotal -
    shiftDrawerExpenses -
    shiftDepositsTotal;
  const canDepositFromDrawer = expectedDrawerCash > 0.009;

  // Show immediately on Counter login, when shift is closed, or when opened by a different counter manager
  const isSameManagerShift =
    shift.isOpen && Boolean(shift.openedBy) && shift.openedBy === loggedInDisplayName;
  const canContinueShift = isSameManagerShift || !hasMultipleCounterManagers;
  const needsHandover =
    role === 'Counter' &&
    (shiftCheckPending ||
      !shift.isOpen ||
      (hasMultipleCounterManagers && Boolean(shift.openedBy) && shift.openedBy !== loggedInDisplayName));

  useEffect(() => {
    if (!needsHandover || !shift.isOpen || !canContinueShift || confirmRestart) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'TEXTAREA') return;
      const form = (e.target as HTMLElement | null)?.closest('form');
      if (form) return; // allow deposit form submit
      e.preventDefault();
      dismissShiftCheckOnLogin();
      onShowToast(`Continuing shift as ${loggedInDisplayName}`);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    needsHandover,
    shift.isOpen,
    canContinueShift,
    confirmRestart,
    dismissShiftCheckOnLogin,
    onShowToast,
    loggedInDisplayName,
  ]);

  if (!needsHandover) return null;

  const renderKeypad = (
    setter: React.Dispatch<React.SetStateAction<string>>
  ) => (
    <div className="pos-keypad" style={{ gap: 6 }} role="group" aria-label="Shift Cash Keypad">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'BACK'].map(
        (key) => (
          <button
            key={key}
            type="button"
            className={`pos-keypad-btn ${key === 'C' || key === 'BACK' ? 'action' : ''}`}
            style={{ height: 38, fontSize: key === 'C' ? 12.5 : 18 }}
            onClick={() => {
              if (key === 'C') setter('');
              else if (key === 'BACK') setter((prev) => prev.slice(0, -1));
              else setter((prev) => (prev.length < 8 ? prev + key : prev));
            }}
          >
            {key === 'BACK' ? <Delete size={16} /> : key === 'C' ? 'Clear' : key}
          </button>
        )
      )}
    </div>
  );

  const handleDeposit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canDepositFromDrawer) {
      onShowToast('Cash drawer is ₹0.00 — no cash available to deposit.');
      return;
    }
    const amt = parseFloat(depositAmount);
    if (!(amt > 0)) return;
    if (amt > expectedDrawerCash + 0.01) {
      onShowToast(`Cannot deposit more than drawer balance (${formatCurrency(expectedDrawerCash)}).`);
      return;
    }
    addCashDeposit({ to: depositTo, amount: amt, note: depositNote });
    onShowToast(
      `Deposited ${formatCurrency(amt)} to ${depositTo}${
        depositTo === 'Manager' ? ' (Pending Approval)' : ''
      }`
    );
    setDepositAmount('');
    setDepositNote('');
  };

  return (
    <div className="modal-backdrop" style={{ zIndex: 90 }}>
      <div
        className="modal-card"
        style={{ maxWidth: 880, width: 'min(880px, 96vw)', padding: '16px 20px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header" style={{ marginBottom: 12, paddingBottom: 10 }}>
          <div>
            <div className="row-actions" style={{ gap: 8 }}>
              <Clock size={18} color="#2563eb" />
              <h3 style={{ margin: 0 }}>
                {shift.isOpen
                  ? isSameManagerShift
                    ? 'Cash Drawer Verification'
                    : 'Previous Shift Cash Drawer Settlement'
                  : 'Start Your Shift — Cash Drawer'}
              </h3>
            </div>
            <p className="muted" style={{ margin: '2px 0 0', fontSize: 12 }}>
              Signed in as <strong>{loggedInDisplayName}</strong> ({loggedInUser.toUpperCase()}) •{' '}
              <strong>{activeCounterName.toUpperCase()}</strong>
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={logoutStaff}
            title="Switch Counter Manager"
          >
            <LogOut size={14} /> Logout
          </button>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))',
            gap: 14,
            alignItems: 'start',
          }}
        >
          {/* Left Column: Handover Pair + Drawer Summary + Optional Deposit */}
          <div className="stack-sm">
            {/* 1-Tap Shift Handover Selector (only when 2+ Counter Managers exist) */}
            {hasMultipleCounterManagers && (
              <div
                className="card stack-sm"
                style={{
                  background: '#f8fafc',
                  border: '1px solid var(--border)',
                  padding: '10px 12px',
                }}
              >
                <div className="stack-xs">
                  <div className="muted" style={{ fontSize: 11, fontWeight: 700 }}>
                    HANDED OVER BY (OUTGOING)
                  </div>
                  <div className="row-actions" style={{ gap: 5, flexWrap: 'wrap' }}>
                    {counterManagerNames.map((name) => (
                      <button
                        key={`out-${name}`}
                        type="button"
                        className={`cat-pill ${handedOverBy === name ? 'active' : ''}`}
                        style={{ padding: '3px 9px', fontSize: 11.5 }}
                        onClick={() => setHandedOverOverride(name)}
                      >
                        {name}
                      </button>
                    ))}
                    <button
                      type="button"
                      className={`cat-pill ${handedOverBy === '' ? 'active' : ''}`}
                      style={{ padding: '3px 9px', fontSize: 11.5 }}
                      onClick={() => setHandedOverOverride('')}
                    >
                      None / Fresh Start
                    </button>
                  </div>
                </div>

                <div className="stack-xs" style={{ borderTop: '1px dashed var(--border)', paddingTop: 6 }}>
                  <div className="muted" style={{ fontSize: 11, fontWeight: 700 }}>
                    TAKING OVER BY (INCOMING)
                  </div>
                  <div className="row-actions" style={{ gap: 5, flexWrap: 'wrap' }}>
                    {counterManagerNames.map((name) => (
                      <button
                        key={`in-${name}`}
                        type="button"
                        className={`cat-pill ${takenOverBy === name ? 'active' : ''}`}
                        style={{ padding: '3px 9px', fontSize: 11.5 }}
                        onClick={() => setTakenOverOverride(name)}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {shift.isOpen ? (
              <>
                <div
                  style={{
                    background: isSameManagerShift ? '#eff6ff' : '#fffbeb',
                    border: `1px solid ${isSameManagerShift ? '#93c5fd' : '#fcd34d'}`,
                    borderRadius: 8,
                    padding: '6px 10px',
                    fontSize: 12,
                    color: isSameManagerShift ? '#1e40af' : '#92400e',
                  }}
                >
                  {isSameManagerShift ? (
                    <>
                      Active shift open under <strong>{loggedInDisplayName}</strong>
                      {shift.openedAt ? ` (${formatDateTime(shift.openedAt)})` : ''}.
                    </>
                  ) : (
                    <>
                      Shift opened by <strong>{shift.openedBy || 'Previous Manager'}</strong>
                      {shift.openedAt ? ` (${formatDateTime(shift.openedAt)})` : ''}. Settle &amp; close before starting yours.
                    </>
                  )}
                </div>

                <div className="card stack-xs" style={{ background: '#f8fafc', padding: '10px 12px', fontSize: 13 }}>
                  <div className="split-stat">
                    <span>Opening Balance</span>
                    <strong>{formatCurrency(shift.openingCash)}</strong>
                  </div>
                  <div className="split-stat">
                    <span>+ Cash Sales (Shift)</span>
                    <strong>{formatCurrency(shiftCashSales)}</strong>
                  </div>
                  {shiftCashReceivedTotal > 0 && (
                    <div className="split-stat">
                      <span>+ Cash Recd (Manager / Bank)</span>
                      <strong className="text-green">+{formatCurrency(shiftCashReceivedTotal)}</strong>
                    </div>
                  )}
                  <div className="split-stat">
                    <span>− Drawer Expenses</span>
                    <strong className="text-red">-{formatCurrency(shiftDrawerExpenses)}</strong>
                  </div>
                  <div className="split-stat">
                    <span>− Cash Deposits</span>
                    <strong className="text-red">-{formatCurrency(shiftDepositsTotal)}</strong>
                  </div>
                  <div className="split-stat" style={{ borderTop: '1px solid var(--border)', paddingTop: 6, marginTop: 2 }}>
                    <span><strong>Expected Closing</strong></span>
                    <strong style={{ fontSize: 15, color: '#2563eb' }}>
                      {formatCurrency(expectedDrawerCash)}
                    </strong>
                  </div>
                </div>

                <form onSubmit={handleDeposit} className="stack-xs" style={{ border: '1px dashed var(--border)', padding: '8px 10px', borderRadius: 8, opacity: canDepositFromDrawer ? 1 : 0.65 }}>
                  <div className="muted" style={{ fontSize: 11, fontWeight: 600 }}>
                    {canDepositFromDrawer
                      ? 'Optional: Deposit Cash before closing'
                      : 'Cash drawer is ₹0.00 — deposit disabled'}
                  </div>
                  <div className="grid-2" style={{ gap: 6 }}>
                    <select
                      className="input input-sm"
                      value={depositTo}
                      onChange={(e) => setDepositTo(e.target.value as 'Manager' | 'Bank')}
                      disabled={!canDepositFromDrawer}
                    >
                      <option value="Manager">Deposit to Manager</option>
                      <option value="Bank">Deposit to Bank</option>
                    </select>
                    <input
                      type="number"
                      className="input input-sm"
                      placeholder="Amount (₹)"
                      value={depositAmount}
                      onChange={(e) => setDepositAmount(e.target.value)}
                      disabled={!canDepositFromDrawer}
                    />
                  </div>
                  <div className="row-actions" style={{ gap: 6 }}>
                    <input
                      className="input input-sm"
                      placeholder="Note (e.g. Shift handover)"
                      value={depositNote}
                      onChange={(e) => setDepositNote(e.target.value)}
                      disabled={!canDepositFromDrawer}
                    />
                    <button type="submit" className="btn btn-secondary btn-sm" disabled={!canDepositFromDrawer}>
                      <Plus size={13} /> Deposit
                    </button>
                  </div>
                </form>
              </>
            ) : (
              shift.closedAt && (
                <div className="card stack-xs" style={{ background: '#f8fafc', padding: '10px 12px', fontSize: 13 }}>
                  <div className="split-stat">
                    <span>Last Shift Closed By</span>
                    <strong>{shift.closedBy || 'Previous Staff'}</strong>
                  </div>
                  <div className="split-stat">
                    <span>Last Counted Cash</span>
                    <strong>{formatCurrency(shift.countedCash ?? 0)}</strong>
                  </div>
                </div>
              )
            )}
          </div>

          {/* Right Column: Cash Input + Keypad + Action Buttons */}
          {shift.isOpen ? (
            <div className="stack-sm">
              <div className="field" style={{ gap: 4 }}>
                <div className="row-actions" style={{ justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700 }}>Counted Cash in Drawer (₹)</span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ padding: '2px 8px', fontSize: 11 }}
                    onClick={() => setCountedInput(String(Math.max(0, expectedDrawerCash)))}
                  >
                    Use Expected ({formatCurrency(Math.max(0, expectedDrawerCash))})
                  </button>
                </div>
                <input
                  type="number"
                  inputMode="numeric"
                  className="input pos-pin-input"
                  style={{ letterSpacing: '0.04em', height: 42, fontSize: 18 }}
                  placeholder="Enter counted cash..."
                  value={countedInput}
                  onChange={(e) => setCountedInput(e.target.value)}
                />
              </div>

              {renderKeypad(setCountedInput)}

              {confirmRestart ? (
                <div
                  className="card stack-sm"
                  style={{
                    background: '#fef2f2',
                    border: '1px solid #fecaca',
                    padding: '10px 12px',
                    marginTop: 4,
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#991b1b' }}>
                    Are you sure you want to close &amp; restart the shift?
                  </div>
                  <div className="row-actions" style={{ gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ flex: 1, justifyContent: 'center', height: 38 }}
                      onClick={() => setConfirmRestart(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      style={{ flex: 1, justifyContent: 'center', height: 38 }}
                      onClick={() => {
                        const val = Math.max(0, parseFloat(countedInput) || 0);
                        const outBy = hasMultipleCounterManagers ? handedOverBy || undefined : undefined;
                        closeShift(val, outBy);
                        setOpeningInput(String(val));
                        setConfirmRestart(false);
                        onShowToast(
                          `Previous shift closed (${outBy || loggedInDisplayName || 'Staff'}) with counted cash ${formatCurrency(val)}`
                        );
                      }}
                    >
                      <CheckCircle2 size={15} /> Yes, Restart Shift
                    </button>
                  </div>
                </div>
              ) : (
                <div className="row-actions" style={{ gap: 8, marginTop: 4 }}>
                  {canContinueShift && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ flex: 1, justifyContent: 'center', height: 42 }}
                      onClick={() => {
                        dismissShiftCheckOnLogin();
                        onShowToast(`Continuing shift as ${loggedInDisplayName}`);
                      }}
                    >
                      <CheckCircle2 size={15} /> Continue Shift (Enter)
                    </button>
                  )}
                  <button
                    type="button"
                    className={`btn ${canContinueShift ? 'btn-secondary' : 'btn-primary'}`}
                    style={{ flex: 1, justifyContent: 'center', height: 42 }}
                    onClick={() => {
                      if (canContinueShift) {
                        setConfirmRestart(true);
                      } else {
                        const val = Math.max(0, parseFloat(countedInput) || 0);
                        const outBy = hasMultipleCounterManagers ? handedOverBy || undefined : undefined;
                        closeShift(val, outBy);
                        setOpeningInput(String(val));
                        onShowToast(
                          `Previous shift closed (${outBy || loggedInDisplayName || 'Staff'}) with counted cash ${formatCurrency(val)}`
                        );
                      }
                    }}
                  >
                    <CheckCircle2 size={15} /> {canContinueShift ? 'Close & Restart' : 'Close & Continue'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="stack-sm">
              <div className="field" style={{ gap: 4 }}>
                <div className="row-actions" style={{ justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700 }}>Your Opening Cash Float (₹)</span>
                  <div className="row-actions" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ padding: '2px 8px', fontSize: 11 }}
                      onClick={() => setOpeningInput('0')}
                    >
                      ₹0
                    </button>
                    {(shift.countedCash ?? 0) > 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ padding: '2px 8px', fontSize: 11 }}
                        onClick={() => setOpeningInput(String(shift.countedCash ?? 0))}
                      >
                        Carry Forward ({formatCurrency(shift.countedCash ?? 0)})
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="number"
                  inputMode="numeric"
                  className="input pos-pin-input"
                  style={{ letterSpacing: '0.04em', height: 42, fontSize: 18 }}
                  placeholder="Enter opening cash float..."
                  value={openingInput}
                  onChange={(e) => setOpeningInput(e.target.value)}
                />
              </div>

              {renderKeypad(setOpeningInput)}

              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%', justifyContent: 'center', height: 42, marginTop: 4 }}
                onClick={() => {
                  const val = Math.max(0, parseFloat(openingInput) || 0);
                  const outBy = hasMultipleCounterManagers ? handedOverBy || undefined : undefined;
                  reopenShift(val, outBy, takenOverBy);
                  dismissShiftCheckOnLogin();
                  setHandedOverOverride(null);
                  setTakenOverOverride(null);
                  onShowToast(
                    hasMultipleCounterManagers
                      ? `Shift taken over by ${takenOverBy}${
                          outBy ? ` (handed over by ${outBy})` : ''
                        } with ${formatCurrency(val)}`
                      : `Shift started by ${takenOverBy} with ${formatCurrency(val)}`
                  );
                }}
              >
                <CheckCircle2 size={15} /> Start Shift ({takenOverBy})
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
