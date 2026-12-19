import React, { useMemo, useState } from 'react';
import {
  Copy,
  MessageSquare,
  Plus,
  Search,
  Send,
  Users,
} from 'lucide-react';
import { usePos } from '../store/PosContext';
import { formatCurrency } from '../utils/inventory';

interface CustomersScreenProps {
  onShowToast: (msg: string) => void;
}

export const CustomersScreen: React.FC<CustomersScreenProps> = ({
  onShowToast,
}) => {
  const { customers, bills, toggleBroadcastMember, addCustomer } = usePos();

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'All' | 'Broadcast' | 'Repeaters'>('All');
  const [offerMsg, setOfferMsg] = useState(
    "🔥 Food on Wheels Today's Special: Tandoori Paneer Wrap ₹125 & Desi Aloo Tikki Combo ₹169! Visit Cart #01 today."
  );

  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newOptIn, setNewOptIn] = useState(true);

  const paidBillsCount = bills.filter((b) => b.status === 'Paid').length;
  const repeaters = useMemo(
    () => customers.filter((c) => c.visitCount >= 2),
    [customers]
  );
  const broadcastMembers = useMemo(
    () => customers.filter((c) => c.inBroadcastGroup),
    [customers]
  );
  const totalPoints = customers.reduce((s, c) => s + c.points, 0);
  const repeaterPct =
    customers.length > 0
      ? Math.round((repeaters.length / customers.length) * 100)
      : 0;

  const filteredCustomers = useMemo(() => {
    return customers.filter((c) => {
      if (filter === 'Broadcast' && !c.inBroadcastGroup) return false;
      if (filter === 'Repeaters' && c.visitCount < 2) return false;
      const q = search.toLowerCase();
      return (
        c.name.toLowerCase().includes(q) || c.phone.includes(search.trim())
      );
    });
  }, [customers, filter, search]);

  const handleCopyBroadcastNumbers = () => {
    const nums = broadcastMembers.map((c) => `+91${c.phone}`).join(', ');
    if (!nums) {
      onShowToast('No numbers in Broadcast Group.');
      return;
    }
    navigator.clipboard?.writeText(nums);
    onShowToast(
      `Copied ${broadcastMembers.length} WhatsApp number(s) for Broadcast!`
    );
  };

  const handleSendWhatsAppTo = (phone: string, name: string) => {
    const url = `https://wa.me/91${phone}?text=${encodeURIComponent(offerMsg)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    onShowToast(`Opened WhatsApp offer for ${name}`);
  };

  const handleAddCustomer = () => {
    if (newPhone.replace(/\D/g, '').length < 10) {
      onShowToast('Enter a valid 10-digit WhatsApp number.');
      return;
    }
    addCustomer(newName, newPhone, newOptIn, newEmail);
    onShowToast(`Added ${newName || newPhone} to Customer list`);
    setShowAdd(false);
    setNewName('');
    setNewPhone('');
    setNewEmail('');
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h2>Customers, Loyalty Points &amp; WhatsApp Broadcast</h2>
          <p className="muted">
            Track total footfall, repeat customers, loyalty points (1 pt / ₹100), and send offers to your WhatsApp Broadcast group.
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowAdd(true)}>
          <Plus size={16} /> Add Customer
        </button>
      </div>

      {/* Footfall, Repeaters, Broadcast & Points KPIs */}
      <div className="kpi-grid">
        <div className="card kpi-card">
          <div className="muted">Total Footfall (Orders)</div>
          <div className="kpi-value">{paidBillsCount}</div>
        </div>
        <div className="card kpi-card">
          <div className="muted">Unique Customers</div>
          <div className="kpi-value">{customers.length}</div>
        </div>
        <div className="card kpi-card">
          <div className="muted">Repeaters (2+ Visits)</div>
          <div className="kpi-value text-green">
            {repeaters.length} ({repeaterPct}%)
          </div>
        </div>
        <div className="card kpi-card">
          <div className="muted">WhatsApp Broadcast Group</div>
          <div className="kpi-value text-primary">
            {broadcastMembers.length} numbers
          </div>
        </div>
        <div className="card kpi-card">
          <div className="muted">Active Loyalty Points</div>
          <div className="kpi-value">{totalPoints} pts</div>
        </div>
      </div>

      {/* WhatsApp Broadcast Composer */}
      <div className="card pad-md">
        <div className="demand-head" style={{ padding: '0 0 10px 0', borderBottom: 'none' }}>
          <div className="row-actions">
            <MessageSquare size={18} className="text-green" />
            <h3>
              WhatsApp Offer Broadcast ({broadcastMembers.length} opted-in)
            </h3>
          </div>
          <button
            className="btn btn-secondary btn-sm"
            onClick={handleCopyBroadcastNumbers}
          >
            <Copy size={14} /> Copy All Broadcast Numbers
          </button>
        </div>
        <div className="stack-sm">
          <textarea
            className="input"
            rows={2}
            value={offerMsg}
            onChange={(e) => setOfferMsg(e.target.value)}
          />
          <div className="category-pills">
            <button
              className="cat-pill"
              onClick={() =>
                setOfferMsg(
                  "🔥 Food on Wheels Today's Special: Tandoori Paneer Wrap ₹125! Visit Cart #01 today."
                )
              }
            >
              Today&apos;s Special Template
            </button>
            <button
              className="cat-pill"
              onClick={() =>
                setOfferMsg(
                  '⚡ Weekend Offer: Desi Aloo Tikki Combo (Burger + Fries + Can) @ ₹169 — Save ₹20!'
                )
              }
            >
              Combo Offer Template
            </button>
            <button
              className="cat-pill"
              onClick={() =>
                setOfferMsg(
                  '🎁 Loyalty Bonus: Show this message at Food on Wheels Cart #01 to redeem your points for instant ₹ OFF!'
                )
              }
            >
              Loyalty Points Reminder
            </button>
          </div>
        </div>
      </div>

      {/* Filter & Search */}
      <div className="stock-toolbar">
        <div className="search-box" style={{ maxWidth: 320 }}>
          <Search size={15} />
          <input
            type="text"
            placeholder="Search name or 10-digit mobile..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="category-pills">
          <button
            className={`cat-pill ${filter === 'All' ? 'active' : ''}`}
            onClick={() => setFilter('All')}
          >
            All ({customers.length})
          </button>
          <button
            className={`cat-pill ${filter === 'Broadcast' ? 'active' : ''}`}
            onClick={() => setFilter('Broadcast')}
          >
            Broadcast Group ({broadcastMembers.length})
          </button>
          <button
            className={`cat-pill ${filter === 'Repeaters' ? 'active' : ''}`}
            onClick={() => setFilter('Repeaters')}
          >
            Repeaters ({repeaters.length})
          </button>
        </div>
      </div>

      {/* Customer Table */}
      <div className="card table-card">
        <table className="data-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>WhatsApp No</th>
              <th>Email</th>
              <th align="right">Visits</th>
              <th align="right">Total Spent</th>
              <th align="right">Loyalty Points</th>
              <th>Rating</th>
              <th>Broadcast Group</th>
              <th align="right">Send Offer</th>
            </tr>
          </thead>
          <tbody>
            {filteredCustomers.map((c) => (
              <tr key={c.phone}>
                <td>
                  <strong>{c.name}</strong>
                  {c.visitCount >= 2 && (
                    <span className="pill pill-green ml-xs">Repeater</span>
                  )}
                </td>
                <td>{c.phone.startsWith('guest-') ? <span className="muted">Guest</span> : `+91 ${c.phone}`}</td>
                <td className="muted">{c.email || '—'}</td>
                <td align="right">{c.visitCount}</td>
                <td align="right">{formatCurrency(c.totalSpent)}</td>
                <td align="right">
                  <strong>{c.points} pts</strong>
                </td>
                <td>
                  {c.lastRating ? (
                    <div title={c.lastRatingNote || undefined}>
                      <span
                        className={`pill ${c.lastRating >= 4 ? 'pill-green' : c.lastRating === 3 ? 'pill-amber' : 'pill-red'}`}
                        style={{ fontWeight: 700 }}
                      >
                        ★ {c.lastRating}/5{c.lastRatingOrderNo ? ` • ${c.lastRatingOrderNo}` : ''}
                      </span>
                      {c.lastRatingNote && (
                        <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
                          {c.lastRatingNote}
                        </div>
                      )}
                    </div>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
                <td>
                  <button
                    className={`pill ${
                      c.inBroadcastGroup ? 'pill-green' : 'pill-slate'
                    }`}
                    style={{ border: 'none', cursor: 'pointer' }}
                    onClick={() => toggleBroadcastMember(c.phone)}
                    title="Click to add/remove from WhatsApp Broadcast Group"
                  >
                    {c.inBroadcastGroup ? '✓ In Broadcast' : '+ Add to Broadcast'}
                  </button>
                </td>
                <td align="right">
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleSendWhatsAppTo(c.phone, c.name)}
                  >
                    <Send size={13} /> WhatsApp
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Add Customer Modal */}
      {showAdd && (
        <div className="modal-backdrop" onClick={() => setShowAdd(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                <Users size={18} className="inline-icon" /> Add Customer
              </h3>
            </div>
            <div className="stack-md">
              <label className="field">
                <span>Customer Name</span>
                <input
                  className="input"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Sneha Verma"
                  autoFocus
                />
              </label>
              <label className="field">
                <span>WhatsApp Mobile (10 digits)</span>
                <input
                  type="tel"
                  className="input"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="e.g. 9876543210"
                />
              </label>
              <label className="field">
                <span>Email Address</span>
                <input
                  type="email"
                  className="input"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="e.g. sneha@example.com"
                />
              </label>
              <label className="row-actions">
                <input
                  type="checkbox"
                  checked={newOptIn}
                  onChange={(e) => setNewOptIn(e.target.checked)}
                />
                <span>Add to WhatsApp Offer Broadcast Group</span>
              </label>
            </div>
            <div className="modal-actions">
              <button
                className="btn btn-ghost"
                onClick={() => setShowAdd(false)}
              >
                Cancel
              </button>
              <button className="btn btn-primary" onClick={handleAddCustomer}>
                Save Customer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
