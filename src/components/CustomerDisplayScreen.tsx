import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, QrCode, ShoppingBag } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { formatCurrency } from '../utils/inventory';

export interface CustomerDisplayPayload {
  type: 'cart' | 'upi_qr' | 'paid';
  storeName: string;
  upiId: string;
  payeeName: string;
  grandTotal: number;
  items: { name: string; qty: number; lineTotal: number }[];
  billNo?: string;
}

const STORAGE_KEY = 'fow_customer_display_state';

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
  const [qrDataUrl, setQrDataUrl] = useState('');

  useEffect(() => {
    const channel = new BroadcastChannel('fow_customer_display');
    channel.onmessage = (event) => {
      if (event.data) {
        setPayload(event.data as CustomerDisplayPayload);
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          setPayload(JSON.parse(e.newValue) as CustomerDisplayPayload);
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      channel.close();
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    if (payload.type !== 'upi_qr' || !(payload.grandTotal > 0)) {
      setQrDataUrl('');
      return;
    }
    const upiUri = `upi://pay?pa=${encodeURIComponent(
      payload.upiId
    )}&pn=${encodeURIComponent(
      payload.payeeName
    )}&am=${payload.grandTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
      payload.storeName || 'Food on Wheels POS'
    )}`;
    QRCode.toDataURL(upiUri, { width: 320, margin: 1 })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''));
  }, [payload]);

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'linear-gradient(160deg, #ecfdf5 0%, #f8fafc 55%, #eff6ff 100%)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        color: '#0f172a',
      }}
    >
      <div
        style={{
          width: 'min(540px, 100%)',
          background: '#ffffff',
          borderRadius: 24,
          border: '1px solid #e2e8f0',
          boxShadow: '0 20px 50px rgba(15, 23, 42, 0.1)',
          padding: 28,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 18,
          textAlign: 'center',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <BrandLogo height={44} withTagline={false} />
          <div style={{ textAlign: 'left' }}>
            <div style={{ fontSize: 20, fontWeight: 800 }}>
              {payload.storeName || 'Food on Wheels'}
            </div>
            <div style={{ fontSize: 12.5, color: '#64748b' }}>
              Customer Display
            </div>
          </div>
        </div>

        {payload.type === 'upi_qr' && payload.grandTotal > 0 ? (
          <div
            style={{
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 14,
              paddingTop: 6,
            }}
          >
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                background: '#ecfdf5',
                color: '#059669',
                border: '1px solid #a7f3d0',
                padding: '6px 14px',
                borderRadius: 999,
                fontSize: 13,
                fontWeight: 700,
              }}
            >
              <QrCode size={16} />
              <span>Scan &amp; Pay via GPay / PhonePe / UPI</span>
            </div>

            <div
              style={{
                fontSize: 40,
                fontWeight: 900,
                color: '#059669',
                lineHeight: 1.1,
              }}
            >
              {formatCurrency(payload.grandTotal)}
            </div>

            {qrDataUrl && (
              <div
                style={{
                  padding: 14,
                  background: '#ffffff',
                  borderRadius: 18,
                  border: '2px solid #10b981',
                  boxShadow: '0 8px 24px rgba(16, 185, 129, 0.14)',
                }}
              >
                <img
                  src={qrDataUrl}
                  alt="UPI Payment QR Code"
                  style={{ width: 280, height: 280, display: 'block' }}
                />
              </div>
            )}

            <div style={{ fontSize: 13, color: '#475569' }}>
              Payee: <strong>{payload.payeeName}</strong> • UPI ID:{' '}
              <code>{payload.upiId}</code>
            </div>
          </div>
        ) : payload.type === 'paid' ? (
          <div
            style={{
              padding: '28px 16px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <CheckCircle2 size={64} color="#059669" />
            <div style={{ fontSize: 24, fontWeight: 800, color: '#059669' }}>
              Payment Received!
            </div>
            <div style={{ fontSize: 15, color: '#475569' }}>
              Thank you for ordering at {payload.storeName || 'Food on Wheels'}
              {payload.billNo ? ` • Bill ${payload.billNo}` : ''}
            </div>
          </div>
        ) : payload.items.length > 0 ? (
          <div style={{ width: '100%', textAlign: 'left' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'baseline',
                paddingBottom: 10,
                borderBottom: '1px solid #e2e8f0',
                marginBottom: 10,
              }}
            >
              <span style={{ fontWeight: 700, fontSize: 15 }}>Your Order</span>
              <span style={{ fontSize: 28, fontWeight: 900, color: '#059669' }}>
                {formatCurrency(payload.grandTotal)}
              </span>
            </div>
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                maxHeight: 340,
                overflowY: 'auto',
              }}
            >
              {payload.items.map((it, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 15,
                    padding: '4px 0',
                    borderBottom: '1px dashed #f1f5f9',
                  }}
                >
                  <span>
                    <strong>{it.qty}×</strong> {it.name}
                  </span>
                  <strong>{formatCurrency(it.lineTotal)}</strong>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div style={{ padding: '32px 12px', color: '#64748b' }}>
            <ShoppingBag size={46} style={{ opacity: 0.35, marginBottom: 10 }} />
            <div style={{ fontSize: 18, fontWeight: 700, color: '#0f172a' }}>
              Welcome to {payload.storeName || 'Food on Wheels'}!
            </div>
            <div style={{ fontSize: 13.5, marginTop: 4 }}>
              Your order &amp; UPI QR will appear here.
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
