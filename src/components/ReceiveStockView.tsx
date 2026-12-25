import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  PackageCheck,
  Search,
  X,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import type { Ingredient, Unit } from '../types';
import {
  formatCurrency,
  formatDoubleDigit,
  getActiveInventoryList,
  getDisplayUnit,
  getEffectiveLedger,
  getNetStockBalance,
  isDirectMenuIngredientId,
  toBaseQty,
  toBaseRate,
  toDisplayQty,
  toDisplayRate,
} from '../utils/inventory';

interface DecimalQtyInputProps {
  baseQty: number;
  unit: Unit | string;
  onChangeBaseQty: (nextBaseQty: number) => void;
  placeholder?: string;
  className?: string;
  style?: React.CSSProperties;
  inputRef?: (el: HTMLInputElement | null) => void;
}

const DecimalQtyInput: React.FC<DecimalQtyInputProps> = ({
  baseQty,
  unit,
  onChangeBaseQty,
  placeholder = '0',
  className = 'input input-sm',
  style,
  inputRef,
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');
  const displayVal = baseQty > 0 ? String(toDisplayQty(baseQty, unit)) : '';

  return (
    <input
      ref={inputRef}
      type="text"
      inputMode="decimal"
      className={className}
      style={style}
      value={focused ? draft : displayVal}
      placeholder={placeholder}
      onFocus={() => {
        setFocused(true);
        setDraft(displayVal);
      }}
      onChange={(e) => {
        const raw = e.target.value.replace(/[^0-9.]/g, '');
        const parts = raw.split('.');
        const clean = parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : raw;
        setDraft(clean);
        onChangeBaseQty(toBaseQty(Math.max(0, parseFloat(clean) || 0), unit));
      }}
      onBlur={() => {
        setFocused(false);
      }}
    />
  );
};

interface ReceiveStockViewProps {
  initialLocationId?: string;
  focusIngredientId?: string | null;
  onBack: () => void;
  onShowToast: (msg: string) => void;
}

const todayStr = () => new Date().toISOString().slice(0, 10);

const defaultExpiryStr = () => {
  const d = new Date();
  d.setDate(d.getDate() + 14);
  return d.toISOString().slice(0, 10);
};

const generateGrnBatchNo = () =>
  `GRN-${Math.floor(100 + Math.random() * 900)}`;

export const ReceiveStockView: React.FC<ReceiveStockViewProps> = ({
  initialLocationId,
  focusIngredientId,
  onBack,
  onShowToast,
}) => {
  const {
    role,
    activeCounterId,
    allowedCounterIds,
    locations,
    vendors,
    ingredients: rawIngredients,
    batches,
    ledger: rawLedger = [],
    bills = [],
    menuItems = [],
    appSettings,
    receiveStockBatch,
  } = usePos();

  const isManager = role === 'Manager' || role === 'Admin';
  const isDirectMenu = appSettings?.inventoryMode === 'direct_menu';

  const ledger = useMemo(
    () => getEffectiveLedger(appSettings?.inventoryMode, rawLedger, bills),
    [appSettings?.inventoryMode, rawLedger, bills]
  );
  const ingredients = useMemo(
    () => getActiveInventoryList(appSettings?.inventoryMode, rawIngredients, menuItems),
    [appSettings?.inventoryMode, rawIngredients, menuItems]
  );

  const availableLocations = useMemo(() => {
    const rank = (t: string) => (t === 'MainStore' ? 0 : 1);
    return [...locations]
      .filter((l) => {
        if (!isManager) return l.id === activeCounterId;
        if (role === 'Manager' && allowedCounterIds && l.type === 'Counter') {
          return allowedCounterIds.includes(l.id);
        }
        return true;
      })
      .sort((a, b) => rank(a.type) - rank(b.type));
  }, [locations, isManager, role, allowedCounterIds, activeCounterId]);

  const [targetLocationId, setTargetLocationId] = useState<string>(() => {
    if (!isManager) return activeCounterId;
    if (initialLocationId && initialLocationId !== 'all') return initialLocationId;
    return availableLocations[0]?.id || 'main-store';
  });

  const [grnBatchNo, setGrnBatchNo] = useState<string>(generateGrnBatchNo);
  const [dateOfReceived, setDateOfReceived] = useState<string>(todayStr);
  const [selectedVendorId, setSelectedVendorId] = useState<string>(
    vendors[0]?.id || 'custom'
  );
  const [customVendorName, setCustomVendorName] = useState<string>('');
  const [invoiceChallanNo, setInvoiceChallanNo] = useState<string>('');
  const [grnNote, setGrnNote] = useState<string>('');
  const [defaultExpiry, setDefaultExpiry] = useState<string>(defaultExpiryStr);

  // Rail & table filters
  const [catFilter, setCatFilter] = useState<'All' | Ingredient['category']>('All');
  const [railSearch, setRailSearch] = useState('');
  const [ingSearch, setIngSearch] = useState('');
  const [quickFilter, setQuickFilter] = useState<'All' | 'Low' | 'Selected'>('All');
  const [sortKey, setSortKey] = useState<
    'name' | 'category' | 'unit' | 'stock' | 'rate' | 'qty' | 'amount' | null
  >(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  // Row-level editable state keyed by ingredientId
  const [rowQtys, setRowQtys] = useState<Record<string, number>>({});
  const [rowRates, setRowRates] = useState<Record<string, number>>({});
  const [rowRateText, setRowRateText] = useState<Record<string, string>>({});
  const [rowExpiries, setRowExpiries] = useState<Record<string, string>>({});

  const qtyInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    if (focusIngredientId) {
      const el = qtyInputRefs.current[focusIngredientId];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus();
      }
    }
  }, [focusIngredientId]);

  const categories = useMemo(
    () =>
      ['All', ...Array.from(new Set(ingredients.map((i) => i.category)))] as (
        | 'All'
        | Ingredient['category']
      )[],
    [ingredients]
  );

  const toggleSort = (
    key: 'name' | 'category' | 'unit' | 'stock' | 'rate' | 'qty' | 'amount'
  ) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const renderSortArrow = (
    key: 'name' | 'category' | 'unit' | 'stock' | 'rate' | 'qty' | 'amount'
  ) => {
    if (sortKey !== key) return <span style={{ opacity: 0.4, marginLeft: 4 }}>⇅</span>;
    return (
      <span style={{ marginLeft: 4 }}>{sortDir === 'asc' ? '▲' : '▼'}</span>
    );
  };

  const setRowQty = (ingredientId: string, baseQty: number) => {
    const clean = Math.max(0, Number(baseQty) || 0);
    setRowQtys((prev) => {
      if (clean === 0) {
        const copy = { ...prev };
        delete copy[ingredientId];
        return copy;
      }
      return { ...prev, [ingredientId]: clean };
    });
  };

  const getEffectiveRate = (ing: Ingredient) =>
    rowRates[ing.id] !== undefined ? rowRates[ing.id] : ing.costPerUnit;

  const getEffectiveExpiry = (ingId: string) =>
    rowExpiries[ingId] || defaultExpiry;

  const applyDefaultExpiryToAll = () => {
    setRowExpiries({});
    onShowToast(`Applied expiry ${defaultExpiry} to all items.`);
  };

  const filteredIngredients = useMemo(() => {
    const list = ingredients.filter((ing) => {
      if (catFilter !== 'All' && ing.category !== catFilter) return false;
      if (
        ingSearch.trim() &&
        !ing.name.toLowerCase().includes(ingSearch.toLowerCase())
      ) {
        return false;
      }
      if (quickFilter === 'Low') {
        const stock = getNetStockBalance(batches, ledger, ing.id, targetLocationId);
        if (stock > ing.reorderLevel) return false;
      }
      if (quickFilter === 'Selected') {
        if (!((rowQtys[ing.id] || 0) > 0)) return false;
      }
      return true;
    });

    if (!sortKey) return list;
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sortKey) {
        case 'name':
          return a.name.localeCompare(b.name) * dir;
        case 'category':
          return a.category.localeCompare(b.category) * dir;
        case 'unit':
          return getDisplayUnit(a.unit).localeCompare(getDisplayUnit(b.unit)) * dir;
        case 'stock': {
          const sa = getNetStockBalance(batches, ledger, a.id, targetLocationId);
          const sb = getNetStockBalance(batches, ledger, b.id, targetLocationId);
          return (sa - sb) * dir;
        }
        case 'rate':
          return (getEffectiveRate(a) - getEffectiveRate(b)) * dir;
        case 'qty':
          return ((rowQtys[a.id] || 0) - (rowQtys[b.id] || 0)) * dir;
        case 'amount': {
          const aa = (rowQtys[a.id] || 0) * getEffectiveRate(a);
          const ab = (rowQtys[b.id] || 0) * getEffectiveRate(b);
          return (aa - ab) * dir;
        }
        default:
          return 0;
      }
    });
  }, [
    ingredients,
    catFilter,
    ingSearch,
    quickFilter,
    batches,
    ledger,
    targetLocationId,
    rowQtys,
    rowRates,
    sortKey,
    sortDir,
  ]);

  const selectedItems = useMemo(
    () =>
      Object.entries(rowQtys)
        .filter(([, q]) => q > 0)
        .map(([id, qty]) => {
          const ing = ingredients.find((i) => i.id === id);
          if (!ing) return null;
          const rate = getEffectiveRate(ing);
          const expiry = getEffectiveExpiry(id);
          return {
            ing,
            qty,
            rate,
            expiry,
            amount: qty * rate,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null),
    [rowQtys, rowRates, rowExpiries, defaultExpiry, ingredients]
  );

  const selectedCount = selectedItems.length;
  const totalReceiveAmount = useMemo(
    () => selectedItems.reduce((sum, item) => sum + item.amount, 0),
    [selectedItems]
  );

  const handleConfirmReceive = () => {
    if (selectedItems.length === 0) {
      onShowToast('Enter Qty In for at least one ingredient.');
      return;
    }
    const batchPrefix = grnBatchNo.trim() || generateGrnBatchNo();
    for (const item of selectedItems) {
      if (!item.expiry) {
        onShowToast(`Please select an Expiry Date for ${item.ing.name}.`);
        return;
      }
    }

    selectedItems.forEach((item, index) => {
      const batchCode =
        selectedItems.length === 1
          ? batchPrefix
          : `${batchPrefix}-${String(index + 1).padStart(2, '0')}`;
      receiveStockBatch(
        item.ing.id,
        batchCode,
        item.qty,
        item.expiry,
        targetLocationId,
        item.rate
      );
    });

    const locName =
      locations.find((l) => l.id === targetLocationId)?.name || targetLocationId;
    const vendorLabel =
      selectedVendorId === 'custom'
        ? customVendorName.trim() || 'Direct Purchase'
        : vendors.find((v) => v.id === selectedVendorId)?.name || 'Vendor';
    const invLabel = invoiceChallanNo.trim() ? ` • Inv/Challan: ${invoiceChallanNo.trim()}` : '';
    onShowToast(
      `Received ${selectedItems.length} item${selectedItems.length > 1 ? 's' : ''} (${batchPrefix}) from ${vendorLabel} on ${dateOfReceived}${invLabel} into ${locName}.`
    );
    setRowQtys({});
    setRowRates({});
    setRowRateText({});
    setRowExpiries({});
    onBack();
  };

  const tints: Record<string, string> = {
    All: '#e0f2fe',
    Frozen: '#e0e7ff',
    Sauces: '#ffe4e6',
    Groceries: '#fef3c7',
    Veggies: '#dcfce7',
    Bakery: '#ffedd5',
    Dairy: '#f3e8ff',
    Beverages: '#cffafe',
    Packaging: '#f1f5f9',
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h2>Receive Stock (GRN)</h2>
          <p className="muted">
            Enter Qty In, Revised Rate, and Expiry Date for multiple items at once — weighted average rates update automatically.
          </p>
        </div>
        <div className="row-actions">
          <button type="button" className="btn btn-secondary" onClick={onBack}>
            <ArrowLeft size={16} /> Back to Stock
          </button>
        </div>
      </div>

      {/* GRN Header Strip (Full Width on Top) */}
      <div
        className="card row-actions"
        style={{
          marginBottom: 14,
          padding: '12px 16px',
          gap: 14,
          flexWrap: 'wrap',
          background: '#eff6ff',
          border: '1px solid #bfdbfe',
          alignItems: 'flex-end',
        }}
      >
        <label className="field" style={{ minWidth: 200 }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: '#1e40af' }}>
            Receiving Location
          </span>
          {isManager ? (
            <select
              className="input"
              style={{ fontSize: 15, fontWeight: 600 }}
              value={targetLocationId}
              onChange={(e) => setTargetLocationId(e.target.value)}
            >
              {availableLocations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="pill pill-blue" style={{ padding: '8px 12px', fontSize: 14.5 }}>
              {locations.find((l) => l.id === targetLocationId)?.name ||
                targetLocationId}
            </span>
          )}
        </label>

        <label className="field" style={{ width: 170 }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: '#1e40af' }}>
            Date of Received
          </span>
          <input
            type="date"
            className="input"
            style={{ fontSize: 15, fontWeight: 600 }}
            value={dateOfReceived}
            onChange={(e) => setDateOfReceived(e.target.value)}
          />
        </label>

        <label className="field" style={{ minWidth: 230, flex: 1 }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: '#1e40af' }}>
            Vendor Name
          </span>
          <select
            className="input"
            style={{ fontSize: 15, fontWeight: 600 }}
            value={selectedVendorId}
            onChange={(e) => setSelectedVendorId(e.target.value)}
          >
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} ({v.category})
              </option>
            ))}
            <option value="custom">Other / Custom Vendor</option>
          </select>
        </label>

        {selectedVendorId === 'custom' && (
          <label className="field" style={{ minWidth: 200 }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: '#1e40af' }}>
              Custom Vendor Name
            </span>
            <input
              className="input"
              style={{ fontSize: 15, fontWeight: 600 }}
              placeholder="Enter vendor name..."
              value={customVendorName}
              onChange={(e) => setCustomVendorName(e.target.value)}
            />
          </label>
        )}

        <label className="field" style={{ width: 190 }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: '#1e40af' }}>
            Invoice / Challan No
          </span>
          <input
            className="input"
            style={{ fontSize: 15, fontWeight: 600 }}
            placeholder="e.g. INV-4421"
            value={invoiceChallanNo}
            onChange={(e) => setInvoiceChallanNo(e.target.value)}
          />
        </label>

        <label className="field" style={{ width: 145 }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: '#1e40af' }}>
            GRN / Batch Ref
          </span>
          <input
            className="input"
            style={{ fontSize: 15, fontWeight: 600 }}
            value={grnBatchNo}
            onChange={(e) => setGrnBatchNo(e.target.value)}
            placeholder="GRN-101"
          />
        </label>

        <label className="field" style={{ width: 170 }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: '#1e40af' }}>
            Default Expiry Date
          </span>
          <input
            type="date"
            className="input"
            style={{ fontSize: 15, fontWeight: 600 }}
            value={defaultExpiry}
            onChange={(e) => setDefaultExpiry(e.target.value)}
          />
        </label>

        <button
          type="button"
          className="btn btn-secondary"
          style={{ fontSize: 14, fontWeight: 600 }}
          onClick={applyDefaultExpiryToAll}
          title="Reset all row expiry dates to the default expiry date"
        >
          Apply to All
        </button>
      </div>

      <div className="demand-cat-layout">
        {/* Left Category Rail (matching Demand UI) */}
        <aside className="pos-cat-rail demand-cat-rail" aria-label="Categories">
          <div
            className="search-box"
            style={{
              padding: '6px 10px',
              borderRadius: 10,
              background: '#ffffff',
              border: '1px solid #e2e8f0',
              marginBottom: 4,
            }}
          >
            <Search size={14} />
            <input
              type="text"
              placeholder="Search category..."
              value={railSearch}
              onChange={(e) => setRailSearch(e.target.value)}
              style={{ fontSize: 12.5 }}
            />
          </div>

          {categories
            .filter(
              (c) =>
                c === 'All' || c.toLowerCase().includes(railSearch.toLowerCase())
            )
            .map((c) => {
              const count =
                c === 'All'
                  ? ingredients.length
                  : ingredients.filter((i) => i.category === c).length;
              return (
                <button
                  key={c}
                  type="button"
                  className={`cat-rail-card ${catFilter === c ? 'active' : ''}`}
                  style={{ '--cat-tint': tints[c] || '#f8fafc' } as React.CSSProperties}
                  onClick={() => setCatFilter(c)}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      width: '100%',
                      gap: 6,
                    }}
                  >
                    <span className="cat-rail-label">{c}</span>
                    <span className="muted" style={{ fontSize: 11 }}>
                      {count}
                    </span>
                  </div>
                </button>
              );
            })}
        </aside>

        {/* Center Main Table */}
        <div className="demand-table-main">
          {/* Search & Quick Filter Toolbar */}
          <div
            className="stock-toolbar"
            style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}
          >
            <div className="search-box" style={{ maxWidth: 320, flex: 1 }}>
              <Search size={15} />
              <input
                type="text"
                placeholder="Search ingredients..."
                value={ingSearch}
                onChange={(e) => setIngSearch(e.target.value)}
              />
              {ingSearch && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: 2 }}
                  onClick={() => setIngSearch('')}
                  aria-label="Clear search"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="row-actions" style={{ gap: 6 }}>
              {(['All', 'Low', 'Selected'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`cat-pill ${quickFilter === f ? 'active' : ''}`}
                  onClick={() => setQuickFilter(f)}
                >
                  {f === 'All'
                    ? 'All Items'
                    : f === 'Low'
                    ? 'Low Stock'
                    : `Selected (${selectedCount})`}
                </button>
              ))}
            </div>

            <span className="muted" style={{ fontSize: 12.5 }}>
              Showing <strong>{filteredIngredients.length}</strong> items •{' '}
              <strong className="text-green">{selectedCount}</strong> to receive
            </span>
          </div>

          {/* Table */}
          <div className="card table-card demand-pretty-wrap">
            <table className="data-table demand-pretty-table">
              <thead>
                <tr>
                  <th style={{ width: 38 }}>#</th>
                  <th
                    style={{ cursor: 'pointer', userSelect: 'none' }}
                    onClick={() => toggleSort('name')}
                  >
                    Ingredient{renderSortArrow('name')}
                  </th>
                  <th
                    style={{ cursor: 'pointer', userSelect: 'none' }}
                    onClick={() => toggleSort('unit')}
                  >
                    Unit{renderSortArrow('unit')}
                  </th>
                  <th
                    style={{ textAlign: 'center', cursor: 'pointer', userSelect: 'none' }}
                    onClick={() => toggleSort('stock')}
                  >
                    Current Stock{renderSortArrow('stock')}
                  </th>
                  <th
                    style={{ textAlign: 'right', cursor: 'pointer', userSelect: 'none' }}
                    onClick={() => toggleSort('rate')}
                  >
                    Old Rate{renderSortArrow('rate')}
                  </th>
                  <th
                    style={{ width: 105, textAlign: 'center', cursor: 'pointer', userSelect: 'none' }}
                    onClick={() => toggleSort('qty')}
                  >
                    Qty In{renderSortArrow('qty')}
                  </th>
                  <th style={{ width: 115, textAlign: 'right' }}>
                    Rate Revised (₹)
                  </th>
                  <th style={{ width: 140, textAlign: 'center' }}>
                    Expiry Date
                  </th>
                  <th
                    style={{ width: 105, textAlign: 'right', cursor: 'pointer', userSelect: 'none' }}
                    onClick={() => toggleSort('amount')}
                  >
                    Amount{renderSortArrow('amount')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredIngredients.length === 0 ? (
                  <tr>
                    <td colSpan={9} style={{ textAlign: 'center', padding: 28 }} className="muted">
                      No ingredients match your current filters.
                    </td>
                  </tr>
                ) : (
                  filteredIngredients.map((ing, idx) => {
                    const stock = getNetStockBalance(
                      batches,
                      ledger,
                      ing.id,
                      targetLocationId
                    );
                    const isLow = stock <= ing.reorderLevel;
                    const qtyIn = rowQtys[ing.id] || 0;
                    const oldRate = ing.costPerUnit;
                    const revisedRate = getEffectiveRate(ing);
                    const expiryVal = getEffectiveExpiry(ing.id);
                    const lineAmt = qtyIn * revisedRate;

                    const oldTotalQty = batches
                      .filter((b) => b.ingredientId === ing.id && b.qtyRemaining > 0)
                      .reduce((s, b) => s + b.qtyRemaining, 0);
                    const newAvgRate =
                      qtyIn > 0 && oldTotalQty + qtyIn > 0
                        ? Math.round(
                            ((oldTotalQty * oldRate + qtyIn * revisedRate) /
                              (oldTotalQty + qtyIn)) *
                              100
                          ) / 100
                        : revisedRate;
                    const rateChanged = Math.abs(revisedRate - oldRate) > 0.0001;

                    const menuPhoto =
                      isDirectMenu && isDirectMenuIngredientId(ing.id)
                        ? menuItems.find((m) => `direct-${m.id}` === ing.id)?.image
                        : undefined;

                    return (
                      <tr
                        key={ing.id}
                        className={
                          qtyIn > 0
                            ? 'demand-row-active'
                            : isLow
                            ? 'demand-row-low'
                            : ''
                        }
                      >
                        <td className="muted">{formatDoubleDigit(idx + 1)}</td>
                        <td>
                          <div className="row-actions" style={{ gap: 8, alignItems: 'center' }}>
                            {menuPhoto && (
                              <img
                                src={menuPhoto}
                                alt={ing.name}
                                style={{
                                  width: 28,
                                  height: 28,
                                  borderRadius: 6,
                                  objectFit: 'cover',
                                  flexShrink: 0,
                                }}
                              />
                            )}
                            <div>
                              <strong>{ing.name}</strong>
                              <div className="muted" style={{ fontSize: 11 }}>
                                {ing.category} • Reorder:{' '}
                                {formatDoubleDigit(toDisplayQty(ing.reorderLevel, ing.unit))}{' '}
                                {getDisplayUnit(ing.unit)}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="muted">{getDisplayUnit(ing.unit)}</td>
                        <td style={{ textAlign: 'center' }}>
                          <span className={`pill ${isLow ? 'pill-red' : 'pill-green'}`}>
                            {formatDoubleDigit(toDisplayQty(stock, ing.unit))}{' '}
                            {getDisplayUnit(ing.unit)}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }} className="muted">
                          ₹{toDisplayRate(oldRate, ing.unit).toFixed(2)}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <DecimalQtyInput
                            baseQty={qtyIn}
                            unit={ing.unit}
                            inputRef={(el) => {
                              qtyInputRefs.current[ing.id] = el;
                            }}
                            style={{
                              width: 88,
                              textAlign: 'center',
                              fontWeight: 700,
                              fontSize: 14.5,
                              borderColor: qtyIn > 0 ? '#16a34a' : undefined,
                            }}
                            onChangeBaseQty={(q) => setRowQty(ing.id, q)}
                          />
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <input
                            type="text"
                            inputMode="decimal"
                            className="input input-sm"
                            style={{
                              width: 98,
                              textAlign: 'right',
                              fontWeight: 700,
                              fontSize: 14.5,
                              borderColor: rateChanged ? '#2563eb' : undefined,
                            }}
                            value={
                              rowRateText[ing.id] ??
                              toDisplayRate(revisedRate, ing.unit).toFixed(2)
                            }
                            onChange={(e) => {
                              const raw = e.target.value.replace(/[^0-9.]/g, '');
                              const parts = raw.split('.');
                              const clean =
                                parts.length > 2
                                  ? `${parts[0]}.${parts.slice(1).join('')}`
                                  : raw;
                              setRowRateText((prev) => ({ ...prev, [ing.id]: clean }));
                              setRowRates((prev) => ({
                                ...prev,
                                [ing.id]: toBaseRate(
                                  Math.max(0, parseFloat(clean) || 0),
                                  ing.unit
                                ),
                              }));
                            }}
                            onBlur={(e) => {
                              const dispNum = Number(
                                Math.max(0, parseFloat(e.target.value) || 0).toFixed(2)
                              );
                              setRowRates((prev) => ({
                                ...prev,
                                [ing.id]: toBaseRate(dispNum, ing.unit),
                              }));
                              setRowRateText((prev) => ({
                                ...prev,
                                [ing.id]: dispNum.toFixed(2),
                              }));
                            }}
                          />
                          {qtyIn > 0 && rateChanged && (
                            <div style={{ fontSize: 10.5, color: '#2563eb', fontWeight: 600, marginTop: 2 }}>
                              Avg: ₹{toDisplayRate(newAvgRate, ing.unit).toFixed(2)}
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="date"
                            className="input input-sm"
                            style={{ width: 145, fontSize: 13.5, fontWeight: 600 }}
                            value={expiryVal}
                            onChange={(e) =>
                              setRowExpiries((prev) => ({
                                ...prev,
                                [ing.id]: e.target.value,
                              }))
                            }
                          />
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <strong className={lineAmt > 0 ? 'text-green' : 'muted'}>
                            {lineAmt > 0 ? formatCurrency(lineAmt) : '—'}
                          </strong>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right Sidebar: GRN Summary & Submit */}
        <aside className="demand-status-sidebar">
          <div
            className="card kpi-card"
            style={{ borderColor: '#bbf7d0', background: '#f0fdf4' }}
          >
            <div className="muted">
              GRN Total Amount ({selectedCount} items)
            </div>
            <div className="kpi-value text-green">
              {formatCurrency(totalReceiveAmount)}
            </div>
          </div>

          <div className="card pad-md stack-md">
            <div className="row-actions" style={{ justifyContent: 'space-between' }}>
              <h3>Receive List ({selectedCount})</h3>
              {selectedCount > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setRowQtys({});
                    setRowRates({});
                    setRowRateText({});
                    setRowExpiries({});
                  }}
                >
                  Clear
                </button>
              )}
            </div>

            {selectedCount === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                Enter Qty In, Revised Rate, and Expiry Date in any row to add batches to this GRN.
              </p>
            ) : (
              <div className="stack-sm" style={{ maxHeight: 280, overflowY: 'auto' }}>
                {selectedItems.map(({ ing, qty, expiry, amount }) => (
                  <div
                    key={ing.id}
                    className="split-stat"
                    style={{
                      fontSize: 12.5,
                      alignItems: 'flex-start',
                      borderBottom: '1px dashed #e2e8f0',
                      paddingBottom: 6,
                    }}
                  >
                    <div>
                      <strong>{ing.name}</strong>
                      <div className="muted" style={{ fontSize: 11 }}>
                        +{toDisplayQty(qty, ing.unit)} {getDisplayUnit(ing.unit)} • Exp:{' '}
                        {expiry}
                      </div>
                    </div>
                    <div className="row-actions" style={{ gap: 6, alignItems: 'center' }}>
                      <strong>{formatCurrency(amount)}</strong>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ padding: '2px 4px' }}
                        onClick={() => setRowQty(ing.id, 0)}
                        title="Remove item"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="stack-xs" style={{ fontSize: 12, padding: '8px 10px', background: '#f8fafc', borderRadius: 8, border: '1px solid #e2e8f0' }}>
              <div className="split-stat">
                <span className="muted">Date Received</span>
                <strong>{dateOfReceived}</strong>
              </div>
              <div className="split-stat">
                <span className="muted">Vendor</span>
                <strong>
                  {selectedVendorId === 'custom'
                    ? customVendorName.trim() || 'Direct Purchase'
                    : vendors.find((v) => v.id === selectedVendorId)?.name || '—'}
                </strong>
              </div>
              {invoiceChallanNo.trim() && (
                <div className="split-stat">
                  <span className="muted">Invoice / Challan</span>
                  <strong>{invoiceChallanNo.trim()}</strong>
                </div>
              )}
            </div>

            <label className="field">
              <span style={{ fontSize: 12, fontWeight: 600 }}>
                Remarks / Note (Optional)
              </span>
              <input
                className="input input-sm"
                placeholder="e.g. Morning delivery, checked ok"
                value={grnNote}
                onChange={(e) => setGrnNote(e.target.value)}
              />
            </label>

            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%', justifyContent: 'center' }}
              disabled={selectedCount === 0}
              onClick={handleConfirmReceive}
            >
              <PackageCheck size={15} /> Confirm Receive Stock ({selectedCount})
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
};
