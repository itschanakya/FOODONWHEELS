import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  MapPin,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  UserCheck,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { usePos } from '../store/PosContext';
import type { OnlineOrderStatus } from '../types';
import { formatCurrency, formatDateTime } from '../utils/inventory';
import { downloadCustomerBillPdf } from '../utils/pdfBill';

interface CustomerMobilePortalProps {
  onClose?: () => void;
  onOrderPlaced: (orderNo: string, paidSignal: string) => void;
  standalone?: boolean;
  initialCart?: Record<string, number>;
}

const ORDER_STEPS: OnlineOrderStatus[] = [
  'New',
  'Accepted',
  'Preparing',
  'Ready',
  'Dispatched',
  'Delivered',
];

const CUST_STORAGE_KEY = 'frostbyte_customer_profile_v1';
const ACTIVE_ORDER_STORAGE_KEY = 'frostbyte_customer_active_order_v1';

export const CustomerMobilePortal: React.FC<CustomerMobilePortalProps> = ({
  onClose,
  onOrderPlaced,
  standalone = false,
  initialCart,
}) => {
  const {
    menuItems,
    onlineOrders,
    bills,
    customers,
    locations,
    activeCounterId,
    appSettings,
    placeOnlineOrder,
    addCustomer,
  } = usePos();

  const dedicatedCartId =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('cart')?.trim() || ''
      : '';
  const targetCounterId = dedicatedCartId || activeCounterId;

  const activeCounterName =
    locations.find((l) => l.id === targetCounterId)?.name ?? 'Counter A';
  const trimmedCounterName = activeCounterName.split(' (')[0];

  const DEFAULT_GEOTAG_URL = 'https://maps.google.com/?q=12.9716,77.6412';

  const savedProfile = (() => {
    try {
      const raw = localStorage.getItem(CUST_STORAGE_KEY);
      return raw
        ? (JSON.parse(raw) as {
            name?: string;
            phone?: string;
            email?: string;
            address?: string;
            geotagUrl?: string;
            registered?: boolean;
          })
        : null;
    } catch {
      return null;
    }
  })();

  const [mode, setMode] = useState<'Pickup' | 'Delivery'>('Pickup');
  const [search, setSearch] = useState('');
  const [dietFilter, setDietFilter] = useState<'all' | 'veg' | 'nonveg'>('all');
  const [cat, setCat] = useState<string>('All');
  const [cart, setCart] = useState<Record<string, number>>(() =>
    initialCart ? { ...initialCart } : {}
  );
  const [view, setView] = useState<'menu' | 'checkout' | 'tracker' | 'register'>(() =>
    initialCart && Object.values(initialCart).some((q) => q > 0) ? 'checkout' : 'menu'
  );
  const [isRegistered, setIsRegistered] = useState<boolean>(
    Boolean(
      savedProfile?.registered ??
        (savedProfile?.name && savedProfile?.phone && savedProfile?.email)
    )
  );
  const [justPlacedOrderNo, setJustPlacedOrderNo] = useState<string | null>(null);

  const [custName, setCustName] = useState(savedProfile?.name || '');
  const [custPhone, setCustPhone] = useState(savedProfile?.phone || '');
  const [custEmail, setCustEmail] = useState(savedProfile?.email || '');
  const [atCartOrTakeaway, setAtCartOrTakeaway] = useState(
    savedProfile?.address === 'At Cart / Takeaway'
  );
  const [custAddr, setCustAddr] = useState(
    savedProfile?.address || ''
  );
  const [custOptIn, setCustOptIn] = useState(true);
  const [regError, setRegError] = useState('');
  const [geotagUrl, setGeotagUrl] = useState(
    savedProfile?.geotagUrl || DEFAULT_GEOTAG_URL
  );
  const [locating, setLocating] = useState(false);
  const [activeOrderId, setActiveOrderId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(ACTIVE_ORDER_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [rating, setRating] = useState<number>(0);
  const [ratingSubmitted, setRatingSubmitted] = useState(false);
  const [showCrackers, setShowCrackers] = useState(false);
  const [showBillModal, setShowBillModal] = useState(false);
  const [compliments, setCompliments] = useState<string[]>(['⚡ Fast Served']);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const frozenAtRef = React.useRef<Record<string, number>>({});

  // Auto-save entered customer details (name, phone, address, geotag) as default
  useEffect(() => {
    const hasDetails =
      custName.trim() !== '' ||
      custPhone.trim() !== '' ||
      custEmail.trim() !== '' ||
      custAddr.trim() !== '' ||
      atCartOrTakeaway ||
      geotagUrl !== DEFAULT_GEOTAG_URL;
    if (!hasDetails) return;
    try {
      localStorage.setItem(
        CUST_STORAGE_KEY,
        JSON.stringify({
          name: custName,
          phone: custPhone,
          email: custEmail,
          address: atCartOrTakeaway ? 'At Cart / Takeaway' : custAddr,
          geotagUrl,
          registered: isRegistered,
        })
      );
    } catch {
      // ignore
    }
  }, [custName, custPhone, custEmail, custAddr, atCartOrTakeaway, geotagUrl, isRegistered]);

  const liveMenu = useMemo(
    () => menuItems.filter((m) => m.status === 'Live'),
    [menuItems]
  );

  const topCategories = useMemo(() => {
    const preferredOrder = [
      'Burgers',
      'Fries & Sides',
      'Wraps',
      'Paninis',
      'Sandwiches',
      'Momos',
      'Biryani',
      'Beverages',
      'Combos',
    ];
    const present: string[] = Array.from(new Set(liveMenu.map((m) => m.category)));
    const ordered = [
      ...preferredOrder.filter((c) => present.includes(c)),
      ...present.filter((c) => !preferredOrder.includes(c)),
    ];
    const specialTabs: string[] = ['All'];
    if (liveMenu.some((m) => m.tag === "Today's Special")) {
      specialTabs.push("Today's Special");
    }
    if (liveMenu.some((m) => m.tag === 'Offer')) {
      specialTabs.push('Offers');
    }
    return [...specialTabs, ...ordered];
  }, [liveMenu]);

  const filteredMenu = useMemo(() => {
    return liveMenu.filter((m) => {
      if (dietFilter === 'veg' && !m.isVeg) return false;
      if (dietFilter === 'nonveg' && m.isVeg) return false;
      if (search && !m.name.toLowerCase().includes(search.toLowerCase()))
        return false;
      if (cat === "Today's Special") return m.tag === "Today's Special";
      if (cat === 'Offers') return m.tag === 'Offer';
      if (cat !== 'All') return m.category === cat;
      return true;
    });
  }, [liveMenu, dietFilter, search, cat]);

  const groupedMenu = useMemo(() => {
    const map = new Map<string, typeof filteredMenu>();
    for (const item of filteredMenu) {
      const list = map.get(item.category);
      if (list) list.push(item);
      else map.set(item.category, [item]);
    }
    return Array.from(map.entries()).map(([category, items]) => ({
      category,
      items,
    }));
  }, [filteredMenu]);

  const cartLines = useMemo(() => {
    return Object.entries(cart)
      .filter(([, q]) => q > 0)
      .map(([id, qty]) => {
        const item = liveMenu.find((m) => m.id === id)!;
        return { item, qty, lineTotal: item ? item.price * qty : 0 };
      })
      .filter((x) => Boolean(x.item));
  }, [cart, liveMenu]);

  const totalQty = cartLines.reduce((s, l) => s + l.qty, 0);
  const subtotal = cartLines.reduce((s, l) => s + l.lineTotal, 0);
  const gstTotal = cartLines.reduce(
    (s, l) => s + (l.lineTotal * l.item.gstRate) / 100,
    0
  );
  const grandTotal = Number((subtotal + gstTotal).toFixed(2));

  const trackedOrder = useMemo(() => {
    if (activeOrderId) {
      const byId = onlineOrders.find((o) => o.id === activeOrderId);
      if (byId) return byId;
    }
    const cleanPhone = custPhone.replace(/\D/g, '');
    if (cleanPhone.length >= 10) {
      return onlineOrders.find(
        (o) =>
          o.customerPhone === cleanPhone &&
          o.status !== 'Delivered' &&
          o.status !== 'Rejected'
      );
    }
    return undefined;
  }, [activeOrderId, onlineOrders, custPhone]);

  useEffect(() => {
    if (view !== 'tracker') return;
    if (trackedOrder && (trackedOrder.status === 'Delivered' || trackedOrder.status === 'Rejected')) {
      return;
    }
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [view, trackedOrder?.status]);

  const handleCaptureGeotag = () => {
    if (!navigator.geolocation) {
      setGeotagUrl('https://maps.google.com/?q=12.9716,77.6412');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        setGeotagUrl(`https://maps.google.com/?q=${lat},${lng}`);
        setLocating(false);
      },
      () => {
        // Fallback to Cart Indiranagar coordinates if permission denied
        setGeotagUrl('https://maps.google.com/?q=12.9716,77.6412');
        setLocating(false);
      },
      { timeout: 5000 }
    );
  };

  const handleRegisterCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = custPhone.replace(/\D/g, '');
    if (!custName.trim()) {
      setRegError('Please enter your name.');
      return;
    }
    if (clean.length < 10) {
      setRegError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (!custEmail.trim() || !custEmail.includes('@')) {
      setRegError('Please enter a valid email address.');
      return;
    }
    const finalAddr = atCartOrTakeaway
      ? 'At Cart / Takeaway'
      : custAddr.trim() || 'At Cart / Takeaway';
    setRegError('');
    if (atCartOrTakeaway) setMode('Pickup');
    addCustomer(custName.trim(), clean, custOptIn, custEmail.trim(), finalAddr);
    setIsRegistered(true);
    try {
      localStorage.setItem(
        CUST_STORAGE_KEY,
        JSON.stringify({
          name: custName.trim(),
          phone: clean,
          email: custEmail.trim(),
          address: finalAddr,
          geotagUrl,
          registered: true,
        })
      );
    } catch {
      // ignore
    }
    if (justPlacedOrderNo) {
      setJustPlacedOrderNo(null);
      setView('tracker');
    } else {
      setView('menu');
    }
  };

  const handleRateOrder = (stars: number) => {
    setRating(stars);
    setRatingSubmitted(true);
    if (stars === 5) {
      setShowCrackers(true);
      setTimeout(() => setShowCrackers(false), 3800);
    }
  };

  const handlePayNow = (payMode: 'upi' | 'counter' = 'upi') => {
    if (cartLines.length === 0) return;
    const created = placeOnlineOrder({
      source: 'Website',
      counterId: targetCounterId,
      customerName: custName,
      customerPhone: custPhone,
      customerEmail: custEmail,
      deliveryAddress:
        atCartOrTakeaway || mode === 'Pickup'
          ? 'At Cart / Takeaway'
          : custAddr.trim() || 'Local Delivery',
      geotagUrl,
      paidSignal:
        payMode === 'counter'
          ? 'Pay at Counter (Pending)'
          : 'Online UPI Paid',
      items: cartLines.map((l) => ({ menuItemId: l.item.id, qty: l.qty })),
    });
    setCart({});
    setActiveOrderId(created.id);
    try {
      localStorage.setItem(ACTIVE_ORDER_STORAGE_KEY, created.id);
    } catch {
      // ignore
    }
    onOrderPlaced(created.orderNo, created.paidSignal);
    if (!isRegistered) {
      setJustPlacedOrderNo(created.orderNo);
      setView('register');
    } else {
      setView('tracker');
    }
  };

  const upiParams = `pa=${encodeURIComponent(
    appSettings.upiId
  )}&pn=${encodeURIComponent(
    appSettings.payeeName
  )}&am=${grandTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
    'Food on Wheels Order'
  )}`;
  const gpayLink = `tez://upi/pay?${upiParams}`;
  const phonepeLink = `phonepe://pay?${upiParams}`;
  const anyUpiLink = `upi://pay?${upiParams}`;

  const phoneContent = (
    <div
      className={`${standalone ? 'mob-phone standalone' : 'mob-phone'}${showBillModal ? ' no-print' : ''}`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Dynamic Island / Top Bar */}
      <div className="mob-header">
        {view === 'menu' ? (
          <div className="mob-brand-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <BrandLogo height={30} withTagline={false} />
              <div style={{ minWidth: 0 }}>
                <div className="mob-brand-title">Food on Wheels — {trimmedCounterName}</div>
                <div className="mob-brand-meta">
                <span className="mob-rating">
                  <Star size={11} fill="#fff" /> 4.8
                </span>
                <span>
                  <Clock size={11} /> 15 mins
                </span>
                <a
                  href="https://maps.google.com/?q=12.9716,77.6412"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    color: '#93c5fd',
                    textDecoration: 'underline',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                  }}
                >
                  <MapPin size={11} /> Indiranagar Map
                </a>
              </div>
              </div>
            </div>
            <div className="row-actions">
              <button
                className="mob-close-btn"
                style={{ width: 'auto', padding: '0 9px', fontSize: 11, gap: 4, display: 'inline-flex' }}
                onClick={() => setView('register')}
                title="Customer Profile / Registration"
              >
                <UserCheck size={13} />
                <span>{custName ? custName.split(' ')[0] : 'Register'}</span>
              </button>
              {!standalone && onClose && (
                <button className="mob-close-btn" onClick={onClose}>
                  <X size={16} />
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="mob-brand-row">
            <button
              className="mob-back-btn"
              onClick={() => {
                if (view === 'register' && justPlacedOrderNo) {
                  setJustPlacedOrderNo(null);
                  setView('tracker');
                } else {
                  setView('menu');
                }
              }}
            >
              <ArrowLeft size={16} />
              <span>
                {view === 'checkout'
                  ? 'Order Summary'
                  : view === 'register'
                  ? 'Customer Registration'
                  : 'Track Order'}
              </span>
            </button>
            {!standalone && onClose && (
              <button className="mob-close-btn" onClick={onClose}>
                <X size={16} />
              </button>
            )}
          </div>
        )}

          {view === 'menu' && (
            <div className="mob-mode-toggle">
              <button
                className={mode === 'Pickup' ? 'active' : ''}
                onClick={() => setMode('Pickup')}
              >
                Self-Pickup (No Fee)
              </button>
              <button
                className={mode === 'Delivery' ? 'active' : ''}
                onClick={() => setMode('Delivery')}
              >
                Local Delivery
              </button>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="mob-body">
          {view === 'register' && (
            <form
              onSubmit={handleRegisterCustomer}
              className="stack-md"
              style={{ padding: 14 }}
            >
              {justPlacedOrderNo && (
                <div
                  className="mob-live-banner"
                  style={{ marginBottom: 0, cursor: 'default' }}
                >
                  <div className="row-actions">
                    <CheckCircle2 size={16} />
                    <span>
                      Order <strong>{justPlacedOrderNo}</strong> placed! Register below to earn points &amp; track live.
                    </span>
                  </div>
                </div>
              )}

              {/* Persuasive VIP Hero Banner */}
              <div className="mob-vip-hero">
                <div className="mob-vip-badge">✨ FOOD ON WHEELS • VIP CLUB</div>
                <h3 className="mob-vip-title">
                  Unlock Free Bites &amp; VIP Offers!
                </h3>
                <p className="mob-vip-sub">
                  Takes 10 seconds — get rewarded on every order!
                </p>
                <div className="mob-vip-perks">
                  <div className="mob-vip-perk">
                    <span className="mob-vip-perk-ico">🎁</span>
                    <div>
                      <strong>1 Pt / ₹100</strong>
                      <span>Cashback points</span>
                    </div>
                  </div>
                  <div className="mob-vip-perk">
                    <span className="mob-vip-perk-ico">🔥</span>
                    <div>
                      <strong>Flash Deals</strong>
                      <span>VIP-only combos</span>
                    </div>
                  </div>
                  <div className="mob-vip-perk">
                    <span className="mob-vip-perk-ico">⚡</span>
                    <div>
                      <strong>1-Tap Order</strong>
                      <span>Saved address</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mob-card-box mob-reg-card stack-sm">
                <label className="field">
                  <span>Full Name *</span>
                  <input
                    className="input input-sm"
                    placeholder="e.g. Rohan Kapoor"
                    value={custName}
                    onChange={(e) => setCustName(e.target.value)}
                  />
                </label>

                <label className="field">
                  <span>Mobile / WhatsApp Number *</span>
                  <input
                    type="tel"
                    className="input input-sm"
                    placeholder="10-digit mobile number"
                    value={custPhone}
                    onChange={(e) => setCustPhone(e.target.value)}
                  />
                </label>

                <label className="field">
                  <span>Email Address *</span>
                  <input
                    type="email"
                    className="input input-sm"
                    placeholder="you@example.com"
                    value={custEmail}
                    onChange={(e) => setCustEmail(e.target.value)}
                  />
                </label>

                <label className="mob-optin-box" style={{ background: '#f8fafc', borderColor: '#cbd5e1' }}>
                  <input
                    type="checkbox"
                    checked={atCartOrTakeaway}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setAtCartOrTakeaway(checked);
                      if (checked) setMode('Pickup');
                    }}
                  />
                  <span>
                    <strong>At Cart / Takeaway</strong> (I am at the cart — no delivery address needed)
                  </span>
                </label>

                {!atCartOrTakeaway && (
                  <label className="field">
                    <span>Delivery Address (Hostel / Flat / Street)</span>
                    <input
                      className="input input-sm"
                      placeholder="e.g. Hostel Room 204 / Flat 3B, Street..."
                      value={custAddr}
                      onChange={(e) => setCustAddr(e.target.value)}
                    />
                  </label>
                )}

                <label className="mob-optin-box">
                  <input
                    type="checkbox"
                    checked={custOptIn}
                    onChange={(e) => setCustOptIn(e.target.checked)}
                  />
                  <span>
                    <strong>Yes!</strong> Send me Today&apos;s Special &amp; VIP Combo deals on WhatsApp
                  </span>
                </label>

                {regError && <div className="error-text">{regError}</div>}

                <button type="submit" className="btn mob-vip-cta">
                  {justPlacedOrderNo
                    ? 'Register & Track Order →'
                    : 'Join VIP Club & Browse Menu →'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ color: '#64748b' }}
                  onClick={() => {
                    if (justPlacedOrderNo) {
                      setJustPlacedOrderNo(null);
                      setView('tracker');
                    } else {
                      setView('menu');
                    }
                  }}
                >
                  {justPlacedOrderNo
                    ? 'Skip for now & Track Order'
                    : 'Skip for now (order as guest)'}
                </button>
              </div>
              {(() => {
                const existing = customers.find(
                  (c) => c.phone === custPhone.replace(/\D/g, '')
                );
                if (!existing) return null;
                return (
                  <div className="mob-vip-member-card">
                    <div>
                      <div className="mob-vip-member-kicker">Welcome back, {existing.name}!</div>
                      <div className="mob-vip-member-sub">{existing.visitCount} orders completed</div>
                    </div>
                    <div className="mob-vip-member-pts">
                      <strong>{existing.points}</strong>
                      <span>PTS</span>
                    </div>
                  </div>
                );
              })()}
            </form>
          )}

          {view === 'menu' && (
            <>
              {/* Active Order Banner if exists */}
              {trackedOrder && (
                <button
                  className="mob-live-banner"
                  onClick={() => setView('tracker')}
                >
                  <div className="row-actions">
                    <CheckCircle2 size={16} />
                    <span>
                      Order <strong>{trackedOrder.orderNo}</strong> is{' '}
                      <strong>{trackedOrder.status}</strong>
                    </span>
                  </div>
                  <span style={{ fontSize: 11, fontWeight: 700 }}>
                    Track &rarr;
                  </span>
                </button>
              )}

              {/* Search + Veg / Non-Veg Switch */}
              <div className="mob-search-row">
                <div className="mob-search-box">
                  <Search size={14} />
                  <input
                    placeholder="Search burgers, fries, shakes..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <div className="mob-diet-switch" role="group" aria-label="Veg or Non-Veg filter">
                  <button
                    type="button"
                    className={`mob-diet-btn veg ${dietFilter === 'veg' ? 'active' : ''}`}
                    onClick={() =>
                      setDietFilter((d) => (d === 'veg' ? 'all' : 'veg'))
                    }
                    title="Veg Only"
                    aria-pressed={dietFilter === 'veg'}
                  >
                    <span className="fssai-mark veg" style={{ marginTop: 0 }} />
                  </button>
                  <button
                    type="button"
                    className={`mob-diet-btn nonveg ${dietFilter === 'nonveg' ? 'active' : ''}`}
                    onClick={() =>
                      setDietFilter((d) => (d === 'nonveg' ? 'all' : 'nonveg'))
                    }
                    title="Non-Veg Only"
                    aria-pressed={dietFilter === 'nonveg'}
                  >
                    <span className="fssai-mark nonveg" style={{ marginTop: 0 }} />
                  </button>
                </div>
              </div>

              {/* Offer Strip */}
              <div className="mob-promo-strip">
                <Sparkles size={14} />
                <span>
                  Earn <strong>1 Loyalty Point</strong> per ₹100 • Combos{' '}
                  <strong>Save ₹20</strong>
                </span>
              </div>

              {/* Top Menu Bar (Sticky Categories) */}
              <div className="mob-cat-scroll" role="tablist" aria-label="Menu categories">
                {topCategories.map((c) => (
                  <button
                    key={c}
                    role="tab"
                    aria-selected={cat === c}
                    className={`mob-cat-pill ${cat === c ? 'active' : ''}`}
                    onClick={() => setCat(c)}
                  >
                    {c}
                  </button>
                ))}
              </div>

              {/* Sub-Menu List Grouped by Category */}
              <div className="mob-list">
                {groupedMenu.length === 0 ? (
                  <div className="mob-card-box" style={{ textAlign: 'center', color: '#64748b', padding: 20 }}>
                    No items found. Try clearing your search or filter.
                  </div>
                ) : (
                  groupedMenu.map((group) => (
                    <div key={group.category} className="mob-submenu-group">
                      <div className="mob-submenu-head">
                        <span>{group.category}</span>
                        <span className="mob-submenu-count">{group.items.length}</span>
                      </div>
                      <div className="mob-submenu-items">
                        {group.items.map((m) => {
                          const qty = cart[m.id] || 0;
                          return (
                            <div key={m.id} className="mob-dish-card">
                              <div className="mob-dish-left">
                                <div className="row-actions">
                                  <span
                                    className={`fssai-mark ${
                                      m.isVeg ? 'veg' : 'nonveg'
                                    }`}
                                    style={{ marginTop: 0 }}
                                  />
                                  {m.tag && (
                                    <span
                                      className={`mob-tag ${
                                        m.tag === "Today's Special"
                                          ? 'special'
                                          : 'offer'
                                      }`}
                                    >
                                      {m.tag === "Today's Special"
                                        ? "★ Today's Special"
                                        : `⚡ ${m.offerText || 'Offer'}`}
                                    </span>
                                  )}
                                </div>
                                <div className="mob-dish-name">{m.name}</div>
                                <div className="mob-dish-price">
                                  {formatCurrency(m.price)}
                                </div>
                                <div className="mob-dish-cat">{m.category}</div>
                              </div>

                              <div className="mob-dish-right">
                                {m.image && (
                                  <img
                                    src={m.image}
                                    alt={m.name}
                                    className="mob-dish-img"
                                  />
                                )}
                                <div className="mob-add-float">
                                  {qty === 0 ? (
                                    <button
                                      className="mob-add-btn"
                                      onClick={() =>
                                        setCart((p) => ({ ...p, [m.id]: 1 }))
                                      }
                                    >
                                      ADD +
                                    </button>
                                  ) : (
                                    <div className="mob-stepper">
                                      <button
                                        onClick={() =>
                                          setCart((p) => ({
                                            ...p,
                                            [m.id]: Math.max(0, (p[m.id] || 0) - 1),
                                          }))
                                        }
                                      >
                                        <Minus size={12} />
                                      </button>
                                      <span>{qty}</span>
                                      <button
                                        onClick={() =>
                                          setCart((p) => ({
                                            ...p,
                                            [m.id]: (p[m.id] || 0) + 1,
                                          }))
                                        }
                                      >
                                        <Plus size={12} />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}

          {view === 'checkout' && (
            <div className="stack-md" style={{ padding: 12 }}>
              <div className="mob-card-box">
                <div className="bom-title">Items in Your Bag</div>
                {cartLines.map(({ item, qty, lineTotal }) => (
                  <div key={item.id} className="mob-cart-row">
                    <div className="row-actions">
                      <span
                        className={`fssai-mark ${
                          item.isVeg ? 'veg' : 'nonveg'
                        }`}
                        style={{ marginTop: 0 }}
                      />
                      <span style={{ fontWeight: 600, fontSize: 13 }}>
                        {item.name}
                      </span>
                    </div>
                    <div className="row-actions">
                      <div className="qty-stepper compact">
                        <button
                          onClick={() =>
                            setCart((p) => ({
                              ...p,
                              [item.id]: Math.max(0, qty - 1),
                            }))
                          }
                        >
                          <Minus size={11} />
                        </button>
                        <span>{qty}</span>
                        <button
                          onClick={() =>
                            setCart((p) => ({ ...p, [item.id]: qty + 1 }))
                          }
                        >
                          <Plus size={11} />
                        </button>
                      </div>
                      <strong style={{ minWidth: 50, textAlign: 'right' }}>
                        {formatCurrency(lineTotal)}
                      </strong>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mob-card-box">
                <div className="bom-title">Bill Details</div>
                <div className="split-stat">
                  <span>Item Total</span>
                  <span>{formatCurrency(subtotal)}</span>
                </div>
                <div className="split-stat">
                  <span>Taxes (CGST + SGST)</span>
                  <span>{formatCurrency(Number(gstTotal.toFixed(2)))}</span>
                </div>
                <div className="split-stat" style={{ borderBottom: 'none' }}>
                  <strong>To Pay</strong>
                  <strong>{formatCurrency(grandTotal)}</strong>
                </div>
              </div>

              <div className="mob-card-box stack-sm">
                <div className="bom-title">Contact, Address &amp; Geotag ({mode})</div>
                <input
                  className="input input-sm"
                  placeholder="Full Name"
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                />
                <input
                  className="input input-sm"
                  placeholder="10-digit WhatsApp Number"
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                />
                <input
                  className="input input-sm"
                  placeholder="Delivery / Pickup Address"
                  value={custAddr}
                  onChange={(e) => setCustAddr(e.target.value)}
                />
                <div className="mob-geotag-row">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleCaptureGeotag}
                  >
                    <MapPin size={13} />
                    {locating ? 'Locating GPS...' : 'Pin GPS Geotag'}
                  </button>
                  <a
                    href={geotagUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="geotag-link"
                  >
                    Open Map Pin &rarr;
                  </a>
                </div>
              </div>

              <div className="mob-card-box stack-sm">
                <div className="bom-title">Pay Online via UPI App</div>
                <div className="mob-upi-links">
                  <a
                    href={phonepeLink}
                    className="mob-upi-btn phonepe"
                    onClick={() => handlePayNow('upi')}
                  >
                    PhonePe
                  </a>
                  <a
                    href={gpayLink}
                    className="mob-upi-btn gpay"
                    onClick={() => handlePayNow('upi')}
                  >
                    GPay
                  </a>
                  <a
                    href={anyUpiLink}
                    className="mob-upi-btn upi"
                    onClick={() => handlePayNow('upi')}
                  >
                    Paytm / UPI
                  </a>
                </div>
                <div className="muted">
                  Tapping PhonePe / GPay opens the UPI app for{' '}
                  <strong>{formatCurrency(grandTotal)}</strong> and places your order.
                </div>
                <div style={{ borderTop: '1px dashed var(--border)', paddingTop: 10, marginTop: 4 }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ width: '100%' }}
                    onClick={() => handlePayNow('counter')}
                  >
                    Order Now &amp; Pay at Counter ({formatCurrency(grandTotal)})
                  </button>
                  <div className="muted" style={{ fontSize: 11, marginTop: 4, textAlign: 'center' }}>
                    At the cart? Place your order now and pay Cash/UPI at the counter.
                  </div>
                </div>
              </div>
            </div>
          )}

          {view === 'tracker' && trackedOrder && (() => {
            const isPickupOrder = /at cart|takeaway|self-pickup/i.test(
              trackedOrder.deliveryAddress || ''
            );
            const steps = isPickupOrder
              ? ORDER_STEPS.filter((s) => s !== 'Dispatched')
              : ORDER_STEPS;
            const currentIdx = steps.indexOf(trackedOrder.status);
            const progressPct =
              trackedOrder.status === 'Rejected' || currentIdx < 0
                ? 0
                : Math.round((currentIdx / Math.max(1, steps.length - 1)) * 100);
            const cleanTrackedPhone = (trackedOrder.customerPhone || '').replace(/\D/g, '');
            const isGuestOrder =
              cleanTrackedPhone.length < 10 ||
              cleanTrackedPhone === '9800000000' ||
              /^(guest|online customer)$/i.test((trackedOrder.customerName || '').trim());
            const pointsEarned = isGuestOrder
              ? 0
              : Math.floor(trackedOrder.totalAmount / 100);
            const customerRecord = customers.find(
              (c) => c.phone === trackedOrder.customerPhone
            );
            const isServed = trackedOrder.status === 'Delivered';
            if ((isServed || trackedOrder.status === 'Rejected') && !frozenAtRef.current[trackedOrder.id]) {
              frozenAtRef.current[trackedOrder.id] = trackedOrder.servedAt
                ? new Date(trackedOrder.servedAt).getTime()
                : nowMs;
            }
            const endMs = trackedOrder.servedAt
              ? new Date(trackedOrder.servedAt).getTime()
              : isServed || trackedOrder.status === 'Rejected'
              ? frozenAtRef.current[trackedOrder.id] ?? nowMs
              : nowMs;
            const elapsedMs = Math.max(0, endMs - new Date(trackedOrder.createdAt).getTime());
            const elapsedSec = Math.floor(elapsedMs / 1000);
            const mins = Math.floor(elapsedSec / 60);
            const secs = elapsedSec % 60;
            const timeLabel =
              mins > 0 ? `${mins}m ${String(secs).padStart(2, '0')}s` : `${secs}s`;
            const speedCompliment =
              elapsedSec <= 300
                ? '⚡ Lightning Fast Service!'
                : elapsedSec <= 720
                ? '🚀 Super Quick Service!'
                : '🔥 Freshly Prepared!';

            return (
            <div className="stack-sm mob-tracker-wrap" style={{ padding: isServed ? 10 : 14, position: 'relative' }}>
              {/* 5/5 Crackers / Fireworks Overlay */}
              {showCrackers && (
                <div className="mob-crackers-overlay" aria-hidden="true">
                  {Array.from({ length: 28 }).map((_, i) => (
                    <span
                      key={i}
                      className="mob-cracker-particle"
                      style={
                        {
                          '--angle': `${(i * 360) / 28}deg`,
                          '--dist': `${65 + (i % 4) * 28}px`,
                          '--delay': `${(i % 5) * 0.08}s`,
                          '--hue': `${(i * 47) % 360}`,
                        } as React.CSSProperties
                      }
                    />
                  ))}
                  {Array.from({ length: 18 }).map((_, i) => (
                    <span
                      key={`b-${i}`}
                      className="mob-cracker-particle second"
                      style={
                        {
                          '--angle': `${(i * 360) / 18 + 10}deg`,
                          '--dist': `${45 + (i % 3) * 32}px`,
                          '--delay': `${0.35 + (i % 4) * 0.08}s`,
                          '--hue': `${(i * 63 + 120) % 360}`,
                        } as React.CSSProperties
                      }
                    />
                  ))}
                </div>
              )}

              <div className={`mob-tracker-hero ${isServed ? 'served compact' : ''}`}>
                <div className="mob-live-pill">
                  <span className="mob-live-dot" />
                  <span>
                    {isServed
                      ? `SERVED IN ${timeLabel}`
                      : `LIVE • ⏱ ${timeLabel}`}
                  </span>
                </div>

                <div className={`mob-status-orb ${trackedOrder.status.toLowerCase()} ${isServed ? 'compact' : ''}`}>
                  {trackedOrder.status === 'Rejected' ? (
                    '✕'
                  ) : isServed ? (
                    '🎉'
                  ) : trackedOrder.status === 'Ready' ? (
                    '🔔'
                  ) : trackedOrder.status === 'Preparing' ? (
                    '👨‍🍳'
                  ) : trackedOrder.status === 'Dispatched' ? (
                    '🛵'
                  ) : (
                    <CheckCircle2 size={30} />
                  )}
                </div>

                <h3>
                  {trackedOrder.status === 'Rejected'
                    ? 'Order Cancelled / Rejected'
                    : isServed
                    ? isPickupOrder
                      ? 'Order Served!'
                      : 'Order Delivered!'
                    : trackedOrder.status === 'Dispatched'
                    ? 'Out for Delivery!'
                    : trackedOrder.status === 'Ready'
                    ? isPickupOrder
                      ? 'Your order is ready — please collect from counter!'
                      : 'Order is Ready!'
                    : trackedOrder.status === 'Preparing'
                    ? 'Kitchen is Preparing Your Order'
                    : trackedOrder.status === 'Accepted'
                    ? 'Order Accepted by Counter!'
                    : /pending|unpaid/i.test(trackedOrder.paidSignal)
                    ? 'Order Placed — Pay at Counter'
                    : 'Order Placed — Waiting for Accept'}
                </h3>
                <div className="muted" style={{ fontSize: 11.5 }}>
                  {trackedOrder.orderNo} • {trackedOrder.paidSignal}
                  {trackedOrder.billNo ? ` • Bill ${trackedOrder.billNo}` : ''}
                </div>
                {/pending|unpaid/i.test(trackedOrder.paidSignal) && trackedOrder.status === 'New' && (
                  <div style={{ fontSize: 12, color: '#b45309', marginTop: 4, fontWeight: 600 }}>
                    Please pay at the counter. Counter manager will confirm payment &amp; accept your order.
                  </div>
                )}
                {trackedOrder.status === 'Ready' && isPickupOrder && (
                  <div className="mob-collect-banner">
                    🔔 Your order is ready! Please collect it from the counter.
                  </div>
                )}
                <div className="mob-tracker-amt" style={isServed ? { fontSize: 20, marginTop: 4 } : undefined}>
                  {formatCurrency(trackedOrder.totalAmount)}
                </div>
              </div>

              {/* Thank You + Points Earned + 5-Star Rating Card when Served */}
              {isServed ? (
                <>
                  <div className="mob-served-card compact">
                    <div className="mob-thankyou-title">
                      💛 Thank You for Dining with Food on Wheels!
                    </div>
                    <p className="mob-thankyou-msg">
                      We loved serving you fresh &amp; hot! Hope every bite made your day delicious.
                    </p>

                    {!isGuestOrder && pointsEarned > 0 && (
                      <div className="mob-points-earned-box">
                        <div>
                          <div className="mob-pts-label">Points Earned on This Order</div>
                          <div className="mob-pts-sub">
                            {customerRecord
                              ? `Total VIP Balance: ${customerRecord.points} pts`
                              : '1 pt per ₹100'}
                          </div>
                        </div>
                        <div className="mob-pts-pill">+{pointsEarned} PTS</div>
                      </div>
                    )}

                    <div className="mob-rating-box">
                      <div className="mob-rating-title">
                        {ratingSubmitted
                          ? rating === 5
                            ? `🎆 5/5! ${speedCompliment} — Thank you!`
                            : `Thanks for rating ${rating}/5! (${speedCompliment})`
                          : `${speedCompliment} Rate your order!`}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 5, marginBottom: 6 }}>
                        {['⚡ Fast Served', '🔥 Piping Hot', '😋 Super Tasty'].map((chip) => {
                          const active = compliments.includes(chip);
                          return (
                            <button
                              key={chip}
                              type="button"
                              onClick={() =>
                                setCompliments((prev) =>
                                  prev.includes(chip)
                                    ? prev.filter((c) => c !== chip)
                                    : [...prev, chip]
                                )
                              }
                              style={{
                                fontSize: 10.5,
                                fontWeight: 700,
                                padding: '2px 8px',
                                borderRadius: 999,
                                border: active ? '1px solid #d97706' : '1px solid #cbd5e1',
                                background: active ? '#fef3c7' : '#fff',
                                color: active ? '#92400e' : '#64748b',
                                cursor: 'pointer',
                              }}
                            >
                              {chip}
                            </button>
                          );
                        })}
                      </div>
                      <div className="mob-stars-row">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            className={`mob-star-btn ${star <= rating ? 'filled' : ''}`}
                            onClick={() => handleRateOrder(star)}
                            aria-label={`Rate ${star} stars`}
                          >
                            <Star
                              size={24}
                              fill={star <= rating ? '#f59e0b' : 'none'}
                              stroke={star <= rating ? '#d97706' : '#cbd5e1'}
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="mob-card-box" style={{ padding: '8px 12px' }}>
                    <div style={{ fontSize: 11.5, color: '#475569', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>
                        <strong>{trackedOrder.items.reduce((s, i) => s + i.qty, 0)} items</strong>:{' '}
                        {trackedOrder.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}
                      </span>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {trackedOrder.status !== 'Rejected' && (
                    <div className="mob-card-box">
                      <div className="mob-progress-head">
                        <span className="bom-title" style={{ margin: 0 }}>Live Kitchen Status</span>
                        <span className="mob-progress-pct">{progressPct}%</span>
                      </div>
                      <div className="mob-progress-track">
                        <div
                          className="mob-progress-fill"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                      <div className="mob-steps animated rich">
                        {steps.map((st, idx) => {
                          const done = idx <= currentIdx;
                          const isCurrent = idx === currentIdx;
                          const stepMeta: Record<
                            OnlineOrderStatus,
                            { icon: string; label: string; sub: string }
                          > = {
                            New: { icon: '📝', label: 'Order Placed', sub: 'Sent to counter' },
                            Accepted: { icon: '👍', label: 'Accepted', sub: 'Queued in kitchen' },
                            Preparing: { icon: '👨‍🍳', label: 'Preparing', sub: 'Cooking fresh & hot...' },
                            Ready: {
                              icon: '🔔',
                              label: 'Ready',
                              sub: isPickupOrder ? 'Collect from counter!' : 'Packed for dispatch',
                            },
                            Dispatched: { icon: '🛵', label: 'Dispatched', sub: 'On the way to you' },
                            Delivered: {
                              icon: '🎉',
                              label: isPickupOrder ? 'Served' : 'Delivered',
                              sub: 'Enjoy your meal!',
                            },
                            Rejected: { icon: '✕', label: 'Rejected', sub: 'Order cancelled' },
                          };
                          const meta = stepMeta[st];
                          return (
                            <div
                              key={st}
                              className={`mob-step-rich ${done ? 'done' : ''} ${isCurrent ? 'current' : ''}`}
                            >
                              <div className={`mob-step-icon-badge ${st.toLowerCase()} ${isCurrent ? 'motion' : ''}`}>
                                {done && !isCurrent ? '✓' : meta.icon}
                              </div>
                              <div className="mob-step-text">
                                <strong>{meta.label}</strong>
                                {isCurrent && <span className="mob-step-sub">{meta.sub}</span>}
                              </div>
                              {isCurrent && <span className="mob-step-live-tag">NOW</span>}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="mob-card-box">
                    <div className="bom-title">Your Items</div>
                    {trackedOrder.items.map((it) => (
                      <div key={it.menuItemId} className="split-stat" style={{ fontSize: 12.5 }}>
                        <span>{it.qty} × {it.name}</span>
                        <strong>{formatCurrency(it.price * it.qty)}</strong>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ flex: 1 }}
                  onClick={() => setShowBillModal(true)}
                >
                  🧾 View Bill
                </button>
                <button
                  className="btn btn-secondary"
                  style={{ flex: 1 }}
                  onClick={() => setView('menu')}
                >
                  Order More
                </button>
              </div>
            </div>
            );
          })()}

          {showBillModal && trackedOrder && (() => {
            const matchedBill = trackedOrder.billNo
              ? bills.find((b) => b.billNo === trackedOrder.billNo)
              : undefined;
            const itemSub = matchedBill
              ? matchedBill.subtotal
              : trackedOrder.items.reduce((s, it) => s + it.price * it.qty, 0);
            const totalAmt = matchedBill ? matchedBill.grandTotal : trackedOrder.totalAmount;
            const cleanBillPhone = (matchedBill?.customerPhone || trackedOrder.customerPhone || '').replace(/\D/g, '');
            const billCustName = (matchedBill?.customerName || trackedOrder.customerName || '').trim();
            const isGuestBill =
              cleanBillPhone.length < 10 ||
              cleanBillPhone === '9800000000' ||
              /^(guest|online customer)$/i.test(billCustName);
            const billPoints = isGuestBill ? 0 : Math.floor(totalAmt / 100);
            const billLabel = trackedOrder.billNo || trackedOrder.orderNo;
            const dateText = formatDateTime(
              matchedBill?.createdAt || trackedOrder.createdAt
            );

            // Group CGST/SGST by GST rate so it matches POS Billing ReceiptModal
            const gstSlabMap = new Map<number, number>();
            if (matchedBill) {
              const discountFactor =
                matchedBill.subtotal > 0
                  ? (matchedBill.subtotal - matchedBill.discountAmount) / matchedBill.subtotal
                  : 1;
              for (const bi of matchedBill.items) {
                const taxable = bi.lineTotal * discountFactor;
                const tax = (taxable * bi.gstRate) / 100;
                gstSlabMap.set(bi.gstRate, (gstSlabMap.get(bi.gstRate) ?? 0) + tax);
              }
            } else {
              for (const it of trackedOrder.items) {
                const menu = menuItems.find((m) => m.id === it.menuItemId);
                const rate = menu?.gstRate ?? 5;
                const tax = (it.price * it.qty * rate) / 100;
                gstSlabMap.set(rate, (gstSlabMap.get(rate) ?? 0) + tax);
              }
            }
            const gstSlabs = Array.from(gstSlabMap.entries())
              .sort((a, b) => a[0] - b[0])
              .map(([rate, tax]) => ({
                halfRate: rate / 2,
                cgst: tax / 2,
                sgst: tax / 2,
              }));

            return createPortal(
              <div
                className="modal-backdrop receipt-print-root customer-bill-print-root"
                onClick={() => setShowBillModal(false)}
              >
                <div
                  className="modal-card receipt-modal customer-bill-modal"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="modal-header no-print">
                    <h3>Customer Receipt — {billLabel}</h3>
                    <button className="icon-btn" onClick={() => setShowBillModal(false)}>
                      <X size={18} />
                    </button>
                  </div>

                  <div className="thermal-paper">
                    <div className="receipt-center">
                      <div className="receipt-title">{appSettings.cartName}</div>
                      <div>{appSettings.address}</div>
                      <div>GSTIN: {appSettings.gstin}</div>
                      <div>FSSAI: {appSettings.fssai}</div>
                    </div>

                    <div className="receipt-divider" />

                    <div className="receipt-meta">
                      <div>Bill: {billLabel}</div>
                      <div>{dateText}</div>
                      <div>Customer: {isGuestBill ? 'Guest' : billCustName}</div>
                      {!isGuestBill && cleanBillPhone.length >= 10 && (
                        <div>Mobile: {cleanBillPhone}</div>
                      )}
                    </div>

                    <div className="receipt-divider" />

                    <table className="receipt-table">
                      <thead>
                        <tr>
                          <th align="left">#</th>
                          <th align="left">Item</th>
                          <th align="right">Qty</th>
                          <th align="right">Amt</th>
                        </tr>
                      </thead>
                      <tbody>
                        {trackedOrder.items.map((it, idx) => (
                          <tr key={it.menuItemId}>
                            <td>{idx + 1}</td>
                            <td>{it.name}</td>
                            <td align="right">{it.qty}</td>
                            <td align="right">{(it.price * it.qty).toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    <div className="receipt-divider" />

                    <div className="receipt-totals">
                      <div>
                        <span>
                          Items: {trackedOrder.items.length} (Qty:{' '}
                          {trackedOrder.items.reduce((s, i) => s + i.qty, 0)})
                        </span>
                        <span>Subtotal {itemSub.toFixed(2)}</span>
                      </div>
                      {gstSlabs.map((slab) => (
                        <React.Fragment key={slab.halfRate}>
                          <div>
                            <span>CGST ({slab.halfRate}%)</span>
                            <span>{slab.cgst.toFixed(2)}</span>
                          </div>
                          <div>
                            <span>SGST ({slab.halfRate}%)</span>
                            <span>{slab.sgst.toFixed(2)}</span>
                          </div>
                        </React.Fragment>
                      ))}
                      <div className="receipt-grand">
                        <span>GRAND TOTAL</span>
                        <span>{formatCurrency(totalAmt)}</span>
                      </div>
                    </div>

                    <div className="receipt-divider" />

                    <div className="receipt-payments">
                      <div>
                        <span>Paid ({trackedOrder.paidSignal})</span>
                        <span>{formatCurrency(totalAmt)}</span>
                      </div>
                    </div>

                    <div className="receipt-divider" />

                    <div className="receipt-center">
                      {billPoints > 0 && (
                        <div>Loyalty Points Earned: +{billPoints} pts</div>
                      )}
                      <div>Thank you! Visit Food on Wheels again!</div>
                      <div>Electronically generated bill. Stamp not required.</div>
                    </div>
                  </div>

                  <div className="modal-actions no-print" style={{ marginTop: 12 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        downloadCustomerBillPdf({
                          billLabel,
                          dateText,
                          cartName: appSettings.cartName,
                          address: appSettings.address,
                          gstin: appSettings.gstin,
                          fssai: appSettings.fssai,
                          customerDisplay: isGuestBill ? 'Guest' : billCustName,
                          customerPhone:
                            !isGuestBill && cleanBillPhone.length >= 10
                              ? cleanBillPhone
                              : undefined,
                          paymentSignal: trackedOrder.paidSignal,
                          items: trackedOrder.items,
                          subtotal: itemSub,
                          gstSlabs,
                          grandTotal: totalAmt,
                          pointsEarned: billPoints,
                        }).catch(() => window.print());
                      }}
                    >
                      Save PDF
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => window.print()}
                    >
                      Print
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => setShowBillModal(false)}
                    >
                      Done
                    </button>
                  </div>
                </div>
              </div>,
              document.body
            );
          })()}
        </div>

        {/* Sticky Bottom CTA */}
        {view === 'menu' && totalQty > 0 && (
          <div className="mob-footer-bar">
            <div>
              <div style={{ fontSize: 11, opacity: 0.85 }}>
                {totalQty} item(s) • {mode}
              </div>
              <strong>{formatCurrency(grandTotal)}</strong>
            </div>
            <button
              className="mob-view-cart-btn"
              onClick={() => setView('checkout')}
            >
              <ShoppingBag size={15} /> View Cart &rarr;
            </button>
          </div>
        )}

        {view === 'checkout' && totalQty > 0 && (
          <div className="mob-footer-bar">
            <div>
              <div style={{ fontSize: 11, opacity: 0.85 }}>Razorpay / UPI</div>
              <strong>{formatCurrency(grandTotal)}</strong>
            </div>
            <button className="mob-pay-btn" onClick={() => handlePayNow('upi')}>
              Pay {formatCurrency(grandTotal)} &rarr;
            </button>
          </div>
        )}
    </div>
  );

  if (standalone) {
    return <div className="mob-standalone-shell">{phoneContent}</div>;
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      {phoneContent}
    </div>
  );
};
