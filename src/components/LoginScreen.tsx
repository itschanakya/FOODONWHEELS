import React, { useMemo, useRef, useState } from 'react';
import {
  Clock,
  Delete,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  User,
  UserPlus,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { CART_SETTINGS } from '../data/seed';
import { STAFF_CREDENTIALS, usePos } from '../store/PosContext';
import { formatCurrency } from '../utils/inventory';

interface LoginScreenProps {
  onOpenCustomerPortal: () => void;
  cartCounts?: Record<string, number>;
  onUpdateCart?: (menuItemId: string, delta: number) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onOpenCustomerPortal,
  cartCounts = {},
  onUpdateCart,
}) => {
  const { loginStaff, menuItems, staffUsers } = usePos();

  const [userId, setUserId] = useState('counter');
  const [password, setPassword] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState('');
  const loginConsoleRef = useRef<HTMLDivElement | null>(null);
  const pinInputRef = useRef<HTMLInputElement | null>(null);

  const liveMenu = useMemo(
    () => menuItems.filter((m) => m.status === 'Live'),
    [menuItems]
  );

  const specials = useMemo(
    () => liveMenu.filter((m) => m.tag === "Today's Special" || m.tag === 'Offer'),
    [liveMenu]
  );

  const totalCartItems = Object.values(cartCounts).reduce((s, q) => s + q, 0);
  const totalCartAmount = Object.entries(cartCounts).reduce((s, [id, qty]) => {
    const it = liveMenu.find((m) => m.id === id);
    return s + (it ? it.price * qty : 0);
  }, 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = loginStaff(userId, password);
    if (!res.ok) {
      setError(res.error || 'Invalid User ID or Numeric PIN');
    } else {
      setError('');
    }
  };

  const handleKeypadPress = (key: string) => {
    setError('');
    if (key === 'C') {
      setPassword('');
    } else if (key === 'BACK') {
      setPassword((prev) => prev.slice(0, -1));
    } else {
      setPassword((prev) => (prev.length < 12 ? prev + key : prev));
    }
  };

  const renderMenuCard = (
    item: (typeof liveMenu)[number],
    keyPrefix: string,
    photoHeight: number,
    showPromoTag: boolean
  ) => {
    const qty = cartCounts[item.id] || 0;
    return (
      <div key={`${keyPrefix}-${item.id}`} className="site-dish-card">
        <div className="tile-photo-wrap" style={{ height: photoHeight }}>
          {item.image && (
            <img src={item.image} alt={item.name} className="tile-photo" />
          )}
          {showPromoTag && item.tag && (
            <span
              className={`tile-promo-tag ${
                item.tag === "Today's Special" ? 'special' : 'offer'
              }`}
            >
              {item.tag === "Today's Special"
                ? "Today's Special"
                : item.offerText || 'Offer'}
            </span>
          )}
        </div>
        <div className="tile-body">
          <div className="tile-title-row">
            <span className={`fssai-mark ${item.isVeg ? 'veg' : 'nonveg'}`} />
            <div className="tile-name">{item.name}</div>
          </div>
          <div className="tile-bottom">
            <span className="tile-price">{formatCurrency(item.price)}</span>
            {qty > 0 && onUpdateCart ? (
              <div
                className="qty-stepper compact"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => onUpdateCart(item.id, -1)}
                  aria-label="Decrease"
                >
                  <Minus size={12} />
                </button>
                <span>{qty}</span>
                <button
                  type="button"
                  onClick={() => onUpdateCart(item.id, 1)}
                  aria-label="Increase"
                >
                  <Plus size={12} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() =>
                  onUpdateCart ? onUpdateCart(item.id, 1) : onOpenCustomerPortal()
                }
              >
                <Plus size={13} /> Add to Cart
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="site-shell">
      {/* Top Website Navbar */}
      <header className="site-nav">
        <div className="site-nav-inner">
          <div className="brand">
            <BrandLogo height={38} />
            <div>
              <div className="brand-title">Food on Wheels</div>
              <div className="brand-sub">
                Indiranagar, Bengaluru • FSSAI {CART_SETTINGS.fssai}
              </div>
            </div>
          </div>

          <div className="site-nav-actions">
            <a href="#menu-showcase" className="site-nav-link">
              Menu
            </a>
            <a
              href="https://maps.google.com/?q=12.9716,77.6412"
              target="_blank"
              rel="noopener noreferrer"
              className="site-nav-link"
            >
              <MapPin size={14} /> Locate Cart
            </a>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onOpenCustomerPortal}
            >
              <UserPlus size={14} /> Customer Register / Order
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                loginConsoleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                pinInputRef.current?.focus();
              }}
            >
              <LogIn size={14} /> Staff Login
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="site-hero">
        <div className="site-hero-inner">
          <div className="site-hero-text">
            <div className="site-hero-badge">
              <Sparkles size={13} /> Freshly Fried &amp; Served Hot • Cart #01
            </div>
            <h1>Crispy Burgers, Loaded Fries &amp; Thick Shakes on Wheels</h1>
            <p>
              Order online for quick self-pickup or local Indiranagar delivery.
              Pay seamlessly via PhonePe, GPay, or Paytm and earn loyalty points
              on every order.
            </p>
            <div className="site-hero-stats">
              <span>
                <Star size={14} fill="#f59e0b" color="#f59e0b" /> 4.8 Rating
              </span>
              <span>
                <Clock size={14} /> 15 Mins Prep
              </span>
              <span>
                <ShieldCheck size={14} /> 100% Hygienic &amp; FSSAI Certified
              </span>
            </div>
            <div className="row-actions" style={{ marginTop: 18 }}>
              <button
                className="btn btn-primary btn-lg"
                onClick={onOpenCustomerPortal}
              >
                <ShoppingBag size={17} /> Order Online / Register
              </button>
              <a href="#menu-showcase" className="btn btn-secondary btn-lg">
                Explore Menu ({liveMenu.length})
              </a>
            </div>
          </div>

          <div
            id="staff-login-console"
            ref={loginConsoleRef}
            className="site-hero-login-card"
          >
            <div className="site-hero-login-head">
              <BrandLogo height={30} />
              <div>
                <h3>Staff POS Login</h3>
                <p className="muted">Counter, Warehouse, Manager &amp; Admin</p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="stack-sm">
              <label className="field">
                <span>User ID</span>
                <div className="search-box">
                  <User size={15} />
                  <input
                    type="text"
                    value={userId}
                    onChange={(e) => setUserId(e.target.value)}
                    placeholder="counter / manager / admin"
                  />
                </div>
              </label>

              <label className="field">
                <span>Numeric PIN</span>
                <div className="search-box">
                  <Lock size={15} />
                  <input
                    ref={pinInputRef}
                    type={showPin ? 'text' : 'password'}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value.replace(/\D/g, '').slice(0, 12));
                      setError('');
                    }}
                    placeholder="Tap keypad or type PIN"
                    className="pos-pin-input"
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setShowPin((prev) => !prev)}
                    title={showPin ? 'Hide PIN' : 'Show PIN'}
                    aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                  >
                    {showPin ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </label>

              <div className="pos-keypad" role="group" aria-label="POS Numeric Keypad">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'BACK'].map(
                  (key) => (
                    <button
                      key={key}
                      type="button"
                      className={`pos-keypad-btn ${
                        key === 'C' || key === 'BACK' ? 'action' : ''
                      }`}
                      onClick={() => handleKeypadPress(key)}
                      aria-label={
                        key === 'C'
                          ? 'Clear PIN'
                          : key === 'BACK'
                            ? 'Backspace'
                            : `Digit ${key}`
                      }
                    >
                      {key === 'BACK' ? <Delete size={17} /> : key === 'C' ? 'Clear' : key}
                    </button>
                  )
                )}
              </div>

              {error && <div className="error-text">{error}</div>}

              <button type="submit" className="btn btn-primary btn-lg">
                <LogIn size={16} /> Sign In
              </button>
            </form>

            <div className="demo-creds-box">
              <div className="bom-title">Quick Demo Credentials</div>
              <div className="demo-cred-btns">
                {(staffUsers && staffUsers.length > 0
                  ? staffUsers
                  : Object.entries(STAFF_CREDENTIALS).map(([uid, info]) => ({
                      userId: uid,
                      ...info,
                    }))
                ).map((info) => (
                  <button
                    key={info.userId}
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setUserId(info.userId);
                      setPassword(info.password);
                      setError('');
                    }}
                  >
                    {info.counterId ? info.displayName.split(' (')[0] : info.role} ({info.userId} / {info.password})
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Specials & Offers Strip (Moving Left to Right) */}
      {specials.length > 0 && (
        <section className="site-section">
          <div className="site-section-head">
            <h2>Today&apos;s Specials &amp; Combos</h2>
            <button
              className="btn btn-ghost btn-sm"
              onClick={onOpenCustomerPortal}
            >
              Order Now &rarr;
            </button>
          </div>
          <div className="site-marquee-wrap">
            <div className="site-marquee-track specials">
              {specials.map((item) => renderMenuCard(item, 'sp-a', 150, true))}
              {specials.map((item) => renderMenuCard(item, 'sp-b', 150, true))}
            </div>
          </div>
        </section>
      )}

      {/* Full Menu Showcase (Moving Left to Right) */}
      <section className="site-section" id="menu-showcase">
        <div className="site-section-head">
          <h2>Full Cart Menu</h2>
          <span className="muted">
            Click any item to register &amp; place an online order
          </span>
        </div>
        <div className="site-marquee-wrap">
          <div className="site-marquee-track menu">
            {liveMenu.map((item) => renderMenuCard(item, 'mn-a', 140, false))}
            {liveMenu.map((item) => renderMenuCard(item, 'mn-b', 140, false))}
          </div>
        </div>
      </section>

      {totalCartItems > 0 && (
        <button
          type="button"
          className="btn btn-primary btn-lg"
          onClick={onOpenCustomerPortal}
          style={{
            position: 'fixed',
            right: 22,
            bottom: 22,
            zIndex: 50,
            borderRadius: 999,
            boxShadow: '0 10px 28px rgba(37, 99, 235, 0.35)',
          }}
        >
          <ShoppingBag size={18} /> View Cart ({totalCartItems} items • {formatCurrency(totalCartAmount)}) →
        </button>
      )}

      {/* Footer */}
      <footer className="site-footer">
        <div>
          <strong>{CART_SETTINGS.cartName}</strong> • {CART_SETTINGS.address}
        </div>
        <div>
          GSTIN: {CART_SETTINGS.gstin} • FSSAI: {CART_SETTINGS.fssai}
        </div>
      </footer>
    </div>
  );
};
