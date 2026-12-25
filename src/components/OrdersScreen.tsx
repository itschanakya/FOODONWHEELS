import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChefHat,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  IndianRupee,
  Printer,
  Search,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import type { Bill } from '../types';
import { formatCurrency, formatDateTime, toLocalDateKey } from '../utils/inventory';
import { ReceiptModal } from './ReceiptModal';

interface OrdersScreenProps {
  onShowToast: (msg: string) => void;
}

type OrderStatusTab = 'preparing' | 'served';

function getStartOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m`;
  }
  return mins > 0 ? `${mins}m ${String(secs).padStart(2, '0')}s` : `${secs}s`;
}

function getEffectiveStatus(bill: Bill, startOfToday: Date): 'Preparing' | 'Served' {
  const rawStatus: string | undefined = bill.fulfillmentStatus;
  if (rawStatus === 'Preparing') return 'Preparing';
  if (rawStatus === 'Served' || rawStatus === 'Completed') {
    return 'Served';
  }
  return new Date(bill.createdAt) >= startOfToday ? 'Preparing' : 'Served';
}

export const OrdersScreen: React.FC<OrdersScreenProps> = ({ onShowToast }) => {
  const {
    role,
    activeCounterId,
    allowedCounterIds,
    locations,
    bills,
    onlineOrders,
    customers,
    advanceCounterOrderStatus,
  } = usePos();

  const isCounter = role === 'Counter';
  const isReadOnly = role === 'Manager' || role === 'Admin';

  const [counterSlicer, setCounterSlicer] = useState<string>('All');
  const [fromDate, setFromDate] = useState<string>(() => toLocalDateKey(new Date()));
  const [toDate, setToDate] = useState<string>(() => toLocalDateKey(new Date()));
  const [statusTab, setStatusTab] = useState<OrderStatusTab>('preparing');

  const setPresetRange = (preset: 'today' | 'month' | 'lastMonth' | 'all') => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const currentToday = toLocalDateKey(now);
    if (preset === 'today') {
      setFromDate(currentToday);
      setToDate(currentToday);
    } else if (preset === 'month') {
      setFromDate(`${currentToday.slice(0, 7)}-01`);
      setToDate(currentToday);
    } else if (preset === 'lastMonth') {
      const start = new Date(y, m - 1, 1);
      const end = new Date(y, m, 0);
      setFromDate(toLocalDateKey(start));
      setToDate(toLocalDateKey(end));
    } else {
      setFromDate('');
      setToDate('');
    }
  };
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [receiptBill, setReceiptBill] = useState<Bill | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const todayKey = toLocalDateKey(new Date(nowMs));
  const startOfToday = useMemo(() => getStartOfToday(), [todayKey]);

  const counterLocations = useMemo(
    () =>
      locations.filter(
        (l) =>
          l.type === 'Counter' &&
          (!allowedCounterIds || allowedCounterIds.includes(l.id))
      ),
    [locations, allowedCounterIds]
  );

  // All paid orders (Counter + Online)
  const counterOnlyBills = useMemo(() => {
    return bills.filter((b) => {
      if (b.status === 'Voided') return false;

      const bCounter = b.counterId || 'counter-a';
      if (isCounter && bCounter !== activeCounterId) return false;
      if (!isCounter && allowedCounterIds && !allowedCounterIds.includes(bCounter)) {
        return false;
      }
      if (!isCounter && counterSlicer !== 'All' && bCounter !== counterSlicer) {
        return false;
      }

      const dKey = toLocalDateKey(b.createdAt);
      if (fromDate && dKey < fromDate) return false;
      if (toDate && dKey > toDate) return false;

      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hitBill = b.billNo.toLowerCase().includes(q);
        const hitName = (b.customerName || '').toLowerCase().includes(q);
        const hitPhone = (b.customerPhone || '').toLowerCase().includes(q);
        const hitItem = b.items.some((it) => it.name.toLowerCase().includes(q));
        if (!hitBill && !hitName && !hitPhone && !hitItem) return false;
      }

      return true;
    });
  }, [
    bills,
    isCounter,
    activeCounterId,
    allowedCounterIds,
    counterSlicer,
    fromDate,
    toDate,
    search,
  ]);

  const getLinkedStatus = (b: Bill): 'Preparing' | 'Served' => {
    const linked = onlineOrders.find((o) => o.billNo === b.billNo);
    if (linked?.status === 'Delivered') return 'Served';
    return getEffectiveStatus(b, startOfToday);
  };

  const counts = useMemo(() => {
    let preparing = 0;
    let served = 0;
    let revenue = 0;

    for (const b of counterOnlyBills) {
      revenue += b.grandTotal;
      const st = getLinkedStatus(b);
      if (st === 'Preparing') preparing += 1;
      else served += 1;
    }

    return {
      total: counterOnlyBills.length,
      preparing,
      served,
      revenue,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [counterOnlyBills, onlineOrders, startOfToday]);

  const visibleOrders = useMemo(
    () =>
      counterOnlyBills.filter((b) => {
        const st = getLinkedStatus(b);
        return statusTab === 'preparing' ? st === 'Preparing' : st === 'Served';
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [counterOnlyBills, onlineOrders, statusTab, startOfToday]
  );

  const getCounterLabel = (counterId?: string) => {
    const id = counterId || 'counter-a';
    const found = locations.find((l) => l.id === id);
    return found ? found.name.split(' (')[0] : id;
  };

  const handleMarkServed = (bill: Bill) => {
    if (!isCounter) return;
    advanceCounterOrderStatus(bill.id, 'Served');
    onShowToast(`${bill.billNo} marked Served`);
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="row-actions" style={{ gap: 8 }}>
            <h1 style={{ margin: 0 }}>Counter Orders</h1>
            {isReadOnly && (
              <span className="pill pill-blue" title="Manager and Admin have read-only access">
                <Eye size={12} /> Read-Only
              </span>
            )}
          </div>
          <p className="muted">
            All walk-in &amp; counter orders (excluding online orders from Website, Swiggy &amp; Zomato)
          </p>
        </div>
      </div>

      {/* Date Range & 01-31 Calendar Day Strip */}
      <div className="card pad-md" style={{ marginBottom: 14 }}>
        <div
          className="row-actions"
          style={{
            flexWrap: 'wrap',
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

        {(() => {
          const baseYm = (fromDate || todayKey).slice(0, 7);
          const [yrStr, moStr] = baseYm.split('-');
          const yr = Number(yrStr) || new Date().getFullYear();
          const mo = Number(moStr) || new Date().getMonth() + 1;
          const daysInMonth = new Date(yr, mo, 0).getDate();
          const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
          const billDays = new Set(
            bills
              .filter((b) => {
                if (b.status === 'Voided') return false;
                const bCounter = b.counterId || 'counter-a';
                if (isCounter && bCounter !== activeCounterId) return false;
                if (!isCounter && allowedCounterIds && !allowedCounterIds.includes(bCounter)) return false;
                if (!isCounter && counterSlicer !== 'All' && bCounter !== counterSlicer) return false;
                return true;
              })
              .map((b) => toLocalDateKey(b.createdAt))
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
                      title={`${dateStr} (${dayLabel})${hasSales ? ' • Has Orders' : ''}`}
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

      {/* Counter Filter for Manager / Admin */}
      {!isCounter && counterLocations.length > 1 && (
        <div className="category-pills">
          <button
            type="button"
            className={`cat-pill ${counterSlicer === 'All' ? 'active' : ''}`}
            onClick={() => setCounterSlicer('All')}
          >
            All Counters
          </button>
          {counterLocations.map((loc) => (
            <button
              key={loc.id}
              type="button"
              className={`cat-pill ${counterSlicer === loc.id ? 'active' : ''}`}
              onClick={() => setCounterSlicer(loc.id)}
            >
              {loc.name.split(' (')[0]}
            </button>
          ))}
        </div>
      )}

      {/* KPI Strip */}
      <div className="kpi-grid">
        <button
          type="button"
          className={`card kpi-card kpi-btn ${statusTab === 'preparing' ? 'active' : ''}`}
          onClick={() => setStatusTab('preparing')}
          style={{
            textAlign: 'left',
            background: 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)',
            borderColor: statusTab === 'preparing' ? '#f59e0b' : '#fde68a',
            borderLeft: '4px solid #f59e0b',
          }}
        >
          <div className="row-actions" style={{ justifyContent: 'space-between', width: '100%' }}>
            <span style={{ fontWeight: 700, fontSize: 12.5, color: '#92400e' }}>Preparing</span>
            <span
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                background: 'rgba(245, 158, 11, 0.18)',
                color: '#b45309',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ChefHat size={15} />
            </span>
          </div>
          <div className="kpi-value" style={{ color: '#b45309', fontSize: 24 }}>
            {counts.preparing}
          </div>
          <div style={{ fontSize: 11.5, color: '#92400e', opacity: 0.85 }}>
            Currently preparing at counter
          </div>
        </button>

        <button
          type="button"
          className={`card kpi-card kpi-btn ${statusTab === 'served' ? 'active' : ''}`}
          onClick={() => setStatusTab('served')}
          style={{
            textAlign: 'left',
            background: 'linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%)',
            borderColor: statusTab === 'served' ? '#10b981' : '#a7f3d0',
            borderLeft: '4px solid #10b981',
          }}
        >
          <div className="row-actions" style={{ justifyContent: 'space-between', width: '100%' }}>
            <span style={{ fontWeight: 700, fontSize: 12.5, color: '#065f46' }}>Served</span>
            <span
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                background: 'rgba(16, 185, 129, 0.18)',
                color: '#047857',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Check size={15} />
            </span>
          </div>
          <div className="kpi-value" style={{ color: '#047857', fontSize: 24 }}>
            {counts.served}
          </div>
          <div style={{ fontSize: 11.5, color: '#065f46', opacity: 0.85 }}>
            Served counter orders
          </div>
        </button>

        <div
          className="card kpi-card"
          style={{
            background: 'linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%)',
            borderColor: '#bfdbfe',
            borderLeft: '4px solid #3b82f6',
          }}
        >
          <div className="row-actions" style={{ justifyContent: 'space-between', width: '100%' }}>
            <span style={{ fontWeight: 700, fontSize: 12.5, color: '#1e40af' }}>
              Counter Order Value
            </span>
            <span
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                background: 'rgba(59, 130, 246, 0.16)',
                color: '#1d4ed8',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <IndianRupee size={15} />
            </span>
          </div>
          <div className="kpi-value" style={{ color: '#1d4ed8', fontSize: 24 }}>
            {formatCurrency(counts.revenue)}
          </div>
          <div style={{ fontSize: 11.5, color: '#1e40af', opacity: 0.85 }}>
            Excludes online orders
          </div>
        </div>

        <div
          className="card kpi-card"
          style={{
            background: 'linear-gradient(135deg, #f5f3ff 0%, #ede9fe 100%)',
            borderColor: '#ddd6fe',
            borderLeft: '4px solid #8b5cf6',
          }}
        >
          <div className="row-actions" style={{ justifyContent: 'space-between', width: '100%' }}>
            <span style={{ fontWeight: 700, fontSize: 12.5, color: '#5b21b6' }}>
              Total Counter Orders
            </span>
            <span
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                background: 'rgba(139, 92, 246, 0.16)',
                color: '#6d28d9',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <UtensilsCrossed size={15} />
            </span>
          </div>
          <div className="kpi-value" style={{ color: '#6d28d9', fontSize: 24 }}>
            {counts.total}
          </div>
          <div style={{ fontSize: 11.5, color: '#5b21b6', opacity: 0.85 }}>
            Preparing + Served
          </div>
        </div>
      </div>

      {/* Status Tabs & Search Bar */}
      <div className="card pad-md stack-md">
        <div
          className="row-actions"
          style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}
        >
          <div className="period-tabs">
            <button
              type="button"
              className={`period-tab ${statusTab === 'preparing' ? 'active' : ''}`}
              onClick={() => setStatusTab('preparing')}
            >
              Preparing ({counts.preparing})
            </button>
            <button
              type="button"
              className={`period-tab ${statusTab === 'served' ? 'active' : ''}`}
              onClick={() => setStatusTab('served')}
            >
              Served ({counts.served})
            </button>
          </div>

          <div className="search-box" style={{ minWidth: 260 }}>
            <Search size={15} />
            <input
              className="input input-sm"
              placeholder="Search Bill #, customer, phone, item..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {visibleOrders.length === 0 ? (
          <div className="empty-state" style={{ padding: '36px 16px', textAlign: 'center' }}>
            <UtensilsCrossed size={28} style={{ opacity: 0.45, marginBottom: 8 }} />
            <div style={{ fontWeight: 700 }}>
              No {statusTab === 'preparing' ? 'preparing' : 'served'} counter orders
            </div>
            <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
              Only walk-in / counter orders appear here (online orders remain in Online Orders).
            </div>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: 28 }} />
                  <th>Order / Bill #</th>
                  {!isCounter && <th>Counter</th>}
                  <th>Customer</th>
                  <th>Items</th>
                  <th>Payment</th>
                  <th align="right">Total</th>
                  <th>Status</th>
                  <th>Timer</th>
                  <th>Rating</th>
                  <th align="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleOrders.map((b) => {
                  const linkedOrd = onlineOrders.find((o) => o.billNo === b.billNo);
                  const st: 'Preparing' | 'Served' =
                    linkedOrd?.status === 'Delivered'
                      ? 'Served'
                      : getEffectiveStatus(b, startOfToday);
                  const expanded = expandedId === b.id;
                  const itemCount = b.items.reduce((s, it) => s + it.qty, 0);
                  const startMs = new Date(linkedOrd?.createdAt || b.createdAt).getTime();
                  const servedIso = b.servedAt || linkedOrd?.servedAt;
                  const endMs = servedIso ? new Date(servedIso).getTime() : null;
                  const elapsedMs =
                    st === 'Preparing'
                      ? Math.max(0, nowMs - startMs)
                      : endMs !== null
                        ? Math.max(0, endMs - startMs)
                        : null;
                  const isOverTenMin = st === 'Preparing' && (elapsedMs ?? 0) >= 10 * 60 * 1000;

                  return (
                    <React.Fragment key={b.id}>
                      <tr>
                        <td>
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() => setExpandedId(expanded ? null : b.id)}
                            title={expanded ? 'Collapse items' : 'Expand items'}
                          >
                            {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                          </button>
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 700 }}>{b.billNo}</span>
                            {b.tokenNo != null && (
                              <span className="pill pill-amber" style={{ fontSize: 11, fontWeight: 800 }}>
                                Token #{String(b.tokenNo).padStart(2, '0')}
                              </span>
                            )}
                          </div>
                          <div className="muted" style={{ fontSize: 11.5 }}>
                            <Clock size={11} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                            {formatDateTime(b.createdAt)}
                          </div>
                        </td>
                        {!isCounter && (
                          <td>
                            <span className="pill pill-slate">
                              <Store size={11} /> {getCounterLabel(b.counterId)}
                            </span>
                          </td>
                        )}
                        <td>
                          <div style={{ fontWeight: 600 }}>{b.customerName || 'Guest'}</div>
                          {b.customerPhone && (
                            <div className="muted" style={{ fontSize: 11.5 }}>
                              {b.customerPhone}
                            </div>
                          )}
                        </td>
                        <td>
                          <div style={{ fontSize: 13 }}>
                            {b.items
                              .slice(0, 2)
                              .map((it) => `${it.qty}× ${it.name}`)
                              .join(', ')}
                            {b.items.length > 2 && (
                              <span className="muted"> +{b.items.length - 2} more</span>
                            )}
                          </div>
                          <div className="muted" style={{ fontSize: 11.5 }}>
                            {itemCount} item{itemCount === 1 ? '' : 's'}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontSize: 12.5 }}>
                            {b.payments.map((p) => p.mode).join(' + ')}
                          </div>
                        </td>
                        <td align="right" style={{ fontWeight: 700 }}>
                          {formatCurrency(b.grandTotal)}
                        </td>
                        <td>
                          {st === 'Preparing' ? (
                            <span className="pill pill-amber">
                              <ChefHat size={11} /> Preparing
                            </span>
                          ) : (
                            <span className="pill pill-green">
                              <Check size={11} /> Served
                            </span>
                          )}
                        </td>
                        <td>
                          {elapsedMs !== null ? (
                            <span
                              className={`pill ${
                                st === 'Served'
                                  ? 'pill-green'
                                  : isOverTenMin
                                    ? 'pill-red'
                                    : 'pill-amber'
                              }`}
                              style={{ fontVariantNumeric: 'tabular-nums' }}
                            >
                              <Clock size={11} /> {formatDuration(elapsedMs)}
                            </span>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td>
                          {(() => {
                            const custRec = b.customerPhone
                              ? customers.find((c) => c.phone === b.customerPhone)
                              : undefined;
                            const stars = linkedOrd?.rating ?? custRec?.lastRating;
                            const note = linkedOrd?.ratingNote ?? custRec?.lastRatingNote;
                            if (!stars) return <span className="muted">—</span>;
                            return (
                              <div title={note || undefined}>
                                <span
                                  className={`pill ${stars >= 4 ? 'pill-green' : stars === 3 ? 'pill-amber' : 'pill-red'}`}
                                  style={{ fontWeight: 700 }}
                                >
                                  ★ {stars}/5
                                </span>
                                {note && (
                                  <div className="muted" style={{ fontSize: 10.5, marginTop: 2 }}>
                                    {note}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td align="right">
                          <div className="row-actions" style={{ justifyContent: 'flex-end', gap: 6 }}>
                            {isCounter && st === 'Preparing' && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => handleMarkServed(b)}
                              >
                                <Check size={13} /> Mark Served
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setReceiptBill(b)}
                              title="View / Print Receipt"
                            >
                              <Printer size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {expanded && (
                        <tr>
                          <td colSpan={isCounter ? 10 : 11} style={{ background: '#f8fafc', padding: '10px 16px' }}>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, justifyContent: 'space-between' }}>
                              <div style={{ flex: '1 1 320px' }}>
                                <div style={{ fontWeight: 700, fontSize: 12.5, marginBottom: 6 }}>
                                  Order Items
                                </div>
                                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                                  {b.items.map((it, idx) => (
                                    <li key={idx} style={{ marginBottom: 3 }}>
                                      <strong>
                                        {it.qty}× {it.name}
                                      </strong>{' '}
                                      — {formatCurrency(it.lineTotal)}
                                      {it.modifiers.length > 0 && (
                                        <span className="muted">
                                          {' '}
                                          ({it.modifiers.map((m) => m.name).join(', ')})
                                        </span>
                                      )}
                                      {it.note && (
                                        <span className="muted"> • Note: {it.note}</span>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                              <div style={{ minWidth: 200, fontSize: 12.5 }}>
                                <div>Subtotal: {formatCurrency(b.subtotal)}</div>
                                {b.discountAmount > 0 && (
                                  <div>Discount: -{formatCurrency(b.discountAmount)}</div>
                                )}
                                <div>
                                  GST: {formatCurrency(b.cgstAmount + b.sgstAmount)}
                                </div>
                                <div style={{ fontWeight: 700, marginTop: 4 }}>
                                  Grand Total: {formatCurrency(b.grandTotal)}
                                </div>
                                {b.servedAt && (
                                  <div className="muted" style={{ marginTop: 4 }}>
                                    Served: {formatDateTime(b.servedAt)}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {receiptBill && (
        <ReceiptModal bill={receiptBill} onClose={() => setReceiptBill(null)} />
      )}
    </div>
  );
};
