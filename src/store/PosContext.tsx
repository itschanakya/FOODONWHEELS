import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppSettings,
  AuditLog,
  Bill,
  CartItem,
  CashDeposit,
  CounterProperty,
  PropertyConditionStatus,
  CustomerProfile,
  DemandLine,
  DemandOrder,
  ExpenseEntry,
  HeldBill,
  Ingredient,
  InterTransferRequest,
  LedgerEntry,
  MenuItem,
  ModifierOption,
  OnlineOrder,
  OnlineOrderStatus,
  OnlineSource,
  PaymentSplit,
  Role,
  ShiftState,
  StaffUser,
  StockBatch,
  StoreLocation,
  Vendor,
  WastageLog,
} from '../types';
import {
  buildSeedLedger,
  CART_SETTINGS,
  INAUGURAL_ACTIVE_IDS,
  INAUGURAL_ITEM_IMAGES,
  SEED_AUDIT,
  SEED_BATCHES,
  SEED_BILLS,
  SEED_COUNTER_PROPERTIES,
  SEED_CUSTOMERS,
  SEED_DEMANDS,
  SEED_EXPENSES,
  SEED_INGREDIENTS,
  SEED_LOCATIONS,
  SEED_MENU_ITEMS,
  SEED_MODIFIERS,
  SEED_ONLINE_ORDERS,
  SEED_SHIFT,
  SEED_VENDORS,
  SEED_WASTAGE,
} from '../data/seed';
import {
  deductIngredientsFEFO,
  expandCartToRecipeTotals,
  getDirectMenuIngredientId,
  getEffectiveLedger,
  getExpiryStatus,
  getLedgerNetBalance,
  getUsableStock,
} from '../utils/inventory';
import {
  apiFetch,
  AUTH_EXPIRED_EVENT,
  clearAuthToken,
  getAuthToken,
  setAuthToken,
} from '../utils/api';

const STORAGE_KEY = 'frostbyte_pos_state_v2';
const SESSION_AUTH_KEY = 'fow_session_auth';
const LAST_LOGIN_USER_KEY = 'fow_last_login_user';
const EXPIRY_MIGRATION_KEY = 'fow_expiry_extended_2m_v1';

function getTwoMonthsIsoDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 60);
  return d.toISOString().slice(0, 10);
}

function extendBatchesToTwoMonths(batches: StockBatch[]): { batches: StockBatch[]; changed: boolean } {
  const minExpiry = getTwoMonthsIsoDate();
  let changed = false;
  const next = batches.map((b) => {
    if (!b.expiryDate || b.expiryDate < minExpiry) {
      changed = true;
      return { ...b, expiryDate: minExpiry };
    }
    return b;
  });
  return { batches: next, changed };
}

interface PersistedState {
  isAuthenticated: boolean;
  loggedInUser: string;
  role: Role;
  ingredients: Ingredient[];
  modifiers: ModifierOption[];
  menuItems: MenuItem[];
  batches: StockBatch[];
  ledger: LedgerEntry[];
  bills: Bill[];
  heldBills: HeldBill[];
  wastageLogs: WastageLog[];
  auditLogs: AuditLog[];
  demands: DemandOrder[];
  customers: CustomerProfile[];
  onlineOrders: OnlineOrder[];
  physicalCounts: Record<string, number>;
  physicalCountChecks?: Record<string, string>;
  shift: ShiftState;
  appSettings: AppSettings;
  locations: StoreLocation[];
  vendors: Vendor[];
  expenses: ExpenseEntry[];
  staffUsers: StaffUser[];
  interTransfers?: InterTransferRequest[];
  counterProperties?: CounterProperty[];
  activeCounterId: string;
  isOffline: boolean;
}

/** Staff accounts are owned by the server; the client only holds non-secret profile data. */
function sanitizeStaffProfiles(users: StaffUser[] | undefined): StaffUser[] {
  return (Array.isArray(users) ? users : [])
    .filter((u) => (u.role as string) !== 'Warehouse' && u.userId.trim().toLowerCase() !== 'warehouse')
    .map((u) => {
      const { password: _discard, ...rest } = u;
      void _discard;
      return rest as StaffUser;
    });
}

/** One-time cleanup of the removed Warehouse location in cached browser state. */
function stripWarehouse(parsed: PersistedState) {
  const fix = (id: string) => (id === 'warehouse' ? 'main-store' : id);
  if (Array.isArray(parsed.batches)) {
    parsed.batches = parsed.batches.map((b) => ({ ...b, locationId: fix(b.locationId) }));
  }
  if (Array.isArray(parsed.demands)) {
    parsed.demands = parsed.demands.map((d) => ({
      ...d,
      supplySourceId: fix(d.supplySourceId),
      fromLocationId: fix(d.fromLocationId),
    }));
  }
  if (Array.isArray(parsed.locations)) {
    parsed.locations = parsed.locations.filter(
      (l) => l.id !== 'warehouse' && (l.type as string) !== 'Warehouse'
    );
  }
}

function loadInitialState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedState;
      parsed.staffUsers = sanitizeStaffProfiles(parsed.staffUsers);
      parsed.menuItems = parsed.menuItems.map((m) => {
        const seedMatch = SEED_MENU_ITEMS.find((s) => s.id === m.id);
        return {
          ...m,
          name: m.name || seedMatch?.name || m.id,
          isVeg: m.isVeg ?? seedMatch?.isVeg ?? true,
          image: m.image || seedMatch?.image,
          tag: m.tag ?? seedMatch?.tag,
          offerText: m.offerText ?? seedMatch?.offerText,
          isActive: m.isActive ?? true,
        };
      });
      const existingIds = new Set(parsed.menuItems.map((m) => m.id));
      const newSeedItems = SEED_MENU_ITEMS.filter((s) => !existingIds.has(s.id));
      parsed.menuItems = [...parsed.menuItems, ...newSeedItems];
      if (!localStorage.getItem('fow_inaugural_offer_v1')) {
        const now = new Date().toISOString();
        parsed.menuItems = parsed.menuItems.map((m) =>
          INAUGURAL_ACTIVE_IDS.has(m.id)
            ? {
                ...m,
                price: 150,
                tag: 'Offer' as const,
                offerText: 'Offer ₹150',
                isActive: true,
                lastActiveBy: 'Inaugural Launch Setup',
                lastActiveAt: now,
              }
            : {
                ...m,
                isActive: false,
                lastInactiveBy: 'Inaugural Launch Setup',
                lastInactiveAt: now,
              }
        );
        localStorage.setItem('fow_inaugural_offer_v1', now);
      }
      if (!localStorage.getItem('fow_inaugural_photos_v1')) {
        parsed.menuItems = parsed.menuItems.map((m) =>
          INAUGURAL_ITEM_IMAGES[m.id]
            ? { ...m, image: INAUGURAL_ITEM_IMAGES[m.id] }
            : m
        );
        localStorage.setItem('fow_inaugural_photos_v1', new Date().toISOString());
      }
      parsed.menuItems = parsed.menuItems.map((m) =>
        m.offerText === 'Inaugural ₹150' ? { ...m, offerText: 'Offer ₹150' } : m
      );
      parsed.demands = parsed.demands ?? SEED_DEMANDS;
      parsed.customers = parsed.customers ?? SEED_CUSTOMERS;
      parsed.onlineOrders = parsed.onlineOrders ?? SEED_ONLINE_ORDERS;
      // Sign-in is verified by the server (/api/session). Nothing in browser storage can grant access.
      parsed.isAuthenticated = false;
      parsed.loggedInUser = '';
      parsed.appSettings = parsed.appSettings ?? {
        cartName: CART_SETTINGS.cartName,
        address: CART_SETTINGS.address,
        gstin: CART_SETTINGS.gstin,
        fssai: CART_SETTINGS.fssai,
        upiId: CART_SETTINGS.upiId,
        payeeName: CART_SETTINGS.payeeName,
        ownerName: CART_SETTINGS.ownerName,
        ownerEmail: CART_SETTINGS.ownerEmail,
        autoReportTime: CART_SETTINGS.autoReportTime,
        autoReportEnabled: CART_SETTINGS.autoReportEnabled,
        maxCounterDiscountPct: CART_SETTINGS.maxCounterDiscountPct,
      };
      if (parsed.appSettings.fssai === '11224331000892') {
        parsed.appSettings.fssai = CART_SETTINGS.fssai;
      }
      parsed.locations = (parsed.locations ?? SEED_LOCATIONS).filter(
        (l: StoreLocation) =>
          !(l.id === 'counter-a' && l.name.toUpperCase() === 'COUNTER A (MAIN CART)') &&
          !(l.id === 'counter-b' && l.name.toUpperCase() === 'COUNTER B (NEARBY CART)')
      );
      parsed.vendors = parsed.vendors ?? SEED_VENDORS;
      parsed.expenses = parsed.expenses ?? SEED_EXPENSES;
      parsed.counterProperties =
        Array.isArray(parsed.counterProperties) && parsed.counterProperties.length > 0
          ? parsed.counterProperties
          : SEED_COUNTER_PROPERTIES;
      parsed.role = (parsed.role as string) === 'Warehouse' ? 'Counter' : parsed.role;
      stripWarehouse(parsed);
      parsed.activeCounterId =
        parsed.activeCounterId === 'warehouse'
          ? 'counter-a'
          : parsed.activeCounterId ?? 'counter-a';
      if (Array.isArray(parsed.batches) && localStorage.getItem(EXPIRY_MIGRATION_KEY) !== '1') {
        parsed.batches = extendBatchesToTwoMonths(parsed.batches).batches;
      }
      return parsed;
    }
  } catch {
    // fallback to seed
  }
  return {
    isAuthenticated: false,
    loggedInUser: '',
    role: 'Counter',
    ingredients: SEED_INGREDIENTS,
    modifiers: SEED_MODIFIERS,
    menuItems: SEED_MENU_ITEMS,
    batches: SEED_BATCHES,
    ledger: buildSeedLedger(),
    bills: SEED_BILLS,
    heldBills: [],
    wastageLogs: SEED_WASTAGE,
    auditLogs: SEED_AUDIT,
    demands: SEED_DEMANDS,
    customers: SEED_CUSTOMERS,
    onlineOrders: SEED_ONLINE_ORDERS,
    physicalCounts: {},
    physicalCountChecks: {},
    shift: SEED_SHIFT,
    appSettings: {
      cartName: CART_SETTINGS.cartName,
      address: CART_SETTINGS.address,
      gstin: CART_SETTINGS.gstin,
      fssai: CART_SETTINGS.fssai,
      upiId: CART_SETTINGS.upiId,
      payeeName: CART_SETTINGS.payeeName,
      ownerName: CART_SETTINGS.ownerName,
      ownerEmail: CART_SETTINGS.ownerEmail,
      autoReportTime: CART_SETTINGS.autoReportTime,
      autoReportEnabled: CART_SETTINGS.autoReportEnabled,
      maxCounterDiscountPct: CART_SETTINGS.maxCounterDiscountPct,
    },
    locations: SEED_LOCATIONS,
    vendors: SEED_VENDORS,
    expenses: SEED_EXPENSES,
    staffUsers: [],
    interTransfers: [],
    counterProperties: SEED_COUNTER_PROPERTIES,
    activeCounterId: 'counter-a',
    isOffline: false,
  };
}

export interface LoginResult {
  ok: boolean;
  error?: string;
  weakPin?: boolean;
  mustChangePin?: boolean;
}

interface ConfirmBillResult {
  bill: Bill;
  shortfalls: { ingredientId: string; missingQty: number }[];
}

interface PosContextValue extends PersistedState {
  dbConnected: boolean;
  loggedInDisplayName: string;
  loggedInStaffUser: StaffUser | undefined;
  allowedCounterIds: string[] | null;
  cart: CartItem[];
  discountPct: number;
  customerName: string;
  customerPhone: string;
  redeemPoints: number;
  loginStaff: (userId: string, password: string) => Promise<LoginResult>;
  authReady: boolean;
  weakPin: boolean;
  mustChangePin: boolean;
  changeOwnPin: (currentPin: string, newPin: string) => Promise<{ ok: boolean; error?: string }>;
  dismissWeakPinWarning: () => void;
  logoutStaff: () => void;
  setRole: (role: Role) => void;
  exportBackupJson: () => string;
  importBackupJson: (rawJson: string) => Promise<{ ok: boolean; error?: string }>;
  clearPastBilling: () => Promise<{ ok: boolean; error?: string }>;
  setIsOffline: (offline: boolean) => void;
  syncOfflineBills: () => number;
  addToCart: (menuItemId: string) => { ok: boolean; error?: string };
  updateCartQty: (lineId: string, delta: number) => { ok: boolean; error?: string };
  toggleCartModifier: (lineId: string, modifierId: string) => { ok: boolean; error?: string };
  updateCartNote: (lineId: string, note: string) => void;
  removeCartLine: (lineId: string) => void;
  clearCart: () => void;
  setDiscountPct: (pct: number) => void;
  setCustomerName: (name: string) => void;
  setCustomerPhone: (phone: string) => void;
  setRedeemPoints: (pts: number) => void;
  toggleBroadcastMember: (phone: string) => void;
  addCustomer: (
    name: string,
    phone: string,
    inBroadcastGroup: boolean,
    email?: string,
    address?: string
  ) => void;
  placeOnlineOrder: (order: {
    source: OnlineSource;
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    deliveryAddress: string;
    geotagUrl?: string;
    paidSignal?: string;
    counterId?: string;
    items: { menuItemId: string; qty: number }[];
  }) => OnlineOrder;
  activeOnlineOrderId: string | null;
  setActiveOnlineOrderId: (id: string | null) => void;
  loadOnlineOrderToBilling: (orderId: string) => void;
  confirmOnlineOrderPayment: (orderId: string, method?: 'Cash' | 'UPI') => void;
  acceptOnlineOrder: (orderId: string) => void;
  advanceOnlineOrder: (orderId: string, nextStatus: OnlineOrderStatus) => void;
  advanceCounterOrderStatus: (
    billId: string,
    nextStatus: 'Preparing' | 'Served'
  ) => void;
  rejectOnlineOrder: (orderId: string) => void;
  holdCurrentBill: (label?: string) => void;
  recallHeldBill: (heldId: string) => void;
  deleteHeldBill: (heldId: string) => void;
  confirmBill: (
    payments: PaymentSplit[],
    ncvOptions?: { reason: string; note?: string; staffNames?: string[] }
  ) => ConfirmBillResult;
  voidBill: (billId: string, reason: string) => void;
  deleteBill: (billId: string) => { ok: boolean; error?: string };
  proposeOrAddMenuItem: (item: Omit<MenuItem, 'id' | 'status' | 'proposedBy'>) => void;
  approveMenuItem: (menuItemId: string) => void;
  toggleMenuItemActive: (menuItemId: string) => void;
  updateMenuRecipe: (
    menuItemId: string,
    recipe: MenuItem['recipe'],
    updates?: Partial<
      Pick<
        MenuItem,
        | 'name'
        | 'category'
        | 'price'
        | 'gstRate'
        | 'hsnCode'
        | 'image'
        | 'isVeg'
        | 'foodType'
        | 'tag'
        | 'offerText'
        | 'discountValue'
        | 'discountPrefix'
      >
    >
  ) => void;
  addIngredient: (ing: Omit<Ingredient, 'id'>) => Ingredient;
  updateIngredient: (ingredientId: string, updates: Partial<Omit<Ingredient, 'id'>>) => void;
  deleteMenuItem: (menuItemId: string) => void;
  deleteIngredient: (ingredientId: string) => void;
  createDemand: (
    lines: DemandLine[],
    asDraft?: boolean,
    fromLocationId?: string,
    supplySourceId?: string,
    managerNote?: string
  ) => void;
  submitDemand: (demandId: string) => void;
  updateDraftDemand: (demandId: string, lines: DemandLine[], submitNow?: boolean) => void;
  deleteDemand: (demandId: string) => void;
  approveDemand: (
    demandId: string,
    approvedQtys: Record<string, number>,
    note?: string,
    supplySourceId?: string
  ) => void;
  rejectDemand: (demandId: string, reason: string) => void;
  dispatchDemand: (
    demandId: string,
    dispatchLines: { ingredientId: string; dispatchedQty: number; batchNo: string; expiryDate: string }[]
  ) => void;
  receiveDemand: (
    demandId: string,
    receivedQtys: Record<string, number>,
    skipBatchCreation?: boolean
  ) => void;
  closeDemand: (demandId: string) => void;
  setActiveCounterId: (id: string) => void;
  addCounterLocation: (name: string, address?: string, geotag?: string) => string | undefined;
  updateCounterLocation: (id: string, name: string, address?: string, geotag?: string) => void;
  deleteCounterLocation: (id: string) => void;
  addVendor: (name: string, phone: string, category: string) => void;
  addExpense: (exp: Omit<ExpenseEntry, 'id' | 'timestamp' | 'actorRole'>) => void;
  editExpense: (
    expenseId: string,
    updates: {
      title: string;
      amount: number;
      paidBy: ExpenseEntry['paidBy'];
      purchaseBillNo?: string;
    }
  ) => void;
  deleteExpense: (expenseId: string) => void;
  addCounterProperty: (input: {
    itemName: string;
    qty: number;
    locationId: string;
    currentLocation?: string;
    remarks?: string;
    photo?: string;
  }) => void;
  updateCounterProperty: (
    id: string,
    patch: {
      itemName?: string;
      qty?: number;
      locationId?: string;
      currentLocation?: string;
      conditionStatus?: PropertyConditionStatus;
      remarks?: string;
      photo?: string;
      managerRemarks?: string;
      adminRemarks?: string;
      markChecked?: boolean;
    }
  ) => void;
  deleteCounterProperty: (id: string) => void;
  approveCounterTransfer: (
    fromLocationId: string,
    toLocationId: string,
    ingredientId: string,
    qty: number
  ) => void;
  requestInterTransfer: (
    fromLocationId: string,
    toLocationId: string,
    lines: { ingredientId: string; ingredientName: string; unit: Ingredient['unit']; qty: number }[]
  ) => void;
  acceptInterTransfer: (transferId: string) => void;
  approveInterTransfer: (transferId: string) => void;
  dispatchInterTransfer: (transferId: string) => void;
  receiveInterTransfer: (transferId: string, receivedQtys?: Record<string, number>) => void;
  rejectInterTransfer: (transferId: string, reason?: string) => void;
  receiveStockBatch: (
    ingredientId: string,
    batchNo: string,
    qty: number,
    expiryDate: string,
    locationId?: string,
    purchaseRate?: number
  ) => void;
  logWastage: (
    ingredientId: string,
    qty: number,
    reason: WastageLog['reason'],
    batchId?: string,
    note?: string
  ) => void;
  moveExpiredBatchToWastage: (batchId: string) => void;
  setPhysicalCount: (ingredientId: string, count: number) => void;
  setPhysicalCountCheck: (ingredientId: string, checkedDate: string | null) => void;
  closeShift: (countedCash: number, handedOverBy?: string) => void;
  reopenShift: (openingCash: number, handedOverBy?: string, takenOverBy?: string) => void;
  shiftCheckPending: boolean;
  dismissShiftCheckOnLogin: () => void;
  addCashDeposit: (deposit: { to: 'Manager' | 'Bank'; amount: number; note?: string; source?: 'Counter' | 'Manager'; type?: 'Deposit' | 'Received' }) => void;
  approveCashDeposit: (depositId: string, receivedAmount?: number) => void;
  rejectCashDeposit: (depositId: string, reason?: string) => void;
  editCashDeposit: (
    depositId: string,
    updates: { amount: number; to: 'Manager' | 'Bank'; note?: string }
  ) => void;
  deleteCashDeposit: (depositId: string) => void;
  updateAppSettings: (settings: AppSettings) => { ok: boolean; blockedFields?: string[] };
  updateStaffUsers: (users: StaffUser[]) => Promise<{ ok: boolean; error?: string }>;
  resetDemoData: () => void;
  verifyManagerPin: (pin: string) => Promise<boolean>;
}

const PosContext = createContext<PosContextValue | null>(null);

export const PosProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<PersistedState>(loadInitialState);
  const [dbConnected, setDbConnected] = useState<boolean>(false);
  const hydratedFromDb = useRef<boolean>(false);
  const awaitingAuthHydration = useRef<boolean>(false);
  const skipNextSync = useRef<boolean>(false);
  const lastLocalMutationAt = useRef<number>(0);
  const isSyncing = useRef<boolean>(false);
  const lastSyncFailed = useRef<boolean>(false);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [discountPct, setDiscountPct] = useState<number>(0);
  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [redeemPoints, setRedeemPoints] = useState<number>(0);
  const [shiftCheckPending, setShiftCheckPending] = useState<boolean>(false);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [weakPin, setWeakPin] = useState<boolean>(false);
  const [mustChangePin, setMustChangePin] = useState<boolean>(false);
  const [authVersion, setAuthVersion] = useState<number>(0);
  const [activeOnlineOrderId, setActiveOnlineOrderId] = useState<string | null>(null);

  const loggedInStaffUser = useMemo(() => {
    const key = (state.loggedInUser || '').trim().toLowerCase();
    return (state.staffUsers || []).find(
      (u) => u.userId.trim().toLowerCase() === key
    );
  }, [state.loggedInUser, state.staffUsers]);

  const loggedInDisplayName = useMemo(() => {
    return (
      loggedInStaffUser?.displayName ||
      state.loggedInUser ||
      state.role
    ).toUpperCase();
  }, [loggedInStaffUser, state.loggedInUser, state.role]);

  const allowedCounterIds = useMemo<string[] | null>(() => {
    if (state.role === 'Admin') return null;
    if (state.role === 'Counter') return [state.activeCounterId];
    if (state.role === 'Manager') {
      const assigned = loggedInStaffUser?.assignedCounterIds;
      return Array.isArray(assigned) && assigned.length > 0 ? assigned : null;
    }
    return null;
  }, [state.role, state.activeCounterId, loggedInStaffUser]);

  // Hydrate from SQLite backend on mount & poll with ETag (304 Not Modified) when visible
  useEffect(() => {
    let active = true;
    let lastEtag = '';
    const pullState = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (isSyncing.current || Date.now() - lastLocalMutationAt.current < 4000) {
        return;
      }
      const pullStartedAt = Date.now();
      try {
        const headers: Record<string, string> = {};
        if (lastEtag) headers['If-None-Match'] = lastEtag;
        const res = await apiFetch('/api/state', { headers });
        if (res.status === 304) {
          if (active && !lastSyncFailed.current) setDbConnected(true);
          return;
        }
        if (!res.ok) return;
        const nextEtag = res.headers.get('etag');
        if (nextEtag) lastEtag = nextEtag;
        const data = await res.json();
        if (!active) return;
        // Abort if a local mutation or sync started while /api/state was in flight
        if (
          isSyncing.current ||
          lastLocalMutationAt.current > pullStartedAt ||
          Date.now() - lastLocalMutationAt.current < 4000
        ) {
          return;
        }
        hydratedFromDb.current = true;
        if (!data.public) {
          awaitingAuthHydration.current = false;
        }
        setDbConnected(true);
        const hasDupOrders =
          Array.isArray(data.onlineOrders) &&
          new Set(data.onlineOrders.map((x: OnlineOrder) => x.id)).size !== data.onlineOrders.length;
        const shouldExtendExpiry =
          typeof window !== 'undefined' && localStorage.getItem(EXPIRY_MIGRATION_KEY) !== '1';
        let expiryChanged = false;

        setState((prev) => {
          const dedupById = <T extends { id: string }>(arr: T[]): T[] => {
            const seen = new Set<string>();
            return arr.filter((item) => {
              if (seen.has(item.id)) return false;
              seen.add(item.id);
              return true;
            });
          };
          const serverBills: Bill[] = dedupById(data.bills ?? prev.bills);
          const serverBillIds = new Set(serverBills.map((b) => b.id));
          const nowMs = Date.now();
          // Preserve any locally created/unsynced bills not yet returned by the server
          const pendingLocalBills = prev.bills.filter(
            (b) =>
              !serverBillIds.has(b.id) &&
              (b.synced === false || nowMs - new Date(b.createdAt).getTime() < 60_000)
          );
          const loadedBills: Bill[] = dedupById([...pendingLocalBills, ...serverBills]);
          const loadedOrders: OnlineOrder[] = dedupById(data.onlineOrders ?? prev.onlineOrders);
          const loadedExpenses: ExpenseEntry[] = dedupById(data.expenses ?? prev.expenses);
          const rawBatches: StockBatch[] = dedupById(data.batches ?? prev.batches);
          const extended = shouldExtendExpiry
            ? extendBatchesToTwoMonths(rawBatches)
            : { batches: rawBatches, changed: false };
          expiryChanged = extended.changed;
          const loadedBatches: StockBatch[] = extended.batches;

          const rawLocations: StoreLocation[] = data.locations ?? prev.locations;
          const cleanedLocations = rawLocations.filter(
            (l) =>
              !(l.id === 'counter-a' && l.name.toUpperCase() === 'COUNTER A (MAIN CART)') &&
              !(l.id === 'counter-b' && l.name.toUpperCase() === 'COUNTER B (NEARBY CART)')
          );

          return {
            ...prev,
            ingredients: data.ingredients ?? prev.ingredients,
            batches: loadedBatches,
            ledger: data.ledger ?? prev.ledger,
            menuItems: (data.menuItems ?? prev.menuItems).map((m: MenuItem) => ({
              ...m,
              isActive: m.isActive ?? true,
              offerText: m.offerText === 'Inaugural ₹150' ? 'Offer ₹150' : m.offerText,
              image:
                INAUGURAL_ITEM_IMAGES[m.id] && (!m.image || m.image.includes('unsplash.com'))
                  ? INAUGURAL_ITEM_IMAGES[m.id]
                  : m.image,
            })),
            bills: loadedBills,
            demands: data.demands ?? prev.demands,
            onlineOrders: loadedOrders,
            customers: data.customers ?? prev.customers,
            wastageLogs: data.wastageLogs ?? prev.wastageLogs,
            auditLogs: data.auditLogs ?? prev.auditLogs,
            heldBills: data.heldBills ?? prev.heldBills,
            physicalCounts: data.physicalCounts ?? prev.physicalCounts,
            physicalCountChecks: data.physicalCountChecks ?? prev.physicalCountChecks ?? {},
            shift: data.shift ?? prev.shift,
            appSettings: data.appSettings
              ? { ...prev.appSettings, ...data.appSettings }
              : prev.appSettings,
            locations: cleanedLocations,
            vendors: data.vendors ?? prev.vendors,
            expenses: loadedExpenses,
            interTransfers: data.interTransfers ?? prev.interTransfers ?? [],
            counterProperties:
              Array.isArray(data.counterProperties) && data.counterProperties.length > 0
                ? data.counterProperties
                : prev.counterProperties && prev.counterProperties.length > 0
                  ? prev.counterProperties
                  : SEED_COUNTER_PROPERTIES,
            staffUsers: Array.isArray(data.staffUsers)
              ? sanitizeStaffProfiles(data.staffUsers)
              : prev.staffUsers,
          };
        });
        if (shouldExtendExpiry) {
          try {
            localStorage.setItem(EXPIRY_MIGRATION_KEY, '1');
          } catch {
            // ignore
          }
        }
        skipNextSync.current = !hasDupOrders && !expiryChanged;
      } catch {
        if (active) setDbConnected(false);
      }
    };

    pullState();
    const isPortal =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('portal') === '1';
    // Only poll periodically when signed in (or on the customer portal); login screen fetches once.
    const shouldPoll = Boolean(getAuthToken()) || isPortal;
    const timer = shouldPoll ? setInterval(pullState, 3000) : null;
    const eventSource =
      shouldPoll && typeof EventSource !== 'undefined'
        ? new EventSource('/api/events')
        : null;
    if (eventSource) {
      eventSource.onmessage = () => {
        if (active) pullState();
      };
    }
    const onVis = () => {
      if (shouldPoll && !document.hidden) pullState();
    };
    const syncChannel =
      typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel('fow_pos_sync')
        : null;
    if (syncChannel) {
      syncChannel.onmessage = () => {
        if (shouldPoll) pullState();
      };
    }
    document.addEventListener('visibilitychange', onVis);
    return () => {
      active = false;
      if (timer) clearInterval(timer);
      if (eventSource) eventSource.close();
      if (syncChannel) syncChannel.close();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [authVersion]);

  useEffect(() => {
    try {
      const stateToPersist: PersistedState = {
        ...state,
        isAuthenticated: false,
        loggedInUser: '',
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stateToPersist));
    } catch {
      // Fallback: strip base64 data-URI images from localStorage cache if 5 MB quota is exceeded
      try {
        const lightState: PersistedState = {
          ...state,
          menuItems: state.menuItems.map((m) =>
            m.image && m.image.startsWith('data:') ? { ...m, image: undefined } : m
          ),
          isAuthenticated: false,
          loggedInUser: '',
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(lightState));
      } catch {
        // ignore storage quota errors
      }
    }

    if (!hydratedFromDb.current || awaitingAuthHydration.current) return;
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('portal') === '1') {
      return;
    }
    if (skipNextSync.current) {
      skipNextSync.current = false;
      return;
    }

    if (!getAuthToken()) return;
    lastLocalMutationAt.current = Date.now();
    isSyncing.current = true;
    apiFetch('/api/sync-state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    })
      .then((r) => {
        lastSyncFailed.current = !r.ok;
        setDbConnected(r.ok);
        if (r.ok && typeof BroadcastChannel !== 'undefined') {
          const ch = new BroadcastChannel('fow_pos_sync');
          ch.postMessage({ type: 'state_updated' });
          ch.close();
        }
      })
      .catch(() => {
        lastSyncFailed.current = true;
        setDbConnected(false);
      })
      .finally(() => {
        isSyncing.current = false;
      });
  }, [state]);

  const appendAudit = (
    prev: PersistedState,
    action: string,
    details: string,
    actorRole: Role = prev.role
  ): AuditLog[] => [
    {
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      actorRole,
      action,
      details,
    },
    ...prev.auditLogs,
  ];

  const applyServerSession = (
    acct: {
      userId: string;
      role: Role;
      displayName: string;
      counterId?: string;
      weakPin?: boolean;
      mustChangePin?: boolean;
    },
    opts: { freshLogin: boolean; sessionLogId?: string; switchedFrom?: string }
  ) => {
    const key = acct.userId.trim().toLowerCase();
    const resolvedCounterId =
      acct.counterId ?? (acct.role === 'Counter' ? 'counter-a' : undefined);
    try {
      sessionStorage.setItem(
        SESSION_AUTH_KEY,
        JSON.stringify({
          sessionLogId: opts.sessionLogId,
          activeCounterId: resolvedCounterId ?? state.activeCounterId,
        })
      );
    } catch {
      // ignore
    }
    setWeakPin(Boolean(acct.weakPin));
    setMustChangePin(Boolean(acct.mustChangePin));
    awaitingAuthHydration.current = true;
    setState((prev) => ({
      ...prev,
      isAuthenticated: true,
      loggedInUser: key,
      role: acct.role,
      activeCounterId: resolvedCounterId ?? prev.activeCounterId,
      auditLogs: opts.freshLogin
        ? appendAudit(
            prev,
            'Staff Login',
            `${acct.displayName} (${key}) signed in as ${acct.role}${opts.switchedFrom ? ` (from ${opts.switchedFrom})` : ''}`,
            acct.role
          )
        : prev.auditLogs,
    }));
    setAuthVersion((v) => v + 1);
  };

  const loginStaff = async (userId: string, password: string): Promise<LoginResult> => {
    let data: {
      ok?: boolean;
      error?: string;
      token?: string;
      userId: string;
      role: Role;
      displayName: string;
      counterId?: string;
      weakPin?: boolean;
      mustChangePin?: boolean;
    };
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, password }),
      });
      data = await res.json().catch(() => ({}) as typeof data);
      if (!res.ok || !data.ok || !data.token) {
        return { ok: false, error: data.error || 'Invalid User ID or Password.' };
      }
    } catch {
      return { ok: false, error: 'Cannot reach the server. Sign-in needs a connection.' };
    }
    setAuthToken(data.token);
    const key = data.userId.trim().toLowerCase();
    const sessionLogId = `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let switchedFrom: string | undefined;
    let deviceId = '';
    try {
      switchedFrom = localStorage.getItem(LAST_LOGIN_USER_KEY) || undefined;
      localStorage.setItem(LAST_LOGIN_USER_KEY, `${data.displayName} (${data.role})`);
      deviceId = localStorage.getItem('fow_device_id') || '';
      if (!deviceId) {
        deviceId = `DEV-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
        localStorage.setItem('fow_device_id', deviceId);
      }
    } catch {
      // ignore
    }
    apiFetch('/api/login-logs/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: sessionLogId,
        userId: key,
        displayName: data.displayName,
        role: data.role,
        counterId: data.counterId ?? state.activeCounterId,
        switchedFrom,
        deviceId,
      }),
    }).catch(() => {});
    applyServerSession(data, { freshLogin: true, sessionLogId, switchedFrom });
    setShiftCheckPending(data.role === 'Counter');
    return { ok: true, weakPin: data.weakPin, mustChangePin: data.mustChangePin };
  };

  // Restore a session after reload: the token must be accepted by the server.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (getAuthToken()) {
        try {
          const res = await apiFetch('/api/session');
          if (res.ok) {
            const acct = await res.json();
            if (!cancelled) applyServerSession(acct, { freshLogin: false });
          } else {
            clearAuthToken();
          }
        } catch {
          // server unreachable: stay signed out
        }
      }
      if (!cancelled) setAuthReady(true);
    })();
    const onExpired = () => {
      setShiftCheckPending(false);
      setWeakPin(false);
      setMustChangePin(false);
      setState((prev) => ({ ...prev, isAuthenticated: false, loggedInUser: '' }));
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => {
      cancelled = true;
      window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeOwnPin = async (
    currentPin: string,
    newPin: string
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await apiFetch('/api/change-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPin, newPin }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) return { ok: false, error: data.error || 'Could not change PIN.' };
      setWeakPin(false);
      setMustChangePin(false);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Cannot reach the server.' };
    }
  };

  const dismissWeakPinWarning = () => setWeakPin(false);

  const logoutStaff = () => {
    setShiftCheckPending(false);
    setWeakPin(false);
    setMustChangePin(false);
    try {
      const rawSess = sessionStorage.getItem(SESSION_AUTH_KEY);
      const parsedSess = rawSess ? JSON.parse(rawSess) : null;
      sessionStorage.removeItem(SESSION_AUTH_KEY);
      if (parsedSess?.sessionLogId) {
        apiFetch('/api/login-logs/logout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: parsedSess.sessionLogId }),
        })
          .catch(() => {})
          .finally(() => clearAuthToken());
      } else {
        clearAuthToken();
      }
    } catch {
      clearAuthToken();
    }
    setState((prev) => ({
      ...prev,
      isAuthenticated: false,
      loggedInUser: '',
      auditLogs: appendAudit(prev, 'Staff Logout', `${prev.role} signed out`),
    }));
    setAuthVersion((v) => v + 1);
  };

  const dismissShiftCheckOnLogin = () => {
    setShiftCheckPending(false);
  };

  const setRole = (role: Role) => {
    setState((prev) => ({
      ...prev,
      role,
      auditLogs: appendAudit(prev, 'Role Switched', `Active console switched to ${role}`, role),
    }));
  };

  const setIsOffline = (isOffline: boolean) => {
    setState((prev) => ({ ...prev, isOffline }));
  };

  const syncOfflineBills = (): number => {
    let syncedCount = 0;
    setState((prev) => {
      const updated = prev.bills.map((b) => {
        if (!b.synced) {
          syncedCount += 1;
          return { ...b, synced: true };
        }
        return b;
      });
      return {
        ...prev,
        isOffline: false,
        bills: updated,
        auditLogs:
          syncedCount > 0
            ? appendAudit(prev, 'Offline Sync', `Synced ${syncedCount} offline bill(s) to server`)
            : prev.auditLogs,
      };
    });
    return syncedCount;
  };

  const checkCartStock = (candidateCart: CartItem[]): { ok: boolean; error?: string } => {
    const totals = expandCartToRecipeTotals(
      candidateCart,
      state.menuItems,
      state.modifiers
    );
    for (const [ingredientId, reqQty] of Object.entries(totals)) {
      const avail = getUsableStock(state.batches, ingredientId, state.activeCounterId);
      if (avail < reqQty) {
        const ing = state.ingredients.find((i) => i.id === ingredientId);
        const name = ing?.name || ingredientId;
        const unit = ing?.unit || '';
        return {
          ok: false,
          error: `Stock shortfall: ${name} (need ${reqQty}${unit}, bal ${avail}${unit})`,
        };
      }
    }
    return { ok: true };
  };

  const addToCart = (menuItemId: string): { ok: boolean; error?: string } => {
    const item = state.menuItems.find((m) => m.id === menuItemId);
    if (!item || item.status !== 'Live') return { ok: false, error: 'Item not available' };
    if (item.isActive === false) {
      return { ok: false, error: `${item.name} is currently inactive` };
    }

    const existing = cart.find(
      (c) => c.menuItemId === menuItemId && c.modifierIds.length === 0 && !c.note
    );
    const nextCart: CartItem[] = existing
      ? cart.map((c) =>
          c.lineId === existing.lineId ? { ...c, qty: c.qty + 1 } : c
        )
      : [
          ...cart,
          {
            lineId: `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            menuItemId,
            qty: 1,
            modifierIds: [],
          },
        ];

    const check = checkCartStock(nextCart);
    if (!check.ok) return check;
    setCart(nextCart);
    return { ok: true };
  };

  const updateCartQty = (lineId: string, delta: number): { ok: boolean; error?: string } => {
    const nextCart = cart
      .map((c) => (c.lineId === lineId ? { ...c, qty: c.qty + delta } : c))
      .filter((c) => c.qty > 0);

    if (delta > 0) {
      const check = checkCartStock(nextCart);
      if (!check.ok) return check;
    }
    setCart(nextCart);
    return { ok: true };
  };

  const toggleCartModifier = (lineId: string, modifierId: string): { ok: boolean; error?: string } => {
    let isAdding = false;
    const nextCart = cart.map((c) => {
      if (c.lineId !== lineId) return c;
      const exists = c.modifierIds.includes(modifierId);
      isAdding = !exists;
      return {
        ...c,
        modifierIds: exists
          ? c.modifierIds.filter((id) => id !== modifierId)
          : [...c.modifierIds, modifierId],
      };
    });

    if (isAdding) {
      const check = checkCartStock(nextCart);
      if (!check.ok) return check;
    }
    setCart(nextCart);
    return { ok: true };
  };

  const updateCartNote = (lineId: string, note: string) => {
    setCart((prev) => prev.map((c) => (c.lineId === lineId ? { ...c, note } : c)));
  };

  const removeCartLine = (lineId: string) => {
    setCart((prev) => prev.filter((c) => c.lineId !== lineId));
  };

  const clearCart = () => {
    setCart([]);
    setDiscountPct(0);
    setCustomerName('');
    setCustomerPhone('');
    setRedeemPoints(0);
    setActiveOnlineOrderId(null);
  };

  const holdCurrentBill = (label?: string) => {
    if (cart.length === 0) return;
    const held: HeldBill = {
      id: `hold-${Date.now()}`,
      label: label || `Hold #${state.heldBills.length + 1}`,
      createdAt: new Date().toISOString(),
      items: cart,
      discountPct,
      customerName: customerName || undefined,
      customerPhone: customerPhone || undefined,
    };
    setState((prev) => ({
      ...prev,
      heldBills: [held, ...prev.heldBills],
    }));
    clearCart();
  };

  const recallHeldBill = (heldId: string) => {
    const target = state.heldBills.find((h) => h.id === heldId);
    if (!target) return;
    setCart(target.items);
    setDiscountPct(target.discountPct);
    setCustomerName(target.customerName || '');
    setCustomerPhone(target.customerPhone || '');
    setState((prev) => ({
      ...prev,
      heldBills: prev.heldBills.filter((h) => h.id !== heldId),
    }));
  };

  const deleteHeldBill = (heldId: string) => {
    setState((prev) => ({
      ...prev,
      heldBills: prev.heldBills.filter((h) => h.id !== heldId),
    }));
  };

  const confirmBill = (
    payments: PaymentSplit[],
    ncvOptions?: { reason: string; note?: string; staffNames?: string[] }
  ): ConfirmBillResult => {
    const linkedOrderId = activeOnlineOrderId;
    const nextNum = 1001 + state.bills.length;
    const billNo = `INV-${nextNum}`;
    const isNcv = Boolean(ncvOptions);
    const ncvStaffNames =
      ncvOptions?.staffNames && ncvOptions.staffNames.length > 0
        ? ncvOptions.staffNames
        : undefined;
    const ncvReasonText = ncvOptions
      ? ncvOptions.note?.trim()
        ? `${ncvOptions.reason} — ${ncvOptions.note.trim()}`
        : ncvOptions.reason
      : undefined;

    let subtotal = 0;
    const billItems = cart.map((c) => {
      const menu = state.menuItems.find((m) => m.id === c.menuItemId)!;
      const mods = c.modifierIds
        .map((id) => state.modifiers.find((m) => m.id === id))
        .filter((m): m is ModifierOption => Boolean(m));
      const modPrice = mods.reduce((s, m) => s + m.price, 0);
      const unitWithMods = menu.price + modPrice;
      const grossLine = unitWithMods * c.qty;
      let itemDiscountAmount = 0;
      let itemDiscountLabel: string | undefined;
      if (menu.discountValue && menu.discountValue > 0) {
        if (menu.discountPrefix === '₹') {
          const perUnit = Math.min(menu.price, menu.discountValue);
          itemDiscountAmount = Number((perUnit * c.qty).toFixed(2));
          itemDiscountLabel = `₹${menu.discountValue} off`;
        } else {
          itemDiscountAmount = Number(
            ((menu.price * c.qty * menu.discountValue) / 100).toFixed(2)
          );
          itemDiscountLabel = `${menu.discountValue}% off`;
        }
      }
      const lineTotal = Number(Math.max(0, grossLine - itemDiscountAmount).toFixed(2));
      subtotal += lineTotal;
      return {
        menuItemId: menu.id,
        name: menu.name,
        qty: c.qty,
        unitPrice: menu.price,
        modifiers: mods.map((m) => ({ id: m.id, name: m.name, price: m.price })),
        gstRate: menu.gstRate,
        hsnCode: menu.hsnCode,
        lineTotal,
        itemDiscountAmount: itemDiscountAmount > 0 ? itemDiscountAmount : undefined,
        itemDiscountLabel,
        note: c.note,
      };
    });

    const discountAmount = Number(((subtotal * discountPct) / 100).toFixed(2));
    const discountFactor = subtotal > 0 ? (subtotal - discountAmount) / subtotal : 1;

    let totalGst = 0;
    for (const bi of billItems) {
      const discountedLine = bi.lineTotal * discountFactor;
      totalGst += (discountedLine * bi.gstRate) / 100;
    }
    const rawCgstAmount = Number((totalGst / 2).toFixed(2));
    const rawSgstAmount = Number((totalGst / 2).toFixed(2));
    const rawPointsApplied = isNcv
      ? 0
      : Math.max(0, Math.min(redeemPoints, Math.floor(subtotal - discountAmount + rawCgstAmount + rawSgstAmount)));
    const rawGrandTotal = Math.round(
      Math.max(0, subtotal - discountAmount + rawCgstAmount + rawSgstAmount - rawPointsApplied)
    );
    const cgstAmount = isNcv ? 0 : rawCgstAmount;
    const sgstAmount = isNcv ? 0 : rawSgstAmount;
    const pointsApplied = isNcv ? 0 : rawPointsApplied;
    const grandTotal = isNcv ? 0 : rawGrandTotal;
    const finalPayments: PaymentSplit[] = isNcv
      ? [{ mode: 'NCV', amount: 0, reference: ncvReasonText }]
      : payments;

    const cleanPhone = customerPhone.replace(/\D/g, '');
    const hasCustomerDetails =
      Boolean(customerName.trim()) || cleanPhone.length >= 10;
    const pointsEarned = !isNcv && hasCustomerDetails ? Math.floor(grandTotal / 100) : 0;

    let tokenNo: number | undefined;
    if (state.appSettings?.enableKot) {
      const todayKey = new Date().toLocaleDateString('en-CA');
      const maxTodayToken = state.bills.reduce((max, b) => {
        if ((b.counterId || 'counter-a') !== state.activeCounterId) return max;
        const bDay = new Date(b.createdAt).toLocaleDateString('en-CA');
        if (bDay !== todayKey) return max;
        return Math.max(max, b.tokenNo ?? 0);
      }, 0);
      tokenNo = maxTodayToken + 1;
    }

    const bill: Bill = {
      id: `bill-${Date.now()}`,
      billNo,
      counterId: state.activeCounterId,
      createdAt: new Date().toISOString(),
      cashierRole: state.role,
      cashierName: loggedInDisplayName,
      items: billItems,
      subtotal: Number(subtotal.toFixed(2)),
      discountPct,
      discountAmount,
      cgstAmount,
      sgstAmount,
      grandTotal,
      payments: finalPayments,
      customerName: customerName.trim() || 'Guest',
      customerPhone: cleanPhone.length >= 10 ? customerPhone : undefined,
      pointsEarned,
      pointsRedeemed: pointsApplied,
      status: 'Paid',
      tokenNo,
      isNcv: isNcv || undefined,
      ncvReason: ncvReasonText,
      ncvStaffNames,
      ncvOriginalTotal: isNcv ? rawGrandTotal : undefined,
      fulfillmentStatus: 'Preparing',
      synced: !state.isOffline,
    };

    const requirements =
      state.appSettings?.inventoryMode === 'direct_menu'
        ? (() => {
            const m = new Map<string, number>();
            for (const c of cart) {
              const id = getDirectMenuIngredientId(c.menuItemId);
              m.set(id, (m.get(id) ?? 0) + c.qty);
            }
            return m;
          })()
        : expandCartToRecipeTotals(cart, state.menuItems, state.modifiers);
    const dedResult = deductIngredientsFEFO(
      state.batches,
      requirements,
      billNo,
      state.role,
      state.activeCounterId
    );

    lastLocalMutationAt.current = Date.now();
    setState((prev) => {
      let updatedCustomers = prev.customers;
      if (cleanPhone.length >= 10) {
        const existing = prev.customers.find((c) => c.phone === cleanPhone);
        if (existing) {
          updatedCustomers = prev.customers.map((c) =>
            c.phone === cleanPhone
              ? {
                  ...c,
                  name: customerName.trim() || c.name,
                  points: Math.max(0, c.points - pointsApplied + pointsEarned),
                  visitCount: c.visitCount + 1,
                  totalSpent: Number((c.totalSpent + grandTotal).toFixed(2)),
                  lastVisitAt: new Date().toISOString(),
                }
              : c
          );
        } else {
          updatedCustomers = [
            {
              phone: cleanPhone,
              name: customerName.trim() || 'Guest Customer',
              points: pointsEarned,
              visitCount: 1,
              totalSpent: grandTotal,
              lastVisitAt: new Date().toISOString(),
              inBroadcastGroup: true,
            },
            ...prev.customers,
          ];
        }
      }

      const paidSignalFromBill = isNcv
        ? `NCV (${ncvReasonText || 'No Cost Value'})`
        : `Paid (${finalPayments.map((p) => p.mode).join(' + ')})`;
      const updatedOnlineOrders = linkedOrderId
        ? prev.onlineOrders.map((o) => {
            if (o.id !== linkedOrderId) return o;
            return {
              ...o,
              paidSignal: paidSignalFromBill,
              billNo,
            };
          })
        : prev.onlineOrders;

      const autoOpenedShift = !prev.shift.isOpen
        ? {
            isOpen: true,
            openedAt: new Date(Date.now() - 1000).toISOString(),
            openedBy: loggedInDisplayName,
            openingCash: prev.shift.countedCash ?? 0,
            deposits: prev.shift.deposits || [],
          }
        : prev.shift;

      return {
        ...prev,
        shift: autoOpenedShift,
        onlineOrders: updatedOnlineOrders,
        bills: [bill, ...prev.bills],
        batches: dedResult.updatedBatches,
        ledger: [...dedResult.newLedgerEntries, ...prev.ledger],
        customers: updatedCustomers,
        auditLogs: appendAudit(
          prev,
          isNcv ? 'NCV Bill Confirmed' : 'Bill Confirmed',
          isNcv
            ? `${billNo} [NCV: ${ncvReasonText}${
                ncvStaffNames ? ` | Staff: ${ncvStaffNames.join(', ')}` : ''
              }] — Menu value ₹${rawGrandTotal}${
                prev.isOffline ? ' [OFFLINE]' : ''
              }`
            : `${billNo} for ₹${grandTotal} (${finalPayments.map((p) => p.mode).join('+')})${
                prev.isOffline ? ' [OFFLINE]' : ''
              }`
        ),
      };
    });

    if (linkedOrderId) {
      const paidSignalFromBill = isNcv
        ? `NCV (${ncvReasonText || 'No Cost Value'})`
        : `Paid (${finalPayments.map((p) => p.mode).join(' + ')})`;
      apiFetch(`/api/online-orders/${encodeURIComponent(linkedOrderId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paidSignal: paidSignalFromBill,
          billNo,
        }),
      }).catch(() => {});
    }

    apiFetch('/api/bills', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bill),
    })
      .then((r) => {
        if (!r.ok) {
          lastSyncFailed.current = true;
          setDbConnected(false);
        }
      })
      .catch(() => {
        lastSyncFailed.current = true;
        setDbConnected(false);
      });

    clearCart();
    return { bill, shortfalls: dedResult.shortfalls };
  };

  const advanceCounterOrderStatus = (
    billId: string,
    nextStatus: 'Preparing' | 'Served'
  ) => {
    if (state.role !== 'Counter') return;
    lastLocalMutationAt.current = Date.now();
    const now = new Date().toISOString();
    const targetBill = state.bills.find((b) => b.id === billId);
    const linkedOnline = targetBill?.billNo
      ? state.onlineOrders.find((o) => o.billNo === targetBill.billNo)
      : undefined;
    setState((prev) => ({
      ...prev,
      bills: prev.bills.map((b) =>
        b.id === billId
          ? {
              ...b,
              fulfillmentStatus: nextStatus,
              servedAt: nextStatus === 'Served' ? now : b.servedAt,
            }
          : b
      ),
      onlineOrders:
        nextStatus === 'Served' && linkedOnline
          ? prev.onlineOrders.map((o) =>
              o.id === linkedOnline.id
                ? { ...o, status: 'Delivered', servedAt: now }
                : o
            )
          : prev.onlineOrders,
    }));
    if (nextStatus === 'Served' && linkedOnline) {
      apiFetch(`/api/online-orders/${encodeURIComponent(linkedOnline.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Delivered', servedAt: now }),
      }).catch(() => {});
    }
  };

  const voidBill = (billId: string, reason: string) => {
    const target = state.bills.find((b) => b.id === billId);
    if (!target || target.status === 'Voided') return;

    // Reverse ledger entries for this bill
    const billLedger = state.ledger.filter(
      (l) => l.reference === target.billNo && l.type === 'sold'
    );
    const now = new Date().toISOString();
    const updatedBatches = state.batches.map((b) => ({ ...b }));
    const reversalEntries: LedgerEntry[] = [];

    for (const entry of billLedger) {
      const restoreQty = Math.abs(entry.qtyDelta);
      if (entry.batchId) {
        const batch = updatedBatches.find((b) => b.id === entry.batchId);
        if (batch) {
          batch.qtyRemaining = Number((batch.qtyRemaining + restoreQty).toFixed(3));
        }
      }
      reversalEntries.push({
        id: `led-void-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: now,
        type: 'void_reversal',
        ingredientId: entry.ingredientId,
        batchId: entry.batchId,
        batchNo: entry.batchNo,
        qtyDelta: restoreQty,
        reference: target.billNo,
        note: `Voided: ${reason}`,
        actorRole: state.role,
      });
    }

    setState((prev) => ({
      ...prev,
      bills: prev.bills.map((b) =>
        b.id === billId ? { ...b, status: 'Voided', voidReason: reason } : b
      ),
      batches: updatedBatches,
      ledger: [...reversalEntries, ...prev.ledger],
      auditLogs: appendAudit(
        prev,
        'Bill Voided',
        `${target.billNo} voided (Reason: ${reason}). Stock restored.`
      ),
    }));
  };

  const deleteBill = (billId: string): { ok: boolean; error?: string } => {
    if (state.role !== 'Admin') {
      return { ok: false, error: 'Only Admin can delete bills.' };
    }
    const target = state.bills.find((b) => b.id === billId);
    if (!target) {
      return { ok: false, error: 'Bill not found.' };
    }

    const now = new Date().toISOString();
    const updatedBatches = state.batches.map((b) => ({ ...b }));
    const reversalEntries: LedgerEntry[] = [];

    if (target.status !== 'Voided') {
      const billLedger = state.ledger.filter(
        (l) => l.reference === target.billNo && l.type === 'sold'
      );
      for (const entry of billLedger) {
        const restoreQty = Math.abs(entry.qtyDelta);
        if (entry.batchId) {
          const batch = updatedBatches.find((b) => b.id === entry.batchId);
          if (batch) {
            batch.qtyRemaining = Number((batch.qtyRemaining + restoreQty).toFixed(3));
          }
        }
        reversalEntries.push({
          id: `led-del-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: now,
          type: 'void_reversal',
          ingredientId: entry.ingredientId,
          batchId: entry.batchId,
          batchNo: entry.batchNo,
          qtyDelta: restoreQty,
          reference: target.billNo,
          note: 'Deleted by Admin',
          actorRole: state.role,
        });
      }
    }

    lastLocalMutationAt.current = Date.now();
    setState((prev) => ({
      ...prev,
      bills: prev.bills.filter((b) => b.id !== billId),
      batches: updatedBatches,
      ledger: [...reversalEntries, ...prev.ledger],
      auditLogs: appendAudit(
        prev,
        'Bill Deleted (Admin)',
        `${target.billNo}${target.isNcv ? ' [NCV]' : ''} permanently deleted by Admin`
      ),
    }));

    apiFetch(`/api/bills/${encodeURIComponent(billId)}`, {
      method: 'DELETE',
    }).catch(() => {});

    return { ok: true };
  };

  const getActorLabel = (currentRole: Role) => {
    const base = (loggedInDisplayName || state.loggedInUser || currentRole).trim();
    return base.toLowerCase().includes(currentRole.toLowerCase())
      ? base
      : `${base} (${currentRole})`;
  };

  const proposeOrAddMenuItem = (
    item: Omit<MenuItem, 'id' | 'status' | 'proposedBy'>
  ) => {
    if (state.role !== 'Manager' && state.role !== 'Admin') return;
    const now = new Date().toISOString();
    const actor = getActorLabel(state.role);
    const newItem: MenuItem = {
      ...item,
      id: `menu-${Date.now()}`,
      status: 'Live',
      proposedBy: state.role,
      isActive: true,
      lastActiveBy: actor,
      lastActiveAt: now,
    };
    setState((prev) => ({
      ...prev,
      menuItems: [newItem, ...prev.menuItems],
      auditLogs: appendAudit(
        prev,
        'Menu Item Added',
        `${newItem.name} (₹${newItem.price}) — ${newItem.status}`
      ),
    }));
  };

  const approveMenuItem = (menuItemId: string) => {
    if (state.role === 'Counter') return;
    setState((prev) => {
      const target = prev.menuItems.find((m) => m.id === menuItemId);
      return {
        ...prev,
        menuItems: prev.menuItems.map((m) =>
          m.id === menuItemId ? { ...m, status: 'Live' } : m
        ),
        auditLogs: target
          ? appendAudit(prev, 'Menu Item Approved', `${target.name} is now Live`)
          : prev.auditLogs,
      };
    });
  };

  const toggleMenuItemActive = (menuItemId: string) => {
    const now = new Date().toISOString();
    setState((prev) => {
      const target = prev.menuItems.find((m) => m.id === menuItemId);
      if (!target) return prev;
      const nextActive = !(target.isActive ?? true);
      const actor = getActorLabel(prev.role);
      return {
        ...prev,
        menuItems: prev.menuItems.map((m) =>
          m.id === menuItemId
            ? {
                ...m,
                isActive: nextActive,
                ...(nextActive
                  ? { lastActiveBy: actor, lastActiveAt: now }
                  : { lastInactiveBy: actor, lastInactiveAt: now }),
              }
            : m
        ),
        auditLogs: appendAudit(
          prev,
          nextActive ? 'Menu Item Activated' : 'Menu Item Deactivated',
          `${target.name} marked ${nextActive ? 'Active' : 'Inactive'} by ${actor}`
        ),
      };
    });
  };

  const updateMenuRecipe = (
    menuItemId: string,
    recipe: MenuItem['recipe'],
    updates?: Partial<
      Pick<
        MenuItem,
        | 'name'
        | 'category'
        | 'price'
        | 'gstRate'
        | 'hsnCode'
        | 'image'
        | 'isVeg'
        | 'foodType'
        | 'tag'
        | 'offerText'
        | 'discountValue'
        | 'discountPrefix'
      >
    >
  ) => {
    lastLocalMutationAt.current = Date.now();
    setState((prev) => {
      const target = prev.menuItems.find((m) => m.id === menuItemId);
      return {
        ...prev,
        menuItems: prev.menuItems.map((m) =>
          m.id === menuItemId
            ? {
                ...m,
                recipe,
                ...updates,
              }
            : m
        ),
        auditLogs: target
          ? appendAudit(
              prev,
              'Recipe / Item Updated',
              `Updated BOM/details for ${target.name}`
            )
          : prev.auditLogs,
      };
    });
  };

  const deleteMenuItem = (menuItemId: string) => {
    lastLocalMutationAt.current = Date.now();
    setState((prev) => {
      const target = prev.menuItems.find((m) => m.id === menuItemId);
      if (!target) return prev;
      return {
        ...prev,
        menuItems: prev.menuItems.filter((m) => m.id !== menuItemId),
        auditLogs: appendAudit(
          prev,
          'Menu Item Deleted',
          `Deleted menu item ${target.name} (${target.category})`
        ),
      };
    });
  };

  const addIngredient = (ing: Omit<Ingredient, 'id'>): Ingredient => {
    const created: Ingredient = {
      ...ing,
      id: `ing-${Date.now()}`,
    };
    setState((prev) => ({
      ...prev,
      ingredients: [...prev.ingredients, created],
      auditLogs: appendAudit(
        prev,
        'Ingredient Added',
        `Added raw ingredient ${created.name} (${created.unit})`
      ),
    }));
    return created;
  };

  const receiveStockBatch = (
    ingredientId: string,
    batchNo: string,
    qty: number,
    expiryDate: string,
    locationId = state.activeCounterId,
    purchaseRate?: number
  ) => {
    if (qty <= 0) return;
    const now = new Date().toISOString();
    const uid = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newBatch: StockBatch = {
      id: `b-${uid}`,
      ingredientId,
      locationId,
      batchNo,
      expiryDate,
      qtyInitial: qty,
      qtyRemaining: qty,
      receivedAt: now,
    };
    setState((prev) => {
      const effectiveLedger = getEffectiveLedger(
        prev.appSettings?.inventoryMode,
        prev.ledger,
        prev.bills
      );
      const priorNet = getLedgerNetBalance(effectiveLedger, ingredientId, locationId);
      const offset = priorNet < 0 ? Math.min(qty, Math.abs(priorNet)) : 0;
      const effectiveBatch: StockBatch = {
        ...newBatch,
        qtyRemaining: Number((qty - offset).toFixed(3)),
      };
      const ing = prev.ingredients.find((i) => i.id === ingredientId);
      const oldQty = prev.batches
        .filter((b) => b.ingredientId === ingredientId && b.qtyRemaining > 0)
        .reduce((s, b) => s + b.qtyRemaining, 0);
      const oldRate = ing?.costPerUnit ?? 0;
      const hasNewRate =
        purchaseRate !== undefined && Number.isFinite(purchaseRate) && purchaseRate >= 0;
      const avgRate = hasNewRate
        ? oldQty + qty > 0
          ? Math.round(((oldQty * oldRate + qty * purchaseRate) / (oldQty + qty)) * 100) / 100
          : purchaseRate
        : oldRate;
      const updatedIngredients =
        hasNewRate && avgRate !== oldRate
          ? prev.ingredients.map((i) =>
              i.id === ingredientId ? { ...i, costPerUnit: avgRate } : i
            )
          : prev.ingredients;
      const ledgerEntry: LedgerEntry = {
        id: `led-rec-${uid}`,
        timestamp: now,
        type: 'received',
        ingredientId,
        locationId,
        batchId: newBatch.id,
        batchNo,
        qtyDelta: qty,
        reference: `GRN-${batchNo}`,
        actorRole: prev.role,
      };
      return {
        ...prev,
        ingredients: updatedIngredients,
        batches: [...prev.batches, effectiveBatch],
        ledger: [ledgerEntry, ...prev.ledger],
        auditLogs: appendAudit(
          prev,
          'Stock Received',
          `+${qty} ${ing?.unit ?? ''} ${ing?.name ?? ingredientId} (Batch ${batchNo}, Exp ${expiryDate}${
            hasNewRate ? `, Rate ₹${purchaseRate} → Avg ₹${avgRate}` : ''
          })`
        ),
      };
    });
  };

  const logWastage = (
    ingredientId: string,
    qty: number,
    reason: WastageLog['reason'],
    batchId?: string,
    note?: string
  ) => {
    if (qty <= 0) return;
    const now = new Date().toISOString();
    const updatedBatches = state.batches.map((b) => ({ ...b }));
    let remaining = qty;
    let usedBatchNo = '';

    if (batchId) {
      const target = updatedBatches.find((b) => b.id === batchId);
      if (target) {
        const take = Math.min(target.qtyRemaining, remaining);
        target.qtyRemaining = Number((target.qtyRemaining - take).toFixed(3));
        remaining = Number((remaining - take).toFixed(3));
        usedBatchNo = target.batchNo;
      }
    } else {
      const candidates = updatedBatches
        .filter((b) => b.ingredientId === ingredientId && b.qtyRemaining > 0)
        .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
      for (const b of candidates) {
        if (remaining <= 0) break;
        const take = Math.min(b.qtyRemaining, remaining);
        b.qtyRemaining = Number((b.qtyRemaining - take).toFixed(3));
        remaining = Number((remaining - take).toFixed(3));
        usedBatchNo = usedBatchNo ? `${usedBatchNo},${b.batchNo}` : b.batchNo;
      }
    }

    const wastage: WastageLog = {
      id: `wst-${Date.now()}`,
      timestamp: now,
      ingredientId,
      batchId,
      batchNo: usedBatchNo || undefined,
      qty,
      reason,
      note,
      actorRole: state.role,
    };

    const ledgerEntry: LedgerEntry = {
      id: `led-wst-${Date.now()}`,
      timestamp: now,
      type: 'wastage',
      ingredientId,
      batchId,
      batchNo: usedBatchNo || undefined,
      qtyDelta: -qty,
      reference: `Wastage (${reason})`,
      note,
      actorRole: state.role,
    };

    const ing = state.ingredients.find((i) => i.id === ingredientId);
    setState((prev) => ({
      ...prev,
      batches: updatedBatches,
      wastageLogs: [wastage, ...prev.wastageLogs],
      ledger: [ledgerEntry, ...prev.ledger],
      auditLogs: appendAudit(
        prev,
        'Wastage Logged',
        `${qty} ${ing?.unit ?? ''} ${ing?.name ?? ingredientId} — ${reason}`
      ),
    }));
  };

  const moveExpiredBatchToWastage = (batchId: string) => {
    const batch = state.batches.find((b) => b.id === batchId);
    if (!batch || batch.qtyRemaining <= 0) return;
    if (getExpiryStatus(batch.expiryDate) !== 'expired') return;
    logWastage(
      batch.ingredientId,
      batch.qtyRemaining,
      'Expired',
      batch.id,
      `Auto-quarantined expired batch ${batch.batchNo}`
    );
  };

  const setPhysicalCount = (ingredientId: string, count: number) => {
    setState((prev) => {
      const nextChecks = { ...(prev.physicalCountChecks || {}) };
      delete nextChecks[ingredientId];
      return {
        ...prev,
        physicalCounts: {
          ...prev.physicalCounts,
          [ingredientId]: Math.max(0, count),
        },
        physicalCountChecks: nextChecks,
      };
    });
  };

  const setPhysicalCountCheck = (ingredientId: string, checkedDate: string | null) => {
    setState((prev) => {
      const nextChecks = { ...(prev.physicalCountChecks || {}) };
      if (checkedDate) {
        nextChecks[ingredientId] = checkedDate;
      } else {
        delete nextChecks[ingredientId];
      }
      return {
        ...prev,
        physicalCountChecks: nextChecks,
      };
    });
  };

  const createDemand = (
    lines: DemandLine[],
    asDraft = false,
    fromLocationId = state.activeCounterId,
    supplySourceId = 'main-store',
    managerNote?: string
  ) => {
    const cleanLines = lines.filter((l) => l.demandedQty > 0);
    if (cleanLines.length === 0) return;
    const demandNo = `DEM-${101 + state.demands.length}`;
    const newDemand: DemandOrder = {
      id: `dem-${Date.now()}`,
      demandNo,
      createdAt: new Date().toISOString(),
      createdBy: state.role,
      fromLocationId,
      supplySourceId,
      status: asDraft
        ? 'Draft'
        : fromLocationId === 'main-store'
          ? 'Approved'
          : 'Requested',
      lines: cleanLines,
      managerNote,
    };
    setState((prev) => ({
      ...prev,
      demands: [newDemand, ...prev.demands],
      auditLogs: appendAudit(
        prev,
        asDraft ? 'Demand Drafted' : 'Demand Requested',
        `${demandNo} (${fromLocationId} → ${supplySourceId}) by ${prev.role}`
      ),
    }));
  };

  const submitDemand = (demandId: string) => {
    setState((prev) => ({
      ...prev,
      demands: prev.demands.map((d) =>
        d.id === demandId && d.status === 'Draft'
          ? { ...d, status: 'Requested' }
          : d
      ),
    }));
  };

  const updateDraftDemand = (
    demandId: string,
    lines: DemandLine[],
    submitNow = false
  ) => {
    const cleanLines = lines.filter((l) => l.demandedQty > 0);
    if (cleanLines.length === 0) return;
    setState((prev) => ({
      ...prev,
      demands: prev.demands.map((d) =>
        d.id === demandId && d.status === 'Draft'
          ? {
              ...d,
              lines: cleanLines,
              status: submitNow ? 'Requested' : 'Draft',
            }
          : d
      ),
      auditLogs: appendAudit(
        prev,
        submitNow ? 'Draft Submitted' : 'Draft Updated',
        `Updated draft ${demandId} (${cleanLines.length} lines)`
      ),
    }));
  };

  const deleteDemand = (demandId: string) => {
    setState((prev) => ({
      ...prev,
      demands: prev.demands.filter(
        (d) => !(d.id === demandId && d.status === 'Draft')
      ),
    }));
  };

  const approveDemand = (
    demandId: string,
    approvedQtys: Record<string, number>,
    note?: string,
    supplySourceId?: string
  ) => {
    if (state.role === 'Counter') return;
    setState((prev) => {
      const target = prev.demands.find((d) => d.id === demandId);
      return {
        ...prev,
        demands: prev.demands.map((d) =>
          d.id === demandId
            ? {
                ...d,
                status: 'Approved',
                supplySourceId: supplySourceId || d.supplySourceId,
                managerNote: note,
                lines: d.lines.map((l) => ({
                  ...l,
                  approvedQty:
                    approvedQtys[l.ingredientId] !== undefined
                      ? approvedQtys[l.ingredientId]
                      : l.demandedQty,
                })),
              }
            : d
        ),
        auditLogs: target
          ? appendAudit(
              prev,
              'Demand Approved',
              `${target.demandNo} approved & routed to ${supplySourceId || target.supplySourceId} by ${prev.role}`
            )
          : prev.auditLogs,
      };
    });
  };

  const rejectDemand = (demandId: string, reason: string) => {
    if (state.role === 'Counter') return;
    setState((prev) => {
      const target = prev.demands.find((d) => d.id === demandId);
      return {
        ...prev,
        demands: prev.demands.map((d) =>
          d.id === demandId ? { ...d, status: 'Rejected', rejectReason: reason } : d
        ),
        auditLogs: target
          ? appendAudit(prev, 'Demand Rejected', `${target.demandNo} rejected: ${reason}`)
          : prev.auditLogs,
      };
    });
  };

  const dispatchDemand = (
    demandId: string,
    dispatchLines: {
      ingredientId: string;
      dispatchedQty: number;
      batchNo: string;
      expiryDate: string;
    }[]
  ) => {
    if (state.role === 'Counter') return;
    setState((prev) => {
      const target = prev.demands.find((d) => d.id === demandId);
      if (!target) return prev;

      const isInternalSource = prev.locations.some(
        (loc) => loc.id === target.supplySourceId
      );
      let nextBatches = prev.batches;
      let outLedger: LedgerEntry[] = [];

      if (isInternalSource) {
        const req = new Map<string, number>();
        for (const dl of dispatchLines) {
          if (dl.dispatchedQty > 0) {
            req.set(dl.ingredientId, (req.get(dl.ingredientId) ?? 0) + dl.dispatchedQty);
          }
        }
        const ded = deductIngredientsFEFO(
          prev.batches,
          req,
          target.demandNo,
          prev.role,
          target.supplySourceId
        );
        nextBatches = ded.updatedBatches;
        outLedger = ded.newLedgerEntries.map((l) => ({
          ...l,
          type: 'transfer_out' as const,
          locationId: target.supplySourceId,
          note: `Dispatched to ${target.fromLocationId}`,
        }));
      }

      return {
        ...prev,
        batches: nextBatches,
        ledger: [...outLedger, ...prev.ledger],
        demands: prev.demands.map((d) =>
          d.id === demandId
            ? {
                ...d,
                status: 'Dispatched',
                lines: d.lines.map((l) => {
                  const dl = dispatchLines.find(
                    (x) => x.ingredientId === l.ingredientId
                  );
                  return dl
                    ? {
                        ...l,
                        dispatchedQty: dl.dispatchedQty,
                        batchNo: dl.batchNo,
                        expiryDate: dl.expiryDate,
                      }
                    : l;
                }),
              }
            : d
        ),
        auditLogs: appendAudit(
          prev,
          'Demand Dispatched',
          `${target.demandNo} dispatched from ${target.supplySourceId} → ${target.fromLocationId}`
        ),
      };
    });
  };

  const receiveDemand = (
    demandId: string,
    receivedQtys: Record<string, number>,
    skipBatchCreation = false
  ) => {
    const target = state.demands.find((d) => d.id === demandId);
    const isMainStoreVendor = target?.fromLocationId === 'main-store';
    if (
      !target ||
      (target.status !== 'Dispatched' &&
        !(isMainStoreVendor && (target.status === 'Approved' || target.status === 'Requested')))
    ) {
      return;
    }

    const now = new Date().toISOString();
    const newBatches: StockBatch[] = [];
    const newLedgerEntries: LedgerEntry[] = [];
    let hasVariance = false;

    const updatedLines = target.lines.map((l) => {
      const expectedQty = isMainStoreVendor ? l.demandedQty : l.dispatchedQty ?? 0;
      const recQty =
        receivedQtys[l.ingredientId] !== undefined
          ? receivedQtys[l.ingredientId]
          : expectedQty;

      if (recQty !== expectedQty) {
        hasVariance = true;
      }

      if (!skipBatchCreation && recQty > 0) {
        const batchId = `b-dem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const batchNo = l.batchNo || `${target.demandNo}`;
        const exp =
          l.expiryDate ||
          new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

        newBatches.push({
          id: batchId,
          ingredientId: l.ingredientId,
          locationId: target.fromLocationId || 'counter-a',
          batchNo,
          expiryDate: exp,
          qtyInitial: recQty,
          qtyRemaining: recQty,
          receivedAt: now,
        });

        newLedgerEntries.push({
          id: `led-dem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: now,
          type: 'received',
          ingredientId: l.ingredientId,
          locationId: target.fromLocationId || 'counter-a',
          batchId,
          batchNo,
          qtyDelta: recQty,
          reference: target.demandNo,
          note:
            recQty !== (l.dispatchedQty ?? 0)
              ? `Transit variance: dispatched ${l.dispatchedQty}, received ${recQty}`
              : undefined,
          actorRole: state.role,
        });
      }

      return { ...l, receivedQty: recQty };
    });

    setState((prev) => ({
      ...prev,
      demands: prev.demands.map((d) =>
        d.id === demandId
          ? { ...d, status: hasVariance ? 'Received' : 'Closed', lines: updatedLines }
          : d
      ),
      batches: [...prev.batches, ...newBatches],
      ledger: [...newLedgerEntries, ...prev.ledger],
      auditLogs: appendAudit(
        prev,
        'Demand Received',
        `${target.demandNo} received by ${prev.role}${
          hasVariance ? ' (VARIANCE FLAGGED)' : ' (Closed)'
        }`
      ),
    }));
  };

  const closeDemand = (demandId: string) => {
    if (state.role === 'Counter') return;
    setState((prev) => ({
      ...prev,
      demands: prev.demands.map((d) =>
        d.id === demandId ? { ...d, status: 'Closed' } : d
      ),
    }));
  };

  const setActiveCounterId = (activeCounterId: string) => {
    setState((prev) => ({ ...prev, activeCounterId }));
  };

  const addCounterLocation = (name: string, address?: string, geotag?: string): string | undefined => {
    if (!name.trim()) return undefined;
    const id = `counter-${Date.now().toString(36)}`;
    const cleanName = name.trim().toUpperCase();
    const cleanAddress = address?.trim() ? address.trim().toUpperCase() : undefined;
    const cleanGeotag = geotag?.trim() ? geotag.trim() : undefined;
    setState((prev) => {
      const currentKey = (prev.loggedInUser || '').trim().toLowerCase();
      const updatedStaff =
        prev.role === 'Manager'
          ? (prev.staffUsers || []).map((u) => {
              if (u.userId.trim().toLowerCase() !== currentKey) return u;
              if (!Array.isArray(u.assignedCounterIds) || u.assignedCounterIds.length === 0) {
                return { ...u, assignedCounterIds: [id] };
              }
              return { ...u, assignedCounterIds: [...u.assignedCounterIds, id] };
            })
          : prev.staffUsers;
      return {
        ...prev,
        locations: [
          ...prev.locations,
          {
            id,
            name: cleanName,
            type: 'Counter',
            address: cleanAddress,
            geotag: cleanGeotag,
            createdByManager: loggedInDisplayName,
          },
        ],
        staffUsers: updatedStaff,
        auditLogs: appendAudit(
          prev,
          'Counter Added',
          `Added new counter: ${cleanName}${cleanAddress ? ` (${cleanAddress})` : ''}${
            cleanGeotag ? ` [${cleanGeotag}]` : ''
          } by ${loggedInDisplayName}`
        ),
      };
    });
    return id;
  };

  const updateCounterLocation = (
    id: string,
    name: string,
    address?: string,
    geotag?: string
  ) => {
    if (!name.trim()) return;
    const cleanName = name.trim().toUpperCase();
    const cleanAddress = address?.trim() ? address.trim().toUpperCase() : undefined;
    const cleanGeotag = geotag?.trim() ? geotag.trim() : undefined;
    setState((prev) => ({
      ...prev,
      locations: prev.locations.map((l) =>
        l.id === id
          ? { ...l, name: cleanName, address: cleanAddress, geotag: cleanGeotag }
          : l
      ),
      auditLogs: appendAudit(
        prev,
        'Counter Updated',
        `Updated counter ${cleanName}${cleanAddress ? ` (${cleanAddress})` : ''} by ${loggedInDisplayName}`
      ),
    }));
  };

  const deleteCounterLocation = (id: string) => {
    setState((prev) => {
      const target = prev.locations.find((l) => l.id === id);
      if (!target || target.type !== 'Counter') return prev;
      const remainingCounters = prev.locations.filter((l) => l.type === 'Counter' && l.id !== id);
      const fallbackId = remainingCounters[0]?.id || '';
      return {
        ...prev,
        locations: prev.locations.filter((l) => l.id !== id),
        activeCounterId: prev.activeCounterId === id ? fallbackId : prev.activeCounterId,
        staffUsers: (prev.staffUsers || []).map((u) => ({
          ...u,
          counterId: u.counterId === id ? fallbackId : u.counterId,
          assignedCounterIds: u.assignedCounterIds?.filter((cid) => cid !== id),
        })),
        auditLogs: appendAudit(
          prev,
          'Counter Deleted',
          `Deleted counter ${target.name} by ${loggedInDisplayName}`
        ),
      };
    });
  };

  const addVendor = (name: string, phone: string, category: string) => {
    if (!name.trim()) return;
    const id = `vendor-${Date.now().toString(36)}`;
    setState((prev) => ({
      ...prev,
      vendors: [...prev.vendors, { id, name: name.trim(), phone: phone.trim(), category }],
      auditLogs: appendAudit(prev, 'Vendor Added', `Listed vendor: ${name.trim()}`),
    }));
  };

  const addExpense = (exp: Omit<ExpenseEntry, 'id' | 'timestamp' | 'actorRole'>) => {
    const entry: ExpenseEntry = {
      ...exp,
      id: `exp-${Date.now()}`,
      timestamp: new Date().toISOString(),
      actorRole: state.role,
    };
    setState((prev) => ({
      ...prev,
      expenses: [entry, ...prev.expenses],
      auditLogs: appendAudit(
        prev,
        'Expense Recorded',
        `${entry.title} ₹${entry.amount} (${entry.paidBy}${entry.purchaseBillNo ? `, Bill ${entry.purchaseBillNo}` : ''})`
      ),
    }));
  };

  const editExpense = (
    expenseId: string,
    updates: {
      title: string;
      amount: number;
      paidBy: ExpenseEntry['paidBy'];
      purchaseBillNo?: string;
    }
  ) => {
    if (!updates.title.trim() || !(updates.amount > 0)) return;
    setState((prev) => {
      const target = prev.expenses.find((e) => e.id === expenseId);
      if (!target) return prev;
      const now = new Date().toISOString();
      const editor = loggedInDisplayName || prev.loggedInUser || prev.role;
      return {
        ...prev,
        expenses: prev.expenses.map((e) =>
          e.id === expenseId
            ? {
                ...e,
                title: updates.title.trim(),
                amount: updates.amount,
                paidBy: updates.paidBy,
                purchaseBillNo: updates.purchaseBillNo?.trim() || undefined,
                editedBy: editor,
                editedAt: now,
              }
            : e
        ),
        auditLogs: appendAudit(
          prev,
          'Expense Edited',
          `Edited "${target.title}" ₹${target.amount} → "${updates.title.trim()}" ₹${updates.amount} by ${editor}`
        ),
      };
    });
  };

  const deleteExpense = (expenseId: string) => {
    setState((prev) => {
      const target = prev.expenses.find((e) => e.id === expenseId);
      if (!target) return prev;
      return {
        ...prev,
        expenses: prev.expenses.filter((e) => e.id !== expenseId),
        auditLogs: appendAudit(
          prev,
          'Expense Deleted',
          `Deleted expense "${target.title}" ₹${target.amount} by ${loggedInDisplayName || prev.loggedInUser || prev.role}`
        ),
      };
    });
  };

  const addCounterProperty = (input: {
    itemName: string;
    qty: number;
    locationId: string;
    currentLocation?: string;
    remarks?: string;
    photo?: string;
  }) => {
    if (state.role !== 'Manager' && state.role !== 'Admin') return;
    const cleanName = input.itemName.trim();
    if (!cleanName) return;
    const locId = input.locationId || state.activeCounterId || 'counter-a';
    const defaultLocName =
      state.locations.find((l) => l.id === locId)?.name.split(' (')[0] || locId;
    const entry: CounterProperty = {
      id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      itemName: cleanName,
      qty: Math.max(0, Number(input.qty) || 0),
      locationId: locId,
      currentLocation: input.currentLocation?.trim() || defaultLocName,
      remarks: input.remarks?.trim() || undefined,
      photo: input.photo || undefined,
      updatedAt: new Date().toISOString(),
      updatedBy: state.role,
    };
    setState((prev) => ({
      ...prev,
      counterProperties: [entry, ...(prev.counterProperties || [])],
      auditLogs: appendAudit(
        prev,
        'Counter Property Added',
        `Added ${entry.qty}× "${entry.itemName}" for ${defaultLocName}`
      ),
    }));
  };

  const updateCounterProperty = (
    id: string,
    patch: {
      itemName?: string;
      qty?: number;
      locationId?: string;
      currentLocation?: string;
      conditionStatus?: PropertyConditionStatus;
      remarks?: string;
      photo?: string;
      managerRemarks?: string;
      adminRemarks?: string;
      markChecked?: boolean;
    }
  ) => {
    const isCounter = state.role === 'Counter';
    const isMgr = state.role === 'Manager';
    const isAdm = state.role === 'Admin';
    const isAdminOrManager = isMgr || isAdm;
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      counterProperties: (prev.counterProperties || []).map((p) => {
        if (p.id !== id) return p;
        const needsRepair =
          p.conditionStatus === 'Requires Repair' ||
          /repair/i.test(p.remarks || '');
        return {
          ...p,
          // Only Manager/Admin can change itemName, actual qty, or assigned locationId
          itemName:
            isAdminOrManager && patch.itemName !== undefined
              ? patch.itemName.trim() || p.itemName
              : p.itemName,
          qty:
            isAdminOrManager && patch.qty !== undefined
              ? Math.max(0, Number(patch.qty) || 0)
              : p.qty,
          locationId:
            isAdminOrManager && patch.locationId !== undefined
              ? patch.locationId
              : p.locationId,
          photo:
            isAdminOrManager && patch.photo !== undefined
              ? patch.photo || undefined
              : p.photo,
          // Only Counter Manager performs the daily property check (location, condition, remarks)
          currentLocation:
            isCounter && patch.currentLocation !== undefined
              ? patch.currentLocation.trim() || p.currentLocation
              : p.currentLocation,
          conditionStatus:
            isCounter && patch.conditionStatus !== undefined
              ? patch.conditionStatus
              : p.conditionStatus,
          remarks:
            isCounter && patch.remarks !== undefined
              ? patch.remarks.trim() || undefined
              : p.remarks,
          // Manager / Admin can only respond with their remarks when item requires repair
          managerRemarks:
            isMgr && needsRepair && patch.managerRemarks !== undefined
              ? patch.managerRemarks.trim() || undefined
              : p.managerRemarks,
          adminRemarks:
            isAdm && needsRepair && patch.adminRemarks !== undefined
              ? patch.adminRemarks.trim() || undefined
              : p.adminRemarks,
          lastCheckedAt: isCounter && patch.markChecked ? now : p.lastCheckedAt,
          updatedAt: now,
          updatedBy: prev.role,
        };
      }),
      auditLogs: appendAudit(
        prev,
        isCounter && patch.markChecked ? 'Daily Property Check' : 'Counter Property Updated',
        `Updated property ${id}${patch.conditionStatus ? ` [${patch.conditionStatus}]` : ''}${patch.currentLocation ? ` → ${patch.currentLocation}` : ''}`
      ),
    }));
  };

  const deleteCounterProperty = (id: string) => {
    if (state.role !== 'Manager' && state.role !== 'Admin') return;
    setState((prev) => {
      const target = (prev.counterProperties || []).find((p) => p.id === id);
      return {
        ...prev,
        counterProperties: (prev.counterProperties || []).filter((p) => p.id !== id),
        auditLogs: target
          ? appendAudit(prev, 'Counter Property Removed', `Removed "${target.itemName}"`)
          : prev.auditLogs,
      };
    });
  };

  // Simultaneous charge-off from Source Counter & stock-in to Target Counter
  const approveCounterTransfer = (
    fromLocationId: string,
    toLocationId: string,
    ingredientId: string,
    qty: number
  ) => {
    if (qty <= 0 || fromLocationId === toLocationId) return;
    const now = new Date().toISOString();
    const ref = `TRF-${Date.now().toString().slice(-4)}`;
    const req = new Map<string, number>([[ingredientId, qty]]);
    const ded = deductIngredientsFEFO(state.batches, req, ref, state.role, fromLocationId);
    const outEntries = ded.newLedgerEntries.map((l) => ({
      ...l,
      type: 'transfer_out' as const,
      locationId: fromLocationId,
      note: `Transferred to ${toLocationId}`,
    }));
    const newBatch: StockBatch = {
      id: `b-trf-${Date.now()}`,
      ingredientId,
      locationId: toLocationId,
      batchNo: ref,
      expiryDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
      qtyInitial: qty,
      qtyRemaining: qty,
      receivedAt: now,
    };
    const inEntry: LedgerEntry = {
      id: `led-tin-${Date.now()}`,
      timestamp: now,
      type: 'transfer_in',
      ingredientId,
      locationId: toLocationId,
      batchId: newBatch.id,
      batchNo: ref,
      qtyDelta: qty,
      reference: ref,
      note: `Received from ${fromLocationId}`,
      actorRole: state.role,
    };
    setState((prev) => ({
      ...prev,
      batches: [...ded.updatedBatches, newBatch],
      ledger: [inEntry, ...outEntries, ...prev.ledger],
      auditLogs: appendAudit(
        prev,
        'Counter Stock Transfer',
        `${ref}: ${qty} units charged off ${fromLocationId} & stocked in ${toLocationId}`
      ),
    }));
  };

  const requestInterTransfer = (
    fromLocationId: string,
    toLocationId: string,
    lines: { ingredientId: string; ingredientName: string; unit: Ingredient['unit']; qty: number }[]
  ) => {
    const clean = lines.filter((l) => l.qty > 0);
    if (clean.length === 0 || fromLocationId === toLocationId) return;
    setState((prev) => {
      const list = prev.interTransfers || [];
      const transferNo = `TRF-${101 + list.length}`;
      const isMgr = prev.role === 'Manager' || prev.role === 'Admin';
      const entry: InterTransferRequest = {
        id: `trf-${Date.now()}`,
        transferNo,
        fromLocationId,
        toLocationId,
        createdAt: new Date().toISOString(),
        requestedBy: prev.role,
        status: isMgr ? 'Counter Accepted' : 'Pending Counter',
        lines: clean,
      };
      return {
        ...prev,
        interTransfers: [entry, ...list],
        auditLogs: appendAudit(
          prev,
          'Inter-Transfer Requested',
          `${transferNo}: ${fromLocationId} → ${toLocationId} (${clean.length} items)`
        ),
      };
    });
  };

  const acceptInterTransfer = (transferId: string) => {
    setState((prev) => {
      const list = prev.interTransfers || [];
      const target = list.find((t) => t.id === transferId);
      if (!target || target.status !== 'Pending Counter') return prev;
      return {
        ...prev,
        interTransfers: list.map((t) =>
          t.id === transferId
            ? { ...t, status: 'Counter Accepted', acceptedAt: new Date().toISOString() }
            : t
        ),
        auditLogs: appendAudit(
          prev,
          'Inter-Transfer Accepted by Counter',
          `${target.transferNo} accepted by ${target.fromLocationId} (awaiting Manager approval)`
        ),
      };
    });
  };

  const approveInterTransfer = (transferId: string) => {
    if (state.role !== 'Manager' && state.role !== 'Admin') return;
    setState((prev) => {
      const list = prev.interTransfers || [];
      const target = list.find((t) => t.id === transferId);
      if (!target || target.status !== 'Counter Accepted') return prev;
      return {
        ...prev,
        interTransfers: list.map((t) =>
          t.id === transferId
            ? { ...t, status: 'Manager Approved', approvedAt: new Date().toISOString() }
            : t
        ),
        auditLogs: appendAudit(
          prev,
          'Inter-Transfer Approved',
          `${target.transferNo} approved by ${prev.role} — ready for ${target.fromLocationId} dispatch`
        ),
      };
    });
  };

  const dispatchInterTransfer = (transferId: string) => {
    setState((prev) => {
      const list = prev.interTransfers || [];
      const target = list.find((t) => t.id === transferId);
      if (!target || target.status !== 'Manager Approved') return prev;
      const now = new Date().toISOString();
      const req = new Map<string, number>();
      for (const l of target.lines) {
        if (l.qty > 0) req.set(l.ingredientId, (req.get(l.ingredientId) ?? 0) + l.qty);
      }
      const ded = deductIngredientsFEFO(
        prev.batches,
        req,
        target.transferNo,
        prev.role,
        target.fromLocationId
      );
      const outLedger = ded.newLedgerEntries.map((l) => ({
        ...l,
        type: 'transfer_out' as const,
        locationId: target.fromLocationId,
        note: `Dispatched inter-transfer to ${target.toLocationId}`,
      }));
      return {
        ...prev,
        batches: ded.updatedBatches,
        ledger: [...outLedger, ...prev.ledger],
        interTransfers: list.map((t) =>
          t.id === transferId
            ? { ...t, status: 'Dispatched', dispatchedAt: now }
            : t
        ),
        auditLogs: appendAudit(
          prev,
          'Inter-Transfer Dispatched',
          `${target.transferNo} dispatched from ${target.fromLocationId} → ${target.toLocationId}`
        ),
      };
    });
  };

  const receiveInterTransfer = (
    transferId: string,
    receivedQtys?: Record<string, number>
  ) => {
    lastLocalMutationAt.current = Date.now();
    setState((prev) => {
      const list = prev.interTransfers || [];
      const target = list.find((t) => t.id === transferId);
      if (!target || target.status !== 'Dispatched') return prev;
      const now = new Date().toISOString();
      const newBatches: StockBatch[] = [];
      const inLedger: LedgerEntry[] = [];
      for (const l of target.lines) {
        const recQty =
          receivedQtys && receivedQtys[l.ingredientId] !== undefined
            ? Math.max(0, receivedQtys[l.ingredientId])
            : l.qty;
        if (recQty <= 0) continue;
        const bId = `b-trf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        newBatches.push({
          id: bId,
          ingredientId: l.ingredientId,
          locationId: target.toLocationId,
          batchNo: target.transferNo,
          expiryDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
          qtyInitial: recQty,
          qtyRemaining: recQty,
          receivedAt: now,
        });
        inLedger.push({
          id: `led-trfin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: now,
          type: 'transfer_in',
          ingredientId: l.ingredientId,
          locationId: target.toLocationId,
          batchId: bId,
          batchNo: target.transferNo,
          qtyDelta: recQty,
          reference: target.transferNo,
          note:
            recQty !== l.qty
              ? `Received ${recQty} (dispatched ${l.qty}) from ${target.fromLocationId}`
              : `Received inter-transfer from ${target.fromLocationId}`,
          actorRole: prev.role,
        });
      }
      return {
        ...prev,
        batches: [...newBatches, ...prev.batches],
        ledger: [...inLedger, ...prev.ledger],
        interTransfers: list.map((t) =>
          t.id === transferId
            ? { ...t, status: 'Received', receivedAt: now }
            : t
        ),
        auditLogs: appendAudit(
          prev,
          'Inter-Transfer Received',
          `${target.transferNo} received at ${target.toLocationId} (+stock added)`
        ),
      };
    });
  };

  const rejectInterTransfer = (transferId: string, reason?: string) => {
    setState((prev) => {
      const list = prev.interTransfers || [];
      const target = list.find((t) => t.id === transferId);
      if (!target) return prev;
      return {
        ...prev,
        interTransfers: list.map((t) =>
          t.id === transferId
            ? { ...t, status: 'Rejected', rejectReason: reason || 'Rejected' }
            : t
        ),
        auditLogs: appendAudit(
          prev,
          'Inter-Transfer Rejected',
          `${target.transferNo} rejected by ${prev.role}${reason ? `: ${reason}` : ''}`
        ),
      };
    });
  };

  const closeShift = (countedCash: number, handedOverBy?: string) => {
    setState((prev) => {
      const explicitOut = handedOverBy?.trim() || undefined;
      const outName = explicitOut || prev.shift.openedBy || loggedInDisplayName;
      return {
        ...prev,
        shift: {
          ...prev.shift,
          isOpen: false,
          closedAt: new Date().toISOString(),
          closedBy: outName,
          handedOverBy: explicitOut,
          countedCash,
        },
        auditLogs: appendAudit(
          prev,
          'Shift Closed',
          `Counted cash ₹${countedCash} recorded at shift close (Closed by ${outName})`
        ),
      };
    });
  };

  const reopenShift = (
    openingCash: number,
    handedOverBy?: string,
    takenOverBy?: string
  ) => {
    lastLocalMutationAt.current = Date.now();
    setState((prev) => {
      const inName = takenOverBy?.trim() || loggedInDisplayName;
      const outName = handedOverBy?.trim() || undefined;
      return {
        ...prev,
        shift: {
          isOpen: true,
          openedAt: new Date().toISOString(),
          openedBy: inName,
          handedOverBy: outName,
          takenOverBy: outName ? inName : undefined,
          openingCash,
          deposits: prev.shift.deposits || [],
        },
        auditLogs: appendAudit(
          prev,
          'Shift Opened',
          `New shift opened with float ₹${openingCash} (${
            outName ? `Taken over by ${inName}, Handed over by ${outName}` : `Started by ${inName}`
          })`
        ),
      };
    });
  };

  const addCashDeposit = (deposit: {
    to: 'Manager' | 'Bank';
    amount: number;
    note?: string;
    source?: 'Counter' | 'Manager';
    type?: 'Deposit' | 'Received';
  }) => {
    if (!(deposit.amount > 0)) return;
    const source = deposit.source || 'Counter';
    const txType = deposit.type || 'Deposit';
    setState((prev) => {
      const entry: CashDeposit = {
        id: `dep-${Date.now()}`,
        timestamp: new Date().toISOString(),
        type: txType,
        to: deposit.to,
        source,
        amount: deposit.amount,
        note: deposit.note?.trim() || undefined,
        counterId: source === 'Manager' ? undefined : prev.activeCounterId,
        actorRole: prev.role,
        status:
          txType === 'Received'
            ? 'Approved'
            : deposit.to === 'Manager'
              ? 'Pending'
              : 'Approved',
      };
      const prevDeposits = prev.shift.deposits || [];
      return {
        ...prev,
        shift: {
          ...prev.shift,
          deposits: [entry, ...prevDeposits],
        },
        auditLogs: appendAudit(
          prev,
          txType === 'Received'
            ? `Cash Received from ${deposit.to}`
            : `Cash Deposit to ${deposit.to}`,
          txType === 'Received'
            ? `₹${deposit.amount} received from ${deposit.to}${entry.note ? ` (${entry.note})` : ''}`
            : `₹${deposit.amount} deposited to ${deposit.to} (${source})${entry.note ? ` (${entry.note})` : ''}`
        ),
      };
    });
  };

  const approveCashDeposit = (depositId: string, receivedAmount?: number) => {
    setState((prev) => {
      if (prev.role !== 'Manager') return prev;
      const target = (prev.shift.deposits || []).find((d) => d.id === depositId);
      if (!target || target.status === 'Approved') return prev;
      const now = new Date().toISOString();
      const finalAmt =
        receivedAmount !== undefined && receivedAmount > 0
          ? receivedAmount
          : target.amount;
      const wasEdited = Math.abs(finalAmt - target.amount) > 0.009;
      const editor = loggedInDisplayName || prev.loggedInUser || prev.role;
      return {
        ...prev,
        shift: {
          ...prev.shift,
          deposits: (prev.shift.deposits || []).map((d) =>
            d.id === depositId
              ? {
                  ...d,
                  originalAmount: wasEdited
                    ? d.originalAmount ?? d.amount
                    : d.originalAmount,
                  amount: finalAmt,
                  editedBy: wasEdited ? editor : d.editedBy,
                  editedAt: wasEdited ? now : d.editedAt,
                  status: 'Approved' as const,
                  approvedAt: now,
                  approvedBy: prev.role,
                }
              : d
          ),
        },
        auditLogs: appendAudit(
          prev,
          'Cash Deposit Approved',
          wasEdited
            ? `Approved ₹${finalAmt} (sent ₹${target.amount}) deposit to ${target.to} by ${editor}${target.note ? ` (${target.note})` : ''}`
            : `Approved ₹${finalAmt} deposit to ${target.to}${target.note ? ` (${target.note})` : ''}`
        ),
      };
    });
  };

  const rejectCashDeposit = (depositId: string, reason?: string) => {
    setState((prev) => {
      if (prev.role !== 'Manager') return prev;
      const target = (prev.shift.deposits || []).find((d) => d.id === depositId);
      if (!target || target.status !== 'Pending') return prev;
      const now = new Date().toISOString();
      const editor = loggedInDisplayName || prev.loggedInUser || prev.role;
      return {
        ...prev,
        shift: {
          ...prev.shift,
          deposits: (prev.shift.deposits || []).map((d) =>
            d.id === depositId
              ? {
                  ...d,
                  status: 'Rejected' as const,
                  rejectedAt: now,
                  rejectedBy: prev.role,
                  rejectReason: reason?.trim() || undefined,
                }
              : d
          ),
        },
        auditLogs: appendAudit(
          prev,
          'Cash Deposit Rejected',
          `Rejected ₹${target.amount} deposit to ${target.to} by ${editor}${reason?.trim() ? ` (${reason.trim()})` : ''}`
        ),
      };
    });
  };

  const editCashDeposit = (
    depositId: string,
    updates: { amount: number; to: 'Manager' | 'Bank'; note?: string }
  ) => {
    if (!(updates.amount > 0)) return;
    setState((prev) => {
      const target = (prev.shift.deposits || []).find((d) => d.id === depositId);
      if (!target) return prev;
      const now = new Date().toISOString();
      const editor = loggedInDisplayName || prev.loggedInUser || prev.role;
      return {
        ...prev,
        shift: {
          ...prev.shift,
          deposits: (prev.shift.deposits || []).map((d) =>
            d.id === depositId
              ? {
                  ...d,
                  amount: updates.amount,
                  to: updates.to,
                  note: updates.note?.trim() || undefined,
                  editedBy: editor,
                  editedAt: now,
                }
              : d
          ),
        },
        auditLogs: appendAudit(
          prev,
          'Cash Entry Edited',
          `Edited ₹${target.amount} → ₹${updates.amount} (${updates.to}) by ${editor}`
        ),
      };
    });
  };

  const deleteCashDeposit = (depositId: string) => {
    setState((prev) => {
      const target = (prev.shift.deposits || []).find((d) => d.id === depositId);
      if (!target) return prev;
      return {
        ...prev,
        shift: {
          ...prev.shift,
          deposits: (prev.shift.deposits || []).filter((d) => d.id !== depositId),
        },
        auditLogs: appendAudit(
          prev,
          'Cash Entry Deleted',
          `Deleted ${target.type === 'Received' ? 'Cash Recd' : 'Cash Deposit'} ₹${target.amount} (${target.to}) by ${loggedInDisplayName || prev.loggedInUser || prev.role}`
        ),
      };
    });
  };

  const updateAppSettings = (
    settings: AppSettings
  ): { ok: boolean; blockedFields?: string[] } => {
    const protectedKeys = [
      'upiId',
      'payeeName',
      'cartName',
      'address',
      'gstin',
      'fssai',
    ] as const;
    const prevSettings = state.appSettings;
    const blockedFields =
      state.role !== 'Admin'
        ? protectedKeys.filter(
            (k) => String(settings[k] ?? '').trim() !== String(prevSettings[k] ?? '').trim()
          )
        : [];

    if (blockedFields.length > 0) {
      setState((prev) => ({
        ...prev,
        auditLogs: appendAudit(
          prev,
          'Unauthorised Settings Attempt',
          `${loggedInDisplayName} (${prev.role}) attempted to modify protected ${blockedFields.join(', ')} — blocked & reverted`
        ),
      }));
      return { ok: false, blockedFields };
    }

    setState((prev) => ({
      ...prev,
      appSettings: settings,
      auditLogs: appendAudit(
        prev,
        'App Settings Updated',
        `Updated UPI ID (${settings.upiId}) & store details`
      ),
    }));
    return { ok: true };
  };

  const updateStaffUsers = async (
    users: StaffUser[]
  ): Promise<{ ok: boolean; error?: string }> => {
    const normalized = users.map((u) => ({
      ...u,
      userId: u.userId.trim().toUpperCase(),
      displayName: (u.displayName.trim() || u.userId.trim()).toUpperCase(),
      phone: u.phone ? u.phone.replace(/\D/g, '').slice(0, 12) : undefined,
      shiftName: u.shiftName ? u.shiftName.trim().toUpperCase() : undefined,
      managerId: u.managerId ? u.managerId.trim().toUpperCase() : undefined,
      assignedCounterIds:
        u.role === 'Manager' && Array.isArray(u.assignedCounterIds) && u.assignedCounterIds.length > 0
          ? u.assignedCounterIds
          : undefined,
    }));
    try {
      const res = await apiFetch('/api/staff', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ users: normalized }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) return { ok: false, error: data.error || 'Could not save users.' };
      lastLocalMutationAt.current = Date.now();
      setState((prev) => ({
        ...prev,
        staffUsers: sanitizeStaffProfiles(data.users),
        auditLogs: appendAudit(
          prev,
          'Staff Users Updated',
          `Updated ${normalized.length} staff login account(s)`
        ),
      }));
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel('fow_pos_sync');
        ch.postMessage({ type: 'staff_updated' });
        ch.close();
      }
      return { ok: true };
    } catch {
      return { ok: false, error: 'Cannot reach the server.' };
    }
  };

  const exportBackupJson = (): string => {
    const payload = {
      app: 'Food on Wheels POS',
      version: 1,
      reason: 'manual-export',
      exportedAt: new Date().toISOString(),
      state: {
        ...state,
        isAuthenticated: false,
        loggedInUser: '',
      },
    };
    return JSON.stringify(payload, null, 2);
  };

  const importBackupJson = async (
    rawJson: string
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const parsed = JSON.parse(rawJson);
      const incoming = parsed?.state || parsed;
      if (
        !incoming ||
        !Array.isArray(incoming.ingredients) ||
        !Array.isArray(incoming.menuItems)
      ) {
        return { ok: false, error: 'Invalid backup file: missing ingredients or menuItems.' };
      }
      const res = await apiFetch('/api/backups/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: incoming }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        return { ok: false, error: errData.error || 'Server restore failed.' };
      }
      const data = await res.json();
      const restored = data?.state || incoming;
      skipNextSync.current = true;
      setState((prev) => ({
        ...prev,
        ...restored,
        isAuthenticated: prev.isAuthenticated,
        loggedInUser: prev.loggedInUser,
        role: prev.role,
        activeCounterId: prev.activeCounterId,
      }));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  };

  const clearPastBilling = async (): Promise<{ ok: boolean; error?: string }> => {
    if (state.role !== 'Admin') {
      return { ok: false, error: 'Only Admin can clear past billing.' };
    }
    try {
      const res = await apiFetch('/api/clear-past-billing', { method: 'POST' });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        return { ok: false, error: errData.error || 'Server failed to clear billing.' };
      }
      clearCart();
      setActiveOnlineOrderId(null);
      skipNextSync.current = true;
      setState((prev) => ({
        ...prev,
        bills: [],
        onlineOrders: [],
        heldBills: [],
        expenses: [],
        shift: {
          ...prev.shift,
          deposits: [],
        },
        auditLogs: appendAudit(
          prev,
          'Past Billing Cleared',
          'All past trial bills, online orders, held bills, expenses & bank/cash deposits cleared for fresh launch billing (stock, recipes & menu preserved)',
          'Admin'
        ),
      }));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  };

  const resetDemoData = () => {
    localStorage.removeItem(STORAGE_KEY);
    clearCart();
    apiFetch('/api/reset', { method: 'POST' })
      .then((r) => r.json())
      .then((data) => {
        if (data?.state) {
          skipNextSync.current = true;
          setState((prev) => ({ ...prev, ...data.state }));
        }
      })
      .catch(() => {
        setState(loadInitialState());
      });
  };

  const verifyManagerPin = async (pin: string): Promise<boolean> => {
    try {
      const res = await apiFetch('/api/verify-manager-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      if (!res.ok) return false;
      const data = await res.json().catch(() => ({}));
      return Boolean(data.ok);
    } catch {
      return false;
    }
  };

  const placeOnlineOrder = (input: {
    source: OnlineSource;
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    deliveryAddress: string;
    geotagUrl?: string;
    paidSignal?: string;
    counterId?: string;
    items: { menuItemId: string; qty: number }[];
  }): OnlineOrder => {
    const prefix =
      input.source === 'Website'
        ? 'WEB'
        : input.source === 'Swiggy'
        ? 'SWG'
        : 'ZMT';
    const orderNo = `${prefix}-${401 + state.onlineOrders.length}`;

    let subtotal = 0;
    let totalGst = 0;
    const orderItems = input.items
      .filter((i) => i.qty > 0)
      .map((i) => {
        const menu = state.menuItems.find((m) => m.id === i.menuItemId)!;
        const line = menu.price * i.qty;
        subtotal += line;
        totalGst += (line * menu.gstRate) / 100;
        return {
          menuItemId: menu.id,
          name: menu.name,
          qty: i.qty,
          price: menu.price,
        };
      });

    const totalAmount = Number((subtotal + totalGst).toFixed(2));
    const paidSignal =
      input.paidSignal ||
      (input.source === 'Website'
        ? 'Razorpay Webhook Paid'
        : `Prepaid (${input.source})`);

    const created: OnlineOrder = {
      id: `onl-${Date.now()}`,
      orderNo,
      counterId: input.counterId || state.activeCounterId,
      source: input.source,
      createdAt: new Date().toISOString(),
      customerName: input.customerName.trim() || 'Guest',
      customerPhone: input.customerPhone.replace(/\D/g, ''),
      customerEmail: input.customerEmail?.trim() || undefined,
      deliveryAddress: input.deliveryAddress.trim() || 'Self-Pickup / Local',
      geotagUrl: input.geotagUrl,
      items: orderItems,
      totalAmount,
      paidSignal,
      status: 'New',
    };

    setState((prev) => ({
      ...prev,
      onlineOrders: [created, ...prev.onlineOrders],
      auditLogs: appendAudit(
        prev,
        'Online Order Received',
        `${orderNo} from ${input.source} (₹${totalAmount} — ${paidSignal})`
      ),
    }));
    apiFetch('/api/online-orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(created),
    }).catch(() => {});
    return created;
  };

  const updateIngredient = (
    ingredientId: string,
    updates: Partial<Omit<Ingredient, 'id'>>
  ) => {
    lastLocalMutationAt.current = Date.now();
    setState((prev) => {
      const target = prev.ingredients.find((i) => i.id === ingredientId);
      return {
        ...prev,
        ingredients: prev.ingredients.map((ing) =>
          ing.id === ingredientId ? { ...ing, ...updates } : ing
        ),
        auditLogs: target
          ? appendAudit(
              prev,
              'Ingredient Updated',
              `Updated ingredient ${updates.name || target.name}`
            )
          : prev.auditLogs,
      };
    });
  };

  const deleteIngredient = (ingredientId: string) => {
    lastLocalMutationAt.current = Date.now();
    setState((prev) => {
      const target = prev.ingredients.find((i) => i.id === ingredientId);
      if (!target) return prev;
      return {
        ...prev,
        ingredients: prev.ingredients.filter((i) => i.id !== ingredientId),
        menuItems: prev.menuItems.map((m) => ({
          ...m,
          recipe: m.recipe.filter((r) => r.ingredientId !== ingredientId),
        })),
        auditLogs: appendAudit(
          prev,
          'Ingredient Deleted',
          `Deleted ingredient ${target.name} (${target.unit})`
        ),
      };
    });
  };

  const confirmOnlineOrderPayment = (
    orderId: string,
    method: 'Cash' | 'UPI' = 'Cash'
  ) => {
    lastLocalMutationAt.current = Date.now();
    const paidSignal = `Paid at Counter (${method})`;
    setState((prev) => {
      const target = prev.onlineOrders.find((o) => o.id === orderId);
      return {
        ...prev,
        onlineOrders: prev.onlineOrders.map((o) =>
          o.id === orderId ? { ...o, paidSignal } : o
        ),
        auditLogs: target
          ? appendAudit(
              prev,
              'Online Payment Confirmed',
              `${target.orderNo} payment confirmed via ${method}`
            )
          : prev.auditLogs,
      };
    });
    apiFetch(`/api/online-orders/${encodeURIComponent(orderId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paidSignal }),
    }).catch(() => {});
  };

  const loadOnlineOrderToBilling = (orderId: string) => {
    const order = state.onlineOrders.find((o) => o.id === orderId);
    if (!order) return;
    const mappedCart: CartItem[] = order.items.map((oi, idx) => ({
      lineId: `onl-line-${Date.now()}-${idx}`,
      menuItemId: oi.menuItemId,
      qty: oi.qty,
      modifierIds: [],
    }));
    setCart(mappedCart);
    setDiscountPct(0);
    setRedeemPoints(0);
    setCustomerName(order.customerName === 'Guest' ? '' : order.customerName);
    setCustomerPhone(order.customerPhone || '');
    setActiveOnlineOrderId(order.id);
  };

  const acceptOnlineOrder = (orderId: string) => {
    const order = state.onlineOrders.find((o) => o.id === orderId);
    if (!order || order.status !== 'New') return;

    lastLocalMutationAt.current = Date.now();
    const isUnpaid = /pending|unpaid|pay at counter/i.test(order.paidSignal || '');
    if (isUnpaid) {
      setState((prev) => ({
        ...prev,
        onlineOrders: prev.onlineOrders.map((o) =>
          o.id === orderId ? { ...o, status: 'Accepted' } : o
        ),
        auditLogs: appendAudit(
          prev,
          'Online Order Accepted',
          `${order.orderNo} (${order.source}) moved to Preparing (awaiting billing)`
        ),
      }));
      apiFetch(`/api/online-orders/${encodeURIComponent(orderId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Accepted' }),
      }).catch(() => {});
      return;
    }

    const billNo = `INV-${1001 + state.bills.length}`;
    let subtotal = 0;
    let totalGst = 0;
    const billItems = order.items.map((oi) => {
      const menu = state.menuItems.find((m) => m.id === oi.menuItemId);
      const gstRate = menu?.gstRate ?? 5;
      const lineTotal = oi.price * oi.qty;
      subtotal += lineTotal;
      totalGst += (lineTotal * gstRate) / 100;
      return {
        menuItemId: oi.menuItemId,
        name: oi.name,
        qty: oi.qty,
        unitPrice: oi.price,
        modifiers: [],
        gstRate,
        hsnCode: menu?.hsnCode ?? '21069099',
        lineTotal,
      };
    });

    const cgstAmount = Number((totalGst / 2).toFixed(2));
    const sgstAmount = Number((totalGst / 2).toFixed(2));
    const grandTotal = Math.round(subtotal + cgstAmount + sgstAmount);

    const cleanOrderPhone = (order.customerPhone || '').replace(/\D/g, '');
    const isGuestOrder =
      cleanOrderPhone.length < 10 ||
      cleanOrderPhone === '9800000000' ||
      /^(guest|online customer)$/i.test((order.customerName || '').trim());

    const bill: Bill = {
      id: `bill-${Date.now()}`,
      billNo,
      counterId: state.activeCounterId,
      createdAt: new Date().toISOString(),
      cashierRole: state.role,
      cashierName: loggedInDisplayName,
      items: billItems,
      subtotal: Number(subtotal.toFixed(2)),
      discountPct: 0,
      discountAmount: 0,
      cgstAmount,
      sgstAmount,
      grandTotal,
      payments: [{ mode: order.source, amount: grandTotal, reference: order.orderNo }],
      customerName: isGuestOrder ? 'Guest' : order.customerName,
      customerPhone: isGuestOrder ? undefined : order.customerPhone,
      pointsEarned: isGuestOrder ? 0 : Math.floor(grandTotal / 100),
      status: 'Paid',
      synced: true,
    };

    const requirements =
      state.appSettings?.inventoryMode === 'direct_menu'
        ? (() => {
            const m = new Map<string, number>();
            for (const i of order.items) {
              const id = getDirectMenuIngredientId(i.menuItemId);
              m.set(id, (m.get(id) ?? 0) + i.qty);
            }
            return m;
          })()
        : expandCartToRecipeTotals(
            order.items.map((i) => ({
              menuItemId: i.menuItemId,
              qty: i.qty,
              modifierIds: [],
            })),
            state.menuItems,
            state.modifiers
          );
    const dedResult = deductIngredientsFEFO(
      state.batches,
      requirements,
      billNo,
      state.role
    );

    lastLocalMutationAt.current = Date.now();
    setState((prev) => ({
      ...prev,
      onlineOrders: prev.onlineOrders.map((o) =>
        o.id === orderId ? { ...o, status: 'Accepted', billNo } : o
      ),
      bills: [bill, ...prev.bills],
      batches: dedResult.updatedBatches,
      ledger: [...dedResult.newLedgerEntries, ...prev.ledger],
      auditLogs: appendAudit(
        prev,
        'Online Order Accepted',
        `${order.orderNo} (${order.source}) accepted → ${billNo} & recipe stock deducted`
      ),
    }));
    apiFetch('/api/bills', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bill),
    }).catch(() => {});
    apiFetch(`/api/online-orders/${encodeURIComponent(orderId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Accepted', billNo }),
    }).catch(() => {});
  };

  const advanceOnlineOrder = (
    orderId: string,
    nextStatus: OnlineOrderStatus
  ) => {
    lastLocalMutationAt.current = Date.now();
    const servedAt = nextStatus === 'Delivered' ? new Date().toISOString() : undefined;
    setState((prev) => {
      const target = prev.onlineOrders.find((o) => o.id === orderId);
      const linkedBillNo = target?.billNo;
      return {
        ...prev,
        onlineOrders: prev.onlineOrders.map((o) =>
          o.id === orderId
            ? { ...o, status: nextStatus, ...(servedAt ? { servedAt } : {}) }
            : o
        ),
        // Also mark the linked POS Bill as Served in Orders so staff don't have to mark it twice
        bills:
          nextStatus === 'Delivered' && linkedBillNo
            ? prev.bills.map((b) =>
                b.billNo === linkedBillNo
                  ? { ...b, fulfillmentStatus: 'Served', servedAt }
                  : b
              )
            : prev.bills,
      };
    });
    apiFetch(`/api/online-orders/${encodeURIComponent(orderId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus, ...(servedAt ? { servedAt } : {}) }),
    }).catch(() => {});
  };

  const rejectOnlineOrder = (orderId: string) => {
    lastLocalMutationAt.current = Date.now();
    setState((prev) => {
      const target = prev.onlineOrders.find((o) => o.id === orderId);
      return {
        ...prev,
        onlineOrders: prev.onlineOrders.map((o) =>
          o.id === orderId ? { ...o, status: 'Rejected' } : o
        ),
        auditLogs: target
          ? appendAudit(prev, 'Online Order Rejected', `${target.orderNo} rejected`)
          : prev.auditLogs,
      };
    });
    apiFetch(`/api/online-orders/${encodeURIComponent(orderId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Rejected' }),
    }).catch(() => {});
  };

  const toggleBroadcastMember = (phone: string) => {
    setState((prev) => ({
      ...prev,
      customers: prev.customers.map((c) =>
        c.phone === phone ? { ...c, inBroadcastGroup: !c.inBroadcastGroup } : c
      ),
    }));
  };

  const addCustomer = (
    name: string,
    phone: string,
    inBroadcastGroup: boolean,
    email?: string,
    address?: string
  ) => {
    const clean = phone.replace(/\D/g, '');
    if (clean.length < 10) return;
    setState((prev) => {
      const existing = prev.customers.find((c) => c.phone === clean);
      if (existing) {
        return {
          ...prev,
          customers: prev.customers.map((c) =>
            c.phone === clean
              ? {
                  ...c,
                  name: name.trim() || c.name,
                  email: email?.trim() || c.email,
                  address: address?.trim() || c.address,
                  inBroadcastGroup,
                }
              : c
          ),
        };
      }
      return {
        ...prev,
        customers: [
          {
            phone: clean,
            name: name.trim() || 'Guest Customer',
            email: email?.trim() || undefined,
            address: address?.trim() || undefined,
            points: 0,
            visitCount: 0,
            totalSpent: 0,
            lastVisitAt: new Date().toISOString(),
            inBroadcastGroup,
          },
          ...prev.customers,
        ],
      };
    });
  };

  return (
    <PosContext.Provider
      value={{
        ...state,
        dbConnected,
        loggedInDisplayName,
        loggedInStaffUser,
        allowedCounterIds,
        shiftCheckPending,
        dismissShiftCheckOnLogin,
        cart,
        discountPct,
        customerName,
        customerPhone,
        redeemPoints,
        loginStaff,
    authReady,
    weakPin,
    mustChangePin,
    changeOwnPin,
    dismissWeakPinWarning,
        logoutStaff,
        setRole,
        exportBackupJson,
        importBackupJson,
        clearPastBilling,
        setIsOffline,
        syncOfflineBills,
        addToCart,
        updateCartQty,
        toggleCartModifier,
        updateCartNote,
        removeCartLine,
        clearCart,
        setDiscountPct,
        setCustomerName,
        setCustomerPhone,
        setRedeemPoints,
        toggleBroadcastMember,
        addCustomer,
        placeOnlineOrder,
        activeOnlineOrderId,
        setActiveOnlineOrderId,
        loadOnlineOrderToBilling,
        confirmOnlineOrderPayment,
        acceptOnlineOrder,
        advanceOnlineOrder,
        rejectOnlineOrder,
        holdCurrentBill,
        recallHeldBill,
        deleteHeldBill,
        confirmBill,
        advanceCounterOrderStatus,
        voidBill,
        deleteBill,
        proposeOrAddMenuItem,
        approveMenuItem,
        toggleMenuItemActive,
        updateMenuRecipe,
        deleteMenuItem,
        addIngredient,
        updateIngredient,
        deleteIngredient,
        createDemand,
        submitDemand,
        updateDraftDemand,
        deleteDemand,
        approveDemand,
        rejectDemand,
        dispatchDemand,
        receiveDemand,
        closeDemand,
        setActiveCounterId,
        addCounterLocation,
        updateCounterLocation,
        deleteCounterLocation,
        addVendor,
        addExpense,
        editExpense,
        deleteExpense,
        addCounterProperty,
        updateCounterProperty,
        deleteCounterProperty,
        approveCounterTransfer,
        requestInterTransfer,
        acceptInterTransfer,
        approveInterTransfer,
        dispatchInterTransfer,
        receiveInterTransfer,
        rejectInterTransfer,
        receiveStockBatch,
        logWastage,
        moveExpiredBatchToWastage,
        setPhysicalCount,
        setPhysicalCountCheck,
        closeShift,
        reopenShift,
        addCashDeposit,
        approveCashDeposit,
        rejectCashDeposit,
        editCashDeposit,
        deleteCashDeposit,
        updateAppSettings,
        updateStaffUsers,
        resetDemoData,
        verifyManagerPin,
      }}
    >
      {children}
    </PosContext.Provider>
  );
};

export function usePos(): PosContextValue {
  const ctx = useContext(PosContext);
  if (!ctx) throw new Error('usePos must be used within PosProvider');
  return ctx;
}
