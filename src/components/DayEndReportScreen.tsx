import React, { useMemo, useRef, useState } from 'react';
import { Calendar, Check, ClipboardList, Eye, ImagePlus, Package, Pencil, Plus, Printer, Trash2, X } from 'lucide-react';
import { usePos } from '../store/PosContext';
import type { PropertyConditionStatus } from '../types';
import {
  computeDayEndRows,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatDoubleDigit,
  getActiveInventoryList,
  getDisplayUnit,
  getEffectiveLedger,
  getNetStockBalance,
  toBaseQty,
  toDisplayQty,
  toLocalDateKey,
} from '../utils/inventory';

interface DayEndReportScreenProps {
  onShowToast: (msg: string) => void;
}

type ConsumptionPeriod = 'day' | 'week' | 'month' | 'year';

function compressPropertyPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 900;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/webp', 0.82));
      };
      img.onerror = () => reject(new Error('Invalid image'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Read failed'));
    reader.readAsDataURL(file);
  });
}

export const DayEndReportScreen: React.FC<DayEndReportScreenProps> = ({ onShowToast }) => {
  const {
    role,
    bills,
    ingredients: rawIngredients,
    menuItems = [],
    appSettings,
    batches,
    locations,
    activeCounterId,
    ledger,
    wastageLogs,
    physicalCounts,
    physicalCountChecks = {},
    setPhysicalCount,
    setPhysicalCountCheck,
    auditLogs,
    counterProperties = [],
    addCounterProperty,
    updateCounterProperty,
    deleteCounterProperty,
  } = usePos();

  const isManager = role === 'Manager' || role === 'Admin';
  const [selectedStoreId, setSelectedStoreId] = useState<string>('All');
  const [period, setPeriod] = useState<ConsumptionPeriod>('day');
  const [showAuditLog, setShowAuditLog] = useState(false);
  const [showProperty, setShowProperty] = useState(false);
  const [invTableTab, setInvTableTab] = useState<'consumption' | 'shrinkage' | 'all'>(() =>
    role === 'Counter' ? 'consumption' : 'all'
  );
  const [propLocationFilter, setPropLocationFilter] = useState<string>('All');
  const [propName, setPropName] = useState('');
  const [propQty, setPropQty] = useState('1');
  const [propLocId, setPropLocId] = useState(() => activeCounterId || 'counter-a');
  const [propRemarks, setPropRemarks] = useState('');
  const [propPhoto, setPropPhoto] = useState('');
  const [editingPropId, setEditingPropId] = useState<string | null>(null);
  const [editPropName, setEditPropName] = useState('');
  const [editPropQty, setEditPropQty] = useState('1');
  const [editPropLocId, setEditPropLocId] = useState('');
  const [editPropCurrentLoc, setEditPropCurrentLoc] = useState('');
  const [editPropCondition, setEditPropCondition] =
    useState<PropertyConditionStatus>('Serviceable');
  const [editPropRemarks, setEditPropRemarks] = useState('');
  const [editPropResponse, setEditPropResponse] = useState('');
  const [editPropPhoto, setEditPropPhoto] = useState('');
  const [viewPropPhoto, setViewPropPhoto] = useState<{ name: string; photo: string } | null>(null);
  const todayIsoDate = toLocalDateKey(new Date());
  const auditSectionRef = useRef<HTMLDivElement>(null);
  const [reportDate, setReportDate] = useState(() =>
    toLocalDateKey(new Date())
  );

  const ingredients = useMemo(
    () => getActiveInventoryList(appSettings?.inventoryMode, rawIngredients, menuItems),
    [appSettings?.inventoryMode, rawIngredients, menuItems]
  );

  // Counter users can ONLY see their own counter's inventory
  const effectiveLocationFilter = isManager ? selectedStoreId : activeCounterId;
  const isMainStoreSelected =
    effectiveLocationFilter === 'main-store' ||
    locations.find((l) => l.id === effectiveLocationFilter)?.type === 'MainStore';

  const renderQty = (val: number, du: string, prefix = '') => (
    <span style={{ display: 'inline-flex', alignItems: 'baseline', justifyContent: 'flex-end', gap: 4 }}>
      <span>{prefix}{formatDoubleDigit(val)}</span>
      <span style={{ minWidth: 26, textAlign: 'left', display: 'inline-block' }}>{du}</span>
    </span>
  );

  const visibleLocations = useMemo(
    () =>
      isManager
        ? locations
        : locations.filter((l) => l.id === activeCounterId),
    [isManager, locations, activeCounterId]
  );

  const effectiveLedger = useMemo(
    () => getEffectiveLedger(appSettings?.inventoryMode, ledger, bills),
    [appSettings?.inventoryMode, ledger, bills]
  );

  const scopedLedger = useMemo(() => {
    if (effectiveLocationFilter === 'All') return effectiveLedger;
    return effectiveLedger.filter(
      (l) => (l.locationId || 'counter-a') === effectiveLocationFilter
    );
  }, [effectiveLedger, effectiveLocationFilter]);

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
        .filter((w) => toLocalDateKey(w.timestamp) === reportDate)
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
            getNetStockBalance(batches, effectiveLedger, ing.id, effectiveLocationFilter) *
              ing.costPerUnit,
          0
        );

  const stockValueByLocation = useMemo(() => {
    return visibleLocations.map((loc) => {
      const value = ingredients.reduce((sum, ing) => {
        const qty = getNetStockBalance(batches, effectiveLedger, ing.id, loc.id);
        return sum + qty * ing.costPerUnit;
      }, 0);
      const todaySale = bills
        .filter(
          (b) =>
            b.status === 'Paid' &&
            toLocalDateKey(b.createdAt) === reportDate &&
            (b.counterId || 'counter-a') === loc.id
        )
        .reduce((s, b) => s + b.grandTotal, 0);
      return { location: loc, value, todaySale };
    });
  }, [visibleLocations, ingredients, batches, effectiveLedger, bills, reportDate]);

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
          <h2>
            {showProperty ? 'Property at Counter' : 'Inventory'} — {selectedLocationName}
          </h2>
          <p className="muted">
            {showProperty
              ? isManager
                ? 'Counter equipment & assets list with actual qty, current location & daily check.'
                : 'Daily property check: update current location (e.g., Workshop) & remarks.'
              : isManager
                ? 'All-store inventory balances, Daily/Weekly/Monthly/Annual consumption, physical count & shrinkage.'
                : `${selectedLocationName} stock balance, daily physical count & shrinkage.`}
          </p>
        </div>
        <div className="row-actions no-print" style={{ flexWrap: 'wrap' }}>
          <div className="period-tabs" title="Switch between Inventory and Property at Counter">
            <button
              type="button"
              className={`period-tab ${!showProperty ? 'active' : ''}`}
              onClick={() => setShowProperty(false)}
            >
              Inventory
            </button>
            <button
              type="button"
              className={`period-tab ${showProperty ? 'active' : ''}`}
              onClick={() => setShowProperty(true)}
            >
              <Package size={13} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              Property at Counter ({counterProperties.length})
            </button>
          </div>
          {!showProperty && (
            <>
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
            </>
          )}
        </div>
      </div>

      {/* Property at Counter Panel */}
      {showProperty && (
        <div className="card pad-md stack-md">
          <div className="row-actions" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ margin: 0 }}>Property at Counter (Daily Check)</h3>
              <p className="muted" style={{ margin: '2px 0 0', fontSize: 12.5 }}>
                {isManager
                  ? 'Add property items & actual quantities. Counter Managers can update current location (e.g., Workshop) and daily check remarks.'
                  : 'Update where each item currently is (e.g., Workshop if under repair) & mark daily check. Actual Qty is locked by Manager/Admin.'}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm no-print"
              onClick={() => setShowProperty(false)}
            >
              <X size={14} /> Close
            </button>
          </div>

          {isManager && (
            <div className="category-pills no-print" style={{ marginBottom: 4 }}>
              <button
                type="button"
                className={`cat-pill ${propLocationFilter === 'All' ? 'active' : ''}`}
                onClick={() => setPropLocationFilter('All')}
              >
                All Counters ({counterProperties.length})
              </button>
              {locations
                .filter((l) => l.type === 'Counter')
                .map((loc) => {
                  const cnt = counterProperties.filter((p) => p.locationId === loc.id).length;
                  return (
                    <button
                      key={loc.id}
                      type="button"
                      className={`cat-pill ${propLocationFilter === loc.id ? 'active' : ''}`}
                      onClick={() => setPropLocationFilter(loc.id)}
                    >
                      {loc.name.split(' (')[0]} ({cnt})
                    </button>
                  );
                })}
            </div>
          )}

          {isManager && (
            <form
              className="no-print"
              onSubmit={(e) => {
                e.preventDefault();
                if (!propName.trim()) return;
                addCounterProperty({
                  itemName: propName,
                  qty: Number(propQty) || 1,
                  locationId: propLocId || activeCounterId || 'counter-a',
                  remarks: propRemarks,
                  photo: propPhoto || undefined,
                });
                onShowToast(`Added "${propName.trim()}" to Property at Counter`);
                setPropName('');
                setPropQty('1');
                setPropRemarks('');
                setPropPhoto('');
              }}
              style={{
                display: 'grid',
                gridTemplateColumns:
                  'minmax(170px, 1.8fr) minmax(75px, 0.6fr) minmax(150px, 1.2fr) minmax(160px, 1.6fr) auto auto',
                gap: 8,
                alignItems: 'end',
              }}
            >
              <label className="field">
                <span>Item Name</span>
                <input
                  className="input input-sm"
                  placeholder="e.g., Printer, POS Machine, Fryer"
                  value={propName}
                  onChange={(e) => setPropName(e.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span>Actual Qty</span>
                <input
                  type="number"
                  min={0}
                  className="input input-sm"
                  value={propQty}
                  onChange={(e) => setPropQty(e.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span>Assigned Counter</span>
                <select
                  className="input input-sm"
                  value={propLocId}
                  onChange={(e) => setPropLocId(e.target.value)}
                >
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name.split(' (')[0]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Remarks</span>
                <input
                  className="input input-sm"
                  placeholder="Serial / condition / note"
                  value={propRemarks}
                  onChange={(e) => setPropRemarks(e.target.value)}
                />
              </label>
              <div className="field">
                <span>Photo</span>
                <div className="row-actions" style={{ gap: 6 }}>
                  <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer', margin: 0 }}>
                    <ImagePlus size={14} /> {propPhoto ? 'Change' : 'Photo'}
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        try {
                          const dataUrl = await compressPropertyPhoto(file);
                          setPropPhoto(dataUrl);
                        } catch {
                          onShowToast('Could not read image');
                        }
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {propPhoto && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      title="Remove photo"
                      onClick={() => setPropPhoto('')}
                      style={{ padding: '4px 6px' }}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>
              <button type="submit" className="btn btn-primary btn-sm">
                <Plus size={14} /> Add
              </button>
            </form>
          )}

          {counterProperties.length === 0 ? (
            <div className="muted" style={{ padding: '14px 4px', fontSize: 13 }}>
              {isManager
                ? 'No property items recorded yet. Add your first item above.'
                : 'No property items assigned to this counter yet. Ask Manager/Admin to add items.'}
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table compact">
                <thead>
                  <tr>
                    <th>Item Name</th>
                    <th align="right">Actual Qty</th>
                    <th>Assigned Counter</th>
                    <th>Current Location</th>
                    <th>Remarks</th>
                    <th>Daily Check</th>
                    <th align="right" className="no-print">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {counterProperties
                    .filter((p) =>
                      isManager
                        ? propLocationFilter === 'All' || p.locationId === propLocationFilter
                        : p.locationId === activeCounterId
                    )
                    .map((p) => {
                      const isEditing = editingPropId === p.id;
                      const assignedName =
                        locations.find((l) => l.id === p.locationId)?.name.split(' (')[0] ||
                        p.locationId;
                      const currentLocDisplay = p.currentLocation || assignedName;
                      const isAtWorkshop = /workshop|repair/i.test(currentLocDisplay);
                      const isCheckedToday =
                        Boolean(p.lastCheckedAt) &&
                        toLocalDateKey(p.lastCheckedAt!) === todayIsoDate;

                      const isCounterRole = role === 'Counter';
                      const condStatus: PropertyConditionStatus = p.conditionStatus || 'Serviceable';
                      const isBadCondition =
                        condStatus === 'Unserviceable' ||
                        condStatus === 'Broken' ||
                        condStatus === 'Lost' ||
                        condStatus === 'Requires Repair';
                      const needsRepair =
                        condStatus === 'Requires Repair' || /repair/i.test(p.remarks || '');
                      const locationOptions = [
                        ...locations.map((l) => l.name.split(' (')[0]),
                        'Workshop',
                        'Under Repair',
                      ];

                      return (
                        <tr key={p.id}>
                          <td>
                            {isEditing && isManager ? (
                              <div className="stack-xs">
                                <input
                                  className="input input-sm"
                                  value={editPropName}
                                  onChange={(e) => setEditPropName(e.target.value)}
                                />
                                <div className="row-actions" style={{ gap: 6 }}>
                                  <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer', margin: 0, fontSize: 11 }}>
                                    <ImagePlus size={12} /> {editPropPhoto ? 'Change Photo' : 'Add Photo'}
                                    <input
                                      type="file"
                                      accept="image/*"
                                      style={{ display: 'none' }}
                                      onChange={async (e) => {
                                        const file = e.target.files?.[0];
                                        if (!file) return;
                                        try {
                                          const dataUrl = await compressPropertyPhoto(file);
                                          setEditPropPhoto(dataUrl);
                                        } catch {
                                          onShowToast('Could not read image');
                                        }
                                        e.target.value = '';
                                      }}
                                    />
                                  </label>
                                  {editPropPhoto && (
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-sm"
                                      style={{ fontSize: 11, padding: '2px 6px' }}
                                      onClick={() => setEditPropPhoto('')}
                                    >
                                      Remove
                                    </button>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <strong>{p.itemName}</strong>
                            )}
                          </td>
                          <td align="right">
                            {isEditing && isManager ? (
                              <input
                                type="number"
                                min={0}
                                className="input input-sm"
                                style={{ width: 70, textAlign: 'right' }}
                                value={editPropQty}
                                onChange={(e) => setEditPropQty(e.target.value)}
                              />
                            ) : (
                              <span style={{ fontWeight: 700 }}>
                                {String(p.qty).padStart(2, '0')}
                              </span>
                            )}
                          </td>
                          <td>
                            {isEditing && isManager ? (
                              <select
                                className="input input-sm"
                                value={editPropLocId}
                                onChange={(e) => setEditPropLocId(e.target.value)}
                              >
                                {locations.map((loc) => (
                                  <option key={loc.id} value={loc.id}>
                                    {loc.name.split(' (')[0]}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="pill pill-slate">{assignedName}</span>
                            )}
                          </td>
                          <td>
                            {isEditing && isCounterRole ? (
                              <div className="stack-xs">
                                <select
                                  className="input input-sm"
                                  value={
                                    locationOptions.includes(editPropCurrentLoc)
                                      ? editPropCurrentLoc
                                      : '__custom__'
                                  }
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    setEditPropCurrentLoc(v === '__custom__' ? '' : v);
                                  }}
                                >
                                  {locationOptions.map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                  <option value="__custom__">Other (Type location)...</option>
                                </select>
                                {!locationOptions.includes(editPropCurrentLoc) && (
                                  <input
                                    className="input input-sm"
                                    placeholder="Enter current location"
                                    value={editPropCurrentLoc}
                                    onChange={(e) => setEditPropCurrentLoc(e.target.value)}
                                  />
                                )}
                              </div>
                            ) : (
                              <span className={`pill ${isAtWorkshop ? 'pill-amber' : 'pill-green'}`}>
                                {currentLocDisplay}
                              </span>
                            )}
                          </td>
                          <td>
                            {isEditing && isCounterRole ? (
                              <div className="stack-xs">
                                <select
                                  className="input input-sm"
                                  value={editPropCondition}
                                  onChange={(e) =>
                                    setEditPropCondition(e.target.value as PropertyConditionStatus)
                                  }
                                >
                                  <option value="Serviceable">Serviceable (OK)</option>
                                  <option value="Requires Repair">Requires Repair</option>
                                  <option value="Unserviceable">Unserviceable</option>
                                  <option value="Broken">Broken</option>
                                  <option value="Lost">Lost</option>
                                </select>
                                <input
                                  className="input input-sm"
                                  placeholder="Counter remarks (e.g., broken handle, needs repair)"
                                  value={editPropRemarks}
                                  onChange={(e) => setEditPropRemarks(e.target.value)}
                                />
                              </div>
                            ) : (
                              <div className="stack-xs" style={{ gap: 4 }}>
                                <div
                                  style={
                                    isBadCondition
                                      ? { color: '#dc2626', fontWeight: 700 }
                                      : undefined
                                  }
                                >
                                  {isBadCondition && (
                                    <span
                                      className="pill pill-red"
                                      style={{ marginRight: 6, fontSize: 11 }}
                                    >
                                      {condStatus}
                                    </span>
                                  )}
                                  <span className={isBadCondition ? '' : 'muted'}>
                                    {p.remarks || (isBadCondition ? '' : '—')}
                                  </span>
                                </div>
                                {p.managerRemarks && (
                                  <div style={{ fontSize: 12, color: '#1d4ed8', fontWeight: 600 }}>
                                    Manager: {p.managerRemarks}
                                  </div>
                                )}
                                {p.adminRemarks && (
                                  <div style={{ fontSize: 12, color: '#7c3aed', fontWeight: 600 }}>
                                    Admin: {p.adminRemarks}
                                  </div>
                                )}
                                {isEditing && isManager && needsRepair && (
                                  <input
                                    className="input input-sm"
                                    placeholder={
                                      role === 'Admin'
                                        ? 'Admin repair response...'
                                        : 'Manager repair response...'
                                    }
                                    value={editPropResponse}
                                    onChange={(e) => setEditPropResponse(e.target.value)}
                                  />
                                )}
                              </div>
                            )}
                          </td>
                          <td>
                            {isCheckedToday ? (
                              <span className="pill pill-green" title={formatDateTime(p.lastCheckedAt!)}>
                                <Check size={11} /> Checked Today
                              </span>
                            ) : (
                              <span className="pill pill-amber">Pending Check</span>
                            )}
                          </td>
                          <td align="right" className="no-print">
                            <div className="row-actions" style={{ justifyContent: 'flex-end', gap: 6 }}>
                              {isEditing ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    title={isCounterRole ? 'Save & Mark Checked Today' : 'Save'}
                                    onClick={() => {
                                      if (isCounterRole) {
                                        updateCounterProperty(p.id, {
                                          currentLocation: editPropCurrentLoc || assignedName,
                                          conditionStatus: editPropCondition,
                                          remarks: editPropRemarks,
                                          markChecked: true,
                                        });
                                        onShowToast('Property check saved');
                                      } else {
                                        updateCounterProperty(p.id, {
                                          itemName: editPropName,
                                          qty: Number(editPropQty) || 0,
                                          locationId: editPropLocId,
                                          photo: editPropPhoto,
                                          ...(needsRepair
                                            ? role === 'Admin'
                                              ? { adminRemarks: editPropResponse }
                                              : { managerRemarks: editPropResponse }
                                            : {}),
                                        });
                                        onShowToast('Property item updated');
                                      }
                                      setEditingPropId(null);
                                    }}
                                  >
                                    <Check size={13} /> Save
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => setEditingPropId(null)}
                                  >
                                    <X size={13} />
                                  </button>
                                </>
                              ) : (
                                <>
                                  {p.photo && (
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      title="View Property Photo"
                                      onClick={() =>
                                        setViewPropPhoto({ name: p.itemName, photo: p.photo! })
                                      }
                                    >
                                      <Eye size={13} />
                                    </button>
                                  )}
                                  {isCounterRole && !isCheckedToday && (
                                    <button
                                      type="button"
                                      className="btn btn-primary btn-sm"
                                      title="Mark Checked Today"
                                      onClick={() => {
                                        updateCounterProperty(p.id, { markChecked: true });
                                        onShowToast(`"${p.itemName}" checked for today`);
                                      }}
                                    >
                                      <Check size={13} /> Check
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    title={
                                      isManager
                                        ? needsRepair
                                          ? 'Edit item or respond to repair remark'
                                          : 'Edit item / qty / assigned counter'
                                        : 'Check location, condition & remarks'
                                    }
                                    onClick={() => {
                                      setEditingPropId(p.id);
                                      setEditPropName(p.itemName);
                                      setEditPropQty(String(p.qty));
                                      setEditPropLocId(p.locationId);
                                      setEditPropPhoto(p.photo || '');
                                      setEditPropCurrentLoc(currentLocDisplay);
                                      setEditPropCondition(condStatus);
                                      setEditPropRemarks(p.remarks || '');
                                      setEditPropResponse(
                                        role === 'Admin'
                                          ? p.adminRemarks || ''
                                          : p.managerRemarks || ''
                                      );
                                    }}
                                  >
                                    <Pencil size={13} />
                                  </button>
                                  {isManager && (
                                    <button
                                      type="button"
                                      className="btn btn-danger btn-sm"
                                      title="Delete property item"
                                      onClick={() => {
                                        deleteCounterProperty(p.id);
                                        onShowToast(`Removed "${p.itemName}"`);
                                      }}
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  )}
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
          )}
        </div>
      )}

      {viewPropPhoto && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 120 }}
          onClick={() => setViewPropPhoto(null)}
        >
          <div
            className="modal-card"
            style={{ maxWidth: 560, width: 'min(560px, 94vw)', padding: 16 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header" style={{ marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>{viewPropPhoto.name}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setViewPropPhoto(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div style={{ textAlign: 'center', background: '#f8fafc', borderRadius: 10, padding: 8 }}>
              <img
                src={viewPropPhoto.photo}
                alt={viewPropPhoto.name}
                style={{
                  maxWidth: '100%',
                  maxHeight: '70vh',
                  borderRadius: 8,
                  objectFit: 'contain',
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Inventory KPI Cards (hidden when viewing Property at Counter) */}
      {!showProperty && (
        <>
          {/* 01-31 Calendar Day Strip */}
          {(() => {
            const baseYm = (reportDate || todayIsoDate).slice(0, 7);
            const [yrStr, moStr] = baseYm.split('-');
            const yr = Number(yrStr) || new Date().getFullYear();
            const mo = Number(moStr) || new Date().getMonth() + 1;
            const daysInMonth = new Date(yr, mo, 0).getDate();
            const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
            const activeDays = new Set(
              scopedLedger.map((l) => toLocalDateKey(l.timestamp))
            );

            return (
              <div className="card pad-sm no-print" style={{ overflowX: 'auto' }}>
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
                    const isSelected = reportDate === dateStr;
                    const hasActivity = activeDays.has(dateStr);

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
                          : hasActivity
                            ? 'linear-gradient(180deg, #f0fdf4, #dcfce7)'
                            : 'linear-gradient(180deg, #ffffff, #f8fafc)';
                    const fg = isSelected
                      ? '#ffffff'
                      : isSun
                        ? '#be123c'
                        : isSat
                          ? '#1d4ed8'
                          : hasActivity
                            ? '#15803d'
                            : '#334155';
                    const borderColor = isSelected
                      ? 'transparent'
                      : isSun
                        ? '#fda4af'
                        : isSat
                          ? '#93c5fd'
                          : hasActivity
                            ? '#86efac'
                            : '#cbd5e1';

                    return (
                      <button
                        key={dateStr}
                        type="button"
                        onClick={() => setReportDate(dateStr)}
                        title={`${dateStr} (${dayLabel})${hasActivity ? ' • Has Activity' : ''}`}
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
                        {hasActivity && !isSelected && (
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
          <>
            <div className="card kpi-card">
              <div className="muted">Total Consumed Today ({formatDate(reportDate)})</div>
              <div className="kpi-value text-amber">
                {formatCurrency(totalConsumptionCost)}
              </div>
            </div>
            <div className="card kpi-card">
              <div className="muted">Wastage Value ({formatDate(reportDate)})</div>
              <div className="kpi-value text-red">
                {formatCurrency(wastageValue)}
              </div>
            </div>
          </>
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
          <h3>Total Stock Balance by Location (Counter / Main Store)</h3>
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

      {/* Inventory Tables Section (with Left Sidebar aligned to table top for Counter Manager) */}
      <div
        style={
          !isManager
            ? {
                display: 'grid',
                gridTemplateColumns: '210px minmax(0, 1fr)',
                gap: 16,
                alignItems: 'start',
              }
            : undefined
        }
      >
        {!isManager && (
          <aside className="pos-cat-rail demand-cat-rail no-print" aria-label="Inventory sections">
            {(
              [
                { id: 'consumption', label: 'Daily Consumption', tint: '#e0f2fe' },
                { id: 'shrinkage', label: 'Check & Shrinkage', tint: '#dcfce7' },
                { id: 'all', label: 'Both Views', tint: '#ede9fe' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                className={`cat-rail-card ${invTableTab === t.id ? 'active' : ''}`}
                style={{ '--cat-tint': t.tint } as React.CSSProperties}
                onClick={() => setInvTableTab(t.id)}
              >
                <span className="cat-rail-label">{t.label}</span>
              </button>
            ))}
          </aside>
        )}
        <div className="stack-lg" style={{ minWidth: 0 }}>
      {/* Consumption Breakdown (Daily / Weekly / Monthly / Annual for Manager; Daily for Counter) */}
      {(invTableTab === 'consumption' || invTableTab === 'all') && (
      <div className="card table-card inv-colorful-card">
          <div className="card-subhead inv-colorful-subhead">
            <h3>
              {periodLabel} Consumption — {selectedLocationName}
            </h3>
            <span className="pill pill-amber" style={{ fontSize: 13.5, fontWeight: 700 }}>
              Total Consumed: {formatCurrency(totalConsumptionCost)}
            </span>
          </div>
          <div style={{ overflowX: 'auto' }}>
          <table className="data-table compact inv-colorful-table">
            <thead>
              <tr>
                <th style={{ width: '25%' }}>Ingredient</th>
                <th align="right" style={{ width: '12%' }}>Received</th>
                {!isMainStoreSelected && <th align="right" style={{ width: '12%' }}>Sold</th>}
                <th align="right" style={{ width: '11%' }}>Wastage</th>
                <th align="right" style={{ width: '13%' }}>Total Consumed</th>
                <th align="right" style={{ width: '14%' }}>Stock Balance</th>
                <th align="right" style={{ width: '13%' }}>Consumption Cost</th>
              </tr>
            </thead>
            <tbody>
              {consumptionRows.length === 0 ? (
                <tr>
                  <td colSpan={isMainStoreSelected ? 6 : 7} className="muted" style={{ textAlign: 'center', padding: 18 }}>
                    No consumption recorded in this {periodLabel.toLowerCase()} period.
                  </td>
                </tr>
              ) : (
                consumptionRows.map((r) => {
                  const u = r.ingredient.unit;
                  const du = getDisplayUnit(u);
                  const netBal = getNetStockBalance(
                    batches,
                    effectiveLedger,
                    r.ingredient.id,
                    effectiveLocationFilter === 'All' ? undefined : effectiveLocationFilter
                  );
                  const dispBal = toDisplayQty(netBal, u);
                  const numStyle: React.CSSProperties = {
                    fontSize: 14,
                    fontWeight: 700,
                    fontVariantNumeric: 'tabular-nums',
                  };
                  return (
                    <tr key={r.ingredient.id}>
                      <td>
                        <strong style={{ fontSize: 14 }}>{r.ingredient.name}</strong>{' '}
                        <span className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>({du})</span>
                      </td>
                      <td align="right" style={{ ...numStyle, color: r.received > 0 ? '#0284c7' : '#64748b' }}>
                        {renderQty(toDisplayQty(r.received, u), du)}
                      </td>
                      {!isMainStoreSelected && (
                        <td align="right" style={{ ...numStyle, color: r.sold > 0 ? '#d97706' : '#64748b' }}>
                          {renderQty(toDisplayQty(r.sold, u), du)}
                        </td>
                      )}
                      <td align="right" style={{ ...numStyle, color: r.wastage > 0 ? '#dc2626' : '#64748b' }}>
                        {renderQty(toDisplayQty(r.wastage, u), du)}
                      </td>
                      <td align="right" style={{ ...numStyle, color: r.totalConsumed > 0 ? '#0f172a' : '#64748b' }}>
                        {renderQty(toDisplayQty(r.totalConsumed, u), du)}
                      </td>
                      <td align="right">
                        <span
                          className={`pill ${dispBal < 0 ? 'pill-red' : dispBal === 0 ? 'pill-slate' : 'pill-green'}`}
                          style={{ fontSize: 14, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                        >
                          {renderQty(dispBal, du)}
                        </span>
                      </td>
                      <td align="right" style={{ ...numStyle, color: r.consumptionCost > 0 ? '#059669' : '#64748b' }}>
                        {formatCurrency(r.consumptionCost)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          </div>
      </div>
      )}

      {/* Day-End Stock & Shrinkage Table */}
      {(invTableTab === 'shrinkage' || invTableTab === 'all') && (
      <div className="card table-card inv-colorful-card">
        <div className="card-subhead inv-colorful-subhead">
          <h3>Daily Inventory Check &amp; Shrinkage</h3>
          {isManager ? (
            <span className="pill pill-slate">Read-Only (Counter Physical Count)</span>
          ) : (
            <span className="muted">Edit Physical Count to calculate shrinkage</span>
          )}
        </div>
        <div style={{ overflowX: 'auto' }}>
        <table className="data-table inv-colorful-table">
          <thead>
            <tr>
              <th style={{ width: '19%' }}>Ingredient</th>
              <th align="right" style={{ width: '9%' }}>Opening</th>
              <th align="right" style={{ width: '9%' }}>Received</th>
              {!isMainStoreSelected && <th align="right" style={{ width: '9%' }}>Sold</th>}
              <th align="right" style={{ width: '9%' }}>Wastage</th>
              <th align="right" style={{ width: '12%' }}>Expected Closing</th>
              <th align="right" style={{ width: '12%' }}>Physical Count</th>
              <th style={{ width: '9%', textAlign: 'center' }}>Stock OK</th>
              <th align="right" style={{ width: '12%' }}>Shrinkage / Var</th>
            </tr>
          </thead>
          <tbody>
            {dayEndRows.map((r) => {
              const u = r.ingredient.unit;
              const du = getDisplayUnit(u);
              const dispClosing = toDisplayQty(r.expectedClosing, u);
              const dispVar = toDisplayQty(r.varianceQty, u);
              const isStockOkChecked =
                physicalCountChecks[r.ingredient.id] === todayIsoDate &&
                r.varianceQty === 0;
              const numStyle: React.CSSProperties = {
                fontSize: 14,
                fontWeight: 700,
                fontVariantNumeric: 'tabular-nums',
              };
              return (
              <tr key={r.ingredient.id}>
                <td>
                  <strong style={{ fontSize: 14 }}>{r.ingredient.name}</strong>{' '}
                  <span className="muted" style={{ fontSize: 12.5, fontWeight: 600 }}>({du})</span>
                </td>
                <td align="right" style={{ ...numStyle, color: '#475569' }}>
                  {renderQty(toDisplayQty(r.opening, u), du)}
                </td>
                <td align="right" style={{ ...numStyle, color: r.received > 0 ? '#0284c7' : '#64748b' }}>
                  {renderQty(toDisplayQty(r.received, u), du)}
                </td>
                {!isMainStoreSelected && (
                  <td align="right" style={{ ...numStyle, color: r.sold > 0 ? '#d97706' : '#64748b' }}>
                    {renderQty(toDisplayQty(r.sold, u), du)}
                  </td>
                )}
                <td align="right" style={{ ...numStyle, color: r.wastage > 0 ? '#dc2626' : '#64748b' }}>
                  {renderQty(toDisplayQty(r.wastage, u), du)}
                </td>
                <td align="right">
                  <span
                    className={`pill ${dispClosing < 0 ? 'pill-red' : dispClosing === 0 ? 'pill-slate' : 'pill-green'}`}
                    style={{ fontSize: 14, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                  >
                    {renderQty(dispClosing, du)}
                  </span>
                </td>
                <td align="right">
                  {isManager ? (
                    <strong style={numStyle}>{renderQty(toDisplayQty(r.physicalCount, u), du)}</strong>
                  ) : (
                    <div className="row-actions" style={{ justifyContent: 'flex-end', gap: 6, flexWrap: 'nowrap' }}>
                      <input
                        type="number"
                        step="any"
                        className="input input-sm phys-input"
                        style={numStyle}
                        value={toDisplayQty(r.physicalCount, u)}
                        onChange={(e) =>
                          setPhysicalCount(
                            r.ingredient.id,
                            toBaseQty(parseFloat(e.target.value) || 0, u)
                          )
                        }
                      />
                      <span
                        className="muted"
                        style={{
                          fontSize: 14,
                          fontWeight: 700,
                          minWidth: 28,
                          textAlign: 'left',
                          display: 'inline-block',
                        }}
                      >
                        {du}
                      </span>
                    </div>
                  )}
                </td>
                <td align="center">
                  {isManager ? (
                    isStockOkChecked ? (
                      <span
                        className="pill pill-green"
                        title="Counter verified stock is OK today"
                        style={{ fontSize: 11, padding: '2px 7px' }}
                      >
                        <Check size={12} /> OK
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm"
                      title={
                        isStockOkChecked
                          ? 'Stock verified OK today (click to undo)'
                          : 'Tick to confirm stock is OK (matches Expected Closing)'
                      }
                      aria-label={
                        isStockOkChecked
                          ? `${r.ingredient.name} stock verified OK`
                          : `Confirm ${r.ingredient.name} stock is OK`
                      }
                      style={{
                        padding: '5px 8px',
                        minWidth: 32,
                        height: 32,
                        borderRadius: 8,
                        background: isStockOkChecked ? '#16a34a' : '#dcfce7',
                        color: isStockOkChecked ? '#ffffff' : '#15803d',
                        border: `1.5px solid ${isStockOkChecked ? '#15803d' : '#86efac'}`,
                        boxShadow: isStockOkChecked ? '0 1px 4px rgba(22, 163, 74, 0.28)' : 'none',
                      }}
                      onClick={() => {
                        if (isStockOkChecked) {
                          setPhysicalCountCheck(r.ingredient.id, null);
                          onShowToast(`${r.ingredient.name} check cleared`);
                        } else {
                          setPhysicalCount(
                            r.ingredient.id,
                            Math.max(0, r.expectedClosing)
                          );
                          setPhysicalCountCheck(r.ingredient.id, todayIsoDate);
                          onShowToast(`${r.ingredient.name} stock verified OK`);
                        }
                      }}
                    >
                      <Check size={15} strokeWidth={2.75} />
                      {isStockOkChecked && <span style={{ fontSize: 11, fontWeight: 700 }}>OK</span>}
                    </button>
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
                    style={{ fontSize: 14, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                  >
                    {dispVar > 0 ? `+${formatDoubleDigit(dispVar)}` : formatDoubleDigit(dispVar)}{' '}
                    {du} ({formatCurrency(r.varianceValue)})
                  </span>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>
      )}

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
        </div>
      </div>
        </>
      )}
    </>
  );

  if (isManager) {
    return (
      <div className="demand-layout">
        <aside className="demand-sidebar card no-print">
          {!showProperty && (
            <div style={{ padding: '10px 10px 6px', borderBottom: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="muted" style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>
                Inventory View
              </div>
              {(
                [
                  { id: 'consumption', label: 'Daily Consumption', tint: '#e0f2fe' },
                  { id: 'shrinkage', label: 'Check & Shrinkage', tint: '#dcfce7' },
                  { id: 'all', label: 'Both Views', tint: '#ede9fe' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`cat-rail-card ${invTableTab === t.id ? 'active' : ''}`}
                  style={{ '--cat-tint': t.tint, minHeight: 40, padding: '8px 12px' } as React.CSSProperties}
                  onClick={() => setInvTableTab(t.id)}
                >
                  <span className="cat-rail-label">{t.label}</span>
                </button>
              ))}
            </div>
          )}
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

  return <div className="page-container stack-lg">{reportContent}</div>;
};
