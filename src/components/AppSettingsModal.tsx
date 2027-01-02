import React, { useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  Check,
  CreditCard,
  Database,
  Download,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Mail,
  MapPin,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Settings,
  Shield,
  ShieldCheck,
  Sliders,
  Store,
  Trash2,
  Truck,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import { DesignerQrCode } from './DesignerQrCode';
import { generateColorfulUpiPosterPng } from '../utils/upiPosterPng';
import { apiFetch } from '../utils/api';
import type { AppSettings, Role, StaffUser, UserLoginLog, WastageLog } from '../types';
import { formatCurrency, formatDate } from '../utils/inventory';
import {
  clearLocalErrorLogs,
  getLocalErrorLogs,
  type ClientErrorLog,
} from '../utils/errorLogger';

interface AppSettingsScreenProps {
  onShowToast: (msg: string) => void;
}

const WASTAGE_REASONS: WastageLog['reason'][] = [
  'Damaged',
  'Expired',
  'Freezer Thaw',
  'Spillage',
  'Quality Reject',
];

type SettingsSection =
  | 'payment'
  | 'store'
  | 'advertisement'
  | 'owner'
  | 'counters'
  | 'vendors'
  | 'wastage'
  | 'pos'
  | 'salesType'
  | 'printer'
  | 'integrations'
  | 'loginLogs'
  | 'errorLogs'
  | 'backup';

function formatDeviceLabel(userAgent?: string): { deviceId: string; summary: string } {
  const raw = userAgent || '';
  const idMatch = raw.match(/^\[(DEV-[A-Z0-9]+)\]\s*/);
  const deviceId = idMatch ? idMatch[1] : '';
  const ua = idMatch ? raw.slice(idMatch[0].length) : raw;

  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
      ? 'iPhone / iPad'
      : /Windows/i.test(ua)
        ? 'Windows PC'
        : /Mac OS X|Macintosh/i.test(ua)
          ? 'Mac'
          : /Linux/i.test(ua)
            ? 'Linux'
            : 'Unknown Device';

  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua) && !/Edg\//i.test(ua)
      ? 'Chrome'
      : /Safari\//i.test(ua) && !/Chrome\//i.test(ua)
        ? 'Safari'
        : /Firefox\//i.test(ua)
          ? 'Firefox'
          : 'Browser';

  return { deviceId, summary: `${os} • ${browser}` };
}

export const AppSettingsScreen: React.FC<AppSettingsScreenProps> = ({
  onShowToast,
}) => {
  const {
    role,
    loggedInDisplayName,
    allowedCounterIds,
    appSettings,
    updateAppSettings,
    staffUsers,
    updateStaffUsers,
    locations,
    vendors,
    ingredients,
    batches,
    wastageLogs,
    logWastage,
    addCounterLocation,
    updateCounterLocation,
    deleteCounterLocation,
    addVendor,
    exportBackupJson,
    importBackupJson,
  } = usePos();

  const [loginLogs, setLoginLogs] = useState<UserLoginLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [errorLogs, setErrorLogs] = useState<(ClientErrorLog & { ipAddress?: string })[]>([]);
  const [errorLogsLoading, setErrorLogsLoading] = useState(false);
  const [serverBackups, setServerBackups] = useState<
    { filename: string; sizeBytes: number; createdAt: string }[]
  >([]);
  const [backupsLoading, setBackupsLoading] = useState(false);
  const [showWastageModal, setShowWastageModal] = useState(false);
  const [wstIngId, setWstIngId] = useState(ingredients[0]?.id || '');
  const [wstBatchId, setWstBatchId] = useState('');
  const [wstQty, setWstQty] = useState('1');
  const [wstReason, setWstReason] = useState<WastageLog['reason']>('Damaged');
  const [wstNote, setWstNote] = useState('');
  const [editableUsers, setEditableUsers] = useState<StaffUser[]>(() => [
    ...(staffUsers || []),
  ]);
  const [usersDirty, setUsersDirty] = useState(false);
  const [editingUserIdx, setEditingUserIdx] = useState<number | null>(null);
  const [showPasswords, setShowPasswords] = useState<Record<number, boolean>>({});
  const [newCounterName, setNewCounterName] = useState('');
  const [newCounterAddress, setNewCounterAddress] = useState('');
  const [newCounterGeotag, setNewCounterGeotag] = useState('');
  const [selectedCounterId, setSelectedCounterId] = useState<string | null>(null);
  const [editingCounterId, setEditingCounterId] = useState<string | null>(null);
  const [editCounterName, setEditCounterName] = useState('');
  const [editCounterAddress, setEditCounterAddress] = useState('');
  const [editCounterGeotag, setEditCounterGeotag] = useState('');
  const [newVendorName, setNewVendorName] = useState('');
  const [newVendorPhone, setNewVendorPhone] = useState('');
  const [newVendorCat, setNewVendorCat] = useState('Frozen');
  const [section, setSection] = useState<SettingsSection>('payment');
  const [form, setForm] = useState<AppSettings>({ ...appSettings });
  const [dirty, setDirty] = useState(false);
  const [downloadingQr, setDownloadingQr] = useState(false);

  useEffect(() => {
    if (!dirty) {
      setForm({
        ...appSettings,
        gstin: appSettings.gstin || '',
      });
    }
  }, [appSettings, dirty]);

  useEffect(() => {
    if (!usersDirty && Array.isArray(staffUsers)) {
      setEditableUsers([...staffUsers]);
    }
  }, [staffUsers, usersDirty]);

  const updateField = <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K]
  ) => {
    setDirty(true);
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const upiUri = `upi://pay?pa=${encodeURIComponent(
    form.upiId.trim() || 'foodonwheels@okicici'
  )}&pn=${encodeURIComponent(form.payeeName.trim() || 'Food on Wheels')}&cu=INR`;

  const handleDownloadUpiPoster = async () => {
    setDownloadingQr(true);
    try {
      const dataUrl = await generateColorfulUpiPosterPng({
        upiUri,
        upiId: form.upiId.trim() || 'foodonwheels@okicici',
        cartName: form.cartName.trim() || 'Food on Wheels',
        payeeName: form.payeeName.trim() || form.cartName.trim() || 'Food on Wheels',
      });
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = 'food-on-wheels-upi-qr-poster.png';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      onShowToast('Could not generate UPI QR poster PNG.');
    } finally {
      setDownloadingQr(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const res = updateAppSettings({
      ...form,
      upiId: form.upiId.trim(),
      payeeName: form.payeeName.trim(),
      cartName: form.cartName.trim(),
      address: form.address.trim(),
      gstin: form.gstin.trim(),
      fssai: form.fssai.trim(),
      customerDisplayBanner: form.customerDisplayBanner || undefined,
    });
    if (!res.ok) {
      // Revert protected fields back to saved values
      setForm((prev) => ({
        ...prev,
        upiId: appSettings.upiId,
        payeeName: appSettings.payeeName,
        cartName: appSettings.cartName,
        address: appSettings.address,
        gstin: appSettings.gstin,
        fssai: appSettings.fssai,
      }));
      setDirty(false);
      onShowToast('You are not authorised, approach Admin please.');
      return;
    }
    try {
      const ch = new BroadcastChannel('fow_customer_display');
      ch.postMessage({
        type: 'banner_update',
        bannerUrl: form.customerDisplayBanner || '',
      });
      ch.close();
    } catch {
      // ignore
    }
    setDirty(false);
    onShowToast(`Saved settings (UPI: ${form.upiId})`);
  };

  const handleBannerUpload = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const fileArr = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (fileArr.length === 0) {
      onShowToast('Please select image files (JPG, PNG, or WebP).');
      return;
    }

    const existingList =
      Array.isArray(form.customerDisplayBanners) && form.customerDisplayBanners.length > 0
        ? form.customerDisplayBanners
        : form.customerDisplayBanner === 'none'
          ? []
          : [form.customerDisplayBanner || '/inaugural-offer.jpg'];

    Promise.all(
      fileArr.map(
        (file) =>
          new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
              const img = new Image();
              img.onload = () => {
                const maxSide = 1200;
                const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
                const w = Math.max(1, Math.round(img.width * scale));
                const h = Math.max(1, Math.round(img.height * scale));
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                  ctx.drawImage(img, 0, 0, w, h);
                  resolve(canvas.toDataURL('image/jpeg', 0.86));
                } else {
                  resolve('');
                }
              };
              img.onerror = () => resolve('');
              img.src = String(reader.result || '');
            };
            reader.onerror = () => resolve('');
            reader.readAsDataURL(file);
          })
      )
    ).then((urls) => {
      const valid = urls.filter(Boolean);
      if (valid.length === 0) return;
      const merged = [...existingList, ...valid];
      const nextSettings: AppSettings = {
        ...appSettings,
        ...form,
        customerDisplayBanners: merged,
        customerDisplayBanner: merged[0],
      };
      setForm(nextSettings);
      updateAppSettings(nextSettings);
      setDirty(false);
      try {
        const ch = new BroadcastChannel('fow_customer_display');
        ch.postMessage({ type: 'banner_update', bannerUrl: merged[0] });
        ch.close();
      } catch {
        // ignore
      }
      onShowToast(
        `Saved ${valid.length} offer photo(s) (${merged.length} total) to Second Screen.`
      );
    });
  };

  const navItems: {
    id: SettingsSection;
    label: string;
    desc: string;
    icon: React.ReactNode;
    iconBg: string;
    iconColor: string;
  }[] = [
    {
      id: 'payment',
      label: 'Payment Details & UPI',
      desc: 'UPI ID, Payee Name & QR',
      icon: <CreditCard size={16} />,
      iconBg: '#dbeafe',
      iconColor: '#1d4ed8',
    },
    {
      id: 'store',
      label: 'Store, GST & FSSAI',
      desc: 'Cart name, address & tax IDs',
      icon: <Store size={16} />,
      iconBg: '#dcfce7',
      iconColor: '#15803d',
    },
    {
      id: 'advertisement',
      label: 'Advertisement',
      desc: '2nd screen offer banner',
      icon: <Upload size={16} />,
      iconBg: '#fef3c7',
      iconColor: '#b45309',
    },
    {
      id: 'owner',
      label: 'Owner & 08:00 AM Report',
      desc: 'Owner email & daily auto-PDF',
      icon: <Mail size={16} />,
      iconBg: '#fae8ff',
      iconColor: '#a21caf',
    },
    {
      id: 'counters',
      label: 'Counters, Users & Roles',
      desc: 'Counters, Managers, Staff & Shifts',
      icon: <ShieldCheck size={16} />,
      iconBg: '#e0e7ff',
      iconColor: '#4338ca',
    },
    {
      id: 'vendors',
      label: 'Vendors',
      desc: 'Listed suppliers & categories',
      icon: <Truck size={16} />,
      iconBg: '#ccfbf1',
      iconColor: '#0f766e',
    },
    {
      id: 'wastage',
      label: 'Wastage & Damage',
      desc: 'Log & audit stock wastage',
      icon: <Trash2 size={16} />,
      iconBg: '#fee2e2',
      iconColor: '#b91c1c',
    },
    {
      id: 'pos',
      label: 'POS & Discount Rules',
      desc: 'Counter limits & approvals',
      icon: <Sliders size={16} />,
      iconBg: '#ffedd5',
      iconColor: '#c2410c',
    },
    {
      id: 'printer',
      label: 'Thermal Printer',
      desc: '80mm ESC/POS layout',
      icon: <Printer size={16} />,
      iconBg: '#f1f5f9',
      iconColor: '#334155',
    },
    {
      id: 'integrations',
      label: 'Online & WhatsApp',
      desc: 'Website, Swiggy, Zomato',
      icon: <Globe size={16} />,
      iconBg: '#e0f2fe',
      iconColor: '#0369a1',
    },
      ...(role === 'Admin'
        ? [
            {
              id: 'salesType' as SettingsSection,
              label: 'Sales Type',
              desc: 'Direct Menu Items vs Recipe BOM',
              icon: <Sliders size={16} />,
              iconBg: '#fef3c7',
              iconColor: '#b45309',
            },
          {
            id: 'loginLogs' as SettingsSection,
            label: 'User Login & IP Logs',
            desc: 'IP address, login from & to',
            icon: <Activity size={16} />,
            iconBg: '#ede9fe',
            iconColor: '#6d28d9',
          },
          {
            id: 'errorLogs' as SettingsSection,
            label: 'System Error Logs',
            desc: 'Runtime & crash diagnostics',
            icon: <Shield size={16} />,
            iconBg: '#fee2e2',
            iconColor: '#dc2626',
          },
          {
            id: 'backup' as SettingsSection,
            label: 'Data Backup & Auto-Backup',
            desc: 'Export, import & 1-hr auto backup',
            icon: <Database size={16} />,
            iconBg: '#d1fae5',
            iconColor: '#047857',
          },
        ]
      : []),
  ];

  const fetchLoginLogs = async () => {
    setLogsLoading(true);
    try {
      const r = await apiFetch('/api/login-logs');
      if (r.ok) {
        const d = await r.json();
        setLoginLogs(d.logs || []);
      }
    } catch {
      // ignore
    } finally {
      setLogsLoading(false);
    }
  };

  const fetchBackups = async () => {
    setBackupsLoading(true);
    try {
      const r = await apiFetch('/api/backups');
      if (r.ok) {
        const d = await r.json();
        setServerBackups(d.backups || []);
      }
    } catch {
      // ignore
    } finally {
      setBackupsLoading(false);
    }
  };

  const fetchErrorLogs = async () => {
    setErrorLogsLoading(true);
    try {
      const local = getLocalErrorLogs();
      const r = await apiFetch('/api/client-errors');
      if (r.ok) {
        const d = await r.json();
        const serverLogs = Array.isArray(d.logs) ? d.logs : [];
        const seen = new Set(serverLogs.map((l: ClientErrorLog) => l.id));
        setErrorLogs([...serverLogs, ...local.filter((l) => !seen.has(l.id))]);
      } else {
        setErrorLogs(local);
      }
    } catch {
      setErrorLogs(getLocalErrorLogs());
    } finally {
      setErrorLogsLoading(false);
    }
  };

  useEffect(() => {
    if (section === 'loginLogs' && role === 'Admin') {
      fetchLoginLogs();
    } else if (section === 'errorLogs' && role === 'Admin') {
      fetchErrorLogs();
    } else if (section === 'backup' && role === 'Admin') {
      fetchBackups();
    }
  }, [section, role]);

  return (
    <div className="settings-layout">
      {/* Left Sidebar: App Manager */}
      <aside className="settings-sidebar card">
        <div className="settings-sidebar-head">
          <div className="settings-sidebar-head-icon">
            <Settings size={18} />
          </div>
          <div>
            <h3>App Manager</h3>
            <span className="muted">Food on Wheels Settings</span>
          </div>
        </div>

        <div className="settings-nav-list">
          {navItems.map((item) => {
            const isActive = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`settings-nav-item ${isActive ? 'active' : ''}`}
                onClick={() => setSection(item.id)}
              >
                <span
                  className="settings-nav-icon"
                  style={{
                    background: isActive ? item.iconColor : item.iconBg,
                    color: isActive ? '#ffffff' : item.iconColor,
                  }}
                >
                  {item.icon}
                </span>
                <div>
                  <div className="settings-nav-title">{item.label}</div>
                  <div className="settings-nav-desc">{item.desc}</div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Right Main Content */}
      <section className="settings-main">
        <form onSubmit={handleSave} className="stack-md">
          {section === 'payment' && (
            <div className="grid-2-uneven">
              <div className="card pad-md stack-md">
                <div>
                  <h3 style={{ margin: 0 }}>Payment Details &amp; UPI Setup</h3>
                  <p className="muted" style={{ margin: '4px 0 0' }}>
                    Used for Counter Dynamic UPI QR, PhonePe/GPay Customer Portal links, and settlements.
                  </p>
                  {role !== 'Admin' && (
                    <div className="pill pill-amber" style={{ marginTop: 8, display: 'inline-flex' }}>
                      Admin Only: Only Admin can modify Payment &amp; UPI details.
                    </div>
                  )}
                </div>

                <label className="field">
                  <span>Merchant UPI ID (VPA) *</span>
                  <input
                    className="input"
                    value={form.upiId}
                    onChange={(e) => updateField('upiId', e.target.value)}
                    placeholder="e.g. yourname@okicici or 9876543210@ybl"
                    required
                  />
                </label>

                <label className="field">
                  <span>Payee / Business Name *</span>
                  <input
                    className="input"
                    value={form.payeeName}
                    onChange={(e) => updateField('payeeName', e.target.value)}
                    placeholder="e.g. Food on Wheels"
                    required
                  />
                </label>

                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    background: '#f8fafc',
                    border: '1px solid var(--border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>
                      Customer Mobile Portal — Online UPI Payment (PhonePe / GPay)
                    </div>
                    <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                      {form.enablePortalOnlineUpi
                        ? 'Visible on Mobile Portal: customers can tap PhonePe / GPay / UPI or Pay at Counter.'
                        : 'Hidden on Mobile Portal (Recommended): orders go straight to POS and payment is taken at the Counter.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${form.enablePortalOnlineUpi ? 'btn-success' : 'btn-secondary'}`}
                    style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                    disabled={role !== 'Admin'}
                    onClick={() =>
                      updateField('enablePortalOnlineUpi', !form.enablePortalOnlineUpi)
                    }
                  >
                    {form.enablePortalOnlineUpi ? 'ON (Visible)' : 'OFF (Hidden)'}
                  </button>
                </div>

                <div className="info-banner">
                  <strong>Supported Apps:</strong> PhonePe, Google Pay (GPay),
                  Paytm, BHIM UPI. Customers scanning your QR or tapping Pay on
                  the Mobile Portal will pay directly to{' '}
                  <strong>{form.upiId || 'your UPI ID'}</strong>.
                </div>
              </div>

              <div className="card pad-md qr-portal-box" style={{ justifyContent: 'center' }}>
                <h3 style={{ margin: 0 }}>Merchant UPI QR Code</h3>
                <div className="muted">Scan to pay {form.payeeName}</div>
                <div
                  style={{
                    padding: 8,
                    background: 'linear-gradient(135deg, #10b981 0%, #2563eb 50%, #dc2626 100%)',
                    borderRadius: 18,
                    boxShadow: '0 10px 24px rgba(16, 185, 129, 0.22)',
                  }}
                >
                  <DesignerQrCode
                    value={upiUri}
                    variant="payment"
                    alt="Merchant UPI Payment QR"
                    sizeStyle={{ width: 210, height: 210 }}
                  />
                </div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{form.upiId}</div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={downloadingQr}
                  onClick={handleDownloadUpiPoster}
                >
                  <Download size={14} />{' '}
                  {downloadingQr ? 'Generating Poster...' : 'Download UPI QR PNG'}
                </button>
              </div>
            </div>
          )}

          {section === 'store' && (
            <div className="card pad-md stack-md">
              <div>
                <h3 style={{ margin: 0 }}>Store, GST &amp; FSSAI Details</h3>
                <p className="muted" style={{ margin: '4px 0 0' }}>
                  Printed on every 80mm thermal receipt and shown on the Customer Portal.
                </p>
                {role !== 'Admin' && (
                  <div className="pill pill-amber" style={{ marginTop: 8, display: 'inline-flex' }}>
                    Admin Only: Only Admin can modify Store, GSTIN &amp; FSSAI details.
                  </div>
                )}
              </div>
              <div className="grid-2">
                <label className="field">
                  <span>Cart / Store Name</span>
                  <input
                    className="input"
                    value={form.cartName}
                    onChange={(e) => updateField('cartName', e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Store Address</span>
                  <input
                    className="input"
                    value={form.address}
                    onChange={(e) => updateField('address', e.target.value)}
                  />
                </label>
              </div>
              <div className="grid-2">
                <label className="field">
                  <span>GSTIN</span>
                  <input
                    className="input"
                    value={form.gstin}
                    onChange={(e) => updateField('gstin', e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>FSSAI License No</span>
                  <input
                    className="input"
                    value={form.fssai}
                    onChange={(e) => updateField('fssai', e.target.value)}
                  />
                </label>
              </div>
            </div>
          )}

          {section === 'advertisement' && (() => {
            const banners =
              Array.isArray(form.customerDisplayBanners) && form.customerDisplayBanners.length > 0
                ? form.customerDisplayBanners
                : form.customerDisplayBanner === 'none'
                  ? []
                  : [form.customerDisplayBanner || '/inaugural-offer.jpg'];
            const intervalSec = form.customerDisplayBannerIntervalSec || 4;
            const isHidden = banners.length === 0;

            return (
              <div className="card pad-md stack-md">
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 14,
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <div>
                    <h3 style={{ margin: 0 }}>
                      Advertisement — Second Screen Offer Carousel
                    </h3>
                    <p className="muted" style={{ margin: '4px 0 0', fontSize: 12.5 }}>
                      Upload 1 or multiple offer photos. When multiple photos are added, the Customer Display automatically scrolls through them on a timer.
                    </p>
                  </div>

                  <div className="row-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
                    <label className="btn btn-primary btn-sm" style={{ cursor: 'pointer' }}>
                      <Upload size={14} /> Add Offer Photo(s)
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          handleBannerUpload(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {!isHidden && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          const nextSettings: AppSettings = {
                            ...appSettings,
                            ...form,
                            customerDisplayBanner: 'none',
                            customerDisplayBanners: [],
                          };
                          setForm(nextSettings);
                          updateAppSettings(nextSettings);
                          setDirty(false);
                          onShowToast('All banners removed & saved (Full Menu View).');
                        }}
                      >
                        Remove All (Full View)
                      </button>
                    )}
                    {(banners.length > 0 || form.customerDisplayBanner === 'none') && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          const nextSettings: AppSettings = {
                            ...appSettings,
                            ...form,
                            customerDisplayBanner: '',
                            customerDisplayBanners: [],
                          };
                          setForm(nextSettings);
                          updateAppSettings(nextSettings);
                          setDirty(false);
                          onShowToast('Restored & saved default offer photo.');
                        }}
                      >
                        Use Default Offer
                      </button>
                    )}
                  </div>
                </div>

                {/* Slide Timing Control */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 10,
                    padding: '10px 14px',
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    borderRadius: 10,
                  }}
                >
                  <div>
                    <strong style={{ fontSize: 13 }}>Auto-Scroll Slide Timing</strong>
                    <div className="muted" style={{ fontSize: 11.5 }}>
                      How long each offer photo stays on screen before scrolling to the next
                    </div>
                  </div>
                  <div className="category-pills" style={{ margin: 0 }}>
                    {[2, 3, 4, 5, 8, 10].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        className={`cat-pill ${intervalSec === sec ? 'active' : ''}`}
                        onClick={() => {
                          const nextSettings: AppSettings = {
                            ...appSettings,
                            ...form,
                            customerDisplayBannerIntervalSec: sec,
                          };
                          setForm(nextSettings);
                          updateAppSettings(nextSettings);
                          setDirty(false);
                          onShowToast(`Saved slide timing: ${sec}s`);
                        }}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>

                {/* Uploaded Carousel Slides */}
                {isHidden ? (
                  <div
                    className="muted"
                    style={{
                      padding: 24,
                      textAlign: 'center',
                      border: '1.5px dashed #cbd5e1',
                      borderRadius: 12,
                      background: '#f8fafc',
                    }}
                  >
                    <strong>No Banner Active</strong> — Second Screen is showing Full Menu View.
                  </div>
                ) : (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                      gap: 16,
                    }}
                  >
                    {banners.map((src, idx) => (
                      <div
                        key={`${idx}-${src.slice(0, 24)}`}
                        style={{
                          position: 'relative',
                          borderRadius: 12,
                          border: '2px solid #f59e0b',
                          background: '#0f172a',
                          overflow: 'hidden',
                          aspectRatio: '1 / 1',
                        }}
                      >
                        <img
                          src={src}
                          alt={`Slide ${idx + 1}`}
                          style={{
                            width: '100%',
                            height: '100%',
                            objectFit: 'contain',
                            display: 'block',
                          }}
                        />
                        <span
                          style={{
                            position: 'absolute',
                            top: 8,
                            left: 8,
                            background: 'rgba(15, 23, 42, 0.85)',
                            color: '#fbbf24',
                            fontSize: 11,
                            fontWeight: 800,
                            padding: '2px 8px',
                            borderRadius: 999,
                          }}
                        >
                          Slide #{idx + 1}
                        </span>
                        <button
                          type="button"
                          title="Remove slide"
                          onClick={() => {
                            const next = banners.filter((_, i) => i !== idx);
                            const nextSettings: AppSettings = {
                              ...appSettings,
                              ...form,
                              customerDisplayBanners: next,
                              customerDisplayBanner: next.length > 0 ? next[0] : 'none',
                            };
                            setForm(nextSettings);
                            updateAppSettings(nextSettings);
                            setDirty(false);
                            onShowToast(
                              next.length > 0
                                ? `Slide removed & saved (${next.length} remaining).`
                                : 'All slides removed & saved (Full Menu View).'
                            );
                          }}
                          style={{
                            position: 'absolute',
                            top: 8,
                            right: 8,
                            width: 26,
                            height: 26,
                            borderRadius: '50%',
                            border: 'none',
                            background: '#dc2626',
                            color: '#fff',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                          }}
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {section === 'salesType' && role === 'Admin' && (
            <div className="card pad-md stack-md">
              <div>
                <h3 style={{ margin: 0 }}>Sales Type &amp; Inventory Mode</h3>
                <p className="muted" style={{ margin: '4px 0 0' }}>
                  Activate one mode below—activating one automatically sets the other Inactive. Your saved chef recipes are never deleted.
                </p>
              </div>

              {(() => {
                const currentMode = appSettings.inventoryMode || 'recipe';
                const isDirect = currentMode === 'direct_menu';
                const selectMode = (nextMode: 'recipe' | 'direct_menu') => {
                  if (currentMode === nextMode) return;
                  updateAppSettings({ ...appSettings, inventoryMode: nextMode });
                  updateField('inventoryMode', nextMode);
                  onShowToast(
                    nextMode === 'direct_menu'
                      ? 'Direct Menu Items ACTIVE — Raw Ingredients Inactive'
                      : 'Recipe / Ingredient BOM ACTIVE — Direct Menu Mode Inactive'
                  );
                };

                return (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                      gap: 14,
                    }}
                  >
                    {/* Card 1: Recipe / Ingredient BOM */}
                    <button
                      type="button"
                      onClick={() => selectMode('recipe')}
                      style={{
                        textAlign: 'left',
                        padding: 18,
                        borderRadius: 14,
                        cursor: 'pointer',
                        border: !isDirect ? '2px solid #2563eb' : '1.5px solid #e2e8f0',
                        background: !isDirect
                          ? 'linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%)'
                          : '#f8fafc',
                        boxShadow: !isDirect
                          ? '0 10px 24px -10px rgba(37, 99, 235, 0.35)'
                          : 'none',
                        transition: 'all 0.18s ease',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        gap: 12,
                      }}
                    >
                      <div>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            marginBottom: 8,
                          }}
                        >
                          <strong style={{ fontSize: 15.5, color: '#0f172a' }}>
                            Recipe / Ingredient BOM
                          </strong>
                          <span
                            className={`pill ${!isDirect ? 'pill-green' : 'pill-slate'}`}
                            style={{ fontWeight: 800, fontSize: 11 }}
                          >
                            {!isDirect ? (
                              <>
                                <Check size={11} className="inline-icon" /> ACTIVE
                              </>
                            ) : (
                              'INACTIVE'
                            )}
                          </span>
                        </div>
                        <p className="muted" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.45 }}>
                          Tracks raw ingredients (buns, patties, sauces, packaging) using each dish’s recipe BOM with FEFO batch &amp; expiry deduction.
                        </p>
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: !isDirect ? '#1d4ed8' : '#64748b',
                        }}
                      >
                        {!isDirect ? 'Currently Active Mode' : 'Click to Activate Recipe BOM'}
                      </div>
                    </button>

                    {/* Card 2: Direct Menu Items */}
                    <button
                      type="button"
                      onClick={() => selectMode('direct_menu')}
                      style={{
                        textAlign: 'left',
                        padding: 18,
                        borderRadius: 14,
                        cursor: 'pointer',
                        border: isDirect ? '2px solid #059669' : '1.5px solid #e2e8f0',
                        background: isDirect
                          ? 'linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%)'
                          : '#f8fafc',
                        boxShadow: isDirect
                          ? '0 10px 24px -10px rgba(5, 150, 105, 0.35)'
                          : 'none',
                        transition: 'all 0.18s ease',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        gap: 12,
                      }}
                    >
                      <div>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            marginBottom: 8,
                          }}
                        >
                          <strong style={{ fontSize: 15.5, color: '#0f172a' }}>
                            Direct Menu Items
                          </strong>
                          <span
                            className={`pill ${isDirect ? 'pill-green' : 'pill-slate'}`}
                            style={{ fontWeight: 800, fontSize: 11 }}
                          >
                            {isDirect ? (
                              <>
                                <Check size={11} className="inline-icon" /> ACTIVE
                              </>
                            ) : (
                              'INACTIVE'
                            )}
                          </span>
                        </div>
                        <p className="muted" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.45 }}>
                          Tracks stock, demand, billing, and Day-End directly on Active Menu Items in <strong>pcs</strong>. Raw ingredients are safely paused.
                        </p>
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: isDirect ? '#047857' : '#64748b',
                        }}
                      >
                        {isDirect ? 'Currently Active Mode' : 'Click to Activate Direct Menu Mode'}
                      </div>
                    </button>
                  </div>
                );
              })()}
            </div>
          )}

          {section === 'owner' && (
            <div className="card pad-md stack-md">
              <div>
                <h3 style={{ margin: 0 }}>Owner Details &amp; 08:00 AM Daily Summary</h3>
                <p className="muted" style={{ margin: '4px 0 0' }}>
                  Every morning at 08:00 hrs, the previous day&apos;s Total Summary (Sales, Expenses, Profit, Stock Balance &amp; GST) is emailed here.
                </p>
              </div>
              <div className="grid-2">
                <label className="field">
                  <span>Owner Name</span>
                  <input
                    className="input"
                    value={form.ownerName || ''}
                    onChange={(e) => updateField('ownerName', e.target.value)}
                    placeholder="e.g. Owner Name"
                  />
                </label>
                <label className="field">
                  <span>Owner Email Address *</span>
                  <input
                    type="email"
                    className="input"
                    value={form.ownerEmail || ''}
                    onChange={(e) => updateField('ownerEmail', e.target.value)}
                    placeholder="owner@foodonwheels.in"
                  />
                </label>
              </div>
              <div className="grid-2">
                <label className="field">
                  <span>Auto-Send Time</span>
                  <input
                    type="time"
                    className="input"
                    value={form.autoReportTime || '08:00'}
                    onChange={(e) =>
                      updateField('autoReportTime', e.target.value)
                    }
                  />
                </label>
                <label className="row-actions" style={{ alignSelf: 'end', paddingBottom: 8 }}>
                  <input
                    type="checkbox"
                    checked={form.autoReportEnabled ?? true}
                    onChange={(e) =>
                      updateField('autoReportEnabled', e.target.checked)
                    }
                  />
                  <span>Automatically send Daily Summary at 08:00 hrs</span>
                </label>
              </div>
            </div>
          )}

          {section === 'counters' && (() => {
            const isAdmin = role === 'Admin';
            const counterLocations = locations.filter((l) => l.type === 'Counter');
            const scopedCounters =
              !isAdmin && allowedCounterIds
                ? counterLocations.filter((c) => allowedCounterIds.includes(c.id))
                : counterLocations;
            const activeCounter =
              scopedCounters.find((c) => c.id === selectedCounterId) ||
              scopedCounters[0] ||
              null;
            const defaultCounterId = activeCounter?.id || counterLocations[0]?.id || 'counter-a';

            const handleCaptureGps = (setter: (val: string) => void) => {
              if (!navigator.geolocation) {
                onShowToast('GPS geolocation is not supported in this browser.');
                return;
              }
              navigator.geolocation.getCurrentPosition(
                (pos) => {
                  const tag = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
                  setter(tag);
                  onShowToast(`Captured GPS Geotag: ${tag}`);
                },
                () => {
                  onShowToast('Could not capture GPS location. You can type coordinates manually.');
                },
                { enableHighAccuracy: true, timeout: 6000 }
              );
            };

            const addUserWithRole = (targetRole: Role, targetCounterId?: string) => {
              setUsersDirty(true);
              const cid = targetCounterId || defaultCounterId;
              if (targetRole === 'Counter') {
                setSelectedCounterId(cid);
              }
              setEditingUserIdx(editableUsers.length);
              setEditableUsers((prev) => [
                ...prev,
                {
                  userId:
                    targetRole === 'Manager'
                      ? `MGR_${prev.length + 1}`
                      : `CM_${prev.length + 1}`,
                  displayName:
                    targetRole === 'Manager'
                      ? `MANAGER ${prev.length + 1}`
                      : `COUNTER MANAGER ${prev.length + 1}`,
                  phone: '',
                  role: targetRole,
                  counterId: targetRole === 'Counter' ? cid : undefined,
                  assignedCounterIds:
                    targetRole === 'Manager' && counterLocations[0]
                      ? [counterLocations[0].id]
                      : undefined,
                  shiftName: targetRole === 'Counter' ? 'SHIFT 1 (MORNING)' : 'ALL SHIFTS',
                  managerId:
                    targetRole === 'Counter'
                      ? isAdmin
                        ? 'ADMIN'
                        : loggedInDisplayName
                      : 'ADMIN',
                  password: '',
                },
              ]);
            };

            const saveAllUsers = async () => {
              const cleaned = editableUsers
                .map((u) => ({
                  ...u,
                  userId: u.userId.trim().toUpperCase(),
                  displayName: (u.displayName.trim() || u.userId.trim()).toUpperCase(),
                  phone: u.phone ? u.phone.replace(/\D/g, '').slice(0, 12) : undefined,
                  counterId: u.role === 'Counter' ? u.counterId || defaultCounterId : undefined,
                  assignedCounterIds:
                    u.role === 'Manager' &&
                    Array.isArray(u.assignedCounterIds) &&
                    u.assignedCounterIds.length > 0
                      ? u.assignedCounterIds
                      : undefined,
                  shiftName: u.shiftName ? u.shiftName.trim().toUpperCase() : undefined,
                  managerId: u.managerId ? u.managerId.trim().toUpperCase() : undefined,
                }))
                .filter((u) => u.userId);
              if (cleaned.length === 0) {
                onShowToast('At least one valid user is required.');
                return;
              }
              for (const u of cleaned) {
                const typed = (u.password || '').trim();
                if (!isExistingStaff(u.userId) && !typed) {
                  onShowToast(`${u.userId}: a PIN is required for new users.`);
                  return;
                }
                if (typed && (!/^\d+$/.test(typed) || typed.length < 6)) {
                  onShowToast(`${u.userId}: PIN must be at least 6 digits.`);
                  return;
                }
              }
              const res = await updateStaffUsers(cleaned);
              if (!res.ok) {
                onShowToast(res.error || 'Could not save users.');
                return;
              }
              setUsersDirty(false);
              onShowToast(`Saved ${cleaned.length} user accounts.`);
            };

            const isExistingStaff = (userId: string) =>
              (staffUsers || []).some(
                (s) => s.userId.trim().toLowerCase() === userId.trim().toLowerCase()
              );

            const reportingOptions = Array.from(
              new Set([
                'ADMIN',
                ...editableUsers
                  .filter((x) => x.role === 'Manager' || x.role === 'Admin')
                  .map((x) => (x.displayName || x.userId).trim().toUpperCase())
                  .filter(Boolean),
                ...editableUsers
                  .map((x) => (x.managerId || '').trim().toUpperCase())
                  .filter(Boolean),
              ])
            );

            const selectedCounterStaff = activeCounter
              ? editableUsers
                  .map((u, idx) => ({ u, idx }))
                  .filter(
                    ({ u }) =>
                      u.role === 'Counter' && (u.counterId || 'counter-a') === activeCounter.id
                  )
              : [];

            const totalCounterManagers = editableUsers.filter((u) => u.role === 'Counter').length;
            const totalAdminsManagers = editableUsers.filter((u) => u.role !== 'Counter').length;
            const getShiftPillStyle = (shiftName?: string): React.CSSProperties => {
              const s = (shiftName || 'ALL SHIFTS').toUpperCase();
              if (s.includes('MORNING')) {
                return { background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a' };
              }
              if (s.includes('EVENING')) {
                return { background: '#ede9fe', color: '#6d28d9', border: '1px solid #ddd6fe' };
              }
              if (s.includes('NIGHT')) {
                return { background: '#e0e7ff', color: '#3730a3', border: '1px solid #c7d2fe' };
              }
              return { background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd' };
            };
            const getAvatarGradient = (seed: string) => {
              const gradients = [
                'linear-gradient(135deg, #2563eb, #4f46e5)',
                'linear-gradient(135deg, #059669, #0d9488)',
                'linear-gradient(135deg, #7c3aed, #c026d3)',
                'linear-gradient(135deg, #ea580c, #f59e0b)',
                'linear-gradient(135deg, #0284c7, #2563eb)',
              ];
              const code = (seed || 'U').charCodeAt(0) % gradients.length;
              return gradients[code];
            };

            return (
              <div className="stack-md">
                <datalist id="shift-presets">
                  <option value="SHIFT 1 (MORNING)" />
                  <option value="SHIFT 2 (EVENING)" />
                  <option value="SHIFT 3 (NIGHT)" />
                  <option value="ALL SHIFTS" />
                </datalist>

                {/* Top Colorful KPI Strip */}
                <div className="settings-kpi-grid">
                  <div className="settings-kpi-card kpi-blue">
                    <div>
                      <div className="settings-kpi-label">Active Counters</div>
                      <div className="settings-kpi-value">{scopedCounters.length}</div>
                      <div className="settings-kpi-sub">POS outlets &amp; geotags</div>
                    </div>
                    <div className="settings-kpi-icon">
                      <Building2 size={20} />
                    </div>
                  </div>
                  <div className="settings-kpi-card kpi-emerald">
                    <div>
                      <div className="settings-kpi-label">Counter Managers</div>
                      <div className="settings-kpi-value">{totalCounterManagers}</div>
                      <div className="settings-kpi-sub">Shift-assigned staff</div>
                    </div>
                    <div className="settings-kpi-icon">
                      <UserCheck size={20} />
                    </div>
                  </div>
                  <div className="settings-kpi-card kpi-violet">
                    <div>
                      <div className="settings-kpi-label">Managers &amp; Admins</div>
                      <div className="settings-kpi-value">{totalAdminsManagers}</div>
                      <div className="settings-kpi-sub">Console access accounts</div>
                    </div>
                    <div className="settings-kpi-icon">
                      <Shield size={20} />
                    </div>
                  </div>
                  <div className="settings-kpi-card kpi-amber">
                    <div>
                      <div className="settings-kpi-label">Selected Counter</div>
                      <div className="settings-kpi-value" style={{ fontSize: 16 }}>
                        {activeCounter ? activeCounter.name.toUpperCase() : 'NONE'}
                      </div>
                      <div className="settings-kpi-sub">
                        {selectedCounterStaff.length} assigned{' '}
                        {selectedCounterStaff.length === 1 ? 'manager' : 'managers'}
                      </div>
                    </div>
                    <div className="settings-kpi-icon">
                      <MapPin size={20} />
                    </div>
                  </div>
                </div>

                {/* 1. Counters List + Create Counter */}
                <div className="settings-section-card">
                  <div className="settings-section-banner banner-blue">
                    <div className="settings-section-title-wrap">
                      <div
                        className="settings-section-icon"
                        style={{ background: 'linear-gradient(135deg, #2563eb, #4f46e5)' }}
                      >
                        <Building2 size={18} />
                      </div>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 15.5, color: '#0f172a' }}>
                          Counters ({scopedCounters.length})
                        </h3>
                        <p className="muted" style={{ margin: '2px 0 0', fontSize: 12 }}>
                          Add Counters with Address &amp; Geotag. Click any Counter row to manage its Counter Managers &amp; Shifts.
                        </p>
                      </div>
                    </div>
                    <span
                      className="pill"
                      style={{
                        background: '#dbeafe',
                        color: '#1d4ed8',
                        border: '1px solid #bfdbfe',
                        fontWeight: 700,
                      }}
                    >
                      LIVE OUTLETS
                    </span>
                  </div>

                  <div className="settings-section-body">
                    {/* Compact Add Counter Row */}
                    <div
                      className="settings-add-bar"
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1.2fr 1.5fr 1.2fr auto auto',
                        gap: 8,
                        alignItems: 'center',
                      }}
                    >
                      <input
                        className="input input-sm"
                        style={{ textTransform: 'uppercase', background: '#ffffff' }}
                        placeholder="COUNTER NAME (E.G. MG ROAD)"
                        value={newCounterName}
                        onChange={(e) => setNewCounterName(e.target.value.toUpperCase())}
                      />
                      <input
                        className="input input-sm"
                        style={{ textTransform: 'uppercase', background: '#ffffff' }}
                        placeholder="ADDRESS (E.G. OPP. METRO GATE 2)"
                        value={newCounterAddress}
                        onChange={(e) => setNewCounterAddress(e.target.value.toUpperCase())}
                      />
                      <input
                        className="input input-sm"
                        style={{ background: '#ffffff' }}
                        placeholder="GEOTAG (LAT, LNG)"
                        value={newCounterGeotag}
                        onChange={(e) => setNewCounterGeotag(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{
                          background: '#ecfdf5',
                          color: '#047857',
                          borderColor: '#a7f3d0',
                          fontWeight: 600,
                        }}
                        onClick={() => handleCaptureGps(setNewCounterGeotag)}
                        title="Capture current GPS coordinates"
                      >
                        <MapPin size={14} /> GPS
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        style={{
                          background: 'linear-gradient(135deg, #2563eb, #4f46e5)',
                          border: 'none',
                          boxShadow: '0 4px 12px -2px rgba(37, 99, 235, 0.35)',
                        }}
                        onClick={() => {
                          if (!newCounterName.trim()) return;
                          const newId = addCounterLocation(
                            newCounterName,
                            newCounterAddress,
                            newCounterGeotag
                          );
                          if (newId) setSelectedCounterId(newId);
                          onShowToast(`Added counter ${newCounterName.toUpperCase()}`);
                          setNewCounterName('');
                          setNewCounterAddress('');
                          setNewCounterGeotag('');
                        }}
                      >
                        <Plus size={14} /> Add Counter
                      </button>
                    </div>

                    {/* Counters Table */}
                    <div style={{ overflowX: 'auto' }}>
                      <table className="data-table compact">
                        <thead>
                          <tr>
                            <th>Counter Name</th>
                            <th>Address</th>
                            <th>Geotag</th>
                            <th>Managers</th>
                            <th>Created By</th>
                            <th align="right">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {scopedCounters.map((c) => {
                            const isSelected = activeCounter?.id === c.id;
                            const isEditing = editingCounterId === c.id;
                            const mgrCount = editableUsers.filter(
                              (u) => u.role === 'Counter' && (u.counterId || 'counter-a') === c.id
                            ).length;

                            if (isEditing) {
                              return (
                                <tr key={c.id} style={{ background: '#eff6ff' }}>
                                  <td>
                                    <input
                                      className="input input-sm"
                                      style={{ textTransform: 'uppercase', minWidth: 150 }}
                                      value={editCounterName}
                                      onChange={(e) => setEditCounterName(e.target.value.toUpperCase())}
                                    />
                                  </td>
                                  <td>
                                    <input
                                      className="input input-sm"
                                      style={{ textTransform: 'uppercase', minWidth: 180 }}
                                      placeholder="ADDRESS"
                                      value={editCounterAddress}
                                      onChange={(e) => setEditCounterAddress(e.target.value.toUpperCase())}
                                    />
                                  </td>
                                  <td>
                                    <div className="row-actions" style={{ gap: 4 }}>
                                      <input
                                        className="input input-sm"
                                        style={{ minWidth: 145 }}
                                        placeholder="LAT, LNG"
                                        value={editCounterGeotag}
                                        onChange={(e) => setEditCounterGeotag(e.target.value)}
                                      />
                                      <button
                                        type="button"
                                        className="icon-btn"
                                        onClick={() => handleCaptureGps(setEditCounterGeotag)}
                                        title="Capture GPS"
                                      >
                                        <MapPin size={13} />
                                      </button>
                                    </div>
                                  </td>
                                  <td>
                                    <span className="pill pill-amber">{mgrCount} STAFF</span>
                                  </td>
                                  <td style={{ fontSize: 12 }}>{c.createdByManager || 'SYSTEM'}</td>
                                  <td align="right" style={{ whiteSpace: 'nowrap' }}>
                                    <div className="row-actions" style={{ justifyContent: 'flex-end', gap: 6 }}>
                                      <button
                                        type="button"
                                        className="btn btn-primary btn-sm"
                                        onClick={() => {
                                          if (!editCounterName.trim()) return;
                                          updateCounterLocation(
                                            c.id,
                                            editCounterName,
                                            editCounterAddress,
                                            editCounterGeotag
                                          );
                                          setEditingCounterId(null);
                                          onShowToast(`Updated ${editCounterName.toUpperCase()}`);
                                        }}
                                      >
                                        Save
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-sm"
                                        onClick={() => setEditingCounterId(null)}
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            }

                            return (
                              <tr
                                key={c.id}
                                onClick={() => setSelectedCounterId(c.id)}
                                style={{
                                  cursor: 'pointer',
                                  background: isSelected
                                    ? 'linear-gradient(90deg, #eff6ff 0%, #eef2ff 100%)'
                                    : undefined,
                                }}
                              >
                                <td>
                                  <div className="row-actions" style={{ gap: 9 }}>
                                    <span
                                      style={{
                                        width: 10,
                                        height: 10,
                                        borderRadius: '50%',
                                        background: isSelected ? '#2563eb' : '#cbd5e1',
                                        boxShadow: isSelected ? '0 0 0 4px rgba(37,99,235,0.18)' : 'none',
                                        display: 'inline-block',
                                        flexShrink: 0,
                                      }}
                                    />
                                    <div>
                                      <strong style={{ color: isSelected ? '#1e40af' : '#0f172a' }}>
                                        {c.name.toUpperCase()}
                                      </strong>
                                    </div>
                                  </div>
                                </td>
                                <td style={{ fontSize: 12.5, color: '#334155' }}>
                                  {c.address || <span className="muted">—</span>}
                                </td>
                                <td style={{ fontSize: 12 }} onClick={(e) => e.stopPropagation()}>
                                  {c.geotag ? (
                                    <a
                                      href={`https://maps.google.com/?q=${encodeURIComponent(c.geotag)}`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="geotag-pill"
                                    >
                                      <MapPin size={12} /> {c.geotag}
                                    </a>
                                  ) : (
                                    <span className="muted">—</span>
                                  )}
                                </td>
                                <td>
                                  <span
                                    className="pill"
                                    style={{
                                      whiteSpace: 'nowrap',
                                      background: '#fef3c7',
                                      color: '#b45309',
                                      border: '1px solid #fde68a',
                                      fontWeight: 700,
                                    }}
                                  >
                                    {mgrCount} {mgrCount === 1 ? 'MANAGER' : 'MANAGERS'}
                                  </span>
                                </td>
                                <td>
                                  <span
                                    className="pill"
                                    style={{
                                      background: '#f1f5f9',
                                      color: '#475569',
                                      border: '1px solid #e2e8f0',
                                      fontSize: 11,
                                      fontWeight: 600,
                                    }}
                                  >
                                    {c.createdByManager || 'SYSTEM'}
                                  </span>
                                </td>
                                <td
                                  align="right"
                                  style={{ whiteSpace: 'nowrap' }}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="row-actions" style={{ justifyContent: 'flex-end', gap: 6 }}>
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      style={{
                                        background: '#eef2ff',
                                        color: '#4338ca',
                                        borderColor: '#c7d2fe',
                                        fontWeight: 600,
                                      }}
                                      onClick={() => addUserWithRole('Counter', c.id)}
                                      title={`Add Counter Manager to ${c.name}`}
                                    >
                                      <Plus size={13} /> Add Manager
                                    </button>
                                    <button
                                      type="button"
                                      className="icon-btn"
                                      onClick={() => {
                                        setEditingCounterId(c.id);
                                        setEditCounterName(c.name.toUpperCase());
                                        setEditCounterAddress((c.address || '').toUpperCase());
                                        setEditCounterGeotag(c.geotag || '');
                                      }}
                                      title="Edit counter name, address & geotag"
                                    >
                                      <Pencil size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      className="icon-btn danger"
                                      onClick={() => {
                                        deleteCounterLocation(c.id);
                                        onShowToast(`Deleted counter ${c.name}`);
                                      }}
                                      title="Delete counter"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                {/* 2. Selected Counter -> Counter Managers & Shifts */}
                {activeCounter && (
                  <div className="settings-section-card">
                    <div className="settings-section-banner banner-teal">
                      <div className="settings-section-title-wrap">
                        <div
                          className="settings-section-icon"
                          style={{ background: 'linear-gradient(135deg, #059669, #0d9488)' }}
                        >
                          <Users size={18} />
                        </div>
                        <div>
                          <h3 style={{ margin: 0, fontSize: 15.5, color: '#0f172a' }}>
                            {activeCounter.name.toUpperCase()} — Counter Managers &amp; Shifts ({selectedCounterStaff.length})
                          </h3>
                          <p className="muted" style={{ margin: '2px 0 0', fontSize: 12 }}>
                            {activeCounter.address || 'No address set'}
                            {activeCounter.geotag ? ` • 📍 ${activeCounter.geotag}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="row-actions" style={{ gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          style={{
                            background: '#ecfdf5',
                            color: '#047857',
                            borderColor: '#a7f3d0',
                            fontWeight: 600,
                          }}
                          onClick={() => addUserWithRole('Counter', activeCounter.id)}
                        >
                          <Plus size={14} /> Add Counter Manager
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          style={{
                            background: usersDirty
                              ? 'linear-gradient(135deg, #ea580c, #f59e0b)'
                              : 'linear-gradient(135deg, #059669, #0d9488)',
                            border: 'none',
                            boxShadow: '0 4px 12px -2px rgba(5, 150, 105, 0.35)',
                          }}
                          onClick={saveAllUsers}
                        >
                          <Save size={14} /> {usersDirty ? 'Save Changes*' : 'Save Users & Passwords'}
                        </button>
                      </div>
                    </div>

                    <div className="settings-section-body">
                      {selectedCounterStaff.length === 0 ? (
                        <div className="empty-state" style={{ padding: 20 }}>
                          <p className="muted" style={{ margin: '0 0 8px' }}>
                            No Counter Managers assigned to <strong>{activeCounter.name.toUpperCase()}</strong> yet.
                          </p>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => addUserWithRole('Counter', activeCounter.id)}
                          >
                            <Plus size={14} /> Add Counter Manager to {activeCounter.name.toUpperCase()}
                          </button>
                        </div>
                      ) : (
                        <div style={{ overflowX: 'auto' }}>
                          <table className="data-table compact">
                            <thead>
                              <tr>
                                <th>User ID</th>
                                <th>Name</th>
                                <th>Mobile No.</th>
                                <th>Shift</th>
                                <th>Numeric PIN</th>
                                <th>Reports To</th>
                                <th align="right">Actions</th>
                              </tr>
                            </thead>
                            <tbody>
                              {selectedCounterStaff.map(({ u, idx }) => {
                                const isEditingRow = editingUserIdx === idx;
                                return (
                                  <tr key={idx} style={isEditingRow ? { background: '#ecfdf5' } : undefined}>
                                    <td>
                                      {isEditingRow ? (
                                        <input
                                          className="input input-sm"
                                          style={{ minWidth: 110, textTransform: 'uppercase', fontWeight: 600 }}
                                          value={u.userId.toUpperCase()}
                                          onChange={(e) => {
                                            setUsersDirty(true);
                                            const val = e.target.value.toUpperCase();
                                            setEditableUsers((prev) =>
                                              prev.map((x, i) => (i === idx ? { ...x, userId: val } : x))
                                            );
                                          }}
                                        />
                                      ) : (
                                        <div className="row-actions" style={{ gap: 8 }}>
                                          <span
                                            className="avatar-chip"
                                            style={{ background: getAvatarGradient(u.userId) }}
                                          >
                                            {u.userId.slice(0, 2).toUpperCase()}
                                          </span>
                                          <strong>{u.userId.toUpperCase()}</strong>
                                        </div>
                                      )}
                                    </td>
                                    <td>
                                      {isEditingRow ? (
                                        <input
                                          className="input input-sm"
                                          style={{ minWidth: 165, textTransform: 'uppercase' }}
                                          placeholder="FULL NAME"
                                          value={u.displayName.toUpperCase()}
                                          onChange={(e) => {
                                            setUsersDirty(true);
                                            const val = e.target.value.toUpperCase();
                                            setEditableUsers((prev) =>
                                              prev.map((x, i) => (i === idx ? { ...x, displayName: val } : x))
                                            );
                                          }}
                                        />
                                      ) : (
                                        <span style={{ fontWeight: 500, color: '#1e293b' }}>
                                          {u.displayName.toUpperCase()}
                                        </span>
                                      )}
                                    </td>
                                    <td>
                                      {isEditingRow ? (
                                        <input
                                          className="input input-sm"
                                          style={{ minWidth: 125 }}
                                          inputMode="numeric"
                                          placeholder="Mobile No."
                                          value={u.phone || ''}
                                          onChange={(e) => {
                                            setUsersDirty(true);
                                            const val = e.target.value.replace(/\D/g, '').slice(0, 12);
                                            setEditableUsers((prev) =>
                                              prev.map((x, i) => (i === idx ? { ...x, phone: val } : x))
                                            );
                                          }}
                                        />
                                      ) : (
                                        <span>{u.phone || <span className="muted">—</span>}</span>
                                      )}
                                    </td>
                                    <td>
                                      {isEditingRow ? (
                                        <input
                                          list="shift-presets"
                                          className="input input-sm"
                                          style={{ minWidth: 145, textTransform: 'uppercase' }}
                                          placeholder="ALL SHIFTS"
                                          value={(u.shiftName || '').toUpperCase()}
                                          onChange={(e) => {
                                            setUsersDirty(true);
                                            const val = e.target.value.toUpperCase();
                                            setEditableUsers((prev) =>
                                              prev.map((x, i) => (i === idx ? { ...x, shiftName: val } : x))
                                            );
                                          }}
                                        />
                                      ) : (
                                        <span
                                          className="pill"
                                          style={{
                                            whiteSpace: 'nowrap',
                                            fontWeight: 700,
                                            ...getShiftPillStyle(u.shiftName),
                                          }}
                                        >
                                          {(u.shiftName || 'ALL SHIFTS').toUpperCase()}
                                        </span>
                                      )}
                                    </td>
                                    <td>
                                      {isEditingRow ? (
                                        <div className="row-actions">
                                          <input
                                            type={showPasswords[idx] ? 'text' : 'password'}
                                            inputMode="numeric"
                                            pattern="[0-9]*"
                                            placeholder={isExistingStaff(u.userId) ? 'Unchanged' : 'PIN (6+ digits)'}
                                            className="input input-sm"
                                            style={{ width: 95 }}
                                            value={u.password ?? ''}
                                            onChange={(e) => {
                                              setUsersDirty(true);
                                              const val = e.target.value.replace(/\D/g, '');
                                              setEditableUsers((prev) =>
                                                prev.map((x, i) => (i === idx ? { ...x, password: val } : x))
                                              );
                                            }}
                                          />
                                          <button
                                            type="button"
                                            className="icon-btn"
                                            onClick={() =>
                                              setShowPasswords((prev) => ({ ...prev, [idx]: !prev[idx] }))
                                            }
                                            title={showPasswords[idx] ? 'Hide PIN' : 'Show PIN'}
                                          >
                                            {showPasswords[idx] ? <EyeOff size={13} /> : <Eye size={13} />}
                                          </button>
                                        </div>
                                      ) : (
                                        <div className="row-actions" style={{ gap: 6 }}>
                                          <span className="pin-pill">
                                            <KeyRound size={11} />
                                            {u.password
                                              ? showPasswords[idx]
                                                ? u.password
                                                : '•'.repeat(u.password.length)
                                              : '••••••'}
                                          </span>
                                          <button
                                            type="button"
                                            className="icon-btn"
                                            onClick={() =>
                                              setShowPasswords((prev) => ({ ...prev, [idx]: !prev[idx] }))
                                            }
                                            title={showPasswords[idx] ? 'Hide PIN' : 'Show PIN'}
                                          >
                                            {showPasswords[idx] ? <EyeOff size={13} /> : <Eye size={13} />}
                                          </button>
                                        </div>
                                      )}
                                    </td>
                                    <td style={{ whiteSpace: 'nowrap' }}>
                                      {isEditingRow ? (
                                        <select
                                          className="input input-sm"
                                          style={{ minWidth: 140 }}
                                          value={(u.managerId || 'ADMIN').toUpperCase()}
                                          onChange={(e) => {
                                            setUsersDirty(true);
                                            const val = e.target.value.toUpperCase();
                                            setEditableUsers((prev) =>
                                              prev.map((x, i) => (i === idx ? { ...x, managerId: val } : x))
                                            );
                                          }}
                                        >
                                          {reportingOptions.map((opt) => (
                                            <option key={opt} value={opt}>
                                              {opt}
                                            </option>
                                          ))}
                                        </select>
                                      ) : (
                                        <span
                                          className="pill"
                                          style={{
                                            background: '#f3e8ff',
                                            color: '#7e22ce',
                                            border: '1px solid #e9d5ff',
                                            fontWeight: 700,
                                          }}
                                        >
                                          {(u.managerId || 'ADMIN').toUpperCase()}
                                        </span>
                                      )}
                                    </td>
                                    <td align="right" style={{ whiteSpace: 'nowrap' }}>
                                      <div className="row-actions" style={{ justifyContent: 'flex-end', gap: 6 }}>
                                        {isEditingRow ? (
                                          <>
                                            <button
                                              type="button"
                                              className="btn btn-primary btn-sm"
                                              onClick={() => {
                                                saveAllUsers();
                                                setEditingUserIdx(null);
                                              }}
                                            >
                                              Save
                                            </button>
                                            <button
                                              type="button"
                                              className="btn btn-ghost btn-sm"
                                              onClick={() => {
                                                setEditableUsers([...(staffUsers || [])]);
                                                setUsersDirty(false);
                                                setEditingUserIdx(null);
                                              }}
                                            >
                                              Cancel
                                            </button>
                                          </>
                                        ) : (
                                          <button
                                            type="button"
                                            className="icon-btn"
                                            onClick={() => setEditingUserIdx(idx)}
                                            title="Edit Counter Manager"
                                          >
                                            <Pencil size={13} />
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          className="icon-btn danger"
                                          disabled={editableUsers.length <= 1}
                                          onClick={() => {
                                            setUsersDirty(true);
                                            if (editingUserIdx === idx) setEditingUserIdx(null);
                                            setEditableUsers((prev) => prev.filter((_, i) => i !== idx));
                                          }}
                                          title="Delete Counter Manager"
                                        >
                                          <Trash2 size={13} />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 3. Admin Console: Managers & Admin Accounts */}
                {isAdmin && (
                  <div className="settings-section-card">
                    <div className="settings-section-banner banner-violet">
                      <div className="settings-section-title-wrap">
                        <div
                          className="settings-section-icon"
                          style={{ background: 'linear-gradient(135deg, #7c3aed, #c026d3)' }}
                        >
                          <ShieldCheck size={18} />
                        </div>
                        <div>
                          <div className="row-actions" style={{ gap: 8 }}>
                            <h3 style={{ margin: 0, fontSize: 15.5, color: '#0f172a' }}>
                              Managers &amp; Admin Accounts
                            </h3>
                            <span
                              className="pill"
                              style={{
                                background: '#f3e8ff',
                                color: '#7c3aed',
                                border: '1px solid #ddd6fe',
                                fontSize: 10.5,
                                fontWeight: 700,
                              }}
                            >
                              ADMIN CONSOLE
                            </span>
                          </div>
                          <p className="muted" style={{ margin: '2px 0 0', fontSize: 12 }}>
                            Create Managers and assign specific Counter(s) to each Manager, or manage Admin logins.
                          </p>
                        </div>
                      </div>
                      <div className="row-actions" style={{ gap: 8, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          style={{
                            background: '#f5f3ff',
                            color: '#6d28d9',
                            borderColor: '#ddd6fe',
                            fontWeight: 600,
                          }}
                          onClick={() => addUserWithRole('Manager')}
                        >
                          <Plus size={14} /> Add Manager
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          style={{
                            background: usersDirty
                              ? 'linear-gradient(135deg, #ea580c, #f59e0b)'
                              : 'linear-gradient(135deg, #7c3aed, #4f46e5)',
                            border: 'none',
                            boxShadow: '0 4px 12px -2px rgba(124, 58, 237, 0.35)',
                          }}
                          onClick={saveAllUsers}
                        >
                          <Save size={14} /> {usersDirty ? 'Save Changes*' : 'Save Users & Passwords'}
                        </button>
                      </div>
                    </div>

                    <div className="settings-section-body">
                      <div style={{ overflowX: 'auto' }}>
                        <table className="data-table compact">
                          <thead>
                            <tr>
                              <th>User ID</th>
                              <th>Name</th>
                              <th>Mobile No.</th>
                              <th>Role</th>
                              <th>Assigned Counter(s)</th>
                              <th>Numeric PIN</th>
                              <th align="right">Remove</th>
                            </tr>
                          </thead>
                          <tbody>
                            {editableUsers.map((u, idx) => {
                              if (u.role === 'Counter') return null;
                              const isRoleAdmin = u.role === 'Admin';
                              return (
                                <tr
                                  key={idx}
                                  style={{
                                    background: isRoleAdmin ? 'rgba(245, 243, 255, 0.35)' : undefined,
                                  }}
                                >
                                  <td>
                                    <div className="row-actions" style={{ gap: 8 }}>
                                      <span
                                        className="avatar-chip"
                                        style={{
                                          background: isRoleAdmin
                                            ? 'linear-gradient(135deg, #7c3aed, #c026d3)'
                                            : 'linear-gradient(135deg, #2563eb, #0284c7)',
                                        }}
                                      >
                                        {u.userId.slice(0, 2).toUpperCase()}
                                      </span>
                                      <input
                                        className="input input-sm"
                                        style={{ minWidth: 95, textTransform: 'uppercase', fontWeight: 700 }}
                                        value={u.userId.toUpperCase()}
                                        onChange={(e) => {
                                          setUsersDirty(true);
                                          const val = e.target.value.toUpperCase();
                                          setEditableUsers((prev) =>
                                            prev.map((x, i) => (i === idx ? { ...x, userId: val } : x))
                                          );
                                        }}
                                      />
                                    </div>
                                  </td>
                                  <td>
                                    <input
                                      className="input input-sm"
                                      style={{ minWidth: 150, textTransform: 'uppercase' }}
                                      value={u.displayName.toUpperCase()}
                                      onChange={(e) => {
                                        setUsersDirty(true);
                                        const val = e.target.value.toUpperCase();
                                        setEditableUsers((prev) =>
                                          prev.map((x, i) => (i === idx ? { ...x, displayName: val } : x))
                                        );
                                      }}
                                    />
                                  </td>
                                  <td>
                                    <input
                                      className="input input-sm"
                                      style={{ minWidth: 120 }}
                                      inputMode="numeric"
                                      placeholder="Mobile No."
                                      value={u.phone || ''}
                                      onChange={(e) => {
                                        setUsersDirty(true);
                                        const val = e.target.value.replace(/\D/g, '').slice(0, 12);
                                        setEditableUsers((prev) =>
                                          prev.map((x, i) => (i === idx ? { ...x, phone: val } : x))
                                        );
                                      }}
                                    />
                                  </td>
                                  <td>
                                    <select
                                      className="input input-sm"
                                      style={{
                                        minWidth: 135,
                                        fontWeight: 700,
                                        background: isRoleAdmin ? '#f5f3ff' : '#eff6ff',
                                        color: isRoleAdmin ? '#6d28d9' : '#1d4ed8',
                                        borderColor: isRoleAdmin ? '#ddd6fe' : '#bfdbfe',
                                      }}
                                      value={u.role}
                                      onChange={(e) => {
                                        setUsersDirty(true);
                                        const nextRole = e.target.value as Role;
                                        setEditableUsers((prev) =>
                                          prev.map((x, i) =>
                                            i === idx
                                              ? {
                                                  ...x,
                                                  role: nextRole,
                                                  counterId: nextRole === 'Counter' ? defaultCounterId : undefined,
                                                  assignedCounterIds:
                                                    nextRole === 'Manager' ? x.assignedCounterIds : undefined,
                                                }
                                              : x
                                          )
                                        );
                                      }}
                                    >
                                      <option value="Manager">MANAGER</option>
                                      <option value="Admin">ADMIN</option>
                                      <option value="Counter">COUNTER MANAGER</option>
                                    </select>
                                  </td>
                                  <td style={{ minWidth: 200 }}>
                                    {u.role === 'Manager' ? (
                                      <div className="row-actions" style={{ gap: 5, flexWrap: 'wrap' }}>
                                        <button
                                          type="button"
                                          className={`cat-pill ${
                                            !u.assignedCounterIds || u.assignedCounterIds.length === 0
                                              ? 'active'
                                              : ''
                                          }`}
                                          style={{ padding: '3px 10px', fontSize: 11, whiteSpace: 'nowrap' }}
                                          onClick={() => {
                                            setUsersDirty(true);
                                            setEditableUsers((prev) =>
                                              prev.map((x, i) =>
                                                i === idx ? { ...x, assignedCounterIds: undefined } : x
                                              )
                                            );
                                          }}
                                        >
                                          ALL
                                        </button>
                                        {counterLocations.map((c) => {
                                          const selected = (u.assignedCounterIds || []).includes(c.id);
                                          return (
                                            <button
                                              key={c.id}
                                              type="button"
                                              className={`cat-pill ${selected ? 'active' : ''}`}
                                              style={{ padding: '3px 10px', fontSize: 11, whiteSpace: 'nowrap' }}
                                              onClick={() => {
                                                setUsersDirty(true);
                                                setEditableUsers((prev) =>
                                                  prev.map((x, i) => {
                                                    if (i !== idx) return x;
                                                    const cur = x.assignedCounterIds || [];
                                                    const next = cur.includes(c.id)
                                                      ? cur.filter((id) => id !== c.id)
                                                      : [...cur, c.id];
                                                    return {
                                                      ...x,
                                                      assignedCounterIds: next.length > 0 ? next : undefined,
                                                    };
                                                  })
                                                );
                                              }}
                                            >
                                              {c.name.toUpperCase()}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    ) : (
                                      <span
                                        className="pill"
                                        style={{
                                          background: '#f3e8ff',
                                          color: '#6d28d9',
                                          border: '1px solid #e9d5ff',
                                          fontWeight: 700,
                                        }}
                                      >
                                        ALL COUNTERS
                                      </span>
                                    )}
                                  </td>
                                  <td>
                                    <div className="row-actions">
                                      <input
                                        type={showPasswords[idx] ? 'text' : 'password'}
                                        inputMode="numeric"
                                        pattern="[0-9]*"
                                        placeholder={isExistingStaff(u.userId) ? 'Unchanged' : 'PIN (6+ digits)'}
                                        className="input input-sm"
                                        style={{ width: 92 }}
                                        value={u.password ?? ''}
                                        onChange={(e) => {
                                          setUsersDirty(true);
                                          const val = e.target.value.replace(/\D/g, '');
                                          setEditableUsers((prev) =>
                                            prev.map((x, i) => (i === idx ? { ...x, password: val } : x))
                                          );
                                        }}
                                      />
                                      <button
                                        type="button"
                                        className="icon-btn"
                                        onClick={() =>
                                          setShowPasswords((prev) => ({ ...prev, [idx]: !prev[idx] }))
                                        }
                                        title={showPasswords[idx] ? 'Hide PIN' : 'Show PIN'}
                                      >
                                        {showPasswords[idx] ? <EyeOff size={13} /> : <Eye size={13} />}
                                      </button>
                                    </div>
                                  </td>
                                  <td align="right">
                                    <button
                                      type="button"
                                      className="icon-btn danger"
                                      disabled={editableUsers.length <= 1}
                                      onClick={() => {
                                        setUsersDirty(true);
                                        setEditableUsers((prev) => prev.filter((_, i) => i !== idx));
                                      }}
                                      title="Remove user"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {section === 'vendors' && (
            <div className="card pad-md stack-md">
              <h3 style={{ margin: 0 }}>Listed Vendors ({vendors.length})</h3>
              <div className="grid-3">
                <input
                  className="input"
                  placeholder="Vendor Name"
                  value={newVendorName}
                  onChange={(e) => setNewVendorName(e.target.value)}
                />
                <input
                  className="input"
                  placeholder="Phone"
                  value={newVendorPhone}
                  onChange={(e) => setNewVendorPhone(e.target.value)}
                />
                <div className="row-actions">
                  <input
                    className="input"
                    placeholder="Category"
                    value={newVendorCat}
                    onChange={(e) => setNewVendorCat(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      if (!newVendorName.trim()) return;
                      addVendor(newVendorName, newVendorPhone, newVendorCat);
                      onShowToast(`Added vendor ${newVendorName}`);
                      setNewVendorName('');
                      setNewVendorPhone('');
                    }}
                  >
                    <Plus size={14} /> Add
                  </button>
                </div>
              </div>
              <table className="data-table compact">
                <thead>
                  <tr>
                    <th>Vendor</th>
                    <th>Phone</th>
                    <th>Category</th>
                  </tr>
                </thead>
                <tbody>
                  {vendors.map((v) => (
                    <tr key={v.id}>
                      <td><strong>{v.name}</strong></td>
                      <td>{v.phone}</td>
                      <td><span className="pill pill-slate">{v.category}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {section === 'pos' && (
            <div className="card pad-md stack-md">
              <div>
                <h3 style={{ margin: 0 }}>POS &amp; Discount Rules</h3>
                <p className="muted" style={{ margin: '4px 0 0' }}>
                  Control counter discount limits requiring Manager PIN approval.
                </p>
              </div>
              <label className="field" style={{ maxWidth: 280 }}>
                <span>Max Counter Discount % (without Manager PIN)</span>
                <input
                  type="number"
                  className="input"
                  value={form.maxCounterDiscountPct}
                  onChange={(e) =>
                    updateField(
                      'maxCounterDiscountPct',
                      parseFloat(e.target.value) || 10
                    )
                  }
                />
              </label>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  cursor: 'pointer',
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                <input
                  type="checkbox"
                  checked={form.requirePinForNcv !== false}
                  onChange={(e) => updateField('requirePinForNcv', e.target.checked)}
                />
                <span>Require Manager PIN for NCV (No Cost Value) bills on Counter</span>
              </label>

              <div
                style={{
                  borderRadius: 14,
                  border: form.enableKot ? '2px solid #f59e0b' : '1.5px solid #cbd5e1',
                  background: form.enableKot
                    ? 'linear-gradient(135deg, #fffbeb 0%, #fff7ed 100%)'
                    : '#f8fafc',
                  padding: 16,
                  marginTop: 6,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                  gap: 16,
                  alignItems: 'center',
                }}
              >
                <div className="stack-sm">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 15, color: '#0f172a' }}>
                      KOT (Kitchen Order Ticket) &amp; Token #
                    </strong>
                    <span
                      className={`pill ${form.enableKot ? 'pill-green' : 'pill-slate'}`}
                      style={{ fontSize: 11, fontWeight: 800 }}
                    >
                      {form.enableKot ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                  </div>
                  <p className="muted" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.45 }}>
                    {form.enableKot
                      ? 'Kitchen mode is ACTIVE. Every bill generates a daily Token (#01, #02…) and enables price-free 80mm KOT slip printing.'
                      : 'Inactive by default for 10×10 ft carts without a separate kitchen. Turn Active when you want Token # and kitchen slips.'}
                  </p>

                  {/* Sleek Pill Toggle Switch */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 4 }}>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(form.enableKot)}
                      onClick={() => {
                        const next = !form.enableKot;
                        updateField('enableKot', next);
                        updateAppSettings({ ...appSettings, enableKot: next });
                        onShowToast(
                          next
                            ? 'KOT & Daily Token # is now ACTIVE'
                            : 'KOT & Daily Token # set to INACTIVE'
                        );
                      }}
                      style={{
                        width: 58,
                        height: 30,
                        borderRadius: 999,
                        border: 'none',
                        padding: 3,
                        cursor: 'pointer',
                        background: form.enableKot
                          ? 'linear-gradient(135deg, #16a34a, #059669)'
                          : '#94a3b8',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: form.enableKot ? 'flex-end' : 'flex-start',
                        transition: 'all 0.2s ease',
                        boxShadow: 'inset 0 1px 3px rgba(0,0,0,0.2)',
                      }}
                    >
                      <span
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: '50%',
                          background: '#ffffff',
                          boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
                        }}
                      />
                    </button>
                    <span style={{ fontSize: 13, fontWeight: 700, color: form.enableKot ? '#15803d' : '#475569' }}>
                      {form.enableKot ? 'KOT Running (Click to Turn Off)' : 'KOT Off (Click to Activate)'}
                    </span>
                  </div>
                </div>

                {/* Mini Live KOT Slip Preview */}
                <div
                  style={{
                    background: '#ffffff',
                    border: '1px dashed #94a3b8',
                    borderRadius: 10,
                    padding: '10px 14px',
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: 11.5,
                    color: '#0f172a',
                    opacity: form.enableKot ? 1 : 0.55,
                  }}
                >
                  <div style={{ textAlign: 'center', fontWeight: 800 }}>
                    *** KOT SLIP PREVIEW ***
                  </div>
                  <div style={{ textAlign: 'center', fontWeight: 900, fontSize: 15, margin: '2px 0' }}>
                    TOKEN #01
                  </div>
                  <div style={{ borderTop: '1px dashed #cbd5e1', margin: '6px 0' }} />
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                    <span>1. Classic Veg Burger</span>
                    <span>x2</span>
                  </div>
                  <div style={{ color: '#475569', paddingLeft: 10 }}>+ Extra Cheese</div>
                  <div style={{ color: '#b45309', paddingLeft: 10, fontWeight: 700 }}>
                    NOTE: Less spicy
                  </div>
                </div>
              </div>
            </div>
          )}

          {section === 'printer' && (
            <div className="card pad-md stack-md">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 12,
                }}
              >
                <div>
                  <h3 style={{ margin: 0 }}>80mm Thermal Printer</h3>
                  <p className="muted" style={{ margin: '4px 0 0' }}>
                    Production ESC/POS receipt &amp; KOT formatting for 80mm thermal printers (e.g., ZKP8008).
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    const win = window.open('', 'fow_test_print', 'width=380,height=520');
                    if (!win) {
                      onShowToast('Allow popups to open the 80mm test slip.');
                      return;
                    }
                    win.document.write(`
                      <html><head><title>80mm Test Slip</title>
                      <style>body{font-family:monospace;width:72mm;margin:8px auto;font-size:12px}h2,p{margin:4px 0;text-align:center}hr{border:none;border-top:1px dashed #000;margin:8px 0}</style>
                      </head><body>
                      <h2>${form.cartName || 'Food on Wheels'}</h2>
                      <p>80mm THERMAL PRINTER TEST</p>
                      <hr/>
                      <p>Status: READY • Width: 80mm</p>
                      <p>GSTIN: ${form.gstin || '—'}</p>
                      <p>KOT Mode: ${form.enableKot ? 'ACTIVE' : 'INACTIVE'}</p>
                      <hr/>
                      <p>Print alignment OK!</p>
                      <script>window.onload=function(){window.print();}</script>
                      </body></html>
                    `);
                    win.document.close();
                  }}
                >
                  <Printer size={14} /> Print Test Slip
                </button>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                  gap: 12,
                }}
              >
                {[
                  { label: 'Paper Width', value: '80mm Thermal', badge: 'READY' },
                  { label: 'Tax Breakdown', value: 'Auto CGST / SGST Slabs', badge: 'ACTIVE' },
                  { label: 'KOT Kitchen Slip', value: form.enableKot ? 'Price-free + Token #' : 'Disabled (10x10 Cart)', badge: form.enableKot ? 'ACTIVE' : 'INACTIVE' },
                  { label: 'Print Isolation', value: 'Receipt-Only Print CSS', badge: 'ACTIVE' },
                ].map((item) => (
                  <div
                    key={item.label}
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      border: '1px solid #e2e8f0',
                      background: '#f8fafc',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <span className="muted" style={{ fontSize: 11.5 }}>{item.label}</span>
                      <span className={`pill ${item.badge === 'INACTIVE' ? 'pill-slate' : 'pill-green'}`} style={{ fontSize: 10 }}>
                        {item.badge}
                      </span>
                    </div>
                    <strong style={{ display: 'block', marginTop: 4, fontSize: 13.5 }}>{item.value}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}

          {section === 'integrations' && (
            <div className="card pad-md stack-md">
              <div>
                <h3 style={{ margin: 0 }}>Online Channels &amp; WhatsApp</h3>
                <p className="muted" style={{ margin: '4px 0 0' }}>
                  Live customer ordering, digital WhatsApp receipts, and aggregator channel status.
                </p>
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                  gap: 12,
                }}
              >
                <div style={{ padding: 14, borderRadius: 12, border: '1px solid #bae6fd', background: '#f0f9ff' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: 13.5 }}>Customer Mobile Portal</strong>
                    <span className="pill pill-green" style={{ fontSize: 10 }}>LIVE</span>
                  </div>
                  <p className="muted" style={{ margin: '6px 0 0', fontSize: 12 }}>
                    Active on your Wi-Fi network at <code>/?portal=1</code> with live order tracking &amp; ratings.
                  </p>
                </div>
                <div style={{ padding: 14, borderRadius: 12, border: '1px solid #bbf7d0', background: '#f0fdf4' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: 13.5 }}>WhatsApp Digital Bill</strong>
                    <span className="pill pill-green" style={{ fontSize: 10 }}>ZERO COST</span>
                  </div>
                  <p className="muted" style={{ margin: '6px 0 0', fontSize: 12 }}>
                    1-click itemized bill sharing via <code>wa.me</code> directly from the Receipt screen.
                  </p>
                </div>
                <div style={{ padding: 14, borderRadius: 12, border: '1px solid #e2e8f0', background: '#f8fafc' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: 13.5 }}>Swiggy / Zomato / Razorpay</strong>
                    <span className="pill pill-blue" style={{ fontSize: 10 }}>READY</span>
                  </div>
                  <p className="muted" style={{ margin: '6px 0 0', fontSize: 12 }}>
                    Partner order intake &amp; payment mode tracking enabled in Online Orders and Bills.
                  </p>
                </div>
              </div>
            </div>
          )}

          {section === 'errorLogs' && role === 'Admin' && (
            <div className="card pad-md stack-md">
              <div className="page-header" style={{ marginBottom: 0 }}>
                <div>
                  <h3 style={{ margin: 0 }}>System Runtime &amp; Crash Error Logs</h3>
                  <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                    Automatically records any JS, React, or promise errors across Counter, Manager &amp; Admin screens.
                  </div>
                </div>
                <div className="row-actions" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={fetchErrorLogs}
                    disabled={errorLogsLoading}
                  >
                    <RefreshCw size={14} /> {errorLogsLoading ? 'Refreshing...' : 'Refresh'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm text-red"
                    onClick={async () => {
                      clearLocalErrorLogs();
                      await apiFetch('/api/client-errors', { method: 'DELETE' }).catch(() => {});
                      setErrorLogs([]);
                      onShowToast('Cleared system error logs');
                    }}
                  >
                    <Trash2 size={14} /> Clear Logs
                  </button>
                </div>
              </div>
              {errorLogs.length === 0 ? (
                <div className="info-banner" style={{ margin: 0 }}>
                  No runtime errors recorded. System is running cleanly.
                </div>
              ) : (
                <div className="stack-sm" style={{ maxHeight: 'calc(100vh - 200px)', overflowY: 'auto' }}>
                  {errorLogs.map((err) => (
                    <div
                      key={err.id}
                      style={{
                        border: '1px solid #fecaca',
                        background: '#fef2f2',
                        borderRadius: 10,
                        padding: '10px 12px',
                        fontSize: 12.5,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                        <strong style={{ color: '#991b1b' }}>
                          [{err.source.toUpperCase()}] {err.message}
                        </strong>
                        <span className="muted" style={{ fontSize: 11 }}>
                          {new Date(err.timestamp).toLocaleString('en-IN')}
                          {err.ipAddress ? ` • ${err.ipAddress}` : ''}
                        </span>
                      </div>
                      {err.stack && (
                        <pre
                          style={{
                            margin: '6px 0 0',
                            fontSize: 11,
                            color: '#7f1d1d',
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-word',
                            fontFamily: 'monospace',
                          }}
                        >
                          {err.stack}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {section === 'loginLogs' && role === 'Admin' && (
            <div className="card pad-md stack-md">
              <div className="page-header" style={{ marginBottom: 0 }}>
                <div>
                  <h3 style={{ margin: 0 }}>User Login &amp; IP Activity Log</h3>
                  <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                    Complete login history with client IP address, previous user (from → to), and sign-in/out times.
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={fetchLoginLogs}
                  disabled={logsLoading}
                >
                  <RefreshCw size={14} /> {logsLoading ? 'Refreshing...' : 'Refresh'}
                </button>
              </div>
              <div
                style={{
                  overflow: 'auto',
                  maxHeight: 'calc(100vh - 122px)',
                  width: '100%',
                  borderRadius: 10,
                  border: '1px solid #e2e8f0',
                }}
              >
                <table className="data-table" style={{ minWidth: 860 }}>
                  <thead style={{ position: 'sticky', top: 0, background: '#f8fafc', zIndex: 2 }}>
                    <tr>
                      <th>User</th>
                      <th>Role</th>
                      <th>IP Address</th>
                      <th>Device / PC</th>
                      <th>Login From &rarr; To</th>
                      <th>Login Time</th>
                      <th>Logout Time</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loginLogs.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="empty-state">
                          No login logs recorded yet. Sign in to record IP &amp; session logs.
                        </td>
                      </tr>
                    ) : (
                      loginLogs.map((l) => {
                        const dev = formatDeviceLabel(l.userAgent);
                        return (
                        <tr key={l.id}>
                          <td>
                            <strong>{l.displayName}</strong>
                            <div className="muted" style={{ fontSize: 11 }}>
                              ID: {l.userId}
                            </div>
                          </td>
                          <td>{l.role}</td>
                          <td>
                            <code style={{ fontSize: 12 }}>{l.ipAddress}</code>
                          </td>
                          <td style={{ fontSize: 12 }}>
                            <strong>{dev.summary}</strong>
                            {dev.deviceId && (
                              <div className="muted" style={{ fontSize: 11 }}>
                                {dev.deviceId}
                              </div>
                            )}
                          </td>
                          <td style={{ fontSize: 12 }}>
                            {l.switchedFrom ? (
                              <span>
                                {l.switchedFrom} &rarr; <strong>{l.displayName} ({l.role})</strong>
                              </span>
                            ) : (
                              <span>
                                Direct &rarr; <strong>{l.displayName} ({l.role})</strong>
                              </span>
                            )}
                          </td>
                          <td style={{ fontSize: 12 }}>
                            {new Date(l.loginAt).toLocaleString()}
                          </td>
                          <td style={{ fontSize: 12 }}>
                            {l.logoutAt ? new Date(l.logoutAt).toLocaleString() : '—'}
                          </td>
                          <td>
                            <span
                              className={`pill ${
                                l.status === 'Active' ? 'pill-green' : 'pill-slate'
                              }`}
                            >
                              {l.status}
                            </span>
                          </td>
                        </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'backup' && role === 'Admin' && (
            <div className="stack-md">
              <div className="card pad-md stack-md">
                <div className="page-header" style={{ marginBottom: 0 }}>
                  <div>
                    <h3 style={{ margin: 0 }}>Manual Data Backup Export &amp; Import</h3>
                    <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                      Export all POS data (bills, menu, stock, customers, settings) as JSON or restore from a saved backup file.
                    </div>
                  </div>
                  <span className="pill pill-green">Auto-Backup: Every 1 Hour</span>
                </div>
                <div className="row-actions" style={{ flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      const json = exportBackupJson();
                      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
                      const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `fow-pos-backup-${stamp}.json`;
                      document.body.appendChild(a);
                      a.click();
                      document.body.removeChild(a);
                      URL.revokeObjectURL(url);
                      onShowToast('Full POS backup exported');
                    }}
                  >
                    <Download size={16} /> Export Full Backup (JSON)
                  </button>

                  <label className="btn btn-secondary" style={{ cursor: 'pointer' }}>
                    <Upload size={16} /> Import / Restore Backup (JSON)
                    <input
                      type="file"
                      accept=".json,application/json"
                      style={{ display: 'none' }}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        const text = await file.text();
                        const res = await importBackupJson(text);
                        if (res.ok) {
                          onShowToast('Backup restored successfully');
                          fetchBackups();
                        } else {
                          onShowToast(res.error || 'Failed to restore backup');
                        }
                      }}
                    />
                  </label>

                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={async () => {
                      const r = await apiFetch('/api/backups/now', { method: 'POST' });
                      if (r.ok) {
                        onShowToast('Server backup created');
                        fetchBackups();
                      }
                    }}
                  >
                    <Database size={16} /> Backup Now (Server)
                  </button>
                </div>
              </div>

              <div className="card pad-md stack-md">
                <div className="page-header" style={{ marginBottom: 0 }}>
                  <h3 style={{ margin: 0 }}>
                    Hourly Server Auto-Backups ({serverBackups.length})
                  </h3>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={fetchBackups}
                    disabled={backupsLoading}
                  >
                    <RefreshCw size={14} /> Refresh
                  </button>
                </div>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Backup File</th>
                      <th>Created At</th>
                      <th align="right">Size</th>
                      <th align="right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {serverBackups.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="empty-state">
                          No server backups yet. Click &ldquo;Backup Now&rdquo; or wait for the 1-hour auto-backup.
                        </td>
                      </tr>
                    ) : (
                      serverBackups.map((b) => (
                        <tr key={b.filename}>
                          <td><code style={{ fontSize: 12 }}>{b.filename}</code></td>
                          <td style={{ fontSize: 12 }}>{new Date(b.createdAt).toLocaleString()}</td>
                          <td align="right">{(b.sizeBytes / 1024).toFixed(1)} KB</td>
                          <td align="right">
                            <div className="row-actions justify-end">
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={async () => {
                                  const r = await apiFetch(
                                    `/api/backups/${encodeURIComponent(b.filename)}`
                                  );
                                  if (!r.ok) return;
                                  const url = URL.createObjectURL(await r.blob());
                                  const a = document.createElement('a');
                                  a.href = url;
                                  a.download = b.filename;
                                  a.click();
                                  URL.revokeObjectURL(url);
                                }}
                              >
                                <Download size={13} /> Download
                              </button>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={async () => {
                                  const r = await apiFetch('/api/backups/restore', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ filename: b.filename }),
                                  });
                                  if (r.ok) {
                                    onShowToast(`Restored ${b.filename} — reloading...`);
                                    setTimeout(() => window.location.reload(), 600);
                                  } else {
                                    onShowToast('Failed to restore server backup');
                                  }
                                }}
                              >
                                Restore
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'wastage' && (() => {
            const totalWastageValue = wastageLogs.reduce((sum, w) => {
              const ing = ingredients.find((i) => i.id === w.ingredientId);
              return sum + (ing ? ing.costPerUnit * w.qty : 0);
            }, 0);
            const selectedWstIng = ingredients.find((i) => i.id === wstIngId);
            const wstLossValue = selectedWstIng
              ? (parseFloat(wstQty) || 0) * selectedWstIng.costPerUnit
              : 0;
            const wstBatches = batches.filter(
              (b) => b.ingredientId === wstIngId && b.qtyRemaining > 0
            );

            return (
              <div className="stack-md">
                <div className="card pad-md row-actions" style={{ justifyContent: 'space-between' }}>
                  <div>
                    <h3 style={{ margin: 0 }}>Wastage &amp; Damage Log ({wastageLogs.length})</h3>
                    <div className="muted" style={{ marginTop: 2 }}>
                      Total Loss: <strong className="text-red">{formatCurrency(totalWastageValue)}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => {
                      setWstIngId(ingredients[0]?.id || '');
                      setWstBatchId('');
                      setWstQty('1');
                      setWstReason('Damaged');
                      setWstNote('');
                      setShowWastageModal(true);
                    }}
                  >
                    <Trash2 size={15} /> Log Wastage
                  </button>
                </div>

                <div className="card table-card">
                  {wastageLogs.length === 0 ? (
                    <p className="muted pad-md">No wastage logged yet today.</p>
                  ) : (
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Time</th>
                          <th>Ingredient</th>
                          <th>Qty</th>
                          <th align="right">Loss Value</th>
                          <th>Reason</th>
                          <th>Batch / Note</th>
                        </tr>
                      </thead>
                      <tbody>
                        {wastageLogs.map((w) => {
                          const ing = ingredients.find((i) => i.id === w.ingredientId);
                          const loss = ing ? ing.costPerUnit * w.qty : 0;
                          return (
                            <tr key={w.id}>
                              <td>{new Date(w.timestamp).toLocaleTimeString('en-IN')}</td>
                              <td><strong>{ing?.name ?? w.ingredientId}</strong></td>
                              <td className="text-red font-bold">-{w.qty} {ing?.unit}</td>
                              <td align="right">{formatCurrency(loss)}</td>
                              <td><span className="pill pill-amber">{w.reason}</span></td>
                              <td className="muted">
                                {w.batchNo ? `Batch ${w.batchNo}` : ''} {w.note || ''}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>

                {showWastageModal && (
                  <div className="modal-backdrop" onClick={() => setShowWastageModal(false)}>
                    <div className="modal-card" onClick={(e) => e.stopPropagation()}>
                      <div className="modal-header">
                        <h3>Log Wastage / Damage</h3>
                      </div>
                      <div className="stack-md">
                        <label className="field">
                          <span>Ingredient</span>
                          <select
                            className="input"
                            value={wstIngId}
                            onChange={(e) => {
                              setWstIngId(e.target.value);
                              setWstBatchId('');
                            }}
                          >
                            {ingredients.map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.name} ({i.unit})
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="grid-2">
                          <label className="field">
                            <span>Quantity ({selectedWstIng?.unit})</span>
                            <input
                              type="number"
                              className="input"
                              value={wstQty}
                              onChange={(e) => setWstQty(e.target.value)}
                            />
                          </label>
                          <label className="field">
                            <span>Batch (optional — FEFO if blank)</span>
                            <select
                              className="input"
                              value={wstBatchId}
                              onChange={(e) => setWstBatchId(e.target.value)}
                            >
                              <option value="">Auto (FEFO)</option>
                              {wstBatches.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.batchNo} ({b.qtyRemaining} {selectedWstIng?.unit}, exp {formatDate(b.expiryDate)})
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        <div className="field">
                          <span>Reason</span>
                          <div className="category-pills">
                            {WASTAGE_REASONS.map((r) => (
                              <button
                                key={r}
                                type="button"
                                className={`cat-pill ${wstReason === r ? 'active' : ''}`}
                                onClick={() => setWstReason(r)}
                              >
                                {r}
                              </button>
                            ))}
                          </div>
                        </div>
                        <label className="field">
                          <span>Note (optional)</span>
                          <input
                            className="input"
                            value={wstNote}
                            onChange={(e) => setWstNote(e.target.value)}
                            placeholder="e.g. Torn bun pack / Freezer door left open"
                          />
                        </label>
                        <div className="warning-banner">
                          Estimated Wastage Loss: <strong>{formatCurrency(wstLossValue)}</strong>
                        </div>
                      </div>
                      <div className="modal-actions">
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => setShowWastageModal(false)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger"
                          onClick={() => {
                            const qty = parseFloat(wstQty);
                            if (!wstIngId || !(qty > 0)) return;
                            logWastage(
                              wstIngId,
                              qty,
                              wstReason,
                              wstBatchId || undefined,
                              wstNote.trim() || undefined
                            );
                            onShowToast(`Logged wastage: ${qty} (${wstReason})`);
                            setShowWastageModal(false);
                            setWstNote('');
                          }}
                        >
                          Deduct as Wastage
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Save Bar */}
          {(section === 'payment' || section === 'store' || section === 'owner' || section === 'pos') && (
            <div className="card pad-md row-actions" style={{ justifyContent: 'space-between' }}>
              {role === 'Counter' ? (
                <span className="muted">
                  Sign in as <strong>Manager</strong> or <strong>Admin</strong> to save changes.
                </span>
              ) : (
                <span className="muted">
                  Changes sync immediately to SQLite &amp; all POS screens.
                </span>
              )}
              <button
                type="submit"
                className="btn btn-primary"
                disabled={role === 'Counter'}
              >
                <Save size={16} /> Save Settings
              </button>
            </div>
          )}
        </form>
      </section>
    </div>
  );
};
