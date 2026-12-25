import React, { useMemo, useState } from 'react';
import {
  Check,
  PackageCheck,
  Plus,
  Printer,
  Search,
  Send,
  Truck,
  X,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import type { DemandOrder, Ingredient, Unit } from '../types';
import {
  formatCurrency,
  formatDateTime,
  formatDoubleDigit,
  getActiveInventoryList,
  getDisplayUnit,
  getEffectiveLedger,
  getNetStockBalance,
  getUsableStock,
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
}

const DecimalQtyInput: React.FC<DecimalQtyInputProps> = ({
  baseQty,
  unit,
  onChangeBaseQty,
  placeholder = '0',
  className = 'input input-sm',
  style,
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');
  const displayVal = baseQty > 0 ? String(toDisplayQty(baseQty, unit)) : '';

  return (
    <input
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

interface DemandScreenProps {
  onShowToast: (msg: string) => void;
}

export const DemandScreen: React.FC<DemandScreenProps> = ({ onShowToast }) => {
  const {
    role,
    loggedInDisplayName,
    activeCounterId,
    locations,
    vendors,
    ingredients: rawIngredients,
    batches,
    ledger: rawLedger = [],
    bills = [],
    demands,
    menuItems = [],
    appSettings,
    addIngredient,
    createDemand,
    approveDemand,
    rejectDemand,
    dispatchDemand,
    receiveDemand,
    receiveStockBatch,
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
  const isDirectMenu = appSettings?.inventoryMode === 'direct_menu';
  const ledger = useMemo(
    () => getEffectiveLedger(appSettings?.inventoryMode, rawLedger, bills),
    [appSettings?.inventoryMode, rawLedger, bills]
  );
  const ingredients = useMemo(
    () => getActiveInventoryList(appSettings?.inventoryMode, rawIngredients, menuItems),
    [appSettings?.inventoryMode, rawIngredients, menuItems]
  );

  // Counter tabs: 'new' | 'history' | 'transfer'
  const [counterTab, setCounterTab] = useState<'new' | 'history' | 'transfer'>('new');
  const [ingSearch, setIngSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'All' | Ingredient['category']>('All');
  const [sortKey, setSortKey] = useState<
    'name' | 'category' | 'unit' | 'rate' | 'stock' | 'reorder' | 'qty' | 'amount' | null
  >(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  // Row-level demand quantities keyed by ingredientId
  const [rowDemands, setRowDemands] = useState<Record<string, number>>({});

  // Left rail mode: 'category' | 'menu'
  const [railMode, setRailMode] = useState<'category' | 'menu'>('category');
  const [selectedMenuId, setSelectedMenuId] = useState<string>('ALL');
  const [railSearch, setRailSearch] = useState('');
  const [expandedUsageIngId, setExpandedUsageIngId] = useState<string | null>(null);

  // Manager tabs & filters
  const [managerTab, setManagerTab] = useState<'review' | 'new' | 'all' | 'transfer'>('review');
  const [selectedVendorId, setSelectedVendorId] = useState<string>(vendors[0]?.id || '');
  const [vendorNote, setVendorNote] = useState('');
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

  // Manager Vendor -> Main Store Receive modal (with Qty +/- and Weighted Avg Rate)
  const [vendorReceiveTarget, setVendorReceiveTarget] = useState<DemandOrder | null>(null);
  const [vendorRecQtys, setVendorRecQtys] = useState<Record<string, number>>({});
  const [vendorRecRates, setVendorRecRates] = useState<Record<string, number>>({});
  const [vendorRecRateText, setVendorRecRateText] = useState<Record<string, string>>({});
  const [vendorRecExpiry, setVendorRecExpiry] = useState<string>(() =>
    new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)
  );

  const openVendorReceiveModal = (d: DemandOrder) => {
    const qMap: Record<string, number> = {};
    const rMap: Record<string, number> = {};
    const tMap: Record<string, string> = {};
    for (const l of d.lines) {
      qMap[l.ingredientId] = l.approvedQty ?? l.demandedQty;
      const ing = ingredients.find((i) => i.id === l.ingredientId);
      const baseRate = ing?.costPerUnit ?? 0;
      const dispRate = toDisplayRate(baseRate, ing?.unit ?? l.unit);
      rMap[l.ingredientId] = baseRate;
      tMap[l.ingredientId] = dispRate.toFixed(2);
    }
    setVendorRecQtys(qMap);
    setVendorRecRates(rMap);
    setVendorRecRateText(tMap);
    setVendorRecExpiry(new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10));
    setVendorReceiveTarget(d);
  };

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

  const toggleSort = (
    key: 'name' | 'category' | 'unit' | 'rate' | 'stock' | 'reorder' | 'qty' | 'amount'
  ) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const renderSortArrow = (
    key: 'name' | 'category' | 'unit' | 'rate' | 'stock' | 'reorder' | 'qty' | 'amount'
  ) => {
    if (sortKey !== key) return <span style={{ opacity: 0.45, marginLeft: 4 }}>⇅</span>;
    return <span style={{ marginLeft: 4, color: '#2563eb' }}>{sortDir === 'asc' ? '▲' : '▼'}</span>;
  };

  const selectedMenuObj = useMemo(
    () =>
      railMode === 'menu' && selectedMenuId !== 'ALL'
        ? menuItems.find((m) => m.id === selectedMenuId) ?? null
        : null,
    [railMode, selectedMenuId, menuItems]
  );

  const filteredIngredients = useMemo(() => {
    const selectedRecipeIds = selectedMenuObj
      ? new Set(selectedMenuObj.recipe.map((r) => r.ingredientId))
      : null;

    const list = ingredients.filter((i) => {
      const catOk =
        railMode === 'menu'
          ? selectedRecipeIds === null || selectedRecipeIds.has(i.id)
          : catFilter === 'All' || i.category === catFilter;
      const searchOk = i.name.toLowerCase().includes(ingSearch.toLowerCase());
      return catOk && searchOk;
    });
    if (!sortKey) return list;
    const stockLoc = isManager ? 'main-store' : activeCounterId;
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sortKey) {
        case 'name':
          return a.name.localeCompare(b.name) * dir;
        case 'category':
          return a.category.localeCompare(b.category) * dir;
        case 'unit':
          return a.unit.localeCompare(b.unit) * dir;
        case 'rate':
          return (a.costPerUnit - b.costPerUnit) * dir;
        case 'stock':
          return (
            (getUsableStock(batches, a.id, stockLoc) -
              getUsableStock(batches, b.id, stockLoc)) *
            dir
          );
        case 'reorder':
          return (a.reorderLevel - b.reorderLevel) * dir;
        case 'qty':
          return ((rowDemands[a.id] || 0) - (rowDemands[b.id] || 0)) * dir;
        case 'amount':
          return (
            ((rowDemands[a.id] || 0) * a.costPerUnit -
              (rowDemands[b.id] || 0) * b.costPerUnit) *
            dir
          );
        default:
          return 0;
      }
    });
  }, [
    ingredients,
    catFilter,
    ingSearch,
    sortKey,
    sortDir,
    isManager,
    activeCounterId,
    batches,
    rowDemands,
    railMode,
    selectedMenuObj,
  ]);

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

  const ingredientUsageMap = useMemo(() => {
    const map = new Map<string, { name: string; isOffline: boolean }[]>();
    const stockLoc = isManager ? 'main-store' : activeCounterId;
    for (const m of menuItems) {
      if (m.status !== 'Live') continue;
      for (const line of m.recipe) {
        const avail = getUsableStock(batches, line.ingredientId, stockLoc);
        const list = map.get(line.ingredientId) ?? [];
        list.push({ name: m.name, isOffline: avail < line.qty });
        map.set(line.ingredientId, list);
      }
    }
    return map;
  }, [menuItems, batches, isManager, activeCounterId]);

  const liveMenuItemsForDemand = useMemo(
    () =>
      menuItems.filter(
        (m) => m.status === 'Live' && m.recipe.length > 0
      ),
    [menuItems]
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
      const vObj = vendors.find((v) => v.id === selectedVendorId);
      const noteText = `Vendor: ${vObj ? `${vObj.name} (${vObj.phone})` : 'External Vendor'}${
        vendorNote.trim() ? ` • ${vendorNote.trim()}` : ''
      }`;
      createDemand(lines, false, 'main-store', selectedVendorId || 'vendor', noteText);
      setRowDemands({});
      setVendorNote('');
      setManagerTab('all');
      onShowToast(`Manager Vendor Demand saved for Main Store (${lines.length} items).`);
      return;
    }
    createDemand(lines, false, activeCounterId, 'main-store');
    setRowDemands({});
    setCounterTab('history');
    onShowToast(`Demand sent to Manager (${lines.length} items).`);
  };

  const printVendorDemandPdf = (
    lines: {
      ingredientId: string;
      ingredientName: string;
      unit: Unit;
      demandedQty: number;
    }[],
    vendorId?: string,
    note?: string,
    demandNo?: string
  ) => {
    if (lines.length === 0) {
      onShowToast('Select at least one ingredient quantity before printing PDF.');
      return;
    }
    const escHtml = (v: unknown) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    const vObj = vendors.find((v) => v.id === (vendorId || selectedVendorId));
    const win = window.open('', '_blank', 'width=920,height=720');
    if (!win) {
      onShowToast('Pop-up blocked. Please allow pop-ups to print/save PDF.');
      return;
    }
    const rowsHtml = lines
      .map((l, idx) => {
        const ing = ingredients.find((i) => i.id === l.ingredientId);
        const curStock = getUsableStock(batches, l.ingredientId, 'main-store');
        return `
          <tr>
            <td>${idx + 1}</td>
            <td><strong>${escHtml(l.ingredientName)}</strong></td>
            <td>${escHtml(ing?.category || '-')}</td>
            <td style="text-align:right">${toDisplayQty(curStock, l.unit)} ${escHtml(getDisplayUnit(l.unit))}</td>
            <td style="text-align:right"><strong>${toDisplayQty(l.demandedQty, l.unit)} ${escHtml(getDisplayUnit(l.unit))}</strong></td>
          </tr>
        `;
      })
      .join('');

    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Vendor Demand PDF - ${escHtml(demandNo || 'Main Store')}</title>
          <style>
            body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; padding: 28px; }
            .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; }
            .hdr h1 { margin: 0; font-size: 20px; }
            .hdr p { margin: 3px 0 0; font-size: 12.5px; color: #475569; }
            .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; margin-bottom: 16px; font-size: 13px; }
            table { width: 100%; border-collapse: collapse; font-size: 13px; }
            th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
            th { background: #f1f5f9; font-weight: 700; }
            .tot { text-align: right; margin-top: 14px; font-size: 14px; font-weight: 700; }
            .sigs { display: flex; justify-content: space-between; margin-top: 44px; font-size: 12.5px; color: #334155; }
            .sig-line { border-top: 1px solid #64748b; width: 200px; padding-top: 6px; text-align: center; }
            @media print { body { padding: 12px; } }
          </style>
        </head>
        <body>
          <div class="hdr">
            <div>
              <h1>FOOD ON WHEELS — MANAGER STOCK DEMAND</h1>
              <p>Purchase Order: Vendor &rarr; Main Store</p>
            </div>
            <div style="text-align:right; font-size:12.5px;">
              <div><strong>Ref:</strong> ${escHtml(demandNo || `PO-${Date.now().toString().slice(-5)}`)}</div>
              <div><strong>Date:</strong> ${escHtml(formatDateTime(new Date().toISOString()))}</div>
            </div>
          </div>
          <div class="meta">
            <div>
              <div><strong>To Vendor:</strong> ${escHtml(vObj ? vObj.name : 'External Vendor')}</div>
              <div><strong>Phone:</strong> ${escHtml(vObj?.phone || '—')} • <strong>Category:</strong> ${escHtml(vObj?.category || '—')}</div>
            </div>
            <div>
              <div><strong>Deliver To:</strong> MAIN STORE (MANAGER)</div>
              <div><strong>Requested By:</strong> ${escHtml(loggedInDisplayName || role)}</div>
              ${note ? `<div><strong>Note:</strong> ${escHtml(note)}</div>` : ''}
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th style="width:34px">#</th>
                <th>Ingredient</th>
                <th>Category</th>
                <th style="text-align:right">Main Store Stock</th>
                <th style="text-align:right">Order Qty</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <div class="tot">Total Requested Items: ${lines.length}</div>
          <div class="sigs">
            <div class="sig-line">Manager Signature (${loggedInDisplayName || 'Manager'})</div>
            <div class="sig-line">Vendor / Supplier Signature</div>
          </div>
        </body>
      </html>
    `);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  };

  const filteredDemands = useMemo(
    () =>
      demands.filter((d) => {
        if (isCounter && d.fromLocationId !== activeCounterId) return false;
        if (!isCounter && counterFilter !== 'All' && d.fromLocationId !== counterFilter) {
          return false;
        }
        if (statusFilter !== 'All' && d.status !== statusFilter) return false;
        return true;
      }),
    [demands, isCounter, activeCounterId, counterFilter, statusFilter]
  );

  const managerActionableDemands = useMemo(
    () =>
      demands.filter(
        (d) =>
          d.fromLocationId !== 'main-store' &&
          (counterFilter === 'All' || d.fromLocationId === counterFilter) &&
          (d.status === 'Requested' || d.status === 'Approved')
      ),
    [demands, counterFilter]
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
    inlineSourceMap[d.id] || d.supplySourceId || 'main-store';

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
            <div
              className="row-actions"
              style={{ width: '100%', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}
            >
              <div className="period-tabs">
                <button
                  type="button"
                  className={`period-tab ${managerTab === 'review' ? 'active' : ''}`}
                  onClick={() => setManagerTab('review')}
                >
                  Counters Demands ({managerActionableDemands.length})
                </button>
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

              {isManager && (
                <div className="row-actions" style={{ gap: 8, marginLeft: 'auto', flexWrap: 'wrap' }}>
                  {managerTab === 'new' && (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={selectedDemandCount === 0}
                        onClick={() => {
                          const lines = Object.entries(rowDemands)
                            .filter(([, q]) => q > 0)
                            .map(([ingredientId, qty]) => {
                              const ing = ingredients.find((i) => i.id === ingredientId);
                              return {
                                ingredientId,
                                ingredientName: ing?.name || ingredientId,
                                unit: ing?.unit || 'pcs',
                                demandedQty: qty,
                              };
                            });
                          printVendorDemandPdf(lines, selectedVendorId, vendorNote);
                        }}
                      >
                        <Printer size={14} /> Print / Save PDF ({selectedDemandCount})
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={selectedDemandCount === 0}
                        onClick={handleSendDemand}
                      >
                        <Send size={14} /> Save Vendor Demand ({selectedDemandCount})
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className={`btn btn-sm ${managerTab === 'new' ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => setManagerTab('new')}
                  >
                    <Truck size={14} /> Main Store Demands (Vendor &rarr; Main Store)
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* COUNTER-TO-MAIN-STORE VIEW: TAB 1 — LEFT CATEGORY SIDEBAR + BEAUTIFUL DEMAND TABLE */}
      {((isCounter && counterTab === 'new') || (isManager && managerTab === 'new')) && (
        <div className="demand-cat-layout">
          <aside className="pos-cat-rail demand-cat-rail" aria-label="Ingredient categories or menu items">
            {!isDirectMenu && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 4,
                padding: 4,
                borderRadius: 10,
                background: '#f1f5f9',
                border: '1px solid #e2e8f0',
                marginBottom: 4,
              }}
            >
              <button
                type="button"
                className={`btn btn-sm ${railMode === 'category' ? 'btn-primary' : 'btn-ghost'}`}
                style={{ padding: '5px 6px', fontSize: 11.5, justifyContent: 'center' }}
                onClick={() => setRailMode('category')}
              >
                Category
              </button>
              <button
                type="button"
                className={`btn btn-sm ${railMode === 'menu' ? 'btn-primary' : 'btn-ghost'}`}
                style={{ padding: '5px 6px', fontSize: 11.5, justifyContent: 'center' }}
                onClick={() => setRailMode('menu')}
              >
                Menu
              </button>
            </div>
            )}

            <div
              className="search-box"
              style={{
                width: '100%',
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
                placeholder={railMode === 'menu' ? 'Search menu...' : 'Search category...'}
                value={railSearch}
                onChange={(e) => setRailSearch(e.target.value)}
                style={{ fontSize: 12.5 }}
              />
            </div>

            {railMode === 'category' ? (
              categories
                .filter((c) => c === 'All' || c.toLowerCase().includes(railSearch.toLowerCase()))
                .map((c) => {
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
              })
            ) : (
              <>
                <button
                  type="button"
                  className={`cat-rail-card ${selectedMenuId === 'ALL' ? 'active' : ''}`}
                  style={{ '--cat-tint': '#e0f2fe' } as React.CSSProperties}
                  onClick={() => setSelectedMenuId('ALL')}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 6 }}>
                    <span className="cat-rail-label">All Menus</span>
                    <span className="muted" style={{ fontSize: 11 }}>{ingredients.length}</span>
                  </div>
                </button>
                {liveMenuItemsForDemand
                  .filter((m) => m.name.toLowerCase().includes(railSearch.toLowerCase()))
                  .map((m) => {
                  const menuTints: Record<string, string> = {
                    Burgers: '#ede9fe',
                    'Fries & Sides': '#dcfce7',
                    Wraps: '#e0e7ff',
                    Paninis: '#fce7f3',
                    Sandwiches: '#f3e8ff',
                    Momos: '#ffedd5',
                    Biryani: '#fef9c3',
                    Beverages: '#cffafe',
                    Combos: '#f1f5f9',
                  };
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className={`cat-rail-card ${selectedMenuId === m.id ? 'active' : ''}`}
                      style={{ '--cat-tint': menuTints[m.category] || '#f8fafc' } as React.CSSProperties}
                      onClick={() => setSelectedMenuId(m.id)}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 6 }}>
                        <span className="cat-rail-label" style={{ textAlign: 'left' }}>{m.name}</span>
                        <span className="muted" style={{ fontSize: 11 }}>{m.recipe.length}</span>
                      </div>
                    </button>
                  );
                })}
              </>
            )}
          </aside>

          <div className="demand-table-main">
            {isManager && managerTab === 'new' && (
              <div
                className="card pad-sm row-actions"
                style={{
                  marginBottom: 10,
                  gap: 10,
                  flexWrap: 'wrap',
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                }}
              >
                <span style={{ fontSize: 12.5, fontWeight: 700, color: '#1e40af' }}>
                  Vendor &rarr; Main Store:
                </span>
                <select
                  className="input input-sm"
                  style={{ minWidth: 220 }}
                  value={selectedVendorId}
                  onChange={(e) => setSelectedVendorId(e.target.value)}
                >
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.category})
                    </option>
                  ))}
                </select>
                <input
                  className="input input-sm"
                  style={{ flex: 1, minWidth: 180 }}
                  placeholder="Optional note for Vendor PO (e.g. Morning delivery)"
                  value={vendorNote}
                  onChange={(e) => setVendorNote(e.target.value)}
                />
              </div>
            )}

            <div className="stock-toolbar" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
              <div className="search-box" style={{ maxWidth: 340, flex: 1 }}>
                <Search size={15} />
                <input
                  type="text"
                  placeholder="Search ingredients..."
                  value={ingSearch}
                  onChange={(e) => setIngSearch(e.target.value)}
                />
              </div>
              {selectedMenuObj && (
                <span className="pill pill-indigo" style={{ fontSize: 12 }}>
                  Menu: <strong>{selectedMenuObj.name}</strong> ({selectedMenuObj.recipe.length} ingredients)
                </span>
              )}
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
                    <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => toggleSort('name')}>
                      Ingredient{renderSortArrow('name')}
                    </th>
                    <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => toggleSort('category')}>
                      Category{renderSortArrow('category')}
                    </th>
                    <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => toggleSort('unit')}>
                      Unit{renderSortArrow('unit')}
                    </th>
                    {!(isManager && managerTab === 'new') && (
                      <th
                        style={{ textAlign: 'right', cursor: 'pointer', userSelect: 'none' }}
                        onClick={() => toggleSort('rate')}
                      >
                        Rate{renderSortArrow('rate')}
                      </th>
                    )}
                    <th
                      style={{ textAlign: 'center', cursor: 'pointer', userSelect: 'none' }}
                      onClick={() => toggleSort('stock')}
                    >
                      {!isManager ? 'Counter Stock' : 'Stock'}{renderSortArrow('stock')}
                    </th>
                    {!isManager && (
                      <th style={{ textAlign: 'center', userSelect: 'none' }}>
                        Main Store
                      </th>
                    )}
                    <th
                      style={{ textAlign: 'center', cursor: 'pointer', userSelect: 'none' }}
                      onClick={() => toggleSort('reorder')}
                    >
                      Reorder{renderSortArrow('reorder')}
                    </th>
                    <th
                      style={{ width: 120, textAlign: 'center', cursor: 'pointer', userSelect: 'none' }}
                      onClick={() => toggleSort('qty')}
                    >
                      Demand Qty{renderSortArrow('qty')}
                    </th>
                    {!(isManager && managerTab === 'new') && (
                      <th
                        style={{ width: 110, textAlign: 'right', cursor: 'pointer', userSelect: 'none' }}
                        onClick={() => toggleSort('amount')}
                      >
                        Amount{renderSortArrow('amount')}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {filteredIngredients.map((ing, idx) => {
                    const stockLoc = isManager ? 'main-store' : activeCounterId;
                    const stock = getNetStockBalance(batches, ledger, ing.id, stockLoc);
                    const mainStoreStock = !isManager
                      ? getNetStockBalance(batches, ledger, ing.id, 'main-store')
                      : stock;
                    const isLow = stock <= ing.reorderLevel;
                    const demandQty = rowDemands[ing.id] || 0;
                    const lineAmt = demandQty * ing.costPerUnit;
                    const menuPhoto = isDirectMenu && isDirectMenuIngredientId(ing.id)
                      ? menuItems.find((m) => `direct-${m.id}` === ing.id)?.image
                      : undefined;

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
                        <td className="muted">{formatDoubleDigit(idx + 1)}</td>
                        <td>
                          <div className="row-actions" style={{ gap: 8, alignItems: 'center' }}>
                            {menuPhoto && (
                              <img
                                src={menuPhoto}
                                alt={ing.name}
                                style={{ width: 28, height: 28, borderRadius: 6, objectFit: 'cover', flexShrink: 0 }}
                              />
                            )}
                            <div>
                              <strong>{ing.name}</strong>
                              {(() => {
                                const usages = ingredientUsageMap.get(ing.id) ?? [];
                                if (usages.length === 0) return null;
                                const offlineNames = usages.filter((u) => u.isOffline).map((u) => u.name);
                                const allNames = usages.map((u) => u.name);
                                const isUsageOpen = expandedUsageIngId === ing.id;
                                return (
                                  <div style={{ fontSize: 11, marginTop: 3 }}>
                                    <button
                                      type="button"
                                      tabIndex={-1}
                                      onClick={() =>
                                        setExpandedUsageIngId(isUsageOpen ? null : ing.id)
                                      }
                                      style={{
                                        background: offlineNames.length > 0 ? '#fef2f2' : '#f1f5f9',
                                        color: offlineNames.length > 0 ? '#dc2626' : '#475569',
                                        border: `1px solid ${offlineNames.length > 0 ? '#fecaca' : '#cbd5e1'}`,
                                        borderRadius: 999,
                                        padding: '1px 8px',
                                        fontSize: 10.5,
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                      }}
                                      title="Click to view menu items"
                                    >
                                      {offlineNames.length > 0
                                        ? `${offlineNames.length} Offline • ${allNames.length} Menus`
                                        : `${allNames.length} Menus`}
                                      {isUsageOpen ? ' ▲' : ' ▼'}
                                    </button>
                                    {isUsageOpen && (
                                      <div
                                        style={{
                                          marginTop: 6,
                                          padding: '6px 8px',
                                          borderRadius: 8,
                                          background: '#f8fafc',
                                          border: '1px solid #e2e8f0',
                                          display: 'flex',
                                          flexDirection: 'column',
                                          gap: 4,
                                        }}
                                      >
                                        {usages.map((u, uIdx) => (
                                          <div
                                            key={`${ing.id}-u-${uIdx}`}
                                            style={{
                                              display: 'flex',
                                              alignItems: 'center',
                                              justifyContent: 'space-between',
                                              gap: 8,
                                              fontSize: 11.5,
                                              color: u.isOffline ? '#dc2626' : '#1e293b',
                                              fontWeight: u.isOffline ? 600 : 500,
                                            }}
                                          >
                                            <span>• {u.name}</span>
                                            <span
                                              style={{
                                                fontSize: 10,
                                                fontWeight: 700,
                                                color: u.isOffline ? '#dc2626' : '#16a34a',
                                              }}
                                            >
                                              {u.isOffline ? 'Offline' : 'OK'}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="pill pill-slate">{ing.category}</span>
                        </td>
                        <td className="muted">{getDisplayUnit(ing.unit)}</td>
                        {!(isManager && managerTab === 'new') && (
                          <td style={{ textAlign: 'right' }} className="muted">
                            {formatCurrency(toDisplayRate(ing.costPerUnit, ing.unit))}
                          </td>
                        )}
                        <td style={{ textAlign: 'center' }}>
                          <span className={`pill ${isLow ? 'pill-red' : 'pill-green'}`}>
                            {formatDoubleDigit(toDisplayQty(stock, ing.unit))} {getDisplayUnit(ing.unit)}
                          </span>
                        </td>
                        {!isManager && (
                          <td style={{ textAlign: 'center' }}>
                            <span
                              className={`pill ${mainStoreStock > 0 ? 'pill-amber' : 'pill-red'}`}
                              style={
                                mainStoreStock > 0
                                  ? { background: '#fef08a', color: '#854d0e', border: '1px solid #facc15', fontWeight: 700 }
                                  : { background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5', fontWeight: 700 }
                              }
                            >
                              {formatDoubleDigit(toDisplayQty(mainStoreStock, ing.unit))} {getDisplayUnit(ing.unit)}
                            </span>
                          </td>
                        )}
                        <td style={{ textAlign: 'center' }} className="muted">
                          {formatDoubleDigit(toDisplayQty(ing.reorderLevel, ing.unit))} {getDisplayUnit(ing.unit)}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <DecimalQtyInput
                            baseQty={demandQty}
                            unit={ing.unit}
                            style={{
                              width: 80,
                              textAlign: 'center',
                              fontWeight: 700,
                            }}
                            onChangeBaseQty={(q) => setRowQty(ing.id, q)}
                          />
                        </td>
                        {!(isManager && managerTab === 'new') && (
                          <td style={{ textAlign: 'right' }}>
                            <strong className={lineAmt > 0 ? 'text-green' : 'muted'}>
                              {lineAmt > 0 ? formatCurrency(lineAmt) : '—'}
                            </strong>
                          </td>
                        )}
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
              <div className="muted">
                {isManager && managerTab === 'new'
                  ? 'Selected for Vendor Demand'
                  : `Demand Placed Amount (${selectedDemandCount} items)`}
              </div>
              <div className="kpi-value text-green">
                {isManager && managerTab === 'new'
                  ? `${selectedDemandCount} Items`
                  : formatCurrency(selectedDemandAmount)}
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
                              ({toDisplayQty(qty, ing?.unit || 'pcs')} {getDisplayUnit(ing?.unit || 'pcs')})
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

      {/* MANAGER / MAIN STORE VIEW: 3-COLUMN REVIEW & DISPATCH (MATCHING COUNTER UI) */}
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
                              <td className="muted">{getDisplayUnit(ing?.unit ?? l.unit)}</td>
                              <td style={{ textAlign: 'right' }} className="muted">
                                {formatCurrency(toDisplayRate(ing?.costPerUnit ?? 0, ing?.unit ?? l.unit))}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                {locations.some((loc) => loc.id === srcId)
                                  ? `${toDisplayQty(srcStock, ing?.unit ?? l.unit)} ${getDisplayUnit(ing?.unit ?? l.unit)}`
                                  : 'Vendor'}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                {formatDoubleDigit(toDisplayQty(l.demandedQty, ing?.unit ?? l.unit))}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                {canEdit ? (
                                  <DecimalQtyInput
                                    baseQty={qty}
                                    unit={ing?.unit ?? l.unit}
                                    placeholder="00"
                                    style={{
                                      width: 78,
                                      textAlign: 'center',
                                      fontWeight: 700,
                                    }}
                                    onChangeBaseQty={(q) => setInlineQty(d.id, l.ingredientId, q)}
                                  />
                                ) : (
                                  <strong>{formatDoubleDigit(toDisplayQty(qty, ing?.unit ?? l.unit))}</strong>
                                )}
                              </td>
                              <td style={{ textAlign: 'center' }}>
                                {l.receivedQty === undefined ? (
                                  <span className="muted">—</span>
                                ) : (() => {
                                  const unit = ing?.unit ?? l.unit;
                                  const expectedQty = l.dispatchedQty ?? l.approvedQty ?? l.demandedQty;
                                  const dispRec = toDisplayQty(l.receivedQty, unit);
                                  const dispExp = toDisplayQty(expectedQty, unit);
                                  const diff = Number((dispRec - dispExp).toFixed(3));
                                  const isMatch = diff === 0;
                                  return (
                                    <span className={`pill ${isMatch ? 'pill-green' : 'pill-red'}`}>
                                      {formatDoubleDigit(dispRec)}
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
                        disabled={!canEdit}
                        value={srcId}
                        onChange={(e) =>
                          setInlineSourceMap((p) => ({ ...p, [d.id]: e.target.value }))
                        }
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
                            if (isManager) {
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

                        {isManager && d.status === 'Requested' && (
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
                      {(() => {
                        const isInlineVendorReceiving =
                          isManager &&
                          d.fromLocationId === 'main-store' &&
                          vendorReceiveTarget?.id === d.id;
                        return (
                      <table className="data-table demand-pretty-table">
                        <thead>
                          <tr>
                            <th style={{ width: 34 }}>#</th>
                            <th>Ingredient</th>
                            <th>Category</th>
                            <th>Unit</th>
                            <th style={{ textAlign: 'right' }}>
                              {isInlineVendorReceiving ? 'Old Rate' : 'Rate'}
                            </th>
                            <th style={{ textAlign: 'center' }}>Demanded</th>
                            {!isInlineVendorReceiving && (
                              <th style={{ textAlign: 'center' }}>Dispatched</th>
                            )}
                            <th style={{ width: 110, textAlign: 'center' }}>
                              {isInlineVendorReceiving ? 'Received Qty (+/-)' : 'Received Qty'}
                            </th>
                            {isInlineVendorReceiving && (
                              <>
                                <th style={{ width: 110, textAlign: 'right' }}>New Rate (₹)</th>
                                <th style={{ textAlign: 'right' }}>New Avg Rate</th>
                              </>
                            )}
                            <th style={{ textAlign: 'right' }}>Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {d.lines.map((l, idx) => {
                            const ing = ingredients.find((i) => i.id === l.ingredientId);
                            const oldRate = ing?.costPerUnit ?? 0;
                            const oldQty = batches
                              .filter((b) => b.ingredientId === l.ingredientId && b.qtyRemaining > 0)
                              .reduce((s, b) => s + b.qtyRemaining, 0);
                            const dispQty = l.dispatchedQty ?? l.approvedQty ?? 0;
                            const vRecQty = vendorRecQtys[l.ingredientId] ?? l.demandedQty;
                            const vNewRate = vendorRecRates[l.ingredientId] ?? oldRate;
                            const vAvgRate =
                              oldQty + vRecQty > 0
                                ? Math.round(
                                    ((oldQty * oldRate + vRecQty * vNewRate) / (oldQty + vRecQty)) *
                                      100
                                  ) / 100
                                : vNewRate;
                            const recQty = isInlineVendorReceiving
                              ? vRecQty
                              : canReceive
                                ? getInlineReceiveQty(d, l.ingredientId, dispQty)
                                : l.receivedQty ?? dispQty;
                            const lineAmt = isInlineVendorReceiving
                              ? vRecQty * vNewRate
                              : (canReceive
                                  ? recQty
                                  : l.receivedQty ??
                                    l.dispatchedQty ??
                                    l.approvedQty ??
                                    l.demandedQty) * oldRate;

                            return (
                              <tr key={l.ingredientId}>
                                <td className="muted">{idx + 1}</td>
                                <td>
                                  <strong>{ing?.name ?? l.ingredientId}</strong>
                                </td>
                                <td>
                                  <span className="pill pill-slate">{ing?.category ?? '—'}</span>
                                </td>
                                <td className="muted">{getDisplayUnit(ing?.unit ?? l.unit)}</td>
                                <td style={{ textAlign: 'right' }} className="muted">
                                  {isInlineVendorReceiving
                                    ? `₹${toDisplayRate(oldRate, ing?.unit ?? l.unit).toFixed(2)}`
                                    : formatCurrency(toDisplayRate(oldRate, ing?.unit ?? l.unit))}
                                </td>
                                <td style={{ textAlign: 'center' }}>
                                  {formatDoubleDigit(toDisplayQty(l.demandedQty, ing?.unit ?? l.unit))}
                                </td>
                                {!isInlineVendorReceiving && (
                                  <td style={{ textAlign: 'center' }}>
                                    {l.dispatchedQty !== undefined
                                      ? formatDoubleDigit(toDisplayQty(l.dispatchedQty, ing?.unit ?? l.unit))
                                      : '—'}
                                  </td>
                                )}
                                <td style={{ textAlign: 'center' }}>
                                  {isInlineVendorReceiving ? (
                                    <DecimalQtyInput
                                      baseQty={vRecQty}
                                      unit={ing?.unit ?? l.unit}
                                      style={{
                                        width: 86,
                                        textAlign: 'center',
                                        fontWeight: 700,
                                      }}
                                      onChangeBaseQty={(q) =>
                                        setVendorRecQtys((prev) => ({
                                          ...prev,
                                          [l.ingredientId]: q,
                                        }))
                                      }
                                    />
                                  ) : canReceive ? (
                                    <DecimalQtyInput
                                      baseQty={recQty}
                                      unit={ing?.unit ?? l.unit}
                                      style={{
                                        width: 80,
                                        textAlign: 'center',
                                        fontWeight: 700,
                                      }}
                                      onChangeBaseQty={(q) =>
                                        setInlineReceiveQty(d.id, l.ingredientId, q)
                                      }
                                    />
                                  ) : (
                                    <strong>
                                      {l.receivedQty !== undefined
                                        ? formatDoubleDigit(toDisplayQty(l.receivedQty, ing?.unit ?? l.unit))
                                        : '—'}
                                    </strong>
                                  )}
                                </td>
                                {isInlineVendorReceiving && (
                                  <>
                                    <td style={{ textAlign: 'right' }}>
                                      <input
                                        type="text"
                                        inputMode="decimal"
                                        className="input input-sm"
                                        style={{
                                          width: 90,
                                          textAlign: 'right',
                                          fontWeight: 700,
                                        }}
                                        value={
                                          vendorRecRateText[l.ingredientId] ??
                                          toDisplayRate(vNewRate, ing?.unit ?? l.unit).toFixed(2)
                                        }
                                        onChange={(e) => {
                                          const raw = e.target.value.replace(/[^0-9.]/g, '');
                                          const unit = ing?.unit ?? l.unit;
                                          setVendorRecRateText((prev) => ({
                                            ...prev,
                                            [l.ingredientId]: raw,
                                          }));
                                          setVendorRecRates((prev) => ({
                                            ...prev,
                                            [l.ingredientId]: toBaseRate(
                                              Math.max(0, parseFloat(raw) || 0),
                                              unit
                                            ),
                                          }));
                                        }}
                                        onBlur={(e) => {
                                          const unit = ing?.unit ?? l.unit;
                                          const dispNum = Number(
                                            Math.max(0, parseFloat(e.target.value) || 0).toFixed(2)
                                          );
                                          setVendorRecRates((prev) => ({
                                            ...prev,
                                            [l.ingredientId]: toBaseRate(dispNum, unit),
                                          }));
                                          setVendorRecRateText((prev) => ({
                                            ...prev,
                                            [l.ingredientId]: dispNum.toFixed(2),
                                          }));
                                        }}
                                      />
                                    </td>
                                    <td style={{ textAlign: 'right' }}>
                                      <strong
                                        className={vAvgRate !== oldRate ? 'text-blue' : 'text-green'}
                                      >
                                        ₹{toDisplayRate(vAvgRate, ing?.unit ?? l.unit).toFixed(2)}
                                      </strong>
                                    </td>
                                  </>
                                )}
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
                        );
                      })()}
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
                          <span className={`pill ${statusBadgeClass(d.status)}`}>
                            {d.fromLocationId === 'main-store' && d.status === 'Closed'
                              ? 'Received'
                              : d.status}
                          </span>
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

                      {isManager && d.fromLocationId === 'main-store' && (
                        <div className="stack-xs">
                          <div className="row-actions" style={{ gap: 8, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              style={{ flex: 1, justifyContent: 'center' }}
                              onClick={() =>
                                printVendorDemandPdf(
                                  d.lines,
                                  d.supplySourceId,
                                  d.managerNote,
                                  d.demandNo
                                )
                              }
                            >
                              <Printer size={14} /> Print Vendor PDF
                            </button>
                            {d.status !== 'Received' &&
                              d.status !== 'Closed' &&
                              d.status !== 'Rejected' &&
                              vendorReceiveTarget?.id !== d.id && (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  style={{ flex: 1, justifyContent: 'center' }}
                                  onClick={() => openVendorReceiveModal(d)}
                                >
                                  <PackageCheck size={14} /> Receive to Main Store
                                </button>
                              )}
                            {(d.status === 'Received' || d.status === 'Closed') && (
                              <span
                                className="pill pill-green"
                                style={{
                                  flex: 1,
                                  justifyContent: 'center',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 5,
                                  padding: '6px 12px',
                                  fontWeight: 700,
                                }}
                              >
                                <PackageCheck size={14} /> Received
                              </span>
                            )}
                          </div>

                          {vendorReceiveTarget?.id === d.id && (
                            <div
                              className="card stack-xs"
                              style={{
                                background: '#eff6ff',
                                border: '1px solid #bfdbfe',
                                padding: '10px 12px',
                              }}
                            >
                              <label className="field">
                                <span style={{ fontSize: 11.5, fontWeight: 700 }}>
                                  Batch Expiry Date
                                </span>
                                <input
                                  type="date"
                                  className="input input-sm"
                                  value={vendorRecExpiry}
                                  onChange={(e) => setVendorRecExpiry(e.target.value)}
                                />
                              </label>
                              <div className="row-actions" style={{ gap: 6 }}>
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  style={{ flex: 1, justifyContent: 'center' }}
                                  onClick={() => {
                                    const recMap: Record<string, number> = {};
                                    for (const l of d.lines) {
                                      const q = Math.max(
                                        0,
                                        vendorRecQtys[l.ingredientId] ?? l.demandedQty
                                      );
                                      const r = Math.max(0, vendorRecRates[l.ingredientId] ?? 0);
                                      recMap[l.ingredientId] = q;
                                      if (q > 0) {
                                        receiveStockBatch(
                                          l.ingredientId,
                                          `${d.demandNo}-${l.ingredientId.slice(0, 4).toUpperCase()}`,
                                          q,
                                          vendorRecExpiry,
                                          'main-store',
                                          r
                                        );
                                      }
                                    }
                                    receiveDemand(d.id, recMap, true);
                                    setVendorReceiveTarget(null);
                                    onShowToast(
                                      `${d.demandNo} received into Main Store with updated weighted average rates.`
                                    );
                                  }}
                                >
                                  <PackageCheck size={14} /> Confirm Receive
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => setVendorReceiveTarget(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          )}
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
                        <td className="muted">{getDisplayUnit(ing?.unit ?? l.unit)}</td>
                        <td align="right" className="muted">
                          {formatCurrency(toDisplayRate(ing?.costPerUnit ?? 0, ing?.unit ?? l.unit))}
                        </td>
                        <td align="right">
                          {locations.some((loc) => loc.id === reviewSourceId)
                            ? `${toDisplayQty(sourceStock, ing?.unit ?? l.unit)} ${getDisplayUnit(ing?.unit ?? l.unit)}`
                            : 'Vendor'}
                        </td>
                        <td align="right">{toDisplayQty(l.demandedQty, ing?.unit ?? l.unit)}</td>
                        <td align="center">
                          <DecimalQtyInput
                            baseQty={qty}
                            unit={ing?.unit ?? l.unit}
                            style={{
                              width: 78,
                              textAlign: 'center',
                              fontWeight: 700,
                            }}
                            onChangeBaseQty={(q) =>
                              setReviewQtys((p) => ({
                                ...p,
                                [l.ingredientId]: q,
                              }))
                            }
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
                        <span className="muted">({getDisplayUnit(ing?.unit ?? l.unit)})</span>
                      </td>
                      <td align="right">{toDisplayQty(l.dispatchedQty ?? 0, ing?.unit ?? l.unit)}</td>
                      <td align="right">
                        <DecimalQtyInput
                          baseQty={val}
                          unit={ing?.unit ?? l.unit}
                          className="input input-sm phys-input"
                          onChangeBaseQty={(q) =>
                            setReceiveQtys((p) => ({
                              ...p,
                              [l.ingredientId]: q,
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
          <aside className="pos-cat-rail demand-cat-rail" aria-label="Ingredient categories or menu items">
            {!isDirectMenu && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 4,
                padding: 4,
                borderRadius: 10,
                background: '#f1f5f9',
                border: '1px solid #e2e8f0',
                marginBottom: 4,
              }}
            >
              <button
                type="button"
                className={`btn btn-sm ${railMode === 'category' ? 'btn-primary' : 'btn-ghost'}`}
                style={{ padding: '5px 6px', fontSize: 11.5, justifyContent: 'center' }}
                onClick={() => setRailMode('category')}
              >
                Category
              </button>
              <button
                type="button"
                className={`btn btn-sm ${railMode === 'menu' ? 'btn-primary' : 'btn-ghost'}`}
                style={{ padding: '5px 6px', fontSize: 11.5, justifyContent: 'center' }}
                onClick={() => setRailMode('menu')}
              >
                Menu
              </button>
            </div>
            )}

            <div
              className="search-box"
              style={{
                width: '100%',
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
                placeholder={railMode === 'menu' ? 'Search menu...' : 'Search category...'}
                value={railSearch}
                onChange={(e) => setRailSearch(e.target.value)}
                style={{ fontSize: 12.5 }}
              />
            </div>

            {railMode === 'category' ? (
              categories
                .filter((c) => c === 'All' || c.toLowerCase().includes(railSearch.toLowerCase()))
                .map((c) => {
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
              })
            ) : (
              <>
                <button
                  type="button"
                  className={`cat-rail-card ${selectedMenuId === 'ALL' ? 'active' : ''}`}
                  style={{ '--cat-tint': '#e0f2fe' } as React.CSSProperties}
                  onClick={() => setSelectedMenuId('ALL')}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 6 }}>
                    <span className="cat-rail-label">All Menus</span>
                    <span className="muted" style={{ fontSize: 11 }}>{ingredients.length}</span>
                  </div>
                </button>
                {liveMenuItemsForDemand
                  .filter((m) => m.name.toLowerCase().includes(railSearch.toLowerCase()))
                  .map((m) => {
                  const menuTints: Record<string, string> = {
                    Burgers: '#ede9fe',
                    'Fries & Sides': '#dcfce7',
                    Wraps: '#e0e7ff',
                    Paninis: '#fce7f3',
                    Sandwiches: '#f3e8ff',
                    Momos: '#ffedd5',
                    Biryani: '#fef9c3',
                    Beverages: '#cffafe',
                    Combos: '#f1f5f9',
                  };
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className={`cat-rail-card ${selectedMenuId === m.id ? 'active' : ''}`}
                      style={{ '--cat-tint': menuTints[m.category] || '#f8fafc' } as React.CSSProperties}
                      onClick={() => setSelectedMenuId(m.id)}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 6 }}>
                        <span className="cat-rail-label" style={{ textAlign: 'left' }}>{m.name}</span>
                        <span className="muted" style={{ fontSize: 11 }}>{m.recipe.length}</span>
                      </div>
                    </button>
                  );
                })}
              </>
            )}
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
                            <td className="muted">{getDisplayUnit(ing?.unit ?? l.unit)}</td>
                            <td style={{ textAlign: 'right' }} className="muted">
                              {formatCurrency(toDisplayRate(ing?.costPerUnit ?? 0, ing?.unit ?? l.unit))}
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <span className="pill pill-slate">
                                {toDisplayQty(fromStock, ing?.unit ?? l.unit)} {getDisplayUnit(ing?.unit ?? l.unit)}
                              </span>
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <span className="pill pill-slate">
                                {toDisplayQty(toStock, ing?.unit ?? l.unit)} {getDisplayUnit(ing?.unit ?? l.unit)}
                              </span>
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <strong>{toDisplayQty(l.qty, ing?.unit ?? l.unit)}</strong>
                            </td>
                            {canReceive && (
                              <td style={{ textAlign: 'center' }}>
                                <DecimalQtyInput
                                  baseQty={recVal}
                                  unit={ing?.unit ?? l.unit}
                                  style={{
                                    width: 80,
                                    textAlign: 'center',
                                    fontWeight: 700,
                                  }}
                                  onChangeBaseQty={(q) =>
                                    setTrfReceiveQtyMap((p) => ({
                                      ...p,
                                      [t.id]: {
                                        ...(p[t.id] || {}),
                                        [l.ingredientId]: q,
                                      },
                                    }))
                                  }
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
                    const fromStock = getNetStockBalance(batches, ledger, ing.id, effectiveTrfFrom);
                    const toStock = getNetStockBalance(batches, ledger, ing.id, effectiveTrfTo);
                    const qty = rowTransfers[ing.id] || 0;
                    const lineAmt = qty * ing.costPerUnit;
                    const menuPhoto = isDirectMenu && isDirectMenuIngredientId(ing.id)
                      ? menuItems.find((m) => `direct-${m.id}` === ing.id)?.image
                      : undefined;

                    return (
                      <tr key={ing.id}>
                        <td className="muted">{idx + 1}</td>
                        <td>
                          <div className="row-actions" style={{ gap: 8, alignItems: 'center' }}>
                            {menuPhoto && (
                              <img
                                src={menuPhoto}
                                alt={ing.name}
                                style={{ width: 28, height: 28, borderRadius: 6, objectFit: 'cover', flexShrink: 0 }}
                              />
                            )}
                            <div>
                              <strong>{ing.name}</strong>
                              {(() => {
                                const usages = ingredientUsageMap.get(ing.id) ?? [];
                                if (usages.length === 0) return null;
                                const offlineNames = usages.filter((u) => u.isOffline).map((u) => u.name);
                                const allNames = usages.map((u) => u.name);
                                const isUsageOpen = expandedUsageIngId === ing.id;
                                return (
                                  <div style={{ fontSize: 11, marginTop: 3 }}>
                                    <button
                                      type="button"
                                      tabIndex={-1}
                                      onClick={() =>
                                        setExpandedUsageIngId(isUsageOpen ? null : ing.id)
                                      }
                                      style={{
                                        background: offlineNames.length > 0 ? '#fef2f2' : '#f1f5f9',
                                        color: offlineNames.length > 0 ? '#dc2626' : '#475569',
                                        border: `1px solid ${offlineNames.length > 0 ? '#fecaca' : '#cbd5e1'}`,
                                        borderRadius: 999,
                                        padding: '1px 8px',
                                        fontSize: 10.5,
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                      }}
                                      title="Click to view menu items"
                                    >
                                      {offlineNames.length > 0
                                        ? `${offlineNames.length} Offline • ${allNames.length} Menus`
                                        : `${allNames.length} Menus`}
                                      {isUsageOpen ? ' ▲' : ' ▼'}
                                    </button>
                                    {isUsageOpen && (
                                      <div
                                        style={{
                                          marginTop: 6,
                                          padding: '6px 8px',
                                          borderRadius: 8,
                                          background: '#f8fafc',
                                          border: '1px solid #e2e8f0',
                                          display: 'flex',
                                          flexDirection: 'column',
                                          gap: 4,
                                        }}
                                      >
                                        {usages.map((u, uIdx) => (
                                          <div
                                            key={`${ing.id}-u-${uIdx}`}
                                            style={{
                                              display: 'flex',
                                              alignItems: 'center',
                                              justifyContent: 'space-between',
                                              gap: 8,
                                              fontSize: 11.5,
                                              color: u.isOffline ? '#dc2626' : '#1e293b',
                                              fontWeight: u.isOffline ? 600 : 500,
                                            }}
                                          >
                                            <span>• {u.name}</span>
                                            <span
                                              style={{
                                                fontSize: 10,
                                                fontWeight: 700,
                                                color: u.isOffline ? '#dc2626' : '#16a34a',
                                              }}
                                            >
                                              {u.isOffline ? 'Offline' : 'OK'}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="pill pill-slate">{ing.category}</span>
                        </td>
                        <td className="muted">{getDisplayUnit(ing.unit)}</td>
                        <td style={{ textAlign: 'right' }} className="muted">
                          {formatCurrency(toDisplayRate(ing.costPerUnit, ing.unit))}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className="pill pill-slate">
                            {toDisplayQty(fromStock, ing.unit)} {getDisplayUnit(ing.unit)}
                          </span>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className="pill pill-slate">
                            {toDisplayQty(toStock, ing.unit)} {getDisplayUnit(ing.unit)}
                          </span>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <DecimalQtyInput
                            baseQty={qty}
                            unit={ing.unit}
                            style={{
                              width: 80,
                              textAlign: 'center',
                              fontWeight: 700,
                            }}
                            onChangeBaseQty={(q) => setTransferQty(ing.id, q)}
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
                            {toDisplayQty(qty, ing?.unit || 'pcs')} {getDisplayUnit(ing?.unit || 'pcs')}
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
                    reorderLevel: toBaseQty(newIngUnit === 'pcs' ? 10 : 5, newIngUnit),
                    costPerUnit: 0,
                    category: newIngCat,
                  });
                  const rawQty = Math.max(0.001, parseFloat(newIngQty) || 1);
                  setRowQty(created.id, toBaseQty(rawQty, newIngUnit));
                  setNewIngName('');
                  setShowNewIngModal(false);
                  onShowToast(
                    `Added ${created.name} with Demand Qty ${rawQty} ${getDisplayUnit(newIngUnit)}`
                  );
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
