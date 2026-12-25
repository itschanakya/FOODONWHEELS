import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, MessageSquare, Printer, X } from 'lucide-react';
import { usePos } from '../store/PosContext';
import type { Bill } from '../types';
import { formatCurrency, formatDateTime } from '../utils/inventory';

interface ReceiptModalProps {
  bill: Bill;
  shortfalls?: { name: string; missingQty: number; unit: string }[];
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  bill,
  shortfalls = [],
  onClose,
}) => {
  const { appSettings } = usePos();
  const [whatsappSent, setWhatsappSent] = useState(false);
  const [slipMode, setSlipMode] = useState<'receipt' | 'kot'>('receipt');
  const kotEnabled = Boolean(appSettings?.enableKot);
  const tokenLabel =
    bill.tokenNo != null ? `#${String(bill.tokenNo).padStart(2, '0')}` : null;

  const handlePrint = () => {
    setSlipMode('receipt');
    setTimeout(() => window.print(), 40);
  };

  const handlePrintKot = () => {
    setSlipMode('kot');
    setTimeout(() => window.print(), 40);
  };

  const handleSendWhatsApp = () => {
    const lines: string[] = [
      `*${appSettings.cartName}*`,
      `Bill: *${bill.billNo}*${tokenLabel ? ` | Token: *${tokenLabel}*` : ''}`,
      `Date: ${formatDateTime(bill.createdAt)}`,
      ...(bill.customerName && bill.customerName !== 'Guest'
        ? [`Customer: ${bill.customerName}`]
        : []),
      '--------------------------------',
      ...bill.items.map(
        (it) =>
          `• ${it.name} x${it.qty} — ${formatCurrency(it.lineTotal)}${
            it.modifiers.length > 0
              ? ` (${it.modifiers.map((m) => m.name).join(', ')})`
              : ''
          }`
      ),
      '--------------------------------',
    ];
    if (bill.isNcv) {
      lines.push(`*NCV — NO COST VALUE* (${bill.ncvReason || 'Complimentary'})`);
      if (bill.ncvStaffNames && bill.ncvStaffNames.length > 0) {
        lines.push(`Staff: ${bill.ncvStaffNames.join(', ')}`);
      }
      lines.push(`*Total Payable: ${formatCurrency(0)}*`);
    } else {
      if (bill.discountAmount > 0) {
        lines.push(`Discount (${bill.discountPct}%): -${formatCurrency(bill.discountAmount)}`);
      }
      const totalTax = bill.cgstAmount + bill.sgstAmount;
      if (totalTax > 0) {
        lines.push(`GST (CGST+SGST): ${formatCurrency(totalTax)}`);
      }
      lines.push(`*Grand Total: ${formatCurrency(bill.grandTotal)}*`);
      lines.push(`Payment: ${bill.payments.map((p) => p.mode).join(' + ')}`);
    }
    if ((bill.pointsEarned ?? 0) > 0) {
      lines.push(`Loyalty Points Earned: +${bill.pointsEarned} pts`);
    }
    lines.push('', `Thank you for visiting ${appSettings.cartName}!`);

    const rawDigits = (bill.customerPhone || '').replace(/\D/g, '');
    const waPhone =
      rawDigits.length === 10
        ? `91${rawDigits}`
        : rawDigits.length > 10
          ? rawDigits
          : '';
    const url = `https://wa.me/${waPhone}?text=${encodeURIComponent(lines.join('\n'))}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    setWhatsappSent(true);
  };

  // Group CGST/SGST by GST rate so exact % is shown on receipt
  const gstSlabs = React.useMemo(() => {
    const discountFactor =
      bill.subtotal > 0
        ? (bill.subtotal - bill.discountAmount) / bill.subtotal
        : 1;
    const map = new Map<number, { taxable: number; tax: number }>();
    for (const item of bill.items) {
      const taxable = item.lineTotal * discountFactor;
      const tax = (taxable * item.gstRate) / 100;
      const prev = map.get(item.gstRate) ?? { taxable: 0, tax: 0 };
      map.set(item.gstRate, { taxable: prev.taxable + taxable, tax: prev.tax + tax });
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([rate, { taxable, tax }]) => ({
        halfRate: rate / 2,
        taxable,
        cgst: tax / 2,
        sgst: tax / 2,
      }));
  }, [bill]);

  return createPortal(
    <div className="modal-backdrop receipt-print-root" onClick={onClose}>
      <div
        className="modal-card receipt-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header no-print">
          <h3>
            {slipMode === 'kot'
              ? `80mm KOT Slip — ${bill.billNo}${tokenLabel ? ` (Token ${tokenLabel})` : ''}`
              : `80mm Thermal Receipt — ${bill.billNo}`}
          </h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {kotEnabled && (
              <div className="category-pills" style={{ margin: 0 }}>
                <button
                  type="button"
                  className={`cat-pill ${slipMode === 'receipt' ? 'active' : ''}`}
                  onClick={() => setSlipMode('receipt')}
                >
                  Receipt
                </button>
                <button
                  type="button"
                  className={`cat-pill ${slipMode === 'kot' ? 'active' : ''}`}
                  onClick={() => setSlipMode('kot')}
                >
                  KOT
                </button>
              </div>
            )}
            <button className="icon-btn" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
        </div>

        {shortfalls.length > 0 && (
          <div className="warning-banner no-print">
            <strong>Stock Shortfall Flagged:</strong>{' '}
            {shortfalls
              .map((s) => `${s.name} (-${s.missingQty} ${s.unit})`)
              .join(', ')}{' '}
            logged as variance for Day-End.
          </div>
        )}

        <div className="thermal-paper" id="thermal-receipt">
          {slipMode === 'kot' ? (
            <>
              <div className="receipt-center">
                <div className="receipt-title">{appSettings.cartName}</div>
                <div style={{ fontWeight: 800, fontSize: 14, marginTop: 2 }}>
                  *** KITCHEN ORDER TICKET (KOT) ***
                </div>
                {tokenLabel && (
                  <div
                    style={{
                      fontSize: 22,
                      fontWeight: 900,
                      marginTop: 4,
                      letterSpacing: '0.04em',
                    }}
                  >
                    TOKEN {tokenLabel}
                  </div>
                )}
              </div>

              <div className="receipt-divider" />

              <div className="receipt-meta">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span>Bill: {bill.billNo}</span>
                  <span>{formatDateTime(bill.createdAt)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span>Cashier: {bill.cashierName || bill.cashierRole}</span>
                  <span>Customer: {bill.customerName?.trim() || 'Guest'}</span>
                </div>
                {bill.isNcv && (
                  <div style={{ fontWeight: 800 }}>
                    NCV: {bill.ncvReason || 'No Cost Value'}
                  </div>
                )}
              </div>

              <div className="receipt-divider" />

              <table className="receipt-table">
                <thead>
                  <tr>
                    <th align="left">#</th>
                    <th align="left">Item</th>
                    <th align="right">Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {bill.items.map((item, idx) => (
                    <React.Fragment key={idx}>
                      <tr style={{ fontWeight: 800, fontSize: 13 }}>
                        <td>{idx + 1}</td>
                        <td>{item.name}</td>
                        <td align="right">x{item.qty}</td>
                      </tr>
                      {item.modifiers.map((m) => (
                        <tr key={m.id} className="receipt-mod-row">
                          <td></td>
                          <td colSpan={2}>+ {m.name}</td>
                        </tr>
                      ))}
                      {item.note && (
                        <tr className="receipt-mod-row">
                          <td></td>
                          <td colSpan={2} style={{ fontWeight: 700 }}>
                            NOTE: {item.note}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>

              <div className="receipt-divider" />
              <div className="receipt-center" style={{ fontWeight: 700 }}>
                Total Items: {bill.items.length} (Qty:{' '}
                {bill.items.reduce((s, i) => s + i.qty, 0)})
              </div>
            </>
          ) : (
            <>
              <div className="receipt-center">
                <div className="receipt-title">{appSettings.cartName}</div>
                <div>{appSettings.address}</div>
                <div>
                  GSTIN: {appSettings.gstin} • FSSAI: {appSettings.fssai}
                </div>
                {tokenLabel && (
                  <div
                    style={{
                      fontSize: 17,
                      fontWeight: 900,
                      marginTop: 4,
                      border: '1px dashed #334155',
                      display: 'inline-block',
                      padding: '2px 10px',
                    }}
                  >
                    TOKEN {tokenLabel}
                  </div>
                )}
              </div>

          <div className="receipt-divider" />

          <div className="receipt-meta">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span>Bill: {bill.billNo}</span>
              <span>{formatDateTime(bill.createdAt)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span>Cashier: {bill.cashierName || bill.cashierRole}</span>
              <span>Customer: {bill.customerName?.trim() || 'Guest'}</span>
            </div>
            {bill.customerPhone && bill.customerPhone.replace(/\D/g, '').length >= 10 && bill.customerPhone.replace(/\D/g, '') !== '9800000000' && (
              <div>Mobile: {bill.customerPhone}</div>
            )}
            {!bill.synced && <div>Status: OFFLINE QUEUED</div>}
            {bill.status === 'Voided' && (
              <div className="receipt-void">** VOIDED: {bill.voidReason} **</div>
            )}
            {bill.isNcv && (
              <div className="receipt-void" style={{ color: '#b45309', borderColor: '#f59e0b' }}>
                ** NCV — NO COST VALUE ({bill.ncvReason || 'Complimentary'}) **
                {bill.ncvStaffNames && bill.ncvStaffNames.length > 0 && (
                  <div style={{ fontSize: 11, marginTop: 2 }}>
                    Staff: {bill.ncvStaffNames.join(', ')}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="receipt-divider" />

          <table className="receipt-table">
            <thead>
              <tr>
                <th align="left">#</th>
                <th align="left">Item</th>
                <th align="left">Qty</th>
                <th align="right">Amt</th>
              </tr>
            </thead>
            <tbody>
              {bill.items.map((item, idx) => (
                <React.Fragment key={idx}>
                  <tr>
                    <td>{idx + 1}</td>
                    <td>{item.name}</td>
                    <td align="left">{item.qty}</td>
                    <td align="right">{item.lineTotal.toFixed(2)}</td>
                  </tr>
                  {item.modifiers.map((m) => (
                    <tr key={m.id} className="receipt-mod-row">
                      <td></td>
                      <td colSpan={2}>+ {m.name}</td>
                      <td align="right">
                        {(m.price * item.qty).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                  {(item.itemDiscountAmount ?? 0) > 0 && (
                    <tr className="receipt-mod-row">
                      <td></td>
                      <td colSpan={2}>Disc ({item.itemDiscountLabel || 'Item Offer'})</td>
                      <td align="right">
                        -{(item.itemDiscountAmount ?? 0).toFixed(2)}
                      </td>
                    </tr>
                  )}
                  {item.note && (
                    <tr className="receipt-mod-row">
                      <td></td>
                      <td colSpan={3}>Note: {item.note}</td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>

          <div className="receipt-divider" />

          <div className="receipt-totals">
            <div>
              <span>
                Items: {bill.items.length} (Qty:{' '}
                {bill.items.reduce((s, i) => s + i.qty, 0)})
              </span>
              <span>Subtotal {bill.subtotal.toFixed(2)}</span>
            </div>
            {bill.discountAmount > 0 && (
              <>
                <div>
                  <span>Bill Discount ({bill.discountPct}%)</span>
                  <span>-{bill.discountAmount.toFixed(2)}</span>
                </div>
                <div style={{ fontSize: 10, opacity: 0.8 }}>
                  <span>
                    Applied on: {bill.items.map((i) => `${i.name} (-₹${((i.lineTotal * bill.discountPct) / 100).toFixed(2)})`).join(', ')}
                  </span>
                </div>
              </>
            )}
            {(bill.pointsRedeemed ?? 0) > 0 && (
              <div>
                <span>Points Redeemed</span>
                <span>-{(bill.pointsRedeemed ?? 0).toFixed(2)}</span>
              </div>
            )}
            {!bill.isNcv && gstSlabs.map((slab) => (
              <React.Fragment key={slab.halfRate}>
                <div>
                  <span>CGST @ {slab.halfRate}% (on ₹{slab.taxable.toFixed(2)})</span>
                  <span>{slab.cgst.toFixed(2)}</span>
                </div>
                <div>
                  <span>SGST @ {slab.halfRate}% (on ₹{slab.taxable.toFixed(2)})</span>
                  <span>{slab.sgst.toFixed(2)}</span>
                </div>
              </React.Fragment>
            ))}
            <div className="receipt-grand">
              <span>GRAND TOTAL</span>
              <span>{formatCurrency(bill.grandTotal)}</span>
            </div>
          </div>

          <div className="receipt-divider" />

          <div className="receipt-payments">
            {bill.payments.map((p, i) => (
              <div key={i}>
                <span>
                  {p.mode === 'NCV'
                    ? `NCV (${p.reference || 'No Cost Value'})`
                    : `Paid (${p.mode})`}
                </span>
                <span>{formatCurrency(p.amount)}</span>
              </div>
            ))}
          </div>

          <div className="receipt-divider" />
          <div className="receipt-center">
            {(bill.pointsEarned ?? 0) > 0 && (
              <div>Loyalty Points Earned: +{bill.pointsEarned} pts</div>
            )}
            <div>Thank you! Visit Food on Wheels again!</div>
            <div>Electronically generated bill. Stamp not required.</div>
            <div>Recipe stock auto-deducted (FEFO)</div>
          </div>
            </>
          )}
        </div>

        <div className="modal-actions no-print">
          <button className="btn btn-primary" onClick={handlePrint}>
            <Printer size={16} /> Print 80mm Receipt
          </button>
          {kotEnabled && (
            <button
              className="btn btn-secondary"
              onClick={handlePrintKot}
              style={{ borderColor: '#f59e0b', color: '#b45309', fontWeight: 700 }}
            >
              <Printer size={16} /> Print KOT
            </button>
          )}
          <button
            className={`btn ${whatsappSent ? 'btn-success' : 'btn-secondary'}`}
            onClick={handleSendWhatsApp}
          >
            {whatsappSent ? <Check size={16} /> : <MessageSquare size={16} />}
            {whatsappSent
              ? `Sent to ${bill.customerPhone || 'Customer'}`
              : 'Send WhatsApp / SMS'}
          </button>
          <button className="btn btn-ghost" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
