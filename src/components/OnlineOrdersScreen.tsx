import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Bell,
  Check,
  ChefHat,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  MapPin,
  Plus,
  QrCode,
  Search,
  Smartphone,
  Truck,
  Volume2,
  X,
} from 'lucide-react';
import { CustomerMobilePortal } from './CustomerMobilePortal';
import { usePos } from '../store/PosContext';
import type { OnlineOrderStatus, OnlineSource } from '../types';
import { formatCurrency } from '../utils/inventory';

interface OnlineOrdersScreenProps {
  onShowToast: (msg: string) => void;
}

function playOrderChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      gain.gain.setValueAtTime(0.18, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.12 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.26);
    });
  } catch {
    // ignore audio restrictions
  }
}

const NEXT_STAGE: Partial<
  Record<OnlineOrderStatus, { next: OnlineOrderStatus; label: string }>
> = {
  Accepted: { next: 'Preparing', label: 'Start Preparing' },
  Preparing: { next: 'Ready', label: 'Mark Ready' },
  Ready: { next: 'Dispatched', label: 'Dispatch Order' },
  Dispatched: { next: 'Delivered', label: 'Mark Delivered' },
};

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m`;
  }
  return mins > 0 ? `${mins}m ${String(secs).padStart(2, '0')}s` : `${secs}s`;
}

export const OnlineOrdersScreen: React.FC<OnlineOrdersScreenProps> = ({
  onShowToast,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const frozenAtRef = React.useRef<Record<string, number>>({});

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const {
    role,
    activeCounterId,
    locations,
    bills,
    menuItems,
    onlineOrders,
    placeOnlineOrder,
    confirmOnlineOrderPayment,
    acceptOnlineOrder,
    advanceOnlineOrder,
    rejectOnlineOrder,
  } = usePos();

  const [counterSlicer, setCounterSlicer] = useState<string>('All');
  const [sourceFilter, setSourceFilter] = useState<'All' | OnlineSource>('All');
  const [activeOrderTab, setActiveOrderTab] = useState<'balance' | 'delivered'>('balance');
  const [balanceViewMode, setBalanceViewMode] = useState<'board' | 'table'>('board');
  const [stageFilter, setStageFilter] = useState<'All' | OnlineOrderStatus>('All');
  const [orderSearch, setOrderSearch] = useState('');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [showSimModal, setShowSimModal] = useState(false);
  const [showMobilePortal, setShowMobilePortal] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [portalUrl, setPortalUrl] = useState(() =>
    typeof window !== 'undefined'
      ? `${window.location.origin}/?portal=1`
      : 'http://127.0.0.1:5173/?portal=1'
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  useEffect(() => {
    if (!showQrModal) return;
    fetch('/api/network-info')
      .then((r) => r.json())
      .then((data) => {
        if (data?.ip && data.ip !== '127.0.0.1') {
          setPortalUrl(`http://${data.ip}:5173/?portal=1`);
        }
      })
      .catch(() => {});
  }, [showQrModal]);

  useEffect(() => {
    if (!showQrModal) return;
    let cancelled = false;

    const generateBrandedQr = async () => {
      try {
        const qrCanvas = document.createElement('canvas');
        await QRCode.toCanvas(qrCanvas, portalUrl, {
          width: 320,
          margin: 2,
          errorCorrectionLevel: 'H',
          color: {
            dark: '#2c100d',
            light: '#ffffff',
          },
        });

        // Build colorful branded poster canvas
        const out = document.createElement('canvas');
        out.width = 400;
        out.height = 490;
        const ctx = out.getContext('2d');
        if (!ctx) return;

        // Colorful gradient background
        const grad = ctx.createLinearGradient(0, 0, 400, 490);
        grad.addColorStop(0, '#2c100d');
        grad.addColorStop(0.55, '#7c2d12');
        grad.addColorStop(1, '#d9822b');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(0, 0, 400, 490, 24);
        ctx.fill();

        // Top header text
        ctx.fillStyle = '#fde68a';
        ctx.font = 'bold 13px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('SCAN TO ORDER ONLINE', 200, 34);

        const activeCounterLabel = (
          locations.find((l) => l.id === activeCounterId)?.name || 'Counter A'
        )
          .split(' (')[0]
          .toUpperCase();
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 22px Inter, sans-serif';
        ctx.fillText(`FOOD ON WHEELS • ${activeCounterLabel}`, 200, 62);

        // White QR container card
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.roundRect(36, 80, 328, 328, 18);
        ctx.fill();

        // Draw QR code inside white card
        ctx.drawImage(qrCanvas, 40, 84, 320, 320);

        // Draw center white badge for FOW Logo
        const cx = 200;
        const cy = 244;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.roundRect(cx - 44, cy - 30, 88, 60, 12);
        ctx.fill();
        ctx.strokeStyle = '#d9822b';
        ctx.lineWidth = 3;
        ctx.stroke();

        // Draw crisp FOW SVG logo in center
        const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 114">
          <path d="M72 34 C64 24, 65 14, 74 4 C72 13, 74 21, 79 27 C77 30, 74 32, 72 34 Z" fill="#d9822b"/>
          <path d="M84 34 C78 26, 79 18, 85 10 C84 18, 86 24, 90 29 C88 31, 86 33, 84 34 Z" fill="#d9822b"/>
          <path d="M28 90 L28 50 Q28 40 38 40 L84 40 Q94 40 97 50 L108 86 Q110 90 113 86 L121 56 Q123 50 126 56 L134 86 Q137 90 140 84 L152 46 Q155 40 164 40" fill="none" stroke="#2c100d" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"/>
          <line x1="28" y1="64" x2="48" y2="64" stroke="#2c100d" stroke-width="7.5" stroke-linecap="round"/>
          <circle cx="72" cy="73" r="17.5" fill="none" stroke="#2c100d" stroke-width="7.5"/>
          <rect x="24" y="101" width="16" height="3" fill="#d9822b"/>
          <text x="90" y="106" text-anchor="middle" font-size="10.5" font-weight="800" letter-spacing="1.4" fill="#2c100d" font-family="sans-serif">FOOD ON WHEELS</text>
          <rect x="140" y="101" width="16" height="3" fill="#d9822b"/>
        </svg>`;

        const img = new Image();
        const svgBlob = new Blob([logoSvg], { type: 'image/svg+xml;charset=utf-8' });
        const svgUrl = URL.createObjectURL(svgBlob);
        await new Promise<void>((resolve) => {
          img.onload = () => {
            ctx.drawImage(img, cx - 39, cy - 25, 78, 50);
            URL.revokeObjectURL(svgUrl);
            resolve();
          };
          img.onerror = () => {
            URL.revokeObjectURL(svgUrl);
            resolve();
          };
          img.src = svgUrl;
        });

        // Bottom footer pill
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.beginPath();
        ctx.roundRect(36, 424, 328, 42, 999);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 13px Inter, sans-serif';
        ctx.fillText('PhonePe  •  GPay  •  Paytm  •  Instant Pickup', 200, 450);

        if (!cancelled) setQrDataUrl(out.toDataURL('image/png'));
      } catch {
        if (!cancelled) setQrDataUrl('');
      }
    };

    generateBrandedQr();
    return () => {
      cancelled = true;
    };
  }, [showQrModal, portalUrl, activeCounterId, locations]);

  // Incoming Online Order Simulator state
  const liveMenu = useMemo(
    () => menuItems.filter((m) => m.status === 'Live'),
    [menuItems]
  );
  const [simSource, setSimSource] = useState<OnlineSource>('Website');
  const [simName, setSimName] = useState('Ananya Rao');
  const [simPhone, setSimPhone] = useState('9845123456');
  const [simAddr, setSimAddr] = useState('12th Main, Indiranagar');
  const [simItems, setSimItems] = useState<{ menuItemId: string; qty: number }[]>(
    () => [{ menuItemId: liveMenu[0]?.id || '', qty: 1 }]
  );

  const todayIsoDate = new Date().toISOString().slice(0, 10);
  const isCounterRole = role === 'Counter';
  const paidBills = useMemo(
    () =>
      bills.filter((b) => {
        if (b.status !== 'Paid') return false;
        if (isCounterRole && (b.counterId || 'counter-a') !== activeCounterId) {
          return false;
        }
        return true;
      }),
    [bills, isCounterRole, activeCounterId]
  );
  const totalSaleAll = useMemo(
    () => paidBills.reduce((s, b) => s + b.grandTotal, 0),
    [paidBills]
  );
  const totalSaleToday = useMemo(
    () =>
      paidBills
        .filter((b) => b.createdAt.slice(0, 10) === todayIsoDate)
        .reduce((s, b) => s + b.grandTotal, 0),
    [paidBills, todayIsoDate]
  );

  const counterLocations = useMemo(
    () => locations.filter((l) => l.type === 'Counter'),
    [locations]
  );

  const scopedOrders = useMemo(
    () =>
      isCounterRole
        ? onlineOrders.filter((o) => (o.counterId || 'counter-a') === activeCounterId)
        : onlineOrders,
    [onlineOrders, isCounterRole, activeCounterId]
  );

  const filteredOrders = useMemo(() => {
    return scopedOrders.filter((o) => {
      if (
        !isCounterRole &&
        counterSlicer !== 'All' &&
        (o.counterId || 'counter-a') !== counterSlicer
      )
        return false;
      if (sourceFilter !== 'All' && o.source !== sourceFilter) return false;
      return true;
    });
  }, [scopedOrders, isCounterRole, counterSlicer, sourceFilter]);

  const BALANCE_COLUMNS: {
    key: string;
    title: string;
    subtitle: string;
    color: string;
    statuses: OnlineOrderStatus[];
  }[] = [
    {
      key: 'new',
      title: '1. New',
      subtitle: 'Incoming orders',
      color: '#dc2626',
      statuses: ['New'],
    },
    {
      key: 'preparing',
      title: '2. Preparing',
      subtitle: 'Accepted & in kitchen',
      color: '#7c3aed',
      statuses: ['Accepted', 'Preparing'],
    },
    {
      key: 'ready',
      title: '3. Ready',
      subtitle: 'Serve at cart or dispatch',
      color: '#d97706',
      statuses: ['Ready'],
    },
    {
      key: 'delivery',
      title: '4. Delivery (Local)',
      subtitle: 'Out for local delivery',
      color: '#16a34a',
      statuses: ['Dispatched'],
    },
  ];

  const STAGE_PILL_MAP: Record<OnlineOrderStatus, string> = {
    New: 'pill-red',
    Accepted: 'pill-blue',
    Preparing: 'pill-purple',
    Ready: 'pill-amber',
    Dispatched: 'pill-slate',
    Delivered: 'pill-green',
    Rejected: 'pill-red',
  };

  const balanceOrders = useMemo(
    () =>
      filteredOrders.filter(
        (o) => o.status !== 'Delivered' && o.status !== 'Rejected'
      ),
    [filteredOrders]
  );

  const deliveredOrders = useMemo(
    () =>
      filteredOrders.filter(
        (o) => o.status === 'Delivered' || o.status === 'Rejected'
      ),
    [filteredOrders]
  );

  const displayedOrders = useMemo(() => {
    const base =
      activeOrderTab === 'balance'
        ? stageFilter === 'All'
          ? balanceOrders
          : balanceOrders.filter((o) => o.status === stageFilter)
        : deliveredOrders;
    const q = orderSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (o) =>
        o.orderNo.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        (o.billNo && o.billNo.toLowerCase().includes(q))
    );
  }, [activeOrderTab, stageFilter, balanceOrders, deliveredOrders, orderSearch]);

  const newCount = scopedOrders.filter((o) => o.status === 'New').length;
  const activeCount = scopedOrders.filter(
    (o) => o.status !== 'Delivered' && o.status !== 'Rejected'
  ).length;

  const handlePlaceSimulatedOrder = () => {
    const valid = simItems.filter((i) => i.menuItemId && i.qty > 0);
    if (valid.length === 0) return;
    const created = placeOnlineOrder({
      source: simSource,
      customerName: simName,
      customerPhone: simPhone,
      deliveryAddress: simAddr,
      items: valid,
    });
    playOrderChime();
    onShowToast(
      `🔔 New ${created.source} order ${created.orderNo} received (${created.paidSignal})`
    );
    setShowSimModal(false);
  };

  const showActionCol = role !== 'Manager' && activeOrderTab === 'balance';
  const tableColSpan =
    7 + (!isCounterRole ? 1 : 0) + (showActionCol ? 1 : 0);

  const renderOrderDuration = (o: (typeof onlineOrders)[number]) => {
    const isDone = o.status === 'Delivered' || o.status === 'Rejected';
    if (isDone && !frozenAtRef.current[o.id]) {
      frozenAtRef.current[o.id] = o.servedAt
        ? new Date(o.servedAt).getTime()
        : nowMs;
    }
    const endMs = o.servedAt
      ? new Date(o.servedAt).getTime()
      : isDone
      ? frozenAtRef.current[o.id] ?? nowMs
      : nowMs;
    return formatDuration(endMs - new Date(o.createdAt).getTime());
  };

  const ordersTableSection = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0, flex: 1 }}>
      {/* Primary Tabs: Balance Orders vs Order Status (Delivered) */}
      <div
        className="card"
        style={{
          padding: '8px 12px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div className="category-pills" style={{ gap: 8 }}>
          <button
            className={`cat-pill ${activeOrderTab === 'balance' ? 'active' : ''}`}
            onClick={() => {
              setActiveOrderTab('balance');
              setStageFilter('All');
            }}
          >
            Balance Orders ({balanceOrders.length})
          </button>
          <button
            className={`cat-pill ${activeOrderTab === 'delivered' ? 'active' : ''}`}
            onClick={() => setActiveOrderTab('delivered')}
          >
            Order Status • Delivered ({deliveredOrders.length})
          </button>
        </div>

        <div className="row-actions" style={{ gap: 8, flexWrap: 'wrap' }}>
          {activeOrderTab === 'balance' && (
            <div className="category-pills" style={{ gap: 4 }}>
              <button
                className={`cat-pill ${balanceViewMode === 'board' ? 'active' : ''}`}
                onClick={() => setBalanceViewMode('board')}
              >
                4 Columns
              </button>
              <button
                className={`cat-pill ${balanceViewMode === 'table' ? 'active' : ''}`}
                onClick={() => setBalanceViewMode('table')}
              >
                Table
              </button>
            </div>
          )}

          <div style={{ position: 'relative', minWidth: 220, flex: '0 1 260px' }}>
            <Search
              size={14}
              className="muted"
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                pointerEvents: 'none',
              }}
            />
            <input
              className="input input-sm"
              style={{ paddingLeft: 30, width: '100%' }}
              placeholder="Search order #, name, phone..."
              value={orderSearch}
              onChange={(e) => setOrderSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Stage Filter Bar for Balance Orders (Table mode) */}
      {activeOrderTab === 'balance' && balanceViewMode === 'table' && (
        <div className="category-pills" style={{ padding: '0 2px' }}>
          <button
            className={`cat-pill ${stageFilter === 'All' ? 'active' : ''}`}
            onClick={() => setStageFilter('All')}
          >
            All Active ({balanceOrders.length})
          </button>
          {BALANCE_COLUMNS.flatMap((col) => col.statuses).map((st) => {
            const count = balanceOrders.filter((o) => o.status === st).length;
            return (
              <button
                key={st}
                className={`cat-pill ${stageFilter === st ? 'active' : ''}`}
                onClick={() => setStageFilter(st)}
              >
                {st} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* 4-Column Board for Balance Orders OR Tabular View */}
      {activeOrderTab === 'balance' && balanceViewMode === 'board' ? (
        <div className="kanban-board cols-4">
          {BALANCE_COLUMNS.map((col) => {
            const colOrders = displayedOrders.filter((o) =>
              col.statuses.includes(o.status)
            );
            return (
              <div key={col.key} className="kanban-col">
                <div
                  className="kanban-col-head"
                  style={{ borderTopColor: col.color }}
                >
                  <div>
                    <div>{col.title}</div>
                    <div className="muted" style={{ fontSize: 10.5, fontWeight: 500 }}>
                      {col.subtitle}
                    </div>
                  </div>
                  <span
                    className="kanban-count"
                    style={{ background: col.color }}
                  >
                    {colOrders.length}
                  </span>
                </div>

                <div className="kanban-col-body">
                  {colOrders.length === 0 ? (
                    <div className="kanban-empty">No orders</div>
                  ) : (
                    colOrders.map((o) => {
                      const isLocalCart = /at cart|takeaway|self-pickup/i.test(
                        o.deliveryAddress || ''
                      );
                      const nextStep =
                        o.status === 'Ready' && isLocalCart
                          ? { next: 'Delivered' as OnlineOrderStatus, label: 'Serve' }
                          : NEXT_STAGE[o.status];
                      const isExpanded = expandedOrderId === o.id;
                      const totalQty = o.items.reduce((s, it) => s + it.qty, 0);
                      const isUnpaid = /pending|unpaid/i.test(o.paidSignal);

                      return (
                        <div
                          key={o.id}
                          className={`kanban-card compact-row ${
                            o.status === 'New' ? 'online-new-ring' : ''
                          } ${isExpanded ? 'expanded' : ''}`}
                        >
                          <div
                            className="kanban-compact-head"
                            onClick={() =>
                              setExpandedOrderId(isExpanded ? null : o.id)
                            }
                          >
                            <div className="row-actions" style={{ gap: 6 }}>
                              {isExpanded ? (
                                <ChevronDown size={14} className="muted" />
                              ) : (
                                <ChevronRight size={14} className="muted" />
                              )}
                              <div>
                                <div className="row-actions" style={{ gap: 5 }}>
                                  <strong>{o.orderNo}</strong>
                                  <span
                                    className="pill pill-slate"
                                    style={{ fontSize: 10, padding: '1px 6px' }}
                                  >
                                    {o.source}
                                  </span>
                                  {o.status === 'Accepted' && (
                                    <span
                                      className="pill pill-blue"
                                      style={{ fontSize: 10, padding: '1px 6px' }}
                                    >
                                      Accepted
                                    </span>
                                  )}
                                </div>
                                <div className="muted" style={{ fontSize: 11 }}>
                                  {totalQty} qty • {o.customerName} •{' '}
                                  <span style={{ color: '#2563eb', fontWeight: 700 }}>
                                    ⏱ {renderOrderDuration(o)}
                                  </span>
                                </div>
                                <div className="muted" style={{ fontSize: 10.5 }}>
                                  {isLocalCart ? '🛒 At Cart / Takeaway' : `🛵 ${o.deliveryAddress}`}
                                </div>
                              </div>
                            </div>

                            <div style={{ textAlign: 'right' }}>
                              <strong style={{ fontSize: 13 }}>
                                {formatCurrency(o.totalAmount)}
                              </strong>
                              {isUnpaid ? (
                                <div style={{ fontSize: 10, fontWeight: 700, color: '#d97706' }}>
                                  ⏳ Pay at Counter
                                </div>
                              ) : (
                                <div className="text-green" style={{ fontSize: 10, fontWeight: 700 }}>
                                  ✓ Paid
                                </div>
                              )}
                            </div>
                          </div>

                          {role !== 'Manager' && (o.status === 'New' || nextStep) && (
                            <div
                              className="kanban-action-bar"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {o.status === 'New' && (
                                <>
                                  <button
                                    className="btn btn-danger-outline btn-sm"
                                    onClick={() => {
                                      rejectOnlineOrder(o.id);
                                      onShowToast(`${o.orderNo} rejected`);
                                    }}
                                    title="Reject"
                                  >
                                    <X size={13} />
                                  </button>
                                  {isUnpaid ? (
                                    <>
                                      <button
                                        className="btn btn-secondary btn-sm"
                                        style={{
                                          flex: 1,
                                          background: '#fef3c7',
                                          color: '#92400e',
                                          borderColor: '#f59e0b',
                                        }}
                                        onClick={() => {
                                          confirmOnlineOrderPayment(o.id, 'Cash');
                                          onShowToast(`${o.orderNo} Cash payment confirmed! Now click Accept.`);
                                        }}
                                      >
                                        Confirm Cash ✓
                                      </button>
                                      <button
                                        className="btn btn-secondary btn-sm"
                                        style={{
                                          flex: 1,
                                          background: '#ede9fe',
                                          color: '#5b21b6',
                                          borderColor: '#8b5cf6',
                                        }}
                                        onClick={() => {
                                          confirmOnlineOrderPayment(o.id, 'UPI');
                                          onShowToast(`${o.orderNo} UPI payment confirmed! Now click Accept.`);
                                        }}
                                      >
                                        Confirm UPI ✓
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      className="btn btn-success btn-sm"
                                      style={{ flex: 1 }}
                                      onClick={() => {
                                        acceptOnlineOrder(o.id);
                                        onShowToast(`${o.orderNo} accepted! Moved to Preparing.`);
                                      }}
                                    >
                                      <Check size={13} /> Accept &rarr;
                                    </button>
                                  )}
                                </>
                              )}
                              {nextStep && (
                                <button
                                  className="btn btn-primary btn-sm"
                                  style={{ flex: 1 }}
                                  onClick={() => {
                                    advanceOnlineOrder(o.id, nextStep.next);
                                    onShowToast(
                                      `${o.orderNo} → ${
                                        nextStep.next === 'Delivered' && isLocalCart
                                          ? 'Served (At Cart)'
                                          : nextStep.next
                                      }`
                                    );
                                  }}
                                >
                                  {o.status === 'Accepted' && <ChefHat size={13} />}
                                  {o.status === 'Ready' && !isLocalCart && <Truck size={13} />}
                                  {nextStep.label} &rarr;
                                </button>
                              )}
                            </div>
                          )}

                          {isExpanded && (
                            <div className="kanban-expanded-details">
                              <div className="kanban-cust">
                                <strong>{o.customerName}</strong> • {o.customerPhone}
                                <div className="muted" style={{ fontSize: 11 }}>
                                  {o.deliveryAddress}
                                  {o.geotagUrl && (
                                    <>
                                      {' '}
                                      •{' '}
                                      <a
                                        href={o.geotagUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="geotag-link"
                                      >
                                        <MapPin size={10} className="inline-icon" /> Map
                                      </a>
                                    </>
                                  )}
                                </div>
                              </div>
                              <table className="data-table compact">
                                <thead>
                                  <tr>
                                    <th style={{ width: 28 }}>#</th>
                                    <th>Item</th>
                                    <th align="right">Qty</th>
                                    <th align="right">Amt</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {o.items.map((it, idx) => (
                                    <tr key={idx}>
                                      <td className="muted">{idx + 1}</td>
                                      <td>{it.name}</td>
                                      <td align="right">{it.qty}</td>
                                      <td align="right">{formatCurrency(it.price * it.qty)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
      <div className="card table-card">
        <table className="data-table">
          <thead>
            <tr>
              <th>Order #</th>
              {!isCounterRole && <th>Counter</th>}
              <th>Customer</th>
              <th>Items</th>
              <th>Time</th>
              <th>Payment</th>
              <th>Stage</th>
              <th align="right">Total</th>
              {showActionCol && <th align="right">Action</th>}
            </tr>
          </thead>
          <tbody>
            {displayedOrders.length === 0 ? (
              <tr>
                <td
                  colSpan={tableColSpan}
                  className="muted"
                  style={{ textAlign: 'center', padding: 28 }}
                >
                  {activeOrderTab === 'balance'
                    ? 'No pending balance orders right now.'
                    : 'No delivered orders yet.'}
                </td>
              </tr>
            ) : (
              displayedOrders.map((o) => {
                const isExpanded = expandedOrderId === o.id;
                const totalQty = o.items.reduce((s, it) => s + it.qty, 0);
                const counterName = (
                  locations.find((l) => l.id === (o.counterId || 'counter-a'))
                    ?.name || 'Counter A'
                ).split(' (')[0];
                const isLocalCart = /at cart|takeaway|self-pickup/i.test(
                  o.deliveryAddress || ''
                );
                const nextStep =
                  o.status === 'Ready' && isLocalCart
                    ? { next: 'Delivered' as OnlineOrderStatus, label: 'Serve' }
                    : NEXT_STAGE[o.status];
                const isUnpaid = /pending|unpaid/i.test(o.paidSignal);

                return (
                  <React.Fragment key={o.id}>
                    <tr
                      className={`menu-table-row ${isExpanded ? 'expanded' : ''} ${
                        o.status === 'New' ? 'online-new-ring' : ''
                      }`}
                      onClick={() =>
                        setExpandedOrderId(isExpanded ? null : o.id)
                      }
                    >
                      <td>
                        <div className="row-actions" style={{ gap: 6 }}>
                          <strong>{o.orderNo}</strong>
                          <span
                            className="pill pill-slate"
                            style={{ fontSize: 10, padding: '1px 6px' }}
                          >
                            {o.source}
                          </span>
                        </div>
                        {o.billNo && <div className="muted">{o.billNo}</div>}
                      </td>
                      {!isCounterRole && (
                        <td>
                          <span className="pill pill-slate">{counterName}</span>
                        </td>
                      )}
                      <td>
                        <strong>{o.customerName}</strong>
                        <div className="muted" style={{ fontSize: 11 }}>
                          {o.customerPhone} • {o.deliveryAddress}
                        </div>
                      </td>
                      <td>
                        <span className="recipe-expand-pill">
                          {isExpanded ? (
                            <ChevronDown size={14} />
                          ) : (
                            <ChevronRight size={14} />
                          )}
                          {o.items.length} item(s) • {totalQty} qty
                        </span>
                      </td>
                      <td>
                        <span
                          style={{
                            color:
                              o.status === 'Delivered' ? '#15803d' : '#2563eb',
                            fontWeight: 700,
                            fontSize: 12,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          ⏱ {renderOrderDuration(o)}
                        </span>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        {isUnpaid ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <span className="pill pill-amber" style={{ alignSelf: 'flex-start' }}>
                              ⏳ Pay at Counter
                            </span>
                            {role !== 'Manager' && o.status === 'New' && (
                              <div className="row-actions" style={{ gap: 4 }}>
                                <button
                                  className="btn btn-secondary btn-sm"
                                  style={{
                                    background: '#fef3c7',
                                    color: '#92400e',
                                    borderColor: '#f59e0b',
                                    padding: '2px 7px',
                                    fontSize: 11,
                                  }}
                                  onClick={() => {
                                    confirmOnlineOrderPayment(o.id, 'Cash');
                                    onShowToast(
                                      `${o.orderNo} Cash payment confirmed! Now click Accept.`
                                    );
                                  }}
                                >
                                  Cash ✓
                                </button>
                                <button
                                  className="btn btn-secondary btn-sm"
                                  style={{
                                    background: '#ede9fe',
                                    color: '#5b21b6',
                                    borderColor: '#8b5cf6',
                                    padding: '2px 7px',
                                    fontSize: 11,
                                  }}
                                  onClick={() => {
                                    confirmOnlineOrderPayment(o.id, 'UPI');
                                    onShowToast(
                                      `${o.orderNo} UPI payment confirmed! Now click Accept.`
                                    );
                                  }}
                                >
                                  UPI ✓
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="pill pill-green">
                            ✓ {o.paidSignal}
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={`pill ${STAGE_PILL_MAP[o.status]}`}>
                          {o.status === 'Delivered'
                            ? isLocalCart
                              ? 'Served (At Cart)'
                              : 'Delivered (Local)'
                            : o.status}
                        </span>
                      </td>
                      <td align="right">
                        <strong>{formatCurrency(o.totalAmount)}</strong>
                      </td>
                      {showActionCol && (
                        <td
                          align="right"
                          onClick={(e) => e.stopPropagation()}
                          style={{ whiteSpace: 'nowrap' }}
                        >
                          <div className="row-actions" style={{ justifyContent: 'flex-end', gap: 6 }}>
                            {o.status === 'New' && (
                              <>
                                <button
                                  className="btn btn-danger-outline btn-sm"
                                  onClick={() => {
                                    rejectOnlineOrder(o.id);
                                    onShowToast(`${o.orderNo} rejected`);
                                  }}
                                  title="Reject"
                                >
                                  <X size={13} />
                                </button>
                                {!isUnpaid && (
                                  <button
                                    className="btn btn-success btn-sm"
                                    onClick={() => {
                                      acceptOnlineOrder(o.id);
                                      onShowToast(
                                        `${o.orderNo} accepted! Moved to Accepted.`
                                      );
                                    }}
                                  >
                                    <Check size={13} /> Accept &rarr;
                                  </button>
                                )}
                              </>
                            )}
                            {nextStep && (
                              <button
                                className="btn btn-primary btn-sm"
                                onClick={() => {
                                  advanceOnlineOrder(o.id, nextStep.next);
                                  onShowToast(
                                    `${o.orderNo} → ${nextStep.next}`
                                  );
                                }}
                              >
                                {o.status === 'Accepted' && (
                                  <ChefHat size={13} />
                                )}
                                {o.status === 'Ready' && <Truck size={13} />}
                                {nextStep.label} &rarr;
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>

                    {isExpanded && (
                      <tr className="recipe-expand-row">
                        <td colSpan={tableColSpan}>
                          <div className="expanded-bom-wrap">
                            <div className="expanded-bom-title">
                              {o.orderNo} • {o.deliveryAddress}
                              {o.geotagUrl && (
                                <>
                                  {' '}
                                  •{' '}
                                  <a
                                    href={o.geotagUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="geotag-link"
                                  >
                                    <MapPin size={10} className="inline-icon" />{' '}
                                    Open Geotag Map
                                  </a>
                                </>
                              )}
                            </div>
                            <table className="data-table compact">
                              <thead>
                                <tr>
                                  <th>#</th>
                                  <th>Item</th>
                                  <th align="right">Qty</th>
                                  <th align="right">Rate</th>
                                  <th align="right">Amount</th>
                                </tr>
                              </thead>
                              <tbody>
                                {o.items.map((it, idx) => (
                                  <tr key={idx}>
                                    <td>{idx + 1}</td>
                                    <td>{it.name}</td>
                                    <td align="right">{it.qty}</td>
                                    <td align="right">
                                      {formatCurrency(it.price)}
                                    </td>
                                    <td align="right">
                                      <strong>
                                        {formatCurrency(it.price * it.qty)}
                                      </strong>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      )}
    </div>
  );

  return (
    <div className="page-container full-width" style={{ gap: 10, padding: '10px 14px' }}>
      <div className="page-header" style={{ alignItems: 'center' }}>
        <div className="row-actions" style={{ flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Online Orders</h2>
          <span className="pill pill-green">
            Today&apos;s Sale: {formatCurrency(totalSaleToday)}
          </span>
          <span className="pill pill-blue">
            Total Sale: {formatCurrency(totalSaleAll)}
          </span>
          <span className="pill pill-red">New: {newCount}</span>
          <span className="pill pill-slate">Active: {activeCount}</span>
          <span className="pill pill-slate">
            Web: {scopedOrders.filter((o) => o.source === 'Website').length} •
            Swiggy/Zomato:{' '}
            {
              scopedOrders.filter(
                (o) => o.source === 'Swiggy' || o.source === 'Zomato'
              ).length
            }
          </span>
        </div>
        <div className="row-actions">
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => setShowQrModal(true)}
          >
            <QrCode size={14} /> Cart QR Code
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => setShowMobilePortal(true)}
          >
            <Smartphone size={14} /> Mobile Portal
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => {
              playOrderChime();
              onShowToast('Order alert chime tested');
            }}
          >
            <Volume2 size={14} /> Sound
          </button>
          {role !== 'Manager' && (
            <button
              className="btn btn-primary btn-sm"
              onClick={() => setShowSimModal(true)}
            >
              <Plus size={14} /> Test Order
            </button>
          )}
        </div>
      </div>

      {/* Compact Counter Slicer (Manager/Admin) + Source Filter in One Bar */}
      <div className="card" style={{ padding: '8px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        {isCounterRole ? (
          <span className="pill pill-blue">
            Counter Orders:{' '}
            {(
              locations.find((l) => l.id === activeCounterId)?.name ||
              activeCounterId
            ).split(' (')[0]}
          </span>
        ) : (
        <div className="category-pills">
          <button
            className={`cat-pill ${counterSlicer === 'All' ? 'active' : ''}`}
            onClick={() => setCounterSlicer('All')}
          >
            All Counters ({onlineOrders.length})
          </button>
          {counterLocations.map((c) => {
            const cOrders = onlineOrders.filter(
              (o) =>
                (o.counterId || 'counter-a') === c.id &&
                o.status !== 'Delivered' &&
                o.status !== 'Rejected'
            );
            const cTotal = cOrders.reduce((s, o) => s + o.totalAmount, 0);
            return (
              <button
                key={c.id}
                className={`cat-pill ${counterSlicer === c.id ? 'active' : ''}`}
                onClick={() => setCounterSlicer(c.id)}
              >
                {c.name}: {cOrders.length} active • {formatCurrency(cTotal)}
              </button>
            );
          })}
        </div>
        )}

        <div className="category-pills">
          {(['All', 'Website', 'Swiggy', 'Zomato'] as const).map((src) => (
            <button
              key={src}
              className={`cat-pill ${sourceFilter === src ? 'active' : ''}`}
              onClick={() => setSourceFilter(src)}
            >
              {src === 'Website' ? 'Website' : src}
            </button>
          ))}
        </div>
      </div>

      {/* Manager sees Left Counter Sidebar + Right Total Orders Table; Counter/Admin sees 6-column Kanban Board */}
      {role === 'Manager' ? (
        <div className="demand-layout" style={{ padding: 0 }}>
          <aside className="demand-sidebar card" style={{ height: 'auto', maxHeight: 'calc(100vh - 210px)' }}>
            <div className="demand-sidebar-head">
              <div>
                <h3>Active Counters</h3>
                <span className="muted">Click a counter to filter orders</span>
              </div>
            </div>
            <div className="demand-ing-list">
              <button
                className={`demand-ing-item ${counterSlicer === 'All' ? 'selected' : ''}`}
                onClick={() => setCounterSlicer('All')}
              >
                <div className="demand-ing-top">
                  <strong>All Counters</strong>
                  <span className="pill pill-blue">{onlineOrders.length} orders</span>
                </div>
                <div className="demand-ing-meta">
                  <span>Today: {formatCurrency(totalSaleToday)}</span>
                  <span>Total: {formatCurrency(totalSaleAll)}</span>
                </div>
              </button>

              {counterLocations.map((c) => {
                const cAll = onlineOrders.filter(
                  (o) => (o.counterId || 'counter-a') === c.id
                );
                const cActive = cAll.filter(
                  (o) => o.status !== 'Delivered' && o.status !== 'Rejected'
                );
                const cBills = paidBills.filter(
                  (b) => (b.counterId || 'counter-a') === c.id
                );
                const cSaleTotal = cBills.reduce((s, b) => s + b.grandTotal, 0);
                const cSaleToday = cBills
                  .filter((b) => b.createdAt.slice(0, 10) === todayIsoDate)
                  .reduce((s, b) => s + b.grandTotal, 0);
                return (
                  <button
                    key={c.id}
                    className={`demand-ing-item ${
                      counterSlicer === c.id ? 'selected' : ''
                    }`}
                    onClick={() => setCounterSlicer(c.id)}
                  >
                    <div className="demand-ing-top">
                      <strong>{c.name}</strong>
                      <span className="pill pill-slate">{cActive.length} active</span>
                    </div>
                    <div className="demand-ing-meta">
                      <span>Today: {formatCurrency(cSaleToday)}</span>
                      <span>Total: {formatCurrency(cSaleTotal)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {ordersTableSection}
        </div>
      ) : (
        ordersTableSection
      )}

      {/* Simulate / Receive Online Order Modal */}
      {showSimModal && (
        <div
          className="modal-backdrop"
          onClick={() => setShowSimModal(false)}
        >
          <div
            className="modal-card modal-wide"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h3>Simulate Incoming Online Order</h3>
                <p className="muted">
                  Test an incoming order from your Own Website (Razorpay Webhook) or Swiggy / Zomato.
                </p>
              </div>
              <button
                className="icon-btn"
                onClick={() => setShowSimModal(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="stack-md">
              <div className="field">
                <span>Order Source</span>
                <div className="category-pills">
                  {(['Website', 'Swiggy', 'Zomato'] as OnlineSource[]).map(
                    (src) => (
                      <button
                        key={src}
                        type="button"
                        className={`cat-pill ${simSource === src ? 'active' : ''}`}
                        onClick={() => setSimSource(src)}
                      >
                        {src === 'Website' ? 'Own Website (Razorpay)' : src}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="grid-3">
                <label className="field">
                  <span>Customer Name</span>
                  <input
                    className="input"
                    value={simName}
                    onChange={(e) => setSimName(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Mobile</span>
                  <input
                    className="input"
                    value={simPhone}
                    onChange={(e) => setSimPhone(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Address / Pickup</span>
                  <input
                    className="input"
                    value={simAddr}
                    onChange={(e) => setSimAddr(e.target.value)}
                  />
                </label>
              </div>

              <div className="bom-editor-box">
                <div className="bom-title">Order Items</div>
                {simItems.map((si, idx) => (
                  <div key={idx} className="bom-edit-row">
                    <select
                      className="input"
                      value={si.menuItemId}
                      onChange={(e) =>
                        setSimItems((prev) =>
                          prev.map((x, i) =>
                            i === idx ? { ...x, menuItemId: e.target.value } : x
                          )
                        )
                      }
                    >
                      {liveMenu.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} (₹{m.price})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="1"
                      className="input qty-input"
                      value={si.qty}
                      onChange={(e) =>
                        setSimItems((prev) =>
                          prev.map((x, i) =>
                            i === idx
                              ? { ...x, qty: parseInt(e.target.value, 10) || 1 }
                              : x
                          )
                        )
                      }
                    />
                  </div>
                ))}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setSimItems((prev) => [
                      ...prev,
                      { menuItemId: liveMenu[0]?.id || '', qty: 1 },
                    ])
                  }
                >
                  + Add Item
                </button>
              </div>
            </div>

            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setShowSimModal(false)}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={handlePlaceSimulatedOrder}
              >
                <Bell size={14} /> Trigger Incoming Order
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer-Facing Online Portal Mobile View */}
      {showMobilePortal && (
        <CustomerMobilePortal
          onClose={() => setShowMobilePortal(false)}
          onOrderPlaced={(orderNo, paidSignal) => {
            playOrderChime();
            onShowToast(`🔔 Website order ${orderNo} received (${paidSignal})!`);
          }}
        />
      )}

      {/* Scannable QR Code Modal for Direct Mobile Portal Access */}
      {showQrModal && (
        <div className="modal-backdrop" onClick={() => setShowQrModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Scan to Order — Customer Mobile Portal</h3>
                <p className="muted">
                  Customers scanning this QR go straight to your Mobile Ordering Portal.
                </p>
              </div>
              <button
                className="icon-btn"
                onClick={() => setShowQrModal(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="qr-portal-box" style={{ background: 'transparent', border: 'none', padding: 0 }}>
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt="Food on Wheels Mobile Portal QR Code"
                  style={{ width: 290, height: 'auto', borderRadius: 16, boxShadow: '0 12px 30px rgba(0,0,0,0.2)' }}
                />
              )}
            </div>

            <label className="field">
              <span>Portal URL (edit host/IP if scanning from another phone on Wi-Fi)</span>
              <input
                className="input input-sm"
                value={portalUrl}
                onChange={(e) => setPortalUrl(e.target.value)}
              />
            </label>

            <div className="modal-actions">
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  navigator.clipboard?.writeText(portalUrl);
                  onShowToast('Portal URL copied!');
                }}
              >
                <Copy size={14} /> Copy Link
              </button>
              <a
                href={portalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
              >
                <ExternalLink size={14} /> Open Direct Link
              </a>
              {qrDataUrl && (
                <a
                  href={qrDataUrl}
                  download="food-on-wheels-mobile-portal-qr.png"
                  className="btn btn-primary btn-sm"
                >
                  <Download size={14} /> Download QR PNG
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
