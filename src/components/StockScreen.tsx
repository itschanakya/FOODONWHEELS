import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  PackagePlus,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import type { Ingredient } from '../types';
import {
  daysUntilExpiry,
  formatCurrency,
  formatDate,
  getExpiredStock,
  getExpiryStatus,
  getUsableStock,
} from '../utils/inventory';

interface StockScreenProps {
  onShowToast: (msg: string) => void;
}

const CATEGORIES: ('All' | Ingredient['category'])[] = [
  'All',
  'Frozen',
  'Bakery',
  'Dairy',
  'Sauces',
  'Veggies',
  'Groceries',
  'Beverages',
  'Packaging',
];

export const StockScreen: React.FC<StockScreenProps> = ({ onShowToast }) => {
  const {
    role,
    activeCounterId,
    locations,
    ingredients,
    batches,
    receiveStockBatch,
    moveExpiredBatchToWastage,
  } = usePos();

  const canViewAllLocations = role === 'Manager' || role === 'Admin';
  const [locFilter, setLocFilter] = useState<string>(
    canViewAllLocations ? 'all' : activeCounterId
  );
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'All' | Ingredient['category']>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Low' | 'Expiring' | 'Expired'>('All');
  const [showExpiryAlerts, setShowExpiryAlerts] = useState(false);

  // Receive Stock Modal
  const [showReceive, setShowReceive] = useState(false);
  const [recIngId, setRecIngId] = useState(ingredients[0]?.id || '');
  const [recBatchNo, setRecBatchNo] = useState('');
  const [recQty, setRecQty] = useState('20');
  const [recExpiry, setRecExpiry] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });

  const activeLocArg = canViewAllLocations
    ? locFilter === 'all'
      ? undefined
      : locFilter
    : activeCounterId;

  const expiredBatches = useMemo(
    () =>
      batches.filter(
        (b) =>
          (!activeLocArg || (b.locationId || 'counter-a') === activeLocArg) &&
          b.qtyRemaining > 0 &&
          getExpiryStatus(b.expiryDate) === 'expired'
      ),
    [batches, activeLocArg]
  );

  const expiringSoonBatches = useMemo(
    () =>
      batches
        .filter((b) => {
          if (activeLocArg && (b.locationId || 'counter-a') !== activeLocArg)
            return false;
          if (b.qtyRemaining <= 0) return false;
          const st = getExpiryStatus(b.expiryDate);
          return st === '1d' || st === '3d' || st === '7d';
        })
        .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate)),
    [batches, activeLocArg]
  );

  const lowStockCount = useMemo(
    () =>
      ingredients.filter(
        (i) => getUsableStock(batches, i.id, activeLocArg) <= i.reorderLevel
      ).length,
    [ingredients, batches, activeLocArg]
  );

  const filteredIngredients = useMemo(() => {
    return ingredients.filter((ing) => {
      if (catFilter !== 'All' && ing.category !== catFilter) return false;
      if (!ing.name.toLowerCase().includes(search.toLowerCase())) return false;

      const usable = getUsableStock(batches, ing.id, activeLocArg);
      const expired = getExpiredStock(batches, ing.id, activeLocArg);
      const hasExpiring = batches.some((b) => {
        if (activeLocArg && (b.locationId || 'counter-a') !== activeLocArg)
          return false;
        if (b.ingredientId !== ing.id || b.qtyRemaining <= 0) return false;
        const st = getExpiryStatus(b.expiryDate);
        return st === '1d' || st === '3d' || st === '7d';
      });

      if (statusFilter === 'Low' && usable > ing.reorderLevel) return false;
      if (statusFilter === 'Expired' && expired <= 0) return false;
      if (statusFilter === 'Expiring' && !hasExpiring) return false;
      return true;
    });
  }, [ingredients, batches, catFilter, search, statusFilter, activeLocArg]);

  const openReceiveFor = (ingredientId: string) => {
    setRecIngId(ingredientId);
    setRecBatchNo(`GRN-${Math.floor(100 + Math.random() * 900)}`);
    setRecQty('20');
    setShowReceive(true);
  };

  const handleReceive = () => {
    const qty = parseFloat(recQty);
    if (!recIngId || !recBatchNo.trim() || !(qty > 0) || !recExpiry) return;
    receiveStockBatch(
      recIngId,
      recBatchNo.trim(),
      qty,
      recExpiry,
      activeLocArg || activeCounterId
    );
    onShowToast(`Received +${qty} (Batch ${recBatchNo})`);
    setShowReceive(false);
    setRecBatchNo('');
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h2>Inventory &amp; FEFO Batches</h2>
          <p className="muted">
            FEFO deducts earliest-expiring usable batches first. Expired batches are blocked from billing.
          </p>
        </div>
        <div className="row-actions">
          <button
            className="btn btn-primary"
            onClick={() => openReceiveFor(ingredients[0]?.id || '')}
          >
            <PackagePlus size={16} /> Receive Stock (GRN)
          </button>
        </div>
      </div>

      {/* Location Filter Strip: Only Manager / Admin / Warehouse can view other locations */}
      {canViewAllLocations ? (
        <div className="category-pills">
          {locations.map((loc) => (
            <button
              key={loc.id}
              className={`cat-pill ${locFilter === loc.id ? 'active' : ''}`}
              onClick={() => setLocFilter(loc.id)}
            >
              {loc.name}
            </button>
          ))}
          <button
            className={`cat-pill ${locFilter === 'all' ? 'active' : ''}`}
            onClick={() => setLocFilter('all')}
          >
            All Locations
          </button>
        </div>
      ) : (
        <div className="row-actions">
          <span className="pill pill-blue">
            {role === 'Warehouse' ? 'Warehouse Stock:' : 'Counter Stock:'}{' '}
            {locations.find((l) => l.id === activeCounterId)?.name || activeCounterId}
          </span>
        </div>
      )}

      {/* Interactive KPI Filter Strip */}
      <div className="kpi-grid">
        <button
          className={`card kpi-card kpi-btn ${statusFilter === 'All' ? 'active' : ''}`}
          onClick={() => setStatusFilter('All')}
        >
          <div className="muted">All Ingredients</div>
          <div className="kpi-value">{ingredients.length}</div>
        </button>
        <button
          className={`card kpi-card kpi-btn ${statusFilter === 'Low' ? 'active' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'Low' ? 'All' : 'Low')}
        >
          <div className="muted">Low Stock Alerts</div>
          <div className={`kpi-value ${lowStockCount > 0 ? 'text-red' : 'text-green'}`}>
            {lowStockCount}
          </div>
        </button>
        <button
          className={`card kpi-card kpi-btn ${statusFilter === 'Expiring' ? 'active' : ''}`}
          onClick={() =>
            setStatusFilter(statusFilter === 'Expiring' ? 'All' : 'Expiring')
          }
        >
          <div className="muted">Expiring (1–7 days)</div>
          <div
            className={`kpi-value ${
              expiringSoonBatches.length > 0 ? 'text-amber' : 'text-green'
            }`}
          >
            {expiringSoonBatches.length} batches
          </div>
        </button>
        <button
          className={`card kpi-card kpi-btn ${statusFilter === 'Expired' ? 'active' : ''}`}
          onClick={() =>
            setStatusFilter(statusFilter === 'Expired' ? 'All' : 'Expired')
          }
        >
          <div className="muted">Expired (Blocked)</div>
          <div
            className={`kpi-value ${
              expiredBatches.length > 0 ? 'text-red' : 'text-green'
            }`}
          >
            {expiredBatches.length} batches
          </div>
        </button>
      </div>

      {/* Expired & FEFO Expiry Alert Banner */}
      {(expiredBatches.length > 0 || expiringSoonBatches.length > 0) && (
        <div className="card alert-panel">
          <div
            className="alert-panel-head"
            style={{ justifyContent: 'space-between', cursor: 'pointer', marginBottom: showExpiryAlerts ? undefined : 0 }}
            onClick={() => setShowExpiryAlerts((v) => !v)}
          >
            <div className="row-actions">
              {showExpiryAlerts ? (
                <ChevronDown size={16} className="muted" />
              ) : (
                <ChevronRight size={16} className="muted" />
              )}
              <AlertTriangle size={18} className="text-amber" />
              <strong>FEFO Expiry &amp; Quarantine Alerts</strong>
              <span className="pill pill-amber">
                {expiredBatches.length + expiringSoonBatches.length} alert(s)
              </span>
            </div>
            {expiredBatches.length > 0 && (
              <button
                className="btn btn-danger btn-sm"
                onClick={(e) => {
                  e.stopPropagation();
                  expiredBatches.forEach((b) => moveExpiredBatchToWastage(b.id));
                  onShowToast(
                    `Quarantined ${expiredBatches.length} expired batch(es) to Wastage.`
                  );
                }}
              >
                <ShieldAlert size={14} /> Move All Expired to Wastage
              </button>
            )}
          </div>
          {showExpiryAlerts && (
            <div className="expiry-chips">
              {[...expiredBatches, ...expiringSoonBatches].map((b) => {
                const ing = ingredients.find((i) => i.id === b.ingredientId);
                const status = getExpiryStatus(b.expiryDate);
                const days = daysUntilExpiry(b.expiryDate);
                return (
                  <div key={b.id} className={`expiry-chip status-${status}`}>
                    <div>
                      <strong>{ing?.name}</strong> • Batch <code>{b.batchNo}</code>
                      <div className="muted">
                        {b.qtyRemaining} {ing?.unit} •{' '}
                        {status === 'expired'
                          ? `EXPIRED (${Math.abs(days)}d ago — blocked)`
                          : days === 0
                          ? 'Expires TODAY'
                          : `Expires in ${days}d (${formatDate(b.expiryDate)})`}
                      </div>
                    </div>
                    {status === 'expired' && (
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => {
                          moveExpiredBatchToWastage(b.id);
                          onShowToast(`Moved expired batch ${b.batchNo} to wastage.`);
                        }}
                      >
                        Quarantine
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Search & Category Filter */}
      <div className="stock-toolbar">
        <div className="search-box" style={{ maxWidth: 320 }}>
          <Search size={15} />
          <input
            type="text"
            placeholder="Search ingredients..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="category-pills">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              className={`cat-pill ${catFilter === cat ? 'active' : ''}`}
              onClick={() => setCatFilter(cat)}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Stock Table with Direct Row Actions */}
      <div className="card table-card">
        <table className="data-table">
          <thead>
            <tr>
              <th>Ingredient</th>
              <th>{canViewAllLocations ? 'Total Stock' : 'Usable Stock'}</th>
              {canViewAllLocations &&
                locations.map((loc) => (
                  <th key={loc.id}>
                    {loc.id === 'warehouse' ? 'Warehouse' : loc.name.split(' (')[0]}
                  </th>
                ))}
              <th>Reorder Level</th>
              <th>Expired</th>
              <th>Active Batches (FEFO Order)</th>
              <th align="right">Quick Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredIngredients.map((ing) => {
              const usable = getUsableStock(batches, ing.id, activeLocArg);
              const totalUsable = canViewAllLocations
                ? getUsableStock(batches, ing.id)
                : usable;
              const expired = getExpiredStock(batches, ing.id, activeLocArg);
              const isLow = usable <= ing.reorderLevel;
              const ingBatches = batches
                .filter(
                  (b) =>
                    b.ingredientId === ing.id &&
                    (!activeLocArg ||
                      (b.locationId || 'counter-a') === activeLocArg) &&
                    b.qtyRemaining > 0
                )
                .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));

              return (
                <tr key={ing.id}>
                  <td>
                    <strong>{ing.name}</strong>
                    <div className="muted">
                      {ing.category} • {formatCurrency(ing.costPerUnit)}/{ing.unit}
                    </div>
                  </td>
                  <td>
                    <div>
                      <span className={isLow ? 'text-red font-bold' : 'font-bold'}>
                        {usable} {ing.unit}
                      </span>
                      {canViewAllLocations && activeLocArg && (
                        <div className="muted" style={{ fontSize: 11 }}>
                          Total: {totalUsable} {ing.unit}
                        </div>
                      )}
                      {isLow && <span className="pill pill-red ml-xs">Low</span>}
                    </div>
                  </td>
                  {canViewAllLocations &&
                    locations.map((loc) => {
                      const locQty = getUsableStock(batches, ing.id, loc.id);
                      return (
                        <td key={loc.id}>
                          <span className={locQty === 0 ? 'text-red font-bold' : 'font-bold'}>
                            {locQty} {ing.unit}
                          </span>
                        </td>
                      );
                    })}
                  <td className="muted">
                    {ing.reorderLevel} {ing.unit}
                  </td>
                  <td>
                    {expired > 0 ? (
                      <span className="pill pill-red">
                        {expired} {ing.unit}
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>
                    <div className="batch-pills">
                      {ingBatches.map((b) => {
                        const st = getExpiryStatus(b.expiryDate);
                        const days = daysUntilExpiry(b.expiryDate);
                        return (
                          <span key={b.id} className={`batch-pill status-${st}`}>
                            {b.batchNo}: {b.qtyRemaining}
                            {ing.unit} (
                            {st === 'expired' ? 'EXP' : `${days}d`})
                          </span>
                        );
                      })}
                    </div>
                  </td>
                  <td align="right">
                    <div className="row-actions justify-end">
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => openReceiveFor(ing.id)}
                      >
                        + Receive
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Receive Stock Modal */}
      {showReceive && (
        <div className="modal-backdrop" onClick={() => setShowReceive(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Receive Stock Batch (GRN)</h3>
            </div>
            <div className="stack-md">
              <label className="field">
                <span>Ingredient</span>
                <select
                  className="input"
                  value={recIngId}
                  onChange={(e) => setRecIngId(e.target.value)}
                >
                  {ingredients.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} ({i.unit})
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid-2">
                <label className="field">
                  <span>Batch No</span>
                  <input
                    className="input"
                    value={recBatchNo}
                    onChange={(e) => setRecBatchNo(e.target.value)}
                    placeholder="e.g. NG-405"
                  />
                </label>
                <label className="field">
                  <span>Quantity</span>
                  <input
                    type="number"
                    className="input"
                    value={recQty}
                    onChange={(e) => setRecQty(e.target.value)}
                  />
                </label>
              </div>
              <label className="field">
                <span>Expiry Date</span>
                <input
                  type="date"
                  className="input"
                  value={recExpiry}
                  onChange={(e) => setRecExpiry(e.target.value)}
                />
              </label>
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setShowReceive(false)}
              >
                Cancel
              </button>
              <button className="btn btn-primary" onClick={handleReceive}>
                Add Batch to Ledger
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
