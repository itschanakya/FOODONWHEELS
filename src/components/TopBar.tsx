import React, { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Globe,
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
    ingredients,
    batches,
    menuItems,
    demands,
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
    role === 'Warehouse'
      ? 'Frozen Warehouse'
      : locations.find((l) => l.id === activeCounterId)?.name ?? 'Counter A';
  const trimmedCounterName = activeCounterName.split(' (')[0];

  const scopedLoc = role === 'Warehouse' ? 'warehouse' : undefined;
  const lowStockCount = ingredients.filter(
    (ing) => getUsableStock(batches, ing.id, scopedLoc) <= ing.reorderLevel
  ).length;

  const expiryAlertCount = batches.filter(
    (b) =>
      (!scopedLoc || (b.locationId || 'counter-a') === scopedLoc) &&
      b.qtyRemaining > 0 &&
      getExpiryStatus(b.expiryDate) !== 'ok'
  ).length;

  const pendingApprovals = menuItems.filter(
    (m) => m.status === 'Pending approval'
  ).length;

  const activeDemands = demands.filter(
    (d) =>
      d.status === 'Requested' ||
      d.status === 'Approved' ||
      d.status === 'Dispatched'
  ).length;

  const newOnlineCount = onlineOrders.filter((o) => o.status === 'New').length;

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
      shortcut: 'F1',
      color: '#3b82f6',
      icon: <ShoppingCart size={20} />,
    },
    {
      id: 'bills',
      label: 'Sales Summary',
      shortcut: 'F2',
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
      id: 'online',
      label: 'Online Orders',
      shortcut: 'Alt+O',
      color: '#10b981',
      icon: <Globe size={20} />,
      badge: newOnlineCount > 0 ? newOnlineCount : undefined,
    },
  ];

  return (
    <header className={`topbar zoho-topbar theme-${theme} no-print`}>
      <div className="zoho-topbar-inner">
        <div className="brand zoho-brand">
          <BrandLogo height={30} withTagline={false} />
          <div className="zoho-brand-text">
            <div className="brand-title">Food on Wheels</div>
            <div className="brand-sub">{trimmedCounterName}</div>
          </div>
        </div>

        <nav className="zoho-nav-tabs" aria-label="Main navigation">
          {navItems
            .filter((item) => {
              if (role === 'Counter' && item.id === 'stock') return false;
              if (role === 'Manager' && item.id === 'billing') return false;
              if (role === 'Warehouse') {
                return (
                  item.id === 'demand' ||
                  item.id === 'stock' ||
                  item.id === 'reports'
                );
              }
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
    setActiveCounterId,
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
        {role === 'Admin' && (
          <select
            className="counter-select"
            value={activeCounterId}
            onChange={(e) => {
              setActiveCounterId(e.target.value);
              onShowToast(
                `Active Counter: ${
                  locations.find((l) => l.id === e.target.value)?.name ??
                  e.target.value
                }`
              );
            }}
            title="Active Counter Location"
          >
            {locations
              .filter((l) => l.type === 'Counter')
              .map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
          </select>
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
