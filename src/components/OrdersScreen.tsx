import React, { useMemo, useState } from 'react';
import {
  Check,
  ChefHat,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  Printer,
  Search,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import type { Bill, PaymentMode } from '../types';
import { formatCurrency, formatDateTime } from '../utils/inventory';
import { ReceiptModal } from './ReceiptModal';

interface OrdersScreenProps {
  onShowToast: (msg: string) => void;
}

type PeriodFilter = 'day' | 'week' | 'all';
type OrderStatusTab = 'active' | 'served' | 'voided' | 'all';

const ONLINE_MODES: PaymentMode[] = ['Website', 'Swiggy', 'Zomato'];

function getStartOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function getEffectiveStatus(bill: Bill, startOfToday: Date): 'Preparing' | 'Ready' | 'Served' | 'Voided' {
  if (bill.status === 'Voided') return 'Voided';
  if (bill.fulfillmentStatus) return bill.fulfillmentStatus;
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
    advanceCounterOrderStatus,
  } = usePos();

  const isCounter = role === 'Counter';
  const isReadOnly = role === 'Manager' || role === 'Admin';

  const [counterSlicer, setCounterSlicer] = useState<string>('All');
  const [period, setPeriod] = useState<PeriodFilter>('day');
  const [statusTab, setStatusTab] = useState<OrderStatusTab>('active');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [receiptBill, setReceiptBill] = useState<Bill | null>(null);

  const startOfToday = useMemo(() => getStartOfToday(), []);

  const onlineBillNos = useMemo(() => {
    const set = new Set<string>();
    for (const o of onlineOrders) {
      if (o.billNo) set.add(o.billNo);
    }
    return set;
  }, [onlineOrders]);

  const counterLocations = useMemo(
    () =>
      locations.filter(
        (l) =>
          l.type === 'Counter' &&
          (!allowedCounterIds || allowedCounterIds.includes(l.id))
      ),
    [locations, allowedCounterIds]
  );

  // All counter orders excluding online orders (Website / Swiggy / Zomato or linked OnlineOrder)
  const counterOnlyBills = useMemo(() => {
    const startOfWeek = new Date(startOfToday);
    startOfWeek.setDate(startOfToday.getDate() - startOfToday.getDay());

    return bills.filter((b) => {
      const isOnline =
        onlineBillNos.has(b.billNo) ||
        b.payments.some((p) => ONLINE_MODES.includes(p.mode));
      if (isOnline) return false;

      const bCounter = b.counterId || 'counter-a';
      if (isCounter && bCounter !== activeCounterId) return false;
      if (!isCounter && allowedCounterIds && !allowedCounterIds.includes(bCounter)) {
        return false;
      }
      if (!isCounter && counterSlicer !== 'All' && bCounter !== counterSlicer) {
        return false;
      }

      const dt = new Date(b.createdAt);
      if (period === 'day' && dt < startOfToday) return false;
      if (period === 'week' && dt < startOfWeek) return false;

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
    onlineBillNos,
    isCounter,
    activeCounterId,
    allowedCounterIds,
    counterSlicer,
    period,
    startOfToday,
    search,
  ]);

  const counts = useMemo(() => {
    let preparing = 0;
    let ready = 0;
    let served = 0;
    let voided = 0;
    let revenue = 0;

    for (const b of counterOnlyBills) {
      const st = getEffectiveStatus(b, startOfToday);
      if (st === 'Voided') {
        voided += 1;
      } else {
        revenue += b.grandTotal;
        if (st === 'Preparing') preparing += 1;
        else if (st === 'Ready') ready += 1;
        else served += 1;
      }
    }

    return {
      total: counterOnlyBills.length,
      active: preparing + ready,
      preparing,
      ready,
      served,
      voided,
      revenue,
    };
  }, [counterOnlyBills, startOfToday]);

  const visibleOrders = useMemo(
    () =>
      counterOnlyBills.filter((b) => {
        const st = getEffectiveStatus(b, startOfToday);
        if (statusTab === 'active') return st === 'Preparing' || st === 'Ready';
        if (statusTab === 'served') return st === 'Served';
        if (statusTab === 'voided') return st === 'Voided';
        return true;
      }),
    [counterOnlyBills, statusTab, startOfToday]
  );

  const getCounterLabel = (counterId?: string) => {
    const id = counterId || 'counter-a';
    const found = locations.find((l) => l.id === id);
    return found ? found.name.split(' (')[0] : id;
  };

  const handleAdvance = (bill: Bill, next: 'Ready' | 'Served') => {
    if (!isCounter) return;
    advanceCounterOrderStatus(bill.id, next);
    onShowToast(`${bill.billNo} marked ${next}`);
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

        <div className="row-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div className="period-tabs">
            {(
              [
                { id: 'day', label: 'Today' },
                { id: 'week', label: 'This Week' },
                { id: 'all', label: 'All Time' },
              ] as { id: PeriodFilter; label: string }[]
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                className={`period-tab ${period === p.id ? 'active' : ''}`}
                onClick={() => setPeriod(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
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
        <div className="card kpi-card">
          <div className="kpi-label">Active Queue</div>
          <div className="kpi-val">{counts.active}</div>
          <div className="muted">
            {counts.preparing} preparing • {counts.ready} ready
          </div>
        </div>
        <div className="card kpi-card">
          <div className="kpi-label">Served Orders</div>
          <div className="kpi-val">{counts.served}</div>
          <div className="muted">Completed at counter</div>
        </div>
        <div className="card kpi-card">
          <div className="kpi-label">Counter Order Value</div>
          <div className="kpi-val">{formatCurrency(counts.revenue)}</div>
          <div className="muted">Excludes online orders</div>
        </div>
        <div className="card kpi-card">
          <div className="kpi-label">Total / Voided</div>
          <div className="kpi-val">{counts.total}</div>
          <div className="muted">{counts.voided} voided</div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="card pad-md stack-md">
        <div
          className="row-actions"
          style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}
        >
          <div className="period-tabs">
            <button
              type="button"
              className={`period-tab ${statusTab === 'active' ? 'active' : ''}`}
              onClick={() => setStatusTab('active')}
            >
              Active ({counts.active})
            </button>
            <button
              type="button"
              className={`period-tab ${statusTab === 'served' ? 'active' : ''}`}
              onClick={() => setStatusTab('served')}
            >
              Served ({counts.served})
            </button>
            <button
              type="button"
              className={`period-tab ${statusTab === 'voided' ? 'active' : ''}`}
              onClick={() => setStatusTab('voided')}
            >
              Voided ({counts.voided})
            </button>
            <button
              type="button"
              className={`period-tab ${statusTab === 'all' ? 'active' : ''}`}
              onClick={() => setStatusTab('all')}
            >
              All ({counts.total})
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
            <div style={{ fontWeight: 700 }}>No counter orders in this view</div>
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
                  <th align="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleOrders.map((b) => {
                  const st = getEffectiveStatus(b, startOfToday);
                  const expanded = expandedId === b.id;
                  const itemCount = b.items.reduce((s, it) => s + it.qty, 0);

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
                          <div style={{ fontWeight: 700 }}>{b.billNo}</div>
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
                          {st === 'Preparing' && (
                            <span className="pill pill-amber">
                              <ChefHat size={11} /> Preparing
                            </span>
                          )}
                          {st === 'Ready' && (
                            <span className="pill pill-blue">
                              <Check size={11} /> Ready
                            </span>
                          )}
                          {st === 'Served' && (
                            <span className="pill pill-green">
                              <Check size={11} /> Served
                            </span>
                          )}
                          {st === 'Voided' && <span className="pill pill-red">Voided</span>}
                        </td>
                        <td align="right">
                          <div className="row-actions" style={{ justifyContent: 'flex-end', gap: 6 }}>
                            {isCounter && st === 'Preparing' && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => handleAdvance(b, 'Ready')}
                              >
                                <Check size={13} /> Mark Ready
                              </button>
                            )}
                            {isCounter && st === 'Ready' && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => handleAdvance(b, 'Served')}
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
                          <td colSpan={isCounter ? 8 : 9} style={{ background: '#f8fafc', padding: '10px 16px' }}>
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
                                {b.voidReason && (
                                  <div className="error-text" style={{ marginTop: 4 }}>
                                    Void Reason: {b.voidReason}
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
