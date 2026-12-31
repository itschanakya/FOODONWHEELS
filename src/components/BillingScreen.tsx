import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Eye,
  Info,
  Lock,
  Maximize2,
  Minimize2,
  Minus,
  Monitor,
  Pause,
  Play,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Trash2,
  User,
  Utensils,
  X,
} from 'lucide-react';
import { CART_SETTINGS } from '../data/seed';
import { OfferHangingTag } from './OfferHangingTag';
import { usePos } from '../store/PosContext';
import type { Bill, MenuItem, NcvReason, PaymentSplit } from '../types';
import { formatCurrency, getUsableStock } from '../utils/inventory';
import { PaymentModal } from './PaymentModal';
import { ReceiptModal } from './ReceiptModal';

interface BillingScreenProps {
  onShowToast: (msg: string) => void;
}

type CategoryFilter =
  | 'All'
  | "Today's Special"
  | 'Offers'
  | 'Out of Stock & Inactive'
  | MenuItem['category'];
type OrderType = 'Takeout' | 'Dine-In' | 'Delivery';

const CATEGORIES: { label: CategoryFilter; tint: string }[] = [
  { label: 'All', tint: '#e0f2fe' },
  { label: "Today's Special", tint: '#fef3c7' },
  { label: 'Offers', tint: '#ffe4e6' },
  { label: 'Burgers', tint: '#ede9fe' },
  { label: 'Fries & Sides', tint: '#dcfce7' },
  { label: 'Wraps', tint: '#e0e7ff' },
  { label: 'Paninis', tint: '#fce7f3' },
  { label: 'Sandwiches', tint: '#f3e8ff' },
  { label: 'Momos', tint: '#ffedd5' },
  { label: 'Biryani', tint: '#fef9c3' },
  { label: 'Beverages', tint: '#cffafe' },
  { label: 'Combos', tint: '#f1f5f9' },
  { label: 'Out of Stock & Inactive', tint: '#fee2e2' },
];

export const BillingScreen: React.FC<BillingScreenProps> = ({ onShowToast }) => {
  const {
    role,
    activeCounterId,
    appSettings,
    staffUsers = [],
    locations,
    menuItems,
    modifiers,
    ingredients,
    batches,
    cart,
    discountPct,
    customerName,
    customerPhone,
    redeemPoints,
    customers,
    heldBills,
    onlineOrders,
    activeOnlineOrderId,
    setActiveOnlineOrderId,
    addToCart,
    updateCartQty,
    toggleCartModifier,
    updateCartNote,
    clearCart,
    setDiscountPct,
    setCustomerName,
    setCustomerPhone,
    setRedeemPoints,
    holdCurrentBill,
    recallHeldBill,
    deleteHeldBill,
    loadOnlineOrderToBilling,
    confirmBill,
    verifyManagerPin,
  } = usePos();

  const pendingOnlineForRecall = useMemo(
    () =>
      onlineOrders.filter(
        (o) =>
          !o.billNo &&
          o.status !== 'Rejected' &&
          (o.counterId || 'counter-a') === activeCounterId
      ),
    [onlineOrders, activeCounterId]
  );
  const totalRecallCount = heldBills.length + pendingOnlineForRecall.length;

  const [selectedCategory, setSelectedCategory] = useState<CategoryFilter>('All');
  const [search, setSearch] = useState('');
  const linkedOnlineOrder = useMemo(
    () =>
      activeOnlineOrderId
        ? onlineOrders.find((o) => o.id === activeOnlineOrderId)
        : undefined,
    [activeOnlineOrderId, onlineOrders]
  );
  const inferOrderType = (ord?: typeof linkedOnlineOrder): OrderType => {
    if (!ord) return 'Dine-In';
    const addr = ord.deliveryAddress || '';
    if (/dine-?in/i.test(addr)) return 'Dine-In';
    if (/takeaway|takeout|self-pickup|at cart/i.test(addr)) return 'Takeout';
    return 'Delivery';
  };
  const [orderType, setOrderType] = useState<OrderType>(() => inferOrderType(linkedOnlineOrder));

  useEffect(() => {
    setOrderType(inferOrderType(linkedOnlineOrder));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkedOnlineOrder?.id]);
  const [showCustomerBar, setShowCustomerBar] = useState(false);
  const [custPadTarget, setCustPadTarget] = useState<'phone' | 'name' | null>(null);
  const [showDiscountBar, setShowDiscountBar] = useState(false);
  const [showPayModal, setShowPayModal] = useState(false);
  const [payModalMode, setPayModalMode] = useState<'Cash' | 'UPI' | 'Card' | 'Split'>('Cash');
  const [showHoldDrawer, setShowHoldDrawer] = useState(false);
  const [customizingLineId, setCustomizingLineId] = useState<string | null>(null);
  const [customTab, setCustomTab] = useState<'customization' | 'details'>('customization');
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pendingDiscount, setPendingDiscount] = useState<number>(0);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [showNcvModal, setShowNcvModal] = useState(false);
  const [ncvReason, setNcvReason] = useState<NcvReason>('Staff Meal');
  const [ncvNote, setNcvNote] = useState('');
  const [ncvPin, setNcvPin] = useState('');
  const [ncvError, setNcvError] = useState('');
  const [ncvSelectedStaff, setNcvSelectedStaff] = useState<string[]>([]);
  const [customNcvStaff, setCustomNcvStaff] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('fow_ncv_custom_staff');
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x.trim()) : [];
    } catch {
      return [];
    }
  });
  const [newNcvStaffInput, setNewNcvStaffInput] = useState('');

  const allNcvStaffOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const addName = (name?: string) => {
      const clean = (name || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    for (const u of staffUsers) {
      addName(u.displayName);
    }
    for (const name of customNcvStaff) {
      addName(name);
    }
    return list;
  }, [staffUsers, customNcvStaff]);

  const handleAddCustomNcvStaff = () => {
    const clean = newNcvStaffInput.trim();
    if (!clean) return;
    const exists = allNcvStaffOptions.some(
      (n) => n.toLowerCase() === clean.toLowerCase()
    );
    if (!exists) {
      const next = [...customNcvStaff, clean];
      setCustomNcvStaff(next);
      try {
        localStorage.setItem('fow_ncv_custom_staff', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
    }
    const canonical =
      allNcvStaffOptions.find((n) => n.toLowerCase() === clean.toLowerCase()) || clean;
    setNcvSelectedStaff((prev) =>
      prev.some((p) => p.toLowerCase() === canonical.toLowerCase())
        ? prev
        : [...prev, canonical]
    );
    setNewNcvStaffInput('');
    setNcvError('');
  };
  const [lastReceipt, setLastReceipt] = useState<{
    bill: Bill;
    shortfalls: { name: string; missingQty: number; unit: string }[];
  } | null>(null);
  const [gridCols, setGridCols] = useState<8 | 6 | 4>(() => {
    const saved = Number(localStorage.getItem('fow_billing_grid_cols'));
    return saved === 4 || saved === 6 || saved === 8 ? saved : 8;
  });

  const selectGridCols = (cols: 8 | 6 | 4) => {
    setGridCols(cols);
    localStorage.setItem('fow_billing_grid_cols', String(cols));
  };

  const [secondScreenFull, setSecondScreenFull] = useState<boolean>(
    () => localStorage.getItem('fow_customer_display_full') !== '0'
  );
  const [showSecondScreenPreview, setShowSecondScreenPreview] = useState(false);

  const setSecondScreenSize = (full: boolean) => {
    setSecondScreenFull(full);
    localStorage.setItem('fow_customer_display_full', full ? '1' : '0');
    const ch = new BroadcastChannel('fow_customer_display');
    ch.postMessage({ type: 'display_mode', isFullScreen: full });
    ch.close();
  };

  const searchRef = useRef<HTMLInputElement>(null);

  const liveItems = useMemo(
    () => menuItems.filter((m) => m.status === 'Live'),
    [menuItems]
  );

  // Check how many portions of a menu item can be made from current usable stock
  const getMaxServings = (item: MenuItem): number => {
    if (item.recipe.length === 0) return 99;
    let min = Infinity;
    for (const line of item.recipe) {
      const avail = getUsableStock(batches, line.ingredientId, activeCounterId);
      min = Math.min(min, Math.floor(avail / line.qty));
    }
    return min === Infinity ? 0 : min;
  };

  const filteredItems = useMemo(() => {
    return liveItems.filter((item) => {
      const searchOk = item.name.toLowerCase().includes(search.toLowerCase());
      if (!searchOk) return false;

      const isInactive = item.isActive === false;
      if (selectedCategory === 'Out of Stock & Inactive') {
        return isInactive;
      }
      if (isInactive) return false;

      return (
        selectedCategory === 'All' ||
        (selectedCategory === "Today's Special" && item.tag === "Today's Special") ||
        (selectedCategory === 'Offers' && item.tag === 'Offer') ||
        item.category === selectedCategory
      );
    });
  }, [liveItems, selectedCategory, search]);

  // Calculate live bill totals
  const totals = useMemo(() => {
    let subtotal = 0;
    let itemDiscountTotal = 0;
    const enriched = cart
      .map((c) => {
        const menu = menuItems.find((m) => m.id === c.menuItemId);
        if (!menu) return null;
        const mods = (c.modifierIds || [])
          .map((id) => modifiers.find((m) => m.id === id))
          .filter((m): m is NonNullable<typeof m> => Boolean(m));
        const unitWithMods =
          menu.price + mods.reduce((s, m) => s + m.price, 0);
        const grossLine = unitWithMods * c.qty;
        let itemDiscountAmount = 0;
        if (menu.discountValue && menu.discountValue > 0) {
          if (menu.discountPrefix === '₹') {
            itemDiscountAmount = Number((Math.min(menu.price, menu.discountValue) * c.qty).toFixed(2));
          } else {
            itemDiscountAmount = Number(((menu.price * c.qty * menu.discountValue) / 100).toFixed(2));
          }
        }
        itemDiscountTotal += itemDiscountAmount;
        const lineTotal = Number(Math.max(0, grossLine - itemDiscountAmount).toFixed(2));
        subtotal += lineTotal;
        return { cartItem: c, menu, mods, unitWithMods, lineTotal, itemDiscountAmount };
      })
      .filter((r): r is NonNullable<typeof r> => Boolean(r));

    const discountAmount = Number(((subtotal * discountPct) / 100).toFixed(2));
    const factor = subtotal > 0 ? (subtotal - discountAmount) / subtotal : 1;
    let totalGst = 0;
    for (const row of enriched) {
      totalGst += (row.lineTotal * factor * row.menu.gstRate) / 100;
    }
    const cgst = Number((totalGst / 2).toFixed(2));
    const sgst = Number((totalGst / 2).toFixed(2));
    const gstRates = Array.from(new Set(enriched.map((r) => r.menu.gstRate)));
    const halfGstLabel =
      gstRates.length === 1 ? `${gstRates[0] / 2}%` : gstRates.map((r) => `${r / 2}%`).join('/');
    const beforePts = subtotal - discountAmount + cgst + sgst;
    const ptsApplied = Math.max(0, Math.min(redeemPoints, Math.floor(beforePts)));
    const grandTotal = Math.round(Math.max(0, beforePts - ptsApplied));
    const totalQty = cart.reduce((s, c) => s + c.qty, 0);

    return {
      enriched,
      subtotal,
      itemDiscountTotal,
      discountAmount,
      cgst,
      sgst,
      halfGstLabel: halfGstLabel || '2.5%',
      ptsApplied,
      grandTotal,
      totalQty,
    };
  }, [cart, menuItems, modifiers, discountPct, redeemPoints]);

  const customizingRow = useMemo(
    () => totals.enriched.find((r) => r.cartItem.lineId === customizingLineId) ?? null,
    [totals.enriched, customizingLineId]
  );

  const cleanPhone = customerPhone.replace(/\D/g, '');
  const matchedCustomer = useMemo(
    () =>
      cleanPhone.length >= 10
        ? customers.find((c) => c.phone === cleanPhone)
        : undefined,
    [customers, cleanPhone]
  );

  const nameSuggestions = useMemo(() => {
    const q = customerName.trim().toLowerCase();
    if (matchedCustomer || q.length < 2) return [];
    return customers
      .filter((c) => c.name.toLowerCase().includes(q))
      .slice(0, 3);
  }, [customers, customerName, matchedCustomer]);

  const activeCounterName =
    locations.find((l) => l.id === activeCounterId)?.name ?? 'Counter A';

  // Broadcast live cart to 2nd Customer Display screen
  useEffect(() => {
    if (showPayModal) return;
    const msg = {
      type: 'cart' as const,
      counterId: activeCounterId,
      counterName: activeCounterName,
      storeName: appSettings.cartName,
      upiId: appSettings.upiId,
      payeeName: appSettings.payeeName,
      grandTotal: totals.grandTotal,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      taxAmount: Number((totals.cgst + totals.sgst).toFixed(2)),
      customerName: customerName.trim() || undefined,
      customerPhone: customerPhone.trim() || undefined,
      orderType,
      items: totals.enriched.map((r) => ({
        name: r.menu.name,
        qty: r.cartItem.qty,
        lineTotal: r.lineTotal,
        unitPrice: r.unitWithMods,
        image: r.menu.image,
        isVeg: r.menu.isVeg,
      })),
    };
    let ch: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        ch = new BroadcastChannel('fow_customer_display');
        ch.postMessage(msg);
      }
    } catch {
      // ignore BroadcastChannel errors
    }
    try {
      localStorage.setItem('fow_customer_display_state', JSON.stringify(msg));
    } catch {
      // Retry without base64 images if localStorage quota is exceeded
      try {
        const lightMsg = {
          ...msg,
          items: msg.items.map((it) => ({
            ...it,
            image: it.image && it.image.startsWith('data:') ? undefined : it.image,
          })),
        };
        localStorage.setItem('fow_customer_display_state', JSON.stringify(lightMsg));
      } catch {
        // ignore storage quota errors
      }
    }
    return () => {
      try {
        ch?.close();
      } catch {
        // ignore
      }
    };
  }, [
    totals,
    customerName,
    customerPhone,
    orderType,
    showPayModal,
    payModalMode,
    activeCounterId,
    activeCounterName,
    appSettings.cartName,
    appSettings.upiId,
    appSettings.payeeName,
  ]);

  const openCustomerDisplay = async () => {
    const url = `${window.location.origin}/?customer-display=1&cart=${encodeURIComponent(activeCounterId)}`;
    const defaultFeatures = 'popup,width=680,height=680';

    type ScreenDetailedLike = {
      availLeft: number;
      availTop: number;
      availWidth: number;
      availHeight: number;
      isPrimary?: boolean;
    };
    type ScreenDetailsLike = {
      screens: ScreenDetailedLike[];
      currentScreen: ScreenDetailedLike;
    };
    type ExtendedWindow = Window & {
      getScreenDetails?: () => Promise<ScreenDetailsLike>;
    };
    type ExtendedScreen = Screen & {
      isExtended?: boolean;
    };

    const extScreen = window.screen as ExtendedScreen;
    const extWindow = window as ExtendedWindow;

    // Single screen or Duplicate display mode (or unsupported browser):
    // open synchronously on the current screen without prompting for multi-screen permission.
    if (!extScreen.isExtended || typeof extWindow.getScreenDetails !== 'function') {
      window.open(url, 'fow_customer_display', defaultFeatures);
      return;
    }

    // Extended display mode in Chrome / Edge:
    // locate the secondary monitor and open the customer display directly on it.
    try {
      const details = await extWindow.getScreenDetails();
      const targetScreen =
        details.screens.find((s) => s !== details.currentScreen) ||
        details.screens.find((s) => !s.isPrimary);

      if (targetScreen) {
        const features = `popup,left=${Math.round(targetScreen.availLeft)},top=${Math.round(targetScreen.availTop)},width=${Math.round(targetScreen.availWidth)},height=${Math.round(targetScreen.availHeight)}`;
        const popup = window.open(url, 'fow_customer_display', features);
        if (!popup) {
          onShowToast('Allow popups or click "2nd Screen" again to open on extended display');
        } else {
          popup.focus();
        }
        return;
      }
    } catch {
      // Permission denied or API unavailable; fall back to same-screen popup.
    }

    const fallbackPopup = window.open(url, 'fow_customer_display', defaultFeatures);
    if (!fallbackPopup) {
      onShowToast('Allow popups or click "2nd Screen" again to open Customer Display');
    }
  };

  const handleConfirmPayment = (
    payments: PaymentSplit[],
    ncvOptions?: { reason: string; note?: string; staffNames?: string[] }
  ) => {
    const result = confirmBill(payments, ncvOptions);
    setShowPayModal(false);
    setShowNcvModal(false);
    setCustomizingLineId(null);
    const paidMsg = {
      type: 'paid' as const,
      counterId: activeCounterId,
      counterName: activeCounterName,
      storeName: appSettings.cartName,
      storeAddress: appSettings.address,
      gstin: appSettings.gstin,
      fssai: appSettings.fssai,
      upiId: appSettings.upiId,
      payeeName: appSettings.payeeName,
      grandTotal: result.bill.grandTotal,
      subtotal: result.bill.subtotal,
      discountPct: result.bill.discountPct,
      discountAmount: result.bill.discountAmount,
      taxAmount: Number((result.bill.cgstAmount + result.bill.sgstAmount).toFixed(2)),
      pointsRedeemed: result.bill.pointsRedeemed,
      pointsEarned: result.bill.pointsEarned,
      cashierRole: result.bill.cashierRole,
      createdAt: result.bill.createdAt,
      payments: result.bill.payments,
      customerName: result.bill.customerName,
      customerPhone: result.bill.customerPhone,
      orderType,
      items: result.bill.items.map((it) => {
        const menu = menuItems.find((m) => m.id === it.menuItemId);
        return {
          name: it.name,
          qty: it.qty,
          lineTotal: it.lineTotal,
          unitPrice: it.unitPrice,
          image: menu?.image,
          isVeg: menu?.isVeg,
          gstRate: it.gstRate,
          modifiers: it.modifiers,
          note: it.note,
        };
      }),
      billNo: result.bill.billNo,
    };
    const ch = new BroadcastChannel('fow_customer_display');
    ch.postMessage(paidMsg);
    localStorage.setItem('fow_customer_display_state', JSON.stringify(paidMsg));
    ch.close();
    const mappedShortfalls = result.shortfalls.map((s) => {
      const ing = ingredients.find((i) => i.id === s.ingredientId);
      return {
        name: ing?.name ?? s.ingredientId,
        missingQty: s.missingQty,
        unit: ing?.unit ?? '',
      };
    });
    setLastReceipt({ bill: result.bill, shortfalls: mappedShortfalls });
    onShowToast(
      result.bill.isNcv
        ? `NCV Bill ${result.bill.billNo} confirmed (₹0) — recipe ingredients deducted (FEFO)`
        : `Bill ${result.bill.billNo} confirmed — recipe ingredients deducted (FEFO)`
    );
  };

  // Keyboard shortcuts: Alt+C Cash, Alt+D Card, Alt+U UPI, F8 Hold, F9 Recall, F10 Split/QR, Esc Close, Alt+1..9 Quick-add
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const anyModalOpen =
        showPayModal ||
        showNcvModal ||
        showHoldDrawer ||
        pinModalOpen ||
        Boolean(lastReceipt) ||
        Boolean(customizingLineId);

      if (e.altKey && (e.key === 'c' || e.key === 'C') && !anyModalOpen && cart.length > 0) {
        e.preventDefault();
        setPayModalMode('Cash');
        setShowPayModal(true);
      } else if (e.altKey && (e.key === 'd' || e.key === 'D') && !anyModalOpen && cart.length > 0) {
        e.preventDefault();
        handleConfirmPayment([{ mode: 'Card', amount: totals.grandTotal, reference: 'Card' }]);
      } else if (e.altKey && (e.key === 'u' || e.key === 'U') && !anyModalOpen && cart.length > 0) {
        e.preventDefault();
        setPayModalMode('UPI');
        setShowPayModal(true);
      } else if (e.key === 'F8') {
        e.preventDefault();
        if (cart.length > 0) {
          holdCurrentBill();
          onShowToast('Bill placed on Hold (F9 to recall)');
        }
      } else if (e.key === 'F9') {
        e.preventDefault();
        setShowHoldDrawer((v) => !v);
      } else if (e.key === 'F10') {
        e.preventDefault();
        if (cart.length > 0) {
          setPayModalMode('Cash');
          setShowPayModal(true);
        }
      } else if (e.key === 'Escape') {
        if (customizingLineId) setCustomizingLineId(null);
        else if (showPayModal) setShowPayModal(false);
        else if (showHoldDrawer) setShowHoldDrawer(false);
        else if (pinModalOpen) setPinModalOpen(false);
        else if (lastReceipt) setLastReceipt(null);
      } else if (e.altKey && e.key >= '1' && e.key <= '9') {
        e.preventDefault();
        const idx = parseInt(e.key, 10) - 1;
        const activeAvailable = liveItems.filter(
          (m) => m.isActive !== false
        );
        const target = activeAvailable[idx];
        if (target) {
          const res = addToCart(target.id);
          if (!res.ok && res.error) onShowToast(res.error);
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  const handleDiscountChange = (nextPct: number) => {
    const clamped = Math.max(0, Math.min(50, nextPct));
    if (
      role === 'Counter' &&
      clamped > CART_SETTINGS.maxCounterDiscountPct
    ) {
      setPendingDiscount(clamped);
      setPinInput('');
      setPinError('');
      setPinModalOpen(true);
    } else {
      setDiscountPct(clamped);
    }
  };

  const openItemCustomization = (lineId: string) => {
    setCustomTab('customization');
    setCustomizingLineId(lineId);
  };

  return (
    <div className="pos-zoho-grid">
      {/* Left Vertical Category Rail */}
      <nav className="pos-cat-rail" aria-label="Menu categories">
        {CATEGORIES.map(({ label, tint }) => {
          const active = selectedCategory === label;
          return (
            <button
              key={label}
              type="button"
              className={`cat-rail-card ${active ? 'active' : ''}`}
              style={{ '--cat-tint': tint } as React.CSSProperties}
              onClick={() => setSelectedCategory(label)}
            >
              <span className="cat-rail-label">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Center Menu Catalog */}
      <section className="pos-catalog">
        <div className="catalog-toolbar-zoho">
          <div className="search-box zoho-search">
            <Search size={16} />
            <input
              ref={searchRef}
              type="text"
              placeholder="Search by items... (Alt+1..9 for quick add)"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                className="icon-btn"
                onClick={() => setSearch('')}
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>
          <div className="period-tabs" title="Items per row (8, 6, or 4)">
            {([8, 6, 4] as const).map((cols) => (
              <button
                key={cols}
                type="button"
                className={`period-tab ${gridCols === cols ? 'active' : ''}`}
                onClick={() => selectGridCols(cols)}
              >
                {cols}
              </button>
            ))}
          </div>
          <span className="catalog-count-pill">
            {filteredItems.length} items
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={openCustomerDisplay}
            title="Open Customer Display on 2nd Monitor"
          >
            <Monitor size={14} /> 2nd Screen
          </button>
          <div className="period-tabs" title="Switch 2nd Screen between Compact and Full Screen">
            <button
              type="button"
              className={`period-tab ${!secondScreenFull ? 'active' : ''}`}
              onClick={() => setSecondScreenSize(false)}
            >
              <Minimize2 size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              Compact
            </button>
            <button
              type="button"
              className={`period-tab ${secondScreenFull ? 'active' : ''}`}
              onClick={() => setSecondScreenSize(true)}
            >
              <Maximize2 size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
              Full Screen
            </button>
          </div>
          <button
            type="button"
            className={`btn btn-sm ${showSecondScreenPreview ? 'btn-primary' : 'btn-secondary'}`}
            onPointerDown={() => setShowSecondScreenPreview(true)}
            onPointerUp={() => setShowSecondScreenPreview(false)}
            onPointerLeave={() => setShowSecondScreenPreview(false)}
            onPointerCancel={() => setShowSecondScreenPreview(false)}
            onKeyDown={(e) => {
              if (e.key === ' ' || e.key === 'Enter') setShowSecondScreenPreview(true);
            }}
            onKeyUp={(e) => {
              if (e.key === ' ' || e.key === 'Enter') setShowSecondScreenPreview(false);
            }}
            title="Hold to preview 2nd Screen (release to close)"
            aria-label="Hold to preview 2nd Screen"
          >
            <Eye size={14} />
          </button>
        </div>

        <div
          className="menu-tiles"
          style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))` }}
        >
          {filteredItems.map((item) => {
            const maxServings = getMaxServings(item);
            const isLow = maxServings > 0 && maxServings <= 5;
            const isOut = maxServings <= 0;
            const isInactive = item.isActive === false;
            const isUnavailable = isOut || isInactive;
            const inCartQty = cart
              .filter((c) => c.menuItemId === item.id)
              .reduce((s, c) => s + c.qty, 0);

            const stockLabel =
              isInactive && isOut
                ? 'Out of stock • Inactive'
                : isInactive
                  ? 'Inactive'
                  : isOut
                    ? 'Out of stock'
                    : `In-Stock: ${maxServings}`;

            return (
              <button
                key={item.id}
                type="button"
                className={`menu-tile ${isUnavailable ? 'tile-warn' : ''} ${
                  inCartQty > 0 ? 'tile-in-cart' : ''
                }`}
                title={
                  isInactive && item.lastInactiveBy
                    ? `Inactive • Last inactive by ${item.lastInactiveBy}`
                    : undefined
                }
                onClick={() => {
                  const res = addToCart(item.id);
                  if (!res.ok && res.error) onShowToast(res.error);
                }}
              >
                <div className="tile-photo-wrap">
                  {item.image ? (
                    <img
                      src={item.image}
                      alt={item.name}
                      className="tile-photo"
                      loading="lazy"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  ) : null}
                  {inCartQty > 0 && (
                    <span className="tile-qty-badge">{inCartQty}</span>
                  )}
                  <OfferHangingTag
                    offerLabel={
                      item.tag
                        ? item.tag === "Today's Special"
                          ? item.offerText || 'Best Seller'
                          : item.offerText || 'Offer'
                        : undefined
                    }
                    isSpecial={item.tag === "Today's Special"}
                    discountValue={item.discountValue}
                    discountPrefix={item.discountPrefix}
                    compact
                  />
                </div>
                <div className="tile-body">
                  <div className="tile-title-row">
                    {item.foodType !== 'none' && (
                      <span
                        className={`fssai-mark ${item.isVeg ? 'veg' : 'nonveg'}`}
                        title={item.isVeg ? 'Veg' : 'Non-Veg'}
                      />
                    )}
                    <div className="tile-name">{item.name}</div>
                  </div>
                  <div className="tile-bottom">
                    <span className="tile-price">{formatCurrency(item.price)}</span>
                    <span className={`tile-stock ${isUnavailable ? 'out' : isLow ? 'low' : 'ok'}`}>
                      {stockLabel}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Right Live Bill Panel */}
      <aside className="pos-bill zoho-bill">
        {/* Zoho-style Top Action Strip */}
        <div className="zoho-bill-topbar">
          <div className="order-type-select-wrap">
            <ShoppingBag size={15} className="order-type-icon" />
            <select
              className="order-type-select"
              value={orderType}
              onChange={(e) => setOrderType(e.target.value as OrderType)}
              aria-label="Order Type"
            >
              <option value="Dine-In">Dine-In</option>
              <option value="Takeout">Takeout</option>
              <option value="Delivery">Delivery</option>
            </select>
          </div>

          <div className="zoho-topbar-actions">
            <button
              type="button"
              className="zoho-top-action-btn"
              disabled={cart.length === 0}
              onClick={() => {
                holdCurrentBill();
                onShowToast('Bill held (F9 to recall)');
              }}
              title="Hold current bill (F8)"
            >
              <Pause size={16} />
              <span>Hold</span>
            </button>

            <button
              type="button"
              className="zoho-top-action-btn"
              onClick={() => setShowHoldDrawer(true)}
              title="Recall held bill (F9)"
            >
              <Clock size={16} />
              <span>Recall ({totalRecallCount})</span>
            </button>

            <button
              type="button"
              className={`zoho-top-action-btn ${
                showCustomerBar || customerPhone || customerName ? 'active' : ''
              }`}
              onClick={() => setShowCustomerBar((v) => !v)}
              title="Customer & Loyalty"
            >
              <User size={16} />
              <span>{matchedCustomer ? matchedCustomer.name.split(' ')[0] : 'Customer'}</span>
            </button>

            <button
              type="button"
              className="zoho-top-action-btn danger"
              disabled={cart.length === 0}
              onClick={() => {
                clearCart();
                setCustomizingLineId(null);
              }}
              title="Clear cart"
            >
              <Trash2 size={16} />
              <span>Clear</span>
            </button>
          </div>
        </div>

        {linkedOnlineOrder && (
          <div
            style={{
              background: '#eff6ff',
              borderBottom: '1px solid #bfdbfe',
              padding: '6px 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              fontSize: 12,
              color: '#1e3a8a',
            }}
          >
            <span>
              <strong>Online Order {linkedOnlineOrder.orderNo}</strong> •{' '}
              {linkedOnlineOrder.customerName} (Auto-Ready on payment)
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '2px 6px', fontSize: 11 }}
              onClick={() => setActiveOnlineOrderId(null)}
            >
              Unlink
            </button>
          </div>
        )}

        {/* Collapsible Customer & Loyalty Bar */}
        {(showCustomerBar || matchedCustomer) && (
          <div className="bill-customer-top">
            <div className="bill-customer-inputs">
              <label className="mini-field">
                <span>Mobile / WhatsApp</span>
                <input
                  type="tel"
                  inputMode="numeric"
                  className="input input-sm"
                  placeholder="10-digit mobile"
                  value={customerPhone}
                  onFocus={() => setCustPadTarget('phone')}
                  onClick={() => setCustPadTarget('phone')}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomerPhone(val);
                    setRedeemPoints(0);
                    const clean = val.replace(/\D/g, '');
                    const found = customers.find((c) => c.phone === clean);
                    if (found) {
                      setCustomerName(found.name);
                    }
                  }}
                />
              </label>
              <label className="mini-field">
                <span>Customer Name</span>
                <input
                  type="text"
                  className="input input-sm"
                  placeholder="Customer name"
                  value={customerName}
                  onFocus={() => setCustPadTarget('name')}
                  onClick={() => setCustPadTarget('name')}
                  onChange={(e) => setCustomerName(e.target.value)}
                />
              </label>
            </div>

            {custPadTarget === 'phone' && (
              <div style={{ marginTop: 8, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>
                    Tap Mobile Number
                  </span>
                  <div className="row-actions" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ padding: '2px 8px', fontSize: 11 }}
                      onClick={() => setCustPadTarget('name')}
                    >
                      Name Keyboard
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ padding: '2px 8px', fontSize: 11 }}
                      onClick={() => setCustPadTarget(null)}
                    >
                      Done
                    </button>
                  </div>
                </div>
                <div className="pos-keypad" style={{ gap: 6 }}>
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'BACK'].map((key) => (
                    <button
                      key={key}
                      type="button"
                      className={`pos-keypad-btn ${key === 'C' || key === 'BACK' ? 'action' : ''}`}
                      style={{ height: 38, fontSize: key === 'C' ? 12 : 18 }}
                      onClick={() => {
                        const nextVal =
                          key === 'C'
                            ? ''
                            : key === 'BACK'
                              ? customerPhone.slice(0, -1)
                              : customerPhone.replace(/\D/g, '').length < 10
                                ? customerPhone + key
                                : customerPhone;
                        setCustomerPhone(nextVal);
                        setRedeemPoints(0);
                        const clean = nextVal.replace(/\D/g, '');
                        const found = customers.find((c) => c.phone === clean);
                        if (found) setCustomerName(found.name);
                      }}
                    >
                      {key === 'BACK' ? '⌫' : key === 'C' ? 'Clear' : key}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {custPadTarget === 'name' && (
              <div style={{ marginTop: 8, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>
                    Tap Customer Name
                  </span>
                  <div className="row-actions" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ padding: '2px 8px', fontSize: 11 }}
                      onClick={() => setCustPadTarget('phone')}
                    >
                      123 Mobile
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ padding: '2px 8px', fontSize: 11 }}
                      onClick={() => setCustPadTarget(null)}
                    >
                      Done
                    </button>
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {[
                    ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
                    ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
                    ['Z', 'X', 'C', 'V', 'B', 'N', 'M', '⌫'],
                  ].map((row, rIdx) => (
                    <div key={rIdx} style={{ display: 'flex', gap: 4, justifyContent: 'center' }}>
                      {row.map((ch) => (
                        <button
                          key={ch}
                          type="button"
                          className="pos-keypad-btn"
                          style={{
                            flex: 1,
                            height: 34,
                            fontSize: 13,
                            fontWeight: 700,
                            borderRadius: 6,
                          }}
                          onClick={() => {
                            if (ch === '⌫') {
                              setCustomerName(customerName.slice(0, -1));
                            } else {
                              const shouldUpper =
                                customerName.length === 0 || customerName.endsWith(' ');
                              setCustomerName(
                                customerName + (shouldUpper ? ch : ch.toLowerCase())
                              );
                            }
                          }}
                        >
                          {ch}
                        </button>
                      ))}
                    </div>
                  ))}
                  <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
                    <button
                      type="button"
                      className="pos-keypad-btn action"
                      style={{ width: 64, height: 34, fontSize: 12, borderRadius: 6 }}
                      onClick={() => setCustomerName('')}
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      className="pos-keypad-btn"
                      style={{ flex: 1, height: 34, fontSize: 12, borderRadius: 6 }}
                      onClick={() => {
                        if (customerName && !customerName.endsWith(' ')) {
                          setCustomerName(`${customerName} `);
                        }
                      }}
                    >
                      Space
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ width: 70, height: 34, justifyContent: 'center' }}
                      onClick={() => setCustPadTarget(null)}
                    >
                      Done
                    </button>
                  </div>
                </div>
              </div>
            )}

            {nameSuggestions.length > 0 && (
              <div className="cust-suggest-row">
                {nameSuggestions.map((c) => (
                  <button
                    key={c.phone}
                    type="button"
                    className="cust-suggest-chip"
                    onClick={() => {
                      setCustomerName(c.name);
                      setCustomerPhone(c.phone);
                      setRedeemPoints(0);
                      onShowToast(`Recognized ${c.name} (${c.points} pts)`);
                    }}
                  >
                    ✓ {c.name} • {c.phone} ({c.points} pts)
                  </button>
                ))}
              </div>
            )}

            {matchedCustomer && (
              <div className="loyalty-bar">
                <span>
                  ✓ <strong>{matchedCustomer.name}</strong> •{' '}
                  {matchedCustomer.visitCount} visits •{' '}
                  <strong>{matchedCustomer.points} pts</strong>
                </span>
                {matchedCustomer.points > 0 && (
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      redeemPoints > 0 ? 'btn-success' : 'btn-secondary'
                    }`}
                    onClick={() =>
                      setRedeemPoints(
                        redeemPoints > 0 ? 0 : matchedCustomer.points
                      )
                    }
                  >
                    {redeemPoints > 0
                      ? `Redeemed -₹${totals.ptsApplied}`
                      : `Redeem ${matchedCustomer.points} pts`}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Cart Line Items */}
        <div className="zoho-bill-lines">
          {totals.enriched.length === 0 ? (
            <div className="empty-bill">
              <Utensils size={28} style={{ opacity: 0.35, marginBottom: 8 }} />
              <p>Tap any menu item or press Alt+1…9 to start billing.</p>
              <p className="muted">
                Tap a cart item anytime to add modifiers or kitchen notes.
              </p>
            </div>
          ) : (
            <>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1fr) 84px 76px',
                  alignItems: 'center',
                  gap: 10,
                  padding: '6px 14px',
                  fontSize: 11,
                  fontWeight: 500,
                  color: 'var(--muted)',
                  borderBottom: '1px solid var(--border)',
                  background: 'var(--surface-2)',
                }}
              >
                <span># &nbsp;Item</span>
                <span style={{ textAlign: 'center' }}>Qty</span>
                <span style={{ textAlign: 'right' }}>Amt</span>
              </div>
              {totals.enriched.map(({ cartItem, menu, mods, lineTotal }, idx) => {
                const isSelected = customizingLineId === cartItem.lineId;
                return (
                  <div
                    key={cartItem.lineId}
                    className={`zoho-cart-row ${isSelected ? 'selected' : ''}`}
                    onClick={() => openItemCustomization(cartItem.lineId)}
                  >
                    <div className="zoho-cart-info">
                      <div className="zoho-cart-title">
                        <span
                          style={{
                            fontSize: 12,
                            color: 'var(--muted)',
                            minWidth: 18,
                            fontWeight: 500,
                          }}
                        >
                          {idx + 1}.
                        </span>
                        {menu.foodType !== 'none' && (
                          <span
                            className={`fssai-mark ${menu.isVeg ? 'veg' : 'nonveg'}`}
                          />
                        )}
                        <span>{menu.name}</span>
                      </div>
                    {mods.map((m) => (
                      <div key={m.id} className="zoho-cart-addon">
                        + {m.name} ({formatCurrency(m.price)})
                      </div>
                    ))}
                    {cartItem.note && (
                      <div className="zoho-cart-note">Note: {cartItem.note}</div>
                    )}
                    {mods.length === 0 && !cartItem.note && (menu.availableModifiers?.length ?? 0) > 0 && (
                      <div className="zoho-cart-hint">
                        <SlidersHorizontal size={11} /> Tap to customize
                      </div>
                    )}
                  </div>

                  <div
                    className="zoho-qty-stepper"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => updateCartQty(cartItem.lineId, -1)}
                      aria-label="Decrease"
                    >
                      <Minus size={13} />
                    </button>
                    <span>{cartItem.qty}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const res = updateCartQty(cartItem.lineId, 1);
                        if (!res.ok && res.error) onShowToast(res.error);
                      }}
                      aria-label="Increase"
                    >
                      <Plus size={13} />
                    </button>
                  </div>

                  <div className="zoho-cart-amt">
                    {formatCurrency(lineTotal)}
                  </div>
                </div>
                );
              })}
            </>
          )}
        </div>

        {/* Zoho-style Summary & Quick-Pay Footer */}
        <div className="zoho-bill-footer">
          <div className="zoho-footer-toggles">
            <button
              type="button"
              className={`zoho-mini-toggle ${showDiscountBar || discountPct > 0 ? 'active' : ''}`}
              onClick={() => setShowDiscountBar((v) => !v)}
            >
              {role === 'Counter' && <Lock size={11} />}
              Discount {discountPct > 0 ? `(${discountPct}%)` : ''}
            </button>
            <span className="muted" style={{ fontSize: 11.5 }}>
              Sub {formatCurrency(totals.subtotal)}
              {totals.itemDiscountTotal > 0 ? ` • Item Disc -${formatCurrency(totals.itemDiscountTotal)}` : ''}
              {' '}• CGST ({totals.halfGstLabel}) {formatCurrency(totals.cgst)} • SGST ({totals.halfGstLabel}) {formatCurrency(totals.sgst)}
            </span>
          </div>

          {showDiscountBar && (
            <div className="bill-discount-bar" style={{ paddingBottom: 4 }}>
              <span className="mini-field-inline">
                Discount %{' '}
                {role === 'Counter' && (
                  <Lock size={11} className="inline-icon" />
                )}
              </span>
              <div className="disc-row" style={{ flex: 1 }}>
                {[0, 5, 10, 15].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    className={`disc-btn ${discountPct === pct ? 'active' : ''}`}
                    onClick={() => handleDiscountChange(pct)}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          )}

          {(totals.discountAmount > 0 || totals.ptsApplied > 0) && (
            <div className="zoho-deductions">
              {totals.discountAmount > 0 && (
                <span className="text-amber">
                  Discount ({discountPct}%): -{formatCurrency(totals.discountAmount)}
                </span>
              )}
              {totals.ptsApplied > 0 && (
                <span className="text-green">
                  Points: -{formatCurrency(totals.ptsApplied)}
                </span>
              )}
            </div>
          )}

          <div className="zoho-total-row">
            <div className="zoho-total-label">
              <strong>Total</strong>
              <span className="muted">(Items: {totals.totalQty})</span>
            </div>
            <div className="zoho-total-amount">
              {formatCurrency(totals.grandTotal)}
            </div>
          </div>

          <button
            type="button"
            className="zoho-pay-primary"
            disabled={cart.length === 0}
            onClick={() => {
              setPayModalMode('Cash');
              setShowPayModal(true);
            }}
            title="Collect Cash Payment (Alt+C)"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="6" width="20" height="12" rx="2" />
              <circle cx="12" cy="12" r="2.5" />
              <path d="M6 12h.01M18 12h.01" />
            </svg>
            <span>Cash</span>
            <span className="zoho-kbd">[Alt+C]</span>
          </button>

          <div className="zoho-pay-secondary-row">
            <button
              type="button"
              className="zoho-pay-secondary"
              disabled={cart.length === 0}
              onClick={() =>
                handleConfirmPayment([
                  { mode: 'Card', amount: totals.grandTotal, reference: 'Card' },
                ])
              }
              title="Card (Alt+D)"
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none">
                <rect x="2" y="5" width="20" height="14" rx="2.5" fill="#1e293b" />
                <rect x="2" y="8.5" width="20" height="3" fill="#38bdf8" />
                <rect x="5" y="13.5" width="4" height="2.5" rx="0.6" fill="#fbbf24" />
              </svg>
              <span>Card</span>
            </button>
            <button
              type="button"
              className="zoho-pay-secondary"
              disabled={cart.length === 0}
              onClick={() => {
                setPayModalMode('UPI');
                setShowPayModal(true);
              }}
              title="Show UPI QR Code (Alt+U)"
            >
              <svg viewBox="0 0 24 24" width="15" height="15">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
              </svg>
              <svg viewBox="0 0 24 24" width="15" height="15">
                <circle cx="12" cy="12" r="11" fill="#5f259f" />
                <text x="12" y="16.5" textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff" fontFamily="sans-serif">पे</text>
              </svg>
              <span>UPI</span>
            </button>
            <button
              type="button"
              className="zoho-pay-secondary"
              disabled={cart.length === 0}
              onClick={() => {
                setPayModalMode('Split');
                setShowPayModal(true);
              }}
            >
              <QrCode size={15} color="#059669" />
              <span>Split / QR [F10]</span>
            </button>
            <button
              type="button"
              className="zoho-pay-secondary"
              disabled={cart.length === 0}
              onClick={() => {
                setNcvReason('Staff Meal');
                setNcvNote('');
                setNcvPin('');
                setNcvError('');
                setNcvSelectedStaff([]);
                setNewNcvStaffInput('');
                setShowNcvModal(true);
              }}
              title="No Cost Value (₹0 bill, still deducts stock)"
              style={{ borderColor: '#f59e0b', color: '#b45309' }}
            >
              <span style={{ fontWeight: 800, fontSize: 12 }}>NCV</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Zoho-style Item Customization Modal */}
      {customizingRow && (
        <div
          className="modal-backdrop"
          onClick={() => setCustomizingLineId(null)}
        >
          <div
            className="modal-card zoho-custom-modal"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="zoho-custom-header">
              <div className="zoho-custom-item-meta">
                {customizingRow.menu.image && (
                  <img
                    src={customizingRow.menu.image}
                    alt={customizingRow.menu.name}
                    className="zoho-custom-thumb"
                  />
                )}
                <div>
                  <h3 className="zoho-custom-title">{customizingRow.menu.name}</h3>
                  <div className="zoho-custom-sub">
                    {customizingRow.menu.foodType !== 'none' && (
                      <span
                        className={`fssai-mark ${
                          customizingRow.menu.isVeg ? 'veg' : 'nonveg'
                        }`}
                      />
                    )}
                    <span>{formatCurrency(customizingRow.menu.price)}</span>
                    <span>•</span>
                    <span>
                      In-Stock:{' '}
                      <strong style={{ color: '#059669' }}>
                        {getMaxServings(customizingRow.menu)} pcs
                      </strong>
                    </span>
                  </div>
                </div>
              </div>

              <div className="zoho-qty-stepper lg">
                <button
                  type="button"
                  onClick={() => {
                    const nextQty = customizingRow.cartItem.qty - 1;
                    updateCartQty(customizingRow.cartItem.lineId, -1);
                    if (nextQty <= 0) setCustomizingLineId(null);
                  }}
                  aria-label="Decrease quantity"
                >
                  <Minus size={15} />
                </button>
                <span>{customizingRow.cartItem.qty}</span>
                <button
                  type="button"
                  onClick={() => {
                    const res = updateCartQty(customizingRow.cartItem.lineId, 1);
                    if (!res.ok && res.error) onShowToast(res.error);
                  }}
                  aria-label="Increase quantity"
                >
                  <Plus size={15} />
                </button>
              </div>
            </div>

            {/* Modal Tabs */}
            <div className="zoho-custom-tabs">
              <button
                type="button"
                className={`zoho-custom-tab ${
                  customTab === 'customization' ? 'active' : ''
                }`}
                onClick={() => setCustomTab('customization')}
              >
                <SlidersHorizontal size={14} />
                <span>Customization</span>
              </button>
              <button
                type="button"
                className={`zoho-custom-tab ${
                  customTab === 'details' ? 'active' : ''
                }`}
                onClick={() => setCustomTab('details')}
              >
                <Info size={14} />
                <span>Details</span>
              </button>
            </div>

            {/* Modal Body */}
            <div className="zoho-custom-body">
              {customTab === 'customization' ? (
                <>
                  {(customizingRow.menu.availableModifiers?.length ?? 0) > 0 && (
                    <div className="zoho-mod-section">
                      <div className="zoho-mod-heading">
                        <strong>Add-ons & Extras</strong>
                        <span className="muted">Optional</span>
                      </div>
                      <div className="zoho-mod-grid">
                        {(customizingRow.menu.availableModifiers || []).map((modId) => {
                          const mod = modifiers.find((m) => m.id === modId);
                          if (!mod) return null;
                          const active =
                            customizingRow.cartItem.modifierIds.includes(modId);
                          return (
                            <button
                              key={modId}
                              type="button"
                              className={`zoho-mod-card ${active ? 'active' : ''}`}
                              onClick={() => {
                                const res = toggleCartModifier(
                                  customizingRow.cartItem.lineId,
                                  modId
                                );
                                if (!res.ok && res.error) onShowToast(res.error);
                              }}
                            >
                              <div className="zoho-mod-name">
                                {customizingRow.menu.foodType !== 'none' && (
                                  <span
                                    className={`fssai-mark ${
                                      customizingRow.menu.isVeg ? 'veg' : 'nonveg'
                                    }`}
                                  />
                                )}
                                <span>{mod.name}</span>
                              </div>
                              <div className="zoho-mod-price">
                                + {formatCurrency(mod.price)}
                              </div>
                              {active && (
                                <span className="zoho-mod-check">
                                  <Check size={11} strokeWidth={3} />
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="zoho-mod-section">
                    <div className="zoho-mod-heading">
                      <strong>Kitchen Note</strong>
                      <span className="muted">Optional</span>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        type="text"
                        className="input"
                        placeholder="e.g. Less spicy, extra crispy, no onion..."
                        value={customizingRow.cartItem.note || ''}
                        onChange={(e) =>
                          updateCartNote(
                            customizingRow.cartItem.lineId,
                            e.target.value
                          )
                        }
                      />
                      {customizingRow.cartItem.note && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            updateCartNote(customizingRow.cartItem.lineId, '')
                          }
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="zoho-details-grid">
                  <div>
                    <span className="muted">Category</span>
                    <strong>{customizingRow.menu.category}</strong>
                  </div>
                  <div>
                    <span className="muted">HSN Code</span>
                    <strong>{customizingRow.menu.hsnCode}</strong>
                  </div>
                  <div>
                    <span className="muted">GST Rate</span>
                    <strong>{customizingRow.menu.gstRate}%</strong>
                  </div>
                  <div>
                    <span className="muted">Line Total</span>
                    <strong>{formatCurrency(customizingRow.lineTotal)}</strong>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="zoho-custom-footer">
              <button
                type="button"
                className="zoho-remove-btn"
                onClick={() => {
                  updateCartQty(
                    customizingRow.cartItem.lineId,
                    -customizingRow.cartItem.qty
                  );
                  setCustomizingLineId(null);
                }}
              >
                <Trash2 size={14} />
                <span>Remove from cart</span>
              </button>

              <button
                type="button"
                className="zoho-done-btn"
                onClick={() => setCustomizingLineId(null)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Payment Modal (Split / UPI QR / Cash Tendered) */}
      {showPayModal && (
        <PaymentModal
          grandTotal={totals.grandTotal}
          initialMode={payModalMode}
          counterId={activeCounterId}
          counterName={activeCounterName}
          customerName={customerName.trim() || undefined}
          customerPhone={customerPhone.trim() || undefined}
          orderType={orderType}
          subtotal={totals.subtotal}
          discountPct={discountPct}
          discountAmount={totals.discountAmount}
          taxAmount={Number((totals.cgst + totals.sgst).toFixed(2))}
          pointsRedeemed={totals.ptsApplied}
          cashierRole={role}
          displayItems={totals.enriched.map((r) => ({
            name: r.menu.name,
            qty: r.cartItem.qty,
            lineTotal: r.lineTotal,
            unitPrice: r.unitWithMods,
            image: r.menu.image,
            isVeg: r.menu.isVeg,
            gstRate: r.menu.gstRate,
            modifiers: r.mods.map((m) => ({ id: m.id, name: m.name, price: m.price })),
            note: r.cartItem.note,
          }))}
          onConfirm={handleConfirmPayment}
          onClose={() => setShowPayModal(false)}
        />
      )}

      {/* Receipt Modal */}
      {lastReceipt && (
        <ReceiptModal
          bill={lastReceipt.bill}
          shortfalls={lastReceipt.shortfalls}
          onClose={() => setLastReceipt(null)}
        />
      )}

      {/* NCV (No Cost Value) Confirmation Modal */}
      {showNcvModal && (
        <div className="modal-backdrop" onClick={() => setShowNcvModal(false)}>
          <div
            className="modal-card"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: ncvReason === 'Staff Meal' ? 'min(920px, 95vw)' : 'min(620px, 95vw)',
              maxWidth: '95vw',
              padding: 0,
              overflow: 'hidden',
              borderRadius: 18,
              border: '2px solid #f59e0b',
              boxShadow: '0 24px 60px rgba(15, 23, 42, 0.35)',
            }}
          >
            {/* Colorful POS Header */}
            <div
              style={{
                background: 'linear-gradient(135deg, #f59e0b 0%, #ea580c 55%, #dc2626 100%)',
                color: '#fff',
                padding: '16px 22px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <div>
                <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: '0.02em' }}>
                  NCV — No Cost Value
                </div>
                <div style={{ fontSize: 13, opacity: 0.95, marginTop: 2 }}>
                  Menu Value: <strong>{formatCurrency(totals.grandTotal)}</strong> →{' '}
                  <span
                    style={{
                      background: 'rgba(255,255,255,0.22)',
                      padding: '2px 8px',
                      borderRadius: 999,
                      fontWeight: 800,
                    }}
                  >
                    ₹0.00 (Stock Deducted FEFO)
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowNcvModal(false)}
                aria-label="Close"
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  color: '#fff',
                  border: '1px solid rgba(255,255,255,0.35)',
                  borderRadius: 10,
                  width: 38,
                  height: 38,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Body */}
            <div
              style={{
                padding: 20,
                display: 'grid',
                gridTemplateColumns:
                  ncvReason === 'Staff Meal' ? 'repeat(auto-fit, minmax(290px, 1fr))' : '1fr',
                gap: 20,
                background: '#f8fafc',
                maxHeight: '76vh',
                overflowY: 'auto',
              }}
            >
              {/* Left Side: Colorful Reasons + Note + PIN */}
              <div className="stack-md">
                <div>
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      letterSpacing: '0.06em',
                      color: '#475569',
                      marginBottom: 10,
                    }}
                  >
                    Select NCV Reason
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      gap: 10,
                    }}
                  >
                    {(
                      [
                        {
                          reason: 'Staff Meal',
                          label: 'Staff Meal',
                          bg: '#fff7ed',
                          activeBg: 'linear-gradient(135deg, #f97316, #ea580c)',
                          border: '#fdba74',
                          text: '#9a3412',
                        },
                        {
                          reason: 'Complimentary / VIP',
                          label: 'Complimentary / VIP',
                          bg: '#f5f3ff',
                          activeBg: 'linear-gradient(135deg, #8b5cf6, #6d28d9)',
                          border: '#c4b5fd',
                          text: '#5b21b6',
                        },
                        {
                          reason: 'Promo / Tasting',
                          label: 'Promo / Tasting',
                          bg: '#ecfdf5',
                          activeBg: 'linear-gradient(135deg, #10b981, #059669)',
                          border: '#6ee7b7',
                          text: '#065f46',
                        },
                        {
                          reason: 'Replacement',
                          label: 'Replacement',
                          bg: '#fff1f2',
                          activeBg: 'linear-gradient(135deg, #f43f5e, #e11d48)',
                          border: '#fda4af',
                          text: '#9f1239',
                        },
                        {
                          reason: 'Owner / Management',
                          label: 'Owner / Mgmt',
                          bg: '#eff6ff',
                          activeBg: 'linear-gradient(135deg, #3b82f6, #1d4ed8)',
                          border: '#93c5fd',
                          text: '#1e40af',
                        },
                        {
                          reason: 'Other',
                          label: 'Other',
                          bg: '#f1f5f9',
                          activeBg: 'linear-gradient(135deg, #64748b, #334155)',
                          border: '#cbd5e1',
                          text: '#334155',
                        },
                      ] as const
                    ).map((opt) => {
                      const active = ncvReason === opt.reason;
                      return (
                        <button
                          key={opt.reason}
                          type="button"
                          onClick={() => {
                            setNcvReason(opt.reason);
                            setNcvError('');
                          }}
                          style={{
                            padding: '13px 12px',
                            borderRadius: 12,
                            border: `2px solid ${active ? 'transparent' : opt.border}`,
                            background: active ? opt.activeBg : opt.bg,
                            color: active ? '#fff' : opt.text,
                            fontWeight: 800,
                            fontSize: 13.5,
                            cursor: 'pointer',
                            textAlign: 'left',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            boxShadow: active
                              ? '0 8px 18px rgba(15, 23, 42, 0.18)'
                              : '0 1px 2px rgba(15, 23, 42, 0.05)',
                            transition: 'all 0.15s ease',
                          }}
                        >
                          <span>{opt.label}</span>
                          {active && <Check size={16} strokeWidth={3} />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="field">
                  <span style={{ fontWeight: 700, color: '#334155' }}>Note (Optional)</span>
                  <input
                    type="text"
                    className="input"
                    style={{ padding: '11px 12px', fontSize: 14, borderRadius: 10 }}
                    placeholder="e.g. Evening staff dinner, customer replacement..."
                    value={ncvNote}
                    onChange={(e) => setNcvNote(e.target.value)}
                  />
                </label>

                {role === 'Counter' && appSettings?.requirePinForNcv !== false && (
                  <label className="field">
                    <span style={{ fontWeight: 700, color: '#b91c1c' }}>
                      Manager PIN Required
                    </span>
                    <input
                      type="password"
                      className="input"
                      style={{
                        padding: '11px 12px',
                        fontSize: 15,
                        borderRadius: 10,
                        borderColor: '#fca5a5',
                      }}
                      placeholder="Enter Manager PIN"
                      value={ncvPin}
                      onChange={(e) => {
                        setNcvPin(e.target.value);
                        setNcvError('');
                      }}
                    />
                  </label>
                )}

                {ncvError && (
                  <div
                    className="error-text"
                    style={{
                      background: '#fef2f2',
                      border: '1px solid #fecaca',
                      padding: '8px 12px',
                      borderRadius: 10,
                      fontWeight: 600,
                    }}
                  >
                    <AlertCircle size={15} /> {ncvError}
                  </div>
                )}
              </div>

              {/* Right Side: Staff Multi-Select + Add Staff (shown when Staff Meal is selected) */}
              {ncvReason === 'Staff Meal' && (
                <div
                  style={{
                    background: '#ffffff',
                    borderRadius: 14,
                    border: '1.5px solid #fed7aa',
                    padding: 16,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: '#9a3412' }}>
                        Select Staff Members
                      </div>
                      <div style={{ fontSize: 12, color: '#64748b' }}>
                        Tap one or multiple staff names
                      </div>
                    </div>
                    <span
                      style={{
                        background: ncvSelectedStaff.length > 0 ? '#16a34a' : '#e2e8f0',
                        color: ncvSelectedStaff.length > 0 ? '#fff' : '#475569',
                        padding: '4px 10px',
                        borderRadius: 999,
                        fontSize: 12,
                        fontWeight: 800,
                      }}
                    >
                      {ncvSelectedStaff.length} Selected
                    </span>
                  </div>

                  {/* Multi-select Staff Grid */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(135px, 1fr))',
                      gap: 8,
                      maxHeight: 230,
                      overflowY: 'auto',
                      paddingRight: 2,
                    }}
                  >
                    {allNcvStaffOptions.length === 0 ? (
                      <div
                        className="muted"
                        style={{
                          gridColumn: '1 / -1',
                          padding: 16,
                          textAlign: 'center',
                          background: '#f8fafc',
                          borderRadius: 10,
                          border: '1px dashed #cbd5e1',
                        }}
                      >
                        No staff names found. Add a staff name below.
                      </div>
                    ) : (
                      allNcvStaffOptions.map((staffName, idx) => {
                        const isSelected = ncvSelectedStaff.some(
                          (s) => s.toLowerCase() === staffName.toLowerCase()
                        );
                        const palette = [
                          '#0ea5e9',
                          '#8b5cf6',
                          '#10b981',
                          '#f59e0b',
                          '#ec4899',
                          '#6366f1',
                        ][idx % 6];
                        return (
                          <button
                            key={staffName}
                            type="button"
                            onClick={() => {
                              setNcvSelectedStaff((prev) =>
                                isSelected
                                  ? prev.filter(
                                      (s) => s.toLowerCase() !== staffName.toLowerCase()
                                    )
                                  : [...prev, staffName]
                              );
                              setNcvError('');
                            }}
                            style={{
                              padding: '10px 10px',
                              borderRadius: 11,
                              border: `2px solid ${isSelected ? palette : '#e2e8f0'}`,
                              background: isSelected ? `${palette}18` : '#f8fafc',
                              color: '#0f172a',
                              fontWeight: 700,
                              fontSize: 13,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              textAlign: 'left',
                            }}
                          >
                            <span
                              style={{
                                width: 26,
                                height: 26,
                                borderRadius: '50%',
                                background: isSelected ? palette : '#cbd5e1',
                                color: '#fff',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: 12,
                                fontWeight: 800,
                                flexShrink: 0,
                              }}
                            >
                              {isSelected ? (
                                <Check size={14} strokeWidth={3} />
                              ) : (
                                staffName.charAt(0).toUpperCase()
                              )}
                            </span>
                            <span
                              style={{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {staffName}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>

                  {/* Add New Staff Name */}
                  <div
                    style={{
                      borderTop: '1px solid #f1f5f9',
                      paddingTop: 10,
                      display: 'flex',
                      gap: 8,
                    }}
                  >
                    <input
                      type="text"
                      className="input"
                      style={{ flex: 1, padding: '9px 11px', fontSize: 13.5, borderRadius: 10 }}
                      placeholder="Add staff name (e.g. Piyush, Rahul)..."
                      value={newNcvStaffInput}
                      onChange={(e) => setNewNcvStaffInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomNcvStaff();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={handleAddCustomNcvStaff}
                      style={{
                        whiteSpace: 'nowrap',
                        borderRadius: 10,
                        fontWeight: 700,
                        background: '#fff7ed',
                        borderColor: '#fdba74',
                        color: '#c2410c',
                      }}
                    >
                      <Plus size={15} /> Add
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div
              style={{
                padding: '14px 20px',
                background: '#ffffff',
                borderTop: '1px solid #e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ fontSize: 13, color: '#475569', fontWeight: 600 }}>
                {ncvReason === 'Staff Meal' && ncvSelectedStaff.length > 0 ? (
                  <span>
                    Staff: <strong style={{ color: '#0f172a' }}>{ncvSelectedStaff.join(', ')}</strong>
                  </span>
                ) : (
                  <span>Reason: <strong style={{ color: '#0f172a' }}>{ncvReason}</strong></span>
                )}
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setShowNcvModal(false)}
                  style={{ padding: '10px 18px', fontSize: 14, borderRadius: 10 }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{
                    padding: '10px 22px',
                    fontSize: 15,
                    fontWeight: 800,
                    borderRadius: 10,
                    background: 'linear-gradient(135deg, #ea580c, #dc2626)',
                    border: 'none',
                  }}
                  onClick={async () => {
                    if (ncvReason === 'Staff Meal' && ncvSelectedStaff.length === 0) {
                      setNcvError('Please select at least one staff member (or add a name on the right).');
                      return;
                    }
                    if (role === 'Counter' && appSettings?.requirePinForNcv !== false) {
                      if (!ncvPin.trim() || !(await verifyManagerPin(ncvPin))) {
                        setNcvError('Invalid Manager PIN.');
                        return;
                      }
                    }
                    handleConfirmPayment(
                      [{ mode: 'NCV', amount: 0, reference: ncvReason }],
                      {
                        reason: ncvReason,
                        note: ncvNote,
                        staffNames:
                          ncvReason === 'Staff Meal' ? ncvSelectedStaff : undefined,
                      }
                    );
                  }}
                >
                  Confirm NCV (₹0)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manager PIN Modal for Discount > 10% */}
      {pinModalOpen && (
        <div className="modal-backdrop" onClick={() => setPinModalOpen(false)}>
          <div className="modal-card pin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Manager Approval Required</h3>
            </div>
            <p className="muted">
              Counter limit is {CART_SETTINGS.maxCounterDiscountPct}%. Enter Manager PIN
              to apply {pendingDiscount}% discount.
            </p>
            <input
              type="password"
              className="input"
              placeholder="Enter Manager PIN"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              autoFocus
            />
            {pinError && (
              <div className="error-text">
                <AlertCircle size={14} /> {pinError}
              </div>
            )}
            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setPinModalOpen(false)}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={async () => {
                  if (await verifyManagerPin(pinInput)) {
                    setDiscountPct(pendingDiscount);
                    setPinModalOpen(false);
                    onShowToast(`Manager approved ${pendingDiscount}% discount`);
                  } else {
                    setPinError('Invalid Manager PIN.');
                  }
                }}
              >
                Approve Discount
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Held Bills Drawer */}
      {showHoldDrawer && (
        <div className="modal-backdrop" onClick={() => setShowHoldDrawer(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Recall Bills &amp; Online Orders ({totalRecallCount})</h3>
              <button
                className="icon-btn"
                onClick={() => setShowHoldDrawer(false)}
              >
                ✕
              </button>
            </div>
            {totalRecallCount === 0 ? (
              <p className="muted">No held bills or pending online orders.</p>
            ) : (
              <div className="stack-md">
                {pendingOnlineForRecall.length > 0 && (
                  <div className="stack-sm">
                    <div className="bom-title" style={{ margin: 0 }}>
                      Pending Online Orders ({pendingOnlineForRecall.length})
                    </div>
                    {pendingOnlineForRecall.map((o) => {
                      const custLabel = o.customerName?.trim() || 'Guest';
                      const isPayAtCounter = /pending|unpaid|pay at counter/i.test(
                        o.paidSignal || ''
                      );
                      return (
                        <div key={o.id} className="held-row">
                          <div>
                            <strong>
                              {o.orderNo} • {custLabel}
                            </strong>
                            <div className="muted" style={{ fontSize: 12 }}>
                              {o.items.reduce((s, i) => s + i.qty, 0)} items •{' '}
                              {formatCurrency(o.totalAmount)} •{' '}
                              <span
                                style={{
                                  color: isPayAtCounter ? '#b45309' : '#15803d',
                                  fontWeight: 600,
                                }}
                              >
                                {o.paidSignal}
                              </span>
                            </div>
                          </div>
                          <div className="row-actions">
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={() => {
                                loadOnlineOrderToBilling(o.id);
                                setShowHoldDrawer(false);
                                onShowToast(`Recalled ${o.orderNo} (${custLabel})`);
                              }}
                            >
                              <Play size={14} /> Recall
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {heldBills.length > 0 && (
                  <div className="stack-sm">
                    <div className="bom-title" style={{ margin: 0 }}>
                      Held Bills ({heldBills.length})
                    </div>
                    {heldBills.map((h) => (
                      <div key={h.id} className="held-row">
                        <div>
                          <strong>{h.label}</strong>
                          <div className="muted">
                            {h.items.reduce((s, i) => s + i.qty, 0)} items •{' '}
                            {new Date(h.createdAt).toLocaleTimeString('en-IN')}
                          </div>
                        </div>
                        <div className="row-actions">
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => {
                              recallHeldBill(h.id);
                              setShowHoldDrawer(false);
                              onShowToast(`Recalled ${h.label}`);
                            }}
                          >
                            <Play size={14} /> Recall
                          </button>
                          <button
                            className="icon-btn danger"
                            onClick={() => deleteHeldBill(h.id)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Live 2nd Screen Preview Modal (Hold Eye button to view, release to close) */}
      {showSecondScreenPreview && (
        <div
          className="modal-backdrop"
          style={{ pointerEvents: 'none', padding: '16px' }}
        >
          <div
            className="modal-card"
            style={{
              width: 'min(96vw, 1360px)',
              maxWidth: '96vw',
              height: '90vh',
              maxHeight: '90vh',
              padding: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div className="modal-header" style={{ marginBottom: 0 }}>
              <div className="row-actions" style={{ gap: 8 }}>
                <Eye size={16} />
                <h3 style={{ margin: 0 }}>2nd Screen Live Preview</h3>
                <span className="muted" style={{ fontSize: 12 }}>(Release Eye button to close)</span>
              </div>
              <div className="row-actions" style={{ gap: 8 }}>
                <div className="period-tabs">
                  <button
                    type="button"
                    className={`period-tab ${!secondScreenFull ? 'active' : ''}`}
                    onClick={() => setSecondScreenSize(false)}
                  >
                    Compact
                  </button>
                  <button
                    type="button"
                    className={`period-tab ${secondScreenFull ? 'active' : ''}`}
                    onClick={() => setSecondScreenSize(true)}
                  >
                    Full Screen
                  </button>
                </div>
              </div>
            </div>
            <div
              style={{
                width: '100%',
                flex: 1,
                minHeight: 0,
                borderRadius: 10,
                overflow: 'hidden',
                border: '1px solid var(--border)',
                background: '#0f172a',
              }}
            >
              <iframe
                title="2nd Screen Live Preview"
                src={`${window.location.origin}/?customer-display=1&cart=${encodeURIComponent(activeCounterId)}`}
                style={{ width: '100%', height: '100%', border: 'none' }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
