import React, { useMemo, useRef, useState } from 'react';
import {
  Clock,
  Eye,
  EyeOff,
  Flame,
  LogIn,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { CART_SETTINGS } from '../data/seed';
import { usePos } from '../store/PosContext';
import { formatCurrency } from '../utils/inventory';

/**
 * Demo role shortcuts. Only rendered in development builds (or when VITE_DEMO_MODE=true).
 * These are the factory demo accounts of a fresh dev database - never read from live staff data.
 */
const DEMO_MODE =
  import.meta.env.DEV || import.meta.env.VITE_DEMO_MODE === 'true';
const DEMO_ROLES = [
  { role: 'Counter', userId: 'COUNTER', pin: '123' },
  { role: 'Manager', userId: 'MANAGER', pin: '1234' },
  { role: 'Admin', userId: 'ADMIN', pin: '9999' },
] as const;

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

  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const loginConsoleRef = useRef<HTMLDivElement | null>(null);
  const pinInputRef = useRef<HTMLInputElement | null>(null);

  const liveMenu = useMemo(
    () => menuItems.filter((m) => m.status === 'Live' && m.isActive !== false),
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const res = await loginStaff(userId.trim(), password);
      if (!res.ok) {
        setError(res.error || 'Invalid User ID or Numeric PIN');
      } else {
        setError('');
      }
    } finally {
      setBusy(false);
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
    showPromoTag: boolean
  ) => {
    const qty = cartCounts[item.id] || 0;
    return (
      <div key={`${keyPrefix}-${item.id}`} className="site-dish-card">
        <div className="tile-photo-wrap site-dish-photo">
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
            <BrandLogo height={44} />
            <div>
              <div
                className="brand-title"
                style={{ fontSize: 22, fontWeight: 800, letterSpacing: '0.02em', lineHeight: 1.15 }}
              >
                FOOD ON WHEELS
              </div>
              <div className="brand-sub" style={{ fontSize: 12 }}>
                Freshly Fried &amp; Served Hot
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
            {/* Top Hero Headline & Highlights */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '10px 14px',
                marginBottom: 'clamp(6px, 1vh, 12px)',
                borderRadius: 12,
                background: 'linear-gradient(135deg, rgba(37, 99, 235, 0.22), rgba(15, 23, 42, 0.72))',
                border: '1px solid rgba(148, 163, 184, 0.22)',
              }}
            >
              <div style={{ minWidth: 220 }}>
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11,
                    fontWeight: 700,
                    color: '#fbbf24',
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    marginBottom: 2,
                  }}
                >
                  <Flame size={13} /> Freshly Prepared on Wheels
                </div>
                <div style={{ fontSize: 'clamp(16px, 1.5vw, 20px)', fontWeight: 800, color: '#f8fafc', lineHeight: 1.2 }}>
                  {CART_SETTINGS.cartName} &mdash; Hot Burgers, Momos, Wraps &amp; Biryani
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <span className="pill" style={{ background: 'rgba(16, 185, 129, 0.18)', color: '#6ee7b7', border: '1px solid rgba(16, 185, 129, 0.35)' }}>
                  <Clock size={12} /> 15 min Pickup
                </span>
                <span className="pill" style={{ background: 'rgba(56, 189, 248, 0.18)', color: '#7dd3fc', border: '1px solid rgba(56, 189, 248, 0.35)' }}>
                  <Sparkles size={12} /> {liveMenu.length} Live Dishes
                </span>
                <span className="pill" style={{ background: 'rgba(245, 158, 11, 0.18)', color: '#fcd34d', border: '1px solid rgba(245, 158, 11, 0.35)' }}>
                  <ShieldCheck size={12} /> FSSAI Certified
                </span>
              </div>
            </div>

            {/* Slow-Motion Floating Specials & Full Menu Strips (Left of Login Box) */}
            {(specials.length > 0 || liveMenu.length > 0) && (
              <div>
                <div
                  className="row-actions"
                  style={{ justifyContent: 'space-between', marginBottom: 4 }}
                >
                  <span style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0' }}>
                    Today&apos;s Specials &amp; Combos
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ color: '#7dd3fc' }}
                    onClick={onOpenCustomerPortal}
                  >
                    Order Now &rarr;
                  </button>
                </div>
                <div className="site-marquee-wrap" style={{ color: 'var(--text)' }}>
                  <div className="site-marquee-track specials">
                    {(specials.length > 0 ? specials : liveMenu).map((item) =>
                      renderMenuCard(item, 'hero-sp-a', true)
                    )}
                    {(specials.length > 0 ? specials : liveMenu).map((item) =>
                      renderMenuCard(item, 'hero-sp-b', true)
                    )}
                  </div>
                </div>
              </div>
            )}

            {liveMenu.length > 0 && (
              <div id="menu-showcase" style={{ marginTop: 'clamp(6px, 1vh, 12px)' }}>
                <div
                  className="row-actions"
                  style={{ justifyContent: 'space-between', marginBottom: 4 }}
                >
                  <span style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0' }}>
                    Full Cart Menu ({liveMenu.length})
                  </span>
                  <span style={{ fontSize: 11.5, color: '#94a3b8' }}>
                    Click any item to order online
                  </span>
                </div>
                <div className="site-marquee-wrap" style={{ color: 'var(--text)' }}>
                  <div className="site-marquee-track menu">
                    {liveMenu.map((item) => renderMenuCard(item, 'hero-mn-a', false))}
                    {liveMenu.map((item) => renderMenuCard(item, 'hero-mn-b', false))}
                  </div>
                </div>
              </div>
            )}

            {/* Bottom Quick Highlights & Order CTA Strip */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: 10,
                marginTop: 'clamp(8px, 1.2vh, 14px)',
              }}
            >
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'rgba(15, 23, 42, 0.65)',
                  border: '1px solid rgba(148, 163, 184, 0.2)',
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 700, color: '#f8fafc', marginBottom: 3 }}>
                  Popular Categories
                </div>
                <div style={{ fontSize: 11.5, color: '#94a3b8', lineHeight: 1.4 }}>
                  Burgers &bull; Momos &bull; Wraps &bull; Biryani &bull; Fries &bull; Combos
                </div>
              </div>

              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'rgba(15, 23, 42, 0.65)',
                  border: '1px solid rgba(148, 163, 184, 0.2)',
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 700, color: '#f8fafc', marginBottom: 3 }}>
                  Cart Hours &amp; Pickup
                </div>
                <div style={{ fontSize: 11.5, color: '#94a3b8', lineHeight: 1.4 }}>
                  Open Daily: 11:00 AM &ndash; 11:00 PM &bull; UPI / Cash / Card
                </div>
              </div>

              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'rgba(37, 99, 235, 0.18)',
                  border: '1px solid rgba(59, 130, 246, 0.35)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#f8fafc' }}>
                    Skip the Queue
                  </div>
                  <div style={{ fontSize: 11, color: '#bfdbfe' }}>
                    Order online &amp; pay via UPI
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={onOpenCustomerPortal}
                  style={{ whiteSpace: 'nowrap' }}
                >
                  Order Now
                </button>
              </div>
            </div>
          </div>

          <div
            id="staff-login-console"
            ref={loginConsoleRef}
            className="site-hero-login-card"
          >
            <div className="site-hero-login-head">
              <div className="fow-badge-square">FOW</div>
              <div>
                <h3>Staff sign in</h3>
                <p>Counter, manager &amp; admin</p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="site-hero-login-form">
              <label className="field" style={{ gap: 5 }}>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: '#1f2937' }}>User ID</span>
                {staffUsers && staffUsers.length > 0 ? (
                  <select
                    className="login-pill-input"
                    value={userId}
                    onChange={(e) => {
                      setUserId(e.target.value);
                      setPassword('');
                      setError('');
                      if (e.target.value) pinInputRef.current?.focus();
                    }}
                  >
                    <option value="">Select your User ID</option>
                    {staffUsers.map((u) => (
                      <option key={u.userId} value={u.userId.toUpperCase()}>
                        {u.userId.toUpperCase()} — {u.displayName} ({u.role})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    className="login-pill-input"
                    value={userId}
                    onChange={(e) => {
                      setUserId(e.target.value);
                      setError('');
                    }}
                    placeholder="Enter your user ID"
                  />
                )}
              </label>

              <label className="field" style={{ gap: 5 }}>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: '#1f2937' }}>Numeric PIN</span>
                <div className="login-pin-wrap">
                  <input
                    ref={pinInputRef}
                    type={showPin ? 'text' : 'password'}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="off"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value.replace(/\D/g, '').slice(0, 12));
                      setError('');
                    }}
                    placeholder="••••••"
                    className="login-pill-input"
                    style={{ paddingRight: 40, letterSpacing: showPin ? '0.06em' : '0.2em' }}
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    style={{
                      position: 'absolute',
                      right: 8,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      border: 'none',
                      background: 'transparent',
                    }}
                    onClick={() => setShowPin((prev) => !prev)}
                    title={showPin ? 'Hide PIN' : 'Show PIN'}
                    aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                  >
                    {showPin ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </label>

              <div className="pos-keypad" style={{ gap: 8 }} role="group" aria-label="POS Numeric Keypad">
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
                      {key === 'BACK' ? 'Del' : key === 'C' ? 'Clear' : key}
                    </button>
                  )
                )}
              </div>

              {error && <div className="error-text">{error}</div>}

              <button
                type="submit"
                disabled={busy}
                className={`login-submit-pill ${userId.trim() && password.trim() ? 'ready' : ''}`}
              >
                {busy ? 'Signing in…' : 'Sign in'}
              </button>
            </form>

            {DEMO_MODE && (
              <div className="login-demo-roles">
                <div className="login-demo-roles-title">Quick demo roles (dev only)</div>
                <div className="login-demo-roles-list">
                  {DEMO_ROLES.map((d) => (
                    <button
                      key={d.role}
                      type="button"
                      className="login-role-pill"
                      onClick={() => {
                        setUserId(d.userId);
                        setPassword(d.pin);
                        setError('');
                      }}
                    >
                      {d.role}
                    </button>
                  ))}
                </div>
              </div>
            )}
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
        <span>
          <strong>FOOD ON WHEELS</strong> &bull; GSTIN: {CART_SETTINGS.gstin} &bull; FSSAI:{' '}
          {CART_SETTINGS.fssai} &bull; &copy; {new Date().getFullYear()} PRAVEEN KUMAR &bull; All
          Rights Reserved.
        </span>
      </footer>
    </div>
  );
};
