import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  Globe,
  ImagePlus,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldAlert,
  Store,
  X,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import type { Bill, ExpenseEntry, PaymentMode } from '../types';
import { formatCurrency, formatDate, formatDateTime } from '../utils/inventory';
import { ReceiptModal } from './ReceiptModal';

interface BillsScreenProps {
  onShowToast: (msg: string) => void;
}

type PeriodFilter = 'day' | 'week' | 'month' | 'year' | 'all';
type ChannelFilter = 'All' | 'Offline' | 'Online';

const ONLINE_MODES: PaymentMode[] = ['Website', 'Swiggy', 'Zomato'];

export const BillsScreen: React.FC<BillsScreenProps> = ({ onShowToast }) => {
  const {
    role,
    activeCounterId,
    bills,
    locations,
    expenses,
    addExpense,
    shift,
    closeShift,
    reopenShift,
    addCashDeposit,
    approveCashDeposit,
    menuItems,
    ingredients,
    voidBill,
    verifyManagerPin,
  } = usePos();
  const isCounterRole = role === 'Counter';
  const isManager = role === 'Manager' || role === 'Admin';

  const [counterSlicer, setCounterSlicer] = useState<string>('All');
  const [period, setPeriod] = useState<PeriodFilter>('day');
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>('All');
  const [modeFilter, setModeFilter] = useState<'All' | PaymentMode>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Paid' | 'Voided'>('All');
  const [search, setSearch] = useState('');
  const [expandedBillId, setExpandedBillId] = useState<string | null>(null);

  const [reprintBill, setReprintBill] = useState<Bill | null>(null);
  const [voidTarget, setVoidTarget] = useState<Bill | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  // Local Expenses & Cash Drawer state
  const [countedCashInput, setCountedCashInput] = useState(
    String(shift.countedCash ?? '')
  );
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expBillNo, setExpBillNo] = useState('');
  const [expPaidBy, setExpPaidBy] = useState<ExpenseEntry['paidBy']>('Cash Drawer');
  const [expBillImage, setExpBillImage] = useState('');
  const [previewBillImg, setPreviewBillImg] = useState<string | null>(null);

  // Cash Deposit to Manager / Bank state
  const [depositTo, setDepositTo] = useState<'Manager' | 'Bank'>('Manager');
  const [depositAmount, setDepositAmount] = useState('');
  const [depositNote, setDepositNote] = useState('');
  const [nextOpeningCash, setNextOpeningCash] = useState(
    String(shift.countedCash ?? 2000)
  );

  const isOnlineBill = (b: Bill) =>
    b.payments.some((p) => ONLINE_MODES.includes(p.mode));

  const filteredBills = useMemo(() => {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(startOfDay);
    startOfWeek.setDate(startOfDay.getDate() - startOfDay.getDay());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfYear = new Date(now.getFullYear(), 0, 1);

    return bills.filter((b) => {
      const bCounter = b.counterId || 'counter-a';
      if (isCounterRole && bCounter !== activeCounterId) {
        return false;
      }
      if (!isCounterRole && counterSlicer !== 'All' && bCounter !== counterSlicer) {
        return false;
      }
      const dt = new Date(b.createdAt);
      if (period === 'day' && dt < startOfDay) return false;
      if (period === 'week' && dt < startOfWeek) return false;
      if (period === 'month' && dt < startOfMonth) return false;
      if (period === 'year' && dt < startOfYear) return false;

      const online = isOnlineBill(b);
      if (channelFilter === 'Online' && !online) return false;
      if (channelFilter === 'Offline' && online) return false;

      if (
        modeFilter !== 'All' &&
        !b.payments.some((p) => p.mode === modeFilter)
      ) {
        return false;
      }

      if (statusFilter !== 'All' && b.status !== statusFilter) return false;

      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hitBill = b.billNo.toLowerCase().includes(q);
        const hitPhone = (b.customerPhone || '').toLowerCase().includes(q);
        const hitName = (b.customerName || '').toLowerCase().includes(q);
        if (!hitBill && !hitPhone && !hitName) return false;
      }

      return true;
    });
  }, [bills, counterSlicer, period, channelFilter, modeFilter, statusFilter, search]);

  const stats = useMemo(() => {
    const paid = filteredBills.filter((b) => b.status === 'Paid');
    const voidedCount = filteredBills.length - paid.length;
    const totalSales = paid.reduce((s, b) => s + b.grandTotal, 0);
    const avgBill = paid.length > 0 ? totalSales / paid.length : 0;

    let offlineSales = 0;
    let offlineCount = 0;
    let onlineSales = 0;
    let onlineCount = 0;

    const byMode: Record<PaymentMode, number> = {
      Cash: 0,
      UPI: 0,
      Card: 0,
      Website: 0,
      Swiggy: 0,
      Zomato: 0,
    };

    const itemQtyMap = new Map<string, number>();

    for (const b of paid) {
      if (isOnlineBill(b)) {
        onlineSales += b.grandTotal;
        onlineCount += 1;
      } else {
        offlineSales += b.grandTotal;
        offlineCount += 1;
      }
      for (const p of b.payments) {
        byMode[p.mode] = (byMode[p.mode] || 0) + p.amount;
      }
      for (const it of b.items) {
        itemQtyMap.set(it.name, (itemQtyMap.get(it.name) ?? 0) + it.qty);
      }
    }

    const topItems = Array.from(itemQtyMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    return {
      paidCount: paid.length,
      voidedCount,
      totalSales,
      avgBill,
      offlineSales,
      offlineCount,
      onlineSales,
      onlineCount,
      byMode,
      topItems,
    };
  }, [filteredBills]);

  const filteredExpenses = useMemo(() => {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(startOfDay);
    startOfWeek.setDate(startOfDay.getDate() - startOfDay.getDay());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfYear = new Date(now.getFullYear(), 0, 1);

    return expenses.filter((e) => {
      const eCounter = e.counterId || 'counter-a';
      if (isCounterRole && eCounter !== activeCounterId) return false;
      if (!isCounterRole && counterSlicer !== 'All' && eCounter !== counterSlicer) return false;
      const dt = new Date(e.timestamp);
      if (period === 'day' && dt < startOfDay) return false;
      if (period === 'week' && dt < startOfWeek) return false;
      if (period === 'month' && dt < startOfMonth) return false;
      if (period === 'year' && dt < startOfYear) return false;
      return true;
    });
  }, [expenses, isCounterRole, activeCounterId, counterSlicer, period]);

  const totalExpenses = filteredExpenses.reduce((s, e) => s + e.amount, 0);

  const totalGst = useMemo(
    () =>
      filteredBills
        .filter((b) => b.status === 'Paid')
        .reduce((s, b) => s + b.cgstAmount + b.sgstAmount, 0),
    [filteredBills]
  );

  const totalCogs = useMemo(() => {
    let cogs = 0;
    for (const b of filteredBills) {
      if (b.status !== 'Paid') continue;
      for (const it of b.items) {
        const mi = menuItems.find((m) => m.id === it.menuItemId);
        if (!mi) continue;
        for (const r of mi.recipe) {
          const ing = ingredients.find((i) => i.id === r.ingredientId);
          if (ing) cogs += r.qty * it.qty * ing.costPerUnit;
        }
      }
    }
    return cogs;
  }, [filteredBills, menuItems, ingredients]);

  const shiftOpenedMs = shift.openedAt ? new Date(shift.openedAt).getTime() : 0;

  const shiftCashSales = useMemo(() => {
    let total = 0;
    for (const b of bills) {
      if (b.status !== 'Paid') continue;
      const bCounter = b.counterId || 'counter-a';
      if (isCounterRole && bCounter !== activeCounterId) continue;
      if (!isCounterRole && counterSlicer !== 'All' && bCounter !== counterSlicer) continue;
      if (new Date(b.createdAt).getTime() < shiftOpenedMs) continue;
      for (const p of b.payments) {
        if (p.mode === 'Cash') total += p.amount;
      }
    }
    return total;
  }, [bills, isCounterRole, activeCounterId, counterSlicer, shiftOpenedMs]);

  const shiftDrawerExpenses = useMemo(() => {
    return expenses
      .filter((e) => {
        if (e.paidBy !== 'Cash Drawer') return false;
        const eCounter = e.counterId || 'counter-a';
        if (isCounterRole && eCounter !== activeCounterId) return false;
        if (!isCounterRole && counterSlicer !== 'All' && eCounter !== counterSlicer) return false;
        return new Date(e.timestamp).getTime() >= shiftOpenedMs;
      })
      .reduce((s, e) => s + e.amount, 0);
  }, [expenses, isCounterRole, activeCounterId, counterSlicer, shiftOpenedMs]);

  const allDeposits = useMemo(() => {
    const list = shift.deposits || [];
    if (isCounterRole) {
      return list.filter((d) => (d.counterId || 'counter-a') === activeCounterId);
    }
    if (counterSlicer !== 'All') {
      return list.filter((d) => (d.counterId || 'counter-a') === counterSlicer);
    }
    return list;
  }, [shift.deposits, isCounterRole, activeCounterId, counterSlicer]);

  const shiftDeposits = useMemo(
    () =>
      allDeposits.filter(
        (d) => new Date(d.timestamp).getTime() >= shiftOpenedMs
      ),
    [allDeposits, shiftOpenedMs]
  );

  const totalDeposits = shiftDeposits.reduce((s, d) => s + d.amount, 0);

  const netProfit = stats.totalSales - totalGst - totalCogs - totalExpenses;
  const expectedDrawerCash =
    shift.openingCash + shiftCashSales - shiftDrawerExpenses - totalDeposits;

  const handleAddDeposit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(depositAmount);
    if (!(amt > 0)) return;
    addCashDeposit({
      to: depositTo,
      amount: amt,
      note: depositNote.trim() || undefined,
    });
    onShowToast(`Cash ₹${amt} deposited to ${depositTo}`);
    setDepositAmount('');
    setDepositNote('');
  };

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(expAmount);
    if (!expTitle.trim() || !(amt > 0)) return;
    addExpense({
      counterId: activeCounterId,
      title: expTitle.trim(),
      amount: amt,
      purchaseBillNo: expBillNo.trim() || undefined,
      billImage: expBillImage || undefined,
      paidBy: expPaidBy,
    });
    onShowToast(`Expense logged: ${expTitle} ₹${amt} (${expPaidBy})`);
    setExpTitle('');
    setExpAmount('');
    setExpBillNo('');
    setExpBillImage('');
  };

  const handleExportCsv = () => {
    const headers = [
      'Bill No',
      'Date Time',
      'Customer Name',
      'Customer Mobile',
      'Channel',
      'Payment Modes',
      'Subtotal',
      'GST',
      'Grand Total',
      'Status',
    ];
    const rows = filteredBills.map((b) => [
      b.billNo,
      formatDateTime(b.createdAt),
      b.customerName || '',
      b.customerPhone || '',
      isOnlineBill(b) ? 'Online' : 'Offline Counter',
      b.payments.map((p) => `${p.mode}:${p.amount}`).join(' | '),
      b.subtotal.toFixed(2),
      (b.cgstAmount + b.sgstAmount).toFixed(2),
      b.grandTotal.toFixed(2),
      b.status,
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `food-on-wheels-orders-${period}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast(`Exported ${filteredBills.length} bill(s) to CSV`);
  };

  const handleConfirmVoid = () => {
    if (!voidTarget) return;
    if (!voidReason.trim()) {
      setError('Please enter a void reason.');
      return;
    }
    if (role === 'Counter' && !verifyManagerPin(pin)) {
      setError('Manager PIN required (demo: 1234).');
      return;
    }
    voidBill(voidTarget.id, voidReason.trim());
    onShowToast(`${voidTarget.billNo} voided & recipe stock restored.`);
    setVoidTarget(null);
    setVoidReason('');
    setPin('');
    setError('');
  };

  return (
    <div className="page-container full-width">
      <div className="sales-summary-layout">
        {/* Main Area: Header, KPIs & Sales Summary Table */}
        <div className="sales-summary-main">
          <div className="page-header">
            <div>
              <h2>Sales Summary</h2>
              <p className="muted">
                Sales Summary Table, Payment Modes, Local Expenses &amp; Cash Drawer.
              </p>
            </div>
            <div className="row-actions">
              <div className="period-tabs">
                {(
                  [
                    ['day', 'Today'],
                    ['week', 'Weekly'],
                    ['month', 'Monthly'],
                    ['year', 'Annually'],
                    ['all', 'All Time'],
                  ] as [PeriodFilter, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    className={`period-tab ${period === key ? 'active' : ''}`}
                    onClick={() => setPeriod(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button className="btn btn-secondary btn-sm" onClick={handleExportCsv}>
                <Download size={14} /> Export CSV
              </button>
            </div>
          </div>

          {/* Counter Slicer for Bills (Manager/Admin only) */}
          {isCounterRole ? (
            <div className="row-actions">
              <span className="pill pill-blue">
                Counter Bills:{' '}
                {locations.find((l) => l.id === activeCounterId)?.name || activeCounterId}
              </span>
            </div>
          ) : (
            <div className="category-pills">
              <button
                className={`cat-pill ${counterSlicer === 'All' ? 'active' : ''}`}
                onClick={() => setCounterSlicer('All')}
              >
                All Counters
              </button>
              {locations
                .filter((l) => l.type === 'Counter')
                .map((c) => {
                  const cPaid = bills.filter(
                    (b) => b.status === 'Paid' && (b.counterId || 'counter-a') === c.id
                  );
                  const cAmt = cPaid.reduce((s, b) => s + b.grandTotal, 0);
                  return (
                    <button
                      key={c.id}
                      className={`cat-pill ${counterSlicer === c.id ? 'active' : ''}`}
                      onClick={() => setCounterSlicer(c.id)}
                    >
                      {c.name} ({cPaid.length} • {formatCurrency(cAmt)})
                    </button>
                  );
                })}
            </div>
          )}

          {/* Dynamic KPI Cards */}
          <div className="kpi-grid">
            <div className="card kpi-card">
              <div className="muted">Sales ({stats.paidCount} bills)</div>
              <div className="kpi-value">{formatCurrency(stats.totalSales)}</div>
            </div>
            <div className="card kpi-card">
              <div className="muted">Daily Expenses (Cash + Self)</div>
              <div className="kpi-value text-red">
                {formatCurrency(totalExpenses)}
              </div>
            </div>
            <div className="card kpi-card">
              <div className="muted">Net Profit (Est.)</div>
              <div
                className={`kpi-value ${netProfit >= 0 ? 'text-green' : 'text-red'}`}
              >
                {formatCurrency(netProfit)}
              </div>
            </div>
            <div className="card kpi-card">
              <div className="muted">Avg Bill • Offline / Online</div>
              <div className="kpi-value" style={{ fontSize: 17 }}>
                {formatCurrency(stats.avgBill)}
              </div>
              <div className="muted" style={{ fontSize: 11.5 }}>
                Counter {formatCurrency(stats.offlineSales)} • Online{' '}
                {formatCurrency(stats.onlineSales)}
              </div>
            </div>
          </div>

          {/* Multi-Filter Search Toolbar + Payment Mode Split */}
          <div className="stock-toolbar" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div className="search-box" style={{ minWidth: 260, flex: '1 1 260px' }}>
              <Search size={15} />
              <input
                type="text"
                placeholder="Search Customer Mobile, Name, or Bill No..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="category-pills" style={{ flexWrap: 'wrap' }}>
              {(['Cash', 'UPI', 'Card', 'Website', 'Swiggy', 'Zomato'] as PaymentMode[]).map(
                (m) => (
                  <button
                    key={m}
                    className={`cat-pill ${modeFilter === m ? 'active' : ''}`}
                    onClick={() => setModeFilter(modeFilter === m ? 'All' : m)}
                    title={`Filter by ${m}`}
                  >
                    {m}: <strong>{formatCurrency(stats.byMode[m])}</strong>
                  </button>
                )
              )}
            </div>

            <div className="row-actions" style={{ flexWrap: 'wrap' }}>
              <div className="category-pills">
                {(['All', 'Offline', 'Online'] as ChannelFilter[]).map((ch) => (
                  <button
                    key={ch}
                    className={`cat-pill ${channelFilter === ch ? 'active' : ''}`}
                    onClick={() => setChannelFilter(ch)}
                  >
                    {ch === 'Offline'
                      ? 'Offline Counter'
                      : ch === 'Online'
                      ? 'Online Orders'
                      : 'All Channels'}
                  </button>
                ))}
              </div>

              <div className="category-pills">
                {(['All', 'Paid', 'Voided'] as const).map((st) => (
                  <button
                    key={st}
                    className={`cat-pill ${statusFilter === st ? 'active' : ''}`}
                    onClick={() => setStatusFilter(st)}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Main Sales Summary Table */}
          <div className="card table-card">
            <table className="data-table">
          <thead>
            <tr>
              <th>Bill No</th>
              <th>Date &amp; Time</th>
              <th>Customer</th>
              <th>Channel</th>
              <th>Items</th>
              <th>Payment</th>
              <th align="right">Total</th>
              <th>Status</th>
              <th align="right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredBills.length === 0 ? (
              <tr>
                <td colSpan={9} className="muted" style={{ textAlign: 'center', padding: 24 }}>
                  No bills match the selected filters.
                </td>
              </tr>
            ) : (
              filteredBills.map((b) => {
                const online = isOnlineBill(b);
                const isExpanded = expandedBillId === b.id;
                const totalQty = b.items.reduce((s, i) => s + i.qty, 0);

                return (
                  <React.Fragment key={b.id}>
                    <tr
                      className={`menu-table-row ${
                        b.status === 'Voided' ? 'row-muted' : ''
                      } ${isExpanded ? 'expanded' : ''}`}
                      onClick={() =>
                        setExpandedBillId(isExpanded ? null : b.id)
                      }
                    >
                      <td>
                        <strong>{b.billNo}</strong>
                        {!b.synced && (
                          <span className="pill pill-amber ml-xs">Offline</span>
                        )}
                      </td>
                      <td className="muted" style={{ whiteSpace: 'nowrap' }}>
                        {formatDate(b.createdAt)} •{' '}
                        {new Date(b.createdAt).toLocaleTimeString('en-IN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td>
                        {b.customerName || b.customerPhone ? (
                          <div>
                            <strong>{b.customerName || 'Guest'}</strong>
                            {b.customerPhone && (
                              <div className="muted">{b.customerPhone}</div>
                            )}
                          </div>
                        ) : (
                          <span className="muted">Walk-in</span>
                        )}
                      </td>
                      <td>
                        <span
                          className={`pill ${online ? 'pill-blue' : 'pill-slate'}`}
                        >
                          {online ? (
                            <Globe size={11} className="inline-icon" />
                          ) : (
                            <Store size={11} className="inline-icon" />
                          )}{' '}
                          {online ? 'Online' : 'Counter'}
                        </span>
                      </td>
                      <td>
                        <span className="recipe-expand-pill">
                          {isExpanded ? (
                            <ChevronDown size={14} />
                          ) : (
                            <ChevronRight size={14} />
                          )}
                          {b.items.length} item(s) • {totalQty} qty
                        </span>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {b.payments
                          .map((p) =>
                            p.reference &&
                            (p.reference === 'PhonePe' || p.reference === 'GPay')
                              ? p.reference
                              : p.mode
                          )
                          .join(' + ')}
                      </td>
                      <td align="right" style={{ whiteSpace: 'nowrap' }}>
                        <strong>{formatCurrency(b.grandTotal)}</strong>
                      </td>
                      <td>
                        <span
                          className={`pill ${
                            b.status === 'Paid' ? 'pill-green' : 'pill-red'
                          }`}
                        >
                          {b.status}
                        </span>
                      </td>
                      <td align="right" onClick={(e) => e.stopPropagation()}>
                        <div className="row-actions justify-end">
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => setReprintBill(b)}
                          >
                            <Printer size={14} /> Reprint
                          </button>
                          {b.status === 'Paid' && (
                            <button
                              className="btn btn-danger-outline btn-sm"
                              onClick={() => {
                                setVoidTarget(b);
                                setError('');
                              }}
                            >
                              <RotateCcw size={14} /> Void
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="recipe-expand-row">
                        <td colSpan={9}>
                          <div className="expanded-bom-wrap">
                            <div className="expanded-bom-title">
                              Items in {b.billNo} • Cashier: {b.cashierRole}
                              {b.voidReason ? ` • Voided: ${b.voidReason}` : ''}
                            </div>
                            <table className="data-table compact">
                              <thead>
                                <tr>
                                  <th>#</th>
                                  <th>Item</th>
                                  <th align="right">Qty</th>
                                  <th align="right">Unit Price</th>
                                  <th align="right">Line Total</th>
                                </tr>
                              </thead>
                              <tbody>
                                {b.items.map((it, idx) => (
                                  <tr key={idx}>
                                    <td>{idx + 1}</td>
                                    <td>
                                      <strong>{it.name}</strong>
                                      {it.modifiers.length > 0 && (
                                        <span className="muted ml-xs">
                                          (+{' '}
                                          {it.modifiers
                                            .map((m) => m.name)
                                            .join(', ')}
                                          )
                                        </span>
                                      )}
                                      {it.note && (
                                        <span className="text-amber ml-xs">
                                          [Note: {it.note}]
                                        </span>
                                      )}
                                    </td>
                                    <td align="right">{it.qty}</td>
                                    <td align="right">
                                      {formatCurrency(it.unitPrice)}
                                    </td>
                                    <td align="right">
                                      <strong>
                                        {formatCurrency(it.lineTotal)}
                                      </strong>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
        </div>

        {/* Left Sidebar: Local Expenses, Cash Drawer & Top Items */}
        <aside className="sales-summary-sidebar">
          <div className="card pad-md stack-md">
            <div className="row-actions" style={{ justifyContent: 'space-between' }}>
              <h3>Local Expenses ({filteredExpenses.length})</h3>
              {isManager && (
                <span className="pill pill-slate">Read-Only</span>
              )}
            </div>
            {!isManager && (
              <form onSubmit={handleAddExpense} className="stack-sm no-print">
                <input
                  className="input input-sm"
                  placeholder="Expense / Purchase Item"
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                  required
                />
                <div className="grid-2">
                  <input
                    type="number"
                    className="input input-sm"
                    placeholder="Amount (₹)"
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    required
                  />
                  <input
                    className="input input-sm"
                    placeholder="Bill No (opt)"
                    value={expBillNo}
                    onChange={(e) => setExpBillNo(e.target.value)}
                  />
                </div>
                <div className="row-actions">
                  <select
                    className="input input-sm"
                    value={expPaidBy}
                    onChange={(e) =>
                      setExpPaidBy(e.target.value as ExpenseEntry['paidBy'])
                    }
                  >
                    <option value="Cash Drawer">Cash Drawer</option>
                    <option value="Self Paid">Self Paid</option>
                  </select>
                  <label
                    className="btn btn-secondary btn-sm upload-btn"
                    title="Upload Purchase Bill Photo"
                  >
                    <ImagePlus size={14} /> {expBillImage ? '✓' : 'Photo'}
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      hidden
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === 'string') {
                            setExpBillImage(reader.result);
                          }
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                  </label>
                  <button type="submit" className="btn btn-primary btn-sm">
                    <Plus size={14} /> Add
                  </button>
                </div>
              </form>
            )}

            <div className="stack-sm">
              {filteredExpenses.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>
                  No local expenses recorded for this period.
                </p>
              ) : (
                filteredExpenses.map((ex) => (
                  <div key={ex.id} className="split-stat" style={{ alignItems: 'center' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{ex.title}</div>
                      <div className="muted" style={{ fontSize: 11.5 }}>
                        {ex.paidBy}
                        {ex.purchaseBillNo ? ` • ${ex.purchaseBillNo}` : ''}
                      </div>
                    </div>
                    <div className="row-actions" style={{ gap: 6 }}>
                      {ex.billImage && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setPreviewBillImg(ex.billImage!)}
                          title="View Bill Photo"
                        >
                          <Eye size={12} />
                        </button>
                      )}
                      <strong className="text-red">{formatCurrency(ex.amount)}</strong>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="card pad-md">
            <div className="row-actions" style={{ justifyContent: 'space-between' }}>
              <h3>Cash Drawer</h3>
              {isManager && <span className="pill pill-slate">Read-Only</span>}
            </div>
            <div className="stack-sm" style={{ marginTop: 10 }}>
              <div className="split-stat">
                <span>Opening Balance</span>
                <strong>{formatCurrency(shift.openingCash)}</strong>
              </div>
              <div className="split-stat">
                <span>+ Cash Sales (This Shift)</span>
                <strong>{formatCurrency(shiftCashSales)}</strong>
              </div>
              <div className="split-stat">
                <span>− Drawer Expenses (This Shift)</span>
                <strong className="text-red">-{formatCurrency(shiftDrawerExpenses)}</strong>
              </div>
              <div className="split-stat">
                <span>− Cash Deposit (Manager / Bank)</span>
                <strong className="text-red">-{formatCurrency(totalDeposits)}</strong>
              </div>
              <div className="split-stat">
                <span>Expected Closing</span>
                <strong>{formatCurrency(expectedDrawerCash)}</strong>
              </div>

              {shift.isOpen && !isManager && (
                <form onSubmit={handleAddDeposit} className="stack-sm no-print" style={{ borderTop: '1px dashed var(--border)', paddingTop: 10, marginTop: 4 }}>
                  <div className="muted" style={{ fontSize: 11.5, fontWeight: 700 }}>
                    Cash Deposit (To Manager / Bank)
                  </div>
                  <div className="grid-2">
                    <select
                      className="input input-sm"
                      value={depositTo}
                      onChange={(e) => setDepositTo(e.target.value as 'Manager' | 'Bank')}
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
                      required
                    />
                  </div>
                  <div className="row-actions">
                    <input
                      className="input input-sm"
                      placeholder="Ref / Note (optional)"
                      value={depositNote}
                      onChange={(e) => setDepositNote(e.target.value)}
                    />
                    <button type="submit" className="btn btn-secondary btn-sm">
                      <Plus size={14} /> Deposit
                    </button>
                  </div>
                </form>
              )}

              {allDeposits.length > 0 && (
                <div className="stack-sm" style={{ borderTop: '1px dashed var(--border)', paddingTop: 8 }}>
                  <div className="muted" style={{ fontSize: 11.5, fontWeight: 700 }}>
                    Cash Deposit History ({allDeposits.length})
                  </div>
                  <div className="stack-sm" style={{ maxHeight: 190, overflowY: 'auto' }}>
                    {allDeposits.map((d) => {
                      const depStatus = d.status || 'Approved';
                      const isPendingMgr = d.to === 'Manager' && depStatus === 'Pending';
                      return (
                        <div key={d.id} className="split-stat" style={{ fontSize: 12, alignItems: 'center', gap: 8 }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                              <span className={`pill ${d.to === 'Bank' ? 'pill-blue' : 'pill-amber'}`}>
                                To {d.to}
                              </span>
                              {d.to === 'Manager' && (
                                <span className={`pill ${isPendingMgr ? 'pill-amber' : 'pill-green'}`}>
                                  {depStatus}
                                </span>
                              )}
                              {d.note ? <span className="muted"> • {d.note}</span> : null}
                            </div>
                            <div className="muted" style={{ fontSize: 10.5, marginTop: 2 }}>
                              {formatDateTime(d.timestamp)}
                            </div>
                          </div>
                          <div className="row-actions" style={{ gap: 6, flexShrink: 0 }}>
                            <strong className="text-red">-{formatCurrency(d.amount)}</strong>
                            {isManager && isPendingMgr && (
                              <button
                                type="button"
                                className="btn btn-success btn-sm"
                                onClick={() => {
                                  approveCashDeposit(d.id);
                                  onShowToast(`Accepted ₹${d.amount} cash deposit from counter.`);
                                }}
                              >
                                Accept
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {shift.isOpen ? (
                !isManager && (
                  <div className="shift-close-row no-print">
                    <input
                      type="number"
                      className="input input-sm"
                      placeholder="Counted cash ₹"
                      value={countedCashInput}
                      onChange={(e) => setCountedCashInput(e.target.value)}
                    />
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        const val = parseFloat(countedCashInput) || 0;
                        closeShift(val);
                        onShowToast(`Shift closed with counted cash ₹${val}`);
                      }}
                    >
                      Close Shift
                    </button>
                  </div>
                )
              ) : (
                <div className="stack-sm">
                  <div className="split-stat">
                    <span>Counted Cash</span>
                    <strong>{formatCurrency(shift.countedCash ?? 0)}</strong>
                  </div>
                  <div className="split-stat">
                    <span>Mismatch</span>
                    <strong
                      className={
                        (shift.countedCash ?? 0) - expectedDrawerCash < 0
                          ? 'text-red'
                          : 'text-green'
                      }
                    >
                      {formatCurrency((shift.countedCash ?? 0) - expectedDrawerCash)}
                    </strong>
                  </div>
                  {!isManager && (
                    <div className="shift-close-row no-print">
                      <input
                        type="number"
                        className="input input-sm"
                        placeholder="Opening Balance ₹"
                        value={nextOpeningCash}
                        onChange={(e) => setNextOpeningCash(e.target.value)}
                      />
                      <button
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          const openingVal = Math.max(0, parseFloat(nextOpeningCash) || 0);
                          reopenShift(openingVal);
                          setCountedCashInput('');
                          onShowToast(`New shift opened with Opening Balance ${formatCurrency(openingVal)}.`);
                        }}
                      >
                        Open Next Shift
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="card pad-md">
            <h3>Top Selling Items ({period.toUpperCase()})</h3>
            {stats.topItems.length === 0 ? (
              <p className="muted" style={{ marginTop: 10 }}>
                No sales in this period.
              </p>
            ) : (
              <div className="stack-sm" style={{ marginTop: 10 }}>
                {stats.topItems.map(([name, qty], i) => (
                  <div key={name} className="split-stat">
                    <span>
                      #{i + 1} <strong>{name}</strong>
                    </span>
                    <span className="pill pill-blue">{qty} sold</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {reprintBill && (
        <ReceiptModal bill={reprintBill} onClose={() => setReprintBill(null)} />
      )}

      {voidTarget && (
        <div className="modal-backdrop" onClick={() => setVoidTarget(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                <ShieldAlert size={18} className="inline-icon text-red" /> Void{' '}
                {voidTarget.billNo}
              </h3>
            </div>
            <p className="muted">
              Amount: <strong>{formatCurrency(voidTarget.grandTotal)}</strong>.
              Stock deducted by this bill will be restored.
            </p>
            <div className="stack-md">
              <label className="field">
                <span>Reason for Void</span>
                <input
                  type="text"
                  className="input"
                  placeholder="e.g. Wrong item billed / Customer cancelled"
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  autoFocus
                />
              </label>
              {role === 'Counter' && (
                <label className="field">
                  <span>Manager PIN (demo: 1234)</span>
                  <input
                    type="password"
                    className="input"
                    placeholder="Enter Manager PIN"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                  />
                </label>
              )}
              {error && <div className="error-text">{error}</div>}
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setVoidTarget(null)}
              >
                Cancel
              </button>
              <button className="btn btn-danger" onClick={handleConfirmVoid}>
                Confirm Void &amp; Restore Stock
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Purchase Bill Image Preview Modal */}
      {previewBillImg && (
        <div
          className="modal-backdrop"
          onClick={() => setPreviewBillImg(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Purchase Bill Photo</h3>
              <button
                className="icon-btn"
                onClick={() => setPreviewBillImg(null)}
              >
                <X size={16} />
              </button>
            </div>
            <img
              src={previewBillImg}
              alt="Purchase Bill Full View"
              style={{
                width: '100%',
                borderRadius: 8,
                maxHeight: '70vh',
                objectFit: 'contain',
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
