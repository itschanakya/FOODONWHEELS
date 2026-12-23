import type {
  Ingredient,
  LedgerEntry,
  MenuItem,
  ModifierOption,
  RecipeLine,
  Role,
  StockBatch,
  Unit,
} from '../types';

export type ExpiryStatus = 'expired' | '1d' | '3d' | '7d' | 'ok';

export function daysUntilExpiry(expiryDate: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exp = new Date(expiryDate + 'T00:00:00');
  return Math.round((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function getExpiryStatus(expiryDate: string): ExpiryStatus {
  const days = daysUntilExpiry(expiryDate);
  if (days < 0) return 'expired';
  if (days <= 1) return '1d';
  if (days <= 3) return '3d';
  if (days <= 7) return '7d';
  return 'ok';
}

export function getUsableStock(
  batches: StockBatch[],
  ingredientId: string,
  locationId?: string
): number {
  return batches
    .filter(
      (b) =>
        b.ingredientId === ingredientId &&
        (!locationId || (b.locationId || 'counter-a') === locationId) &&
        b.qtyRemaining > 0 &&
        getExpiryStatus(b.expiryDate) !== 'expired'
    )
    .reduce((sum, b) => sum + b.qtyRemaining, 0);
}

export function getExpiredStock(
  batches: StockBatch[],
  ingredientId: string,
  locationId?: string
): number {
  return batches
    .filter(
      (b) =>
        b.ingredientId === ingredientId &&
        (!locationId || (b.locationId || 'counter-a') === locationId) &&
        b.qtyRemaining > 0 &&
        getExpiryStatus(b.expiryDate) === 'expired'
    )
    .reduce((sum, b) => sum + b.qtyRemaining, 0);
}

export function expandCartToRecipeTotals(
  cartItems: { menuItemId: string; qty: number; modifierIds: string[] }[],
  menuItems: MenuItem[],
  modifiers: ModifierOption[]
): Map<string, number> {
  const totals = new Map<string, number>();

  const addLines = (lines: RecipeLine[], multiplier: number) => {
    for (const line of lines) {
      totals.set(
        line.ingredientId,
        (totals.get(line.ingredientId) ?? 0) + line.qty * multiplier
      );
    }
  };

  for (const item of cartItems) {
    const menu = menuItems.find((m) => m.id === item.menuItemId);
    if (!menu) continue;
    addLines(menu.recipe, item.qty);
    for (const modId of item.modifierIds) {
      const mod = modifiers.find((m) => m.id === modId);
      if (mod) addLines(mod.recipe, item.qty);
    }
  }

  return totals;
}

export interface FefoDeductionResult {
  updatedBatches: StockBatch[];
  newLedgerEntries: LedgerEntry[];
  shortfalls: { ingredientId: string; missingQty: number }[];
}

export function deductIngredientsFEFO(
  batches: StockBatch[],
  requirements: Map<string, number>,
  reference: string,
  actorRole: Role,
  locationId = 'counter-a'
): FefoDeductionResult {
  const updatedBatches = batches.map((b) => ({ ...b }));
  const newLedgerEntries: LedgerEntry[] = [];
  const shortfalls: { ingredientId: string; missingQty: number }[] = [];
  const now = new Date().toISOString();

  for (const [ingredientId, requiredQty] of requirements.entries()) {
    if (requiredQty <= 0) continue;

    // FEFO: sort non-expired batches with remaining > 0 at this location by earliest expiryDate
    const candidateBatches = updatedBatches
      .filter(
        (b) =>
          b.ingredientId === ingredientId &&
          (b.locationId || 'counter-a') === locationId &&
          b.qtyRemaining > 0 &&
          getExpiryStatus(b.expiryDate) !== 'expired'
      )
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));

    let remainingToDeduct = requiredQty;

    for (const batch of candidateBatches) {
      if (remainingToDeduct <= 0) break;
      const take = Math.min(batch.qtyRemaining, remainingToDeduct);
      batch.qtyRemaining = Number((batch.qtyRemaining - take).toFixed(3));
      remainingToDeduct = Number((remainingToDeduct - take).toFixed(3));

      newLedgerEntries.push({
        id: `led-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: now,
        type: 'sold',
        ingredientId,
        batchId: batch.id,
        batchNo: batch.batchNo,
        qtyDelta: -take,
        reference,
        actorRole,
      });
    }

    // If stock was insufficient, still log the unbatched shortfall so day-end shows negative variance
    if (remainingToDeduct > 0) {
      shortfalls.push({ ingredientId, missingQty: remainingToDeduct });
      newLedgerEntries.push({
        id: `led-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: now,
        type: 'sold',
        ingredientId,
        batchNo: 'UNBATCHED-SHORTFALL',
        qtyDelta: -remainingToDeduct,
        reference,
        note: 'Billed below system stock (variance)',
        actorRole,
      });
    }
  }

  return { updatedBatches, newLedgerEntries, shortfalls };
}

export interface DayEndStockRow {
  ingredient: Ingredient;
  opening: number;
  received: number;
  sold: number;
  wastage: number;
  expectedClosing: number;
  physicalCount: number;
  varianceQty: number; // physical - expected (negative = shrinkage)
  varianceValue: number;
}

export function computeDayEndRows(
  ingredients: Ingredient[],
  ledger: LedgerEntry[],
  physicalCounts: Record<string, number>
): DayEndStockRow[] {
  return ingredients.map((ing) => {
    const rows = ledger.filter((l) => l.ingredientId === ing.id);

    const opening = rows
      .filter((r) => r.type === 'opening')
      .reduce((s, r) => s + r.qtyDelta, 0);

    const received = rows
      .filter((r) => r.type === 'received')
      .reduce((s, r) => s + r.qtyDelta, 0);

    // sold includes void_reversal net
    const soldNet = rows
      .filter((r) => r.type === 'sold' || r.type === 'void_reversal')
      .reduce((s, r) => s + -r.qtyDelta, 0);

    const wastage = rows
      .filter((r) => r.type === 'wastage')
      .reduce((s, r) => s + -r.qtyDelta, 0);

    const expectedClosing = Number(
      (opening + received - soldNet - wastage).toFixed(2)
    );

    const physicalCount =
      physicalCounts[ing.id] !== undefined
        ? physicalCounts[ing.id]
        : Math.max(0, expectedClosing);

    const varianceQty = Number((physicalCount - expectedClosing).toFixed(2));
    const varianceValue = Number((varianceQty * ing.costPerUnit).toFixed(2));

    return {
      ingredient: ing,
      opening,
      received,
      sold: soldNet,
      wastage,
      expectedClosing,
      physicalCount,
      varianceQty,
      varianceValue,
    };
  });
}

export function getUnitFactor(unit: Unit | string): number {
  if (unit === 'g' || unit === 'ml') return 1000;
  return 1;
}

export function getDisplayUnit(unit: Unit | string): string {
  if (unit === 'g') return 'Kg';
  if (unit === 'ml') return 'L';
  return unit;
}

export function toDisplayQty(baseQty: number, unit: Unit | string): number {
  if (!Number.isFinite(baseQty)) return 0;
  const factor = getUnitFactor(unit);
  return Number((baseQty / factor).toFixed(3));
}

export function toBaseQty(displayQty: number, unit: Unit | string): number {
  if (!Number.isFinite(displayQty)) return 0;
  const factor = getUnitFactor(unit);
  return Number((displayQty * factor).toFixed(3));
}

export function toDisplayRate(costPerBaseUnit: number, unit: Unit | string): number {
  if (!Number.isFinite(costPerBaseUnit)) return 0;
  const factor = getUnitFactor(unit);
  return Number((costPerBaseUnit * factor).toFixed(2));
}

export function toBaseRate(costPerDisplayUnit: number, unit: Unit | string): number {
  if (!Number.isFinite(costPerDisplayUnit)) return 0;
  const factor = getUnitFactor(unit);
  return Number((costPerDisplayUnit / factor).toFixed(6));
}

export function formatDoubleDigit(value: number): string {
  if (!Number.isFinite(value)) return '00';
  if (Number.isInteger(value) && value >= 0 && value < 10) {
    return String(value).padStart(2, '0');
  }
  return String(value);
}

export function formatCurrency(amount: number): string {
  if (Number.isInteger(amount) && amount >= 0 && amount < 10) {
    return `₹${String(amount).padStart(2, '0')}`;
  }
  return `₹${amount.toLocaleString('en-IN', {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Returns local calendar date as YYYY-MM-DD for consistent same-day filtering. */
export function toLocalDateKey(value: string | Date): string {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDate(value: string | Date): string {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    const [y, m, d] = value.trim().split('-');
    return `${d}/${m}/${y}`;
  }
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatDateTime(value: string | Date): string {
  if (!value) return '';
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  const datePart = formatDate(dt);
  const timePart = dt.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${datePart}, ${timePart}`;
}
