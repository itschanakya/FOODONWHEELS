import React, { useMemo, useState } from 'react';
import {
  Clock,
  Lock,
  LogIn,
  MapPin,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { CART_SETTINGS } from '../data/seed';
import { STAFF_CREDENTIALS, usePos } from '../store/PosContext';
import { formatCurrency } from '../utils/inventory';

interface LoginScreenProps {
  onOpenCustomerPortal: () => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onOpenCustomerPortal,
}) => {
  const { loginStaff, menuItems, staffUsers } = usePos();

  const [showLoginModal, setShowLoginModal] = useState(false);
  const [userId, setUserId] = useState('counter');
  const [password, setPassword] = useState('123');
  const [error, setError] = useState('');

  const liveMenu = useMemo(
    () => menuItems.filter((m) => m.status === 'Live'),
    [menuItems]
  );

  const specials = useMemo(
    () => liveMenu.filter((m) => m.tag === "Today's Special" || m.tag === 'Offer'),
    [liveMenu]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = loginStaff(userId, password);
    if (!res.ok) {
      setError(res.error || 'Invalid User ID or Password');
    } else {
      setError('');
      setShowLoginModal(false);
    }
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
                setError('');
                setShowLoginModal(true);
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

          <div className="site-hero-card">
            <img
              src="https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=700&q=80"
              alt="Food on Wheels Signature Burger"
              className="site-hero-img"
            />
            <div className="site-hero-float">
              <strong>Today&apos;s Special</strong>
              <span>Crispy Chicken Burger • ₹119</span>
            </div>
          </div>
        </div>
      </section>

      {/* Specials & Offers Strip */}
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
          <div className="site-grid">
            {specials.map((item) => (
              <div
                key={item.id}
                className="site-dish-card"
                onClick={onOpenCustomerPortal}
              >
                <div className="tile-photo-wrap" style={{ height: 150 }}>
                  {item.image && (
                    <img
                      src={item.image}
                      alt={item.name}
                      className="tile-photo"
                    />
                  )}
                  {item.tag && (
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
                    <span
                      className={`fssai-mark ${item.isVeg ? 'veg' : 'nonveg'}`}
                    />
                    <div className="tile-name">{item.name}</div>
                  </div>
                  <div className="tile-bottom">
                    <span className="tile-price">
                      {formatCurrency(item.price)}
                    </span>
                    <span className="btn btn-primary btn-sm">Order</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Full Menu Showcase */}
      <section className="site-section" id="menu-showcase">
        <div className="site-section-head">
          <h2>Full Cart Menu</h2>
          <span className="muted">
            Click any item to register &amp; place an online order
          </span>
        </div>
        <div className="site-grid">
          {liveMenu.map((item) => (
            <div
              key={item.id}
              className="site-dish-card"
              onClick={onOpenCustomerPortal}
            >
              <div className="tile-photo-wrap" style={{ height: 140 }}>
                {item.image && (
                  <img
                    src={item.image}
                    alt={item.name}
                    className="tile-photo"
                  />
                )}
              </div>
              <div className="tile-body">
                <div className="tile-title-row">
                  <span
                    className={`fssai-mark ${item.isVeg ? 'veg' : 'nonveg'}`}
                  />
                  <div className="tile-name">{item.name}</div>
                </div>
                <div className="tile-bottom">
                  <span className="tile-price">
                    {formatCurrency(item.price)}
                  </span>
                  <span className="muted">{item.category}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer className="site-footer">
        <div>
          <strong>{CART_SETTINGS.cartName}</strong> • {CART_SETTINGS.address}
        </div>
        <div>
          GSTIN: {CART_SETTINGS.gstin} • FSSAI: {CART_SETTINGS.fssai}
        </div>
      </footer>

      {/* Staff Login Modal (Top-Right Login Button) */}
      {showLoginModal && (
        <div
          className="modal-backdrop"
          onClick={() => setShowLoginModal(false)}
        >
          <div
            className="modal-card"
            style={{ maxWidth: 420 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div className="row-actions">
                <BrandLogo height={34} />
                <div>
                  <h3>Staff POS Login</h3>
                  <p className="muted">Food on Wheels — Counter, Manager &amp; Admin</p>
                </div>
              </div>
              <button
                className="icon-btn"
                onClick={() => setShowLoginModal(false)}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="stack-md">
              <label className="field">
                <span>User ID</span>
                <div className="search-box">
                  <User size={15} />
                  <input
                    type="text"
                    value={userId}
                    onChange={(e) => setUserId(e.target.value)}
                    placeholder="counter / manager / admin"
                    autoFocus
                  />
                </div>
              </label>

              <label className="field">
                <span>Password</span>
                <div className="search-box">
                  <Lock size={15} />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                  />
                </div>
              </label>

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
                  : Object.entries(STAFF_CREDENTIALS).map(([userId, info]) => ({
                      userId,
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
      )}
    </div>
  );
};
