import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  PackagePlus,
  Pencil,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import type { Ingredient, Unit } from '../types';
import { ReceiveStockView } from './ReceiveStockView';
import {
  daysUntilExpiry,
  expandCartToRecipeTotals,
  formatCurrency,
  formatDate,
  formatDoubleDigit,
  getActiveInventoryList,
  getDisplayUnit,
  getEffectiveLedger,
  getExpiredStock,
  getExpiryStatus,
  getNetStockBalance,
  isDirectMenuIngredientId,
  toBaseQty,
  toBaseRate,
  toDisplayQty,
  toDisplayRate,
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
    allowedCounterIds,
    locations,
    ingredients: rawIngredients,
    batches,
    ledger: rawLedger = [],
    bills = [],
    wastageLogs,
    heldBills = [],
    menuItems = [],
    modifiers = [],
    appSettings,
    moveExpiredBatchToWastage,
    updateIngredient,
    deleteIngredient,
  } = usePos();

  const [editingIng, setEditingIng] = useState<Ingredient | null>(null);
  const [editIngName, setEditIngName] = useState('');
  const [editIngUnit, setEditIngUnit] = useState<Unit>('pcs');
  const [editIngCost, setEditIngCost] = useState('');
  const [editIngReorder, setEditIngReorder] = useState('');
  const [editIngCategory, setEditIngCategory] =
    useState<Ingredient['category']>('Frozen');

  const handleOpenEditIng = (ing: Ingredient) => {
    setEditingIng(ing);
    setEditIngName(ing.name);
    setEditIngUnit(ing.unit);
    setEditIngCost(String(toDisplayRate(ing.costPerUnit, ing.unit)));
    setEditIngReorder(String(toDisplayQty(ing.reorderLevel, ing.unit)));
    setEditIngCategory(ing.category);
  };

  const handleSaveEditIng = () => {
    if (!editingIng || !editIngName.trim()) return;
    updateIngredient(editingIng.id, {
      name: editIngName.trim(),
      unit: editIngUnit,
      costPerUnit: toBaseRate(Math.max(0, parseFloat(editIngCost) || 0), editIngUnit),
      reorderLevel: toBaseQty(Math.max(0, parseFloat(editIngReorder) || 0), editIngUnit),
      category: editIngCategory,
    });
    onShowToast(`Updated ingredient: ${editIngName.trim()}`);
    setEditingIng(null);
  };

  const isDirectMenu = appSettings?.inventoryMode === 'direct_menu';
  const ledger = useMemo(
    () => getEffectiveLedger(appSettings?.inventoryMode, rawLedger, bills),
    [appSettings?.inventoryMode, rawLedger, bills]
  );
  const ingredients = useMemo(
    () => getActiveInventoryList(appSettings?.inventoryMode, rawIngredients, menuItems),
    [appSettings?.inventoryMode, rawIngredients, menuItems]
  );

  const canViewAllLocations = role === 'Manager' || role === 'Admin';
  const sortedLocations = useMemo(() => {
    const rank = (t: string) => (t === 'MainStore' ? 0 : 1);
    return [...locations]
      .filter((l) => {
        if (role === 'Manager' && allowedCounterIds && l.type === 'Counter') {
          return allowedCounterIds.includes(l.id);
        }
        return true;
      })
      .sort((a, b) => rank(a.type) - rank(b.type));
  }, [locations, role, allowedCounterIds]);
  const [locFilter, setLocFilter] = useState<string>(
    canViewAllLocations ? 'all' : activeCounterId
  );
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'All' | Ingredient['category']>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Low' | 'Expiring' | 'Expired'>('All');
  const [showExpiryAlerts, setShowExpiryAlerts] = useState(false);

  // Receive Stock View (Demand-style UI)
  const [viewMode, setViewMode] = useState<'stock' | 'receive'>('stock');
  const [focusReceiveIngId, setFocusReceiveIngId] = useState<string | null>(null);

  const activeLocArg = canViewAllLocations
    ? locFilter === 'all'
      ? undefined
      : locFilter
    : activeCounterId;

  const heldTotals = useMemo(() => {
    const combined = new Map<string, number>();
    for (const h of heldBills) {
      const billTotals = expandCartToRecipeTotals(h.items, menuItems, modifiers);
      for (const [ingId, qty] of billTotals.entries()) {
        combined.set(ingId, (combined.get(ingId) ?? 0) + qty);
      }
    }
    return combined;
  }, [heldBills, menuItems, modifiers]);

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
        (i) => getNetStockBalance(batches, ledger, i.id, activeLocArg) <= i.reorderLevel
      ).length,
    [ingredients, batches, ledger, activeLocArg]
  );

  const filteredIngredients = useMemo(() => {
    return ingredients.filter((ing) => {
      if (catFilter !== 'All' && ing.category !== catFilter) return false;
      if (!ing.name.toLowerCase().includes(search.toLowerCase())) return false;

      const usable = getNetStockBalance(batches, ledger, ing.id, activeLocArg);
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
  }, [ingredients, batches, ledger, catFilter, search, statusFilter, activeLocArg]);

  const openReceiveFor = (ingredientId?: string) => {
    setFocusReceiveIngId(ingredientId || null);
    setViewMode('receive');
  };

  if (viewMode === 'receive') {
    return (
      <ReceiveStockView
        initialLocationId={activeLocArg}
        focusIngredientId={focusReceiveIngId}
        onBack={() => {
          setViewMode('stock');
          setFocusReceiveIngId(null);
        }}
        onShowToast={onShowToast}
      />
    );
  }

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
            onClick={() => openReceiveFor()}
          >
            <PackagePlus size={16} /> Receive Stock (GRN)
          </button>
        </div>
      </div>

      {/* Location Filter Strip: Only Manager / Admin can view other locations */}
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
            Counter Stock:{' '}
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
                        {toDisplayQty(b.qtyRemaining, ing?.unit || 'pcs')} {getDisplayUnit(ing?.unit || 'pcs')} •{' '}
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

      {/* Sidebar Category Filter + Stock Table */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '210px minmax(0, 1fr)',
          gap: 14,
          alignItems: 'start',
        }}
      >
        <aside className="card" style={{ padding: 10, position: 'sticky', top: 12 }}>
          <div className="search-box" style={{ marginBottom: 10 }}>
            <Search size={14} />
            <input
              type="text"
              placeholder="Search ingredients..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', padding: '2px 8px 6px', textTransform: 'uppercase' }}>
            Categories
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {CATEGORIES.map((cat) => {
              const count =
                cat === 'All'
                  ? ingredients.length
                  : ingredients.filter((i) => i.category === cat).length;
              return (
                <button
                  key={cat}
                  type="button"
                  className={`settings-nav-item ${catFilter === cat ? 'active' : ''}`}
                  style={{
                    justifyContent: 'space-between',
                    padding: '8px 10px',
                    fontSize: 13,
                  }}
                  onClick={() => setCatFilter(cat)}
                >
                  <span style={{ fontWeight: 600 }}>{cat}</span>
                  <span className="muted" style={{ fontSize: 11.5 }}>{count}</span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Stock Table with Direct Row Actions */}
        <div className="card table-card" style={{ overflowX: 'auto' }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Ingredient</th>
              <th>{canViewAllLocations ? 'Total Stock' : 'Usable Stock'}</th>
              {canViewAllLocations &&
                sortedLocations.map((loc) => (
                  <th key={loc.id}>
                    {loc.name.split(' (')[0]}
                  </th>
                ))}
              <th>Expired</th>
              <th>Qty Held</th>
              <th>Damage</th>
              <th>Reorder Level</th>
              <th>Offline Impact</th>
              <th>Active Batches (FEFO Order)</th>
              <th align="right">Quick Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredIngredients.map((ing) => {
              const usable = getNetStockBalance(batches, ledger, ing.id, activeLocArg);
              const totalUsable = canViewAllLocations
                ? getNetStockBalance(batches, ledger, ing.id)
                : usable;
              const menuPhoto = isDirectMenu && isDirectMenuIngredientId(ing.id)
                ? menuItems.find((m) => `direct-${m.id}` === ing.id)?.image
                : undefined;
              const expired = getExpiredStock(batches, ing.id, activeLocArg);
              const damaged = (wastageLogs || [])
                .filter((w) => w.ingredientId === ing.id && w.reason !== 'Expired')
                .reduce((sum, w) => sum + w.qty, 0);
              const isLow = usable <= ing.reorderLevel;
              const heldQty = heldTotals.get(ing.id) ?? 0;
              const offlineMenuItems = menuItems.filter((m) => {
                if (m.status !== 'Live') return false;
                const line = m.recipe.find((r) => r.ingredientId === ing.id);
                return line ? usable < line.qty : false;
              });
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
                    <div className="row-actions" style={{ gap: 8, alignItems: 'center' }}>
                      {menuPhoto && (
                        <img
                          src={menuPhoto}
                          alt={ing.name}
                          style={{ width: 32, height: 32, borderRadius: 6, objectFit: 'cover', flexShrink: 0 }}
                        />
                      )}
                      <div>
                        <strong>{ing.name}</strong>
                        <div className="muted">
                          {ing.category} • {formatCurrency(toDisplayRate(ing.costPerUnit, ing.unit))}/{getDisplayUnit(ing.unit)}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div>
                      <span
                        className={isLow ? 'text-red font-bold' : 'font-bold'}
                        style={{ fontSize: 14.5, fontVariantNumeric: 'tabular-nums' }}
                      >
                        {formatDoubleDigit(toDisplayQty(usable, ing.unit))} {getDisplayUnit(ing.unit)}
                      </span>
                      {canViewAllLocations && activeLocArg && (
                        <div className="muted" style={{ fontSize: 11.5, fontVariantNumeric: 'tabular-nums' }}>
                          Total: {formatDoubleDigit(toDisplayQty(totalUsable, ing.unit))} {getDisplayUnit(ing.unit)}
                        </div>
                      )}
                      {isLow && <span className="pill pill-red ml-xs">Low</span>}
                    </div>
                  </td>
                  {canViewAllLocations &&
                    sortedLocations.map((loc) => {
                      const locQty = getNetStockBalance(batches, ledger, ing.id, loc.id);
                      return (
                        <td key={loc.id}>
                          <span
                            className={locQty <= 0 ? 'text-red font-bold' : 'font-bold'}
                            style={{ fontSize: 14.5, fontVariantNumeric: 'tabular-nums' }}
                          >
                            {formatDoubleDigit(toDisplayQty(locQty, ing.unit))} {getDisplayUnit(ing.unit)}
                          </span>
                        </td>
                      );
                    })}
                  <td>
                    {expired > 0 ? (
                      <span className="pill pill-red">
                        {formatDoubleDigit(toDisplayQty(expired, ing.unit))} {getDisplayUnit(ing.unit)}
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>
                    {heldQty > 0 ? (
                      <span className="pill pill-amber">
                        {formatDoubleDigit(toDisplayQty(heldQty, ing.unit))} {getDisplayUnit(ing.unit)}
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>
                    {damaged > 0 ? (
                      <span className="pill pill-amber">
                        {formatDoubleDigit(toDisplayQty(damaged, ing.unit))} {getDisplayUnit(ing.unit)}
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td className="muted">
                    {formatDoubleDigit(toDisplayQty(ing.reorderLevel, ing.unit))} {getDisplayUnit(ing.unit)}
                  </td>
                  <td>
                    {offlineMenuItems.length > 0 ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, maxWidth: 200 }}>
                        {offlineMenuItems.map((m) => (
                          <span key={m.id} className="pill pill-red" style={{ fontSize: 11 }}>
                            Offline: {m.name}
                          </span>
                        ))}
                      </div>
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
                            {b.batchNo}: {toDisplayQty(b.qtyRemaining, ing.unit)}{' '}
                            {getDisplayUnit(ing.unit)} (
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
                      {role === 'Admin' && !isDirectMenuIngredientId(ing.id) && (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleOpenEditIng(ing)}
                            title="Edit Ingredient"
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm text-red"
                            onClick={() => {
                              if (window.confirm(`Delete ingredient "${ing.name}"?`)) {
                                deleteIngredient(ing.id);
                                onShowToast(`Deleted ingredient: ${ing.name}`);
                              }
                            }}
                            title="Delete Ingredient"
                          >
                            <Trash2 size={14} />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </div>

      {editingIng && (
        <div className="modal-backdrop" onClick={() => setEditingIng(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Edit Ingredient — {editingIng.name}</h3>
            </div>
            <div className="stack-md">
              <label className="field">
                <span>Ingredient Name</span>
                <input
                  className="input"
                  value={editIngName}
                  onChange={(e) => setEditIngName(e.target.value)}
                  autoFocus
                />
              </label>
              <div className="grid-2">
                <label className="field">
                  <span>Base Unit</span>
                  <select
                    className="input"
                    value={editIngUnit}
                    onChange={(e) => setEditIngUnit(e.target.value as Unit)}
                  >
                    <option value="pcs">pcs</option>
                    <option value="g">g (grams — shown as Kg)</option>
                    <option value="ml">ml (shown as L)</option>
                  </select>
                </label>
                <label className="field">
                  <span>Category</span>
                  <select
                    className="input"
                    value={editIngCategory}
                    onChange={(e) =>
                      setEditIngCategory(e.target.value as Ingredient['category'])
                    }
                  >
                    <option value="Frozen">Frozen</option>
                    <option value="Bakery">Bakery</option>
                    <option value="Dairy">Dairy</option>
                    <option value="Sauces">Sauces</option>
                    <option value="Veggies">Veggies</option>
                    <option value="Groceries">Groceries</option>
                    <option value="Beverages">Beverages</option>
                    <option value="Packaging">Packaging</option>
                  </select>
                </label>
              </div>
              <div className="grid-2">
                <label className="field">
                  <span>Cost per {getDisplayUnit(editIngUnit)} (₹)</span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    className="input"
                    value={editIngCost}
                    onChange={(e) => setEditIngCost(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Reorder Level ({getDisplayUnit(editIngUnit)})</span>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    className="input"
                    value={editIngReorder}
                    onChange={(e) => setEditIngReorder(e.target.value)}
                  />
                </label>
              </div>
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setEditingIng(null)}
              >
                Cancel
              </button>
              <button className="btn btn-primary" onClick={handleSaveEditIng}>
                Save Ingredient
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
