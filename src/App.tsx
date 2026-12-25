import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { BillingScreen } from './components/BillingScreen';
import { LoginScreen } from './components/LoginScreen';
import { PinSecurityPrompt } from './components/PinSecurityPrompt';
import { ShiftLoginModal } from './components/ShiftLoginModal';
import { BottomFooter, TopBar } from './components/TopBar';
import { PosProvider, usePos } from './store/PosContext';
import type { ScreenTab } from './types';
import {
  bindAudioUnlock,
  playDemandAcceptedSound,
  playOnlineOrderSound,
} from './utils/notificationSound';

const AccountsScreen = lazy(() =>
  import('./components/AccountsScreen').then((m) => ({ default: m.AccountsScreen }))
);
const AppSettingsScreen = lazy(() =>
  import('./components/AppSettingsModal').then((m) => ({ default: m.AppSettingsScreen }))
);
const BillsScreen = lazy(() =>
  import('./components/BillsScreen').then((m) => ({ default: m.BillsScreen }))
);
const CustomerMobilePortal = lazy(() =>
  import('./components/CustomerMobilePortal').then((m) => ({
    default: m.CustomerMobilePortal,
  }))
);
const CustomersScreen = lazy(() =>
  import('./components/CustomersScreen').then((m) => ({ default: m.CustomersScreen }))
);
const CustomerDisplayScreen = lazy(() =>
  import('./components/CustomerDisplayScreen').then((m) => ({
    default: m.CustomerDisplayScreen,
  }))
);
const DayEndReportScreen = lazy(() =>
  import('./components/DayEndReportScreen').then((m) => ({
    default: m.DayEndReportScreen,
  }))
);
const DemandScreen = lazy(() =>
  import('./components/DemandScreen').then((m) => ({ default: m.DemandScreen }))
);
const OnlineOrdersScreen = lazy(() =>
  import('./components/OnlineOrdersScreen').then((m) => ({
    default: m.OnlineOrdersScreen,
  }))
);
const OrdersScreen = lazy(() =>
  import('./components/OrdersScreen').then((m) => ({ default: m.OrdersScreen }))
);
const RecipesScreen = lazy(() =>
  import('./components/RecipesScreen').then((m) => ({ default: m.RecipesScreen }))
);
const StockScreen = lazy(() =>
  import('./components/StockScreen').then((m) => ({ default: m.StockScreen }))
);

const ScreenFallback = () => (
  <div className="card pad-md muted" style={{ margin: 16, textAlign: 'center' }}>
    Loading screen…
  </div>
);

const PosShell: React.FC = () => {
  const {
    isAuthenticated,
    role,
    activeCounterId,
    allowedCounterIds,
    onlineOrders,
    demands,
    authReady,
  } = usePos();
  const [activeTab, setActiveTabState] = useState<ScreenTab>(() => {
    const saved = sessionStorage.getItem('fow_active_tab') as ScreenTab | null;
    return saved || 'billing';
  });
  const setActiveTab = (tab: ScreenTab) => {
    setActiveTabState(tab);
    sessionStorage.setItem('fow_active_tab', tab);
  };
  const [toast, setToast] = useState<string | null>(null);
  const [showPortalFromLogin, setShowPortalFromLogin] = useState(false);
  const [portalCart, setPortalCart] = useState<Record<string, number>>({});

  const updatePortalCart = (menuItemId: string, delta: number) => {
    setPortalCart((prev) => {
      const nextQty = (prev[menuItemId] || 0) + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[menuItemId];
        return copy;
      }
      return { ...prev, [menuItemId]: nextQty };
    });
  };

  // Reset tab on logout; Manager & Admin do not use Billing
  useEffect(() => {
    if (!authReady) return;
    if (!isAuthenticated) {
      setActiveTab('billing');
      return;
    }
    if (role === 'Counter' && activeTab === 'stock') {
      setActiveTab('billing');
    } else if ((role === 'Manager' || role === 'Admin') && activeTab === 'billing') {
      setActiveTab('online');
    }
  }, [authReady, isAuthenticated, role, activeTab]);

  const showToast = (msg: string) => {
    setToast(msg);
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Unlock Web Audio on first user interaction
  useEffect(() => bindAudioUnlock(), []);

  // Auto-reload browser in real time whenever a new production build (dist/index.html) is deployed
  useEffect(() => {
    if (!import.meta.env.PROD) return;
    let initialVersion: string | null = null;
    let cancelled = false;
    const checkBuild = async () => {
      try {
        const res = await fetch('/api/build-version', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { version?: string };
        if (!data.version || data.version === 'dev' || cancelled) return;
        if (initialVersion === null) {
          initialVersion = data.version;
        } else if (data.version !== initialVersion) {
          window.location.reload();
        }
      } catch {
        // ignore transient network errors
      }
    };
    checkBuild();
    const id = window.setInterval(checkBuild, 4000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  // Track seen New online orders & Demand statuses to play distinct notification sounds
  const seenNewOnlineIdsRef = useRef<Set<string> | null>(null);
  const seenDemandStatusRef = useRef<Map<string, string> | null>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      seenNewOnlineIdsRef.current = null;
      seenDemandStatusRef.current = null;
      return;
    }
    seenNewOnlineIdsRef.current = null;
    seenDemandStatusRef.current = null;
  }, [isAuthenticated, role, activeCounterId]);

  useEffect(() => {
    if (!isAuthenticated || role !== 'Counter') return;
    const scopedNewIds = new Set(
      onlineOrders
        .filter(
          (o) => o.status === 'New' && (o.counterId || 'counter-a') === activeCounterId
        )
        .map((o) => o.id)
    );

    if (seenNewOnlineIdsRef.current === null) {
      seenNewOnlineIdsRef.current = scopedNewIds;
      return;
    }

    let hasNewOrder = false;
    for (const id of scopedNewIds) {
      if (!seenNewOnlineIdsRef.current.has(id)) {
        hasNewOrder = true;
        break;
      }
    }
    seenNewOnlineIdsRef.current = scopedNewIds;

    if (hasNewOrder) {
      playOnlineOrderSound();
      setToast('New Online Order received!');
    }
  }, [isAuthenticated, onlineOrders, role, activeCounterId, allowedCounterIds]);

  useEffect(() => {
    if (!isAuthenticated || role !== 'Counter') return;
    const scopedDemands = demands.filter((d) => d.fromLocationId === activeCounterId);

    const nextMap = new Map<string, string>();
    for (const d of scopedDemands) {
      nextMap.set(d.id, d.status);
    }

    if (seenDemandStatusRef.current === null) {
      seenDemandStatusRef.current = nextMap;
      return;
    }

    let newlyAccepted = false;
    for (const d of scopedDemands) {
      const prevStatus = seenDemandStatusRef.current.get(d.id);
      if (prevStatus && prevStatus !== d.status && d.status === 'Approved') {
        newlyAccepted = true;
        break;
      }
    }
    seenDemandStatusRef.current = nextMap;

    if (newlyAccepted) {
      playDemandAcceptedSound();
      setToast('Demand approved!');
    }
  }, [isAuthenticated, demands, role, activeCounterId]);

  // Global screen shortcuts (Ctrl+1..4 + F-keys)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey && e.key === '1') || (e.key === 'F1' && role !== 'Manager' && role !== 'Admin')) {
        if (role !== 'Manager' && role !== 'Admin') {
          e.preventDefault();
          setActiveTab('billing');
        }
      } else if ((e.ctrlKey && e.key === '2') || (e.altKey && (e.key === 'c' || e.key === 'C'))) {
        e.preventDefault();
        setActiveTab('orders');
      } else if ((e.ctrlKey && e.key === '3') || (e.altKey && (e.key === 'o' || e.key === 'O'))) {
        e.preventDefault();
        setActiveTab('online');
      } else if ((e.ctrlKey && e.key === '4') || e.key === 'F2') {
        e.preventDefault();
        setActiveTab('bills');
      } else if (e.key === 'F3') {
        e.preventDefault();
        setActiveTab('demand');
      } else if (e.key === 'F4' && role !== 'Counter') {
        e.preventDefault();
        setActiveTab('stock');
      } else if (e.key === 'F5') {
        e.preventDefault();
        setActiveTab('reports');
      } else if (e.key === 'F6') {
        e.preventDefault();
        setActiveTab('recipes');
      } else if (e.key === 'F7') {
        e.preventDefault();
        setActiveTab('customers');
      } else if (e.key === 'F8' && role === 'Admin') {
        e.preventDefault();
        setActiveTab('accounts');
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [role]);

  if (!authReady) {
    // Waiting for the server to validate any stored session token
    return null;
  }

  if (!isAuthenticated) {
    return (
      <>
        <LoginScreen
          onOpenCustomerPortal={() => setShowPortalFromLogin(true)}
          cartCounts={portalCart}
          onUpdateCart={updatePortalCart}
        />
        {showPortalFromLogin && (
          <Suspense fallback={<ScreenFallback />}>
            <CustomerMobilePortal
              initialCart={portalCart}
              onClose={() => setShowPortalFromLogin(false)}
              onOrderPlaced={() => {
                setPortalCart({});
                setShowPortalFromLogin(false);
              }}
            />
          </Suspense>
        )}
      </>
    );
  }

  return (
    <div className={`app-shell ${activeTab === 'billing' ? 'pos-locked' : ''}`}>
      <PinSecurityPrompt />
      <TopBar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onShowToast={showToast}
      />

      <main className="main-content">
        <Suspense fallback={<ScreenFallback />}>
          {activeTab === 'billing' && role !== 'Manager' && role !== 'Admin' && (
            <BillingScreen onShowToast={showToast} />
          )}
          {activeTab === 'orders' && <OrdersScreen onShowToast={showToast} />}
          {activeTab === 'online' && (
            <OnlineOrdersScreen
              onShowToast={showToast}
              onOpenBilling={
                role !== 'Manager' && role !== 'Admin'
                  ? () => setActiveTab('billing')
                  : undefined
              }
            />
          )}
          {activeTab === 'bills' && <BillsScreen onShowToast={showToast} />}
          {activeTab === 'demand' && <DemandScreen onShowToast={showToast} />}
          {activeTab === 'stock' && role !== 'Counter' && <StockScreen onShowToast={showToast} />}
          {activeTab === 'reports' && (
            <DayEndReportScreen onShowToast={showToast} />
          )}
          {activeTab === 'recipes' && <RecipesScreen onShowToast={showToast} />}
          {activeTab === 'customers' && <CustomersScreen onShowToast={showToast} />}
          {activeTab === 'accounts' && role === 'Admin' && (
            <AccountsScreen onShowToast={showToast} />
          )}
          {activeTab === 'settings' && (role === 'Manager' || role === 'Admin') && (
            <AppSettingsScreen onShowToast={showToast} />
          )}
        </Suspense>
      </main>

      {toast && <div className="toast no-print">{toast}</div>}
      <ShiftLoginModal onShowToast={showToast} />
      <BottomFooter setActiveTab={setActiveTab} onShowToast={showToast} />
    </div>
  );
};

export function App() {
  const params =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search)
      : null;

  if (params?.get('customer-display') === '1') {
    return (
      <Suspense fallback={<ScreenFallback />}>
        <CustomerDisplayScreen />
      </Suspense>
    );
  }

  const isPortalOnly = params?.get('portal') === '1';

  return (
    <PosProvider>
      {isPortalOnly ? (
        <Suspense fallback={<ScreenFallback />}>
          <CustomerMobilePortal
            standalone
            onOrderPlaced={() => {
              // Standalone customer portal handles its own live tracker
            }}
          />
        </Suspense>
      ) : (
        <PosShell />
      )}
    </PosProvider>
  );
}

export default App;
