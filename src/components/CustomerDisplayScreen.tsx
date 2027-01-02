import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  CreditCard,
  Maximize2,
  Minimize2,
  Phone,
  QrCode,
  Receipt,
  ShoppingBag,
  Sparkles,
  Split,
  User,
  Utensils,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { DesignerQrCode } from './DesignerQrCode';
import { OfferHangingTag } from './OfferHangingTag';
import { SEED_MENU_ITEMS } from '../data/seed';
import type { MenuItem } from '../types';
import { formatCurrency, formatDateTime } from '../utils/inventory';

export interface CustomerDisplayItem {
  name: string;
  qty: number;
  lineTotal: number;
  unitPrice?: number;
  image?: string;
  isVeg?: boolean;
  gstRate?: number;
  modifiers?: { id: string; name: string; price: number }[];
  note?: string;
}

export interface CustomerDisplayPayload {
  type:
    | 'cart'
    | 'upi_qr'
    | 'cash_payment'
    | 'card_payment'
    | 'split_payment'
    | 'paid';
  storeName: string;
  counterId?: string;
  counterName?: string;
  storeAddress?: string;
  gstin?: string;
  fssai?: string;
  upiId: string;
  payeeName: string;
  grandTotal: number;
  cashTendered?: number;
  changeDue?: number;
  splitCashAmount?: number;
  splitBalanceMode?: 'UPI' | 'Card';
  splitBalanceAmount?: number;
  subtotal?: number;
  discountPct?: number;
  discountAmount?: number;
  taxAmount?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  pointsRedeemed?: number;
  pointsEarned?: number;
  cashierRole?: string;
  createdAt?: string;
  payments?: { mode: string; amount: number }[];
  customerName?: string;
  customerPhone?: string;
  orderType?: string;
  items: CustomerDisplayItem[];
  billNo?: string;
}

const STORAGE_KEY = 'fow_customer_display_state';

function loadIdleMenuItems(): MenuItem[] {
  try {
    const raw = localStorage.getItem('frostbyte_pos_state_v2');
    if (raw) {
      const parsed = JSON.parse(raw) as { menuItems?: MenuItem[] };
      if (Array.isArray(parsed.menuItems) && parsed.menuItems.length > 0) {
        return parsed.menuItems.filter((m) => m.status === 'Live' && m.isActive !== false);
      }
    }
  } catch {
    // ignore
  }
  return SEED_MENU_ITEMS.filter((m) => m.status === 'Live' && m.isActive !== false);
}

export const CustomerDisplayScreen: React.FC = () => {
  const [payload, setPayload] = useState<CustomerDisplayPayload>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw) as CustomerDisplayPayload;
    } catch {
      // ignore
    }
    return {
      type: 'cart',
      storeName: 'Food on Wheels',
      upiId: '',
      payeeName: 'Food on Wheels',
      grandTotal: 0,
      items: [],
    };
  });
  const [isFullScreen, setIsFullScreen] = useState<boolean>(
    () => localStorage.getItem('fow_customer_display_full') !== '0'
  );
  const [lanHost, setLanHost] = useState<string>('');
  const [bannerUrl, setBannerUrl] = useState<string>(() => {
    try {
      const raw = localStorage.getItem('frostbyte_pos_state_v2');
      if (raw) {
        const parsed = JSON.parse(raw) as { appSettings?: { customerDisplayBanner?: string } };
        return parsed?.appSettings?.customerDisplayBanner || '';
      }
    } catch {
      // ignore
    }
    return '';
  });
  const [banners, setBanners] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('frostbyte_pos_state_v2');
      if (raw) {
        const parsed = JSON.parse(raw) as { appSettings?: { customerDisplayBanners?: string[] } };
        return Array.isArray(parsed?.appSettings?.customerDisplayBanners)
          ? parsed.appSettings.customerDisplayBanners
          : [];
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [bannerIntervalSec, setBannerIntervalSec] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('frostbyte_pos_state_v2');
      if (raw) {
        const parsed = JSON.parse(raw) as {
          appSettings?: { customerDisplayBannerIntervalSec?: number };
        };
        return Number(parsed?.appSettings?.customerDisplayBannerIntervalSec) || 4;
      }
    } catch {
      // ignore
    }
    return 4;
  });
  const [bannerIdx, setBannerIdx] = useState(0);

  useEffect(() => {
    if (banners.length <= 1) return;
    const ms = Math.max(1500, (bannerIntervalSec || 4) * 1000);
    const id = setInterval(() => {
      setBannerIdx((prev) => (prev + 1) % banners.length);
    }, ms);
    return () => clearInterval(id);
  }, [banners.length, bannerIntervalSec]);

  const urlCartId =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('cart')?.trim() || ''
      : '';
  const effectiveCounterId = payload.counterId || urlCartId || 'counter-a';
  const effectiveCounterLabel =
    payload.counterName ||
    (effectiveCounterId === 'counter-b' ? 'Counter B (Nearby Cart)' : 'Counter A (Main Cart)');

  useEffect(() => {
    fetch('/api/network-info')
      .then((r) => r.json())
      .then((data) => {
        if (data?.ip && data.ip !== '127.0.0.1') {
          setLanHost(String(data.ip));
        }
      })
      .catch(() => {});
  }, []);

  const portalUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const isLocal =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1';
    const baseOrigin =
      isLocal && lanHost
        ? `${window.location.protocol}//${lanHost}:${window.location.port || '5177'}`
        : window.location.origin;
    return `${baseOrigin}/?portal=1&cart=${encodeURIComponent(effectiveCounterId)}`;
  }, [effectiveCounterId, lanHost]);

  useEffect(() => {
    const channel = new BroadcastChannel('fow_customer_display');
    channel.onmessage = (event) => {
      if (event.data) {
        if (event.data.type === 'display_mode') {
          setIsFullScreen(Boolean(event.data.isFullScreen));
          return;
        }
        if (event.data.type === 'banner_update') {
          setBannerUrl(String(event.data.bannerUrl || ''));
          return;
        }
        setPayload(event.data as CustomerDisplayPayload);
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === 'fow_customer_display_full') {
        setIsFullScreen(e.newValue !== '0');
        return;
      }
      if (e.key === 'frostbyte_pos_state_v2' && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue) as {
            appSettings?: {
              customerDisplayBanner?: string;
              customerDisplayBanners?: string[];
              customerDisplayBannerIntervalSec?: number;
            };
          };
          setBannerUrl(parsed?.appSettings?.customerDisplayBanner || '');
          setBanners(
            Array.isArray(parsed?.appSettings?.customerDisplayBanners)
              ? parsed.appSettings.customerDisplayBanners
              : []
          );
          setBannerIntervalSec(
            Number(parsed?.appSettings?.customerDisplayBannerIntervalSec) || 4
          );
        } catch {
          // ignore
        }
        return;
      }
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          setPayload(JSON.parse(e.newValue) as CustomerDisplayPayload);
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('storage', onStorage);

    let bannerEtag = '';
    const syncBannerFromServer = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const headers: Record<string, string> = {};
      if (bannerEtag) headers['If-None-Match'] = bannerEtag;
      fetch('/api/state', { headers })
        .then((r) => {
          if (r.status === 304 || !r.ok) return null;
          const et = r.headers.get('etag');
          if (et) bannerEtag = et;
          return r.json();
        })
        .then((data) => {
          if (data?.appSettings && 'customerDisplayBanner' in data.appSettings) {
            setBannerUrl(data.appSettings.customerDisplayBanner || '');
          }
          if (data?.appSettings && Array.isArray(data.appSettings.customerDisplayBanners)) {
            setBanners(data.appSettings.customerDisplayBanners);
          }
          if (data?.appSettings && data.appSettings.customerDisplayBannerIntervalSec) {
            setBannerIntervalSec(Number(data.appSettings.customerDisplayBannerIntervalSec) || 4);
          }
          if (Array.isArray(data?.menuItems) && data.menuItems.length > 0) {
            setIdleMenu(
              (data.menuItems as MenuItem[]).filter(
                (m) => m.status === 'Live' && m.isActive !== false
              )
            );
          }
        })
        .catch(() => {});
    };
    syncBannerFromServer();
    const bannerTimer = setInterval(syncBannerFromServer, 5000);
    const posSyncChannel =
      typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel('fow_pos_sync')
        : null;
    if (posSyncChannel) {
      posSyncChannel.onmessage = () => {
        setIdleMenu(loadIdleMenuItems());
        syncBannerFromServer();
      };
    }

    return () => {
      channel.close();
      if (posSyncChannel) posSyncChannel.close();
      window.removeEventListener('storage', onStorage);
      clearInterval(bannerTimer);
    };
  }, []);

  const toggleDisplaySize = () => {
    setIsFullScreen((prev) => {
      const next = !prev;
      localStorage.setItem('fow_customer_display_full', next ? '1' : '0');
      return next;
    });
  };

  const upiUri = useMemo(() => {
    const qrAmount =
      payload.type === 'upi_qr' || payload.type === 'cart'
        ? payload.grandTotal
        : payload.type === 'split_payment' && payload.splitBalanceMode === 'UPI'
          ? payload.splitBalanceAmount ?? 0
          : 0;
    if (!(qrAmount > 0)) return '';
    return `upi://pay?pa=${encodeURIComponent(
      payload.upiId
    )}&pn=${encodeURIComponent(
      payload.payeeName
    )}&am=${qrAmount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
      payload.storeName || 'Food on Wheels POS'
    )}`;
  }, [payload]);

  const [idleMenu, setIdleMenu] = useState<MenuItem[]>(() => loadIdleMenuItems());

  useEffect(() => {
    const refreshIdleMenu = () => setIdleMenu(loadIdleMenuItems());
    window.addEventListener('storage', refreshIdleMenu);
    return () => window.removeEventListener('storage', refreshIdleMenu);
  }, []);

  const hasCustomer = Boolean(
    (payload.customerName && payload.customerName.trim()) ||
      (payload.customerPhone && payload.customerPhone.trim())
  );

  const statusBadge =
    payload.type === 'paid'
      ? { label: 'Payment Confirmed', bg: 'rgba(16, 185, 129, 0.2)', color: '#6ee7b7' }
      : payload.type === 'upi_qr'
        ? { label: 'Awaiting UPI', bg: 'rgba(56, 189, 248, 0.2)', color: '#7dd3fc' }
        : payload.type === 'cash_payment'
          ? { label: 'Cash Payment', bg: 'rgba(16, 185, 129, 0.2)', color: '#6ee7b7' }
          : payload.type === 'card_payment'
            ? { label: 'Card Payment', bg: 'rgba(59, 130, 246, 0.2)', color: '#93c5fd' }
            : payload.type === 'split_payment'
              ? { label: 'Split Payment', bg: 'rgba(168, 85, 247, 0.2)', color: '#d8b4fe' }
              : payload.items.length > 0
                ? { label: 'Live Order', bg: 'rgba(251, 191, 36, 0.2)', color: '#fde68a' }
                : { label: 'Ready', bg: 'rgba(148, 163, 184, 0.2)', color: '#cbd5e1' };

  const renderItemsList = (twoCol = false, fillHeight = false) => (
    <div
      style={{
        width: '100%',
        ...(fillHeight
          ? {
              height: '100%',
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: 14,
              padding: '10px 12px',
              boxSizing: 'border-box',
            }
          : {}),
      }}
    >
      {fillHeight && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingBottom: 7,
            marginBottom: 7,
            borderBottom: '1px solid #e2e8f0',
            flexShrink: 0,
          }}
        >
          <span style={{ fontSize: isFullScreen ? 18 : 12, fontWeight: 800, color: '#0f172a' }}>
            Order Summary ({payload.items.reduce((s, i) => s + i.qty, 0)} items)
          </span>
          {payload.orderType && (
            <span
              style={{
                background: '#dbeafe',
                color: '#1d4ed8',
                padding: isFullScreen ? '4px 12px' : '2px 8px',
                borderRadius: 999,
                fontSize: isFullScreen ? 13 : 10,
                fontWeight: 700,
              }}
            >
              {payload.orderType}
            </span>
          )}
        </div>
      )}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns:
            twoCol && payload.items.length > 4
              ? 'repeat(auto-fit, minmax(210px, 1fr))'
              : '1fr',
          gap: 5,
          ...(fillHeight
            ? { flex: 1, minHeight: 0, overflowY: 'auto' as const, alignContent: 'start' }
            : {}),
          paddingRight: 2,
        }}
      >
        {payload.items.map((it, idx) => (
          <div
            key={idx}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
              padding: isFullScreen ? '10px 14px' : '5px 8px',
              background: fillHeight ? '#ffffff' : '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: isFullScreen ? 10 : 8,
              minWidth: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: isFullScreen ? 10 : 6, minWidth: 0 }}>
              <span
                style={{
                  fontWeight: 700,
                  fontSize: isFullScreen ? 14 : 11,
                  color: '#64748b',
                  minWidth: isFullScreen ? 22 : 16,
                  flexShrink: 0,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {idx + 1}.
              </span>
              {it.image ? (
                <img
                  src={it.image}
                  alt={it.name}
                  style={{
                    width: isFullScreen ? 42 : 28,
                    height: isFullScreen ? 42 : 28,
                    borderRadius: isFullScreen ? 9 : 7,
                    objectFit: 'cover',
                    flexShrink: 0,
                    border: '1px solid rgba(255,255,255,0.9)',
                    boxShadow: '0 4px 10px rgba(15, 23, 42, 0.22)',
                  }}
                />
              ) : (
                <div
                  style={{
                    width: isFullScreen ? 40 : 26,
                    height: isFullScreen ? 40 : 26,
                    borderRadius: 8,
                    background: '#e2e8f0',
                    display: 'grid',
                    placeItems: 'center',
                    color: '#64748b',
                    flexShrink: 0,
                  }}
                >
                  <Utensils size={isFullScreen ? 18 : 12} />
                </div>
              )}
              <div style={{ textAlign: 'left', minWidth: 0 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    fontWeight: 700,
                    fontSize: isFullScreen ? 15.5 : 11.5,
                    color: '#0f172a',
                  }}
                >
                  {typeof it.isVeg === 'boolean' && (
                    <span
                      className={`fssai-mark ${it.isVeg ? 'veg' : 'nonveg'}`}
                      style={{ transform: isFullScreen ? 'scale(0.9)' : 'scale(0.75)', marginTop: 0 }}
                    />
                  )}
                  <span
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {it.name}
                  </span>
                </div>
                <div style={{ fontSize: isFullScreen ? 13 : 10, color: '#64748b', lineHeight: 1.25 }}>
                  Qty: <strong>{it.qty}</strong>
                  {typeof it.unitPrice === 'number'
                    ? ` × ${formatCurrency(it.unitPrice)}`
                    : ''}
                </div>
              </div>
            </div>
            <div style={{ textAlign: 'right', flexShrink: 0 }}>
              <div
                style={{
                  fontWeight: 800,
                  fontSize: isFullScreen ? 16 : 12,
                  color: '#0f172a',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {formatCurrency(it.lineTotal)}
              </div>
              {typeof it.gstRate === 'number' && it.gstRate > 0 && (
                <div
                  style={{
                    fontSize: isFullScreen ? 11.5 : 9.5,
                    color: '#059669',
                    fontWeight: 700,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  Incl. GST: {formatCurrency(it.lineTotal * (1 + it.gstRate / 100))}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      <div
        style={{
          marginTop: 8,
          paddingTop: 6,
          borderTop: '1px dashed #cbd5e1',
          display: 'flex',
          flexDirection: 'column',
          gap: isFullScreen ? 4 : 2,
          fontSize: isFullScreen ? 14.5 : 11,
          color: '#475569',
          flexShrink: 0,
        }}
      >
        {typeof payload.subtotal === 'number' && (
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Subtotal</span>
            <span>{formatCurrency(payload.subtotal)}</span>
          </div>
        )}
        {typeof payload.discountAmount === 'number' && payload.discountAmount > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#059669' }}>
            <span>Discount</span>
            <span>-{formatCurrency(payload.discountAmount)}</span>
          </div>
        )}
        {typeof payload.taxAmount === 'number' && payload.taxAmount > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>GST</span>
            <span>{formatCurrency(payload.taxAmount)}</span>
          </div>
        )}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            marginTop: 4,
            paddingTop: 6,
            borderTop: '1px solid #e2e8f0',
            color: '#0f172a',
          }}
        >
          <span style={{ fontWeight: 800, fontSize: isFullScreen ? 18 : 12.5 }}>Total Payable</span>
          <span style={{ fontSize: isFullScreen ? 28 : 18, fontWeight: 900, color: '#059669' }}>
            {formatCurrency(payload.grandTotal)}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div
      style={{
        minHeight: '100dvh',
        background:
          'radial-gradient(circle at 15% 15%, rgba(16, 185, 129, 0.32), transparent 42%), radial-gradient(circle at 85% 20%, rgba(59, 130, 246, 0.35), transparent 45%), radial-gradient(circle at 50% 90%, rgba(245, 158, 11, 0.22), transparent 48%), linear-gradient(155deg, #090d16 0%, #111827 52%, #0f172a 100%)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: isFullScreen ? 0 : 8,
        boxSizing: 'border-box',
        color: '#0f172a',
      }}
    >
      {/* 2nd screen container (Full Screen or Compact 680px) */}
      <div
        style={{
          width: isFullScreen ? '100%' : 'min(97vw, 680px)',
          height: isFullScreen ? '100dvh' : 'calc(100dvh - 16px)',
          maxHeight: isFullScreen ? 'none' : 720,
          background: '#ffffff',
          borderRadius: isFullScreen ? 0 : 16,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: isFullScreen ? 'none' : '0 24px 55px rgba(0, 0, 0, 0.4)',
          border: isFullScreen ? 'none' : '1px solid rgba(255, 255, 255, 0.16)',
        }}
      >
        {/* Compact Dark Brand Header */}
        <div
          style={{
            background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
            color: '#ffffff',
            padding: '9px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <BrandLogo height={28} withTagline={false} />
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontSize: 14, fontWeight: 800, lineHeight: 1.15 }}>
                {payload.storeName || 'Food on Wheels'}
              </div>
              <div style={{ fontSize: 10.5, color: '#94a3b8' }}>
                Customer Billing Display
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={toggleDisplaySize}
              title={isFullScreen ? 'Switch to Compact (680px) view' : 'Expand to Full Screen'}
              style={{
                background: 'rgba(255, 255, 255, 0.12)',
                color: '#e2e8f0',
                border: '1px solid rgba(255, 255, 255, 0.2)',
                borderRadius: 999,
                padding: '3px 10px',
                fontSize: 10.5,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
            >
              {isFullScreen ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
              {isFullScreen ? 'Compact' : 'Full Screen'}
            </button>
            <button
              type="button"
              onClick={() => {
                window.close();
                if (!window.closed) {
                  if (window.history.length > 1) {
                    window.history.back();
                  } else {
                    window.location.href = '/';
                  }
                }
              }}
              title="Close 2nd Screen"
              aria-label="Close 2nd Screen"
              style={{
                background: 'rgba(239, 68, 68, 0.22)',
                color: '#fecaca',
                border: '1px solid rgba(248, 113, 113, 0.45)',
                borderRadius: 999,
                padding: '3px 9px',
                fontSize: 10.5,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
            >
              <X size={12} /> Close
            </button>
            <span
              style={{
                background: statusBadge.bg,
                color: statusBadge.color,
                padding: '3px 9px',
                borderRadius: 999,
                fontSize: 10.5,
                fontWeight: 700,
                whiteSpace: 'nowrap',
              }}
            >
              {statusBadge.label}
            </span>
          </div>
        </div>

        {/* Compact Customer Info Strip (only when customer details exist) */}
        {hasCustomer && (
          <div
            style={{
              background: '#f1f5f9',
              borderBottom: '1px solid #e2e8f0',
              padding: '6px 14px',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              fontSize: 11.5,
              flexShrink: 0,
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
              {payload.customerName && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 700 }}>
                  <User size={12} color="#2563eb" />
                  {payload.customerName}
                </span>
              )}
              {payload.customerPhone && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#334155', fontWeight: 600 }}>
                  <Phone size={11} color="#059669" />
                  {payload.customerPhone}
                </span>
              )}
            </div>
            {payload.orderType && (
              <span
                style={{
                  background: '#dbeafe',
                  color: '#1d4ed8',
                  padding: '2px 8px',
                  borderRadius: 999,
                  fontSize: 10.5,
                  fontWeight: 700,
                }}
              >
                {payload.orderType}
              </span>
            )}
          </div>
        )}

        {/* Main Body */}
        <div
          style={{
            padding: '12px 14px',
            background:
              'radial-gradient(circle at 12% 10%, rgba(219, 234, 254, 0.55), transparent 40%), radial-gradient(circle at 88% 85%, rgba(209, 250, 229, 0.55), transparent 42%), linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 10,
            textAlign: 'center',
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
          }}
        >
          {payload.type === 'upi_qr' && payload.grandTotal > 0 ? (
            <div
              style={{
                width: '100%',
                flex: 1,
                minHeight: 0,
                display: 'grid',
                gridTemplateColumns:
                  payload.items.length > 0 ? 'minmax(0, 0.92fr) minmax(0, 1.08fr)' : '1fr',
                gap: 12,
                alignItems: 'stretch',
              }}
            >
              <div
                style={{
                  background: 'linear-gradient(160deg, #ecfdf5 0%, #f8fafc 100%)',
                  border: '1px solid #d1fae5',
                  borderRadius: 14,
                  padding: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 10,
                }}
              >
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    background: '#ffffff',
                    color: '#059669',
                    border: '1px solid #a7f3d0',
                    padding: '4px 10px',
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                >
                  <QrCode size={13} />
                  <span>Scan &amp; Pay via UPI</span>
                </div>

                <div
                  style={{
                    fontSize: isFullScreen ? 42 : 28,
                    fontWeight: 900,
                    color: '#059669',
                    lineHeight: 1.05,
                  }}
                >
                  {formatCurrency(payload.grandTotal)}
                </div>

                {upiUri && (
                  <div
                    style={{
                      padding: isFullScreen ? 12 : 8,
                      background: 'linear-gradient(135deg, #10b981 0%, #2563eb 50%, #dc2626 100%)',
                      borderRadius: 18,
                      boxShadow: '0 10px 24px rgba(16, 185, 129, 0.22)',
                    }}
                  >
                    <DesignerQrCode
                      value={upiUri}
                      variant="payment"
                      alt="UPI Payment QR Code"
                      sizeStyle={{
                        width: isFullScreen ? 'min(380px, 44vw, 52vh)' : 'min(240px, 40vw)',
                        height: isFullScreen ? 'min(380px, 44vw, 52vh)' : 'min(240px, 40vw)',
                      }}
                    />
                  </div>
                )}

                <div style={{ fontSize: isFullScreen ? 14 : 11, color: '#334155' }}>
                  <strong>{payload.payeeName}</strong> • <code>{payload.upiId}</code>
                </div>
                <div style={{ fontSize: isFullScreen ? 13 : 10, color: '#64748b', fontWeight: 600 }}>
                  GPay • PhonePe • Paytm • BHIM UPI
                </div>
              </div>

              {payload.items.length > 0 && renderItemsList(false, true)}
            </div>
          ) : payload.type === 'cash_payment' && payload.grandTotal > 0 ? (
            <div
              style={{
                width: '100%',
                flex: 1,
                minHeight: 0,
                display: 'grid',
                gridTemplateColumns:
                  payload.items.length > 0 ? 'minmax(0, 0.95fr) minmax(0, 1.05fr)' : '1fr',
                gap: isFullScreen ? 18 : 12,
                alignItems: 'stretch',
              }}
            >
              <div
                style={{
                  background: 'linear-gradient(145deg, #0f172a 0%, #1e293b 55%, #064e3b 100%)',
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                  borderRadius: isFullScreen ? 20 : 14,
                  padding: isFullScreen ? 26 : 14,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'stretch',
                  justifyContent: 'center',
                  gap: isFullScreen ? 18 : 10,
                  boxShadow: '0 16px 36px rgba(15, 23, 42, 0.22)',
                }}
              >
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    alignSelf: 'center',
                    gap: 7,
                    background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                    color: '#ffffff',
                    padding: isFullScreen ? '7px 18px' : '4px 10px',
                    borderRadius: 999,
                    fontSize: isFullScreen ? 15 : 11,
                    fontWeight: 800,
                    boxShadow: '0 6px 16px rgba(16, 185, 129, 0.35)',
                  }}
                >
                  <Banknote size={isFullScreen ? 18 : 13} />
                  <span>Cash Payment at Counter</span>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns:
                      isFullScreen && payload.items.length === 0 ? 'repeat(2, minmax(0, 1fr))' : '1fr',
                    gap: isFullScreen ? 16 : 10,
                  }}
                >
                  <div
                    style={{
                      padding: isFullScreen ? '18px 22px' : '10px 12px',
                      background: 'linear-gradient(135deg, #ffffff 0%, #f1f5f9 100%)',
                      borderRadius: isFullScreen ? 16 : 11,
                      border: '2px solid #cbd5e1',
                      borderLeft: '6px solid #475569',
                      boxShadow: '0 8px 20px rgba(15, 23, 42, 0.14)',
                    }}
                  >
                    <div style={{ fontSize: isFullScreen ? 15 : 10.5, color: '#475569', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Payable
                    </div>
                    <div style={{ fontSize: isFullScreen ? 42 : 22, fontWeight: 900, color: '#0f172a', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
                      {formatCurrency(payload.grandTotal)}
                    </div>
                  </div>

                  <div
                    style={{
                      padding: isFullScreen ? '18px 22px' : '10px 12px',
                      background: 'linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%)',
                      borderRadius: isFullScreen ? 16 : 11,
                      border: '2px solid #60a5fa',
                      borderLeft: '6px solid #2563eb',
                      boxShadow: '0 8px 20px rgba(37, 99, 235, 0.18)',
                    }}
                  >
                    <div style={{ fontSize: isFullScreen ? 15 : 10.5, color: '#1d4ed8', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Tendered
                    </div>
                    <div style={{ fontSize: isFullScreen ? 42 : 22, fontWeight: 900, color: '#1d4ed8', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
                      {formatCurrency(payload.cashTendered ?? 0)}
                    </div>
                  </div>
                </div>

                {(() => {
                  const tendered = payload.cashTendered ?? 0;
                  const payable = payload.grandTotal;
                  const isBalanceDue = tendered < payable;
                  const thirdAmount = isBalanceDue
                    ? payable - tendered
                    : payload.changeDue ?? Math.max(0, tendered - payable);
                  return (
                    <div
                      style={{
                        padding: isFullScreen ? '22px 24px' : '10px 12px',
                        background: isBalanceDue
                          ? 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)'
                          : 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                        borderRadius: isFullScreen ? 18 : 11,
                        border: isBalanceDue ? '2px solid #fde68a' : '2px solid #6ee7b7',
                        boxShadow: isBalanceDue
                          ? '0 12px 28px rgba(245, 158, 11, 0.35)'
                          : '0 12px 28px rgba(16, 185, 129, 0.35)',
                        color: '#ffffff',
                      }}
                    >
                      <div
                        style={{
                          fontSize: isFullScreen ? 16 : 10.5,
                          color: isBalanceDue ? '#fef3c7' : '#d1fae5',
                          fontWeight: 800,
                          textTransform: 'uppercase',
                          letterSpacing: '0.05em',
                        }}
                      >
                        {isBalanceDue ? 'Balance Due' : 'Change to Return'}
                      </div>
                      <div
                        style={{
                          fontSize: isFullScreen ? 52 : 24,
                          fontWeight: 900,
                          color: '#ffffff',
                          marginTop: 4,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {formatCurrency(thirdAmount)}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {payload.items.length > 0 && renderItemsList(false, true)}
            </div>
          ) : payload.type === 'card_payment' && payload.grandTotal > 0 ? (
            <div style={{ width: '100%', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  background: '#eff6ff',
                  color: '#1d4ed8',
                  border: '1px solid #bfdbfe',
                  padding: '4px 10px',
                  borderRadius: 999,
                  fontSize: 11,
                  fontWeight: 700,
                  flexShrink: 0,
                }}
              >
                <CreditCard size={13} />
                <span>Card Payment — POS Terminal</span>
              </div>

              <div
                style={{
                  width: '100%',
                  background: 'linear-gradient(135deg, #eff6ff 0%, #f8fafc 100%)',
                  border: '1px solid #bfdbfe',
                  borderRadius: 12,
                  padding: '12px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  textAlign: 'left',
                  flexShrink: 0,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div
                    style={{
                      width: 42,
                      height: 42,
                      borderRadius: 11,
                      background: '#2563eb',
                      color: '#ffffff',
                      display: 'grid',
                      placeItems: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <CreditCard size={20} />
                  </div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: '#1e293b' }}>
                      Tap, Swipe, or Insert Card
                    </div>
                    <div style={{ fontSize: 11, color: '#64748b' }}>
                      Visa • Mastercard • RuPay • NFC
                    </div>
                  </div>
                </div>
                <div style={{ fontSize: 22, fontWeight: 900, color: '#1d4ed8' }}>
                  {formatCurrency(payload.grandTotal)}
                </div>
              </div>

              {payload.items.length > 0 && renderItemsList(true, true)}
            </div>
          ) : payload.type === 'split_payment' && payload.grandTotal > 0 ? (
            <div
              style={{
                width: '100%',
                flex: 1,
                minHeight: 0,
                display: 'grid',
                gridTemplateColumns:
                  payload.items.length > 0 ? 'minmax(0, 0.92fr) minmax(0, 1.08fr)' : '1fr',
                gap: 12,
                alignItems: 'stretch',
              }}
            >
              <div
                style={{
                  background: 'linear-gradient(160deg, #faf5ff 0%, #f8fafc 100%)',
                  border: '1px solid #e9d5ff',
                  borderRadius: 14,
                  padding: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 10,
                }}
              >
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    background: '#ffffff',
                    color: '#7e22ce',
                    border: '1px solid #e9d5ff',
                    padding: '4px 10px',
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                >
                  <Split size={13} />
                  <span>Split Payment</span>
                </div>

                <div style={{ width: '100%', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <div style={{ padding: 7, background: '#ffffff', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                    <div style={{ fontSize: 10, color: '#64748b', fontWeight: 600 }}>Part 1 • Cash</div>
                    <div style={{ fontSize: 15, fontWeight: 900, color: '#0f172a' }}>
                      {formatCurrency(payload.splitCashAmount ?? 0)}
                    </div>
                  </div>
                  <div style={{ padding: 7, background: '#ecfdf5', borderRadius: 8, border: '1px solid #a7f3d0' }}>
                    <div style={{ fontSize: 10, color: '#047857', fontWeight: 700 }}>
                      Part 2 • {payload.splitBalanceMode || 'UPI'}
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 900, color: '#059669' }}>
                      {formatCurrency(payload.splitBalanceAmount ?? 0)}
                    </div>
                  </div>
                </div>

                {payload.splitBalanceMode === 'UPI' && (payload.splitBalanceAmount ?? 0) > 0 && upiUri ? (
                  <>
                    <div
                      style={{
                        padding: 6,
                        background: 'linear-gradient(135deg, #10b981 0%, #2563eb 100%)',
                        borderRadius: 14,
                      }}
                    >
                      <DesignerQrCode
                        value={upiUri}
                        variant="payment"
                        alt="Split UPI Payment QR"
                        sizeStyle={{
                          width: isFullScreen ? 'min(260px, 36vw, 40vh)' : 'min(200px, 36vw)',
                          height: isFullScreen ? 'min(260px, 36vw, 40vh)' : 'min(200px, 36vw)',
                        }}
                      />
                    </div>
                    <div style={{ fontSize: 10.5, color: '#475569' }}>
                      Scan for <strong>{formatCurrency(payload.splitBalanceAmount ?? 0)}</strong>
                    </div>
                  </>
                ) : (
                  <div
                    style={{
                      width: '100%',
                      padding: '10px',
                      background: '#eff6ff',
                      border: '1px solid #bfdbfe',
                      borderRadius: 9,
                      fontSize: 12,
                      fontWeight: 700,
                      color: '#1d4ed8',
                    }}
                  >
                    Tap / Swipe Card: {formatCurrency(payload.splitBalanceAmount ?? 0)}
                  </div>
                )}
              </div>

              {payload.items.length > 0 && renderItemsList(false, true)}
            </div>
          ) : payload.type === 'paid' ? (
            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: '100%',
                  background: 'linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%)',
                  border: '1px solid #6ee7b7',
                  borderRadius: 12,
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 'clamp(16px, 2.5vw, 20px)',
                    fontWeight: 900,
                    color: '#065f46',
                  }}
                >
                  <CheckCircle2 size={22} color="#059669" />
                  <Sparkles size={16} color="#059669" />
                  <span>Congratulations on Your Payment!</span>
                </div>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#047857' }}>
                  Thank you for ordering at {payload.storeName || 'Food on Wheels'}!
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 2 }}>
                  <span
                    style={{
                      background: '#ffffff',
                      color: '#065f46',
                      border: '1px solid #a7f3d0',
                      padding: '2px 9px',
                      borderRadius: 999,
                      fontSize: 11.5,
                      fontWeight: 800,
                    }}
                  >
                    Paid: {formatCurrency(payload.grandTotal)}
                  </span>
                  {payload.billNo && (
                    <span
                      style={{
                        background: '#ffffff',
                        color: '#0f172a',
                        border: '1px solid #cbd5e1',
                        padding: '2px 9px',
                        borderRadius: 999,
                        fontSize: 11.5,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <Receipt size={11} /> Bill {payload.billNo}
                    </span>
                  )}
                </div>
              </div>

              {payload.items.length > 0 && (
                <div style={{ width: '100%' }}>
                  <div
                    className="thermal-paper cd-colorful-bill"
                    style={{
                      width: '100%',
                      maxWidth: '100%',
                      boxSizing: 'border-box',
                      textAlign: 'left',
                      margin: '0 auto',
                      fontSize: 11,
                      padding: '10px 12px',
                    }}
                  >
                    <div className="receipt-center">
                      <div className="receipt-title" style={{ fontSize: 13 }}>
                        {payload.storeName || 'Food on Wheels'}
                      </div>
                      {payload.storeAddress && <div>{payload.storeAddress}</div>}
                      {(payload.gstin || payload.fssai) && (
                        <div>
                          {[
                            payload.gstin ? `GSTIN: ${payload.gstin}` : '',
                            payload.fssai ? `FSSAI: ${payload.fssai}` : '',
                          ]
                            .filter(Boolean)
                            .join(' • ')}
                        </div>
                      )}
                    </div>

                    <div className="receipt-divider" />

                    <div className="receipt-meta">
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span>Bill: {payload.billNo || 'UPI Confirmed'}</span>
                        <span>{formatDateTime(payload.createdAt || new Date().toISOString())}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span>{payload.cashierRole ? `Cashier: ${payload.cashierRole}` : ''}</span>
                        <span>Customer: {payload.customerName?.trim() || 'Guest'}</span>
                      </div>
                      {payload.customerPhone &&
                        payload.customerPhone.replace(/\D/g, '').length >= 10 &&
                        payload.customerPhone.replace(/\D/g, '') !== '9800000000' && (
                          <div>Mobile: {payload.customerPhone}</div>
                        )}
                    </div>

                    <div className="receipt-divider" />

                    <table className="receipt-table">
                      <thead>
                        <tr>
                          <th align="left">#</th>
                          <th align="left">Item</th>
                          <th align="left">Qty</th>
                          <th align="right">Amt</th>
                        </tr>
                      </thead>
                      <tbody>
                        {payload.items.map((item, idx) => (
                          <React.Fragment key={idx}>
                            <tr>
                              <td>{idx + 1}</td>
                              <td>{item.name}</td>
                              <td align="left">{item.qty}</td>
                              <td align="right">{item.lineTotal.toFixed(2)}</td>
                            </tr>
                            {item.modifiers?.map((m) => (
                              <tr key={m.id} className="receipt-mod-row">
                                <td></td>
                                <td colSpan={2}>+ {m.name}</td>
                                <td align="right">{(m.price * item.qty).toFixed(2)}</td>
                              </tr>
                            ))}
                            {item.note && (
                              <tr className="receipt-mod-row">
                                <td></td>
                                <td colSpan={3}>Note: {item.note}</td>
                              </tr>
                            )}
                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>

                    <div className="receipt-divider" />

                    <div className="receipt-totals">
                      <div>
                        <span>
                          Items: {payload.items.length} (Qty:{' '}
                          {payload.items.reduce((s, i) => s + i.qty, 0)})
                        </span>
                        <span>
                          Subtotal{' '}
                          {(
                            payload.subtotal ??
                            payload.items.reduce((s, i) => s + i.lineTotal, 0)
                          ).toFixed(2)}
                        </span>
                      </div>
                      {(payload.discountAmount ?? 0) > 0 && (
                        <div>
                          <span>
                            Discount
                            {typeof payload.discountPct === 'number'
                              ? ` (${payload.discountPct}%)`
                              : ''}
                          </span>
                          <span>-{(payload.discountAmount ?? 0).toFixed(2)}</span>
                        </div>
                      )}
                      {(payload.pointsRedeemed ?? 0) > 0 && (
                        <div>
                          <span>Points Redeemed</span>
                          <span>-{(payload.pointsRedeemed ?? 0).toFixed(2)}</span>
                        </div>
                      )}
                      {(() => {
                        const sub =
                          payload.subtotal ??
                          payload.items.reduce((s, i) => s + i.lineTotal, 0);
                        const disc = payload.discountAmount ?? 0;
                        const discountFactor = sub > 0 ? (sub - disc) / sub : 1;
                        const map = new Map<number, number>();
                        for (const it of payload.items) {
                          if (typeof it.gstRate === 'number') {
                            const taxable = it.lineTotal * discountFactor;
                            const tax = (taxable * it.gstRate) / 100;
                            map.set(it.gstRate, (map.get(it.gstRate) ?? 0) + tax);
                          }
                        }
                        if (map.size > 0) {
                          return Array.from(map.entries())
                            .sort((a, b) => a[0] - b[0])
                            .map(([rate, tax]) => (
                              <React.Fragment key={rate}>
                                <div>
                                  <span>CGST ({rate / 2}%)</span>
                                  <span>{(tax / 2).toFixed(2)}</span>
                                </div>
                                <div>
                                  <span>SGST ({rate / 2}%)</span>
                                  <span>{(tax / 2).toFixed(2)}</span>
                                </div>
                              </React.Fragment>
                            ));
                        }
                        if ((payload.taxAmount ?? 0) > 0) {
                          const half = (payload.taxAmount ?? 0) / 2;
                          return (
                            <>
                              <div>
                                <span>CGST</span>
                                <span>{half.toFixed(2)}</span>
                              </div>
                              <div>
                                <span>SGST</span>
                                <span>{half.toFixed(2)}</span>
                              </div>
                            </>
                          );
                        }
                        return null;
                      })()}
                      <div className="receipt-grand">
                        <span>GRAND TOTAL</span>
                        <span>{formatCurrency(payload.grandTotal)}</span>
                      </div>
                    </div>

                    <div className="receipt-divider" />

                    <div className="receipt-payments">
                      {(payload.payments && payload.payments.length > 0
                        ? payload.payments
                        : [{ mode: 'UPI', amount: payload.grandTotal }]
                      ).map((p, i) => (
                        <div key={i}>
                          <span>Paid ({p.mode})</span>
                          <span>{formatCurrency(p.amount)}</span>
                        </div>
                      ))}
                    </div>

                    <div className="receipt-divider" />
                    <div className="receipt-center">
                      {(payload.pointsEarned ?? 0) > 0 && (
                        <div>Loyalty Points Earned: +{payload.pointsEarned} pts</div>
                      )}
                      <div>Thank you! Visit {payload.storeName || 'Food on Wheels'} again!</div>
                      <div>Electronically generated bill. Stamp not required.</div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : payload.items.length > 0 ? (
            <div
              style={{
                width: '100%',
                flex: 1,
                minHeight: 0,
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 0.92fr) minmax(0, 1.08fr)',
                gap: 12,
                alignItems: 'stretch',
              }}
            >
              <div
                style={{
                  background: 'linear-gradient(160deg, #ecfdf5 0%, #f8fafc 100%)',
                  border: '1px solid #d1fae5',
                  borderRadius: 14,
                  padding: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 10,
                }}
              >
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    background: '#ffffff',
                    color: '#059669',
                    border: '1px solid #a7f3d0',
                    padding: '4px 10px',
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                >
                  <QrCode size={13} />
                  <span>Live UPI QR • Scan &amp; Pay</span>
                </div>

                <div
                  style={{
                    fontSize: isFullScreen ? 42 : 28,
                    fontWeight: 900,
                    color: '#059669',
                    lineHeight: 1.05,
                  }}
                >
                  {formatCurrency(payload.grandTotal)}
                </div>

                {upiUri && (
                  <div
                    style={{
                      padding: isFullScreen ? 12 : 8,
                      background: 'linear-gradient(135deg, #10b981 0%, #2563eb 50%, #dc2626 100%)',
                      borderRadius: 18,
                      boxShadow: '0 10px 24px rgba(16, 185, 129, 0.22)',
                    }}
                  >
                    <DesignerQrCode
                      value={upiUri}
                      variant="payment"
                      alt="Live UPI Payment QR Code"
                      sizeStyle={{
                        width: isFullScreen ? 'min(380px, 44vw, 52vh)' : 'min(240px, 40vw)',
                        height: isFullScreen ? 'min(380px, 44vw, 52vh)' : 'min(240px, 40vw)',
                      }}
                    />
                  </div>
                )}

                <div style={{ fontSize: isFullScreen ? 14 : 11, color: '#334155' }}>
                  <strong>{payload.payeeName}</strong> • <code>{payload.upiId}</code>
                </div>
                <div style={{ fontSize: isFullScreen ? 13 : 10, color: '#64748b', fontWeight: 600 }}>
                  GPay • PhonePe • Paytm • BHIM UPI
                </div>
              </div>

              {renderItemsList(false, true)}
            </div>
          ) : (
            <div
              style={{
                width: '100%',
                flex: 1,
                minHeight: 0,
                display: 'flex',
                flexDirection: isFullScreen ? 'row' : 'column',
                alignItems: 'stretch',
                gap: isFullScreen ? 14 : 10,
              }}
            >
              {/* Left (Full Screen) / Top (Compact): Prominent Cart Online Order QR Card */}
              <div
                style={{
                  width: isFullScreen ? 'clamp(220px, 20vw, 280px)' : '100%',
                  background: 'linear-gradient(155deg, #eff6ff 0%, #ecfdf5 100%)',
                  border: '1px solid #bfdbfe',
                  borderRadius: 14,
                  padding: isFullScreen ? '18px 16px' : '10px 14px',
                  display: 'flex',
                  flexDirection: isFullScreen ? 'column' : 'row',
                  alignItems: 'center',
                  justifyContent: isFullScreen ? 'center' : 'space-between',
                  textAlign: isFullScreen ? 'center' : 'left',
                  gap: isFullScreen ? 14 : 14,
                  boxSizing: 'border-box',
                  flexShrink: 0,
                  boxShadow: '0 8px 20px rgba(15, 23, 42, 0.08)',
                }}
              >
                <div
                  style={{
                    textAlign: isFullScreen ? 'center' : 'left',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: isFullScreen ? 'center' : 'flex-start',
                    gap: isFullScreen ? 8 : 5,
                    minWidth: 0,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: isFullScreen ? 'center' : 'flex-start',
                      gap: 6,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        background: '#2563eb',
                        color: '#ffffff',
                        padding: isFullScreen ? '4px 11px' : '2px 8px',
                        borderRadius: 999,
                        fontSize: isFullScreen ? 11.5 : 10,
                        fontWeight: 800,
                      }}
                    >
                      <QrCode size={isFullScreen ? 13 : 11} /> SCAN TO ORDER ONLINE
                    </span>
                    <span
                      style={{
                        background: '#ffffff',
                        color: '#0f172a',
                        border: '1px solid #cbd5e1',
                        padding: isFullScreen ? '4px 10px' : '2px 8px',
                        borderRadius: 999,
                        fontSize: isFullScreen ? 11.5 : 10,
                        fontWeight: 700,
                      }}
                    >
                      {effectiveCounterLabel}
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: isFullScreen ? 20 : 15,
                      fontWeight: 900,
                      color: '#0f172a',
                      lineHeight: 1.2,
                    }}
                  >
                    <ShoppingBag
                      size={isFullScreen ? 18 : 14}
                      style={{ verticalAlign: '-2px', marginRight: 6, color: '#2563eb' }}
                    />
                    Welcome to {payload.storeName || 'Food on Wheels'}!
                  </div>
                  <div style={{ fontSize: isFullScreen ? 13 : 11, color: '#475569', lineHeight: 1.35 }}>
                    Scan this QR on your phone to order directly from{' '}
                    <strong>{effectiveCounterLabel.split(' (')[0]}</strong> — skip the queue!
                  </div>
                </div>

                {portalUrl && (
                  <div
                    style={{
                      padding: isFullScreen ? 8 : 5,
                      background: 'linear-gradient(135deg, #dc2626 0%, #f59e0b 50%, #2563eb 100%)',
                      borderRadius: 16,
                      boxShadow: '0 8px 20px rgba(37, 99, 235, 0.2)',
                      flexShrink: 0,
                    }}
                  >
                    <DesignerQrCode
                      value={portalUrl}
                      variant="order"
                      alt={`Order Online QR for ${effectiveCounterLabel}`}
                      sizeStyle={{
                        width: isFullScreen ? 'min(240px, 24vw)' : 104,
                        height: isFullScreen ? 'min(240px, 24vw)' : 104,
                      }}
                    />
                  </div>
                )}
              </div>

              {/* Center: Offer Poster / Carousel (hidden when banner is removed so menu expands to full view) */}
              {(banners.length > 0 || bannerUrl !== 'none') && (
                <div
                  style={{
                    position: 'relative',
                    height: isFullScreen ? '100%' : 'auto',
                    width: isFullScreen ? 'min(82vh, 38vw)' : '100%',
                    maxWidth: isFullScreen ? '38vw' : 275,
                    aspectRatio: isFullScreen ? undefined : '1 / 1',
                    alignSelf: 'center',
                    background: '#0f172a',
                    border: '3px solid #f59e0b',
                    borderRadius: 16,
                    flexShrink: 0,
                    boxShadow: '0 12px 28px rgba(15, 23, 42, 0.22)',
                    overflow: 'hidden',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <img
                    src={
                      banners.length > 0
                        ? banners[bannerIdx % banners.length]
                        : bannerUrl || '/inaugural-offer.jpg'
                    }
                    alt="Customer Display Offer Banner"
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'contain',
                      display: 'block',
                      transition: 'opacity 0.35s ease',
                    }}
                  />
                  {banners.length > 1 && (
                    <div
                      style={{
                        position: 'absolute',
                        bottom: 8,
                        left: '50%',
                        transform: 'translateX(-50%)',
                        display: 'flex',
                        gap: 6,
                        background: 'rgba(15, 23, 42, 0.65)',
                        padding: '4px 8px',
                        borderRadius: 999,
                      }}
                    >
                      {banners.map((_, i) => (
                        <span
                          key={i}
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: '50%',
                            background:
                              i === bannerIdx % banners.length
                                ? '#fbbf24'
                                : 'rgba(255,255,255,0.45)',
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Right (Full Screen) / Bottom (Compact): Single-Row Menu Marquee */}
              {idleMenu.length > 0 && (
                <div
                  style={{
                    flex: 1,
                    minWidth: 0,
                    minHeight: 0,
                    height: isFullScreen ? '100%' : undefined,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'flex-start',
                    gap: isFullScreen ? 12 : 8,
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: isFullScreen ? '10px 16px' : '6px 10px',
                      borderRadius: 12,
                      background: 'linear-gradient(90deg, #991b1b 0%, #dc2626 55%, #d97706 100%)',
                      color: '#ffffff',
                      boxShadow: '0 6px 16px rgba(220, 38, 38, 0.24)',
                      flexShrink: 0,
                    }}
                  >
                    <span style={{ fontSize: isFullScreen ? 15 : 11.5, fontWeight: 900, letterSpacing: '0.02em' }}>
                      INAUGURAL OFFER • WRAPS &amp; BIRYANI
                    </span>
                    <span
                      style={{
                        background: '#fef08a',
                        color: '#7f1d1d',
                        padding: isFullScreen ? '4px 12px' : '2px 8px',
                        borderRadius: 999,
                        fontSize: isFullScreen ? 14 : 11,
                        fontWeight: 900,
                      }}
                    >
                      FLAT ₹150
                    </span>
                  </div>

                  {(() => {
                    const getInclGstPrice = (item: MenuItem) => {
                      const dv = item.discountValue || 0;
                      const eff =
                        dv > 0
                          ? item.discountPrefix === '₹'
                            ? Math.max(0, item.price - dv)
                            : Math.max(0, item.price * (1 - dv / 100))
                          : item.price;
                      return formatCurrency(eff * (1 + (item.gstRate || 0) / 100));
                    };

                    const renderCard = (
                      item: MenuItem,
                      key: string,
                      compactHorizontal = false
                    ) => (
                      <div
                        key={key}
                        className="site-dish-card cd-3d-card"
                        style={{
                          cursor: 'default',
                          ...(compactHorizontal
                            ? { flex: '0 0 175px', borderRadius: 12 }
                            : { width: '100%', minWidth: 0, borderRadius: 16 }),
                        }}
                      >
                        <div
                          className="tile-photo-wrap cd-3d-photo-wrap"
                          style={{
                            height: compactHorizontal
                              ? 92
                              : 'clamp(170px, 24vh, 250px)',
                          }}
                        >
                          {item.image && (
                            <img src={item.image} alt={item.name} className="tile-photo" />
                          )}
                          <OfferHangingTag
                            offerLabel={
                              item.tag
                                ? item.tag === "Today's Special"
                                  ? item.offerText || 'Special'
                                  : item.offerText || 'Offer'
                                : undefined
                            }
                            isSpecial={item.tag === "Today's Special"}
                            discountValue={item.discountValue}
                            discountPrefix={item.discountPrefix}
                            compact={compactHorizontal}
                          />
                        </div>
                        <div
                          className="tile-body"
                          style={{
                            textAlign: 'left',
                            padding: compactHorizontal ? '6px 8px' : '10px 14px',
                            gap: compactHorizontal ? 3 : 4,
                          }}
                        >
                          <div
                            className="tile-title-row"
                            style={{
                              gap: compactHorizontal ? 5 : 6,
                              alignItems: 'center',
                            }}
                          >
                            {item.foodType !== 'none' && (
                              <span
                                className={`fssai-mark ${item.isVeg ? 'veg' : 'nonveg'}`}
                                style={{
                                  transform: compactHorizontal ? 'scale(0.8)' : 'scale(0.95)',
                                  marginTop: 0,
                                }}
                              />
                            )}
                            <div
                              className="tile-name"
                              style={{
                                fontSize: compactHorizontal ? 12 : 15.5,
                                fontWeight: 700,
                                lineHeight: 1.25,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {item.name}
                            </div>
                          </div>
                          <div
                            className="tile-bottom"
                            style={{
                              alignItems: 'baseline',
                              gap: compactHorizontal ? 4 : 5,
                            }}
                          >
                            <span
                              className="tile-price"
                              style={{
                                fontSize: compactHorizontal ? 13 : 17,
                                fontWeight: 800,
                              }}
                            >
                              {getInclGstPrice(item)}
                            </span>
                            <span
                              style={{
                                fontSize: compactHorizontal ? 9 : 11,
                                color: '#64748b',
                                fontWeight: 600,
                              }}
                            >
                              incl. GST
                            </span>
                          </div>
                        </div>
                      </div>
                    );

                    if (!isFullScreen) {
                      const repeated =
                        idleMenu.length < 6 ? [...idleMenu, ...idleMenu] : idleMenu;
                      return (
                        <div
                          className="site-marquee-wrap"
                          style={{ width: '100%', padding: '2px 0' }}
                        >
                          <div
                            className="site-marquee-track menu"
                            style={{ animationDuration: '14s', gap: 10 }}
                          >
                            {[...repeated, ...repeated].map((item, idx) =>
                              renderCard(item, `cd-r0-${idx}-${item.id}`, true)
                            )}
                          </div>
                        </div>
                      );
                    }

                    const evenBase =
                      idleMenu.length % 2 === 1 && idleMenu.length > 1
                        ? [...idleMenu, idleMenu[0]]
                        : idleMenu;
                    const baseList =
                      evenBase.length < 4 ? [...evenBase, ...evenBase] : evenBase;
                    const durationSec = Math.max(18, Math.round(baseList.length * 2.5));
                    const renderGrid = (prefix: string) => (
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                          gap: 14,
                        }}
                      >
                        {baseList.map((item, idx) =>
                          renderCard(item, `${prefix}-${idx}-${item.id}`, false)
                        )}
                      </div>
                    );
                    return (
                      <div
                        className="cd-vertical-marquee-wrap"
                        style={{ maxHeight: '100%', padding: '2px 2px' }}
                      >
                        <div
                          className="cd-vertical-marquee-track"
                          style={{ animationDuration: `${durationSec}s`, gap: 14 }}
                        >
                          {renderGrid('cd-v1')}
                          {renderGrid('cd-v2')}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
