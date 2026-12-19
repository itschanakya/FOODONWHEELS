import React, { useMemo, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  FileText,
  Landmark,
  Receipt,
  Wallet,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import { formatCurrency } from '../utils/inventory';

interface AccountsScreenProps {
  onShowToast: (msg: string) => void;
}

type AccountsSubTab = 'overview' | 'gst';

function downloadTextFile(filename: string, content: string, mime = 'text/csv;charset=utf-8;') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function csvCell(val: string | number | undefined): string {
  const str = String(val ?? '');
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const AccountsScreen: React.FC<AccountsScreenProps> = ({ onShowToast }) => {
  const { bills, expenses, shift, appSettings, locations, role, clearPastBilling } = usePos();
  const cashDeposits = shift.deposits || [];
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [subTab, setSubTab] = useState<AccountsSubTab>('overview');

  const today = new Date().toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 7)}-01`;
  const [fromDate, setFromDate] = useState<string>(monthStart);
  const [toDate, setToDate] = useState<string>(today);

  const setPresetRange = (preset: 'today' | 'month' | 'lastMonth' | 'all') => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    if (preset === 'today') {
      setFromDate(today);
      setToDate(today);
    } else if (preset === 'month') {
      setFromDate(`${today.slice(0, 7)}-01`);
      setToDate(today);
    } else if (preset === 'lastMonth') {
      const start = new Date(y, m - 1, 1);
      const end = new Date(y, m, 0);
      setFromDate(start.toISOString().slice(0, 10));
      setToDate(end.toISOString().slice(0, 10));
    } else {
      setFromDate('');
      setToDate('');
    }
  };

  const inRange = (iso: string) => {
    const d = iso.slice(0, 10);
    if (fromDate && d < fromDate) return false;
    if (toDate && d > toDate) return false;
    return true;
  };

  const validBills = useMemo(
    () => bills.filter((b) => b.status === 'Paid' && inRange(b.createdAt)),
    [bills, fromDate, toDate]
  );

  const filteredExpenses = useMemo(
    () => expenses.filter((e) => inRange(e.timestamp)),
    [expenses, fromDate, toDate]
  );

  const filteredDeposits = useMemo(
    () => cashDeposits.filter((d) => inRange(d.timestamp)),
    [cashDeposits, fromDate, toDate]
  );

  const totals = useMemo(() => {
    let grossSales = 0;
    let taxableValue = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    const modeMap: Record<string, number> = {};

    for (const b of validBills) {
      grossSales += b.grandTotal;
      taxableValue += b.subtotal - b.discountAmount;
      cgstTotal += b.cgstAmount;
      sgstTotal += b.sgstAmount;
      for (const p of b.payments) {
        modeMap[p.mode] = (modeMap[p.mode] || 0) + p.amount;
      }
    }

    const expenseTotal = filteredExpenses.reduce((s, e) => s + e.amount, 0);
    const depositTotal = filteredDeposits.reduce((s, d) => s + d.amount, 0);

    return {
      grossSales,
      taxableValue,
      cgstTotal,
      sgstTotal,
      totalGst: cgstTotal + sgstTotal,
      expenseTotal,
      depositTotal,
      netRevenue: grossSales - expenseTotal,
      modeMap,
    };
  }, [validBills, filteredExpenses, filteredDeposits]);

  // GST Rate-wise & HSN-wise aggregation for GSTR-1 filing
  const gstBreakdown = useMemo(() => {
    const rateMap = new Map<
      number,
      { rate: number; taxable: number; cgst: number; sgst: number; totalTax: number; invoiceTotal: number }
    >();
    const hsnMap = new Map<
      string,
      {
        hsnCode: string;
        descriptions: Set<string>;
        qty: number;
        rate: number;
        taxable: number;
        cgst: number;
        sgst: number;
        totalTax: number;
        totalValue: number;
      }
    >();

    for (const b of validBills) {
      const factor = b.subtotal > 0 ? (b.subtotal - b.discountAmount) / b.subtotal : 1;
      for (const it of b.items) {
        const taxable = Number((it.lineTotal * factor).toFixed(2));
        const tax = Number(((taxable * it.gstRate) / 100).toFixed(2));
        const cgst = Number((tax / 2).toFixed(2));
        const sgst = Number((tax - cgst).toFixed(2));
        const totalValue = Number((taxable + tax).toFixed(2));

        // Rate-wise
        const rEntry = rateMap.get(it.gstRate) || {
          rate: it.gstRate,
          taxable: 0,
          cgst: 0,
          sgst: 0,
          totalTax: 0,
          invoiceTotal: 0,
        };
        rEntry.taxable += taxable;
        rEntry.cgst += cgst;
        rEntry.sgst += sgst;
        rEntry.totalTax += tax;
        rEntry.invoiceTotal += totalValue;
        rateMap.set(it.gstRate, rEntry);

        // HSN-wise (GSTR-1 Table 12)
        const hsnKey = `${it.hsnCode || '21069099'}__${it.gstRate}`;
        const hEntry = hsnMap.get(hsnKey) || {
          hsnCode: it.hsnCode || '21069099',
          descriptions: new Set<string>(),
          qty: 0,
          rate: it.gstRate,
          taxable: 0,
          cgst: 0,
          sgst: 0,
          totalTax: 0,
          totalValue: 0,
        };
        hEntry.descriptions.add(it.name);
        hEntry.qty += it.qty;
        hEntry.taxable += taxable;
        hEntry.cgst += cgst;
        hEntry.sgst += sgst;
        hEntry.totalTax += tax;
        hEntry.totalValue += totalValue;
        hsnMap.set(hsnKey, hEntry);
      }
    }

    return {
      byRate: Array.from(rateMap.values()).sort((a, b) => a.rate - b.rate),
      byHsn: Array.from(hsnMap.values()).sort((a, b) => a.hsnCode.localeCompare(b.hsnCode)),
    };
  }, [validBills]);

  const handleExportGstr1Json = () => {
    const periodDate = toDate || today;
    const fp = `${periodDate.slice(5, 7)}${periodDate.slice(0, 4)}`; // MMYYYY
    const payload = {
      gstin: appSettings.gstin,
      legalName: appSettings.cartName,
      address: appSettings.address,
      fp,
      fromDate: fromDate || 'ALL',
      toDate: toDate || 'ALL',
      generatedAt: new Date().toISOString(),
      b2cs: gstBreakdown.byRate.map((r) => ({
        sply_ty: 'INTRA',
        rt: r.rate,
        txval: Number(r.taxable.toFixed(2)),
        camt: Number(r.cgst.toFixed(2)),
        samt: Number(r.sgst.toFixed(2)),
        csamt: 0,
      })),
      hsn: {
        data: gstBreakdown.byHsn.map((h, idx) => ({
          num: idx + 1,
          hsn_sc: h.hsnCode,
          desc: Array.from(h.descriptions).slice(0, 4).join(', '),
          uqc: 'NOS',
          qty: h.qty,
          rt: h.rate,
          txval: Number(h.taxable.toFixed(2)),
          camt: Number(h.cgst.toFixed(2)),
          samt: Number(h.sgst.toFixed(2)),
          csamt: 0,
          val: Number(h.totalValue.toFixed(2)),
        })),
      },
      invoices: validBills.map((b) => ({
        billNo: b.billNo,
        date: b.createdAt.slice(0, 10),
        taxable: Number((b.subtotal - b.discountAmount).toFixed(2)),
        cgst: b.cgstAmount,
        sgst: b.sgstAmount,
        grandTotal: b.grandTotal,
      })),
    };
    downloadTextFile(
      `GSTR1-${appSettings.gstin || 'POS'}-${fp}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8;'
    );
    onShowToast('Exported GSTR-1 JSON for GST filing');
  };

  const handleExportHsnCsv = () => {
    const header = [
      'HSN Code',
      'Description',
      'UQC',
      'Total Qty',
      'GST Rate (%)',
      'Taxable Value',
      'CGST',
      'SGST',
      'Total Tax',
      'Total Value',
    ].join(',');
    const rows = gstBreakdown.byHsn.map((h) =>
      [
        csvCell(h.hsnCode),
        csvCell(Array.from(h.descriptions).join(' / ')),
        'NOS',
        h.qty,
        h.rate,
        h.taxable.toFixed(2),
        h.cgst.toFixed(2),
        h.sgst.toFixed(2),
        h.totalTax.toFixed(2),
        h.totalValue.toFixed(2),
      ].join(',')
    );
    downloadTextFile(
      `GST-HSN-Summary-${fromDate || 'all'}-to-${toDate || 'all'}.csv`,
      [header, ...rows].join('\n')
    );
    onShowToast('Downloaded HSN Summary CSV');
  };

  const handleExportInvoiceGstCsv = () => {
    const header = [
      'Bill No',
      'Date',
      'Counter',
      'Customer',
      'Customer Phone',
      'Taxable Value',
      'CGST',
      'SGST',
      'Total GST',
      'Grand Total',
      'Payment Modes',
    ].join(',');
    const rows = validBills.map((b) => {
      const counterName =
        locations.find((l) => l.id === b.counterId)?.name || b.counterId || 'Counter A';
      const taxable = b.subtotal - b.discountAmount;
      return [
        csvCell(b.billNo),
        csvCell(b.createdAt.slice(0, 10)),
        csvCell(counterName),
        csvCell(b.customerName || 'Walk-in'),
        csvCell(b.customerPhone || ''),
        taxable.toFixed(2),
        b.cgstAmount.toFixed(2),
        b.sgstAmount.toFixed(2),
        (b.cgstAmount + b.sgstAmount).toFixed(2),
        b.grandTotal.toFixed(2),
        csvCell(b.payments.map((p) => `${p.mode}:${p.amount}`).join(' | ')),
      ].join(',');
    });
    downloadTextFile(
      `GST-Invoice-Register-${fromDate || 'all'}-to-${toDate || 'all'}.csv`,
      [header, ...rows].join('\n')
    );
    onShowToast('Downloaded Invoice-wise GST Register CSV');
  };

  const handleExportAccountsCsv = () => {
    const header = ['Type', 'Date', 'Title / Reference', 'Category / Mode', 'Amount', 'Actor'].join(',');
    const expRows = filteredExpenses.map((e) =>
      [
        'Expense',
        e.timestamp.slice(0, 10),
        csvCell(e.title),
        csvCell(e.paidBy),
        (-e.amount).toFixed(2),
        csvCell(e.actorRole),
      ].join(',')
    );
    const depRows = filteredDeposits.map((d) =>
      [
        d.type === 'Received' ? 'Cash Received' : 'Cash Deposit',
        d.timestamp.slice(0, 10),
        csvCell(`${d.source || 'Counter'} -> ${d.to}`),
        csvCell(d.status),
        d.amount.toFixed(2),
        csvCell(d.actorRole),
      ].join(',')
    );
    downloadTextFile(
      `Accounts-Ledger-${fromDate || 'all'}-to-${toDate || 'all'}.csv`,
      [header, ...expRows, ...depRows].join('\n')
    );
    onShowToast('Downloaded Accounts Ledger CSV');
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h2>Admin Accounts &amp; GST Filing</h2>
          <p className="muted">
            Financial overview, expense &amp; cashflow ledger, and GSTR-1 / HSN exports for GST filing.
          </p>
        </div>
        <div className="row-actions" style={{ flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn ${subTab === 'overview' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setSubTab('overview')}
          >
            <Wallet size={16} /> Accounts Overview
          </button>
          <button
            type="button"
            className={`btn ${subTab === 'gst' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setSubTab('gst')}
          >
            <Landmark size={16} /> GST (Filing &amp; GSTR-1)
          </button>
          {role === 'Admin' && (
            confirmClear ? (
              <div className="row-actions">
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={clearing}
                  onClick={async () => {
                    setClearing(true);
                    const res = await clearPastBilling();
                    setClearing(false);
                    setConfirmClear(false);
                    if (res.ok) {
                      onShowToast('All past billing cleared! Fresh billing starts from INV-1001.');
                    } else {
                      onShowToast(res.error || 'Failed to clear past billing');
                    }
                  }}
                >
                  {clearing ? 'Clearing...' : 'Confirm Clear All Billing'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setConfirmClear(false)}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => setConfirmClear(true)}
                title="Clears all trial Bills, Online Orders & Held Bills while keeping Stock, Recipes & Menu intact"
              >
                Clear All Past Billing
              </button>
            )
          )}
        </div>
      </div>

      {/* Period Filter Bar */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div className="row-actions" style={{ flexWrap: 'wrap' }}>
            <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>From</span>
              <input
                type="date"
                className="input"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                style={{ width: 150 }}
              />
            </label>
            <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>To</span>
              <input
                type="date"
                className="input"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                style={{ width: 150 }}
              />
            </label>
          </div>
          <div className="row-actions" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPresetRange('today')}>
              Today
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPresetRange('month')}>
              This Month
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPresetRange('lastMonth')}>
              Last Month
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPresetRange('all')}>
              All Time
            </button>
          </div>
        </div>

        {/* Colorful 01–31 Date-Wise Strip with Sat & Sun */}
        {(() => {
          const baseYm = (fromDate || today).slice(0, 7);
          const [yrStr, moStr] = baseYm.split('-');
          const yr = Number(yrStr) || new Date().getFullYear();
          const mo = Number(moStr) || new Date().getMonth() + 1;
          const daysInMonth = new Date(yr, mo, 0).getDate();
          const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
          const billDays = new Set(
            bills.filter((b) => b.status !== 'Voided').map((b) => b.createdAt.slice(0, 10))
          );

          return (
            <div style={{ overflowX: 'auto', marginTop: 12, paddingTop: 10, borderTop: '1px dashed var(--border)' }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${daysInMonth}, minmax(34px, 1fr))`,
                  gap: 5,
                  width: '100%',
                }}
              >
                {Array.from({ length: daysInMonth }, (_, i) => {
                  const dayNum = i + 1;
                  const dd = String(dayNum).padStart(2, '0');
                  const dateStr = `${baseYm}-${dd}`;
                  const dow = new Date(yr, mo - 1, dayNum).getDay();
                  const dayLabel = weekdays[dow];
                  const isSat = dow === 6;
                  const isSun = dow === 0;
                  const isSelected = fromDate === dateStr && toDate === dateStr;
                  const hasSales = billDays.has(dateStr);

                  const bg = isSelected
                    ? isSun
                      ? 'linear-gradient(135deg, #f43f5e, #e11d48)'
                      : isSat
                        ? 'linear-gradient(135deg, #3b82f6, #1d4ed8)'
                        : 'linear-gradient(135deg, #10b981, #047857)'
                    : isSun
                      ? 'linear-gradient(180deg, #fff1f2, #ffe4e6)'
                      : isSat
                        ? 'linear-gradient(180deg, #eff6ff, #dbeafe)'
                        : hasSales
                          ? 'linear-gradient(180deg, #f0fdf4, #dcfce7)'
                          : 'linear-gradient(180deg, #ffffff, #f8fafc)';
                  const fg = isSelected
                    ? '#ffffff'
                    : isSun
                      ? '#be123c'
                      : isSat
                        ? '#1d4ed8'
                        : hasSales
                          ? '#15803d'
                          : '#334155';
                  const borderColor = isSelected
                    ? 'transparent'
                    : isSun
                      ? '#fda4af'
                      : isSat
                        ? '#93c5fd'
                        : hasSales
                          ? '#86efac'
                          : '#cbd5e1';

                  return (
                    <button
                      key={dateStr}
                      type="button"
                      onClick={() => {
                        setFromDate(dateStr);
                        setToDate(dateStr);
                      }}
                      title={`${dateStr} (${dayLabel})${hasSales ? ' • Has Sales' : ''}`}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '7px 2px',
                        borderRadius: 10,
                        border: `1.5px solid ${borderColor}`,
                        background: bg,
                        color: fg,
                        cursor: 'pointer',
                        lineHeight: 1.15,
                        fontWeight: 700,
                        boxShadow: isSelected
                          ? '0 4px 12px rgba(15, 23, 42, 0.22)'
                          : '0 1px 2px rgba(15, 23, 42, 0.04)',
                        transform: isSelected ? 'translateY(-1px)' : 'none',
                        transition: 'transform 120ms ease, box-shadow 120ms ease',
                        position: 'relative',
                        minWidth: 0,
                      }}
                    >
                      <span style={{ fontSize: 13 }}>{dd}</span>
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 800,
                          letterSpacing: '0.02em',
                          opacity: isSelected ? 0.95 : 0.85,
                        }}
                      >
                        {dayLabel}
                      </span>
                      {hasSales && !isSelected && (
                        <span
                          style={{
                            position: 'absolute',
                            top: 4,
                            right: 4,
                            width: 5,
                            height: 5,
                            borderRadius: '50%',
                            background: '#16a34a',
                          }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </div>

      {subTab === 'overview' ? (
        <>
          <div className="kpi-grid" style={{ marginBottom: 14 }}>
            <div className="card kpi-card">
              <div className="muted">Gross Sales ({validBills.length} bills)</div>
              <div className="kpi-value">{formatCurrency(totals.grossSales)}</div>
            </div>
            <div className="card kpi-card">
              <div className="muted">Taxable Value</div>
              <div className="kpi-value">{formatCurrency(totals.taxableValue)}</div>
            </div>
            <div className="card kpi-card">
              <div className="muted">Total GST Collected</div>
              <div className="kpi-value">{formatCurrency(totals.totalGst)}</div>
            </div>
            <div className="card kpi-card">
              <div className="muted">Expenses ({filteredExpenses.length})</div>
              <div className="kpi-value" style={{ color: '#dc2626' }}>
                {formatCurrency(totals.expenseTotal)}
              </div>
            </div>
            <div className="card kpi-card">
              <div className="muted">Net Revenue (Sales − Exp)</div>
              <div className="kpi-value text-green">{formatCurrency(totals.netRevenue)}</div>
            </div>
          </div>

          <div className="grid-2-uneven" style={{ marginBottom: 14 }}>
            <div className="card" style={{ padding: 16 }}>
              <div className="page-header" style={{ marginBottom: 10 }}>
                <h3 style={{ margin: 0 }}>Payment Mode Collection</h3>
              </div>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Payment Mode</th>
                    <th align="right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.keys(totals.modeMap).length === 0 ? (
                    <tr>
                      <td colSpan={2} className="empty-state">
                        No paid bills in selected period.
                      </td>
                    </tr>
                  ) : (
                    Object.entries(totals.modeMap).map(([mode, amt]) => (
                      <tr key={mode}>
                        <td><strong>{mode}</strong></td>
                        <td align="right">{formatCurrency(amt)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="card" style={{ padding: 16 }}>
              <div className="page-header" style={{ marginBottom: 10 }}>
                <h3 style={{ margin: 0 }}>Expenses &amp; Cash Deposits</h3>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleExportAccountsCsv}
                >
                  <Download size={14} /> Export Ledger CSV
                </button>
              </div>
              <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
                Total Cash Deposits / Transfers: <strong>{formatCurrency(totals.depositTotal)}</strong>
              </div>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Title</th>
                    <th>Paid By</th>
                    <th align="right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredExpenses.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="empty-state">
                        No expenses recorded in selected period.
                      </td>
                    </tr>
                  ) : (
                    filteredExpenses.slice(0, 12).map((e) => (
                      <tr key={e.id}>
                        <td>{e.timestamp.slice(0, 10)}</td>
                        <td><strong>{e.title}</strong></td>
                        <td>{e.paidBy}</td>
                        <td align="right" style={{ color: '#dc2626' }}>
                          {formatCurrency(e.amount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* GST Sub-Menu: Filing Details & Upload Exports */}
          <div className="card" style={{ padding: 16, marginBottom: 14 }}>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <div>
                <div style={{ fontSize: 15, fontWeight: 700 }}>
                  {appSettings.cartName} — GSTIN:{' '}
                  <span style={{ color: '#0284c7' }}>
                    {appSettings.gstin || 'Not Configured (Set in Settings)'}
                  </span>
                </div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  {appSettings.address} • Period: {fromDate || 'Start'} to {toDate || 'Today'} ({validBills.length} Paid Invoices)
                </div>
              </div>
              <div className="row-actions" style={{ flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleExportGstr1Json}
                >
                  <FileText size={14} /> Export GSTR-1 JSON
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleExportHsnCsv}
                >
                  <FileSpreadsheet size={14} /> Export HSN Summary CSV
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleExportInvoiceGstCsv}
                >
                  <Receipt size={14} /> Export Invoice Register CSV
                </button>
              </div>
            </div>
          </div>

          <div className="kpi-grid" style={{ marginBottom: 14 }}>
            <div className="card kpi-card">
              <div className="muted">Total Taxable Value</div>
              <div className="kpi-value">{formatCurrency(totals.taxableValue)}</div>
            </div>
            <div className="card kpi-card">
              <div className="muted">CGST</div>
              <div className="kpi-value">{formatCurrency(totals.cgstTotal)}</div>
            </div>
            <div className="card kpi-card">
              <div className="muted">SGST</div>
              <div className="kpi-value">{formatCurrency(totals.sgstTotal)}</div>
            </div>
            <div className="card kpi-card">
              <div className="muted">Total GST Payable</div>
              <div className="kpi-value text-green">{formatCurrency(totals.totalGst)}</div>
            </div>
          </div>

          {/* Rate-wise Summary */}
          <div className="card table-card" style={{ marginBottom: 14 }}>
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
              <h3 style={{ margin: 0 }}>GST Rate-wise Summary (B2C)</h3>
            </div>
            <table className="data-table">
              <thead>
                <tr>
                  <th>GST Slab</th>
                  <th align="right">Taxable Value</th>
                  <th align="right">CGST</th>
                  <th align="right">SGST</th>
                  <th align="right">Total Tax</th>
                  <th align="right">Total Invoice Value</th>
                </tr>
              </thead>
              <tbody>
                {gstBreakdown.byRate.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="empty-state">
                      No taxable invoices in selected period.
                    </td>
                  </tr>
                ) : (
                  gstBreakdown.byRate.map((r) => (
                    <tr key={r.rate}>
                      <td><strong>{r.rate}% GST</strong></td>
                      <td align="right">{formatCurrency(r.taxable)}</td>
                      <td align="right">{formatCurrency(r.cgst)}</td>
                      <td align="right">{formatCurrency(r.sgst)}</td>
                      <td align="right"><strong>{formatCurrency(r.totalTax)}</strong></td>
                      <td align="right">{formatCurrency(r.invoiceTotal)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* HSN-wise Summary (GSTR-1 Table 12) */}
          <div className="card table-card" style={{ marginBottom: 14 }}>
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
              <h3 style={{ margin: 0 }}>HSN-wise Summary (GSTR-1 Table 12)</h3>
            </div>
            <table className="data-table">
              <thead>
                <tr>
                  <th>HSN Code</th>
                  <th>Items Description</th>
                  <th align="right">Qty</th>
                  <th align="right">Rate %</th>
                  <th align="right">Taxable</th>
                  <th align="right">CGST</th>
                  <th align="right">SGST</th>
                  <th align="right">Total Value</th>
                </tr>
              </thead>
              <tbody>
                {gstBreakdown.byHsn.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="empty-state">
                      No HSN line items in selected period.
                    </td>
                  </tr>
                ) : (
                  gstBreakdown.byHsn.map((h) => (
                    <tr key={`${h.hsnCode}-${h.rate}`}>
                      <td><strong>{h.hsnCode}</strong></td>
                      <td className="muted" style={{ maxWidth: 280 }}>
                        {Array.from(h.descriptions).join(', ')}
                      </td>
                      <td align="right">{h.qty}</td>
                      <td align="right">{h.rate}%</td>
                      <td align="right">{formatCurrency(h.taxable)}</td>
                      <td align="right">{formatCurrency(h.cgst)}</td>
                      <td align="right">{formatCurrency(h.sgst)}</td>
                      <td align="right"><strong>{formatCurrency(h.totalValue)}</strong></td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Invoice-wise GST Register */}
          <div className="card table-card">
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
              <h3 style={{ margin: 0 }}>Invoice-wise GST Register</h3>
            </div>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Bill No</th>
                  <th>Date</th>
                  <th>Customer</th>
                  <th align="right">Taxable</th>
                  <th align="right">CGST</th>
                  <th align="right">SGST</th>
                  <th align="right">Grand Total</th>
                </tr>
              </thead>
              <tbody>
                {validBills.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="empty-state">
                      No invoices found for this period.
                    </td>
                  </tr>
                ) : (
                  validBills.map((b) => (
                    <tr key={b.id}>
                      <td><strong>{b.billNo}</strong></td>
                      <td>{b.createdAt.slice(0, 10)}</td>
                      <td>{b.customerName || 'Walk-in'}</td>
                      <td align="right">{formatCurrency(b.subtotal - b.discountAmount)}</td>
                      <td align="right">{formatCurrency(b.cgstAmount)}</td>
                      <td align="right">{formatCurrency(b.sgstAmount)}</td>
                      <td align="right"><strong>{formatCurrency(b.grandTotal)}</strong></td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
