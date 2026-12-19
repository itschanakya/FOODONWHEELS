import React, { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  ClipboardList,
  Globe,
  Landmark,
  LogOut,
  Package,
  Palette,
  Receipt,
  RefreshCw,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { usePos } from '../store/PosContext';
import type { ScreenTab } from '../types';
import { getExpiryStatus, getUsableStock } from '../utils/inventory';

interface TopBarProps {
  activeTab: ScreenTab;
  setActiveTab: (tab: ScreenTab) => void;
  onShowToast?: (msg: string) => void;
}

type TopBarTheme = 'mint' | 'cream' | 'lavender' | 'forest' | 'midnight';

const TOPBAR_THEMES: { id: TopBarTheme; label: string; swatch: string }[] = [
  { id: 'mint', label: 'Mint Light', swatch: '#a7f3d0' },
  { id: 'cream', label: 'Warm Cream', swatch: '#fde68a' },
  { id: 'lavender', label: 'Soft Lavender', swatch: '#ddd6fe' },
  { id: 'forest', label: 'Forest Green', swatch: '#065f46' },
  { id: 'midnight', label: 'Midnight Slate', swatch: '#0f172a' },
];

export const TopBar: React.FC<TopBarProps> = ({ activeTab, setActiveTab }) => {
  const {
    role,
    locations,
    activeCounterId,
    allowedCounterIds,
    ingredients,
    batches,
    menuItems,
    demands,
    bills,
    onlineOrders,
  } = usePos();

  const [theme, setTheme] = useState<TopBarTheme>(() => {
    const saved = localStorage.getItem('fow_topbar_theme') as TopBarTheme | null;
    return saved && TOPBAR_THEMES.some((t) => t.id === saved) ? saved : 'mint';
  });
  const [showThemeMenu, setShowThemeMenu] = useState(false);

  const selectTheme = (next: TopBarTheme) => {
    setTheme(next);
    localStorage.setItem('fow_topbar_theme', next);
    setShowThemeMenu(false);
  };

  const activeCounterName =
    locations.find((l) => l.id === activeCounterId)?.name ?? 'Counter A';
  const trimmedCounterName = activeCounterName.split(' (')[0];

  const lowStockCount = ingredients.filter(
    (ing) => getUsableStock(batches, ing.id) <= ing.reorderLevel
  ).length;

  const expiryAlertCount = batches.filter(
    (b) =>
      b.qtyRemaining > 0 &&
      getExpiryStatus(b.expiryDate) !== 'ok'
  ).length;

  const pendingApprovals = menuItems.filter(
    (m) => m.status === 'Pending approval'
  ).length;

  const activeDemands = demands.filter((d) => {
    if (role === 'Counter') {
      // Counter only gets notified when their own counter's demand is Approved
      return d.fromLocationId === activeCounterId && d.status === 'Approved';
    }
    if (role === 'Manager') {
      // Manager only gets notified for Requested demands from their assigned counters
      const inScope = !allowedCounterIds || allowedCounterIds.includes(d.fromLocationId);
      return inScope && d.status === 'Requested';
    }
    return false;
  }).length;

  const newOnlineCount =
    role === 'Counter'
      ? onlineOrders.filter(
          (o) => o.status === 'New' && (o.counterId || 'counter-a') === activeCounterId
        ).length
      : 0;

  const onlineBillNos = new Set(onlineOrders.map((o) => o.billNo).filter(Boolean));
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const activeCounterOrdersCount = bills.filter((b) => {
    if (b.status === 'Voided') return false;
    if (
      onlineBillNos.has(b.billNo) ||
      b.payments.some((p) => p.mode === 'Website' || p.mode === 'Swiggy' || p.mode === 'Zomato')
    ) {
      return false;
    }
    const bCounter = b.counterId || 'counter-a';
    if (role === 'Counter' && bCounter !== activeCounterId) {
      return false;
    }
    if (role !== 'Counter' && allowedCounterIds && !allowedCounterIds.includes(bCounter)) {
      return false;
    }
    const st =
      b.fulfillmentStatus ??
      (new Date(b.createdAt) >= startOfToday ? 'Preparing' : 'Served');
    return st === 'Preparing';
  }).length;

  const navItems: {
    id: ScreenTab;
    label: string;
    shortcut: string;
    color: string;
    icon: React.ReactNode;
    badge?: number;
  }[] = [
    {
      id: 'billing',
      label: 'Billing',
      shortcut: 'Ctrl+1',
      color: '#3b82f6',
      icon: <ShoppingCart size={20} />,
    },
    {
      id: 'orders',
      label: 'Orders',
      shortcut: 'Ctrl+2',
      color: '#0ea5e9',
      icon: <ClipboardList size={20} />,
      badge: activeCounterOrdersCount > 0 ? activeCounterOrdersCount : undefined,
    },
    {
      id: 'online',
      label: 'Online Orders',
      shortcut: 'Ctrl+3',
      color: '#10b981',
      icon: <Globe size={20} />,
      badge: newOnlineCount > 0 ? newOnlineCount : undefined,
    },
    {
      id: 'bills',
      label: 'Sales Summary',
      shortcut: 'Ctrl+4',
      color: '#06b6d4',
      icon: <Receipt size={20} />,
    },
    {
      id: 'demand',
      label: 'Demand',
      shortcut: 'F3',
      color: '#f59e0b',
      icon: <Truck size={20} />,
      badge: activeDemands > 0 ? activeDemands : undefined,
    },
    {
      id: 'stock',
      label: 'Stock',
      shortcut: 'F4',
      color: '#f43f5e',
      icon: <Package size={20} />,
      badge:
        lowStockCount + expiryAlertCount > 0
          ? lowStockCount + expiryAlertCount
          : undefined,
    },
    {
      id: 'reports',
      label: 'Inventory',
      shortcut: 'F5',
      color: '#a855f7',
      icon: <BarChart3 size={20} />,
    },
    {
      id: 'recipes',
      label: 'Recipes & Menu',
      shortcut: 'F6',
      color: '#f97316',
      icon: <BookOpen size={20} />,
      badge: pendingApprovals > 0 ? pendingApprovals : undefined,
    },
    {
      id: 'customers',
      label: 'Customers',
      shortcut: 'F7',
      color: '#ec4899',
      icon: <Users size={20} />,
    },
    {
      id: 'accounts',
      label: 'Accounts',
      shortcut: 'F8',
      color: '#0d9488',
      icon: <Landmark size={20} />,
    },
  ];

  return (
    <header className={`topbar zoho-topbar theme-${theme} no-print`}>
      <div className="zoho-topbar-inner">
        <div className="brand zoho-brand">
          <BrandLogo height={30} withTagline={false} />
          <div className="zoho-brand-text">
            <div className="brand-title">Food on Wheels</div>
            <div className="brand-sub">
              {role === 'Admin' ? 'Admin Panel' : trimmedCounterName}
            </div>
          </div>
        </div>

        <nav className="zoho-nav-tabs" aria-label="Main navigation">
          {navItems
            .filter((item) => {
              if (role === 'Counter' && item.id === 'stock') return false;
              if ((role === 'Manager' || role === 'Admin') && item.id === 'billing') return false;
              if (item.id === 'accounts' && role !== 'Admin') return false;
              return true;
            })
            .map((item) => (
              <button
                key={item.id}
                type="button"
                className={`zoho-nav-tab ${activeTab === item.id ? 'active' : ''}`}
                onClick={() => setActiveTab(item.id)}
                title={`${item.label} (${item.shortcut})`}
              >
                <span
                  className="zoho-tab-icon"
                  style={{ '--tab-color': item.color } as React.CSSProperties}
                >
                  {item.icon}
                </span>
                <span className="zoho-tab-label">{item.label}</span>
                {item.badge !== undefined && (
                  <span className="nav-badge">{item.badge}</span>
                )}
              </button>
            ))}
        </nav>

        <div className="zoho-topbar-utils">
          <div className="theme-picker-wrap">
            <button
              type="button"
              className="zoho-util-btn"
              onClick={() => setShowThemeMenu((v) => !v)}
              title="Switch Top Bar Color"
              aria-label="Switch Top Bar Color"
            >
              <Palette size={16} />
            </button>
            {showThemeMenu && (
              <div className="theme-picker-menu" onMouseLeave={() => setShowThemeMenu(false)}>
                <div className="theme-picker-title">Menu Bar Color</div>
                {TOPBAR_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`theme-picker-item ${theme === t.id ? 'active' : ''}`}
                    onClick={() => selectTheme(t.id)}
                  >
                    <span
                      className="theme-swatch"
                      style={{ background: t.swatch }}
                    />
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {(role === 'Manager' || role === 'Admin') && (
            <button
              type="button"
              className="zoho-util-btn"
              onClick={() => setActiveTab('settings')}
              title="App Settings"
              aria-label="App Settings"
            >
              <Settings size={17} />
            </button>
          )}
          <span className="zoho-role-pill" title={`Signed in as ${role}`}>
            {role}
          </span>
        </div>
      </div>
    </header>
  );
};

export const BottomFooter: React.FC<{
  setActiveTab: (tab: ScreenTab) => void;
  onShowToast: (msg: string) => void;
}> = ({ setActiveTab, onShowToast }) => {
  const {
    role,
    loggedInUser,
    loggedInDisplayName,
    logoutStaff,
    locations,
    activeCounterId,
    isOffline,
    dbConnected,
    setIsOffline,
    bills,
    syncOfflineBills,
    ingredients,
    batches,
    resetDemoData,
  } = usePos();

  const unsyncedCount = bills.filter((b) => !b.synced).length;
  const lowStockCount = ingredients.filter(
    (ing) => getUsableStock(batches, ing.id) <= ing.reorderLevel
  ).length;
  const expiryAlertCount = batches.filter(
    (b) => b.qtyRemaining > 0 && getExpiryStatus(b.expiryDate) !== 'ok'
  ).length;

  const handleToggleOffline = () => {
    if (isOffline) {
      const synced = syncOfflineBills();
      onShowToast(
        synced > 0
          ? `Back online! Synced ${synced} offline bill(s).`
          : 'Back online!'
      );
    } else {
      setIsOffline(true);
      onShowToast('Offline mode enabled — bills will queue locally.');
    }
  };

  return (
    <footer className="pos-footer no-print">
      <div className="topbar-right">
        {role === 'Counter' && (
          <span className="pill pill-slate" title="Logged-in Counter Location">
            {locations.find((l) => l.id === activeCounterId)?.name ?? activeCounterId}
          </span>
        )}

        {role !== 'Counter' && (lowStockCount > 0 || expiryAlertCount > 0) && (
          <button
            className="alert-chip"
            onClick={() => setActiveTab('stock')}
            title="View Low Stock and FEFO Expiry Alerts"
          >
            <AlertTriangle size={16} />
            <span>
              {lowStockCount} Low • {expiryAlertCount} Expiry
            </span>
          </button>
        )}

        <button
          className={`status-pill ${isOffline ? 'offline' : 'online'}`}
          onClick={handleToggleOffline}
          title="Click to simulate Offline / Online sync"
        >
          {isOffline ? <WifiOff size={16} /> : <Wifi size={16} />}
          <span>
            {isOffline
              ? `Offline${unsyncedCount > 0 ? ` (${unsyncedCount} queued)` : ''}`
              : unsyncedCount > 0
              ? `Sync (${unsyncedCount})`
              : dbConnected
              ? 'Online • SQLite DB'
              : 'Online (Local)'}
          </span>
        </button>

        <div className="user-badge-pill">
          <span>
            {loggedInDisplayName || loggedInUser || role.toLowerCase()} • <strong>{role}</strong>
          </span>
          <button
            className="logout-btn"
            onClick={() => {
              logoutStaff();
              onShowToast('Signed out');
            }}
            title="Switch User / Logout"
          >
            <LogOut size={15} /> Logout
          </button>
        </div>

        {(role === 'Manager' || role === 'Admin') && (
          <button
            className="icon-btn"
            onClick={() => setActiveTab('settings')}
            title="App Settings (UPI ID, QR & Store Info)"
          >
            <Settings size={17} />
          </button>
        )}

        <button
          className="icon-btn"
          onClick={() => {
            if (
              window.confirm(
                'Reset all demo bills, stock, and ledger to initial state?'
              )
            ) {
              resetDemoData();
              onShowToast('Demo data reset to initial state.');
            }
          }}
          title="Reset demo data"
        >
          <RefreshCw size={17} />
        </button>
      </div>
    </footer>
  );
};
