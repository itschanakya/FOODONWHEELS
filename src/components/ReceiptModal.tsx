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

  const handlePrint = () => {
    window.print();
  };

  const handleSendWhatsApp = () => {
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
          <h3>80mm Thermal Receipt — {bill.billNo}</h3>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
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
          <div className="receipt-center">
            <div className="receipt-title">{appSettings.cartName}</div>
            <div>{appSettings.address}</div>
            <div>
              GSTIN: {appSettings.gstin} • FSSAI: {appSettings.fssai}
            </div>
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
            {gstSlabs.map((slab) => (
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
                <span>Paid ({p.mode})</span>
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
        </div>

        <div className="modal-actions no-print">
          <button className="btn btn-primary" onClick={handlePrint}>
            <Printer size={16} /> Print 80mm Receipt
          </button>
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
