import React, { useMemo, useState } from 'react';
import {
  Check,
  PackageCheck,
  Plus,
  Search,
  Send,
  Truck,
  X,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import type { DemandOrder, Ingredient, Unit } from '../types';
import { formatCurrency, formatDateTime, getUsableStock } from '../utils/inventory';

interface DemandScreenProps {
  onShowToast: (msg: string) => void;
}

export const DemandScreen: React.FC<DemandScreenProps> = ({ onShowToast }) => {
  const {
    role,
    activeCounterId,
    locations,
    vendors,
    ingredients,
    batches,
    demands,
    addIngredient,
    createDemand,
    approveDemand,
    rejectDemand,
    dispatchDemand,
    receiveDemand,
    interTransfers = [],
    requestInterTransfer,
    acceptInterTransfer,
    approveInterTransfer,
    dispatchInterTransfer,
    receiveInterTransfer,
    rejectInterTransfer,
  } = usePos();

  const isCounter = role === 'Counter';
  const isManager = role === 'Manager' || role === 'Admin';
  const isWarehouse = role === 'Warehouse';

  // Counter tabs: 'new' | 'history' | 'transfer'
  const [counterTab, setCounterTab] = useState<'new' | 'history' | 'transfer'>('new');
  const [ingSearch, setIngSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'All' | Ingredient['category']>('All');

  // Row-level demand quantities keyed by ingredientId
  const [rowDemands, setRowDemands] = useState<Record<string, number>>({});

  // Manager / Warehouse tabs & filters
  const [managerTab, setManagerTab] = useState<'review' | 'new' | 'all' | 'transfer'>('review');
  const [selectedManagerDemandId, setSelectedManagerDemandId] = useState<string | null>(null);
  const [counterFilter, setCounterFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | DemandOrder['status']>('All');

  // Inline Counter-to-Counter Inter-Transfer state (NO modal!)
  const [trfFrom, setTrfFrom] = useState<string>(
    activeCounterId === 'counter-a' ? 'counter-b' : 'counter-a'
  );
  const [trfTo, setTrfTo] = useState<string>(activeCounterId || 'counter-a');
  const [rowTransfers, setRowTransfers] = useState<Record<string, number>>({});
  const [selectedTransferId, setSelectedTransferId] = useState<string | null>(null);
  const [trfReceiveQtyMap, setTrfReceiveQtyMap] = useState<
    Record<string, Record<string, number>>
  >({});

  const selectedTransfer = useMemo(
    () =>
      selectedTransferId
        ? interTransfers.find((t) => t.id === selectedTransferId) ?? null
        : null,
    [selectedTransferId, interTransfers]
  );

  // Add New Item modal (Counter)
  const [showNewIngModal, setShowNewIngModal] = useState(false);
  const [newIngName, setNewIngName] = useState('');
  const [newIngUnit, setNewIngUnit] = useState<Unit>('pcs');
  const [newIngCat, setNewIngCat] = useState<Ingredient['category']>('Frozen');
  const [newIngQty, setNewIngQty] = useState('10');

  // Manager Review / Edit / Approve / Dispatch modal
  const [reviewTarget, setReviewTarget] = useState<DemandOrder | null>(null);
  const [reviewSourceId, setReviewSourceId] = useState<string>('main-store');
  const [reviewQtys, setReviewQtys] = useState<Record<string, number>>({});
  const [reviewBatches, setReviewBatches] = useState<
    Record<string, { batchNo: string; expiryDate: string }>
  >({});
  const [reviewNote, setReviewNote] = useState('');

  // Counter Receive modal
  const [receiveTarget, setReceiveTarget] = useState<DemandOrder | null>(null);
  const [receiveQtys, setReceiveQtys] = useState<Record<string, number>>({});

  // Reject modal
  const [rejectTarget, setRejectTarget] = useState<DemandOrder | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const setTransferQty = (ingredientId: string, nextQty: number) => {
    const clean = Math.max(0, Number(nextQty) || 0);
    setRowTransfers((prev) => {
      if (clean === 0) {
        const copy = { ...prev };
        delete copy[ingredientId];
        return copy;
      }
      return { ...prev, [ingredientId]: clean };
    });
  };

  const selectedTransferCount = useMemo(
    () => Object.values(rowTransfers).filter((q) => q > 0).length,
    [rowTransfers]
  );

  const selectedTransferAmount = useMemo(
    () =>
      Object.entries(rowTransfers).reduce((sum, [id, qty]) => {
        if (!(qty > 0)) return sum;
        const ing = ingredients.find((i) => i.id === id);
        return sum + qty * (ing?.costPerUnit ?? 0);
      }, 0),
    [rowTransfers, ingredients]
  );

  const effectiveTrfTo = isCounter ? activeCounterId : trfTo;
  const effectiveTrfFrom =
    isCounter && trfFrom === effectiveTrfTo
      ? locations.find((l) => l.type === 'Counter' && l.id !== effectiveTrfTo)?.id || trfFrom
      : trfFrom;

  const handleRequestInterTransfer = () => {
    if (effectiveTrfFrom === effectiveTrfTo) {
      onShowToast('From and To locations must be different.');
      return;
    }
    const lines = Object.entries(rowTransfers)
      .filter(([, q]) => q > 0)
      .map(([ingredientId, qty]) => {
        const ing = ingredients.find((i) => i.id === ingredientId);
        return {
          ingredientId,
          ingredientName: ing?.name || ingredientId,
          unit: ing?.unit || ('pcs' as Unit),
          qty,
        };
      });
    if (lines.length === 0) {
      onShowToast('Enter Transfer Qty in at least one row first.');
      return;
    }
    requestInterTransfer(effectiveTrfFrom, effectiveTrfTo, lines);
    setRowTransfers({});
    onShowToast(
      isManager
        ? `Inter-transfer created (${lines.length} items) — ready for Manager approval.`
        : `Inter-transfer requested (${lines.length} items) — awaiting ${getLocationName(effectiveTrfFrom)} acceptance.`
    );
  };

  const categories = useMemo(
    () =>
      ['All', ...Array.from(new Set(ingredients.map((i) => i.category)))] as (
        | 'All'
        | Ingredient['category']
      )[],
    [ingredients]
  );

  const filteredIngredients = useMemo(
    () =>
      ingredients.filter((i) => {
        const catOk = catFilter === 'All' || i.category === catFilter;
        const searchOk = i.name.toLowerCase().includes(ingSearch.toLowerCase());
        return catOk && searchOk;
      }),
    [ingredients, catFilter, ingSearch]
  );

  const selectedDemandCount = useMemo(
    () => Object.values(rowDemands).filter((q) => q > 0).length,
    [rowDemands]
  );

  const selectedDemandAmount = useMemo(
    () =>
      Object.entries(rowDemands).reduce((sum, [id, qty]) => {
        if (!(qty > 0)) return sum;
        const ing = ingredients.find((i) => i.id === id);
        return sum + qty * (ing?.costPerUnit ?? 0);
      }, 0),
    [rowDemands, ingredients]
  );

  const setRowQty = (ingredientId: string, nextQty: number) => {
    const clean = Math.max(0, Number(nextQty) || 0);
    setRowDemands((prev) => {
      if (clean === 0) {
        const copy = { ...prev };
        delete copy[ingredientId];
        return copy;
      }
      return { ...prev, [ingredientId]: clean };
    });
  };

  const handleSendDemand = () => {
    const lines = Object.entries(rowDemands)
      .filter(([, qty]) => qty > 0)
      .map(([ingredientId, qty]) => {
        const ing = ingredients.find((i) => i.id === ingredientId);
        return {
          ingredientId,
          ingredientName: ing?.name || ingredientId,
          unit: ing?.unit || 'pcs',
          demandedQty: qty,
        };
      });
    if (lines.length === 0) {
      onShowToast('Enter Demand Qty in at least one row first.');
      return;
    }
    if (isManager) {
      createDemand(lines, false, 'main-store', 'warehouse');
      setRowDemands({});
      setManagerTab('all');
      onShowToast(`Demand sent to Warehouse (${lines.length} items).`);
      return;
    }
    createDemand(lines, false, activeCounterId, 'main-store');
    setRowDemands({});
    setCounterTab('history');
    onShowToast(`Demand sent to Manager (${lines.length} items).`);
  };

  const filteredDemands = useMemo(
    () =>
      demands.filter((d) => {
        if (isCounter && d.fromLocationId !== activeCounterId) return false;
        if (isWarehouse && d.supplySourceId !== 'warehouse') return false;
        if (!isCounter && counterFilter !== 'All' && d.fromLocationId !== counterFilter) {
          return false;
        }
        if (statusFilter !== 'All' && d.status !== statusFilter) return false;
        return true;
      }),
    [demands, isCounter, isWarehouse, activeCounterId, counterFilter, statusFilter]
  );

  const managerActionableDemands = useMemo(
    () =>
      demands.filter(
        (d) =>
          (!isWarehouse || d.supplySourceId === 'warehouse') &&
          (counterFilter === 'All' || d.fromLocationId === counterFilter) &&
          (d.status === 'Requested' || d.status === 'Approved')
      ),
    [demands, isWarehouse, counterFilter]
  );

  const activeManagerDemand = useMemo(() => {
    if (selectedManagerDemandId) {
      const found = filteredDemands.find((d) => d.id === selectedManagerDemandId);
      if (found) return found;
    }
    return managerActionableDemands[0] || filteredDemands[0] || null;
  }, [selectedManagerDemandId, managerActionableDemands, filteredDemands]);

  // Inline Manager review edits keyed by demandId
  const [inlineSourceMap, setInlineSourceMap] = useState<Record<string, string>>({});
  const [inlineNoteMap, setInlineNoteMap] = useState<Record<string, string>>({});
  const [inlineQtyMap, setInlineQtyMap] = useState<Record<string, Record<string, number>>>({});
  const [inlineBatchMap, setInlineBatchMap] = useState<
    Record<string, Record<string, { batchNo: string; expiryDate: string }>>
  >({});

  const getInlineSource = (d: DemandOrder) =>
    isWarehouse
      ? 'warehouse'
      : inlineSourceMap[d.id] || d.supplySourceId || 'main-store';

  const getInlineQty = (d: DemandOrder, ingredientId: string, fallback: number) =>
    inlineQtyMap[d.id]?.[ingredientId] ?? fallback;

  const setInlineQty = (demandId: string, ingredientId: string, val: number) => {
    setInlineQtyMap((prev) => ({
      ...prev,
      [demandId]: {
        ...(prev[demandId] || {}),
        [ingredientId]: Math.max(0, val),
      },
    }));
  };

  const getInlineBatch = (d: DemandOrder, ingredientId: string, defNo: string, defExp: string) =>
    inlineBatchMap[d.id]?.[ingredientId] || { batchNo: defNo, expiryDate: defExp };

  const setInlineBatch = (
    demandId: string,
    ingredientId: string,
    next: { batchNo: string; expiryDate: string }
  ) => {
    setInlineBatchMap((prev) => ({
      ...prev,
      [demandId]: {
        ...(prev[demandId] || {}),
        [ingredientId]: next,
      },
    }));
  };

  const [selectedHistoryDemandId, setSelectedHistoryDemandId] = useState<string | null>(null);
  const [inlineReceiveMap, setInlineReceiveMap] = useState<Record<string, Record<string, number>>>({});

  const activeHistoryDemand = useMemo(() => {
    if (selectedHistoryDemandId) {
      const found = filteredDemands.find((d) => d.id === selectedHistoryDemandId);
      if (found) return found;
    }
    return filteredDemands[0] || null;
  }, [selectedHistoryDemandId, filteredDemands]);

  const getInlineReceiveQty = (d: DemandOrder, ingredientId: string, fallback: number) =>
    inlineReceiveMap[d.id]?.[ingredientId] ?? fallback;

  const setInlineReceiveQty = (demandId: string, ingredientId: string, val: number) => {
    setInlineReceiveMap((prev) => ({
      ...prev,
      [demandId]: {
        ...(prev[demandId] || {}),
        [ingredientId]: Math.max(0, val),
      },
    }));
  };

  const getLocationName = (id?: string) =>
    locations.find((l) => l.id === id)?.name ||
    vendors.find((v) => v.id === id)?.name ||
    id ||
    'Main Store';

  const statusBadgeClass = (status: DemandOrder['status']) => {
    switch (status) {
      case 'Requested':
        return 'pill-amber';
      case 'Approved':
        return 'pill-blue';
      case 'Dispatched':
        return 'pill-blue';
      case 'Received':
      case 'Closed':
        return 'pill-green';
      case 'Rejected':
        return 'pill-red';
      default:
        return 'pill-slate';
    }
  };

  const counterTransferActionCount = useMemo(() => {
    if (!isCounter) {
      return interTransfers.filter((t) => t.status === 'Counter Accepted').length;
    }
    return interTransfers.filter(
      (t) =>
        (t.fromLocationId === activeCounterId &&
          (t.status === 'Pending Counter' || t.status === 'Manager Approved')) ||
        (t.toLocationId === activeCounterId && t.status === 'Dispatched')
    ).length;
  }, [interTransfers, isCounter, activeCounterId]);

  const activeCounterName =
    locations.find((l) => l.id === activeCounterId)?.name || activeCounterId;

  const counterDispatchedCount = useMemo(
    () =>
      demands.filter(
        (d) => d.fromLocationId === activeCounterId && d.status === 'Dispatched'
      ).length,
    [demands, activeCounterId]
  );

  return (
    <div className="page-container full-width">
      {/* Header */}
      <div className="page-header">
        <div>
          <h2>
            {isCounter ? `Demand Console — ${activeCounterName}` : 'Demand Management'}
          </h2>
          <p className="muted">
            {isCounter
              ? 'Enter Demand Qty in any row below and click Send Demand to request stock from Manager.'
              : 'Review incoming counter demands, edit quantities, approve & dispatch (auto-updates Manager & Counter inventory).'}
          </p>
        </div>

        <div className="row-actions" style={{ flexWrap: 'wrap' }}>
          {isCounter ? (
            <>
              <div className="period-tabs">
                <button
                  type="button"
                  className={`period-tab ${counterTab === 'new' ? 'active' : ''}`}
                  onClick={() => setCounterTab('new')}
                >
                  New Demand
                </button>
                <button
                  type="button"
                  className={`period-tab ${counterTab === 'history' ? 'active' : ''}`}
                  onClick={() => setCounterTab('history')}
                >
                  My Demands ({filteredDemands.length})
                  {counterDispatchedCount > 0 ? ` • ${counterDispatchedCount} Ready` : ''}
                </button>
                <button
                  type="button"
                  className={`period-tab ${counterTab === 'transfer' ? 'active' : ''}`}
                  onClick={() => setCounterTab('transfer')}
                >
                  Counter Transfer
                  {counterTransferActionCount > 0 ? ` (${counterTransferActionCount})` : ''}
                </button>
              </div>
              {counterTab === 'new' && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowNewIngModal(true)}
                  >
                    <Plus size={14} /> New Item
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={selectedDemandCount === 0}
                    onClick={handleSendDemand}
                  >
                    <Send size={14} /> Send Demand ({selectedDemandCount})
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <div className="period-tabs">
                <button
                  type="button"
                  className={`period-tab ${managerTab === 'review' ? 'active' : ''}`}
                  onClick={() => setManagerTab('review')}
                >
                  Review &amp; Dispatch ({managerActionableDemands.length})
                </button>
                {isManager && (
                  <button
                    type="button"
                    className={`period-tab ${managerTab === 'new' ? 'active' : ''}`}
                    onClick={() => setManagerTab('new')}
                  >
                    Request Warehouse
                  </button>
                )}
                <button
                  type="button"
                  className={`period-tab ${managerTab === 'all' ? 'active' : ''}`}
                  onClick={() => setManagerTab('all')}
                >
                  All Demands ({filteredDemands.length})
                </button>
                {isManager && (
                  <button
                    type="button"
                    className={`period-tab ${managerTab === 'transfer' ? 'active' : ''}`}
                    onClick={() => setManagerTab('transfer')}
                  >
                    Counter Transfer ({interTransfers.filter((t) => t.status === 'Counter Accepted').length})
                  </button>
                )}
              </div>
              {isManager && managerTab === 'new' && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={selectedDemandCount === 0}
                  onClick={handleSendDemand}
                >
                  <Send size={14} /> Send to Warehouse ({selectedDemandCount})
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* COUNTER / MANAGER-TO-WAREHOUSE VIEW: TAB 1 — LEFT CATEGORY SIDEBAR + BEAUTIFUL DEMAND TABLE */}
      {((isCounter && counterTab === 'new') || (isManager && managerTab === 'new')) && (
        <div className="demand-cat-layout">
          <aside className="pos-cat-rail demand-cat-rail" aria-label="Ingredient categories">
            {categories.map((c) => {
              const count =
                c === 'All'
                  ? ingredients.length
                  : ingredients.filter((i) => i.category === c).length;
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
                <button
                  key={c}
                  type="button"
                  className={`cat-rail-card ${catFilter === c ? 'active' : ''}`}
                  style={{ '--cat-tint': tints[c] || '#f8fafc' } as React.CSSProperties}
                  onClick={() => setCatFilter(c)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 6 }}>
                    <span className="cat-rail-label">{c}</span>
                    <span className="muted" style={{ fontSize: 11 }}>{count}</span>
                  </div>
                </button>
              );
            })}
          </aside>

          <div className="demand-table-main">
            <div className="stock-toolbar" style={{ marginBottom: 10 }}>
              <div className="search-box" style={{ maxWidth: 360, flex: 1 }}>
                <Search size={15} />
                <input
                  type="text"
                  placeholder="Search ingredients..."
                  value={ingSearch}
                  onChange={(e) => setIngSearch(e.target.value)}
                />
              </div>
              <span className="muted" style={{ fontSize: 12.5 }}>
                Showing <strong>{filteredIngredients.length}</strong> items •{' '}
                <strong className="text-green">{selectedDemandCount}</strong> selected for demand
              </span>
            </div>

            <div className="card table-card demand-pretty-wrap">
              <table className="data-table demand-pretty-table">
                <thead>
                  <tr>
                    <th style={{ width: 38 }}>#</th>
                    <th>Ingredient</th>
                    <th>Category</th>
                    <th>Unit</th>
                    <th style={{ textAlign: 'right' }}>Rate</th>
                    <th style={{ textAlign: 'center' }}>Stock</th>
                    <th style={{ textAlign: 'center' }}>Reorder</th>
                    <th style={{ width: 110, textAlign: 'center' }}>
                      Demand Qty
                    </th>
                    <th style={{ width: 100, textAlign: 'right' }}>
                      Amount
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredIngredients.map((ing, idx) => {
                    const stockLoc = isManager ? 'main-store' : activeCounterId;
                    const stock = getUsableStock(batches, ing.id, stockLoc);
                    const isLow = stock <= ing.reorderLevel;
                    const demandQty = rowDemands[ing.id] || 0;
                    const lineAmt = demandQty * ing.costPerUnit;

                    return (
                      <tr
                        key={ing.id}
                        className={
                          demandQty > 0
                            ? 'demand-row-active'
                            : isLow
                            ? 'demand-row-low'
                            : ''
                        }
                      >
                        <td className="muted">{idx + 1}</td>
                        <td>
                          <strong>{ing.name}</strong>
                        </td>
                        <td>
                          <span className="pill pill-slate">{ing.category}</span>
                        </td>
                        <td className="muted">{ing.unit}</td>
                        <td style={{ textAlign: 'right' }} className="muted">
                          {formatCurrency(ing.costPerUnit)}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className={`pill ${isLow ? 'pill-red' : 'pill-green'}`}>
                            {stock} {ing.unit}
                          </span>
                        </td>
                        <td style={{ textAlign: 'center' }} className="muted">
                          {ing.reorderLevel} {ing.unit}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="text"
                            inputMode="decimal"
                            className="input input-sm"
                            style={{
                              width: 80,
                              textAlign: 'center',
                              fontWeight: 700,
                            }}
                            value={demandQty || ''}
                            placeholder="0"
                            onChange={(e) => {
                              const raw = e.target.value.replace(/[^0-9.]/g, '');
                              setRowQty(ing.id, parseFloat(raw) || 0);
                            }}
                          />
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <strong className={lineAmt > 0 ? 'text-green' : 'muted'}>
                            {lineAmt > 0 ? formatCurrency(lineAmt) : '—'}
                          </strong>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right Sidebar: Demand Amount Summary & Live Status */}
          <aside className="demand-status-sidebar">
            <div className="card kpi-card" style={{ borderColor: '#bbf7d0', background: '#f0fdf4' }}>
              <div className="muted">Demand Placed Amount ({selectedDemandCount} items)</div>
              <div className="kpi-value text-green">
                {formatCurrency(selectedDemandAmount)}
              </div>
            </div>

            <div className="card pad-md stack-md">
              <div className="row-actions" style={{ justifyContent: 'space-between' }}>
                <h3>Demand Cart ({selectedDemandCount})</h3>
                {selectedDemandCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setRowDemands({})}
                  >
                    Clear
                  </button>
                )}
              </div>

              {selectedDemandCount === 0 ? (
                <p className="muted" style={{ margin: 0 }}>
                  Enter Demand Qty in any row to build your request.
                </p>
              ) : (
                <div className="stack-sm" style={{ maxHeight: 220, overflowY: 'auto' }}>
                  {Object.entries(rowDemands)
                    .filter(([, q]) => q > 0)
                    .map(([id, qty]) => {
                      const ing = ingredients.find((i) => i.id === id);
                      const amt = qty * (ing?.costPerUnit ?? 0);
                      return (
                        <div key={id} className="split-stat" style={{ fontSize: 12.5 }}>
                          <span>
                            {ing?.name || id}{' '}
                            <span className="muted">
                              ({qty} {ing?.unit})
                            </span>
                          </span>
                          <strong>{formatCurrency(amt)}</strong>
                        </div>
                      );
                    })}
                </div>
              )}

              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%', justifyContent: 'center' }}
                disabled={selectedDemandCount === 0}
                onClick={handleSendDemand}
              >
                <Send size={14} /> Send Demand ({selectedDemandCount})
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* MANAGER / WAREHOUSE VIEW: 3-COLUMN REVIEW & DISPATCH (MATCHING COUNTER UI) */}
      {!isCounter && managerTab === 'review' && (
        <div className="demand-cat-layout">
          {/* Left Sidebar: Demands List */}
          <aside className="pos-cat-rail demand-cat-rail" aria-label="Incoming demands">
            {(filteredDemands.length === 0 ? [] : filteredDemands).map((d) => {
              const isSelected = activeManagerDemand?.id === d.id;
              const tint =
                d.status === 'Requested'
                  ? '#fef3c7'
                  : d.status === 'Approved'
                  ? '#e0f2fe'
                  : d.status === 'Dispatched'
                  ? '#ede9fe'
                  : d.status === 'Received' || d.status === 'Closed'
                  ? '#dcfce7'
                  : '#ffe4e6';
              return (
                <button
                  key={d.id}
                  type="button"
                  className={`cat-rail-card ${isSelected ? 'active' : ''}`}
                  style={{ '--cat-tint': tint } as React.CSSProperties}
                  onClick={() => setSelectedManagerDemandId(d.id)}
                >
                  <div style={{ width: '100%' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                      <span className="cat-rail-label">{d.demandNo}</span>
                      <span className="muted" style={{ fontSize: 10.5 }}>{d.lines.length}</span>
                    </div>
                    <div className="muted" style={{ fontSize: 10.5, marginTop: 2 }}>
                      {getLocationName(d.fromLocationId).split(' (')[0]} • {d.status}
                    </div>
                  </div>
                </button>
              );
            })}
            {filteredDemands.length === 0 && (
              <div className="muted" style={{ fontSize: 12, padding: 8 }}>
                No demands yet.
              </div>
            )}
          </aside>

          {/* Center: Beautiful Pretty Table for Selected Demand */}
          <div className="demand-table-main">
            {!activeManagerDemand ? (
              <div className="card pad-lg muted" style={{ textAlign: 'center' }}>
                No demands available to review.
              </div>
            ) : (() => {
              const d = activeManagerDemand;
              const srcId = getInlineSource(d);
              const canEdit = d.status === 'Requested' || d.status === 'Approved';
              const defExp = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
              const defBatch = `DSP-${d.demandNo.slice(-3)}`;

              return (
                <>
                  <div className="stock-toolbar" style={{ marginBottom: 10 }}>
                    <div className="row-actions" style={{ gap: 8 }}>
                      <strong>{d.demandNo}</strong>
                      <span className="pill pill-slate">{getLocationName(d.fromLocationId)}</span>
                      <span className={`pill ${statusBadgeClass(d.status)}`}>{d.status}</span>
                    </div>
                    <span className="muted" style={{ fontSize: 12 }}>
                      {formatDateTime(d.createdAt)}
                    </span>
                  </div>

                  <div className="card table-card demand-pretty-wrap">
                    <table className="data-table demand-pretty-table">
                      <thead>
                        <tr>
                          <th style={{ width: 34 }}>#</th>
                          <th>Ingredient</th>
                          <th>Category</th>
                          <th>Unit</th>
                          <th style={{ textAlign: 'right' }}>Rate</th>
                          <th style={{ textAlign: 'center' }}>Source Stock</th>
                          <th style={{ textAlign: 'center' }}>Demanded</th>
                          <th style={{ width: 105, textAlign: 'center' }}>Approve Qty</th>
                          <th style={{ width: 95, textAlign: 'center' }}>Recd Qty</th>
                          <th style={{ textAlign: 'right' }}>Amount</th>
                          <th>Batch</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.lines.map((l, idx) => {
                          const ing = ingredients.find((i) => i.id === l.ingredientId);
                          const srcStock = getUsableStock(batches, l.ingredientId, srcId);
                          const qty = getInlineQty(
                            d,
                            l.ingredientId,
                            l.dispatchedQty ?? l.approvedQty ?? l.demandedQty
                          );
                          const lineAmt = qty * (ing?.costPerUnit ?? 0);
                          const bInfo = getInlineBatch(
                            d,
                            l.ingredientId,
                            l.batchNo || defBatch,
                            l.expiryDate || defExp
                          );

                          return (
                            <tr key={l.ingredientId}>
                              <td className="muted">{idx + 1}</td>
                              <td>
                                <strong>{ing?.name ?? l.ingredientId}</strong>
                              </td>
                              <td>
                                <span className="pill pill-slate">{ing?.category ?? '—'}</span>
                              </td>
                              <td className="muted">{ing?.unit ?? l.unit}</td>
                              <td style={{ textAlign: 'right' }} className="muted">
                                {formatCurrency(ing?.costPerUnit ?? 0)}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                {locations.some((loc) => loc.id === srcId)
                                  ? `${srcStock} ${ing?.unit ?? ''}`
                                  : 'Vendor'}
                              </td>
                              <td style={{ textAlign: 'center' }}>{l.demandedQty}</td>
                              <td style={{ textAlign: 'center' }}>
                                {canEdit ? (
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    className="input input-sm"
                                    style={{
                                      width: 78,
                                      textAlign: 'center',
                                      fontWeight: 700,
                                    }}
                                    value={qty || ''}
                                    placeholder="0"
                                    onChange={(e) => {
                                      const raw = e.target.value.replace(/[^0-9.]/g, '');
                                      setInlineQty(d.id, l.ingredientId, parseFloat(raw) || 0);
                                    }}
                                  />
                                ) : (
                                  <strong>{qty}</strong>
                                )}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                {l.receivedQty === undefined ? (
                                  <span className="muted">—</span>
                                ) : (() => {
                                  const expectedQty = l.dispatchedQty ?? l.approvedQty ?? l.demandedQty;
                                  const diff = Number((l.receivedQty - expectedQty).toFixed(2));
                                  const isMatch = diff === 0;
                                  return (
                                    <span className={`pill ${isMatch ? 'pill-green' : 'pill-red'}`}>
                                      {l.receivedQty}
                                      {!isMatch ? ` (${diff > 0 ? `+${diff}` : diff})` : ''}
                                    </span>
                                  );
                                })()}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <strong className={lineAmt > 0 ? 'text-green' : 'muted'}>
                                  {lineAmt > 0 ? formatCurrency(lineAmt) : '—'}
                                </strong>
                              </td>
                              <td>
                                {canEdit ? (
                                  <input
                                    className="input input-sm"
                                    style={{ width: 84 }}
                                    value={bInfo.batchNo}
                                    onChange={(e) =>
                                      setInlineBatch(d.id, l.ingredientId, {
                                        ...bInfo,
                                        batchNo: e.target.value,
                                      })
                                    }
                                  />
                                ) : (
                                  <span className="muted">{l.batchNo || '—'}</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              );
            })()}
          </div>

          {/* Right Sidebar: Total Amount & Approve / Dispatch Controls */}
          <aside className="demand-status-sidebar">
            {activeManagerDemand && (() => {
              const d = activeManagerDemand;
              const srcId = getInlineSource(d);
              const noteVal = inlineNoteMap[d.id] ?? (d.managerNote || '');
              const canEdit = d.status === 'Requested' || d.status === 'Approved';
              const defExp = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
              const defBatch = `DSP-${d.demandNo.slice(-3)}`;

              const totalAmt = d.lines.reduce((sum, l) => {
                const ing = ingredients.find((i) => i.id === l.ingredientId);
                const q = getInlineQty(
                  d,
                  l.ingredientId,
                  l.dispatchedQty ?? l.approvedQty ?? l.demandedQty
                );
                return sum + q * (ing?.costPerUnit ?? 0);
              }, 0);

              const buildQtyMap = () => {
                const map: Record<string, number> = {};
                for (const l of d.lines) {
                  map[l.ingredientId] = getInlineQty(
                    d,
                    l.ingredientId,
                    l.approvedQty ?? l.demandedQty
                  );
                }
                return map;
              };

              return (
                <>
                  <div className="card kpi-card" style={{ borderColor: '#bbf7d0', background: '#f0fdf4' }}>
                    <div className="muted">
                      Demand Amount ({d.lines.length} items)
                    </div>
                    <div className="kpi-value text-green">
                      {formatCurrency(totalAmt)}
                    </div>
                  </div>

                  <div className="card pad-md stack-md">
                    <h3>Dispatch Controls</h3>
                    <label className="field">
                      <span>Supply Source (Deduct Stock)</span>
                      <select
                        className="input input-sm"
                        disabled={!canEdit || isWarehouse}
                        value={srcId}
                        onChange={(e) =>
                          setInlineSourceMap((p) => ({ ...p, [d.id]: e.target.value }))
                        }
                      >
                        {locations
                          .filter((l) =>
                            isWarehouse ? l.id === 'warehouse' : l.type !== 'Counter'
                          )
                          .map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name} ({l.type})
                            </option>
                          ))}
                        {!isWarehouse &&
                          vendors.map((v) => (
                            <option key={v.id} value={v.id}>
                              Vendor: {v.name}
                            </option>
                          ))}
                      </select>
                    </label>

                    <label className="field">
                      <span>Manager Note</span>
                      <input
                        className="input input-sm"
                        disabled={!canEdit}
                        placeholder="Optional note..."
                        value={noteVal}
                        onChange={(e) =>
                          setInlineNoteMap((p) => ({ ...p, [d.id]: e.target.value }))
                        }
                      />
                    </label>

                    {canEdit ? (
                      <div className="stack-sm">
                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ width: '100%', justifyContent: 'center' }}
                          onClick={() => {
                            const qtys = buildQtyMap();
                            if (isManager || isWarehouse) {
                              approveDemand(d.id, qtys, noteVal.trim() || undefined, srcId);
                            }
                            const dispatchLines = d.lines.map((l) => {
                              const bInfo = getInlineBatch(
                                d,
                                l.ingredientId,
                                l.batchNo || defBatch,
                                l.expiryDate || defExp
                              );
                              return {
                                ingredientId: l.ingredientId,
                                dispatchedQty: qtys[l.ingredientId] ?? 0,
                                batchNo: bInfo.batchNo,
                                expiryDate: bInfo.expiryDate,
                              };
                            });
                            dispatchDemand(d.id, dispatchLines);
                            onShowToast(
                              `${d.demandNo} approved & dispatched (source inventory deducted).`
                            );
                          }}
                        >
                          <Truck size={14} /> Approve &amp; Dispatch
                        </button>

                        {(isManager || isWarehouse) && d.status === 'Requested' && (
                          <div className="grid-2">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                approveDemand(
                                  d.id,
                                  buildQtyMap(),
                                  noteVal.trim() || undefined,
                                  srcId
                                );
                                onShowToast(`${d.demandNo} approved.`);
                              }}
                            >
                              <Check size={14} /> Approve
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => {
                                setRejectTarget(d);
                                setRejectReason('');
                              }}
                            >
                              <X size={14} /> Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="muted" style={{ fontSize: 12.5 }}>
                        Status: <strong>{d.status}</strong>
                      </div>
                    )}
                  </div>
                </>
              );
            })()}
          </aside>
        </div>
      )}

      {/* ALL DEMANDS / MY DEMANDS 3-COLUMN VIEW (MATCHING NEW DEMAND & MANAGER UI) */}
      {((!isCounter && managerTab === 'all') || (isCounter && counterTab === 'history')) && (
        <>
          <div className="stock-toolbar" style={{ marginBottom: 12 }}>
            {!isCounter && (
              <div className="category-pills">
                <button
                  type="button"
                  className={`cat-pill ${counterFilter === 'All' ? 'active' : ''}`}
                  onClick={() => setCounterFilter('All')}
                >
                  All Counters
                </button>
                {locations
                  .filter((l) => l.type === 'Counter')
                  .map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`cat-pill ${counterFilter === c.id ? 'active' : ''}`}
                      onClick={() => setCounterFilter(c.id)}
                    >
                      {c.name}
                    </button>
                  ))}
              </div>
            )}

            <div className="category-pills">
              {(
                ['All', 'Requested', 'Approved', 'Dispatched', 'Received', 'Rejected'] as const
              ).map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`cat-pill ${statusFilter === st ? 'active' : ''}`}
                  onClick={() => setStatusFilter(st)}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="demand-cat-layout">
            {/* Left Sidebar: Demands List */}
            <aside className="pos-cat-rail demand-cat-rail" aria-label="Demands list">
              {filteredDemands.map((d) => {
                const isSelected = activeHistoryDemand?.id === d.id;
                const tint =
                  d.status === 'Requested'
                    ? '#fef3c7'
                    : d.status === 'Approved'
                    ? '#e0f2fe'
                    : d.status === 'Dispatched'
                    ? '#ede9fe'
                    : d.status === 'Received' || d.status === 'Closed'
                    ? '#dcfce7'
                    : '#ffe4e6';
                return (
                  <button
                    key={d.id}
                    type="button"
                    className={`cat-rail-card ${isSelected ? 'active' : ''}`}
                    style={{ '--cat-tint': tint } as React.CSSProperties}
                    onClick={() => setSelectedHistoryDemandId(d.id)}
                  >
                    <div style={{ width: '100%' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                        <span className="cat-rail-label">{d.demandNo}</span>
                        <span className="muted" style={{ fontSize: 10.5 }}>{d.lines.length}</span>
                      </div>
                      <div className="muted" style={{ fontSize: 10.5, marginTop: 2 }}>
                        {!isCounter ? `${getLocationName(d.fromLocationId).split(' (')[0]} • ` : ''}
                        {d.status}
                      </div>
                    </div>
                  </button>
                );
              })}
              {filteredDemands.length === 0 && (
                <div className="muted" style={{ fontSize: 12, padding: 8 }}>
                  No demands found.
                </div>
              )}
            </aside>

            {/* Center: Beautiful Pretty Table for Selected Demand */}
            <div className="demand-table-main">
              {!activeHistoryDemand ? (
                <div className="card pad-lg muted" style={{ textAlign: 'center' }}>
                  No demands match the selected filter.
                </div>
              ) : (() => {
                const d = activeHistoryDemand;
                const canReceive =
                  d.status === 'Dispatched' &&
                  ((isCounter && d.fromLocationId === activeCounterId) ||
                    (isManager && d.fromLocationId === 'main-store'));

                return (
                  <>
                    <div className="stock-toolbar" style={{ marginBottom: 10 }}>
                      <div className="row-actions" style={{ gap: 8 }}>
                        <strong>{d.demandNo}</strong>
                        <span className="pill pill-slate">{getLocationName(d.supplySourceId)}</span>
                        <span className={`pill ${statusBadgeClass(d.status)}`}>{d.status}</span>
                      </div>
                      <span className="muted" style={{ fontSize: 12 }}>
                        {formatDateTime(d.createdAt)}
                      </span>
                    </div>

                    <div className="card table-card demand-pretty-wrap">
                      <table className="data-table demand-pretty-table">
                        <thead>
                          <tr>
                            <th style={{ width: 34 }}>#</th>
                            <th>Ingredient</th>
                            <th>Category</th>
                            <th>Unit</th>
                            <th style={{ textAlign: 'right' }}>Rate</th>
                            <th style={{ textAlign: 'center' }}>Demanded</th>
                            <th style={{ textAlign: 'center' }}>Dispatched</th>
                            <th style={{ width: 110, textAlign: 'center' }}>Received Qty</th>
                            <th style={{ textAlign: 'right' }}>Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {d.lines.map((l, idx) => {
                            const ing = ingredients.find((i) => i.id === l.ingredientId);
                            const dispQty = l.dispatchedQty ?? l.approvedQty ?? 0;
                            const recQty = canReceive
                              ? getInlineReceiveQty(d, l.ingredientId, dispQty)
                              : l.receivedQty ?? dispQty;
                            const lineAmt =
                              (canReceive ? recQty : l.receivedQty ?? l.dispatchedQty ?? l.approvedQty ?? l.demandedQty) *
                              (ing?.costPerUnit ?? 0);

                            return (
                              <tr key={l.ingredientId}>
                                <td className="muted">{idx + 1}</td>
                                <td>
                                  <strong>{ing?.name ?? l.ingredientId}</strong>
                                </td>
                                <td>
                                  <span className="pill pill-slate">{ing?.category ?? '—'}</span>
                                </td>
                                <td className="muted">{ing?.unit ?? l.unit}</td>
                                <td style={{ textAlign: 'right' }} className="muted">
                                  {formatCurrency(ing?.costPerUnit ?? 0)}
                                </td>
                                <td style={{ textAlign: 'center' }}>{l.demandedQty}</td>
                                <td style={{ textAlign: 'center' }}>{l.dispatchedQty ?? '—'}</td>
                                <td style={{ textAlign: 'center' }}>
                                  {canReceive ? (
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      className="input input-sm"
                                      style={{
                                        width: 80,
                                        textAlign: 'center',
                                        fontWeight: 700,
                                      }}
                                      value={recQty || ''}
                                      placeholder="0"
                                      onChange={(e) => {
                                        const raw = e.target.value.replace(/[^0-9.]/g, '');
                                        setInlineReceiveQty(
                                          d.id,
                                          l.ingredientId,
                                          parseFloat(raw) || 0
                                        );
                                      }}
                                    />
                                  ) : (
                                    <strong>{l.receivedQty ?? '—'}</strong>
                                  )}
                                </td>
                                <td style={{ textAlign: 'right' }}>
                                  <strong className={lineAmt > 0 ? 'text-green' : 'muted'}>
                                    {lineAmt > 0 ? formatCurrency(lineAmt) : '—'}
                                  </strong>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                );
              })()}
            </div>

            {/* Right Sidebar: Demand Amount Summary & Receive Controls */}
            <aside className="demand-status-sidebar">
              {activeHistoryDemand && (() => {
                const d = activeHistoryDemand;
                const canReceive =
                  d.status === 'Dispatched' &&
                  ((isCounter && d.fromLocationId === activeCounterId) ||
                    (isManager && d.fromLocationId === 'main-store'));
                const totalAmt = d.lines.reduce((sum, l) => {
                  const ing = ingredients.find((i) => i.id === l.ingredientId);
                  const dispQty = l.dispatchedQty ?? l.approvedQty ?? 0;
                  const q = canReceive
                    ? getInlineReceiveQty(d, l.ingredientId, dispQty)
                    : l.receivedQty ?? l.dispatchedQty ?? l.approvedQty ?? l.demandedQty;
                  return sum + q * (ing?.costPerUnit ?? 0);
                }, 0);

                return (
                  <>
                    <div className="card kpi-card" style={{ borderColor: '#bbf7d0', background: '#f0fdf4' }}>
                      <div className="muted">
                        Demand Amount ({d.lines.length} items)
                      </div>
                      <div className="kpi-value text-green">
                        {formatCurrency(totalAmt)}
                      </div>
                    </div>

                    <div className="card pad-md stack-md">
                      <h3>Demand Details</h3>
                      <div className="stack-sm">
                        <div className="split-stat">
                          <span>Demand No</span>
                          <strong>{d.demandNo}</strong>
                        </div>
                        <div className="split-stat">
                          <span>Status</span>
                          <span className={`pill ${statusBadgeClass(d.status)}`}>{d.status}</span>
                        </div>
                        <div className="split-stat">
                          <span>Supply Source</span>
                          <strong>{getLocationName(d.supplySourceId)}</strong>
                        </div>
                        <div className="split-stat">
                          <span>Created</span>
                          <span className="muted">{formatDateTime(d.createdAt)}</span>
                        </div>
                      </div>

                      {d.managerNote && (
                        <div className="muted" style={{ fontSize: 12 }}>
                          Manager Note: <strong>{d.managerNote}</strong>
                        </div>
                      )}
                      {d.rejectReason && (
                        <div className="text-red" style={{ fontSize: 12 }}>
                          Rejected: <strong>{d.rejectReason}</strong>
                        </div>
                      )}

                      {canReceive && (
                        <button
                          type="button"
                          className="btn btn-success"
                          style={{ width: '100%', justifyContent: 'center' }}
                          onClick={() => {
                            const recMap: Record<string, number> = {};
                            for (const l of d.lines) {
                              const dispQty = l.dispatchedQty ?? l.approvedQty ?? 0;
                              recMap[l.ingredientId] = getInlineReceiveQty(
                                d,
                                l.ingredientId,
                                dispQty
                              );
                            }
                            receiveDemand(d.id, recMap);
                            onShowToast(
                              `${d.demandNo} received — Counter inventory updated!`
                            );
                          }}
                        >
                          <PackageCheck size={15} /> Confirm Receive &amp; Update Stock
                        </button>
                      )}
                    </div>
                  </>
                );
              })()}
            </aside>
          </div>
        </>
      )}

      {/* Manager Review / Edit / Approve & Dispatch Modal */}
      {reviewTarget && (() => {
        const totalApproveAmt = reviewTarget.lines.reduce((sum, l) => {
          const ing = ingredients.find((i) => i.id === l.ingredientId);
          const q = reviewQtys[l.ingredientId] ?? l.demandedQty;
          return sum + q * (ing?.costPerUnit ?? 0);
        }, 0);

        return (
        <div
          className="modal-backdrop"
          onClick={() => setReviewTarget(null)}
        >
          <div
            className="modal-card"
            style={{ width: 'min(1060px, 96vw)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h3>
                  Review &amp; Dispatch — {reviewTarget.demandNo} (
                  {getLocationName(reviewTarget.fromLocationId)})
                </h3>
                <span className="muted">
                  Enter Approve / Dispatch Qty in each row, then Approve &amp; Dispatch to deduct source stock.
                </span>
              </div>
              <div className="row-actions" style={{ gap: 10 }}>
                <span className="pill pill-green" style={{ fontSize: 13, padding: '5px 12px' }}>
                  Total: <strong>{formatCurrency(totalApproveAmt)}</strong>
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setReviewTarget(null)}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="grid-2" style={{ marginBottom: 12 }}>
              <label className="field">
                <span>Supply Source (Deduct Stock From)</span>
                <select
                  className="input"
                  value={reviewSourceId}
                  onChange={(e) => setReviewSourceId(e.target.value)}
                >
                  {locations
                    .filter((l) => l.type !== 'Counter')
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({l.type})
                      </option>
                    ))}
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      Vendor: {v.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Manager Note (optional)</span>
                <input
                  className="input"
                  placeholder="e.g. Adjusted as per store stock"
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                />
              </label>
            </div>

            <div className="demand-pretty-wrap" style={{ maxHeight: '50vh', overflow: 'auto' }}>
              <table className="data-table compact demand-pretty-table">
                <thead>
                  <tr>
                    <th style={{ width: 34 }}>#</th>
                    <th>Ingredient</th>
                    <th>Category</th>
                    <th>Unit</th>
                    <th align="right">Rate</th>
                    <th align="right">Source Stock</th>
                    <th align="right">Demanded</th>
                    <th align="center" style={{ width: 110 }}>Approve Qty</th>
                    <th align="right">Amount</th>
                    <th>Batch No</th>
                    <th>Expiry</th>
                  </tr>
                </thead>
                <tbody>
                  {reviewTarget.lines.map((l, idx) => {
                    const ing = ingredients.find((i) => i.id === l.ingredientId);
                    const sourceStock = getUsableStock(
                      batches,
                      l.ingredientId,
                      reviewSourceId
                    );
                    const qty = reviewQtys[l.ingredientId] ?? l.demandedQty;
                    const lineAmt = qty * (ing?.costPerUnit ?? 0);
                    const batchInfo = reviewBatches[l.ingredientId] || {
                      batchNo: '',
                      expiryDate: '',
                    };

                    return (
                      <tr key={l.ingredientId} className={qty > 0 ? 'demand-row-active' : ''}>
                        <td className="muted">{idx + 1}</td>
                        <td>
                          <strong>{ing?.name ?? l.ingredientId}</strong>
                        </td>
                        <td>
                          <span className="pill pill-slate">{ing?.category ?? '—'}</span>
                        </td>
                        <td className="muted">{ing?.unit ?? '—'}</td>
                        <td align="right" className="muted">
                          {formatCurrency(ing?.costPerUnit ?? 0)}
                        </td>
                        <td align="right">
                          {locations.some((loc) => loc.id === reviewSourceId)
                            ? `${sourceStock} ${ing?.unit ?? ''}`
                            : 'Vendor'}
                        </td>
                        <td align="right">{l.demandedQty}</td>
                        <td align="center">
                          <input
                            type="text"
                            inputMode="decimal"
                            className="input input-sm"
                            style={{
                              width: 78,
                              textAlign: 'center',
                              fontWeight: 700,
                            }}
                            value={qty || ''}
                            placeholder="0"
                            onChange={(e) => {
                              const raw = e.target.value.replace(/[^0-9.]/g, '');
                              setReviewQtys((p) => ({
                                ...p,
                                [l.ingredientId]: Math.max(0, parseFloat(raw) || 0),
                              }));
                            }}
                          />
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <strong className={lineAmt > 0 ? 'text-green' : 'muted'}>
                            {lineAmt > 0 ? formatCurrency(lineAmt) : '—'}
                          </strong>
                        </td>
                        <td>
                          <input
                            className="input input-sm"
                            style={{ width: 90 }}
                            value={batchInfo.batchNo}
                            onChange={(e) =>
                              setReviewBatches((p) => ({
                                ...p,
                                [l.ingredientId]: {
                                  ...batchInfo,
                                  batchNo: e.target.value,
                                },
                              }))
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="date"
                            className="input input-sm"
                            value={batchInfo.expiryDate}
                            onChange={(e) =>
                              setReviewBatches((p) => ({
                                ...p,
                                [l.ingredientId]: {
                                  ...batchInfo,
                                  expiryDate: e.target.value,
                                },
                              }))
                            }
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setReviewTarget(null)}
              >
                Cancel
              </button>
              {isManager && reviewTarget.status === 'Requested' && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    approveDemand(
                      reviewTarget.id,
                      reviewQtys,
                      reviewNote.trim() || undefined,
                      reviewSourceId
                    );
                    onShowToast(`${reviewTarget.demandNo} approved.`);
                    setReviewTarget(null);
                  }}
                >
                  <Check size={14} /> Approve Only
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  if (isManager) {
                    approveDemand(
                      reviewTarget.id,
                      reviewQtys,
                      reviewNote.trim() || undefined,
                      reviewSourceId
                    );
                  }
                  const dispatchLines = reviewTarget.lines.map((l) => ({
                    ingredientId: l.ingredientId,
                    dispatchedQty: reviewQtys[l.ingredientId] ?? 0,
                    batchNo:
                      reviewBatches[l.ingredientId]?.batchNo ||
                      `DSP-${reviewTarget.demandNo.slice(-3)}`,
                    expiryDate:
                      reviewBatches[l.ingredientId]?.expiryDate ||
                      new Date(Date.now() + 14 * 86400000)
                        .toISOString()
                        .slice(0, 10),
                  }));
                  dispatchDemand(reviewTarget.id, dispatchLines);
                  onShowToast(
                    `${reviewTarget.demandNo} approved & dispatched (source inventory deducted).`
                  );
                  setReviewTarget(null);
                }}
              >
                <Truck size={14} /> Approve &amp; Dispatch
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* Counter Receive Modal */}
      {receiveTarget && (
        <div
          className="modal-backdrop"
          onClick={() => setReceiveTarget(null)}
        >
          <div
            className="modal-card"
            style={{ width: 'min(600px, 96vw)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3>Receive Demand — {receiveTarget.demandNo}</h3>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setReceiveTarget(null)}
              >
                <X size={16} />
              </button>
            </div>
            <p className="muted">
              Confirm received quantities to automatically add stock to{' '}
              <strong>{getLocationName(receiveTarget.fromLocationId)}</strong>.
            </p>
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>Ingredient</th>
                  <th align="right">Dispatched</th>
                  <th align="right">Received Qty</th>
                </tr>
              </thead>
              <tbody>
                {receiveTarget.lines.map((l) => {
                  const ing = ingredients.find((i) => i.id === l.ingredientId);
                  const val =
                    receiveQtys[l.ingredientId] ?? l.dispatchedQty ?? 0;
                  return (
                    <tr key={l.ingredientId}>
                      <td>
                        <strong>{ing?.name ?? l.ingredientId}</strong>{' '}
                        <span className="muted">({ing?.unit})</span>
                      </td>
                      <td align="right">{l.dispatchedQty ?? 0}</td>
                      <td align="right">
                        <input
                          type="number"
                          min={0}
                          className="input input-sm phys-input"
                          value={val}
                          onChange={(e) =>
                            setReceiveQtys((p) => ({
                              ...p,
                              [l.ingredientId]: Math.max(
                                0,
                                parseFloat(e.target.value) || 0
                              ),
                            }))
                          }
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setReceiveTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-success"
                onClick={() => {
                  receiveDemand(receiveTarget.id, receiveQtys);
                  onShowToast(
                    `${receiveTarget.demandNo} received — Counter inventory updated!`
                  );
                  setReceiveTarget(null);
                }}
              >
                <PackageCheck size={14} /> Confirm Receive &amp; Update Stock
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectTarget && (
        <div
          className="modal-backdrop"
          onClick={() => setRejectTarget(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Reject {rejectTarget.demandNo}</h3>
            </div>
            <label className="field">
              <span>Reason for Rejection</span>
              <input
                className="input"
                placeholder="e.g. Stock not available"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                autoFocus
              />
            </label>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setRejectTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  rejectDemand(
                    rejectTarget.id,
                    rejectReason.trim() || 'Rejected by Manager'
                  );
                  onShowToast(`${rejectTarget.demandNo} rejected.`);
                  setRejectTarget(null);
                }}
              >
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INLINE COUNTER-TO-COUNTER INTER-TRANSFER VIEW (NO MODAL!) */}
      {((isCounter && counterTab === 'transfer') || (!isCounter && managerTab === 'transfer')) && (
        <div className="demand-cat-layout">
          <aside className="pos-cat-rail demand-cat-rail" aria-label="Ingredient categories">
            {categories.map((c) => {
              const count =
                c === 'All'
                  ? ingredients.length
                  : ingredients.filter((i) => i.category === c).length;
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
                <button
                  key={c}
                  type="button"
                  className={`cat-rail-card ${catFilter === c ? 'active' : ''}`}
                  style={{ '--cat-tint': tints[c] || '#f8fafc' } as React.CSSProperties}
                  onClick={() => setCatFilter(c)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 6 }}>
                    <span className="cat-rail-label">{c}</span>
                    <span className="muted" style={{ fontSize: 11 }}>{count}</span>
                  </div>
                </button>
              );
            })}
          </aside>

          <div className="demand-table-main">
            <div className="stock-toolbar" style={{ marginBottom: 10, gap: 10, flexWrap: 'wrap' }}>
              {selectedTransfer ? (
                <div className="row-actions" style={{ gap: 8, width: '100%', justifyContent: 'space-between' }}>
                  <div className="row-actions" style={{ gap: 8 }}>
                    <strong>{selectedTransfer.transferNo}</strong>
                    <span className="pill pill-slate">
                      {getLocationName(selectedTransfer.fromLocationId).split(' (')[0]} →{' '}
                      {getLocationName(selectedTransfer.toLocationId).split(' (')[0]}
                    </span>
                    <span className="muted" style={{ fontSize: 12 }}>
                      ({selectedTransfer.lines.length} demanded items)
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setSelectedTransferId(null)}
                  >
                    + New Transfer
                  </button>
                </div>
              ) : (
                <>
                  <div className="row-actions" style={{ gap: 8 }}>
                    <span className="muted" style={{ fontSize: 12, fontWeight: 700 }}>From:</span>
                    <select
                      className="input input-sm"
                      value={effectiveTrfFrom}
                      onChange={(e) => setTrfFrom(e.target.value)}
                    >
                      {locations
                        .filter((l) => l.type === 'Counter' && (!isCounter || l.id !== activeCounterId))
                        .map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name}
                          </option>
                        ))}
                    </select>

                    {!isCounter && (
                      <>
                        <span className="muted" style={{ fontSize: 12, fontWeight: 700 }}>To:</span>
                        <select
                          className="input input-sm"
                          value={trfTo}
                          onChange={(e) => setTrfTo(e.target.value)}
                        >
                          {locations
                            .filter((l) => l.type === 'Counter')
                            .map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.name}
                              </option>
                            ))}
                        </select>
                      </>
                    )}
                  </div>

                  <div className="search-box" style={{ maxWidth: 260, flex: 1 }}>
                    <Search size={15} />
                    <input
                      type="text"
                      placeholder="Search ingredients..."
                      value={ingSearch}
                      onChange={(e) => setIngSearch(e.target.value)}
                    />
                  </div>
                </>
              )}
            </div>

            <div className="card table-card demand-pretty-wrap">
              {selectedTransfer ? (() => {
                const t = selectedTransfer;
                const canReceive =
                  isCounter &&
                  activeCounterId === t.toLocationId &&
                  t.status === 'Dispatched';
                return (
                  <table className="data-table demand-pretty-table">
                    <thead>
                      <tr>
                        <th style={{ width: 38 }}>#</th>
                        <th>Ingredient</th>
                        <th>Category</th>
                        <th>Unit</th>
                        <th style={{ textAlign: 'right' }}>Rate</th>
                        <th style={{ textAlign: 'center' }}>From Stock</th>
                        <th style={{ textAlign: 'center' }}>To Stock</th>
                        <th style={{ textAlign: 'center' }}>Demanded Qty</th>
                        {canReceive && (
                          <th style={{ width: 110, textAlign: 'center' }}>Received Qty</th>
                        )}
                        <th style={{ width: 100, textAlign: 'right' }}>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {t.lines.map((l, idx) => {
                        const ing = ingredients.find((i) => i.id === l.ingredientId);
                        const fromStock = getUsableStock(batches, l.ingredientId, t.fromLocationId);
                        const toStock = getUsableStock(batches, l.ingredientId, t.toLocationId);
                        const recVal =
                          trfReceiveQtyMap[t.id]?.[l.ingredientId] ?? l.qty;
                        const lineAmt = (canReceive ? recVal : l.qty) * (ing?.costPerUnit ?? 0);

                        return (
                          <tr key={l.ingredientId}>
                            <td className="muted">{idx + 1}</td>
                            <td>
                              <strong>{ing?.name ?? l.ingredientName}</strong>
                            </td>
                            <td>
                              <span className="pill pill-slate">{ing?.category ?? '—'}</span>
                            </td>
                            <td className="muted">{ing?.unit ?? l.unit}</td>
                            <td style={{ textAlign: 'right' }} className="muted">
                              {formatCurrency(ing?.costPerUnit ?? 0)}
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <span className="pill pill-slate">
                                {fromStock} {ing?.unit ?? l.unit}
                              </span>
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <span className="pill pill-slate">
                                {toStock} {ing?.unit ?? l.unit}
                              </span>
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <strong>{l.qty}</strong>
                            </td>
                            {canReceive && (
                              <td style={{ textAlign: 'center' }}>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  className="input input-sm"
                                  style={{
                                    width: 80,
                                    textAlign: 'center',
                                    fontWeight: 700,
                                  }}
                                  value={recVal || ''}
                                  placeholder="0"
                                  onChange={(e) => {
                                    const raw = e.target.value.replace(/[^0-9.]/g, '');
                                    setTrfReceiveQtyMap((p) => ({
                                      ...p,
                                      [t.id]: {
                                        ...(p[t.id] || {}),
                                        [l.ingredientId]: Math.max(0, parseFloat(raw) || 0),
                                      },
                                    }));
                                  }}
                                />
                              </td>
                            )}
                            <td style={{ textAlign: 'right' }}>
                              <strong className="text-green">
                                {formatCurrency(lineAmt)}
                              </strong>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                );
              })() : (
              <table className="data-table demand-pretty-table">
                <thead>
                  <tr>
                    <th style={{ width: 38 }}>#</th>
                    <th>Ingredient</th>
                    <th>Category</th>
                    <th>Unit</th>
                    <th style={{ textAlign: 'right' }}>Rate</th>
                    <th style={{ textAlign: 'center' }}>From Stock</th>
                    <th style={{ textAlign: 'center' }}>To Stock</th>
                    <th style={{ width: 110, textAlign: 'center' }}>Transfer Qty</th>
                    <th style={{ width: 100, textAlign: 'right' }}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredIngredients.map((ing, idx) => {
                    const fromStock = getUsableStock(batches, ing.id, effectiveTrfFrom);
                    const toStock = getUsableStock(batches, ing.id, effectiveTrfTo);
                    const qty = rowTransfers[ing.id] || 0;
                    const lineAmt = qty * ing.costPerUnit;

                    return (
                      <tr key={ing.id}>
                        <td className="muted">{idx + 1}</td>
                        <td>
                          <strong>{ing.name}</strong>
                        </td>
                        <td>
                          <span className="pill pill-slate">{ing.category}</span>
                        </td>
                        <td className="muted">{ing.unit}</td>
                        <td style={{ textAlign: 'right' }} className="muted">
                          {formatCurrency(ing.costPerUnit)}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className="pill pill-slate">
                            {fromStock} {ing.unit}
                          </span>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className="pill pill-slate">
                            {toStock} {ing.unit}
                          </span>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="text"
                            inputMode="decimal"
                            className="input input-sm"
                            style={{
                              width: 80,
                              textAlign: 'center',
                              fontWeight: 700,
                            }}
                            value={qty || ''}
                            placeholder="0"
                            onChange={(e) => {
                              const raw = e.target.value.replace(/[^0-9.]/g, '');
                              setTransferQty(ing.id, parseFloat(raw) || 0);
                            }}
                          />
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <strong className={lineAmt > 0 ? 'text-green' : 'muted'}>
                            {lineAmt > 0 ? formatCurrency(lineAmt) : '—'}
                          </strong>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              )}
            </div>
          </div>

          <aside className="demand-status-sidebar">
            <div className="card kpi-card" style={{ borderColor: '#bbf7d0', background: '#f0fdf4' }}>
              <div className="muted">Transfer Amount ({selectedTransferCount} items)</div>
              <div className="kpi-value text-green">
                {formatCurrency(selectedTransferAmount)}
              </div>
            </div>

            <div className="card pad-md stack-md">
              <div className="row-actions" style={{ justifyContent: 'space-between' }}>
                <h3>Transfer Cart ({selectedTransferCount})</h3>
                {selectedTransferCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setRowTransfers({})}
                  >
                    Clear
                  </button>
                )}
              </div>

              {selectedTransferCount === 0 ? (
                <p className="muted" style={{ margin: 0 }}>
                  Enter Transfer Qty in any row to request an inter-counter transfer.
                </p>
              ) : (
                <div className="stack-sm" style={{ maxHeight: 160, overflowY: 'auto' }}>
                  {Object.entries(rowTransfers)
                    .filter(([, q]) => q > 0)
                    .map(([id, qty]) => {
                      const ing = ingredients.find((i) => i.id === id);
                      return (
                        <div key={id} className="split-stat" style={{ fontSize: 12 }}>
                          <span>{ing?.name || id}</span>
                          <strong>
                            {qty} {ing?.unit}
                          </strong>
                        </div>
                      );
                    })}
                </div>
              )}

              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%', justifyContent: 'center' }}
                disabled={selectedTransferCount === 0 || effectiveTrfFrom === effectiveTrfTo}
                onClick={handleRequestInterTransfer}
              >
                <Truck size={14} /> Request Inter-Transfer ({selectedTransferCount})
              </button>
            </div>

            <div className="card pad-md stack-md">
              <div className="row-actions" style={{ justifyContent: 'space-between' }}>
                <h3>Inter-Transfer Requests ({interTransfers.length})</h3>
                {selectedTransfer && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setSelectedTransferId(null)}
                  >
                    New
                  </button>
                )}
              </div>
              {interTransfers.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>
                  No inter-transfer requests yet.
                </p>
              ) : (
                <div className="stack-sm" style={{ maxHeight: 340, overflowY: 'auto' }}>
                  {interTransfers.map((t) => {
                    const isSourceCounter =
                      isCounter && activeCounterId === t.fromLocationId;
                    const isTargetCounter =
                      isCounter && activeCounterId === t.toLocationId;
                    const canCounterAccept =
                      isSourceCounter && t.status === 'Pending Counter';
                    const canManagerApprove =
                      isManager && t.status === 'Counter Accepted';
                    const canSourceDispatch =
                      isSourceCounter && t.status === 'Manager Approved';
                    const canTargetReceive =
                      isTargetCounter && t.status === 'Dispatched';
                    const isSel = selectedTransferId === t.id;

                    return (
                      <div
                        key={t.id}
                        className="stack-sm"
                        onClick={() => setSelectedTransferId(t.id)}
                        style={{
                          padding: '8px',
                          borderRadius: 8,
                          border: isSel ? '1.5px solid #2563eb' : '1px solid transparent',
                          background: isSel ? '#eff6ff' : 'transparent',
                          borderBottom: isSel ? '1.5px solid #2563eb' : '1px solid #f1f5f9',
                          fontSize: 12,
                          cursor: 'pointer',
                        }}
                      >
                        <div className="split-stat">
                          <strong>{t.transferNo}</strong>
                          <span
                            className={`pill ${
                              t.status === 'Received'
                                ? 'pill-green'
                                : t.status === 'Dispatched' ||
                                  t.status === 'Manager Approved' ||
                                  t.status === 'Counter Accepted'
                                ? 'pill-blue'
                                : t.status === 'Rejected'
                                ? 'pill-red'
                                : 'pill-amber'
                            }`}
                          >
                            {t.status === 'Pending Counter'
                              ? `Waiting: ${getLocationName(t.fromLocationId).split(' (')[0]}`
                              : t.status === 'Counter Accepted'
                              ? 'Waiting: Manager'
                              : t.status === 'Manager Approved'
                              ? `Ready Dispatch: ${getLocationName(t.fromLocationId).split(' (')[0]}`
                              : t.status === 'Dispatched'
                              ? `In Transit → ${getLocationName(t.toLocationId).split(' (')[0]}`
                              : t.status}
                          </span>
                        </div>
                        <div className="muted" style={{ fontSize: 11 }}>
                          {getLocationName(t.fromLocationId).split(' (')[0]} →{' '}
                          {getLocationName(t.toLocationId).split(' (')[0]} •{' '}
                          {t.lines.length} items
                        </div>
                        <div className="muted" style={{ fontSize: 10.5 }}>
                          {formatDateTime(t.createdAt)}
                        </div>
                        {canCounterAccept && (
                          <div className="row-actions" style={{ gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-success btn-sm"
                              onClick={() => {
                                acceptInterTransfer(t.id);
                                onShowToast(
                                  `${t.transferNo} accepted — sent for Manager approval.`
                                );
                              }}
                            >
                              <Check size={13} /> Accept
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => {
                                rejectInterTransfer(t.id, 'Declined by Counter');
                                onShowToast(`${t.transferNo} declined.`);
                              }}
                            >
                              <X size={13} /> Reject
                            </button>
                          </div>
                        )}
                        {canManagerApprove && (
                          <div className="row-actions" style={{ gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => {
                                approveInterTransfer(t.id);
                                onShowToast(
                                  `${t.transferNo} approved — ready for ${getLocationName(t.fromLocationId).split(' (')[0]} to dispatch.`
                                );
                              }}
                            >
                              <Check size={13} /> Approve
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => {
                                rejectInterTransfer(t.id, 'Rejected by Manager');
                                onShowToast(`${t.transferNo} rejected.`);
                              }}
                            >
                              <X size={13} /> Reject
                            </button>
                          </div>
                        )}
                        {canSourceDispatch && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => {
                              dispatchInterTransfer(t.id);
                              onShowToast(
                                `${t.transferNo} dispatched (stock deducted from ${getLocationName(t.fromLocationId).split(' (')[0]}).`
                              );
                            }}
                          >
                            <Truck size={13} /> Dispatch
                          </button>
                        )}
                        {canTargetReceive && (
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              receiveInterTransfer(t.id, trfReceiveQtyMap[t.id]);
                              onShowToast(
                                `${t.transferNo} received — stock added to ${getLocationName(t.toLocationId).split(' (')[0]}!`
                              );
                            }}
                          >
                            <PackageCheck size={13} /> Receive &amp; Add Stock
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Counter Add New Ingredient Modal */}
      {showNewIngModal && (
        <div
          className="modal-backdrop"
          onClick={() => setShowNewIngModal(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Add New Item to Demand</h3>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowNewIngModal(false)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="stack-md">
              <label className="field">
                <span>Item Name</span>
                <input
                  className="input"
                  placeholder="e.g. Cheese Dip Cup"
                  value={newIngName}
                  onChange={(e) => setNewIngName(e.target.value)}
                />
              </label>
              <div className="grid-2">
                <label className="field">
                  <span>Unit</span>
                  <select
                    className="input"
                    value={newIngUnit}
                    onChange={(e) => setNewIngUnit(e.target.value as Unit)}
                  >
                    <option value="pcs">pcs</option>
                    <option value="g">g</option>
                    <option value="ml">ml</option>
                  </select>
                </label>
                <label className="field">
                  <span>Category</span>
                  <select
                    className="input"
                    value={newIngCat}
                    onChange={(e) =>
                      setNewIngCat(e.target.value as Ingredient['category'])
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
              <label className="field">
                <span>Initial Demand Qty</span>
                <input
                  type="number"
                  className="input"
                  value={newIngQty}
                  onChange={(e) => setNewIngQty(e.target.value)}
                />
              </label>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowNewIngModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  if (!newIngName.trim()) return;
                  const created = addIngredient({
                    name: newIngName.trim(),
                    unit: newIngUnit,
                    reorderLevel: 10,
                    costPerUnit: 0,
                    category: newIngCat,
                  });
                  const qty = Math.max(1, parseFloat(newIngQty) || 1);
                  setRowQty(created.id, qty);
                  setNewIngName('');
                  setShowNewIngModal(false);
                  onShowToast(`Added ${created.name} with Demand Qty ${qty}`);
                }}
              >
                Add Item
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
