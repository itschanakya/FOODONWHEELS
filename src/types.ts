export type Role = 'Counter' | 'Manager' | 'Admin';

export interface StaffUser {
  userId: string;
  /** Write-only: set to change a PIN. The server never sends PINs back. */
  password?: string;
  weakPin?: boolean;
  role: Role;
  displayName: string;
  phone?: string;
  counterId?: string;
  assignedCounterIds?: string[];
  shiftName?: string;
  managerId?: string;
}

export type ScreenTab = 'billing' | 'orders' | 'online' | 'bills' | 'demand' | 'stock' | 'reports' | 'recipes' | 'customers' | 'accounts' | 'settings';

export type Unit = 'pcs' | 'g' | 'ml';

export type PaymentMode = 'Cash' | 'UPI' | 'Card' | 'Swiggy' | 'Zomato' | 'Website' | 'NCV';

export type NcvReason =
  | 'Staff Meal'
  | 'Complimentary / VIP'
  | 'Promo / Tasting'
  | 'Replacement'
  | 'Owner / Management'
  | 'Other';

export interface PaymentSplit {
  mode: PaymentMode;
  amount: number;
  reference?: string;
}

export interface Ingredient {
  id: string;
  name: string;
  unit: Unit;
  reorderLevel: number;
  costPerUnit: number; // INR per base unit
  category: 'Frozen' | 'Bakery' | 'Dairy' | 'Sauces' | 'Veggies' | 'Groceries' | 'Beverages' | 'Packaging';
}

export interface StockBatch {
  id: string;
  ingredientId: string;
  locationId: string; // e.g. 'counter-a', 'counter-b', 'main-store'
  batchNo: string;
  expiryDate: string; // YYYY-MM-DD
  qtyInitial: number;
  qtyRemaining: number;
  receivedAt: string;
}

export type LedgerType =
  | 'opening'
  | 'received'
  | 'sold'
  | 'wastage'
  | 'void_reversal'
  | 'transfer_out'
  | 'transfer_in';

export interface LedgerEntry {
  id: string;
  timestamp: string;
  type: LedgerType;
  ingredientId: string;
  locationId?: string;
  batchId?: string;
  batchNo?: string;
  qtyDelta: number; // positive for opening/received/reversal, negative for sold/wastage
  reference: string; // e.g., Bill #INV-1001 or Wastage #W-01
  note?: string;
  actorRole: Role;
}

export interface RecipeLine {
  ingredientId: string;
  qty: number; // in ingredient's base unit
}

export interface ModifierOption {
  id: string;
  name: string;
  price: number;
  recipe: RecipeLine[];
}

export type ApprovalStatus = 'Live' | 'Pending approval';

export interface MenuItem {
  id: string;
  name: string;
  category: 'Burgers' | 'Fries & Sides' | 'Wraps' | 'Paninis' | 'Sandwiches' | 'Momos' | 'Biryani' | 'Beverages' | 'Combos';
  price: number;
  gstRate: number; // e.g. 5 for 5% GST (2.5% CGST + 2.5% SGST)
  hsnCode: string;
  status: ApprovalStatus;
  proposedBy?: Role;
  recipe: RecipeLine[];
  availableModifiers: string[]; // modifier IDs
  isVeg: boolean;
  foodType?: 'veg' | 'nonveg' | 'none';
  image?: string;
  tag?: "Today's Special" | 'Offer';
  offerText?: string;
  discountValue?: number;
  discountPrefix?: '%' | '₹';
  color?: string;
  isActive?: boolean;
  lastActiveBy?: string;
  lastActiveAt?: string;
  lastInactiveBy?: string;
  lastInactiveAt?: string;
}

export interface CartItem {
  lineId: string;
  menuItemId: string;
  qty: number;
  modifierIds: string[];
  note?: string;
}

export interface HeldBill {
  id: string;
  label: string;
  createdAt: string;
  items: CartItem[];
  discountPct: number;
  customerName?: string;
  customerPhone?: string;
}

export interface Bill {
  id: string;
  billNo: string;
  counterId?: string;
  createdAt: string;
  cashierRole: Role;
  cashierName?: string;
  items: {
    menuItemId: string;
    name: string;
    qty: number;
    unitPrice: number;
    modifiers: { id: string; name: string; price: number }[];
    gstRate: number;
    hsnCode: string;
    lineTotal: number;
    itemDiscountAmount?: number;
    itemDiscountLabel?: string;
    note?: string;
  }[];
  subtotal: number;
  discountPct: number;
  discountAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  grandTotal: number;
  payments: PaymentSplit[];
  customerName?: string;
  customerPhone?: string;
  pointsEarned?: number;
  pointsRedeemed?: number;
  status: 'Paid' | 'Voided';
  tokenNo?: number;
  isNcv?: boolean;
  ncvReason?: string;
  ncvStaffNames?: string[];
  ncvOriginalTotal?: number;
  fulfillmentStatus?: 'Preparing' | 'Served';
  servedAt?: string;
  voidReason?: string;
  synced: boolean; // false when created while offline
}

export interface WastageLog {
  id: string;
  timestamp: string;
  ingredientId: string;
  batchId?: string;
  batchNo?: string;
  qty: number;
  reason: 'Expired' | 'Damaged' | 'Freezer Thaw' | 'Spillage' | 'Quality Reject';
  note?: string;
  actorRole: Role;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  actorRole: Role;
  action: string;
  details: string;
}

export interface UserLoginLog {
  id: string;
  userId: string;
  displayName: string;
  role: Role;
  counterId?: string;
  ipAddress: string;
  userAgent?: string;
  loginAt: string;
  logoutAt?: string;
  switchedFrom?: string;
  status: 'Active' | 'Signed Out';
}

export type DemandStatus =
  | 'Draft'
  | 'Requested'
  | 'Approved'
  | 'Rejected'
  | 'Dispatched'
  | 'Received'
  | 'Closed';

export interface DemandLine {
  ingredientId: string;
  ingredientName: string;
  unit: Unit;
  demandedQty: number;
  approvedQty?: number;
  dispatchedQty?: number;
  receivedQty?: number;
  batchNo?: string;
  expiryDate?: string;
  note?: string;
}

export interface DemandOrder {
  id: string;
  demandNo: string;
  createdAt: string;
  createdBy: Role;
  fromLocationId: string; // requesting counter, e.g. 'counter-a'
  supplySourceId: string; // 'main-store' | 'counter-b' | 'vendor-...'
  status: DemandStatus;
  lines: DemandLine[];
  managerNote?: string;
  rejectReason?: string;
}

export interface StoreLocation {
  id: string;
  name: string;
  type: 'Counter' | 'MainStore';
  address?: string;
  geotag?: string;
  createdByManager?: string;
}

export interface Vendor {
  id: string;
  name: string;
  phone: string;
  category: string;
}

export interface ExpenseEntry {
  id: string;
  timestamp: string;
  counterId: string;
  title: string;
  amount: number;
  purchaseBillNo?: string;
  billImage?: string;
  paidBy: 'Cash Drawer' | 'Self Paid' | 'Manager Cash';
  note?: string;
  actorRole: Role;
  editedBy?: string;
  editedAt?: string;
}

export type OnlineSource = 'Website' | 'Swiggy' | 'Zomato';

export type OnlineOrderStatus =
  | 'New'
  | 'Accepted'
  | 'Preparing'
  | 'Ready'
  | 'Dispatched'
  | 'Delivered'
  | 'Rejected';

export interface OnlineOrder {
  id: string;
  orderNo: string;
  counterId?: string;
  source: OnlineSource;
  createdAt: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  deliveryAddress: string;
  geotagUrl?: string;
  items: { menuItemId: string; name: string; qty: number; price: number }[];
  totalAmount: number;
  paidSignal: string; // e.g. 'Razorpay Webhook Paid' | 'Aggregator Prepaid'
  status: OnlineOrderStatus;
  billNo?: string; // linked Bill once accepted & stock deducted
  servedAt?: string; // ISO timestamp when marked Delivered / Served
  rating?: number;
  ratingNote?: string;
}

export interface CustomerProfile {
  phone: string;
  name: string;
  email?: string;
  address?: string;
  points: number;
  visitCount: number;
  totalSpent: number;
  lastVisitAt: string;
  inBroadcastGroup: boolean;
  lastRating?: number;
  lastRatingNote?: string;
  lastRatingOrderNo?: string;
  lastRatedAt?: string;
}

export interface AppSettings {
  cartName: string;
  address: string;
  gstin: string;
  fssai: string;
  upiId: string;
  payeeName: string;
  maxCounterDiscountPct: number;
  ownerName?: string;
  ownerEmail?: string;
  autoReportTime?: string; // e.g. '08:00'
  autoReportEnabled?: boolean;
  customerDisplayBanner?: string;
  customerDisplayBanners?: string[];
  customerDisplayBannerIntervalSec?: number;
  enablePortalOnlineUpi?: boolean;
  inventoryMode?: 'recipe' | 'direct_menu';
  requirePinForNcv?: boolean;
  enableKot?: boolean;
}

export interface InterTransferRequest {
  id: string;
  transferNo: string;
  fromLocationId: string;
  toLocationId: string;
  createdAt: string;
  requestedBy: Role;
  status:
    | 'Pending Counter'
    | 'Counter Accepted'
    | 'Manager Approved'
    | 'Dispatched'
    | 'Received'
    | 'Rejected';
  lines: { ingredientId: string; ingredientName: string; unit: Unit; qty: number }[];
  acceptedAt?: string;
  approvedAt?: string;
  dispatchedAt?: string;
  receivedAt?: string;
  rejectReason?: string;
}

export interface CashDeposit {
  id: string;
  timestamp: string;
  type?: 'Deposit' | 'Received';
  to: 'Manager' | 'Bank';
  source?: 'Counter' | 'Manager';
  amount: number;
  originalAmount?: number;
  note?: string;
  counterId?: string;
  actorRole: Role;
  status?: 'Pending' | 'Approved' | 'Rejected';
  approvedAt?: string;
  approvedBy?: Role;
  rejectedAt?: string;
  rejectedBy?: Role;
  rejectReason?: string;
  editedBy?: string;
  editedAt?: string;
}

export interface ShiftState {
  isOpen: boolean;
  openedAt: string;
  openedBy?: string;
  handedOverBy?: string;
  takenOverBy?: string;
  openingCash: number;
  closedAt?: string;
  closedBy?: string;
  countedCash?: number;
  deposits?: CashDeposit[];
}

export type PropertyConditionStatus =
  | 'Serviceable'
  | 'Requires Repair'
  | 'Unserviceable'
  | 'Broken'
  | 'Lost';

export interface CounterProperty {
  id: string;
  itemName: string;
  qty: number; // Actual qty set by Admin/Manager
  locationId: string; // Assigned counter/store
  currentLocation?: string; // Where item currently is (e.g. MG Road Counter, Workshop)
  conditionStatus?: PropertyConditionStatus;
  remarks?: string;
  photo?: string;
  managerRemarks?: string;
  adminRemarks?: string;
  lastCheckedAt?: string;
  updatedAt: string;
  updatedBy?: Role;
}
