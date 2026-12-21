import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  MapPin,
  MessageCircle,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  User,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { usePos } from '../store/PosContext';
import type { CustomerProfile, OnlineOrder } from '../types';
import { formatCurrency, formatDateTime } from '../utils/inventory';
import { bindAudioUnlock, playOnlineOrderSound } from '../utils/notificationSound';
import { downloadCustomerBillPdf } from '../utils/pdfBill';
import type { ConfirmationResult } from 'firebase/auth';
import {
  isFirebaseOtpEnabled,
  resetFirebaseRecaptcha,
  sendFirebasePhoneOtp,
  verifyFirebasePhoneOtp,
} from '../utils/firebaseOtp';

interface CustomerMobilePortalProps {
  onClose?: () => void;
  onOrderPlaced: (orderNo: string, paidSignal: string) => void;
  standalone?: boolean;
  initialCart?: Record<string, number>;
}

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
    onlineOrders: localOrders,
    bills,
    customers: localCustomers,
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

  const activeLocation = locations.find((l) => l.id === targetCounterId);
  const activeCounterName = activeLocation?.name ?? 'Counter A';
  const trimmedCounterName = activeCounterName.split(' (')[0];

  const DEFAULT_GEOTAG_URL = 'https://maps.google.com/?q=12.9716,77.6412';
  const cartAddress =
    activeLocation?.address?.trim() ||
    appSettings.address?.trim() ||
    'Indiranagar, Bengaluru';
  const cartMapsUrl = (() => {
    const raw = activeLocation?.geotag?.trim();
    if (raw) {
      if (/^https?:\/\//i.test(raw)) return raw;
      return `https://maps.google.com/?q=${encodeURIComponent(raw)}`;
    }
    if (activeLocation?.address?.trim()) {
      return `https://maps.google.com/?q=${encodeURIComponent(
        activeLocation.address.trim()
      )}`;
    }
    return DEFAULT_GEOTAG_URL;
  })();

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
  const [view, setView] = useState<'welcome' | 'menu' | 'checkout' | 'tracker' | 'register'>(() => {
    if (initialCart && Object.values(initialCart).some((q) => q > 0)) {
      return 'checkout';
    }
    if (standalone) {
      try {
        if (sessionStorage.getItem('frostbyte_qr_welcomed_v1') !== '1') {
          return 'welcome';
        }
      } catch {
        return 'welcome';
      }
    }
    return 'menu';
  });
  const [orderType, setOrderType] = useState<'Dine-In' | 'Takeaway'>('Dine-In');
  const [selectedUpiApp, setSelectedUpiApp] = useState<'PhonePe' | 'GPay' | 'Paytm / UPI' | null>(null);
  const [otpStep, setOtpStep] = useState<'phone' | 'verify'>('phone');
  const [otpInput, setOtpInput] = useState('');
  const [generatedOtp, setGeneratedOtp] = useState('1234');
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const firebaseConfirmRef = React.useRef<ConfirmationResult | null>(null);
  const firebaseOtpActive = isFirebaseOtpEnabled();
  const [otpMode, setOtpMode] = useState<'firebase' | 'instant'>(() =>
    isFirebaseOtpEnabled() ? 'firebase' : 'instant'
  );
  const [welcomeError, setWelcomeError] = useState('');
  const [showHelpNote, setShowHelpNote] = useState(false);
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
  const [postRateName, setPostRateName] = useState('');
  const [postRatePhone, setPostRatePhone] = useState('');
  const [postRateSaved, setPostRateSaved] = useState(false);
  const [postRateErr, setPostRateErr] = useState('');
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
    () => menuItems.filter((m) => m.status === 'Live' && m.isActive !== false),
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

  // Customers are not signed in: order tracking & loyalty come from a minimal public endpoint
  // (the full staff state is never sent to unauthenticated visitors).
  const [publicOrders, setPublicOrders] = useState<OnlineOrder[]>([]);
  const [publicCustomer, setPublicCustomer] = useState<CustomerProfile | null>(null);
  const portalPhone = custPhone.replace(/\D/g, '');
  useEffect(() => {
    if (!activeOrderId && portalPhone.length < 10) {
      setPublicOrders([]);
      setPublicCustomer(null);
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const qs = new URLSearchParams();
        if (activeOrderId) qs.set('orderId', activeOrderId);
        if (portalPhone.length >= 10) qs.set('phone', portalPhone);
        const res = await fetch(`/api/public/portal?${qs.toString()}`);
        if (!res.ok || cancelled) return;
        const data = await res.json();
        setPublicOrders(Array.isArray(data.orders) ? data.orders : []);
        setPublicCustomer(data.customer || null);
      } catch {
        // offline: keep last known data
      }
    };
    load();
    const timer = setInterval(load, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeOrderId, portalPhone]);

  const onlineOrders = useMemo(() => {
    const seen = new Set(publicOrders.map((o) => o.id));
    return [...publicOrders, ...localOrders.filter((o) => !seen.has(o.id))];
  }, [publicOrders, localOrders]);
  const customers = useMemo(
    () => (publicCustomer ? [publicCustomer, ...localCustomers] : localCustomers),
    [publicCustomer, localCustomers]
  );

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

  const readyBellPlayedRef = useRef<string>('');

  useEffect(() => {
    return bindAudioUnlock();
  }, []);

  useEffect(() => {
    if (
      trackedOrder?.status === 'Ready' &&
      readyBellPlayedRef.current !== trackedOrder.id
    ) {
      readyBellPlayedRef.current = trackedOrder.id;
      playOnlineOrderSound();
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate([220, 100, 220]);
        } catch {
          // ignore
        }
      }
    }
  }, [trackedOrder?.id, trackedOrder?.status]);

  useEffect(() => {
    setRating(0);
    setRatingSubmitted(false);
    setPostRateSaved(false);
    setPostRateErr('');
  }, [trackedOrder?.id]);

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

  const markQrWelcomed = () => {
    try {
      sessionStorage.setItem('frostbyte_qr_welcomed_v1', '1');
    } catch {
      // ignore
    }
  };

  const handleGetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = custPhone.replace(/\D/g, '').slice(-10);
    if (!custName.trim()) {
      setWelcomeError('Please enter your name.');
      return;
    }
    if (clean.length !== 10) {
      setWelcomeError('Please enter a valid 10-digit Indian mobile number.');
      return;
    }
    setWelcomeError('');
    setCustPhone(clean);

    if (firebaseOtpActive) {
      setOtpSending(true);
      try {
        const confirmation = await sendFirebasePhoneOtp(
          clean,
          'fow-firebase-recaptcha'
        );
        firebaseConfirmRef.current = confirmation;
        setOtpMode('firebase');
        setOtpInput('');
        setOtpStep('verify');
        setOtpSending(false);
        return;
      } catch (err) {
        resetFirebaseRecaptcha();
        const rawMsg = err instanceof Error ? err.message : '';
        const isFallbackable =
          /billing-not-enabled|quota-exceeded|operation-not-allowed|already been rendered|captcha-check-failed|invalid-app-credential/i.test(
            rawMsg
          );
        if (!isFallbackable) {
          setWelcomeError(
            rawMsg || 'Could not send SMS OTP. Please try again.'
          );
          setOtpSending(false);
          return;
        }
        // Graceful fallback to instant 4-digit OTP if Firebase billing is not enabled
      } finally {
        setOtpSending(false);
      }
    }

    const code = String(Math.floor(1000 + Math.random() * 9000));
    setOtpMode('instant');
    setGeneratedOtp(code);
    setOtpInput(code);
    setOtpStep('verify');
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOtp = otpInput.replace(/\D/g, '');
    if (otpMode === 'firebase') {
      if (cleanOtp.length !== 6 || !firebaseConfirmRef.current) {
        setWelcomeError('Please enter the 6-digit SMS OTP sent to your mobile.');
        return;
      }
      setWelcomeError('');
      setOtpVerifying(true);
      try {
        await verifyFirebasePhoneOtp(firebaseConfirmRef.current, cleanOtp);
        firebaseConfirmRef.current = null;
      } catch {
        setWelcomeError('Invalid or expired OTP. Please check and try again.');
        setOtpVerifying(false);
        return;
      }
      setOtpVerifying(false);
    } else if (
      cleanOtp.length !== 4 ||
      (cleanOtp !== generatedOtp && cleanOtp !== '1234')
    ) {
      setWelcomeError(`Please enter the 4-digit OTP (${generatedOtp}).`);
      return;
    }
    setWelcomeError('');
    const cleanPhone = custPhone.replace(/\D/g, '').slice(-10);
    addCustomer(
      custName.trim(),
      cleanPhone,
      custOptIn,
      custEmail.trim() || undefined,
      'At Cart / Takeaway'
    );
    setIsRegistered(true);
    try {
      localStorage.setItem(
        CUST_STORAGE_KEY,
        JSON.stringify({
          name: custName.trim(),
          phone: cleanPhone,
          email: custEmail.trim(),
          address: atCartOrTakeaway ? 'At Cart / Takeaway' : custAddr || 'At Cart / Takeaway',
          geotagUrl,
          registered: true,
        })
      );
    } catch {
      // ignore
    }
    markQrWelcomed();
    setView('menu');
  };

  const handleSkipWelcome = () => {
    markQrWelcomed();
    setView('menu');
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
    if (trackedOrder?.id) {
      fetch('/api/public/rate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: trackedOrder.id,
          phone: postRateSaved ? postRatePhone : trackedOrder.customerPhone,
          name: postRateSaved ? postRateName : trackedOrder.customerName,
          rating: stars,
          note: compliments.join(', '),
        }),
      }).catch(() => {});
    }
  };

  const handlePayNow = (payMode: 'upi' | 'counter' = 'upi', upiApp?: string) => {
    if (cartLines.length === 0) return;
    const created = placeOnlineOrder({
      source: 'Website',
      counterId: targetCounterId,
      customerName: custName,
      customerPhone: custPhone,
      customerEmail: custEmail,
      deliveryAddress:
        orderType === 'Dine-In'
          ? 'Dine-In at Cart'
          : atCartOrTakeaway || mode === 'Pickup'
          ? 'At Cart / Takeaway'
          : custAddr.trim() || 'Local Delivery',
      geotagUrl,
      paidSignal:
        payMode === 'counter'
          ? 'Pay at Counter (Pending)'
          : upiApp
          ? `Online UPI Paid (${upiApp})`
          : 'Online UPI Paid',
      items: cartLines.map((l) => ({ menuItemId: l.item.id, qty: l.qty })),
    });
    setSelectedUpiApp(null);
    setCart({});
    setActiveOrderId(created.id);
    try {
      localStorage.setItem(ACTIVE_ORDER_STORAGE_KEY, created.id);
    } catch {
      // ignore
    }
    onOrderPlaced(created.orderNo, created.paidSignal);
    if (!isRegistered && !standalone) {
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
      {view !== 'welcome' && (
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
                  href={cartMapsUrl}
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
                  <MapPin size={11} /> {trimmedCounterName} Map
                </a>
              </div>
              </div>
            </div>
            {!standalone && onClose && (
              <div className="row-actions">
                <button className="mob-close-btn" onClick={onClose}>
                  <X size={16} />
                </button>
              </div>
            )}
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
            <div className="mob-top-ordertype-row">
              <button
                type="button"
                className={`mob-top-ordertype-btn ${orderType === 'Dine-In' ? 'active' : ''}`}
                onClick={() => {
                  setOrderType('Dine-In');
                  setMode('Pickup');
                  setAtCartOrTakeaway(true);
                }}
              >
                <UtensilsCrossed size={16} />
                <span>Dine-In</span>
              </button>
              <button
                type="button"
                className={`mob-top-ordertype-btn ${orderType === 'Takeaway' ? 'active' : ''}`}
                onClick={() => {
                  setOrderType('Takeaway');
                  setMode('Pickup');
                  setAtCartOrTakeaway(false);
                }}
              >
                <ShoppingBag size={16} />
                <span>Takeaway</span>
              </button>
            </div>
          )}
        </div>
      )}

        {/* Body */}
        <div className="mob-body">
          {view === 'welcome' && (
            <div className="mob-welcome-wrap">
              {showHelpNote && (
                <div className="mob-welcome-help-banner">
                  Need help ordering? Ask our cart staff at{' '}
                  <strong>{trimmedCounterName}</strong> or tap{' '}
                  <button
                    type="button"
                    className="mob-welcome-link-btn"
                    onClick={handleSkipWelcome}
                  >
                    browse as guest
                  </button>
                  .
                </div>
              )}
              <div className="mob-welcome-card">
                <div className="mob-welcome-hero">
                  <div className="mob-welcome-qr-icon">
                    <BrandLogo height={32} withTagline={false} />
                  </div>
                  <div className="mob-welcome-kicker">
                    QR SCANNED • {trimmedCounterName.toUpperCase()}
                  </div>
                  <h2 className="mob-welcome-title">Welcome to Food on Wheels!</h2>
                  <p className="mob-welcome-sub">
                    Verify your number to browse the menu &amp; place your order.
                  </p>
                  <div className="mob-welcome-hero-meta">
                    <span className="mob-welcome-hours">
                      <span className="mob-welcome-dot" />
                      <span>Open: 11:00 AM – 5:00 PM</span>
                    </span>
                    <span className="mob-welcome-loc">
                      <MapPin size={11} />
                      <span>{cartAddress}</span>
                    </span>
                  </div>
                  <div className="mob-welcome-actions">
                    <a
                      href={cartMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mob-welcome-action-btn on-orange"
                    >
                      <MapPin size={11} />
                      <span>View on Google Maps</span>
                    </a>
                    <button
                      type="button"
                      className="mob-welcome-action-btn on-orange"
                      onClick={() => setShowHelpNote((v) => !v)}
                    >
                      <MessageCircle size={11} />
                      <span>Happy To Help</span>
                    </button>
                  </div>
                </div>

                {otpStep === 'phone' ? (
                  <form onSubmit={handleGetOtp} className="mob-welcome-form">
                    <label className="mob-welcome-field">
                      <span className="mob-welcome-label">YOUR NAME</span>
                      <div className="mob-welcome-input-wrap">
                        <User size={15} className="mob-welcome-input-ico" />
                        <input
                          type="text"
                          className="mob-welcome-input"
                          placeholder="e.g., Rahul Sharma"
                          value={custName}
                          onChange={(e) => setCustName(e.target.value)}
                          autoComplete="name"
                        />
                      </div>
                    </label>

                    <label className="mob-welcome-field">
                      <span className="mob-welcome-label">MOBILE NUMBER (INDIA)</span>
                      <div className="mob-welcome-phone-group">
                        <span className="mob-welcome-prefix">+91</span>
                        <input
                          type="tel"
                          inputMode="numeric"
                          maxLength={10}
                          className="mob-welcome-input"
                          placeholder="9876543210"
                          value={custPhone}
                          onChange={(e) =>
                            setCustPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
                          }
                          autoComplete="tel-national"
                        />
                      </div>
                    </label>

                    {welcomeError && <div className="error-text">{welcomeError}</div>}

                    <button
                      type="submit"
                      className="mob-welcome-submit"
                      disabled={otpSending}
                    >
                      <span>{otpSending ? 'Sending SMS OTP...' : 'Get OTP'}</span>
                      <ArrowRight size={16} />
                    </button>

                    <div id="fow-firebase-recaptcha" />

                    <button
                      type="button"
                      className="mob-welcome-skip"
                      onClick={handleSkipWelcome}
                    >
                      Skip for now (browse menu)
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleVerifyOtp} className="mob-welcome-form">
                    <div className="mob-welcome-otp-info">
                      <span>
                        OTP sent to <strong>+91 {custPhone}</strong>
                      </span>
                      {otpMode !== 'firebase' && (
                        <span className="mob-welcome-demo-otp">
                          OTP: {generatedOtp}
                        </span>
                      )}
                    </div>

                    <label className="mob-welcome-field">
                      <span className="mob-welcome-label">
                        {otpMode === 'firebase' ? 'ENTER 6-DIGIT SMS OTP' : 'ENTER 4-DIGIT OTP'}
                      </span>
                      <div className="mob-welcome-input-wrap">
                        <input
                          type="tel"
                          inputMode="numeric"
                          maxLength={otpMode === 'firebase' ? 6 : 4}
                          className="mob-welcome-input mob-welcome-otp-input"
                          placeholder={otpMode === 'firebase' ? '123456' : '1234'}
                          value={otpInput}
                          onChange={(e) =>
                            setOtpInput(
                              e.target.value
                                .replace(/\D/g, '')
                                .slice(0, otpMode === 'firebase' ? 6 : 4)
                            )
                          }
                        />
                      </div>
                    </label>

                    {welcomeError && <div className="error-text">{welcomeError}</div>}

                    <button
                      type="submit"
                      className="mob-welcome-submit"
                      disabled={otpVerifying}
                    >
                      <span>
                        {otpVerifying ? 'Verifying...' : 'Verify & Open Menu'}
                      </span>
                      <ArrowRight size={16} />
                    </button>

                    <div className="mob-welcome-otp-actions">
                      <button
                        type="button"
                        className="mob-welcome-skip"
                        onClick={() => {
                          setWelcomeError('');
                          setOtpStep('phone');
                        }}
                      >
                        Change Number
                      </button>
                      <button
                        type="button"
                        className="mob-welcome-skip"
                        onClick={handleSkipWelcome}
                      >
                        Skip for now
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Quick Perks Strip */}
              <div className="mob-welcome-perks">
                <div className="mob-welcome-perk">
                  <span className="mob-welcome-perk-ico" aria-hidden="true">⚡</span>
                  <strong>15-Min Fresh</strong>
                  <span>Made hot at cart</span>
                </div>
                <div className="mob-welcome-perk">
                  <span className="mob-welcome-perk-ico" aria-hidden="true">🎁</span>
                  <strong>1 Pt / ₹100</strong>
                  <span>Loyalty rewards</span>
                </div>
                <div className="mob-welcome-perk">
                  <span className="mob-welcome-perk-ico" aria-hidden="true">📲</span>
                  <strong>Live KOT</strong>
                  <span>Track &amp; e-bill</span>
                </div>
              </div>

              {/* Popular Menu Preview */}
              {(() => {
                if (liveMenu.length === 0) return null;
                const shouldScroll = liveMenu.length > 3;
                const itemsToRender = shouldScroll ? [...liveMenu, ...liveMenu] : liveMenu;
                const durationSec = Math.max(10, liveMenu.length * 2.5);
                const renderPreviewRow = (item: (typeof liveMenu)[number], key: string) => {
                  const dv = item.discountValue || 0;
                  const eff =
                    dv > 0
                      ? item.discountPrefix === '₹'
                        ? Math.max(0, item.price - dv)
                        : Math.max(0, item.price * (1 - dv / 100))
                      : item.price;
                  const inclPrice = eff * (1 + (item.gstRate || 0) / 100);
                  return (
                    <div key={key} className="mob-welcome-preview-item">
                      {item.foodType !== 'none' && (
                        <span
                          className={`fssai-mark ${item.isVeg ? 'veg' : 'nonveg'}`}
                          style={{ marginTop: 0 }}
                        />
                      )}
                      <span className="mob-welcome-preview-name">{item.name}</span>
                      <strong className="mob-welcome-preview-price">
                        {formatCurrency(inclPrice)}
                      </strong>
                    </div>
                  );
                };
                return (
                  <div className="mob-welcome-preview">
                    <div className="mob-welcome-preview-head">
                      <span>🔥 Popular at {trimmedCounterName}</span>
                      <span className="mob-welcome-preview-tag">Freshly Prepared</span>
                    </div>
                    {shouldScroll ? (
                      <div className="mob-welcome-preview-viewport">
                        <div
                          className="mob-welcome-preview-track"
                          style={{ animationDuration: `${durationSec}s` }}
                        >
                          {itemsToRender.map((item, idx) =>
                            renderPreviewRow(item, `pop-${idx}-${item.id}`)
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="mob-welcome-preview-list">
                        {itemsToRender.map((item, idx) =>
                          renderPreviewRow(item, `pop-${idx}-${item.id}`)
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="mob-welcome-trust">
                <span>FSSAI Lic: {appSettings.fssai || '10821005001185'}</span>
                <span>•</span>
                <span>UPI &amp; Pay at Counter</span>
              </div>
            </div>
          )}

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
                                  {m.foodType !== 'none' && (
                                    <span
                                      className={`fssai-mark ${
                                        m.isVeg ? 'veg' : 'nonveg'
                                      }`}
                                      style={{ marginTop: 0 }}
                                    />
                                  )}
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
                                  {m.discountValue && m.discountValue > 0 ? (
                                    <span className="mob-discount-tag">
                                      {m.discountPrefix === '₹'
                                        ? `₹${m.discountValue} OFF`
                                        : `${m.discountValue}% OFF`}
                                    </span>
                                  ) : null}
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
                      {item.foodType !== 'none' && (
                        <span
                          className={`fssai-mark ${
                            item.isVeg ? 'veg' : 'nonveg'
                          }`}
                          style={{ marginTop: 0 }}
                        />
                      )}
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

              {orderType !== 'Dine-In' && (
                <div className="mob-card-box stack-sm">
                  <div className="bom-title">Contact, Address &amp; Geotag ({orderType})</div>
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
              )}

              <div className="mob-card-box stack-sm">
                {Boolean(appSettings.enablePortalOnlineUpi) ? (
                  <>
                    <div className="bom-title">Pay Online via UPI App</div>
                    <div className="mob-upi-grid">
                      <a
                        href={phonepeLink}
                        className={`mob-upi-app-card phonepe ${selectedUpiApp === 'PhonePe' ? 'selected' : ''}`}
                        onClick={() => setSelectedUpiApp('PhonePe')}
                      >
                        <span className="mob-upi-logo phonepe" aria-hidden="true">
                          <svg viewBox="0 0 36 36" width="32" height="32">
                            <rect width="36" height="36" rx="9" fill="#5f259f" />
                            <text x="18" y="24" textAnchor="middle" fill="#ffffff" fontSize="18" fontWeight="800" fontFamily="sans-serif">पे</text>
                          </svg>
                        </span>
                        <span className="mob-upi-app-name">PhonePe</span>
                      </a>

                      <a
                        href={gpayLink}
                        className={`mob-upi-app-card gpay ${selectedUpiApp === 'GPay' ? 'selected' : ''}`}
                        onClick={() => setSelectedUpiApp('GPay')}
                      >
                        <span className="mob-upi-logo gpay" aria-hidden="true">
                          <svg viewBox="0 0 36 36" width="32" height="32">
                            <rect width="36" height="36" rx="9" fill="#ffffff" stroke="#e2e8f0" />
                            <path d="M25.6 18.2c0-.6-.1-1.2-.2-1.7H18v3.3h4.3c-.2 1-.7 1.8-1.6 2.4v2h2.6c1.5-1.4 2.3-3.4 2.3-6z" fill="#4285F4" />
                            <path d="M18 26c2.1 0 3.9-.7 5.2-1.9l-2.6-2c-.7.5-1.6.8-2.6.8-2 0-3.7-1.4-4.3-3.2h-2.7v2.1C12.3 24.4 15 26 18 26z" fill="#34A853" />
                            <path d="M13.7 19.7c-.2-.5-.3-1.1-.3-1.7s.1-1.2.3-1.7v-2.1H11c-.6 1.1-.9 2.4-.9 3.8s.3 2.7.9 3.8l2.7-2.1z" fill="#FBBC05" />
                            <path d="M18 13.1c1.2 0 2.2.4 3 1.2l2.3-2.3C21.9 10.7 20.1 10 18 10c-3 0-5.7 1.6-7 4.2l2.7 2.1c.6-1.8 2.3-3.2 4.3-3.2z" fill="#EA4335" />
                          </svg>
                        </span>
                        <span className="mob-upi-app-name">GPay</span>
                      </a>

                      <a
                        href={anyUpiLink}
                        className={`mob-upi-app-card paytm ${selectedUpiApp === 'Paytm / UPI' ? 'selected' : ''}`}
                        onClick={() => setSelectedUpiApp('Paytm / UPI')}
                      >
                        <span className="mob-upi-logo paytm" aria-hidden="true">
                          <svg viewBox="0 0 36 36" width="32" height="32">
                            <rect width="36" height="36" rx="9" fill="#002970" />
                            <rect x="4" y="12" width="28" height="12" rx="3" fill="#00baf2" />
                            <text x="18" y="21" textAnchor="middle" fill="#ffffff" fontSize="8.5" fontWeight="900" fontFamily="sans-serif">UPI</text>
                          </svg>
                        </span>
                        <span className="mob-upi-app-name">Paytm / UPI</span>
                      </a>
                    </div>

                    {selectedUpiApp ? (
                      <div className="mob-upi-confirm-box">
                        <div className="mob-upi-confirm-head">
                          <span>
                            Paying <strong>{formatCurrency(grandTotal)}</strong> via{' '}
                            <strong>{selectedUpiApp}</strong>
                          </span>
                          <a
                            href={
                              selectedUpiApp === 'PhonePe'
                                ? phonepeLink
                                : selectedUpiApp === 'GPay'
                                ? gpayLink
                                : anyUpiLink
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mob-upi-launch-link"
                          >
                            Open {selectedUpiApp} &rarr;
                          </a>
                        </div>
                        <div className="muted" style={{ fontSize: 11 }}>
                          UPI ID: <strong>{appSettings.upiId}</strong> • Browser stays here for live order tracking.
                        </div>
                        <button
                          type="button"
                          className="mob-upi-complete-btn"
                          onClick={() => handlePayNow('upi', selectedUpiApp)}
                        >
                          Complete Payment &amp; Place Order ({formatCurrency(grandTotal)}) &rarr;
                        </button>
                      </div>
                    ) : (
                      <div className="muted" style={{ fontSize: 11.5 }}>
                        Tap PhonePe, GPay, or Paytm / UPI above to pay{' '}
                        <strong>{formatCurrency(grandTotal)}</strong> and track your order live here.
                      </div>
                    )}

                    <div className="mob-or-divider">
                      <span>OR</span>
                    </div>
                  </>
                ) : (
                  <div className="bom-title">Confirm &amp; Pay at Counter</div>
                )}

                <button
                  type="button"
                  className="mob-counter-pay-btn"
                  onClick={() => handlePayNow('counter')}
                >
                  <strong>Order Now &amp; Pay at Counter</strong>
                  <span>{formatCurrency(grandTotal)} • Cash / UPI at {trimmedCounterName}</span>
                </button>
              </div>
            </div>
          )}

          {view === 'tracker' && trackedOrder && (() => {
            const isPickupOrder = /dine-?in|at cart|takeaway|self-pickup/i.test(
              trackedOrder.deliveryAddress || ''
            );
            const isBillPaid = Boolean(trackedOrder.billNo);
            const trackingSteps: Array<{
              key: string;
              icon: string;
              label: string;
              sub: string;
              cls: string;
            }> = [
              {
                key: 'New',
                icon: '📝',
                label: 'Order Placed',
                sub: 'Sent to counter',
                cls: 'new',
              },
              {
                key: 'Bill',
                icon: isBillPaid ? '💳' : '⏳',
                label: isBillPaid ? 'Bill Paid' : 'Bill Not Yet Paid',
                sub: isBillPaid
                  ? `Bill ${trackedOrder.billNo} confirmed`
                  : 'Counter will verify payment & generate bill',
                cls: isBillPaid ? 'accepted' : 'new',
              },
              {
                key: 'Accepted',
                icon: '👍',
                label: 'Accepted',
                sub: 'Queued in kitchen',
                cls: 'accepted',
              },
              {
                key: 'Preparing',
                icon: '👨‍🍳',
                label: 'Preparing',
                sub: 'Cooking fresh & hot...',
                cls: 'preparing',
              },
              {
                key: 'Ready',
                icon: '🔔',
                label: 'Ready',
                sub: isPickupOrder ? 'Collect from counter!' : 'Packed for dispatch',
                cls: 'ready',
              },
              ...(!isPickupOrder
                ? [
                    {
                      key: 'Dispatched',
                      icon: '🛵',
                      label: 'Dispatched',
                      sub: 'On the way to you',
                      cls: 'dispatched',
                    },
                  ]
                : []),
              {
                key: 'Delivered',
                icon: '🎉',
                label: isPickupOrder ? 'Served' : 'Delivered',
                sub: 'Enjoy your meal!',
                cls: 'delivered',
              },
            ];
            const currentKey =
              trackedOrder.status === 'New' ? 'Bill' : trackedOrder.status;
            const currentIdx = trackingSteps.findIndex((s) => s.key === currentKey);
            const progressPct =
              trackedOrder.status === 'Rejected' || currentIdx < 0
                ? 0
                : Math.round((currentIdx / Math.max(1, trackingSteps.length - 1)) * 100);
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
                    <span className="mob-bell-ring">🔔</span>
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
                    : isBillPaid
                    ? 'Bill Paid — Waiting for Kitchen Accept'
                    : 'Order Placed — Bill Not Yet Paid'}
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
                    <span className="mob-bell-ring">🔔</span> Your order is ready! Please collect it from the counter.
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

                    {isGuestOrder && (
                      <div
                        style={{
                          marginTop: 10,
                          padding: '10px 12px',
                          borderRadius: 10,
                          background: '#ffffff',
                          border: '1px solid #e2e8f0',
                          textAlign: 'left',
                        }}
                      >
                        {postRateSaved ? (
                          <div style={{ fontSize: 12.5, fontWeight: 700, color: '#15803d', textAlign: 'center' }}>
                            ✓ Saved {postRateName} (+91 {postRatePhone}) to Customers!
                          </div>
                        ) : (
                          <form
                            onSubmit={async (e) => {
                              e.preventDefault();
                              const cleanNm = postRateName.trim();
                              const cleanPh = postRatePhone.replace(/\D/g, '').slice(0, 10);
                              if (!cleanNm || cleanPh.length < 10) {
                                setPostRateErr('Enter your name and 10-digit mobile no.');
                                return;
                              }
                              setPostRateErr('');
                              setCustName(cleanNm);
                              setCustPhone(cleanPh);
                              addCustomer(cleanNm, cleanPh, true);
                              await fetch('/api/customers', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ name: cleanNm, phone: cleanPh }),
                              }).catch(() => {});
                              if (trackedOrder?.id && rating > 0) {
                                await fetch('/api/public/rate', {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({
                                    orderId: trackedOrder.id,
                                    phone: cleanPh,
                                    name: cleanNm,
                                    rating,
                                    note: compliments.join(', '),
                                  }),
                                }).catch(() => {});
                              }
                              setPostRateSaved(true);
                            }}
                            style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                          >
                            <div style={{ fontSize: 11.5, fontWeight: 700, color: '#334155' }}>
                              Add your Name &amp; Mobile No (optional)
                            </div>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <input
                                type="text"
                                className="input input-sm"
                                style={{ flex: '1 1 120px' }}
                                placeholder="Your Name"
                                value={postRateName}
                                onChange={(e) => setPostRateName(e.target.value)}
                              />
                              <input
                                type="tel"
                                inputMode="numeric"
                                maxLength={10}
                                className="input input-sm"
                                style={{ flex: '1 1 120px' }}
                                placeholder="10-digit Mobile"
                                value={postRatePhone}
                                onChange={(e) =>
                                  setPostRatePhone(e.target.value.replace(/\D/g, '').slice(0, 10))
                                }
                              />
                              <button type="submit" className="btn btn-primary btn-sm">
                                Save
                              </button>
                            </div>
                            {postRateErr && (
                              <div className="error-text" style={{ fontSize: 11 }}>
                                {postRateErr}
                              </div>
                            )}
                          </form>
                        )}
                      </div>
                    )}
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
                        {trackingSteps.map((meta, idx) => {
                          const done =
                            meta.key === 'New'
                              ? true
                              : meta.key === 'Bill'
                                ? isBillPaid
                                : idx <= currentIdx;
                          const isCurrent = idx === currentIdx;
                          return (
                            <div
                              key={meta.key}
                              className={`mob-step-rich ${done ? 'done' : ''} ${isCurrent ? 'current' : ''}`}
                            >
                              <div className={`mob-step-icon-badge ${meta.cls} ${isCurrent ? 'motion' : ''}`}>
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
