import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Edit3,
  Minus,
  PackageCheck,
  Plus,
  Search,
  Send,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import type { DemandLine, DemandOrder, Ingredient, Unit } from '../types';
import { getUsableStock } from '../utils/inventory';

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
    ledger,
    demands,
    addIngredient,
    createDemand,
    submitDemand,
    updateDraftDemand,
    deleteDemand,
    approveDemand,
    rejectDemand,
    dispatchDemand,
    receiveDemand,
    closeDemand,
    approveCounterTransfer,
  } = usePos();

  const [ingSearch, setIngSearch] = useState('');
  const [managerView, setManagerView] = useState<
    'by_counter' | 'past' | 'current_stock' | 'consumption' | 'low_stock'
  >('by_counter');
  const [counterFilter, setCounterFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | DemandOrder['status']>('All');
  const [expandedDemandId, setExpandedDemandId] = useState<string | null>(null);
  const [targetSendCounterId, setTargetSendCounterId] = useState<string>('counter-a');

  // Active Demand Builder (queued from clicking ingredients on left sidebar)
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [draftLines, setDraftLines] = useState<
    { ingredientId: string; qty: number }[]
  >([]);

  // Inline "Counter adds new item to demand" creator
  const [showNewIngModal, setShowNewIngModal] = useState(false);
  const [newIngName, setNewIngName] = useState('');
  const [newIngUnit, setNewIngUnit] = useState<Unit>('pcs');
  const [newIngCat, setNewIngCat] = useState<Ingredient['category']>('Frozen');
  const [newIngQty, setNewIngQty] = useState('20');

  // Action Modals: Approve / Dispatch / Receive / Reject
  const [approveTarget, setApproveTarget] = useState<DemandOrder | null>(null);
  const [approveQtys, setApproveQtys] = useState<Record<string, number>>({});
  const [approveSourceId, setApproveSourceId] = useState<string>('warehouse');
  const [approveNote, setApproveNote] = useState('');

  // Counter-to-Counter Transfer Modal
  const [showTransfer, setShowTransfer] = useState(false);
  const [trfFrom, setTrfFrom] = useState('counter-b');
  const [trfTo, setTrfTo] = useState('counter-a');
  const [trfIngId, setTrfIngId] = useState(ingredients[0]?.id || '');
  const [trfQty, setTrfQty] = useState('10');

  const [dispatchTarget, setDispatchTarget] = useState<DemandOrder | null>(null);
  const [dispatchData, setDispatchData] = useState<
    Record<string, { qty: number; batchNo: string; expiryDate: string }>
  >({});

  const [receiveTarget, setReceiveTarget] = useState<DemandOrder | null>(null);
  const [receiveQtys, setReceiveQtys] = useState<Record<string, number>>({});

  const [rejectTarget, setRejectTarget] = useState<DemandOrder | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Map each ingredient -> last demanded qty & demandNo
  const lastDemandByIngredient = useMemo(() => {
    const map = new Map<string, { qty: number; demandNo: string }>();
    // demands are ordered newest-first
    for (const d of demands) {
      if (d.status === 'Rejected') continue;
      for (const l of d.lines) {
        if (!map.has(l.ingredientId)) {
          map.set(l.ingredientId, { qty: l.demandedQty, demandNo: d.demandNo });
        }
      }
    }
    return map;
  }, [demands]);

  const filteredIngredients = useMemo(
    () =>
      ingredients.filter((i) =>
        i.name.toLowerCase().includes(ingSearch.toLowerCase())
      ),
    [ingredients, ingSearch]
  );

  const filteredDemands = demands.filter((d) => {
    if (role === 'Counter' && d.fromLocationId !== activeCounterId) {
      return false;
    }
    if (
      role !== 'Counter' &&
      managerView === 'by_counter' &&
      counterFilter !== 'All' &&
      d.fromLocationId !== counterFilter
    ) {
      return false;
    }
    if (
      managerView === 'past' &&
      d.status !== 'Closed' &&
      d.status !== 'Rejected' &&
      d.status !== 'Received'
    ) {
      return false;
    }
    return statusFilter === 'All' || d.status === statusFilter;
  });

  // Total Consumption per ingredient from Ledger (sold + wastage)
  const consumptionRows = useMemo(() => {
    return ingredients.map((ing) => {
      const sold = ledger
        .filter(
          (l) =>
            l.ingredientId === ing.id &&
            (l.type === 'sold' || l.type === 'void_reversal')
        )
        .reduce((s, l) => s + -l.qtyDelta, 0);
      const wastage = ledger
        .filter((l) => l.ingredientId === ing.id && l.type === 'wastage')
        .reduce((s, l) => s + -l.qtyDelta, 0);
      return {
        ing,
        sold,
        wastage,
        totalConsumed: sold + wastage,
      };
    });
  }, [ingredients, ledger]);

  const lowStockRows = useMemo(() => {
    const counters = locations.filter((l) => l.type === 'Counter');
    const rows: { ing: Ingredient; locId: string; locName: string; stock: number }[] = [];
    for (const c of counters) {
      for (const ing of ingredients) {
        const st = getUsableStock(batches, ing.id, c.id);
        if (st <= ing.reorderLevel) {
          rows.push({ ing, locId: c.id, locName: c.name, stock: st });
        }
      }
    }
    return rows;
  }, [locations, ingredients, batches]);

  const handleClickIngredient = (ing: Ingredient) => {
    const step = ing.unit === 'pcs' ? 5 : 250;
    setDraftLines((prev) => {
      const existing = prev.find((p) => p.ingredientId === ing.id);
      if (existing) {
        return prev.map((p) =>
          p.ingredientId === ing.id ? { ...p, qty: p.qty + step } : p
        );
      }
      const last = lastDemandByIngredient.get(ing.id);
      return [
        ...prev,
        { ingredientId: ing.id, qty: last ? last.qty : ing.reorderLevel || step },
      ];
    });
  };

  const handleCreateNewItemAndDemand = () => {
    if (!newIngName.trim()) return;
    const created = addIngredient({
      name: newIngName.trim(),
      unit: newIngUnit,
      costPerUnit: 0,
      reorderLevel: 10,
      category: newIngCat,
    });
    const qty = parseFloat(newIngQty) || 10;
    setDraftLines((prev) => [...prev, { ingredientId: created.id, qty }]);
    onShowToast(`Added "${created.name}" to Demand`);
    setNewIngName('');
    setShowNewIngModal(false);
  };

  const handleSubmitDraft = (asDraft: boolean) => {
    const lines: DemandLine[] = draftLines
      .filter((dl) => dl.qty > 0)
      .map((dl) => {
        const ing = ingredients.find((i) => i.id === dl.ingredientId)!;
        return {
          ingredientId: ing.id,
          ingredientName: ing.name,
          unit: ing.unit,
          demandedQty: dl.qty,
        };
      });
    if (lines.length === 0) return;
    if (editingDraftId) {
      updateDraftDemand(editingDraftId, lines, !asDraft);
      onShowToast(
        asDraft ? 'Draft demand updated' : 'Draft updated & submitted to Manager'
      );
      setEditingDraftId(null);
    } else {
      createDemand(lines, asDraft, activeCounterId, 'warehouse');
      onShowToast(asDraft ? 'Demand saved as Draft' : 'Demand requested to Manager');
    }
    setDraftLines([]);
  };

  const handleLoadDraftForEdit = (d: DemandOrder) => {
    setEditingDraftId(d.id);
    setDraftLines(
      d.lines.map((l) => ({ ingredientId: l.ingredientId, qty: l.demandedQty }))
    );
    onShowToast(`Editing ${d.demandNo} — click ingredients on left to add/edit`);
  };

  const handleDirectSendDraft = () => {
    if (draftLines.length === 0) return;
    let sentCount = 0;
    for (const dl of draftLines) {
      if (dl.qty > 0) {
        approveCounterTransfer('warehouse', targetSendCounterId, dl.ingredientId, dl.qty);
        sentCount++;
      }
    }
    const targetName =
      locations.find((l) => l.id === targetSendCounterId)?.name || targetSendCounterId;
    onShowToast(`Direct sent ${sentCount} item(s) from Warehouse → ${targetName}`);
    setDraftLines([]);
    setEditingDraftId(null);
  };

  const openApprove = (d: DemandOrder) => {
    const map: Record<string, number> = {};
    d.lines.forEach((l) => {
      map[l.ingredientId] = l.demandedQty;
    });
    setApproveQtys(map);
    setApproveSourceId(d.supplySourceId || 'warehouse');
    setApproveNote('');
    setApproveTarget(d);
  };

  const locName = (id: string) =>
    locations.find((l) => l.id === id)?.name ||
    vendors.find((v) => v.id === id)?.name ||
    id;

  const openDispatch = (d: DemandOrder) => {
    const defaultExp = new Date(Date.now() + 21 * 86400000)
      .toISOString()
      .slice(0, 10);
    const map: Record<
      string,
      { qty: number; batchNo: string; expiryDate: string }
    > = {};
    d.lines.forEach((l, idx) => {
      map[l.ingredientId] = {
        qty: l.approvedQty ?? l.demandedQty,
        batchNo: `${d.demandNo}-${idx + 1}`,
        expiryDate: defaultExp,
      };
    });
    setDispatchData(map);
    setDispatchTarget(d);
  };

  const openReceive = (d: DemandOrder) => {
    const map: Record<string, number> = {};
    d.lines.forEach((l) => {
      map[l.ingredientId] = l.dispatchedQty ?? l.approvedQty ?? l.demandedQty;
    });
    setReceiveQtys(map);
    setReceiveTarget(d);
  };

  const statusPillClass = (s: DemandOrder['status']) => {
    switch (s) {
      case 'Draft':
        return 'pill-slate';
      case 'Requested':
        return 'pill-amber';
      case 'Approved':
        return 'pill-blue';
      case 'Dispatched':
        return 'pill-purple';
      case 'Received':
        return 'pill-amber';
      case 'Closed':
        return 'pill-green';
      case 'Rejected':
        return 'pill-red';
    }
  };

  return (
    <div className="demand-layout">
      {/* Left Sidebar: All Ingredients (Click to Add to Demand) */}
      <aside className="demand-sidebar card">
        <div className="demand-sidebar-head">
          <div>
            <h3>All Ingredients</h3>
            <span className="muted">Click any item to add to demand</span>
          </div>
          <button
            className="btn btn-primary btn-sm"
            onClick={() => setShowNewIngModal(true)}
            title="Counter can add a new item to demand"
          >
            <Plus size={14} /> New Item
          </button>
        </div>

        <div className="demand-sidebar-search">
          <Search size={14} />
          <input
            type="text"
            placeholder="Search ingredients..."
            value={ingSearch}
            onChange={(e) => setIngSearch(e.target.value)}
          />
        </div>

        <div className="demand-ing-list">
          {filteredIngredients.map((ing) => {
            const presentStock = getUsableStock(
              batches,
              ing.id,
              role === 'Counter' ? activeCounterId : undefined
            );
            const isLow = presentStock <= ing.reorderLevel;
            const last = lastDemandByIngredient.get(ing.id);
            const inDraft = draftLines.find((d) => d.ingredientId === ing.id);

            return (
              <button
                key={ing.id}
                className={`demand-ing-item ${inDraft ? 'selected' : ''}`}
                onClick={() => handleClickIngredient(ing)}
              >
                <div className="demand-ing-top">
                  <strong>{ing.name}</strong>
                  {inDraft ? (
                    <span className="pill pill-blue">
                      +{inDraft.qty} {ing.unit}
                    </span>
                  ) : (
                    isLow && <span className="pill pill-red">Low</span>
                  )}
                </div>
                <div className="demand-ing-meta">
                  <span className={isLow ? 'text-red font-bold' : ''}>
                    Present: {presentStock} {ing.unit}
                  </span>
                  <span className="muted">
                    {last
                      ? `Last: ${last.qty} ${ing.unit} (${last.demandNo})`
                      : 'Last: —'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Right Main Area: Demand Views, Current Stock, Consumption, Low Stock & Direct Send */}
      <section className="demand-main">
        {/* 6-View Manager / Counter Navigation Strip */}
        <div className="card pad-md stack-sm">
          <div className="row-actions" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div className="category-pills">
              <button
                className={`cat-pill ${managerView === 'by_counter' ? 'active' : ''}`}
                onClick={() => setManagerView('by_counter')}
              >
                {role === 'Counter' ? '1. My Demands' : '1. Demand by Counter'}
              </button>
              <button
                className={`cat-pill ${managerView === 'past' ? 'active' : ''}`}
                onClick={() => setManagerView('past')}
              >
                2. All Past Demand
              </button>
              {role !== 'Counter' && (
                <>
                  <button
                    className={`cat-pill ${managerView === 'current_stock' ? 'active' : ''}`}
                    onClick={() => setManagerView('current_stock')}
                  >
                    3. Current Stock
                  </button>
                  <button
                    className={`cat-pill ${managerView === 'consumption' ? 'active' : ''}`}
                    onClick={() => setManagerView('consumption')}
                  >
                    4. Total Consumption
                  </button>
                </>
              )}
              <button
                className={`cat-pill ${managerView === 'low_stock' ? 'active' : ''}`}
                onClick={() => setManagerView('low_stock')}
              >
                {role === 'Counter' ? '3. Low Stock' : `5. Low Stock (${lowStockRows.length})`}
              </button>
            </div>
            {(role === 'Manager' || role === 'Admin') && (
              <button
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setTrfFrom('warehouse');
                  setTrfTo('counter-a');
                  setShowTransfer(true);
                }}
              >
                <Truck size={14} /> 6. Direct Send Stock
              </button>
            )}
          </div>

          {role !== 'Counter' && managerView === 'by_counter' && (
            <div className="category-pills">
              <button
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
                    className={`cat-pill ${counterFilter === c.id ? 'active' : ''}`}
                    onClick={() => setCounterFilter(c.id)}
                  >
                    {c.name} ({demands.filter((d) => d.fromLocationId === c.id).length})
                  </button>
                ))}
            </div>
          )}
        </div>

        {/* View 3: Current Stock Across All Locations */}
        {managerView === 'current_stock' && (
          <div className="card table-card">
            <div className="card-subhead">
              <h3>Current Stock by Location</h3>
            </div>
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>Ingredient</th>
                  {locations.map((l) => (
                    <th key={l.id} align="right">
                      {l.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ingredients.map((ing) => (
                  <tr key={ing.id}>
                    <td>
                      <strong>{ing.name}</strong>{' '}
                      <span className="muted">({ing.unit})</span>
                    </td>
                    {locations.map((l) => {
                      const qty = getUsableStock(batches, ing.id, l.id);
                      const isLow = l.type === 'Counter' && qty <= ing.reorderLevel;
                      return (
                        <td key={l.id} align="right">
                          <span className={isLow ? 'text-red font-bold' : ''}>
                            {qty}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* View 4: Total Consumption */}
        {managerView === 'consumption' && (
          <div className="card table-card">
            <div className="card-subhead">
              <h3>Total Consumption (Recipe Sales + Wastage)</h3>
            </div>
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>Ingredient</th>
                  <th align="right">Sold (Recipe)</th>
                  <th align="right">Wastage</th>
                  <th align="right">Total Consumed</th>
                </tr>
              </thead>
              <tbody>
                {consumptionRows.map((r) => (
                  <tr key={r.ing.id}>
                    <td>
                      <strong>{r.ing.name}</strong>{' '}
                      <span className="muted">({r.ing.unit})</span>
                    </td>
                    <td align="right">{r.sold}</td>
                    <td align="right" className="text-red">
                      {r.wastage}
                    </td>
                    <td align="right">
                      <strong>
                        {r.totalConsumed} {r.ing.unit}
                      </strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* View 5: Low Stock with 1-Click Direct Send */}
        {managerView === 'low_stock' && (
          <div className="card table-card">
            <div className="card-subhead">
              <h3>Low Stock Alerts Across Counters ({lowStockRows.length})</h3>
            </div>
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>Counter</th>
                  <th>Ingredient</th>
                  <th align="right">Current Stock</th>
                  <th align="right">Reorder Level</th>
                  {(role === 'Manager' || role === 'Admin') && (
                    <th align="right">Direct Send</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {lowStockRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="muted">
                      All counters are above reorder level.
                    </td>
                  </tr>
                ) : (
                  lowStockRows.map((row) => (
                    <tr key={`${row.locId}-${row.ing.id}`}>
                      <td>
                        <span className="pill pill-slate">{row.locName}</span>
                      </td>
                      <td>
                        <strong>{row.ing.name}</strong>
                      </td>
                      <td align="right" className="text-red font-bold">
                        {row.stock} {row.ing.unit}
                      </td>
                      <td align="right">
                        {row.ing.reorderLevel} {row.ing.unit}
                      </td>
                      {(role === 'Manager' || role === 'Admin') && (
                        <td align="right">
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => {
                              setTrfFrom('warehouse');
                              setTrfTo(row.locId);
                              setTrfIngId(row.ing.id);
                              setTrfQty(String(row.ing.reorderLevel));
                              setShowTransfer(true);
                            }}
                          >
                            <Truck size={13} /> Send Stock
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {(managerView === 'by_counter' || managerView === 'past') && (
          <>
        {/* Active Demand / Direct Send Builder (for Manager, only shown when items are queued from left sidebar) */}
        {(role !== 'Manager' || draftLines.length > 0) && (
        <div className="card demand-builder">
          <div className="demand-head">
            <div>
              <h3>
                {editingDraftId
                  ? `Editing Draft (${draftLines.length} items)`
                  : role === 'Manager'
                  ? `Quick Stock Send / Demand (${draftLines.length} items)`
                  : `New Demand Draft (${draftLines.length} items)`}
              </h3>
              <span className="muted">
                Click ingredients on the left to add; adjust quantities below.
              </span>
            </div>
            {draftLines.length > 0 && (
              <div className="row-actions" style={{ flexWrap: 'wrap' }}>
                {(role === 'Manager' || role === 'Admin') && !editingDraftId && (
                  <>
                    <select
                      className="input input-sm"
                      style={{ width: 'auto' }}
                      value={targetSendCounterId}
                      onChange={(e) => setTargetSendCounterId(e.target.value)}
                      title="Target Counter for Direct Send"
                    >
                      {locations
                        .filter((l) => l.type === 'Counter')
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            To: {c.name}
                          </option>
                        ))}
                    </select>
                    <button
                      className="btn btn-success btn-sm"
                      onClick={handleDirectSendDraft}
                    >
                      <Truck size={13} /> Direct Send Now
                    </button>
                  </>
                )}
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleSubmitDraft(true)}
                >
                  {editingDraftId ? 'Update Draft' : 'Save Draft'}
                </button>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => handleSubmitDraft(false)}
                >
                  <Send size={13} /> Submit Demand
                </button>
                <button
                  className="icon-btn danger"
                  onClick={() => {
                    setDraftLines([]);
                    setEditingDraftId(null);
                  }}
                  title="Clear draft"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            )}
          </div>

          {draftLines.length === 0 ? (
            <div className="pad-md muted">
              No items selected yet. Click any ingredient in the left sidebar to start a demand.
            </div>
          ) : (
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>Ingredient</th>
                  <th align="right">Present Stock</th>
                  <th align="right">Last Demand</th>
                  <th align="center">Demand Qty</th>
                  <th align="right">Remove</th>
                </tr>
              </thead>
              <tbody>
                {draftLines.map((dl) => {
                  const ing = ingredients.find((i) => i.id === dl.ingredientId);
                  if (!ing) return null;
                  const present = getUsableStock(batches, ing.id);
                  const last = lastDemandByIngredient.get(ing.id);
                  const step = ing.unit === 'pcs' ? 1 : 50;

                  return (
                    <tr key={dl.ingredientId}>
                      <td>
                        <strong>{ing.name}</strong>{' '}
                        <span className="muted">({ing.unit})</span>
                      </td>
                      <td align="right">
                        {present} {ing.unit}
                      </td>
                      <td align="right" className="muted">
                        {last ? `${last.qty} ${ing.unit}` : '—'}
                      </td>
                      <td align="center">
                        <div className="row-actions" style={{ justifyContent: 'center' }}>
                          <button
                            className="icon-btn"
                            onClick={() =>
                              setDraftLines((prev) =>
                                prev
                                  .map((x) =>
                                    x.ingredientId === dl.ingredientId
                                      ? { ...x, qty: Math.max(0, x.qty - step) }
                                      : x
                                  )
                                  .filter((x) => x.qty > 0)
                              )
                            }
                          >
                            <Minus size={12} />
                          </button>
                          <input
                            type="number"
                            className="input input-sm phys-input"
                            value={dl.qty}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((x) =>
                                  x.ingredientId === dl.ingredientId
                                    ? { ...x, qty: parseFloat(e.target.value) || 0 }
                                    : x
                                )
                              )
                            }
                          />
                          <button
                            className="icon-btn"
                            onClick={() =>
                              setDraftLines((prev) =>
                                prev.map((x) =>
                                  x.ingredientId === dl.ingredientId
                                    ? { ...x, qty: x.qty + step }
                                    : x
                                )
                              )
                            }
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                      </td>
                      <td align="right">
                        <button
                          className="icon-btn danger"
                          onClick={() =>
                            setDraftLines((prev) =>
                              prev.filter((x) => x.ingredientId !== dl.ingredientId)
                            )
                          }
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        )}

        {/* Status Filter Pills */}
        <div className="stock-toolbar">
          <div className="category-pills">
            {(
              [
                'All',
                'Draft',
                'Requested',
                'Approved',
                'Dispatched',
                'Received',
                'Closed',
                'Rejected',
              ] as const
            ).map((st) => (
              <button
                key={st}
                className={`cat-pill ${statusFilter === st ? 'active' : ''}`}
                onClick={() => setStatusFilter(st)}
              >
                {st}
                {st !== 'All' && (
                  <span className="ml-xs">
                    ({demands.filter((d) => d.status === st).length})
                  </span>
                )}
              </button>
            ))}
          </div>
          {(role === 'Manager' || role === 'Admin') && (
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setShowTransfer(true)}
            >
              <Truck size={14} /> Counter-to-Counter Transfer
            </button>
          )}
        </div>

        {/* Demand Orders List: Compact Expandable Table for Manager, Cards for Counter/Warehouse */}
        {role === 'Manager' || role === 'Admin' ? (
          <div className="card table-card">
            <div className="card-subhead">
              <h3>
                {managerView === 'past' ? 'All Past Demand Orders' : 'Counter Demand Orders'} ({filteredDemands.length})
              </h3>
              <span className="muted">Click any row to expand ingredient breakdown</span>
            </div>
            <table className="data-table compact">
              <thead>
                <tr>
                  <th style={{ width: 28 }}></th>
                  <th>Demand #</th>
                  <th>Counter &larr; Source</th>
                  <th>Items</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th align="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredDemands.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="muted">
                      No demands in this stage.
                    </td>
                  </tr>
                ) : (
                  filteredDemands.map((d) => {
                    const isExpanded = expandedDemandId === d.id;
                    const hasVariance = d.lines.some(
                      (l) =>
                        l.receivedQty !== undefined &&
                        l.dispatchedQty !== undefined &&
                        l.receivedQty !== l.dispatchedQty
                    );
                    const itemsSummary = d.lines
                      .slice(0, 2)
                      .map((l) => `${l.ingredientName} (${l.demandedQty}${l.unit})`)
                      .join(', ') + (d.lines.length > 2 ? ` +${d.lines.length - 2} more` : '');

                    return (
                      <React.Fragment key={d.id}>
                        <tr
                          style={{ cursor: 'pointer' }}
                          onClick={() =>
                            setExpandedDemandId(isExpanded ? null : d.id)
                          }
                        >
                          <td>
                            {isExpanded ? (
                              <ChevronDown size={14} />
                            ) : (
                              <ChevronRight size={14} />
                            )}
                          </td>
                          <td>
                            <strong>{d.demandNo}</strong>
                            {hasVariance && (
                              <span
                                className="pill pill-red ml-xs"
                                title="Transit Variance"
                              >
                                <AlertTriangle size={10} />
                              </span>
                            )}
                          </td>
                          <td>
                            <span className="pill pill-slate">
                              {locName(d.fromLocationId)} &larr; {locName(d.supplySourceId)}
                            </span>
                          </td>
                          <td style={{ maxWidth: 260 }}>{itemsSummary}</td>
                          <td>
                            <span className={`pill ${statusPillClass(d.status)}`}>
                              {d.status}
                            </span>
                          </td>
                          <td className="muted" style={{ fontSize: 12 }}>
                            {d.createdBy} •{' '}
                            {new Date(d.createdAt).toLocaleTimeString('en-IN')}
                          </td>
                          <td
                            align="right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div
                              className="row-actions"
                              style={{ justifyContent: 'flex-end' }}
                            >
                              {d.status === 'Draft' && (
                                <>
                                  <button
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => handleLoadDraftForEdit(d)}
                                  >
                                    <Edit3 size={12} /> Edit
                                  </button>
                                  <button
                                    className="btn btn-primary btn-sm"
                                    onClick={() => {
                                      submitDemand(d.id);
                                      onShowToast(`${d.demandNo} submitted`);
                                    }}
                                  >
                                    <Send size={12} /> Submit
                                  </button>
                                  <button
                                    className="icon-btn danger"
                                    onClick={() => {
                                      deleteDemand(d.id);
                                      onShowToast(`${d.demandNo} deleted`);
                                    }}
                                    title="Delete Draft"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                </>
                              )}
                              {d.status === 'Requested' && (
                                <>
                                  <button
                                    className="btn btn-success btn-sm"
                                    onClick={() => openApprove(d)}
                                  >
                                    <Check size={12} /> Approve
                                  </button>
                                  <button
                                    className="btn btn-danger-outline btn-sm"
                                    onClick={() => {
                                      setRejectTarget(d);
                                      setRejectReason('');
                                    }}
                                  >
                                    <X size={12} /> Reject
                                  </button>
                                </>
                              )}
                              {d.status === 'Approved' && (
                                <button
                                  className="btn btn-primary btn-sm"
                                  onClick={() => openDispatch(d)}
                                >
                                  <Truck size={12} /> Dispatch
                                </button>
                              )}
                              {d.status === 'Dispatched' && (
                                <button
                                  className="btn btn-success btn-sm"
                                  onClick={() => openReceive(d)}
                                >
                                  <PackageCheck size={12} /> Receive
                                </button>
                              )}
                              {d.status === 'Received' && (
                                <button
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => {
                                    closeDemand(d.id);
                                    onShowToast(`${d.demandNo} Closed`);
                                  }}
                                >
                                  Close
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr>
                            <td colSpan={7} style={{ background: '#f8fafc', padding: 12 }}>
                              {d.managerNote && (
                                <div className="muted" style={{ marginBottom: 6 }}>
                                  Manager note: {d.managerNote}
                                </div>
                              )}
                              {d.rejectReason && (
                                <div
                                  className="text-red"
                                  style={{ fontSize: 12, marginBottom: 6 }}
                                >
                                  Rejected: {d.rejectReason}
                                </div>
                              )}
                              <table className="data-table compact">
                                <thead>
                                  <tr>
                                    <th>Ingredient</th>
                                    <th align="right">Demanded</th>
                                    <th align="right">Approved</th>
                                    <th align="right">Dispatched</th>
                                    <th align="right">Received</th>
                                    <th align="right">Variance</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {d.lines.map((l) => {
                                    const variance =
                                      l.receivedQty !== undefined &&
                                      l.dispatchedQty !== undefined
                                        ? l.receivedQty - l.dispatchedQty
                                        : null;
                                    return (
                                      <tr key={l.ingredientId}>
                                        <td>
                                          <strong>{l.ingredientName}</strong>{' '}
                                          <span className="muted">({l.unit})</span>
                                        </td>
                                        <td align="right">{l.demandedQty}</td>
                                        <td align="right">{l.approvedQty ?? '—'}</td>
                                        <td align="right">{l.dispatchedQty ?? '—'}</td>
                                        <td align="right">{l.receivedQty ?? '—'}</td>
                                        <td align="right">
                                          {variance === null ? (
                                            <span className="muted">—</span>
                                          ) : variance === 0 ? (
                                            <span className="text-green">0</span>
                                          ) : (
                                            <span className="text-red font-bold">
                                              {variance} {l.unit}
                                            </span>
                                          )}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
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
        ) : (
        <div className="stack-md">
          {filteredDemands.length === 0 ? (
            <div className="card pad-md muted">No demands in this stage.</div>
          ) : (
            filteredDemands.map((d) => {
              const hasVariance = d.lines.some(
                (l) =>
                  l.receivedQty !== undefined &&
                  l.dispatchedQty !== undefined &&
                  l.receivedQty !== l.dispatchedQty
              );

              return (
                <div key={d.id} className="card demand-card">
                  <div className="demand-head">
                    <div className="row-actions">
                      <strong>{d.demandNo}</strong>
                      <span className="pill pill-slate">
                        {locName(d.fromLocationId)} &larr; {locName(d.supplySourceId)}
                      </span>
                      <span className={`pill ${statusPillClass(d.status)}`}>
                        {d.status}
                      </span>
                      {hasVariance && (
                        <span className="pill pill-red">
                          <AlertTriangle size={11} className="inline-icon" />{' '}
                          Transit Variance
                        </span>
                      )}
                      <span className="muted">
                        by {d.createdBy} •{' '}
                        {new Date(d.createdAt).toLocaleTimeString('en-IN')}
                      </span>
                    </div>

                    <div className="row-actions">
                      {d.status === 'Draft' && (
                        <>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleLoadDraftForEdit(d)}
                          >
                            <Edit3 size={13} /> Edit Draft
                          </button>
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => {
                              submitDemand(d.id);
                              onShowToast(`${d.demandNo} submitted to Manager`);
                            }}
                          >
                            <Send size={13} /> Submit Request
                          </button>
                          <button
                            className="icon-btn danger"
                            onClick={() => {
                              deleteDemand(d.id);
                              onShowToast(`${d.demandNo} deleted`);
                            }}
                            title="Delete Draft"
                          >
                            <Trash2 size={13} />
                          </button>
                        </>
                      )}

                      {d.status === 'Requested' && role === 'Counter' && (
                        <span className="muted">Awaiting Manager approval</span>
                      )}

                      {d.status === 'Approved' && role !== 'Counter' && (
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={() => openDispatch(d)}
                        >
                          <Truck size={13} /> Dispatch from {locName(d.supplySourceId)}
                        </button>
                      )}

                      {d.status === 'Dispatched' && (
                        <button
                          className="btn btn-success btn-sm"
                          onClick={() => openReceive(d)}
                        >
                          <PackageCheck size={13} /> Confirm Receipt
                        </button>
                      )}

                      {d.status === 'Received' && role !== 'Counter' && (
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            closeDemand(d.id);
                            onShowToast(
                              `${d.demandNo} variance acknowledged & Closed`
                            );
                          }}
                        >
                          Close Demand
                        </button>
                      )}
                    </div>
                  </div>

                  {d.managerNote && (
                    <div className="muted pad-x-md">
                      Manager note: {d.managerNote}
                    </div>
                  )}
                  {d.rejectReason && (
                    <div className="text-red pad-x-md" style={{ fontSize: 12 }}>
                      Rejected: {d.rejectReason}
                    </div>
                  )}

                  <table className="data-table compact">
                    <thead>
                      <tr>
                        <th>Ingredient</th>
                        <th align="right">Demanded</th>
                        <th align="right">Approved</th>
                        <th align="right">Dispatched</th>
                        <th align="right">Received</th>
                        <th align="right">Variance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.lines.map((l) => {
                        const variance =
                          l.receivedQty !== undefined &&
                          l.dispatchedQty !== undefined
                            ? l.receivedQty - l.dispatchedQty
                            : null;
                        return (
                          <tr key={l.ingredientId}>
                            <td>
                              <strong>{l.ingredientName}</strong>{' '}
                              <span className="muted">({l.unit})</span>
                            </td>
                            <td align="right">{l.demandedQty}</td>
                            <td align="right">{l.approvedQty ?? '—'}</td>
                            <td align="right">{l.dispatchedQty ?? '—'}</td>
                            <td align="right">{l.receivedQty ?? '—'}</td>
                            <td align="right">
                              {variance === null ? (
                                <span className="muted">—</span>
                              ) : variance === 0 ? (
                                <span className="text-green">0</span>
                              ) : (
                                <span className="text-red font-bold">
                                  {variance} {l.unit}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })
          )}
        </div>
        )}
          </>
        )}
      </section>

      {/* New Item to Demand Modal (Counter can add new item, can only demand it) */}
      {showNewIngModal && (
        <div
          className="modal-backdrop"
          onClick={() => setShowNewIngModal(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Add New Item to Demand</h3>
                <p className="muted">
                  Counter can add a new item here to raise a demand for it.
                </p>
              </div>
              <button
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
                  value={newIngName}
                  onChange={(e) => setNewIngName(e.target.value)}
                  placeholder="e.g. Aloo Tikki / Mint Chutney"
                  autoFocus
                />
              </label>
              <div className="grid-3">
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
                <label className="field">
                  <span>Demand Qty</span>
                  <input
                    type="number"
                    className="input"
                    value={newIngQty}
                    onChange={(e) => setNewIngQty(e.target.value)}
                  />
                </label>
              </div>
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setShowNewIngModal(false)}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={handleCreateNewItemAndDemand}
              >
                Add to Demand
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Approve Modal (Manager/Admin) */}
      {approveTarget && (
        <div
          className="modal-backdrop"
          onClick={() => setApproveTarget(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Approve {approveTarget.demandNo}</h3>
            </div>
            <div className="stack-sm">
              {approveTarget.lines.map((l) => (
                <div key={l.ingredientId} className="held-row">
                  <div>
                    <strong>{l.ingredientName}</strong>
                    <div className="muted">
                      Demanded: {l.demandedQty} {l.unit}
                    </div>
                  </div>
                  <input
                    type="number"
                    className="input phys-input"
                    value={approveQtys[l.ingredientId] ?? l.demandedQty}
                    onChange={(e) =>
                      setApproveQtys((prev) => ({
                        ...prev,
                        [l.ingredientId]: parseFloat(e.target.value) || 0,
                      }))
                    }
                  />
                </div>
              ))}
              <label className="field">
                <span>Route Supply Source (Warehouse / Main Store / Counter / Vendor)</span>
                <select
                  className="input"
                  value={approveSourceId}
                  onChange={(e) => setApproveSourceId(e.target.value)}
                >
                  {locations
                    .filter((l) => l.id !== approveTarget.fromLocationId)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({l.type})
                      </option>
                    ))}
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      Vendor: {v.name} ({v.category})
                    </option>
                  ))}
                </select>
              </label>
              <input
                className="input"
                placeholder="Manager note (optional)"
                value={approveNote}
                onChange={(e) => setApproveNote(e.target.value)}
              />
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setApproveTarget(null)}
              >
                Cancel
              </button>
              <button
                className="btn btn-success"
                onClick={() => {
                  approveDemand(
                    approveTarget.id,
                    approveQtys,
                    approveNote.trim() || undefined,
                    approveSourceId
                  );
                  onShowToast(
                    `${approveTarget.demandNo} approved & routed to ${locName(approveSourceId)}`
                  );
                  setApproveTarget(null);
                }}
              >
                Approve &amp; Route
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dispatch Modal (Manager/Admin) */}
      {dispatchTarget && (
        <div
          className="modal-backdrop"
          onClick={() => setDispatchTarget(null)}
        >
          <div
            className="modal-card modal-wide"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3>Dispatch {dispatchTarget.demandNo} to Counter</h3>
            </div>
            <div className="stack-md">
              {dispatchTarget.lines.map((l) => {
                const d = dispatchData[l.ingredientId];
                return (
                  <div key={l.ingredientId} className="held-row">
                    <div>
                      <strong>{l.ingredientName}</strong>
                      <div className="muted">
                        Approved: {l.approvedQty ?? l.demandedQty} {l.unit}
                      </div>
                    </div>
                    <div className="row-actions">
                      <input
                        type="number"
                        className="input phys-input"
                        value={d?.qty ?? 0}
                        onChange={(e) =>
                          setDispatchData((prev) => ({
                            ...prev,
                            [l.ingredientId]: {
                              ...prev[l.ingredientId],
                              qty: parseFloat(e.target.value) || 0,
                            },
                          }))
                        }
                      />
                      <input
                        className="input"
                        style={{ width: 110 }}
                        placeholder="Batch"
                        value={d?.batchNo ?? ''}
                        onChange={(e) =>
                          setDispatchData((prev) => ({
                            ...prev,
                            [l.ingredientId]: {
                              ...prev[l.ingredientId],
                              batchNo: e.target.value,
                            },
                          }))
                        }
                      />
                      <input
                        type="date"
                        className="input"
                        style={{ width: 140 }}
                        value={d?.expiryDate ?? ''}
                        onChange={(e) =>
                          setDispatchData((prev) => ({
                            ...prev,
                            [l.ingredientId]: {
                              ...prev[l.ingredientId],
                              expiryDate: e.target.value,
                            },
                          }))
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setDispatchTarget(null)}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  const payload = dispatchTarget.lines.map((l) => ({
                    ingredientId: l.ingredientId,
                    dispatchedQty: dispatchData[l.ingredientId]?.qty ?? 0,
                    batchNo:
                      dispatchData[l.ingredientId]?.batchNo ||
                      dispatchTarget.demandNo,
                    expiryDate:
                      dispatchData[l.ingredientId]?.expiryDate ||
                      new Date(Date.now() + 14 * 86400000)
                        .toISOString()
                        .slice(0, 10),
                  }));
                  dispatchDemand(dispatchTarget.id, payload);
                  onShowToast(
                    `${dispatchTarget.demandNo} dispatched — awaiting Counter receipt`
                  );
                  setDispatchTarget(null);
                }}
              >
                Confirm Dispatch
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Receipt Modal (Counter) */}
      {receiveTarget && (
        <div
          className="modal-backdrop"
          onClick={() => setReceiveTarget(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Confirm Receipt — {receiveTarget.demandNo}</h3>
                <p className="muted">
                  Stock moves into counter inventory only when you confirm received quantities.
                </p>
              </div>
            </div>
            <div className="stack-sm">
              {receiveTarget.lines.map((l) => (
                <div key={l.ingredientId} className="held-row">
                  <div>
                    <strong>{l.ingredientName}</strong>
                    <div className="muted">
                      Dispatched: {l.dispatchedQty ?? 0} {l.unit}
                    </div>
                  </div>
                  <input
                    type="number"
                    className="input phys-input"
                    value={receiveQtys[l.ingredientId] ?? 0}
                    onChange={(e) =>
                      setReceiveQtys((prev) => ({
                        ...prev,
                        [l.ingredientId]: parseFloat(e.target.value) || 0,
                      }))
                    }
                  />
                </div>
              ))}
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setReceiveTarget(null)}
              >
                Cancel
              </button>
              <button
                className="btn btn-success"
                onClick={() => {
                  receiveDemand(receiveTarget.id, receiveQtys);
                  onShowToast(
                    `${receiveTarget.demandNo} received into counter stock!`
                  );
                  setReceiveTarget(null);
                }}
              >
                Confirm Receipt &amp; Add to Stock
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Counter-to-Counter Transfer Modal (Simultaneous Charge-off & Stock-in) */}
      {showTransfer && (
        <div
          className="modal-backdrop"
          onClick={() => setShowTransfer(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Approve Counter / Store Stock Transfer</h3>
                <p className="muted">
                  Simultaneously charges off stock from Source and stocks in to Target.
                </p>
              </div>
              <button
                className="icon-btn"
                onClick={() => setShowTransfer(false)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="stack-md">
              <div className="grid-2">
                <label className="field">
                  <span>From Source</span>
                  <select
                    className="input"
                    value={trfFrom}
                    onChange={(e) => setTrfFrom(e.target.value)}
                  >
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>To Counter</span>
                  <select
                    className="input"
                    value={trfTo}
                    onChange={(e) => setTrfTo(e.target.value)}
                  >
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="grid-2">
                <label className="field">
                  <span>Ingredient</span>
                  <select
                    className="input"
                    value={trfIngId}
                    onChange={(e) => setTrfIngId(e.target.value)}
                  >
                    {ingredients.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} ({i.unit})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Transfer Qty</span>
                  <input
                    type="number"
                    className="input"
                    value={trfQty}
                    onChange={(e) => setTrfQty(e.target.value)}
                  />
                </label>
              </div>
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setShowTransfer(false)}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  const q = parseFloat(trfQty) || 0;
                  if (q <= 0 || trfFrom === trfTo) return;
                  approveCounterTransfer(trfFrom, trfTo, trfIngId, q);
                  onShowToast(
                    `Transferred ${q} from ${locName(trfFrom)} → ${locName(trfTo)}`
                  );
                  setShowTransfer(false);
                }}
              >
                Approve &amp; Transfer Stock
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
            <input
              className="input"
              placeholder="Reason for rejection..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              autoFocus
            />
            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setRejectTarget(null)}
              >
                Cancel
              </button>
              <button
                className="btn btn-danger"
                onClick={() => {
                  rejectDemand(
                    rejectTarget.id,
                    rejectReason.trim() || 'Rejected by Manager'
                  );
                  onShowToast(`${rejectTarget.demandNo} rejected`);
                  setRejectTarget(null);
                }}
              >
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
