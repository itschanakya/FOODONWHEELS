import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  Eye,
  Globe,
  ImagePlus,
  Lock,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldAlert,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import type { Bill, ExpenseEntry, PaymentMode } from '../types';
import { formatCurrency, formatDate, formatDateTime, toLocalDateKey } from '../utils/inventory';
import { ReceiptModal } from './ReceiptModal';

interface BillsScreenProps {
  onShowToast: (msg: string) => void;
}

type PeriodFilter = 'day' | 'week' | 'month' | 'year' | 'all';
type ChannelFilter = 'All' | 'Offline' | 'Online';

const ONLINE_MODES: PaymentMode[] = ['Website', 'Swiggy', 'Zomato'];

export const BillsScreen: React.FC<BillsScreenProps> = ({ onShowToast }) => {
  const {
    role,
    activeCounterId,
    allowedCounterIds,
    staffUsers = [],
    bills,
    locations,
    expenses,
    addExpense,
    editExpense,
    shift,
    auditLogs,
    closeShift,
    reopenShift,
    addCashDeposit,
    approveCashDeposit,
    rejectCashDeposit,
    editCashDeposit,
    menuItems,
    ingredients,
    voidBill,
    deleteBill,
    verifyManagerPin,
  } = usePos();
  const isCounterRole = role === 'Counter';
  const isManager = role === 'Manager' || role === 'Admin';
  const isDedicatedManager = role === 'Manager';
  const isAdmin = role === 'Admin';

  const hasMultipleCounterManagers = useMemo(() => {
    const names = new Set<string>();
    for (const u of staffUsers) {
      if (u.role !== 'Counter') continue;
      const onCounter =
        (u.counterId || 'counter-a') === activeCounterId ||
        (u.assignedCounterIds?.includes(activeCounterId) ?? false);
      if (onCounter && u.displayName?.trim()) {
        names.add(u.displayName.trim().toUpperCase());
      }
    }
    return names.size > 1;
  }, [staffUsers, activeCounterId]);

  const [counterSlicer, setCounterSlicer] = useState<string>('All');
  const [period, setPeriod] = useState<PeriodFilter>('day');
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>('All');
  const [modeFilter, setModeFilter] = useState<'All' | PaymentMode>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Paid' | 'Voided'>('All');
  const [search, setSearch] = useState('');
  const [expandedBillId, setExpandedBillId] = useState<string | null>(null);

  const [reprintBill, setReprintBill] = useState<Bill | null>(null);
  const [voidTarget, setVoidTarget] = useState<Bill | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Bill | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [netProfitUnlocked, setNetProfitUnlocked] = useState(false);
  const [netProfitPromptOpen, setNetProfitPromptOpen] = useState(false);
  const [netProfitPwd, setNetProfitPwd] = useState('');
  const [netProfitErr, setNetProfitErr] = useState('');

  const handleUnlockNetProfit = async (e: React.FormEvent) => {
    e.preventDefault();
    const entered = netProfitPwd.trim();
    if (await verifyManagerPin(entered)) {
      setNetProfitUnlocked(true);
      setNetProfitPromptOpen(false);
      setNetProfitPwd('');
      setNetProfitErr('');
    } else {
      setNetProfitErr('Incorrect password');
    }
  };

  // Local Expenses & Cash Drawer state
  const [countedCashInput, setCountedCashInput] = useState(
    String(shift.countedCash ?? '')
  );
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expBillNo, setExpBillNo] = useState('');
  const [expPaidBy, setExpPaidBy] = useState<ExpenseEntry['paidBy']>(() =>
    role === 'Manager' || role === 'Admin' ? 'Manager Cash' : 'Cash Drawer'
  );
  const [expBillImage, setExpBillImage] = useState('');
  const [previewBillImg, setPreviewBillImg] = useState<string | null>(null);

  // Cash Deposit to Manager / Bank state
  const [depositTo, setDepositTo] = useState<'Manager' | 'Bank'>('Manager');
  const [depositAmount, setDepositAmount] = useState('');
  const [depositNote, setDepositNote] = useState('');
  const [mgrBankAmount, setMgrBankAmount] = useState('');
  const [mgrBankNote, setMgrBankNote] = useState('');
  const [recdFrom, setRecdFrom] = useState<'Manager' | 'Bank'>('Manager');
  const [recdAmount, setRecdAmount] = useState('');
  const [recdNote, setRecdNote] = useState('');
  const [editingExpId, setEditingExpId] = useState<string | null>(null);
  const [editExpTitle, setEditExpTitle] = useState('');
  const [editExpAmount, setEditExpAmount] = useState('');
  const [editExpPaidBy, setEditExpPaidBy] = useState<ExpenseEntry['paidBy']>('Cash Drawer');
  const [editExpBillNo, setEditExpBillNo] = useState('');
  const [editingDepId, setEditingDepId] = useState<string | null>(null);
  const [editDepTo, setEditDepTo] = useState<'Manager' | 'Bank'>('Manager');
  const [editDepAmount, setEditDepAmount] = useState('');
  const [editDepNote, setEditDepNote] = useState('');
  const [mgrEditRecdId, setMgrEditRecdId] = useState<string | null>(null);
  const [mgrEditRecdAmt, setMgrEditRecdAmt] = useState('');
  const [nextOpeningCash, setNextOpeningCash] = useState(
    String(shift.countedCash ?? 2000)
  );
  const [showCashDrawer, setShowCashDrawer] = useState(true);
  const [showManagerConsole, setShowManagerConsole] = useState(false);
  const cashDrawerRef = useRef<HTMLDivElement | null>(null);
  const shiftInputRef = useRef<HTMLInputElement | null>(null);

  // Daily / Monthly Account Statement state
  const [summaryView, setSummaryView] = useState<'bills' | 'statement'>('bills');
  const [stmtPeriodType, setStmtPeriodType] = useState<'daily' | 'monthly'>('daily');
  const [stmtDate, setStmtDate] = useState(() => toLocalDateKey(new Date()));
  const [stmtMonth, setStmtMonth] = useState(() => toLocalDateKey(new Date()).slice(0, 7));
  const [stmtFilter, setStmtFilter] = useState<'all' | 'electronic' | 'cash' | 'bank' | 'manager'>('all');

  const isOnlineBill = (b: Bill) =>
    b.payments.some((p) => ONLINE_MODES.includes(p.mode));

  const filteredBills = useMemo(() => {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(startOfDay);
    startOfWeek.setDate(startOfDay.getDate() - startOfDay.getDay());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfYear = new Date(now.getFullYear(), 0, 1);

    return bills.filter((b) => {
      const bCounter = b.counterId || 'counter-a';
      if (isCounterRole && bCounter !== activeCounterId) {
        return false;
      }
      if (!isCounterRole && allowedCounterIds && !allowedCounterIds.includes(bCounter)) {
        return false;
      }
      if (!isCounterRole && counterSlicer !== 'All' && bCounter !== counterSlicer) {
        return false;
      }
      const dt = new Date(b.createdAt);
      if (period === 'day' && dt < startOfDay) return false;
      if (period === 'week' && dt < startOfWeek) return false;
      if (period === 'month' && dt < startOfMonth) return false;
      if (period === 'year' && dt < startOfYear) return false;

      const online = isOnlineBill(b);
      if (channelFilter === 'Online' && !online) return false;
      if (channelFilter === 'Offline' && online) return false;

      if (
        modeFilter !== 'All' &&
        !b.payments.some((p) => p.mode === modeFilter)
      ) {
        return false;
      }

      if (statusFilter !== 'All' && b.status !== statusFilter) return false;

      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hitBill = b.billNo.toLowerCase().includes(q);
        const hitPhone = (b.customerPhone || '').toLowerCase().includes(q);
        const hitName = (b.customerName || '').toLowerCase().includes(q);
        if (!hitBill && !hitPhone && !hitName) return false;
      }

      return true;
    });
  }, [
    bills,
    isCounterRole,
    activeCounterId,
    allowedCounterIds,
    counterSlicer,
    period,
    channelFilter,
    modeFilter,
    statusFilter,
    search,
  ]);

  const stats = useMemo(() => {
    const paid = filteredBills.filter((b) => b.status === 'Paid');
    const voidedCount = filteredBills.length - paid.length;
    const totalSales = paid.reduce((s, b) => s + b.grandTotal, 0);
    const avgBill = paid.length > 0 ? totalSales / paid.length : 0;

    let offlineSales = 0;
    let offlineCount = 0;
    let onlineSales = 0;
    let onlineCount = 0;

    const byMode: Record<PaymentMode, number> = {
      Cash: 0,
      UPI: 0,
      Card: 0,
      Website: 0,
      Swiggy: 0,
      Zomato: 0,
      NCV: 0,
    };
    let ncvCount = 0;
    let ncvOriginalValue = 0;
    const ncvByStaffMap = new Map<string, { name: string; count: number; value: number }>();
    const ncvByReasonMap = new Map<string, { reason: string; count: number; value: number }>();

    const itemQtyMap = new Map<string, number>();

    for (const b of paid) {
      const isNcvBill = Boolean(b.isNcv || b.payments.some((p) => p.mode === 'NCV'));
      if (isNcvBill) {
        const val = b.ncvOriginalTotal ?? b.subtotal;
        ncvCount += 1;
        ncvOriginalValue += val;
        const reasonKey = (b.ncvReason || 'No Cost Value').split(' — ')[0];
        const rEntry = ncvByReasonMap.get(reasonKey) || { reason: reasonKey, count: 0, value: 0 };
        rEntry.count += 1;
        rEntry.value += val;
        ncvByReasonMap.set(reasonKey, rEntry);

        if (Array.isArray(b.ncvStaffNames) && b.ncvStaffNames.length > 0) {
          const shareVal = val / b.ncvStaffNames.length;
          for (const rawName of b.ncvStaffNames) {
            const clean = rawName.trim();
            if (!clean) continue;
            const key = clean.toLowerCase();
            const existing = ncvByStaffMap.get(key) || { name: clean, count: 0, value: 0 };
            existing.count += 1;
            existing.value += shareVal;
            ncvByStaffMap.set(key, existing);
          }
        }
      } else if (isOnlineBill(b)) {
        onlineSales += b.grandTotal;
        onlineCount += 1;
      } else {
        offlineSales += b.grandTotal;
        offlineCount += 1;
      }
      for (const p of b.payments) {
        byMode[p.mode] = (byMode[p.mode] || 0) + p.amount;
      }
      for (const it of b.items) {
        itemQtyMap.set(it.name, (itemQtyMap.get(it.name) ?? 0) + it.qty);
      }
    }

    const topItems = Array.from(itemQtyMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    const ncvByStaff = Array.from(ncvByStaffMap.values()).sort((a, b) => b.count - a.count || b.value - a.value);
    const ncvByReason = Array.from(ncvByReasonMap.values()).sort((a, b) => b.count - a.count);

    return {
      paidCount: paid.length,
      voidedCount,
      totalSales,
      avgBill,
      offlineSales,
      offlineCount,
      onlineSales,
      onlineCount,
      byMode,
      ncvCount,
      ncvOriginalValue,
      ncvByStaff,
      ncvByReason,
      topItems,
    };
  }, [filteredBills]);

  const filteredExpenses = useMemo(() => {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(startOfDay);
    startOfWeek.setDate(startOfDay.getDate() - startOfDay.getDay());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfYear = new Date(now.getFullYear(), 0, 1);

    return expenses.filter((e) => {
      const eCounter = e.counterId || 'counter-a';
      if (eCounter === 'manager') {
        if (isCounterRole) return false;
      } else {
        if (isCounterRole && eCounter !== activeCounterId) return false;
        if (!isCounterRole && allowedCounterIds && !allowedCounterIds.includes(eCounter)) return false;
        if (!isCounterRole && counterSlicer !== 'All' && eCounter !== counterSlicer) return false;
      }
      const dt = new Date(e.timestamp);
      if (period === 'day' && dt < startOfDay) return false;
      if (period === 'week' && dt < startOfWeek) return false;
      if (period === 'month' && dt < startOfMonth) return false;
      if (period === 'year' && dt < startOfYear) return false;
      return true;
    });
  }, [expenses, isCounterRole, activeCounterId, allowedCounterIds, counterSlicer, period]);

  const totalExpenses = filteredExpenses.reduce((s, e) => s + e.amount, 0);

  const totalGst = useMemo(
    () =>
      filteredBills
        .filter((b) => b.status === 'Paid')
        .reduce((s, b) => s + b.cgstAmount + b.sgstAmount, 0),
    [filteredBills]
  );

  const totalCogs = useMemo(() => {
    let cogs = 0;
    for (const b of filteredBills) {
      if (b.status !== 'Paid') continue;
      for (const it of b.items) {
        const mi = menuItems.find((m) => m.id === it.menuItemId);
        if (!mi) continue;
        for (const r of mi.recipe) {
          const ing = ingredients.find((i) => i.id === r.ingredientId);
          if (ing) cogs += r.qty * it.qty * ing.costPerUnit;
        }
      }
    }
    return cogs;
  }, [filteredBills, menuItems, ingredients]);

  const shiftOpenedMs = shift.openedAt ? new Date(shift.openedAt).getTime() : 0;

  const shiftCashSales = useMemo(() => {
    let total = 0;
    for (const b of bills) {
      if (b.status !== 'Paid') continue;
      const bCounter = b.counterId || 'counter-a';
      if (isCounterRole && bCounter !== activeCounterId) continue;
      if (!isCounterRole && allowedCounterIds && !allowedCounterIds.includes(bCounter)) continue;
      if (!isCounterRole && counterSlicer !== 'All' && bCounter !== counterSlicer) continue;
      if (new Date(b.createdAt).getTime() < shiftOpenedMs) continue;
      for (const p of b.payments) {
        if (p.mode === 'Cash') total += p.amount;
      }
    }
    return total;
  }, [bills, isCounterRole, activeCounterId, counterSlicer, shiftOpenedMs]);

  const shiftDrawerExpenses = useMemo(() => {
    return expenses
      .filter((e) => {
        if (e.paidBy !== 'Cash Drawer') return false;
        const eCounter = e.counterId || 'counter-a';
        if (isCounterRole && eCounter !== activeCounterId) return false;
        if (!isCounterRole && allowedCounterIds && !allowedCounterIds.includes(eCounter)) return false;
      if (!isCounterRole && counterSlicer !== 'All' && eCounter !== counterSlicer) return false;
        return new Date(e.timestamp).getTime() >= shiftOpenedMs;
      })
      .reduce((s, e) => s + e.amount, 0);
  }, [expenses, isCounterRole, activeCounterId, counterSlicer, shiftOpenedMs]);

  const allDeposits = useMemo(() => {
    const list = (shift.deposits || []).filter((d) => d.source !== 'Manager');
    if (isCounterRole) {
      return list.filter((d) => (d.counterId || 'counter-a') === activeCounterId);
    }
    const baseList =
      !isCounterRole && allowedCounterIds
        ? list.filter((d) => allowedCounterIds.includes(d.counterId || 'counter-a'))
        : list;
    if (counterSlicer !== 'All') {
      return baseList.filter((d) => (d.counterId || 'counter-a') === counterSlicer);
    }
    return baseList;
  }, [shift.deposits, isCounterRole, activeCounterId, allowedCounterIds, counterSlicer]);

  const managerDepositsToBank = useMemo(() => {
    return (shift.deposits || []).filter(
      (d) => d.source === 'Manager' && d.to === 'Bank'
    );
  }, [shift.deposits]);

  const managerCashSummary = useMemo(() => {
    const counterHandovers = (shift.deposits || []).filter((d) => {
      if (d.source === 'Manager' || d.to !== 'Manager' || (d.type || 'Deposit') !== 'Deposit') return false;
      if (allowedCounterIds && !allowedCounterIds.includes(d.counterId || 'counter-a')) {
        return false;
      }
      return true;
    });
    const acceptedFromCounters = counterHandovers
      .filter((d) => (d.status || 'Approved') === 'Approved')
      .reduce((s, d) => s + d.amount, 0);
    const pendingFromCounters = counterHandovers
      .filter((d) => d.status === 'Pending')
      .reduce((s, d) => s + d.amount, 0);
    const cashGivenToCounters = (shift.deposits || [])
      .filter((d) => d.type === 'Received' && d.to === 'Manager')
      .reduce((s, d) => s + d.amount, 0);
    const managerCashExpenses = expenses
      .filter((e) => e.paidBy === 'Manager Cash')
      .reduce((s, e) => s + e.amount, 0);
    const managerSelfExpenses = expenses
      .filter(
        (e) =>
          (e.actorRole === 'Manager' || e.actorRole === 'Admin') &&
          e.paidBy === 'Self Paid'
      )
      .reduce((s, e) => s + e.amount, 0);
    const bankDepositedByManager = managerDepositsToBank.reduce(
      (s, d) => s + d.amount,
      0
    );
    const cashWithManager =
      acceptedFromCounters - managerCashExpenses - bankDepositedByManager - cashGivenToCounters;

    return {
      acceptedFromCounters,
      pendingFromCounters,
      cashGivenToCounters,
      managerCashExpenses,
      managerSelfExpenses,
      bankDepositedByManager,
      cashWithManager,
    };
  }, [shift.deposits, expenses, allowedCounterIds, managerDepositsToBank]);

  const accountStatement = useMemo(() => {
    const matchesPeriod = (iso: string) => {
      if (!iso) return false;
      const localKey = toLocalDateKey(iso);
      if (!localKey) return false;
      return stmtPeriodType === 'daily'
        ? localKey === stmtDate
        : localKey.slice(0, 7) === stmtMonth;
    };
    const matchesCounter = (cid?: string) => {
      const c = cid || 'counter-a';
      if (isCounterRole) return c === activeCounterId;
      if (allowedCounterIds && !allowedCounterIds.includes(c)) return false;
      if (counterSlicer !== 'All') return c === counterSlicer;
      return true;
    };

    interface StatementRow {
      id: string;
      entityType?: 'expense' | 'deposit';
      entityId?: string;
      timestamp: string;
      dateMs: number;
      particulars: string;
      modeLabel: string;
      cashDelta: number;
      bankDelta: number;
      managerDelta: number;
      status: string;
      pillClass: string;
    }

    const rows: StatementRow[] = [];
    let electronicSales = 0;
    let cashSales = 0;
    let drawerExpenses = 0;
    let counterBankDeposits = 0;
    let managerBankDeposits = 0;
    let managerCashExp = 0;
    let managerApproved = 0;
    let managerPending = 0;

    for (const b of bills) {
      if (b.status !== 'Paid') continue;
      if (!matchesCounter(b.counterId) || !matchesPeriod(b.createdAt)) continue;
      let billCash = 0;
      let billElec = 0;
      const elecModes: string[] = [];
      for (const p of b.payments) {
        if (p.mode === 'Cash') {
          billCash += p.amount;
        } else {
          billElec += p.amount;
          elecModes.push(p.mode);
        }
      }
      if (billElec > 0) {
        electronicSales += billElec;
        rows.push({
          id: `${b.id}-elec`,
          timestamp: b.createdAt,
          dateMs: new Date(b.createdAt).getTime(),
          particulars: `Bill ${b.billNo} (${b.customerName || 'Guest'})`,
          modeLabel: elecModes.join(' + ') || 'Electronic',
          cashDelta: 0,
          bankDelta: billElec,
          managerDelta: 0,
          status: 'Direct in Account',
          pillClass: 'pill-blue',
        });
      }
      if (billCash > 0) {
        cashSales += billCash;
        rows.push({
          id: `${b.id}-cash`,
          timestamp: b.createdAt,
          dateMs: new Date(b.createdAt).getTime(),
          particulars: `Bill ${b.billNo} (${b.customerName || 'Guest'})`,
          modeLabel: 'Cash',
          cashDelta: billCash,
          bankDelta: 0,
          managerDelta: 0,
          status: 'In Cash Drawer',
          pillClass: 'pill-amber',
        });
      }
    }

    for (const e of expenses) {
      if (!matchesPeriod(e.timestamp)) continue;
      if (e.counterId !== 'manager' && !matchesCounter(e.counterId)) {
        continue;
      }
      const isDrawer = e.paidBy === 'Cash Drawer';
      const isMgrCash = e.paidBy === 'Manager Cash';
      if (isDrawer) drawerExpenses += e.amount;
      if (isMgrCash) managerCashExp += e.amount;
      rows.push({
        id: `exp-${e.id}`,
        entityType: 'expense',
        entityId: e.id,
        timestamp: e.timestamp,
        dateMs: new Date(e.timestamp).getTime(),
        particulars: `Expense: ${e.title}${e.purchaseBillNo ? ` (${e.purchaseBillNo})` : ''}${e.editedBy ? ` • Edited by ${e.editedBy}` : ''}`,
        modeLabel: e.paidBy,
        cashDelta: isDrawer ? -e.amount : 0,
        bankDelta: 0,
        managerDelta: isMgrCash ? -e.amount : 0,
        status: isDrawer
          ? 'Paid from Drawer'
          : isMgrCash
            ? 'Paid by Manager'
            : e.paidBy,
        pillClass: 'pill-red',
      });
    }

    for (const d of allDeposits) {
      if (!matchesPeriod(d.timestamp)) continue;
      const depStatus = d.status || 'Approved';
      const isRecd = d.type === 'Received';
      const editNote = d.editedBy ? ` • Edited by ${d.editedBy}` : '';
      const origNote =
        d.originalAmount && Math.abs(d.originalAmount - d.amount) > 0.009
          ? ` (Sent ₹${d.originalAmount})`
          : '';
      if (depStatus === 'Rejected') {
        rows.push({
          id: `dep-${d.id}`,
          entityType: 'deposit',
          entityId: d.id,
          timestamp: d.timestamp,
          dateMs: new Date(d.timestamp).getTime(),
          particulars: `Cash Deposit → ${d.to} (Rejected)${d.rejectReason ? ` — ${d.rejectReason}` : ''}${d.note ? ` (${d.note})` : ''}`,
          modeLabel: `Cash → ${d.to}`,
          cashDelta: 0,
          bankDelta: 0,
          managerDelta: 0,
          status: 'Rejected',
          pillClass: 'pill-red',
        });
      } else if (isRecd) {
        if (d.to === 'Bank') counterBankDeposits -= d.amount;
        else managerApproved -= d.amount;
        rows.push({
          id: `dep-${d.id}`,
          entityType: 'deposit',
          entityId: d.id,
          timestamp: d.timestamp,
          dateMs: new Date(d.timestamp).getTime(),
          particulars: `Cash Recd from ${d.to}${d.note ? ` (${d.note})` : ''}${editNote}`,
          modeLabel: `Recd ← ${d.to}`,
          cashDelta: d.amount,
          bankDelta: d.to === 'Bank' ? -d.amount : 0,
          managerDelta: d.to === 'Manager' ? -d.amount : 0,
          status: `Cash Recd (${d.to})`,
          pillClass: 'pill-blue',
        });
      } else if (d.to === 'Bank') {
        counterBankDeposits += d.amount;
        rows.push({
          id: `dep-${d.id}`,
          entityType: 'deposit',
          entityId: d.id,
          timestamp: d.timestamp,
          dateMs: new Date(d.timestamp).getTime(),
          particulars: `Cash Deposit → Bank${d.note ? ` (${d.note})` : ''}${editNote}`,
          modeLabel: 'Cash → Bank',
          cashDelta: -d.amount,
          bankDelta: d.amount,
          managerDelta: 0,
          status: 'Credited to Bank',
          pillClass: 'pill-green',
        });
      } else {
        if (depStatus === 'Approved') managerApproved += d.amount;
        else managerPending += d.amount;
        rows.push({
          id: `dep-${d.id}`,
          entityType: 'deposit',
          entityId: d.id,
          timestamp: d.timestamp,
          dateMs: new Date(d.timestamp).getTime(),
          particulars: `Cash Deposit → Manager${origNote}${d.note ? ` (${d.note})` : ''}${editNote}`,
          modeLabel: 'Cash → Manager',
          cashDelta: -d.amount,
          bankDelta: 0,
          managerDelta: d.amount,
          status: depStatus === 'Approved' ? 'Manager Accepted' : 'Pending Manager',
          pillClass: depStatus === 'Approved' ? 'pill-green' : 'pill-amber',
        });
      }
    }

    for (const d of managerDepositsToBank) {
      if (!matchesPeriod(d.timestamp)) continue;
      managerBankDeposits += d.amount;
      rows.push({
        id: `dep-${d.id}`,
        entityType: 'deposit',
        entityId: d.id,
        timestamp: d.timestamp,
        dateMs: new Date(d.timestamp).getTime(),
        particulars: `Manager Deposit → Bank${d.note ? ` (${d.note})` : ''}${d.editedBy ? ` • Edited by ${d.editedBy}` : ''}`,
        modeLabel: 'Manager → Bank',
        cashDelta: 0,
        bankDelta: d.amount,
        managerDelta: -d.amount,
        status: 'Credited to Bank',
        pillClass: 'pill-green',
      });
    }

    rows.sort((a, b) => b.dateMs - a.dateMs);
    const bankDeposits = counterBankDeposits + managerBankDeposits;

    return {
      rows,
      totalSales: electronicSales + cashSales,
      electronicSales,
      cashSales,
      drawerExpenses,
      bankDeposits,
      managerApproved,
      managerPending,
      managerCashExp,
      managerBankDeposits,
      netCashWithManager: managerApproved - managerCashExp - managerBankDeposits,
      totalBankCredit: electronicSales + bankDeposits,
      netCashInDrawer:
        cashSales - drawerExpenses - counterBankDeposits - managerApproved - managerPending,
    };
  }, [
    bills,
    expenses,
    allDeposits,
    managerDepositsToBank,
    stmtPeriodType,
    stmtDate,
    stmtMonth,
    isCounterRole,
    activeCounterId,
    counterSlicer,
  ]);

  const handleExportStatementCsv = () => {
    const header = [
      'DateTime',
      'Particulars',
      'Mode',
      'CashDrawer',
      'BankAccount',
      'ManagerHandover',
      'Status',
    ];
    const lines = accountStatement.rows.map((r) => [
      formatDateTime(r.timestamp),
      `"${r.particulars.replace(/"/g, '""')}"`,
      r.modeLabel,
      r.cashDelta.toFixed(2),
      r.bankDelta.toFixed(2),
      r.managerDelta.toFixed(2),
      r.status,
    ]);
    const csv = [header.join(','), ...lines.map((l) => l.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fow-account-statement-${
      stmtPeriodType === 'daily' ? stmtDate : stmtMonth
    }.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast('Account statement exported to CSV');
  };

  const shiftCashEntries = useMemo(
    () =>
      allDeposits.filter(
        (d) => new Date(d.timestamp).getTime() >= shiftOpenedMs
      ),
    [allDeposits, shiftOpenedMs]
  );

  const shiftDeposits = useMemo(
    () =>
      shiftCashEntries.filter(
        (d) => (d.type || 'Deposit') === 'Deposit' && d.status !== 'Rejected'
      ),
    [shiftCashEntries]
  );

  const shiftCashReceived = useMemo(
    () => shiftCashEntries.filter((d) => d.type === 'Received'),
    [shiftCashEntries]
  );

  const totalDeposits = shiftDeposits.reduce((s, d) => s + d.amount, 0);
  const totalCashReceived = shiftCashReceived.reduce((s, d) => s + d.amount, 0);

  const netProfit = stats.totalSales - totalGst - totalCogs - totalExpenses;
  const expectedDrawerCash =
    shift.openingCash +
    shiftCashSales +
    totalCashReceived -
    shiftDrawerExpenses -
    totalDeposits;
  const canDepositFromDrawer = expectedDrawerCash > 0.009;

  const handleAddDeposit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canDepositFromDrawer) {
      onShowToast('Cash drawer is ₹0.00 — no cash available to deposit.');
      return;
    }
    const amt = parseFloat(depositAmount);
    if (!(amt > 0)) return;
    if (amt > expectedDrawerCash + 0.01) {
      onShowToast(`Cannot deposit more than drawer balance (${formatCurrency(expectedDrawerCash)}).`);
      return;
    }
    addCashDeposit({
      to: depositTo,
      amount: amt,
      note: depositNote.trim() || undefined,
      type: 'Deposit',
    });
    onShowToast(`Cash ₹${amt} deposited to ${depositTo}`);
    setDepositAmount('');
    setDepositNote('');
  };

  const handleAddCashReceived = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(recdAmount);
    if (!(amt > 0)) return;
    addCashDeposit({
      to: recdFrom,
      amount: amt,
      note: recdNote.trim() || undefined,
      type: 'Received',
    });
    onShowToast(`Cash Recd ₹${amt} from ${recdFrom}`);
    setRecdAmount('');
    setRecdNote('');
  };

  const canManagerDepositBank = managerCashSummary.cashWithManager > 0.009;

  const handleManagerBankDeposit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManagerDepositBank) {
      onShowToast('Cash with Manager is ₹0.00 — no cash available to deposit.');
      return;
    }
    const amt = parseFloat(mgrBankAmount);
    if (!(amt > 0)) return;
    if (amt > managerCashSummary.cashWithManager + 0.01) {
      onShowToast(
        `Cannot deposit more than Cash with Manager (${formatCurrency(managerCashSummary.cashWithManager)}).`
      );
      return;
    }
    addCashDeposit({
      to: 'Bank',
      source: 'Manager',
      amount: amt,
      note: mgrBankNote.trim() || undefined,
    });
    onShowToast(`Manager deposited ₹${amt} to Bank`);
    setMgrBankAmount('');
    setMgrBankNote('');
  };

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(expAmount);
    if (!expTitle.trim() || !(amt > 0)) return;
    if (expPaidBy === 'Manager Cash' && amt > managerCashSummary.cashWithManager + 0.01) {
      onShowToast(
        `Insufficient Manager Cash (${formatCurrency(managerCashSummary.cashWithManager)}). Use Self Paid instead.`
      );
      return;
    }
    addExpense({
      counterId: isManager ? 'manager' : activeCounterId,
      title: expTitle.trim(),
      amount: amt,
      purchaseBillNo: expBillNo.trim() || undefined,
      billImage: expBillImage || undefined,
      paidBy: expPaidBy,
    });
    onShowToast(`Expense logged: ${expTitle} ₹${amt} (${expPaidBy})`);
    setExpTitle('');
    setExpAmount('');
    setExpBillNo('');
    setExpBillImage('');
  };

  const handleExportCsv = () => {
    const headers = [
      'Bill No',
      'Date Time',
      'Customer Name',
      'Customer Mobile',
      'Channel',
      'Payment Modes',
      'Subtotal',
      'GST',
      'Grand Total',
      'Status',
    ];
    const rows = filteredBills.map((b) => [
      b.billNo,
      formatDateTime(b.createdAt),
      b.customerName || '',
      b.customerPhone || '',
      isOnlineBill(b) ? 'Online' : 'Offline Counter',
      b.payments.map((p) => `${p.mode}:${p.amount}`).join(' | '),
      b.subtotal.toFixed(2),
      (b.cgstAmount + b.sgstAmount).toFixed(2),
      b.grandTotal.toFixed(2),
      b.status,
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `food-on-wheels-orders-${period}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast(`Exported ${filteredBills.length} bill(s) to CSV`);
  };

  const handleConfirmVoid = async () => {
    if (!voidTarget) return;
    if (!voidReason.trim()) {
      setError('Please enter a void reason.');
      return;
    }
    if (role === 'Counter' && !(await verifyManagerPin(pin))) {
      setError('A valid Manager PIN is required.');
      return;
    }
    voidBill(voidTarget.id, voidReason.trim());
    onShowToast(`${voidTarget.billNo} voided & recipe stock restored.`);
    setVoidTarget(null);
    setVoidReason('');
    setPin('');
    setError('');
  };

  return (
    <div className="page-container full-width">
      <div className="sales-summary-layout">
        {/* Main Area: Header, KPIs & Sales Summary Table */}
        <div className="sales-summary-main">
          <div className="page-header">
            <div>
              <h2>Sales Summary</h2>
              <p className="muted">
                Sales Summary Table, Payment Modes, Account Statement, Local Expenses &amp; Cash Drawer.
              </p>
            </div>
            <div className="row-actions" style={{ flexWrap: 'wrap' }}>
              <div className="period-tabs">
                <button
                  className={`period-tab ${summaryView === 'bills' ? 'active' : ''}`}
                  onClick={() => setSummaryView('bills')}
                >
                  Bills &amp; Sales
                </button>
                <button
                  className={`period-tab ${summaryView === 'statement' ? 'active' : ''}`}
                  onClick={() => setSummaryView('statement')}
                >
                  Account Statement
                </button>
              </div>
              {summaryView === 'bills' ? (
                <>
                  <div className="period-tabs">
                    {(
                      [
                        ['day', 'Today'],
                        ['week', 'Weekly'],
                        ['month', 'Monthly'],
                        ['year', 'Annually'],
                        ['all', 'All Time'],
                      ] as [PeriodFilter, string][]
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        className={`period-tab ${period === key ? 'active' : ''}`}
                        onClick={() => setPeriod(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <button className="btn btn-secondary btn-sm" onClick={handleExportCsv}>
                    <Download size={14} /> Export CSV
                  </button>
                </>
              ) : (
                <>
                  <div className="period-tabs">
                    <button
                      className={`period-tab ${stmtPeriodType === 'daily' ? 'active' : ''}`}
                      onClick={() => setStmtPeriodType('daily')}
                    >
                      Daily
                    </button>
                    <button
                      className={`period-tab ${stmtPeriodType === 'monthly' ? 'active' : ''}`}
                      onClick={() => setStmtPeriodType('monthly')}
                    >
                      Monthly
                    </button>
                  </div>
                  {stmtPeriodType === 'daily' ? (
                    <input
                      type="date"
                      className="input input-sm"
                      style={{ width: 145 }}
                      value={stmtDate}
                      onChange={(e) => setStmtDate(e.target.value)}
                    />
                  ) : (
                    <input
                      type="month"
                      className="input input-sm"
                      style={{ width: 150 }}
                      value={stmtMonth}
                      onChange={(e) => setStmtMonth(e.target.value)}
                    />
                  )}
                  <button className="btn btn-secondary btn-sm" onClick={handleExportStatementCsv}>
                    <Download size={14} /> Export Statement
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Counter Slicer + Shift of the Day (visible in both Bills & Sales and Account Statement) */}
          <div
            className="row-actions"
            style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}
          >
            {isCounterRole ? (
              <span className="pill pill-blue">
                Counter Bills:{' '}
                {locations.find((l) => l.id === activeCounterId)?.name || activeCounterId}
              </span>
            ) : (
              <div className="category-pills">
                <button
                  className={`cat-pill ${counterSlicer === 'All' ? 'active' : ''}`}
                  onClick={() => setCounterSlicer('All')}
                >
                  All Counters
                </button>
                {locations
                  .filter(
                    (l) =>
                      l.type === 'Counter' &&
                      (!allowedCounterIds || allowedCounterIds.includes(l.id))
                  )
                  .map((c) => {
                    const cPaid = bills.filter(
                      (b) => b.status === 'Paid' && (b.counterId || 'counter-a') === c.id
                    );
                    const cAmt = cPaid.reduce((s, b) => s + b.grandTotal, 0);
                    return (
                      <button
                        key={c.id}
                        className={`cat-pill ${counterSlicer === c.id ? 'active' : ''}`}
                        onClick={() => setCounterSlicer(c.id)}
                      >
                        {c.name} ({cPaid.length} • {formatCurrency(cAmt)})
                      </button>
                    );
                  })}
              </div>
            )}

            {(() => {
              const todayKey = new Date().toISOString().slice(0, 10);
              const shiftNumberToday = Math.max(
                1,
                auditLogs.filter(
                  (a) =>
                    a.action === 'Shift Opened' &&
                    a.timestamp.slice(0, 10) === todayKey
                ).length
              );
              return (
                <div className="row-actions" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${shift.isOpen ? 'btn-success' : 'btn-secondary'}`}
                    onClick={() => {
                      setShowCashDrawer(true);
                      setTimeout(() => {
                        cashDrawerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        shiftInputRef.current?.focus();
                      }, 0);
                    }}
                    title="Jump to Cash Drawer Shift Controls"
                  >
                    <Clock size={13} />
                    Shift #{shiftNumberToday} • {shift.isOpen ? 'Open' : 'Closed'}
                    {shift.openedBy ? ` • ${shift.openedBy}` : ''}
                  </button>
                  {!isManager && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setShowCashDrawer(true);
                        setTimeout(() => {
                          cashDrawerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          shiftInputRef.current?.focus();
                        }, 0);
                      }}
                    >
                      {shift.isOpen ? 'Close Shift' : 'Open Next Shift'}
                    </button>
                  )}
                  {shift.openedAt && (
                    <span className="pill pill-slate">
                      Opened {formatDateTime(shift.openedAt)}
                    </span>
                  )}
                </div>
              );
            })()}
          </div>

          {summaryView === 'statement' ? (
            <div className="stack-md">
              <div
                className="card"
                style={{
                  padding: '10px 14px',
                  background: 'linear-gradient(135deg, #f8fafc 0%, #eff6ff 100%)',
                  border: '1px solid #bfdbfe',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div>
                  <div className="muted" style={{ fontSize: 11 }}>
                    Total Sale Reconciliation ({stmtPeriodType === 'daily' ? stmtDate : stmtMonth})
                  </div>
                  <div style={{ fontSize: 20, fontWeight: 600, color: '#0f172a' }}>
                    Total Sale: {formatCurrency(accountStatement.totalSales)}
                  </div>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 12 }}>
                  <span className="pill pill-blue">
                    Electronic: {formatCurrency(accountStatement.electronicSales)}
                  </span>
                  <span className="muted">+</span>
                  <span className="pill pill-green">
                    Bank Deposit: {formatCurrency(accountStatement.bankDeposits)}
                  </span>
                  <span className="muted">+</span>
                  <span className="pill pill-amber">
                    To Manager: {formatCurrency(accountStatement.managerApproved + accountStatement.managerPending)}
                  </span>
                  {accountStatement.drawerExpenses > 0 && (
                    <>
                      <span className="muted">+</span>
                      <span className="pill pill-red">
                        Drawer Exp: {formatCurrency(accountStatement.drawerExpenses)}
                      </span>
                    </>
                  )}
                  <span className="muted">+</span>
                  <span className="pill pill-slate">
                    Cash Drawer: {formatCurrency(accountStatement.netCashInDrawer)}
                  </span>
                  <span className="muted">=</span>
                  <span className="pill pill-green">
                    ✓ {formatCurrency(
                      accountStatement.electronicSales +
                        accountStatement.bankDeposits +
                        accountStatement.managerApproved +
                        accountStatement.managerPending +
                        accountStatement.drawerExpenses +
                        accountStatement.netCashInDrawer
                    )}
                  </span>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                  gap: 12,
                }}
              >
                <button
                  type="button"
                  className="card kpi-card"
                  style={{
                    textAlign: 'left',
                    cursor: 'pointer',
                    borderColor: stmtFilter === 'electronic' ? '#2563eb' : undefined,
                    background: stmtFilter === 'electronic' ? '#eff6ff' : undefined,
                  }}
                  onClick={() =>
                    setStmtFilter((f) => (f === 'electronic' ? 'all' : 'electronic'))
                  }
                >
                  <div className="muted">Electronic Direct (Account)</div>
                  <div className="kpi-value" style={{ color: '#2563eb' }}>
                    {formatCurrency(accountStatement.electronicSales)}
                  </div>
                  <div className="muted" style={{ fontSize: 11.5 }}>
                    UPI + Card + Online {stmtFilter === 'electronic' ? '• Filtered' : ''}
                  </div>
                </button>
                <button
                  type="button"
                  className="card kpi-card"
                  style={{
                    textAlign: 'left',
                    cursor: 'pointer',
                    borderColor: stmtFilter === 'cash' ? '#0f172a' : undefined,
                    background: stmtFilter === 'cash' ? '#f1f5f9' : undefined,
                  }}
                  onClick={() =>
                    setStmtFilter((f) => (f === 'cash' ? 'all' : 'cash'))
                  }
                >
                  <div className="muted">Cash Sales (Drawer)</div>
                  <div className="kpi-value">
                    {formatCurrency(accountStatement.cashSales)}
                  </div>
                  <div className="muted" style={{ fontSize: 11.5 }}>
                    Expenses: -{formatCurrency(accountStatement.drawerExpenses)}{' '}
                    {stmtFilter === 'cash' ? '• Filtered' : ''}
                  </div>
                </button>
                <button
                  type="button"
                  className="card kpi-card"
                  style={{
                    textAlign: 'left',
                    cursor: 'pointer',
                    borderColor: stmtFilter === 'bank' ? '#16a34a' : undefined,
                    background: stmtFilter === 'bank' ? '#ecfdf5' : undefined,
                  }}
                  onClick={() =>
                    setStmtFilter((f) => (f === 'bank' ? 'all' : 'bank'))
                  }
                >
                  <div className="muted">Total Bank / Account Credit</div>
                  <div className="kpi-value text-green">
                    {formatCurrency(accountStatement.totalBankCredit)}
                  </div>
                  <div className="muted" style={{ fontSize: 11.5 }}>
                    Electronic + Bank Deposit ({formatCurrency(accountStatement.bankDeposits)}){' '}
                    {stmtFilter === 'bank' ? '• Filtered' : ''}
                  </div>
                </button>
                <button
                  type="button"
                  className="card kpi-card"
                  style={{
                    textAlign: 'left',
                    cursor: 'pointer',
                    borderColor: stmtFilter === 'manager' ? '#d97706' : undefined,
                    background: stmtFilter === 'manager' ? '#fffbeb' : undefined,
                  }}
                  onClick={() =>
                    setStmtFilter((f) => (f === 'manager' ? 'all' : 'manager'))
                  }
                >
                  <div className="muted">Cash with Manager (Period)</div>
                  <div className="kpi-value" style={{ color: '#d97706' }}>
                    {formatCurrency(accountStatement.netCashWithManager)}
                  </div>
                  <div className="muted" style={{ fontSize: 11.5 }}>
                    Accepted: {formatCurrency(accountStatement.managerApproved)} • Exp:{' '}
                    {formatCurrency(accountStatement.managerCashExp)} • Bank:{' '}
                    {formatCurrency(accountStatement.managerBankDeposits)} • Bal:{' '}
                    {formatCurrency(Math.max(0, managerCashSummary.cashWithManager))}{' '}
                    {stmtFilter === 'manager' ? '• Filtered' : ''}
                  </div>
                </button>
              </div>

              {stmtFilter !== 'all' && (
                <div className="row-actions" style={{ justifyContent: 'space-between' }}>
                  <span className="pill pill-blue">
                    Filter active: {stmtFilter.toUpperCase()}
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setStmtFilter('all')}
                  >
                    Show All Transactions
                  </button>
                </div>
              )}

              <div className="card table-card">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date &amp; Time</th>
                      <th>Particulars</th>
                      <th>Mode</th>
                      <th align="right">Cash Drawer</th>
                      <th align="right">Bank / Account</th>
                      <th align="right">Manager</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const visibleRows = accountStatement.rows.filter((r) => {
                        if (stmtFilter === 'electronic') {
                          return r.bankDelta > 0 && r.modeLabel !== 'Cash → Bank';
                        }
                        if (stmtFilter === 'cash') return r.cashDelta !== 0;
                        if (stmtFilter === 'bank') return r.bankDelta > 0;
                        if (stmtFilter === 'manager') return r.managerDelta !== 0;
                        return true;
                      });
                      if (visibleRows.length === 0) {
                        return (
                          <tr>
                            <td colSpan={7} className="muted" style={{ textAlign: 'center', padding: 28 }}>
                              No transactions for this {stmtPeriodType === 'daily' ? 'day' : 'month'}
                              {stmtFilter !== 'all' ? ` (${stmtFilter})` : ''}.
                            </td>
                          </tr>
                        );
                      }
                      return visibleRows.map((r) => (
                        <tr key={r.id}>
                          <td className="muted" style={{ whiteSpace: 'nowrap' }}>
                            {formatDateTime(r.timestamp)}
                          </td>
                          <td>{r.particulars}</td>
                          <td>
                            <span className="pill pill-slate">{r.modeLabel}</span>
                          </td>
                          <td
                            align="right"
                            className={
                              r.cashDelta > 0 ? 'text-green' : r.cashDelta < 0 ? 'text-red' : 'muted'
                            }
                          >
                            {r.cashDelta === 0
                              ? '—'
                              : `${r.cashDelta > 0 ? '+' : ''}${formatCurrency(r.cashDelta)}`}
                          </td>
                          <td
                            align="right"
                            className={r.bankDelta > 0 ? 'text-green' : 'muted'}
                          >
                            {r.bankDelta === 0 ? '—' : `+${formatCurrency(r.bankDelta)}`}
                          </td>
                          <td
                            align="right"
                            className={
                              r.managerDelta > 0
                                ? 'text-amber'
                                : r.managerDelta < 0
                                  ? 'text-red'
                                  : 'muted'
                            }
                          >
                            {r.managerDelta === 0
                              ? '—'
                              : `${r.managerDelta > 0 ? '+' : ''}${formatCurrency(r.managerDelta)}`}
                          </td>
                          <td>
                            <span className={`pill ${r.pillClass}`}>{r.status}</span>
                          </td>
                        </tr>
                      ));
                    })()}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
          <>
          {/* Dynamic KPI Cards */}
          <div className="kpi-grid">
            <div className="card kpi-card">
              <div className="muted">Sales ({stats.paidCount} bills)</div>
              <div className="kpi-value">{formatCurrency(stats.totalSales)}</div>
            </div>
            <div className="card kpi-card">
              <div className="muted">Daily Expenses (Cash + Self)</div>
              <div className="kpi-value text-red">
                {formatCurrency(totalExpenses)}
              </div>
            </div>
            {!isCounterRole && (
              <div className="card kpi-card">
                <div className="muted" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <span>Net Profit (Est.)</span>
                  {isDedicatedManager && netProfitUnlocked && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '2px 6px', fontSize: 11 }}
                      onClick={() => setNetProfitUnlocked(false)}
                      title="Lock Net Profit"
                    >
                      <Lock size={12} /> Hide
                    </button>
                  )}
                </div>
                {isDedicatedManager && !netProfitUnlocked ? (
                  netProfitPromptOpen ? (
                    <form onSubmit={handleUnlockNetProfit} style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          type="password"
                          className="input input-sm"
                          placeholder="Enter password"
                          value={netProfitPwd}
                          onChange={(e) => setNetProfitPwd(e.target.value)}
                          autoFocus
                        />
                        <button type="submit" className="btn btn-primary btn-sm">
                          Unlock
                        </button>
                      </div>
                      {netProfitErr && (
                        <span className="error-text" style={{ fontSize: 11 }}>
                          {netProfitErr}
                        </span>
                      )}
                    </form>
                  ) : (
                    <div style={{ marginTop: 6 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setNetProfitErr('');
                          setNetProfitPwd('');
                          setNetProfitPromptOpen(true);
                        }}
                      >
                        <Lock size={13} /> Unlock with Password
                      </button>
                    </div>
                  )
                ) : (
                  <div
                    className={`kpi-value ${netProfit >= 0 ? 'text-green' : 'text-red'}`}
                  >
                    {formatCurrency(netProfit)}
                  </div>
                )}
              </div>
            )}
            <div className="card kpi-card">
              <div className="muted">Avg Bill • Offline / Online</div>
              <div className="kpi-value" style={{ fontSize: 17 }}>
                {formatCurrency(stats.avgBill)}
              </div>
              <div className="muted" style={{ fontSize: 11.5 }}>
                Counter {formatCurrency(stats.offlineSales)} • Online{' '}
                {formatCurrency(stats.onlineSales)}
              </div>
            </div>
          </div>

          {/* Multi-Filter Search Toolbar + Payment Mode Split */}
          <div className="stock-toolbar" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div className="search-box" style={{ minWidth: 260, flex: '1 1 260px' }}>
              <Search size={15} />
              <input
                type="text"
                placeholder="Search Customer Mobile, Name, or Bill No..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="category-pills" style={{ flexWrap: 'wrap' }}>
              {(['Cash', 'UPI', 'Card', 'Website', 'Swiggy', 'Zomato', 'NCV'] as PaymentMode[]).map(
                (m) => (
                  <button
                    key={m}
                    className={`cat-pill ${modeFilter === m ? 'active' : ''}`}
                    onClick={() => setModeFilter(modeFilter === m ? 'All' : m)}
                    title={`Filter by ${m}`}
                  >
                    {m === 'NCV' ? (
                      <>
                        NCV ({stats.ncvCount}):{' '}
                        <strong>{formatCurrency(stats.ncvOriginalValue)}</strong>
                      </>
                    ) : (
                      <>
                        {m}: <strong>{formatCurrency(stats.byMode[m])}</strong>
                      </>
                    )}
                  </button>
                )
              )}
            </div>

            <div className="row-actions" style={{ flexWrap: 'wrap' }}>
              <div className="category-pills">
                {(['All', 'Offline', 'Online'] as ChannelFilter[]).map((ch) => (
                  <button
                    key={ch}
                    className={`cat-pill ${channelFilter === ch ? 'active' : ''}`}
                    onClick={() => setChannelFilter(ch)}
                  >
                    {ch === 'Offline'
                      ? 'Offline Counter'
                      : ch === 'Online'
                      ? 'Online Orders'
                      : 'All Channels'}
                  </button>
                ))}
              </div>

              <div className="category-pills">
                {(['All', 'Paid', 'Voided'] as const).map((st) => (
                  <button
                    key={st}
                    className={`cat-pill ${statusFilter === st ? 'active' : ''}`}
                    onClick={() => setStatusFilter(st)}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* NCV Bill Summary (Staff & Reason Breakdown) */}
          {stats.ncvCount > 0 && (
            <div
              className="card pad-md"
              style={{
                border: '1.5px solid #fdba74',
                background: 'linear-gradient(135deg, #fffbeb 0%, #fff7ed 100%)',
                marginBottom: 14,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 10,
                  marginBottom: 10,
                }}
              >
                <div>
                  <strong style={{ fontSize: 15, color: '#9a3412' }}>
                    NCV Bill Summary (No Cost Value)
                  </strong>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {stats.ncvCount} NCV bill(s) • Menu value{' '}
                    <strong>{formatCurrency(stats.ncvOriginalValue)}</strong> billed at ₹0.00
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {stats.ncvByReason.map((r) => (
                    <span
                      key={r.reason}
                      className="pill pill-amber"
                      style={{ fontWeight: 700 }}
                    >
                      {r.reason}: {r.count} ({formatCurrency(r.value)})
                    </span>
                  ))}
                </div>
              </div>

              {stats.ncvByStaff.length > 0 && (
                <div>
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em',
                      color: '#9a3412',
                      marginBottom: 6,
                    }}
                  >
                    Staff-wise NCV Record
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {stats.ncvByStaff.map((st) => (
                      <div
                        key={st.name}
                        style={{
                          background: '#ffffff',
                          border: '1px solid #fed7aa',
                          borderRadius: 10,
                          padding: '6px 12px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          fontSize: 12.5,
                        }}
                      >
                        <strong style={{ color: '#0f172a' }}>{st.name}</strong>
                        <span className="pill pill-slate">{st.count} bill(s)</span>
                        <span className="muted">
                          Share: {formatCurrency(Math.round(st.value))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Main Sales Summary Table */}
          <div className="card table-card">
            <table className="data-table">
          <thead>
            <tr>
              <th>Bill No</th>
              <th>Date &amp; Time</th>
              <th>Customer</th>
              <th>Channel</th>
              <th>Items</th>
              <th>Payment</th>
              <th align="right">Total</th>
              <th>Status</th>
              <th align="right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredBills.length === 0 ? (
              <tr>
                <td colSpan={9} className="muted" style={{ textAlign: 'center', padding: 24 }}>
                  No bills match the selected filters.
                </td>
              </tr>
            ) : (
              filteredBills.map((b) => {
                const online = isOnlineBill(b);
                const isExpanded = expandedBillId === b.id;
                const totalQty = b.items.reduce((s, i) => s + i.qty, 0);

                return (
                  <React.Fragment key={b.id}>
                    <tr
                      className={`menu-table-row ${
                        b.status === 'Voided' ? 'row-muted' : ''
                      } ${isExpanded ? 'expanded' : ''}`}
                      onClick={() =>
                        setExpandedBillId(isExpanded ? null : b.id)
                      }
                    >
                      <td>
                        <strong>{b.billNo}</strong>
                        {b.tokenNo != null && (
                          <span className="pill pill-blue ml-xs" title="KOT Token Number">
                            #{String(b.tokenNo).padStart(2, '0')}
                          </span>
                        )}
                        {b.isNcv && (
                          <span
                            className="pill pill-amber ml-xs"
                            title={b.ncvReason || 'No Cost Value'}
                          >
                            NCV
                          </span>
                        )}
                        {!b.synced && (
                          <span className="pill pill-amber ml-xs">Offline</span>
                        )}
                      </td>
                      <td className="muted" style={{ whiteSpace: 'nowrap' }}>
                        {formatDate(b.createdAt)} •{' '}
                        {new Date(b.createdAt).toLocaleTimeString('en-IN', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td>
                        {b.customerName || b.customerPhone ? (
                          <div>
                            <strong>{b.customerName || 'Guest'}</strong>
                            {b.customerPhone && (
                              <div className="muted">{b.customerPhone}</div>
                            )}
                          </div>
                        ) : (
                          <span className="muted">Walk-in</span>
                        )}
                      </td>
                      <td>
                        <span
                          className={`pill ${online ? 'pill-blue' : 'pill-slate'}`}
                        >
                          {online ? (
                            <Globe size={11} className="inline-icon" />
                          ) : (
                            <Store size={11} className="inline-icon" />
                          )}{' '}
                          {online ? 'Online' : 'Counter'}
                        </span>
                      </td>
                      <td>
                        <span className="recipe-expand-pill">
                          {isExpanded ? (
                            <ChevronDown size={14} />
                          ) : (
                            <ChevronRight size={14} />
                          )}
                          {b.items.length} item(s) • {totalQty} qty
                        </span>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {b.payments
                          .map((p) =>
                            p.reference &&
                            (p.reference === 'PhonePe' || p.reference === 'GPay')
                              ? p.reference
                              : p.mode
                          )
                          .join(' + ')}
                        {b.isNcv && b.ncvStaffNames && b.ncvStaffNames.length > 0 && (
                          <div className="muted" style={{ fontSize: 11 }}>
                            Staff: {b.ncvStaffNames.join(', ')}
                          </div>
                        )}
                      </td>
                      <td align="right" style={{ whiteSpace: 'nowrap' }}>
                        <strong>{formatCurrency(b.grandTotal)}</strong>
                        {b.isNcv && (b.ncvOriginalTotal ?? 0) > 0 && (
                          <div className="muted" style={{ fontSize: 11 }}>
                            Menu: {formatCurrency(b.ncvOriginalTotal ?? 0)}
                          </div>
                        )}
                      </td>
                      <td>
                        <span
                          className={`pill ${
                            b.status === 'Paid' ? 'pill-green' : 'pill-red'
                          }`}
                        >
                          {b.status}
                        </span>
                      </td>
                      <td align="right" onClick={(e) => e.stopPropagation()}>
                        <div className="row-actions justify-end">
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => setReprintBill(b)}
                          >
                            <Printer size={14} /> Reprint
                          </button>
                          {b.status === 'Paid' && (
                            <button
                              className="btn btn-danger-outline btn-sm"
                              onClick={() => {
                                setVoidTarget(b);
                                setError('');
                              }}
                            >
                              <RotateCcw size={14} /> Void
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              className="btn btn-danger-outline btn-sm"
                              title="Delete bill permanently (Admin only)"
                              onClick={() => setDeleteTarget(b)}
                            >
                              <Trash2 size={14} /> Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="recipe-expand-row">
                        <td colSpan={9}>
                          <div className="expanded-bom-wrap">
                            <div className="expanded-bom-title">
                              Items in {b.billNo} • Cashier: {b.cashierName || b.cashierRole}
                              {b.voidReason ? ` • Voided: ${b.voidReason}` : ''}
                            </div>
                            <table className="data-table compact">
                              <thead>
                                <tr>
                                  <th>#</th>
                                  <th>Item</th>
                                  <th align="right">Qty</th>
                                  <th align="right">Unit Price</th>
                                  <th align="right">Line Total</th>
                                </tr>
                              </thead>
                              <tbody>
                                {b.items.map((it, idx) => (
                                  <tr key={idx}>
                                    <td>{idx + 1}</td>
                                    <td>
                                      <strong>{it.name}</strong>
                                      {it.modifiers.length > 0 && (
                                        <span className="muted ml-xs">
                                          (+{' '}
                                          {it.modifiers
                                            .map((m) => m.name)
                                            .join(', ')}
                                          )
                                        </span>
                                      )}
                                      {it.note && (
                                        <span className="text-amber ml-xs">
                                          [Note: {it.note}]
                                        </span>
                                      )}
                                    </td>
                                    <td align="right">{it.qty}</td>
                                    <td align="right">
                                      {formatCurrency(it.unitPrice)}
                                    </td>
                                    <td align="right">
                                      <strong>
                                        {formatCurrency(it.lineTotal)}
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
          </>
          )}
        </div>

        {/* Left Sidebar: Manager Cash Console, Local Expenses, Cash Drawer & Top Items */}
        <aside className="sales-summary-sidebar">
          {isManager && (
            <div className="card pad-md" style={{ borderColor: '#f59e0b' }}>
              <div
                className="row-actions"
                style={{ justifyContent: 'space-between', cursor: 'pointer' }}
                onClick={() => setShowManagerConsole((prev) => !prev)}
              >
                <h3 style={{ margin: 0 }}>Manager Cash Console</h3>
                <div className="row-actions" style={{ gap: 6 }}>
                  <span className="pill pill-amber">
                    {formatCurrency(managerCashSummary.cashWithManager)}
                  </span>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowManagerConsole((prev) => !prev);
                    }}
                    title={showManagerConsole ? 'Hide Manager Cash Console' : 'Expand Manager Cash Console'}
                    aria-label={showManagerConsole ? 'Hide Manager Cash Console' : 'Expand Manager Cash Console'}
                    aria-expanded={showManagerConsole}
                  >
                    {showManagerConsole ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>
                </div>
              </div>

              {showManagerConsole && (
              <div className="stack-md" style={{ marginTop: 12 }}>
              <div
                className="stack-xs"
                style={{
                  background: '#fffbeb',
                  border: '1px solid #fde68a',
                  borderRadius: 8,
                  padding: '10px 12px',
                }}
              >
                <div className="split-stat">
                  <span style={{ fontWeight: 700, color: '#92400e' }}>Cash with Manager</span>
                  <strong style={{ fontSize: 16, color: '#b45309' }}>
                    {formatCurrency(managerCashSummary.cashWithManager)}
                  </strong>
                </div>
                <div className="split-stat" style={{ fontSize: 12 }}>
                  <span className="muted">+ Accepted from Counters</span>
                  <strong>{formatCurrency(managerCashSummary.acceptedFromCounters)}</strong>
                </div>
                <div className="split-stat" style={{ fontSize: 12 }}>
                  <span className="muted">− Manager Expenses (Cash)</span>
                  <strong className="text-red">
                    -{formatCurrency(managerCashSummary.managerCashExpenses)}
                  </strong>
                </div>
                {managerCashSummary.managerSelfExpenses > 0 && (
                  <div className="split-stat" style={{ fontSize: 12 }}>
                    <span className="muted">Manager Self-Paid Expenses</span>
                    <span>{formatCurrency(managerCashSummary.managerSelfExpenses)}</span>
                  </div>
                )}
                <div className="split-stat" style={{ fontSize: 12 }}>
                  <span className="muted">− Deposited to Bank (Manager)</span>
                  <strong className="text-green">
                    -{formatCurrency(managerCashSummary.bankDepositedByManager)}
                  </strong>
                </div>
                {managerCashSummary.cashGivenToCounters > 0 && (
                  <div className="split-stat" style={{ fontSize: 12 }}>
                    <span className="muted">− Given to Counters</span>
                    <strong className="text-red">
                      -{formatCurrency(managerCashSummary.cashGivenToCounters)}
                    </strong>
                  </div>
                )}
              </div>

              <form
                onSubmit={handleManagerBankDeposit}
                className="stack-sm no-print"
                style={{
                  borderTop: '1px dashed var(--border)',
                  paddingTop: 10,
                  opacity: canManagerDepositBank ? 1 : 0.6,
                }}
              >
                <div className="muted" style={{ fontSize: 11.5, fontWeight: 700 }}>
                  {canManagerDepositBank
                    ? 'Deposit Manager Cash to Bank'
                    : 'Deposit to Bank (Disabled — Cash with Manager is ₹0.00)'}
                </div>
                <div className="grid-2">
                  <input
                    type="number"
                    className="input input-sm"
                    placeholder="Amount (₹)"
                    value={mgrBankAmount}
                    onChange={(e) => setMgrBankAmount(e.target.value)}
                    disabled={!canManagerDepositBank}
                    required
                  />
                  <input
                    className="input input-sm"
                    placeholder="Bank Ref / Note"
                    value={mgrBankNote}
                    onChange={(e) => setMgrBankNote(e.target.value)}
                    disabled={!canManagerDepositBank}
                  />
                </div>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={!canManagerDepositBank}
                >
                  <Plus size={14} /> Deposit to Bank
                </button>
              </form>
              </div>
              )}
            </div>
          )}

          <div className="card pad-md stack-md">
            <div className="row-actions" style={{ justifyContent: 'space-between' }}>
              <h3>{isManager ? `Expenses (${filteredExpenses.length})` : `Local Expenses (${filteredExpenses.length})`}</h3>
              {isManager && (
                <span className="pill pill-blue">Manager + Counter</span>
              )}
            </div>
            <form onSubmit={handleAddExpense} className="stack-sm no-print">
                <input
                  className="input input-sm"
                  placeholder="Expense / Purchase Item"
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                  required
                />
                <div className="grid-2">
                  <input
                    type="number"
                    className="input input-sm"
                    placeholder="Amount (₹)"
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    required
                  />
                  <input
                    className="input input-sm"
                    placeholder="Bill No (opt)"
                    value={expBillNo}
                    onChange={(e) => setExpBillNo(e.target.value)}
                  />
                </div>
                <div className="row-actions">
                  <select
                    className="input input-sm"
                    value={expPaidBy}
                    onChange={(e) =>
                      setExpPaidBy(e.target.value as ExpenseEntry['paidBy'])
                    }
                  >
                    {isManager ? (
                      <>
                        <option value="Manager Cash">Manager Cash</option>
                        <option value="Self Paid">Self Paid</option>
                      </>
                    ) : (
                      <>
                        <option value="Cash Drawer">Cash Drawer</option>
                        <option value="Self Paid">Self Paid</option>
                      </>
                    )}
                  </select>
                  <label
                    className="btn btn-secondary btn-sm upload-btn"
                    title="Upload Purchase Bill Photo"
                  >
                    <ImagePlus size={14} /> {expBillImage ? '✓' : 'Photo'}
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      hidden
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === 'string') {
                            setExpBillImage(reader.result);
                          }
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                  </label>
                  <button type="submit" className="btn btn-primary btn-sm">
                    <Plus size={14} /> Add
                  </button>
                </div>
              </form>

            <div className="stack-sm">
              {filteredExpenses.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>
                  No local expenses recorded for this period.
                </p>
              ) : (
                filteredExpenses.map((ex) => (
                  <div key={ex.id} className="stack-xs" style={{ borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
                    {editingExpId === ex.id ? (
                      <div className="stack-xs no-print">
                        <input
                          className="input input-sm"
                          value={editExpTitle}
                          onChange={(e) => setEditExpTitle(e.target.value)}
                          placeholder="Title"
                        />
                        <div className="grid-2">
                          <input
                            type="number"
                            className="input input-sm"
                            value={editExpAmount}
                            onChange={(e) => setEditExpAmount(e.target.value)}
                            placeholder="Amount"
                          />
                          <input
                            className="input input-sm"
                            value={editExpBillNo}
                            onChange={(e) => setEditExpBillNo(e.target.value)}
                            placeholder="Bill No"
                          />
                        </div>
                        <div className="row-actions" style={{ gap: 4 }}>
                          <select
                            className="input input-sm"
                            value={editExpPaidBy}
                            onChange={(e) => setEditExpPaidBy(e.target.value as ExpenseEntry['paidBy'])}
                          >
                            <option value="Cash Drawer">Cash Drawer</option>
                            <option value="Manager Cash">Manager Cash</option>
                            <option value="Self Paid">Self Paid</option>
                          </select>
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            onClick={() => {
                              const amt = parseFloat(editExpAmount);
                              if (!editExpTitle.trim() || !(amt > 0)) return;
                              editExpense(ex.id, {
                                title: editExpTitle,
                                amount: amt,
                                paidBy: editExpPaidBy,
                                purchaseBillNo: editExpBillNo,
                              });
                              setEditingExpId(null);
                              onShowToast('Expense updated');
                            }}
                            title="Save"
                          >
                            <Check size={12} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setEditingExpId(null)}
                            title="Cancel"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="split-stat" style={{ alignItems: 'center' }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 13 }}>{ex.title}</div>
                          <div className="muted" style={{ fontSize: 11.5 }}>
                            {ex.paidBy}
                            {ex.purchaseBillNo ? ` • ${ex.purchaseBillNo}` : ''}
                          </div>
                          {ex.editedBy && ex.editedAt && (
                            <div className="muted" style={{ fontSize: 10.5, color: '#b45309' }}>
                              Edited by {ex.editedBy} • {formatDateTime(ex.editedAt)}
                            </div>
                          )}
                        </div>
                        <div className="row-actions" style={{ gap: 4, flexShrink: 0 }}>
                          {ex.billImage && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setPreviewBillImg(ex.billImage!)}
                              title="View Bill Photo"
                            >
                              <Eye size={12} />
                            </button>
                          )}
                          <strong className="text-red">{formatCurrency(ex.amount)}</strong>
                          {isAdmin && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm no-print"
                              onClick={() => {
                                setEditingExpId(ex.id);
                                setEditExpTitle(ex.title);
                                setEditExpAmount(String(ex.amount));
                                setEditExpPaidBy(ex.paidBy);
                                setEditExpBillNo(ex.purchaseBillNo || '');
                              }}
                              title="Edit Expense (Admin)"
                            >
                              <Pencil size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          <div ref={cashDrawerRef} className="card pad-md">
            <div
              className="row-actions"
              style={{ justifyContent: 'space-between', cursor: 'pointer' }}
              onClick={() => setShowCashDrawer((prev) => !prev)}
            >
              <h3>Cash Drawer</h3>
              <div className="row-actions" style={{ gap: 6 }}>
                {isManager && <span className="pill pill-slate">Read-Only</span>}
                <button
                  type="button"
                  className="icon-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowCashDrawer((prev) => !prev);
                  }}
                  title={showCashDrawer ? 'Hide Cash Drawer' : 'Show Cash Drawer'}
                  aria-label={showCashDrawer ? 'Hide Cash Drawer' : 'Show Cash Drawer'}
                  aria-expanded={showCashDrawer}
                >
                  {showCashDrawer ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
              </div>
            </div>
            {showCashDrawer && (
              <div className="stack-sm" style={{ marginTop: 10 }}>
              {hasMultipleCounterManagers &&
                (shift.handedOverBy || shift.closedBy || shift.takenOverBy || shift.openedBy) && (
                <div
                  className="stack-xs"
                  style={{
                    background: '#f8fafc',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    padding: '6px 10px',
                    fontSize: 12,
                  }}
                >
                  {(shift.handedOverBy || shift.closedBy) && (
                    <div className="split-stat">
                      <span className="muted">Handed Over By</span>
                      <strong>{shift.handedOverBy || shift.closedBy}</strong>
                    </div>
                  )}
                  {(shift.takenOverBy || shift.openedBy) && (
                    <div className="split-stat">
                      <span className="muted">Taken Over By</span>
                      <strong>{shift.takenOverBy || shift.openedBy}</strong>
                    </div>
                  )}
                </div>
              )}
              <div className="split-stat">
                <span>Opening Balance</span>
                <strong>{formatCurrency(shift.openingCash)}</strong>
              </div>
              <div className="split-stat">
                <span>+ Cash Sales (This Shift)</span>
                <strong>{formatCurrency(shiftCashSales)}</strong>
              </div>
              {totalCashReceived > 0 && (
                <div className="split-stat">
                  <span>+ Cash Recd (Manager / Bank)</span>
                  <strong className="text-green">+{formatCurrency(totalCashReceived)}</strong>
                </div>
              )}
              <div className="split-stat">
                <span>− Drawer Expenses (This Shift)</span>
                <strong className="text-red">-{formatCurrency(shiftDrawerExpenses)}</strong>
              </div>
              <div className="split-stat">
                <span>− Cash Deposit (Manager / Bank)</span>
                <strong className="text-red">-{formatCurrency(totalDeposits)}</strong>
              </div>
              <div className="split-stat">
                <span>Expected Closing</span>
                <strong>{formatCurrency(expectedDrawerCash)}</strong>
              </div>

              {shift.isOpen && !isManager && (
                <>
                  <form
                    onSubmit={handleAddDeposit}
                    className="stack-sm no-print"
                    style={{
                      borderTop: '1px dashed var(--border)',
                      paddingTop: 10,
                      marginTop: 4,
                      opacity: canDepositFromDrawer ? 1 : 0.6,
                    }}
                  >
                    <div className="muted" style={{ fontSize: 11.5, fontWeight: 700 }}>
                      {canDepositFromDrawer
                        ? 'Cash Deposit (To Manager / Bank)'
                        : 'Cash Deposit (Disabled — Drawer is ₹0.00)'}
                    </div>
                    <div className="grid-2">
                      <select
                        className="input input-sm"
                        value={depositTo}
                        onChange={(e) => setDepositTo(e.target.value as 'Manager' | 'Bank')}
                        disabled={!canDepositFromDrawer}
                      >
                        <option value="Manager">Deposit to Manager</option>
                        <option value="Bank">Deposit to Bank</option>
                      </select>
                      <input
                        type="number"
                        className="input input-sm"
                        placeholder="Amount (₹)"
                        value={depositAmount}
                        onChange={(e) => setDepositAmount(e.target.value)}
                        disabled={!canDepositFromDrawer}
                        required
                      />
                    </div>
                    <div className="row-actions">
                      <input
                        className="input input-sm"
                        placeholder="Ref / Note (optional)"
                        value={depositNote}
                        onChange={(e) => setDepositNote(e.target.value)}
                        disabled={!canDepositFromDrawer}
                      />
                      <button
                        type="submit"
                        className="btn btn-secondary btn-sm"
                        disabled={!canDepositFromDrawer}
                      >
                        <Plus size={14} /> Deposit
                      </button>
                    </div>
                  </form>

                  <form
                    onSubmit={handleAddCashReceived}
                    className="stack-sm no-print"
                    style={{ borderTop: '1px dashed var(--border)', paddingTop: 10, marginTop: 4 }}
                  >
                    <div className="muted" style={{ fontSize: 11.5, fontWeight: 700 }}>
                      Cash Received (From Manager / Bank)
                    </div>
                    <div className="grid-2">
                      <select
                        className="input input-sm"
                        value={recdFrom}
                        onChange={(e) => setRecdFrom(e.target.value as 'Manager' | 'Bank')}
                      >
                        <option value="Manager">Cash Recd from Manager</option>
                        <option value="Bank">Cash Recd from Bank</option>
                      </select>
                      <input
                        type="number"
                        className="input input-sm"
                        placeholder="Amount (₹)"
                        value={recdAmount}
                        onChange={(e) => setRecdAmount(e.target.value)}
                        required
                      />
                    </div>
                    <div className="row-actions">
                      <input
                        className="input input-sm"
                        placeholder="Ref / Note (optional)"
                        value={recdNote}
                        onChange={(e) => setRecdNote(e.target.value)}
                      />
                      <button type="submit" className="btn btn-primary btn-sm">
                        <Plus size={14} /> Receive
                      </button>
                    </div>
                  </form>
                </>
              )}

              {(() => {
                const drawerEntries = isAdmin
                  ? shift.deposits || []
                  : allDeposits.filter(
                      (d) =>
                        (d.type || 'Deposit') === 'Deposit' &&
                        d.to === 'Manager' &&
                        ((d.status || 'Approved') === 'Pending' ||
                          (d.status === 'Rejected' &&
                            new Date(d.timestamp).getTime() >= shiftOpenedMs))
                    );
                if (drawerEntries.length === 0) return null;
                return (
                <div className="stack-sm" style={{ borderTop: '1px dashed var(--border)', paddingTop: 8 }}>
                  <div className="muted" style={{ fontSize: 11.5, fontWeight: 700 }}>
                    {isAdmin
                      ? `Cash Entries — Admin (${drawerEntries.length})`
                      : `Manager Handover Approvals (${drawerEntries.length})`}
                  </div>
                  <div className="stack-sm" style={{ maxHeight: 240, overflowY: 'auto' }}>
                    {drawerEntries.map((d) => {
                      const depStatus = d.status || 'Approved';
                      const isRecd = d.type === 'Received';
                      const isPendingMgr =
                        !isRecd && d.to === 'Manager' && depStatus === 'Pending';
                      return (
                        <div key={d.id} className="stack-xs" style={{ fontSize: 12, borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
                          {editingDepId === d.id ? (
                            <div className="stack-xs no-print">
                              <div className="grid-2">
                                <select
                                  className="input input-sm"
                                  value={editDepTo}
                                  onChange={(e) => setEditDepTo(e.target.value as 'Manager' | 'Bank')}
                                >
                                  <option value="Manager">Manager</option>
                                  <option value="Bank">Bank</option>
                                </select>
                                <input
                                  type="number"
                                  className="input input-sm"
                                  value={editDepAmount}
                                  onChange={(e) => setEditDepAmount(e.target.value)}
                                />
                              </div>
                              <div className="row-actions" style={{ gap: 4 }}>
                                <input
                                  className="input input-sm"
                                  placeholder="Note"
                                  value={editDepNote}
                                  onChange={(e) => setEditDepNote(e.target.value)}
                                />
                                <button
                                  type="button"
                                  className="btn btn-success btn-sm"
                                  onClick={() => {
                                    const amt = parseFloat(editDepAmount);
                                    if (!(amt > 0)) return;
                                    editCashDeposit(d.id, {
                                      amount: amt,
                                      to: editDepTo,
                                      note: editDepNote,
                                    });
                                    setEditingDepId(null);
                                    onShowToast('Cash entry updated');
                                  }}
                                >
                                  <Check size={12} />
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => setEditingDepId(null)}
                                >
                                  <X size={12} />
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="split-stat" style={{ alignItems: 'center', gap: 8 }}>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                                  <span className={`pill ${isRecd ? 'pill-blue' : 'pill-amber'}`}>
                                    {isRecd ? `Recd ← ${d.to}` : `${d.source === 'Manager' ? 'Mgr ' : ''}To ${d.to}`}
                                  </span>
                                  {!isRecd && (
                                    <span
                                      className={`pill ${
                                        depStatus === 'Approved'
                                          ? 'pill-green'
                                          : depStatus === 'Rejected'
                                            ? 'pill-red'
                                            : 'pill-amber'
                                      }`}
                                    >
                                      {depStatus}
                                    </span>
                                  )}
                                  {d.note ? <span className="muted"> • {d.note}</span> : null}
                                  {d.originalAmount && Math.abs(d.originalAmount - d.amount) > 0.009 ? (
                                    <span className="muted"> (Sent {formatCurrency(d.originalAmount)})</span>
                                  ) : null}
                                </div>
                                <div className="muted" style={{ fontSize: 10.5, marginTop: 2 }}>
                                  {formatDateTime(d.timestamp)}
                                </div>
                                {d.editedBy && d.editedAt && (
                                  <div className="muted" style={{ fontSize: 10.5, color: '#b45309' }}>
                                    Edited by {d.editedBy} • {formatDateTime(d.editedAt)}
                                  </div>
                                )}
                              </div>
                              <div className="row-actions" style={{ gap: 4, flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                <strong className={isRecd || depStatus === 'Rejected' ? 'text-green' : 'text-red'}>
                                  {isRecd || depStatus === 'Rejected' ? '+' : '-'}{formatCurrency(d.amount)}
                                </strong>
                                {depStatus === 'Rejected' && (
                                  <span className="muted" style={{ fontSize: 10.5 }}>
                                    (In Drawer)
                                  </span>
                                )}
                                {isDedicatedManager && isPendingMgr && (
                                  mgrEditRecdId === d.id ? (
                                    <div className="row-actions no-print" style={{ gap: 4 }}>
                                      <input
                                        type="number"
                                        className="input input-sm"
                                        style={{ width: 78 }}
                                        placeholder="Recd ₹"
                                        value={mgrEditRecdAmt}
                                        onChange={(e) => setMgrEditRecdAmt(e.target.value)}
                                      />
                                      <button
                                        type="button"
                                        className="btn btn-success btn-sm"
                                        onClick={() => {
                                          const recd = parseFloat(mgrEditRecdAmt);
                                          if (!(recd > 0)) return;
                                          approveCashDeposit(d.id, recd);
                                          setMgrEditRecdId(null);
                                          onShowToast(`Accepted ₹${recd} (sent ₹${d.amount}) from counter.`);
                                        }}
                                        title="Save & Accept"
                                      >
                                        <Check size={12} /> Accept
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-sm"
                                        onClick={() => setMgrEditRecdId(null)}
                                        title="Cancel"
                                      >
                                        <X size={12} />
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="row-actions no-print" style={{ gap: 4 }}>
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={() => {
                                          setMgrEditRecdId(d.id);
                                          setMgrEditRecdAmt(String(d.amount));
                                        }}
                                        title="Edit Received Amount"
                                      >
                                        <Pencil size={12} />
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-success btn-sm"
                                        onClick={() => {
                                          approveCashDeposit(d.id);
                                          onShowToast(`Accepted ₹${d.amount} cash deposit from counter.`);
                                        }}
                                      >
                                        Accept
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-danger btn-sm"
                                        onClick={() => {
                                          rejectCashDeposit(d.id);
                                          onShowToast(`Rejected ₹${d.amount} cash deposit.`);
                                        }}
                                      >
                                        Reject
                                      </button>
                                    </div>
                                  )
                                )}
                                {isAdmin && (
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm no-print"
                                    onClick={() => {
                                      setEditingDepId(d.id);
                                      setEditDepTo(d.to);
                                      setEditDepAmount(String(d.amount));
                                      setEditDepNote(d.note || '');
                                    }}
                                    title="Edit Entry (Admin)"
                                  >
                                    <Pencil size={12} />
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
                );
              })()}
              {shift.isOpen ? (
                !isManager && (
                  <div className="shift-close-row no-print">
                    <input
                      ref={shiftInputRef}
                      type="number"
                      className="input input-sm"
                      placeholder="Counted cash ₹"
                      value={countedCashInput}
                      onChange={(e) => setCountedCashInput(e.target.value)}
                    />
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        const val = parseFloat(countedCashInput) || 0;
                        closeShift(val);
                        onShowToast(`Shift closed with counted cash ₹${val}`);
                      }}
                    >
                      Close Shift
                    </button>
                  </div>
                )
              ) : (
                <div className="stack-sm">
                  <div className="split-stat">
                    <span>Counted Cash</span>
                    <strong>{formatCurrency(shift.countedCash ?? 0)}</strong>
                  </div>
                  <div className="split-stat">
                    <span>Mismatch</span>
                    <strong
                      className={
                        (shift.countedCash ?? 0) - expectedDrawerCash < 0
                          ? 'text-red'
                          : 'text-green'
                      }
                    >
                      {formatCurrency((shift.countedCash ?? 0) - expectedDrawerCash)}
                    </strong>
                  </div>
                  {!isManager && (
                    <div className="shift-close-row no-print">
                      <input
                        ref={shiftInputRef}
                        type="number"
                        className="input input-sm"
                        placeholder="Opening Balance ₹"
                        value={nextOpeningCash}
                        onChange={(e) => setNextOpeningCash(e.target.value)}
                      />
                      <button
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          const openingVal = Math.max(0, parseFloat(nextOpeningCash) || 0);
                          reopenShift(openingVal);
                          setCountedCashInput('');
                          onShowToast(`New shift opened with Opening Balance ${formatCurrency(openingVal)}.`);
                        }}
                      >
                        Open Next Shift
                      </button>
                    </div>
                  )}
                </div>
              )}
              </div>
            )}
          </div>

          <div className="card pad-md">
            <h3>Top Selling Items ({period.toUpperCase()})</h3>
            {stats.topItems.length === 0 ? (
              <p className="muted" style={{ marginTop: 10 }}>
                No sales in this period.
              </p>
            ) : (
              <div className="stack-sm" style={{ marginTop: 10 }}>
                {stats.topItems.map(([name, qty], i) => (
                  <div key={name} className="split-stat">
                    <span>
                      #{i + 1} <strong>{name}</strong>
                    </span>
                    <span className="pill pill-blue">{qty} sold</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {deleteTarget && isAdmin && (
        <div className="modal-backdrop" onClick={() => setDeleteTarget(null)}>
          <div className="modal-card pin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Delete Bill {deleteTarget.billNo}?</h3>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setDeleteTarget(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <p className="muted" style={{ marginTop: 0 }}>
              This will permanently remove{' '}
              <strong>
                {deleteTarget.billNo}
                {deleteTarget.isNcv ? ' (NCV)' : ''}
              </strong>{' '}
              from the database{deleteTarget.status !== 'Voided' ? ' and restore deducted stock' : ''}.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  const res = deleteBill(deleteTarget.id);
                  if (res.ok) {
                    onShowToast(`${deleteTarget.billNo} deleted by Admin`);
                    setDeleteTarget(null);
                  } else if (res.error) {
                    onShowToast(res.error);
                  }
                }}
              >
                <Trash2 size={14} /> Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}

      {reprintBill && (
        <ReceiptModal bill={reprintBill} onClose={() => setReprintBill(null)} />
      )}

      {voidTarget && (
        <div className="modal-backdrop" onClick={() => setVoidTarget(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                <ShieldAlert size={18} className="inline-icon text-red" /> Void{' '}
                {voidTarget.billNo}
              </h3>
            </div>
            <p className="muted">
              Amount: <strong>{formatCurrency(voidTarget.grandTotal)}</strong>.
              Stock deducted by this bill will be restored.
            </p>
            <div className="stack-md">
              <label className="field">
                <span>Reason for Void</span>
                <input
                  type="text"
                  className="input"
                  placeholder="e.g. Wrong item billed / Customer cancelled"
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  autoFocus
                />
              </label>
              {role === 'Counter' && (
                <label className="field">
                  <span>Manager PIN</span>
                  <input
                    type="password"
                    className="input"
                    placeholder="Enter Manager PIN"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                  />
                </label>
              )}
              {error && <div className="error-text">{error}</div>}
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setVoidTarget(null)}
              >
                Cancel
              </button>
              <button className="btn btn-danger" onClick={handleConfirmVoid}>
                Confirm Void &amp; Restore Stock
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Purchase Bill Image Preview Modal */}
      {previewBillImg && (
        <div
          className="modal-backdrop"
          onClick={() => setPreviewBillImg(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Purchase Bill Photo</h3>
              <button
                className="icon-btn"
                onClick={() => setPreviewBillImg(null)}
              >
                <X size={16} />
              </button>
            </div>
            <img
              src={previewBillImg}
              alt="Purchase Bill Full View"
              style={{
                width: '100%',
                borderRadius: 8,
                maxHeight: '70vh',
                objectFit: 'contain',
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
