import React, { useMemo, useRef, useState } from 'react';
import { Calendar, ClipboardList, Printer } from 'lucide-react';
import { usePos } from '../store/PosContext';
import {
  computeDayEndRows,
  formatCurrency,
  formatDate,
  formatDateTime,
  getUsableStock,
} from '../utils/inventory';

interface DayEndReportScreenProps {
  onShowToast: (msg: string) => void;
}

type ConsumptionPeriod = 'day' | 'week' | 'month' | 'year';

export const DayEndReportScreen: React.FC<DayEndReportScreenProps> = () => {
  const {
    role,
    bills,
    ingredients,
    batches,
    locations,
    activeCounterId,
    ledger,
    wastageLogs,
    physicalCounts,
    setPhysicalCount,
    auditLogs,
  } = usePos();

  const isManager = role === 'Manager' || role === 'Admin';
  const [selectedStoreId, setSelectedStoreId] = useState<string>('All');
  const [period, setPeriod] = useState<ConsumptionPeriod>('day');
  const [showAuditLog, setShowAuditLog] = useState(false);
  const auditSectionRef = useRef<HTMLDivElement>(null);
  const [reportDate, setReportDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );

  // Counter users can ONLY see their own counter's inventory
  const effectiveLocationFilter = isManager ? selectedStoreId : activeCounterId;

  const visibleLocations = useMemo(
    () =>
      isManager
        ? locations
        : locations.filter((l) => l.id === activeCounterId),
    [isManager, locations, activeCounterId]
  );

  const scopedLedger = useMemo(() => {
    if (effectiveLocationFilter === 'All') return ledger;
    return ledger.filter(
      (l) => (l.locationId || 'counter-a') === effectiveLocationFilter
    );
  }, [ledger, effectiveLocationFilter]);

  const dayEndRows = useMemo(
    () => computeDayEndRows(ingredients, scopedLedger, physicalCounts),
    [ingredients, scopedLedger, physicalCounts]
  );

  // Period-based consumption (Daily / Weekly / Monthly / Annual) for Manager
  const consumptionRows = useMemo(() => {
    const anchor = new Date(`${reportDate}T23:59:59`);
    const startOfDay = new Date(
      anchor.getFullYear(),
      anchor.getMonth(),
      anchor.getDate()
    );
    const startOfWeek = new Date(startOfDay);
    startOfWeek.setDate(startOfDay.getDate() - startOfDay.getDay());
    const startOfMonth = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const startOfYear = new Date(anchor.getFullYear(), 0, 1);

    const periodStart =
      period === 'day'
        ? startOfDay
        : period === 'week'
        ? startOfWeek
        : period === 'month'
        ? startOfMonth
        : startOfYear;

    const periodLedger = scopedLedger.filter((l) => {
      const dt = new Date(l.timestamp);
      return dt >= periodStart && dt <= anchor;
    });

    return ingredients
      .map((ing) => {
        const rows = periodLedger.filter((l) => l.ingredientId === ing.id);
        const sold = rows
          .filter((r) => r.type === 'sold' || r.type === 'void_reversal')
          .reduce((s, r) => s + -r.qtyDelta, 0);
        const wastage = rows
          .filter((r) => r.type === 'wastage')
          .reduce((s, r) => s + -r.qtyDelta, 0);
        const received = rows
          .filter((r) => r.type === 'received')
          .reduce((s, r) => s + r.qtyDelta, 0);
        const totalConsumed = Number((sold + wastage).toFixed(2));
        const consumptionCost = Number(
          (totalConsumed * ing.costPerUnit).toFixed(2)
        );
        return {
          ingredient: ing,
          sold: Number(sold.toFixed(2)),
          wastage: Number(wastage.toFixed(2)),
          received: Number(received.toFixed(2)),
          totalConsumed,
          consumptionCost,
        };
      })
      .filter((r) => r.totalConsumed > 0 || r.received > 0)
      .sort((a, b) => b.consumptionCost - a.consumptionCost);
  }, [ingredients, scopedLedger, period, reportDate]);

  const totalConsumptionCost = consumptionRows.reduce(
    (s, r) => s + r.consumptionCost,
    0
  );

  const wastageValue = useMemo(
    () =>
      wastageLogs
        .filter((w) => w.timestamp.slice(0, 10) === reportDate)
        .reduce((s, w) => {
          const ing = ingredients.find((i) => i.id === w.ingredientId);
          return s + (ing ? ing.costPerUnit * w.qty : 0);
        }, 0),
    [wastageLogs, reportDate, ingredients]
  );

  const openingStockValue = dayEndRows.reduce(
    (s, r) => s + r.opening * r.ingredient.costPerUnit,
    0
  );

  const closingStockValue =
    effectiveLocationFilter === 'All'
      ? dayEndRows.reduce(
          (s, r) => s + r.expectedClosing * r.ingredient.costPerUnit,
          0
        )
      : ingredients.reduce(
          (s, ing) =>
            s +
            getUsableStock(batches, ing.id, effectiveLocationFilter) *
              ing.costPerUnit,
          0
        );

  const stockValueByLocation = useMemo(() => {
    return visibleLocations.map((loc) => {
      const value = ingredients.reduce((sum, ing) => {
        const qty = getUsableStock(batches, ing.id, loc.id);
        return sum + qty * ing.costPerUnit;
      }, 0);
      const todaySale = bills
        .filter(
          (b) =>
            b.status === 'Paid' &&
            b.createdAt.slice(0, 10) === reportDate &&
            (b.counterId || 'counter-a') === loc.id
        )
        .reduce((s, b) => s + b.grandTotal, 0);
      return { location: loc, value, todaySale };
    });
  }, [visibleLocations, ingredients, batches, bills, reportDate]);

  const totalTodaySale = stockValueByLocation.reduce(
    (s, item) => s + item.todaySale,
    0
  );

  const totalVisibleStockValue = stockValueByLocation.reduce(
    (s, item) => s + item.value,
    0
  );

  const varianceCount = dayEndRows.filter((r) => r.varianceQty !== 0).length;
  const totalVarianceValue = dayEndRows.reduce((s, r) => s + r.varianceValue, 0);

  const selectedLocationName =
    effectiveLocationFilter === 'All'
      ? 'All Stores'
      : locations.find((l) => l.id === effectiveLocationFilter)?.name ||
        effectiveLocationFilter;

  const periodLabel =
    period === 'day'
      ? 'Daily'
      : period === 'week'
      ? 'Weekly'
      : period === 'month'
      ? 'Monthly'
      : 'Annual';

  const reportContent = (
    <>
      <div className="page-header">
        <div>
          <h2>Inventory — {selectedLocationName}</h2>
          <p className="muted">
            {isManager
              ? 'All-store inventory balances, Daily/Weekly/Monthly/Annual consumption, physical count & shrinkage.'
              : `${selectedLocationName} stock balance, daily physical count & shrinkage.`}
          </p>
        </div>
        <div className="row-actions no-print" style={{ flexWrap: 'wrap' }}>
          {isManager && (
            <div className="period-tabs">
              {(
                [
                  ['day', 'Daily'],
                  ['week', 'Weekly'],
                  ['month', 'Monthly'],
                  ['year', 'Annual'],
                ] as [ConsumptionPeriod, string][]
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
          )}
          <button
            type="button"
            className={`btn btn-sm ${showAuditLog ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => {
              const next = !showAuditLog;
              setShowAuditLog(next);
              if (next) {
                setTimeout(() => {
                  auditSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 50);
              }
            }}
            title="Toggle Audit Log below"
          >
            <ClipboardList size={14} /> Log
          </button>
          <div className="search-box" style={{ padding: '5px 10px' }}>
            <Calendar size={14} />
            <input
              type="date"
              value={reportDate}
              onChange={(e) => setReportDate(e.target.value)}
            />
          </div>
          <button
            className="btn btn-primary btn-sm"
            onClick={() => window.print()}
          >
            <Printer size={14} /> Print Inventory PDF
          </button>
        </div>
      </div>

      {/* Inventory KPI Cards */}
      <div className="kpi-grid">
        <div className="card kpi-card">
          <div className="muted">Opening &rarr; Closing Stock Value</div>
          <div className="kpi-value" style={{ fontSize: 17 }}>
            {formatCurrency(openingStockValue)} &rarr;{' '}
            {formatCurrency(closingStockValue)}
          </div>
        </div>
        <div className="card kpi-card">
          <div className="muted">
            {isManager ? 'Total Stock (All Locations)' : `${selectedLocationName} Stock`}
          </div>
          <div className="kpi-value text-primary">
            {formatCurrency(totalVisibleStockValue)}
          </div>
        </div>
        {isManager ? (
          <div className="card kpi-card">
            <div className="muted">{periodLabel} Consumption Cost</div>
            <div className="kpi-value text-amber">
              {formatCurrency(totalConsumptionCost)}
            </div>
          </div>
        ) : (
          <div className="card kpi-card">
            <div className="muted">Wastage Value ({formatDate(reportDate)})</div>
            <div className="kpi-value text-red">
              {formatCurrency(wastageValue)}
            </div>
          </div>
        )}
        <div className="card kpi-card">
          <div className="muted">Shrinkage / Variance ({varianceCount} items)</div>
          <div
            className={`kpi-value ${
              totalVarianceValue < 0 ? 'text-red' : 'text-green'
            }`}
          >
            {formatCurrency(totalVarianceValue)}
          </div>
        </div>
      </div>

      {/* Location Stock Split (Manager / Admin only — Counter already sees its stock in top KPI card) */}
      {isManager && (
        <div className="card pad-md">
          <h3>Total Stock Balance by Location (Counter / Main Store / Warehouse)</h3>
          <div
            className="mode-grid"
            style={{
              marginTop: 10,
              gridTemplateColumns: `repeat(${Math.max(1, stockValueByLocation.length)}, minmax(0, 1fr))`,
            }}
          >
            {stockValueByLocation.map(({ location, value, todaySale }) => (
              <div key={location.id} className="mode-box">
                <span className="muted">
                  {location.name} ({location.type})
                </span>
                <strong>{formatCurrency(value)}</strong>
                {location.type === 'Counter' && (
                  <span className="text-green" style={{ fontSize: 12, fontWeight: 600 }}>
                    Today Sale: {formatCurrency(todaySale)}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Manager Consumption Breakdown (Daily / Weekly / Monthly / Annual) */}
      {isManager && (
        <div className="card table-card">
          <div className="card-subhead">
            <h3>
              {periodLabel} Consumption — {selectedLocationName}
            </h3>
            <span className="muted">
              Total Consumed: <strong>{formatCurrency(totalConsumptionCost)}</strong>
            </span>
          </div>
          <table className="data-table compact">
            <thead>
              <tr>
                <th>Ingredient</th>
                <th align="right">Received</th>
                <th align="right">Sold (Recipe)</th>
                <th align="right">Wastage</th>
                <th align="right">Total Consumed</th>
                <th align="right">Consumption Cost</th>
              </tr>
            </thead>
            <tbody>
              {consumptionRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted" style={{ textAlign: 'center', padding: 18 }}>
                    No consumption recorded in this {periodLabel.toLowerCase()} period.
                  </td>
                </tr>
              ) : (
                consumptionRows.map((r) => (
                  <tr key={r.ingredient.id}>
                    <td>
                      <strong>{r.ingredient.name}</strong>{' '}
                      <span className="muted">({r.ingredient.unit})</span>
                    </td>
                    <td align="right">{r.received}</td>
                    <td align="right">{r.sold}</td>
                    <td align="right" className={r.wastage > 0 ? 'text-red' : ''}>
                      {r.wastage}
                    </td>
                    <td align="right">
                      <strong>
                        {r.totalConsumed} {r.ingredient.unit}
                      </strong>
                    </td>
                    <td align="right">
                      <strong>{formatCurrency(r.consumptionCost)}</strong>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Day-End Stock & Shrinkage Table */}
      <div className="card table-card">
        <div className="card-subhead">
          <h3>Daily Inventory Check &amp; Shrinkage</h3>
          {isManager ? (
            <span className="pill pill-slate">Read-Only (Counter Physical Count)</span>
          ) : (
            <span className="muted">Edit Physical Count to calculate shrinkage</span>
          )}
        </div>
        <table className="data-table">
          <thead>
            <tr>
              <th>Ingredient</th>
              <th align="right">Opening</th>
              <th align="right">Received</th>
              <th align="right">Sold (Recipe)</th>
              <th align="right">Wastage</th>
              <th align="right">Expected Closing</th>
              <th align="right">Physical Count</th>
              <th align="right">Shrinkage / Var</th>
            </tr>
          </thead>
          <tbody>
            {dayEndRows.map((r) => (
              <tr key={r.ingredient.id}>
                <td>
                  <strong>{r.ingredient.name}</strong>{' '}
                  <span className="muted">({r.ingredient.unit})</span>
                </td>
                <td align="right">{r.opening}</td>
                <td align="right">{r.received}</td>
                <td align="right">{r.sold}</td>
                <td align="right">{r.wastage}</td>
                <td align="right">
                  <strong>{r.expectedClosing}</strong>
                </td>
                <td align="right">
                  {isManager ? (
                    <strong>{r.physicalCount}</strong>
                  ) : (
                    <input
                      type="number"
                      className="input input-sm phys-input"
                      value={r.physicalCount}
                      onChange={(e) =>
                        setPhysicalCount(
                          r.ingredient.id,
                          parseFloat(e.target.value) || 0
                        )
                      }
                    />
                  )}
                </td>
                <td align="right">
                  <span
                    className={
                      r.varianceQty < 0
                        ? 'text-red font-bold'
                        : r.varianceQty > 0
                        ? 'text-green font-bold'
                        : 'muted'
                    }
                  >
                    {r.varianceQty > 0 ? `+${r.varianceQty}` : r.varianceQty}{' '}
                    {r.ingredient.unit} ({formatCurrency(r.varianceValue)})
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Inline Audit Log (toggled by Log button) */}
      {showAuditLog && (
        <div ref={auditSectionRef} className="card table-card no-print">
          <div className="card-subhead">
            <h3>Audit Log (Latest 20)</h3>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowAuditLog(false)}
            >
              Hide Log
            </button>
          </div>
          <table className="data-table compact">
            <thead>
              <tr>
                <th>Date &amp; Time</th>
                <th>Role</th>
                <th>Action</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.slice(0, 20).map((a) => (
                <tr key={a.id}>
                  <td className="muted">{formatDateTime(a.timestamp)}</td>
                  <td>
                    <span className="pill pill-slate">{a.actorRole}</span>
                  </td>
                  <td>
                    <strong>{a.action}</strong>
                  </td>
                  <td className="muted">{a.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );

  if (isManager) {
    return (
      <div className="demand-layout">
        <aside className="demand-sidebar card no-print">
          <div className="demand-sidebar-head">
            <div>
              <h3>All Stores</h3>
              <span className="muted">Select store for inventory &amp; consumption</span>
            </div>
          </div>

          <div className="demand-ing-list">
            <button
              className={`demand-ing-item ${selectedStoreId === 'All' ? 'selected' : ''}`}
              onClick={() => setSelectedStoreId('All')}
            >
              <div className="demand-ing-top">
                <strong>All Stores</strong>
                <span className="pill pill-blue">{locations.length} locs</span>
              </div>
              <div className="demand-ing-meta">
                <span>Stock: {formatCurrency(totalVisibleStockValue)}</span>
                <span className="text-green font-bold">
                  Sale: {formatCurrency(totalTodaySale)}
                </span>
              </div>
            </button>

            {locations.map((loc) => {
              const locEntry = stockValueByLocation.find((s) => s.location.id === loc.id);
              const locStockVal = locEntry?.value ?? 0;
              const locTodaySale = locEntry?.todaySale ?? 0;
              return (
                <button
                  key={loc.id}
                  className={`demand-ing-item ${selectedStoreId === loc.id ? 'selected' : ''}`}
                  onClick={() => setSelectedStoreId(loc.id)}
                >
                  <div className="demand-ing-top">
                    <strong>{loc.name}</strong>
                    <span className="pill pill-slate">{loc.type}</span>
                  </div>
                  <div className="demand-ing-meta">
                    <span>Stock: {formatCurrency(locStockVal)}</span>
                    {loc.type === 'Counter' && (
                      <span className="text-green font-bold">
                        Sale: {formatCurrency(locTodaySale)}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        <section className="demand-main stack-lg">{reportContent}</section>
      </div>
    );
  }

  return <div className="page-container">{reportContent}</div>;
};
