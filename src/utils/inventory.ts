import type {
  Bill,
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
        locationId,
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
        locationId,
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

export const DIRECT_MENU_PREFIX = 'direct-';

export function getDirectMenuIngredientId(menuItemId: string): string {
  return `${DIRECT_MENU_PREFIX}${menuItemId}`;
}

export function isDirectMenuIngredientId(id: string): boolean {
  return id.startsWith(DIRECT_MENU_PREFIX);
}

function mapMenuCategoryToIngredientCategory(
  cat: MenuItem['category']
): Ingredient['category'] {
  switch (cat) {
    case 'Beverages':
      return 'Beverages';
    case 'Burgers':
    case 'Sandwiches':
    case 'Paninis':
      return 'Bakery';
    default:
      return 'Frozen';
  }
}

export function buildDirectMenuIngredients(
  menuItems: MenuItem[],
  rawIngredients: Ingredient[]
): Ingredient[] {
  return menuItems
    .filter((m) => m.status === 'Live')
    .map((m) => {
      const bomCost = m.recipe.reduce((sum, line) => {
        const ing = rawIngredients.find((i) => i.id === line.ingredientId);
        return sum + (ing ? ing.costPerUnit * line.qty : 0);
      }, 0);
      return {
        id: getDirectMenuIngredientId(m.id),
        name: m.name,
        unit: 'pcs',
        reorderLevel: 5,
        costPerUnit: Number(bomCost.toFixed(2)),
        category: mapMenuCategoryToIngredientCategory(m.category),
      };
    });
}

export function getActiveInventoryList(
  inventoryMode: 'recipe' | 'direct_menu' | undefined,
  rawIngredients: Ingredient[],
  menuItems: MenuItem[]
): Ingredient[] {
  if (inventoryMode === 'direct_menu') {
    return buildDirectMenuIngredients(menuItems, rawIngredients);
  }
  return rawIngredients.filter((i) => !isDirectMenuIngredientId(i.id));
}

export function getLedgerNetBalance(
  ledger: LedgerEntry[],
  ingredientId: string,
  locationId?: string
): number {
  let net = 0;
  for (const r of ledger) {
    if (r.ingredientId !== ingredientId) continue;
    if (locationId && (r.locationId || 'counter-a') !== locationId) continue;
    net += r.qtyDelta;
  }
  return Number(net.toFixed(3));
}

export function getNetStockBalance(
  batches: StockBatch[],
  ledger: LedgerEntry[],
  ingredientId: string,
  locationId?: string
): number {
  const usable = getUsableStock(batches, ingredientId, locationId);
  if (usable > 0) return usable;
  const ledgerNet = getLedgerNetBalance(ledger, ingredientId, locationId);
  return ledgerNet < 0 ? ledgerNet : 0;
}

export function getEffectiveLedger(
  inventoryMode: 'recipe' | 'direct_menu' | undefined,
  ledger: LedgerEntry[],
  bills: Bill[]
): LedgerEntry[] {
  if (inventoryMode !== 'direct_menu') return ledger;
  const directEntries = ledger.filter((l) => isDirectMenuIngredientId(l.ingredientId));
  const seenSoldKeys = new Set(
    directEntries
      .filter((l) => l.type === 'sold')
      .map((l) => `${l.reference}::${l.ingredientId}`)
  );
  const synthesized: LedgerEntry[] = [];
  for (const b of bills) {
    if (b.status === 'Voided') continue;
    for (let idx = 0; idx < b.items.length; idx++) {
      const item = b.items[idx];
      const ingId = getDirectMenuIngredientId(item.menuItemId);
      const key = `${b.billNo}::${ingId}`;
      if (seenSoldKeys.has(key)) continue;
      synthesized.push({
        id: `bill-direct-${b.id}-${idx}`,
        timestamp: b.createdAt,
        type: 'sold',
        ingredientId: ingId,
        locationId: b.counterId || 'counter-a',
        qtyDelta: -item.qty,
        reference: b.billNo,
        actorRole: b.cashierRole,
      });
    }
  }
  return [...directEntries, ...synthesized];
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
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (Number.isInteger(abs) && abs < 10) {
    return `${sign}${String(abs).padStart(2, '0')}`;
  }
  return `${sign}${abs}`;
}

export function formatCurrency(amount: number): string {
  if (!Number.isFinite(amount)) return '₹00';
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  if (Number.isInteger(abs) && abs < 10) {
    return `${sign}₹${String(abs).padStart(2, '0')}`;
  }
  return `${sign}₹${abs.toLocaleString('en-IN', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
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
