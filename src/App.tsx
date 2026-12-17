import React, { useEffect, useState } from 'react';
import { AppSettingsScreen } from './components/AppSettingsModal';
import { BillingScreen } from './components/BillingScreen';
import { BillsScreen } from './components/BillsScreen';
import { CustomerMobilePortal } from './components/CustomerMobilePortal';
import { CustomersScreen } from './components/CustomersScreen';
import { CustomerDisplayScreen } from './components/CustomerDisplayScreen';
import { DayEndReportScreen } from './components/DayEndReportScreen';
import { DemandScreen } from './components/DemandScreen';
import { LoginScreen } from './components/LoginScreen';
import { OnlineOrdersScreen } from './components/OnlineOrdersScreen';
import { RecipesScreen } from './components/RecipesScreen';
import { ShiftLoginModal } from './components/ShiftLoginModal';
import { StockScreen } from './components/StockScreen';
import { BottomFooter, TopBar } from './components/TopBar';
import { PosProvider, usePos } from './store/PosContext';
import type { ScreenTab } from './types';

const PosShell: React.FC = () => {
  const { isAuthenticated, role } = usePos();
  const [activeTab, setActiveTab] = useState<ScreenTab>('billing');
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

  // Reset tab on logout; Manager does not use Billing; Warehouse only uses Demand, Stock, Inventory
  useEffect(() => {
    if (!isAuthenticated) {
      setActiveTab('billing');
      return;
    }
    if (role === 'Counter' && activeTab === 'stock') {
      setActiveTab('billing');
    } else if ((role === 'Manager' || role === 'Admin') && activeTab === 'billing') {
      setActiveTab('online');
    } else if (
      role === 'Warehouse' &&
      activeTab !== 'demand' &&
      activeTab !== 'stock' &&
      activeTab !== 'reports'
    ) {
      setActiveTab('demand');
    }
  }, [isAuthenticated, role, activeTab]);

  const showToast = (msg: string) => {
    setToast(msg);
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Global F1-F7 screen shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (role === 'Warehouse') {
        if (e.key === 'F3') {
          e.preventDefault();
          setActiveTab('demand');
        } else if (e.key === 'F4') {
          e.preventDefault();
          setActiveTab('stock');
        } else if (e.key === 'F5') {
          e.preventDefault();
          setActiveTab('reports');
        }
        return;
      }
      if (e.key === 'F1' && role !== 'Manager' && role !== 'Admin') {
        e.preventDefault();
        setActiveTab('billing');
      } else if (e.key === 'F2') {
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
      } else if (e.altKey && (e.key === 'o' || e.key === 'O')) {
        e.preventDefault();
        setActiveTab('online');
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [role]);

  if (!isAuthenticated) {
    return (
      <>
        <LoginScreen
          onOpenCustomerPortal={() => setShowPortalFromLogin(true)}
          cartCounts={portalCart}
          onUpdateCart={updatePortalCart}
        />
        {showPortalFromLogin && (
          <CustomerMobilePortal
            initialCart={portalCart}
            onClose={() => setShowPortalFromLogin(false)}
            onOrderPlaced={() => {
              setPortalCart({});
              setShowPortalFromLogin(false);
            }}
          />
        )}
      </>
    );
  }

  return (
    <div className={`app-shell ${activeTab === 'billing' ? 'pos-locked' : ''}`}>
      <TopBar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onShowToast={showToast}
      />

      <main className="main-content">
        {activeTab === 'billing' && role !== 'Manager' && role !== 'Admin' && (
          <BillingScreen onShowToast={showToast} />
        )}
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
        {activeTab === 'settings' && (role === 'Manager' || role === 'Admin') && (
          <AppSettingsScreen onShowToast={showToast} />
        )}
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
    return <CustomerDisplayScreen />;
  }

  const isPortalOnly = params?.get('portal') === '1';

  return (
    <PosProvider>
      {isPortalOnly ? (
        <CustomerMobilePortal
          standalone
          onOrderPlaced={() => {
            // Standalone customer portal handles its own live tracker
          }}
        />
      ) : (
        <PosShell />
      )}
    </PosProvider>
  );
}

export default App;
