import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Building2,
  ClipboardList,
  CreditCard,
  FileText,
  Globe2,
  LayoutDashboard,
  RefreshCw,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import {
  adminCreateGeoLocation,
  adminDeleteDoc,
  adminEditShopDetails,
  adminListAll,
  adminProcessRefund,
  adminUpdateCity,
  bootstrapAdminSeedData,
  getPlatformSettings,
  getShopPrivateDetails,
  makeId,
  reviewShopStatus,
  savePlatformSettings,
  writeAuditLog,
} from '../services/firestoreService';
import {
  adminCancelRefundGuestOrder,
  fetchGatewayStatuses,
  getSignedDownloadUrl,
} from '../services/apiClient';
import type {
  CommissionRecord,
  PaymentRecord,
  PlatformSettingsRecord,
  PrintOrderRecord,
  RefundRecord,
  ShopApplicationRecord,
  ShopPayoutRecord,
  ShopPrivateRecord,
  ShopRecord,
  ShopStatus,
} from '../../shared/types';
import type { SeedCity, SeedDistrict, SeedProvince } from '../../shared/pakistanGeo';

function toPktYmd(val: unknown): string {
  if (!val) return '';
  let d: Date | null = null;
  if (typeof val === 'string') d = new Date(val);
  else if (typeof val === 'object' && val !== null) {
    const r = val as { toDate?: () => Date; seconds?: number };
    if (typeof r.toDate === 'function') d = r.toDate();
    else if (typeof r.seconds === 'number') d = new Date(r.seconds * 1000);
  }
  if (!d || Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

type AdminTab =
  | 'overview'
  | 'applications'
  | 'shops'
  | 'customers'
  | 'orders'
  | 'financials'
  | 'locations'
  | 'settings'
  | 'audit';

export function AdminDashboardPage() {
  const { user, isAdmin, loading: authLoading, getIdToken, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [loadingData, setLoadingData] = useState(true);

  const [shops, setShops] = useState<ShopRecord[]>([]);
  const [applications, setApplications] = useState<ShopApplicationRecord[]>([]);
  const [orders, setOrders] = useState<PrintOrderRecord[]>([]);
  const [guestOrders, setGuestOrders] = useState<PrintOrderRecord[]>([]);
  const [customers, setCustomers] = useState<Array<{ customerId: string; name: string; phone: string; ordersCount: number }>>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [commissions, setCommissions] = useState<CommissionRecord[]>([]);
  const [payouts, setPayouts] = useState<ShopPayoutRecord[]>([]);
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [provinces, setProvinces] = useState<SeedProvince[]>([]);
  const [districts, setDistricts] = useState<SeedDistrict[]>([]);
  const [cities, setCities] = useState<SeedCity[]>([]);
  const [auditLogs, setAuditLogs] = useState<Array<{ logId: string; actorEmail: string; action: string; targetCollection: string; targetId: string; details: string }>>([]);
  const [adminsList, setAdminsList] = useState<Array<{ uid: string; email: string; role: string; permissions: string[] }>>([]);
  const [settings, setSettings] = useState<PlatformSettingsRecord | null>(null);
  const [gatewayStatuses, setGatewayStatuses] = useState<
    Array<{ provider: string; displayName: string; configured: boolean; mode: string; missingEnvVars: string[] }>
  >([]);

  // Detail / Action state
  const [selectedShopPrivate, setSelectedShopPrivate] = useState<ShopPrivateRecord | null>(null);
  const [editingShop, setEditingShop] = useState<ShopRecord | null>(null);
  const [editShopName, setEditShopName] = useState('');
  const [editShopPhone, setEditShopPhone] = useState('');
  const [editShopHours, setEditShopHours] = useState('');
  const [editShopCash, setEditShopCash] = useState(false);
  const [editShopComm, setEditShopComm] = useState(-1);

  const [reviewNotes, setReviewNotes] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderShopFilter, setOrderShopFilter] = useState('');
  const [orderPayFilter, setOrderPayFilter] = useState('');
  const [orderPrintFilter, setOrderPrintFilter] = useState('');
  const [orderDateFilter, setOrderDateFilter] = useState('');

  // Payout form
  const [payoutShopId, setPayoutShopId] = useState('');
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutRef, setPayoutRef] = useState('');

  // Geo forms (Province, District, City)
  const [newProvEn, setNewProvEn] = useState('');
  const [newProvUr, setNewProvUr] = useState('');
  const [newDistProv, setNewDistProv] = useState('punjab');
  const [newDistName, setNewDistName] = useState('');
  const [newCityName, setNewCityName] = useState('');
  const [newCityProvince, setNewCityProvince] = useState('punjab');
  const [newCityDistrict, setNewCityDistrict] = useState('lahore');
  const [newCityAreas, setNewCityAreas] = useState('');
  const [editingCity, setEditingCity] = useState<SeedCity | null>(null);
  const [editingCityAreas, setEditingCityAreas] = useState('');

  // Add Limited Admin form
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminPerms, setNewAdminPerms] = useState('shops:review,orders:view,locations:manage');
  const [feedback, setFeedback] = useState('');

  const loadAll = useCallback(async () => {
    if (!user || !isAdmin) return;
    setLoadingData(true);
    try {
      await bootstrapAdminSeedData(user.uid, user.email || '');
      const token = await getIdToken();
      const guestRes = token
        ? await fetch('/api/admin/guest-orders', {
            headers: { Authorization: `Bearer ${token}` },
          })
            .then((r) => (r.ok ? r.json() : { orders: [] }))
            .catch(() => ({ orders: [] }))
        : { orders: [] };

      const [
        sh,
        apps,
        ords,
        custs,
        pays,
        comms,
        pyts,
        refs,
        provs,
        dists,
        cits,
        logs,
        adms,
        cfg,
        gws,
      ] = await Promise.all([
        adminListAll<ShopRecord>('shops'),
        adminListAll<ShopApplicationRecord>('shopApplications'),
        adminListAll<PrintOrderRecord>('orders'),
        adminListAll<{ customerId: string; name: string; phone: string; ordersCount: number }>('customers'),
        adminListAll<PaymentRecord>('payments'),
        adminListAll<CommissionRecord>('commissions'),
        adminListAll<ShopPayoutRecord>('shopPayouts'),
        adminListAll<RefundRecord>('refunds'),
        adminListAll<SeedProvince>('provinces'),
        adminListAll<SeedDistrict>('districts'),
        adminListAll<SeedCity>('cities'),
        adminListAll<{ logId: string; actorEmail: string; action: string; targetCollection: string; targetId: string; details: string }>('auditLogs'),
        adminListAll<{ uid: string; email: string; role: string; permissions: string[] }>('admins'),
        getPlatformSettings(),
        fetchGatewayStatuses(),
      ]);

      setShops(sh);
      setApplications(apps);
      setOrders(ords);
      setGuestOrders((guestRes.orders || []).map((o: PrintOrderRecord) => ({ ...o, source: 'guest_api' as const })));
      setCustomers(custs);
      setPayments(pays);
      setCommissions(comms);
      setPayouts(pyts);
      setRefunds(refs);
      setProvinces(provs);
      setDistricts(dists);
      setCities(cits);
      setAuditLogs(logs);
      setAdminsList(adms);
      setSettings(cfg);
      setGatewayStatuses(gws);
    } finally {
      setLoadingData(false);
    }
  }, [user, isAdmin, getIdToken]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const combinedOrders = useMemo(() => [...orders, ...guestOrders], [orders, guestOrders]);

  const metrics = useMemo(() => {
    const approvedShops = shops.filter((s) => s.status === 'approved').length;
    const pendingShops = shops.filter((s) => s.status === 'pending').length;
    const rejectedShops = shops.filter((s) => s.status === 'rejected').length;
    const suspendedShops = shops.filter((s) => s.status === 'suspended').length;

    const pendingOrders = combinedOrders.filter(
      (o) => !['Printed', 'Cancelled', 'Failed'].includes(o.printStatus)
    ).length;
    const completedOrders = combinedOrders.filter((o) => o.printStatus === 'Printed').length;
    const cancelledOrders = combinedOrders.filter((o) => o.printStatus === 'Cancelled').length;

    const paidOrders = combinedOrders.filter((o) => o.paymentStatus === 'paid');
    const totalTransactionPkr = paidOrders.reduce((s, o) => s + Number(o.subtotalPkr || 0), 0);
    const platformCommissionPkr = paidOrders.reduce((s, o) => s + Number(o.commissionPkr || 0), 0);
    const shopEarningsPkr = paidOrders.reduce((s, o) => s + Number(o.shopEarningsPkr || 0), 0);
    const cashVolumePkr = paidOrders
      .filter((o) => o.paymentMethod === 'cash_at_shop' || o.paymentMethod === 'pay_at_collection')
      .reduce((s, o) => s + Number(o.subtotalPkr || 0), 0);
    const onlineVolumePkr = totalTransactionPkr - cashVolumePkr;

    return {
      totalShops: shops.length,
      approvedShops,
      pendingShops,
      rejectedShops,
      suspendedShops,
      totalCustomers: customers.length,
      totalOrders: combinedOrders.length,
      pendingOrders,
      completedOrders,
      cancelledOrders,
      totalTransactionPkr,
      platformCommissionPkr,
      shopEarningsPkr,
      cashVolumePkr,
      onlineVolumePkr,
    };
  }, [shops, combinedOrders, customers]);

  const filteredOrders = useMemo(() => {
    return combinedOrders.filter((o) => {
      if (orderShopFilter && o.shopId !== orderShopFilter) return false;
      if (orderPayFilter && o.paymentStatus !== orderPayFilter) return false;
      if (orderPrintFilter && o.printStatus !== orderPrintFilter) return false;
      if (orderDateFilter && toPktYmd(o.createdAt) !== orderDateFilter) return false;
      if (orderSearch.trim()) {
        const q = orderSearch.trim().toLowerCase();
        if (
          !o.orderNumber.toLowerCase().includes(q) &&
          !o.orderId.toLowerCase().includes(q) &&
          !o.customerName.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [combinedOrders, orderShopFilter, orderPayFilter, orderPrintFilter, orderDateFilter, orderSearch]);

  if (authLoading) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-16">
        <div className="h-48 rounded-xl bg-slate-100 animate-pulse" />
      </div>
    );
  }

  if (!user || !isAdmin) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">Administrator Access Required</h1>
        <p className="text-sm text-slate-600">Sign in with an authorized Super Admin account to manage the network.</p>
        <Link
          to="/admin/login"
          className="inline-flex px-5 py-2.5 bg-slate-900 text-white text-sm font-semibold rounded-lg"
        >
          Go to Admin Login
        </Link>
      </div>
    );
  }

  const handleShopReview = async (
    shop: { shopId: string; ownerUid: string; shopName: string },
    applicationId: string | undefined,
    nextStatus: ShopStatus
  ) => {
    await reviewShopStatus({
      shopId: shop.shopId,
      applicationId,
      ownerUid: shop.ownerUid,
      shopName: shop.shopName,
      nextStatus,
      reviewNotes: reviewNotes || `Status updated to ${nextStatus}`,
      adminUid: user.uid,
      adminEmail: user.email || '',
    });
    setReviewNotes('');
    setFeedback(`Shop "${shop.shopName}" updated to ${nextStatus}.`);
    await loadAll();
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'applications', label: `Applications (${metrics.pendingShops})`, icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'shops', label: `All Shops (${metrics.totalShops})`, icon: <Building2 className="w-4 h-4" /> },
    { id: 'orders', label: `Orders (${metrics.totalOrders})`, icon: <FileText className="w-4 h-4" /> },
    { id: 'customers', label: 'Customers', icon: <Users className="w-4 h-4" /> },
    { id: 'financials', label: 'Financials & Payouts', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'locations', label: 'Pakistan Locations', icon: <Globe2 className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings & Admins', icon: <Settings className="w-4 h-4" /> },
    { id: 'audit', label: 'Audit Logs', icon: <ShieldCheck className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-50 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 bg-slate-900 text-slate-100 p-4 space-y-4 shrink-0">
        <div className="px-2 pb-3 border-b border-slate-800">
          <p className="text-xs text-slate-400">Super Admin Panel</p>
          <p className="text-sm font-bold text-white truncate">{user.email}</p>
        </div>

        <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                activeTab === item.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="pt-4 border-t border-slate-800 hidden lg:block px-2">
          <button
            type="button"
            onClick={() => logout()}
            className="text-xs text-slate-400 hover:text-white"
          >
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 p-4 sm:p-8 max-w-7xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <p className="text-xs text-slate-500">Administration / Pakistan QR Print Network</p>
            <h1 className="text-xl font-bold text-slate-900 capitalize">{activeTab}</h1>
          </div>
          <button
            type="button"
            onClick={loadAll}
            disabled={loadingData}
            className="inline-flex items-center gap-2 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            Refresh Data
          </button>
        </div>

        {feedback && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-medium text-emerald-900 flex items-center justify-between">
            <span>{feedback}</span>
            <button type="button" onClick={() => setFeedback('')} className="underline">
              Dismiss
            </button>
          </div>
        )}

        {/* OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Registered Shops</p>
                <p className="text-2xl font-bold font-mono-tabular mt-1">{metrics.totalShops}</p>
                <p className="text-xs text-slate-500 mt-1">
                  {metrics.approvedShops} approved · {metrics.pendingShops} pending · {metrics.suspendedShops} suspended
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Total Orders</p>
                <p className="text-2xl font-bold font-mono-tabular mt-1">{metrics.totalOrders}</p>
                <p className="text-xs text-slate-500 mt-1">
                  {metrics.pendingOrders} active · {metrics.completedOrders} completed · {metrics.cancelledOrders} cancelled
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Gross Volume (PKR)</p>
                <p className="text-2xl font-bold font-mono-tabular text-blue-700 mt-1">
                  PKR {metrics.totalTransactionPkr.toLocaleString()}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Online: PKR {metrics.onlineVolumePkr.toLocaleString()} · Cash: PKR {metrics.cashVolumePkr.toLocaleString()}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Platform Commission</p>
                <p className="text-2xl font-bold font-mono-tabular text-emerald-700 mt-1">
                  PKR {metrics.platformCommissionPkr.toLocaleString()}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Shop Earnings: PKR {metrics.shopEarningsPkr.toLocaleString()} · {metrics.totalCustomers} customers
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h2 className="text-base font-bold text-slate-900 mb-3">Pending Shop Approvals</h2>
              {applications.filter((a) => a.status === 'pending').length === 0 ? (
                <p className="text-sm text-slate-500">No pending shop applications right now.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {applications
                    .filter((a) => a.status === 'pending')
                    .map((app) => (
                      <div key={app.applicationId} className="py-3 flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <p className="font-bold text-sm text-slate-900">{app.shopName}</p>
                          <p className="text-xs text-slate-600">
                            {app.ownerFullName} · {app.mobile} · {app.city}, {app.province} · CNIC: {app.cnicMasked}
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleShopReview(app, app.applicationId, 'approved')}
                            className="px-3 py-1.5 bg-emerald-700 text-white text-xs font-semibold rounded-lg hover:bg-emerald-800"
                          >
                            Approve &amp; Issue QR
                          </button>
                          <button
                            type="button"
                            onClick={() => handleShopReview(app, app.applicationId, 'rejected')}
                            className="px-3 py-1.5 bg-red-600 text-white text-xs font-semibold rounded-lg hover:bg-red-700"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* APPLICATIONS */}
        {activeTab === 'applications' && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="text-base font-bold text-slate-900">Shop Applications Queue</h2>
              <input
                type="text"
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                placeholder="Optional review note for next action..."
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg w-72"
              />
            </div>

            {applications.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">No shop applications submitted yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2 pr-3">Shop</th>
                      <th className="py-2 pr-3">Owner / CNIC</th>
                      <th className="py-2 pr-3">Location</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {applications.map((app) => (
                      <tr key={app.applicationId}>
                        <td className="py-3 pr-3 font-semibold">{app.shopName}</td>
                        <td className="py-3 pr-3 text-xs">
                          <div>{app.ownerFullName} ({app.mobile})</div>
                          <div className="font-mono-tabular text-slate-500">{app.cnicMasked}</div>
                        </td>
                        <td className="py-3 pr-3 text-xs">{app.city}, {app.province}</td>
                        <td className="py-3 pr-3 text-xs font-semibold uppercase">{app.status}</td>
                        <td className="py-3 flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={async () => setSelectedShopPrivate(await getShopPrivateDetails(app.shopId))}
                            className="px-2.5 py-1 border border-slate-300 text-xs rounded hover:bg-slate-50"
                          >
                            Inspect KYC
                          </button>
                          <button
                            type="button"
                            onClick={() => handleShopReview(app, app.applicationId, 'approved')}
                            className="px-2.5 py-1 bg-emerald-700 text-white text-xs rounded"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => handleShopReview(app, app.applicationId, 'rejected')}
                            className="px-2.5 py-1 bg-red-600 text-white text-xs rounded"
                          >
                            Reject
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {selectedShopPrivate && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1">
                <div className="flex justify-between font-bold text-slate-900">
                  <span>Isolated KYC Verification Record ({selectedShopPrivate.shopId})</span>
                  <button type="button" onClick={() => setSelectedShopPrivate(null)} className="underline">
                    Close
                  </button>
                </div>
                <p>Owner: {selectedShopPrivate.ownerFullName} · Email: {selectedShopPrivate.ownerEmail}</p>
                <p>Phone: {selectedShopPrivate.ownerPhone} · CNIC: {selectedShopPrivate.cnicNumber}</p>
                {selectedShopPrivate.bankIban && (
                  <p>Bank: {selectedShopPrivate.bankTitle} · IBAN: {selectedShopPrivate.bankIban}</p>
                )}
              </div>
            )}
          </div>
        )}

        {/* ALL SHOPS */}
        {activeTab === 'shops' && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900">All Registered Printing Shops</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2 pr-3">Shop Name</th>
                    <th className="py-2 pr-3">Location</th>
                    <th className="py-2 pr-3">Status / Commission</th>
                    <th className="py-2 pr-3">QR Portal</th>
                    <th className="py-2">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shops.map((s) => {
                    const matchingApp = applications.find((a) => a.shopId === s.shopId);
                    const commLabel =
                      typeof s.commissionRateOverride === 'number' && s.commissionRateOverride >= 0
                        ? `${s.commissionRateOverride}% custom`
                        : 'Global default';
                    return (
                      <tr key={s.shopId}>
                        <td className="py-3 pr-3 font-semibold">{s.shopName}</td>
                        <td className="py-3 pr-3 text-xs">{s.area}, {s.city}, {s.province}</td>
                        <td className="py-3 pr-3 text-xs">
                          <span className="font-semibold uppercase">{s.status}</span>
                          <span className="text-slate-500 block">{commLabel}</span>
                        </td>
                        <td className="py-3 pr-3 text-xs">
                          {s.status === 'approved' && s.qrToken ? (
                            <Link to={`/q/${s.qrToken}`} className="text-blue-700 hover:underline font-mono-tabular">
                              /q/{s.qrToken}
                            </Link>
                          ) : (
                            <span className="text-slate-400">Inactive</span>
                          )}
                        </td>
                        <td className="py-3 flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingShop(s);
                              setEditShopName(s.shopName);
                              setEditShopPhone(s.businessPhone);
                              setEditShopHours(s.openingHours);
                              setEditShopCash(s.allowCashOnCollection);
                              setEditShopComm(typeof s.commissionRateOverride === 'number' ? s.commissionRateOverride : -1);
                            }}
                            className="px-2.5 py-1 border border-slate-300 text-xs rounded hover:bg-slate-50"
                          >
                            Edit Shop
                          </button>
                          <button
                            type="button"
                            onClick={async () => setSelectedShopPrivate(await getShopPrivateDetails(s.shopId))}
                            className="px-2.5 py-1 border border-slate-300 text-xs rounded hover:bg-slate-50"
                          >
                            KYC
                          </button>
                          {s.status !== 'approved' && (
                            <button
                              type="button"
                              onClick={() => handleShopReview(s, matchingApp?.applicationId, 'approved')}
                              className="px-2.5 py-1 bg-emerald-700 text-white text-xs rounded"
                            >
                              Approve / Reactivate
                            </button>
                          )}
                          {s.status === 'approved' && (
                            <button
                              type="button"
                              onClick={() => handleShopReview(s, matchingApp?.applicationId, 'suspended')}
                              className="px-2.5 py-1 bg-amber-600 text-white text-xs rounded"
                            >
                              Suspend
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {editingShop && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await adminEditShopDetails({
                    shopId: editingShop.shopId,
                    updates: {
                      shopName: editShopName,
                      businessPhone: editShopPhone,
                      openingHours: editShopHours,
                      allowCashOnCollection: editShopCash,
                      commissionRateOverride: editShopComm,
                    },
                    adminUid: user.uid,
                    adminEmail: user.email || '',
                  });
                  setEditingShop(null);
                  setFeedback(`Updated shop "${editShopName}" with audit log.`);
                  await loadAll();
                }}
                className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3"
              >
                <div className="flex justify-between items-center">
                  <h3 className="text-sm font-bold text-slate-900">Edit Shop Details ({editingShop.shopId})</h3>
                  <button type="button" onClick={() => setEditingShop(null)} className="text-xs underline">
                    Cancel
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Shop Name</label>
                    <input
                      required
                      value={editShopName}
                      onChange={(e) => setEditShopName(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Business Phone</label>
                    <input
                      required
                      value={editShopPhone}
                      onChange={(e) => setEditShopPhone(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono-tabular"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Opening Hours</label>
                    <input
                      required
                      value={editShopHours}
                      onChange={(e) => setEditShopHours(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Commission Override % (-1 = Global)</label>
                    <input
                      type="number"
                      min={-1}
                      max={50}
                      value={editShopComm}
                      onChange={(e) => setEditShopComm(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono-tabular"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={editShopCash}
                      onChange={(e) => setEditShopCash(e.target.checked)}
                    />
                    <span>Allow Cash-on-Collection queue</span>
                  </label>
                  <button type="submit" className="px-4 py-1.5 bg-blue-700 text-white text-xs font-semibold rounded">
                    Save Shop Changes
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* ORDERS */}
        {activeTab === 'orders' && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
              <input
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="Search order # or customer..."
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <select
                value={orderShopFilter}
                onChange={(e) => setOrderShopFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">All Shops</option>
                {shops.map((s) => (
                  <option key={s.shopId} value={s.shopId}>{s.shopName}</option>
                ))}
              </select>
              <select
                value={orderPayFilter}
                onChange={(e) => setOrderPayFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">All Payment States</option>
                <option value="unpaid">Unpaid</option>
                <option value="paid">Paid</option>
                <option value="refunded">Refunded</option>
              </select>
              <select
                value={orderPrintFilter}
                onChange={(e) => setOrderPrintFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">All Print States</option>
                <option value="Waiting for Payment">Waiting for Payment</option>
                <option value="Payment Verified">Payment Verified</option>
                <option value="Queued">Queued</option>
                <option value="Printing">Printing</option>
                <option value="Printed">Printed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
              <input
                type="date"
                value={orderDateFilter}
                onChange={(e) => setOrderDateFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2 pr-3">Order #</th>
                    <th className="py-2 pr-3">Customer</th>
                    <th className="py-2 pr-3">File</th>
                    <th className="py-2 pr-3 text-right">Total</th>
                    <th className="py-2 pr-3">Payment</th>
                    <th className="py-2 pr-3">Print</th>
                    <th className="py-2">Admin Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOrders.map((o) => (
                    <tr key={o.orderId}>
                      <td className="py-2.5 pr-3 font-mono-tabular font-semibold">{o.orderNumber}</td>
                      <td className="py-2.5 pr-3 text-xs">{o.customerName}</td>
                      <td className="py-2.5 pr-3 text-xs truncate max-w-[160px]">{o.fileName}</td>
                      <td className="py-2.5 pr-3 text-right font-mono-tabular">PKR {o.subtotalPkr}</td>
                      <td className="py-2.5 pr-3 text-xs capitalize">{o.paymentStatus}</td>
                      <td className="py-2.5 pr-3 text-xs">{o.printStatus}</td>
                      <td className="py-2.5 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            const url = await getSignedDownloadUrl(o.fileId, o.shopId);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = o.fileName;
                            a.click();
                          }}
                          className="px-2 py-1 border border-slate-300 text-xs rounded"
                        >
                          File
                        </button>
                        {o.printStatus !== 'Cancelled' && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (o.source === 'guest_api') {
                                await adminCancelRefundGuestOrder(o.shopId, o.orderId, o.paymentStatus === 'paid');
                              } else {
                                await updateDoc(doc(db, 'orders', o.orderId), {
                                  printStatus: 'Cancelled',
                                  paymentStatus: o.paymentStatus === 'paid' ? 'refunded' : o.paymentStatus,
                                  updatedAt: serverTimestamp(),
                                });
                              }
                              await writeAuditLog({
                                actorUid: user.uid,
                                actorEmail: user.email || '',
                                action: 'ADMIN_CANCEL_REFUND_ORDER',
                                targetCollection: 'orders',
                                targetId: o.orderId,
                                details: `Admin cancelled order ${o.orderNumber}`,
                              });
                              setFeedback(`Order ${o.orderNumber} cancelled${o.paymentStatus === 'paid' ? ' & refunded' : ''}.`);
                              await loadAll();
                            }}
                            className="px-2 py-1 bg-red-600 text-white text-xs rounded"
                          >
                            Cancel / Refund
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* CUSTOMERS */}
        {activeTab === 'customers' && (
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-bold text-slate-900 mb-4">Registered Customers ({customers.length})</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2 pr-4">Name</th>
                    <th className="py-2 pr-4">Mobile</th>
                    <th className="py-2 text-right">Orders Count</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {customers.map((c) => (
                    <tr key={c.customerId}>
                      <td className="py-2.5 pr-4 font-medium">{c.name}</td>
                      <td className="py-2.5 pr-4 font-mono-tabular text-xs">{c.phone}</td>
                      <td className="py-2.5 text-right font-mono-tabular">{c.ordersCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* FINANCIALS */}
        {activeTab === 'financials' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <span className="text-xs text-slate-500">Total Payments</span>
                <p className="text-lg font-bold font-mono-tabular mt-1">PKR {metrics.totalTransactionPkr.toLocaleString()}</p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <span className="text-xs text-slate-500">Online Payments</span>
                <p className="text-lg font-bold font-mono-tabular mt-1">PKR {metrics.onlineVolumePkr.toLocaleString()}</p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <span className="text-xs text-slate-500">Cash Payments</span>
                <p className="text-lg font-bold font-mono-tabular mt-1">PKR {metrics.cashVolumePkr.toLocaleString()}</p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <span className="text-xs text-slate-500">Platform Commission</span>
                <p className="text-lg font-bold font-mono-tabular text-emerald-700 mt-1">
                  PKR {metrics.platformCommissionPkr.toLocaleString()}
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="text-base font-bold text-slate-900">Record Shop Payout</h2>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const targetShop = shops.find((s) => s.shopId === payoutShopId);
                  if (!targetShop) return;
                  const payoutId = makeId('payo');
                  await setDoc(doc(db, 'shopPayouts', payoutId), {
                    payoutId,
                    shopId: targetShop.shopId,
                    shopOwnerUid: targetShop.ownerUid,
                    amountPkr: Number(payoutAmount),
                    referenceNumber: payoutRef,
                    status: 'paid',
                    processedBy: user.uid,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                  });
                  await writeAuditLog({
                    actorUid: user.uid,
                    actorEmail: user.email || '',
                    action: 'RECORD_SHOP_PAYOUT',
                    targetCollection: 'shopPayouts',
                    targetId: payoutId,
                    details: `Paid PKR ${payoutAmount} to ${targetShop.shopName} (Ref ${payoutRef})`,
                  });
                  setPayoutAmount('');
                  setPayoutRef('');
                  setFeedback('Shop payout recorded.');
                  await loadAll();
                }}
                className="grid grid-cols-1 sm:grid-cols-4 gap-3"
              >
                <select
                  required
                  value={payoutShopId}
                  onChange={(e) => setPayoutShopId(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Select Shop...</option>
                  {shops.map((s) => (
                    <option key={s.shopId} value={s.shopId}>{s.shopName}</option>
                  ))}
                </select>
                <input
                  required
                  type="number"
                  min={1}
                  value={payoutAmount}
                  onChange={(e) => setPayoutAmount(e.target.value)}
                  placeholder="Amount (PKR)"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                />
                <input
                  required
                  value={payoutRef}
                  onChange={(e) => setPayoutRef(e.target.value)}
                  placeholder="IBFT / Bank Reference"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                />
                <button type="submit" className="px-4 py-2 bg-blue-700 text-white text-sm font-semibold rounded-lg">
                  Record Payout
                </button>
              </form>

              <div className="pt-4 border-t border-slate-100">
                <h3 className="text-sm font-bold text-slate-900 mb-2">Shop Payouts ({payouts.length})</h3>
                <div className="space-y-1.5 text-xs">
                  {payouts.map((p) => (
                    <div key={p.payoutId} className="flex justify-between py-1.5 border-b border-slate-100">
                      <span className="font-mono-tabular">{p.shopId} · Ref: {p.referenceNumber}</span>
                      <span className="font-mono-tabular font-semibold text-emerald-700">PKR {p.amountPkr} ({p.status})</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Refund Requests Workflow */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="text-base font-bold text-slate-900">Refund Requests ({refunds.length})</h2>
              {refunds.length === 0 ? (
                <p className="text-xs text-slate-500">No customer refund requests submitted.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-2 pr-3">Order ID</th>
                        <th className="py-2 pr-3">Reason</th>
                        <th className="py-2 pr-3 text-right">Amount</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {refunds.map((r) => (
                        <tr key={r.refundId}>
                          <td className="py-2.5 pr-3 font-mono-tabular">{r.orderId}</td>
                          <td className="py-2.5 pr-3">{r.reason}</td>
                          <td className="py-2.5 pr-3 text-right font-mono-tabular font-semibold">PKR {r.amountPkr}</td>
                          <td className="py-2.5 pr-3 uppercase font-semibold">{r.status}</td>
                          <td className="py-2.5 flex flex-wrap gap-1.5">
                            {r.status === 'requested' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await adminProcessRefund({
                                    refund: r,
                                    nextStatus: 'approved',
                                    adminUid: user.uid,
                                    adminEmail: user.email || '',
                                  });
                                  setFeedback('Refund approved.');
                                  await loadAll();
                                }}
                                className="px-2 py-1 bg-blue-700 text-white rounded"
                              >
                                Approve
                              </button>
                            )}
                            {(r.status === 'requested' || r.status === 'approved') && (
                              <>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await adminProcessRefund({
                                      refund: r,
                                      nextStatus: 'processed',
                                      adminUid: user.uid,
                                      adminEmail: user.email || '',
                                    });
                                    setFeedback('Refund marked processed and order marked refunded.');
                                    await loadAll();
                                  }}
                                  className="px-2 py-1 bg-emerald-700 text-white rounded"
                                >
                                  Mark Processed
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await adminProcessRefund({
                                      refund: r,
                                      nextStatus: 'rejected',
                                      adminUid: user.uid,
                                      adminEmail: user.email || '',
                                    });
                                    setFeedback('Refund request rejected.');
                                    await loadAll();
                                  }}
                                  className="px-2 py-1 bg-red-600 text-white rounded"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Payment & Commission Reconciliation */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">Payment Reconciliation ({payments.length})</h3>
                <div className="overflow-x-auto max-h-72">
                  <table className="w-full text-xs text-left">
                    <thead className="text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-2 pr-3">Ref</th>
                        <th className="py-2 pr-3">Provider</th>
                        <th className="py-2 pr-3 text-right">Amount</th>
                        <th className="py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {payments.map((p) => (
                        <tr key={p.paymentId}>
                          <td className="py-2 pr-3 font-mono-tabular">{p.transactionRef}</td>
                          <td className="py-2 pr-3 uppercase">{p.provider}</td>
                          <td className="py-2 pr-3 text-right font-mono-tabular">PKR {p.amountPkr}</td>
                          <td className="py-2 capitalize">{p.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">Commission Ledger ({commissions.length})</h3>
                <div className="overflow-x-auto max-h-72">
                  <table className="w-full text-xs text-left">
                    <thead className="text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-2 pr-3">Order</th>
                        <th className="py-2 pr-3 text-right">Gross</th>
                        <th className="py-2 pr-3 text-right">Fee</th>
                        <th className="py-2 text-right">Shop Net</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {commissions.map((c) => (
                        <tr key={c.commissionId}>
                          <td className="py-2 pr-3 font-mono-tabular">{c.orderId}</td>
                          <td className="py-2 pr-3 text-right font-mono-tabular">PKR {c.grossAmountPkr}</td>
                          <td className="py-2 pr-3 text-right font-mono-tabular">PKR {c.commissionAmountPkr} ({c.commissionRatePct}%)</td>
                          <td className="py-2 text-right font-mono-tabular font-semibold">PKR {c.shopNetPkr}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* LOCATIONS */}
        {activeTab === 'locations' && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <div>
              <h2 className="text-base font-bold text-slate-900">Pakistan Geographical Directory</h2>
              <p className="text-xs text-slate-500">
                {provinces.length} Provinces · {districts.length} Districts · {cities.length} Cities
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Add Province */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const provinceId = newProvEn.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
                  await adminCreateGeoLocation('provinces', provinceId, {
                    provinceId,
                    nameEn: newProvEn.trim(),
                    nameUr: newProvUr.trim() || newProvEn.trim(),
                    active: true,
                  });
                  setNewProvEn('');
                  setNewProvUr('');
                  setFeedback('Province added.');
                  await loadAll();
                }}
                className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-4 bg-slate-50 rounded-lg border border-slate-200"
              >
                <input
                  required
                  value={newProvEn}
                  onChange={(e) => setNewProvEn(e.target.value)}
                  placeholder="Province (English)"
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
                <input
                  value={newProvUr}
                  onChange={(e) => setNewProvUr(e.target.value)}
                  placeholder="صوبہ (Urdu)"
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
                <button type="submit" className="px-3 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg">
                  Add Province
                </button>
              </form>

              {/* Add District */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const districtId = newDistName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
                  await adminCreateGeoLocation('districts', districtId, {
                    districtId,
                    provinceId: newDistProv,
                    nameEn: newDistName.trim(),
                    active: true,
                  });
                  setNewDistName('');
                  setFeedback('District added.');
                  await loadAll();
                }}
                className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-4 bg-slate-50 rounded-lg border border-slate-200"
              >
                <select
                  value={newDistProv}
                  onChange={(e) => setNewDistProv(e.target.value)}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {provinces.map((p) => (
                    <option key={p.provinceId} value={p.provinceId}>{p.nameEn}</option>
                  ))}
                </select>
                <input
                  required
                  value={newDistName}
                  onChange={(e) => setNewDistName(e.target.value)}
                  placeholder="District Name"
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
                <button type="submit" className="px-3 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg">
                  Add District
                </button>
              </form>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const cityId = newCityName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
                await adminCreateGeoLocation('cities', cityId, {
                  cityId,
                  provinceId: newCityProvince,
                  districtId: newCityDistrict,
                  nameEn: newCityName.trim(),
                  areas: newCityAreas
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .slice(0, 30),
                  active: true,
                });
                setNewCityName('');
                setNewCityAreas('');
                setFeedback('City added to geographical catalog.');
                await loadAll();
              }}
              className="grid grid-cols-1 sm:grid-cols-5 gap-3 p-4 bg-slate-50 rounded-lg border border-slate-200"
            >
              <select
                value={newCityProvince}
                onChange={(e) => setNewCityProvince(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {provinces.map((p) => (
                  <option key={p.provinceId} value={p.provinceId}>{p.nameEn}</option>
                ))}
              </select>
              <select
                value={newCityDistrict}
                onChange={(e) => setNewCityDistrict(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {districts.map((d) => (
                  <option key={d.districtId} value={d.districtId}>{d.nameEn}</option>
                ))}
              </select>
              <input
                required
                value={newCityName}
                onChange={(e) => setNewCityName(e.target.value)}
                placeholder="City Name"
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              />
              <input
                value={newCityAreas}
                onChange={(e) => setNewCityAreas(e.target.value)}
                placeholder="Areas (comma separated)"
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              />
              <button type="submit" className="px-4 py-2 bg-blue-700 text-white text-xs font-semibold rounded-lg">
                Add City
              </button>
            </form>

            {editingCity && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await adminUpdateCity(
                    {
                      ...editingCity,
                      areas: editingCityAreas
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean)
                        .slice(0, 30),
                    },
                    user.uid,
                    user.email || ''
                  );
                  setEditingCity(null);
                  setFeedback(`Updated areas for ${editingCity.nameEn}.`);
                  await loadAll();
                }}
                className="p-4 bg-blue-50 border border-blue-200 rounded-lg flex flex-wrap items-center gap-3 text-xs"
              >
                <span className="font-bold text-slate-900">Edit Areas ({editingCity.nameEn}):</span>
                <input
                  value={editingCityAreas}
                  onChange={(e) => setEditingCityAreas(e.target.value)}
                  className="flex-1 min-w-[220px] px-3 py-1.5 border border-slate-300 rounded bg-white"
                />
                <button type="submit" className="px-3 py-1.5 bg-blue-700 text-white font-semibold rounded">
                  Save Areas
                </button>
                <button type="button" onClick={() => setEditingCity(null)} className="underline">
                  Cancel
                </button>
              </form>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {cities.map((c) => (
                <div key={c.cityId} className="p-4 border border-slate-200 rounded-lg text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 text-sm">{c.nameEn}</span>
                    <span className={c.active ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                      {c.active ? 'Active' : 'Disabled'}
                    </span>
                  </div>
                  <div className="text-slate-500">Province: {c.provinceId} · District: {c.districtId}</div>
                  <div className="text-slate-600">{c.areas.join(' · ')}</div>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCity(c);
                        setEditingCityAreas(c.areas.join(', '));
                      }}
                      className="px-2 py-1 border border-slate-300 rounded hover:bg-slate-50"
                    >
                      Edit Areas
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await adminUpdateCity({ ...c, active: !c.active }, user.uid, user.email || '');
                        await loadAll();
                      }}
                      className="px-2 py-1 border border-slate-300 rounded hover:bg-slate-50"
                    >
                      {c.active ? 'Disable' : 'Enable'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SETTINGS & ADMINS */}
        {activeTab === 'settings' && settings && (
          <div className="space-y-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await savePlatformSettings(settings, user.uid, user.email || '');
                setFeedback('Platform settings updated.');
              }}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
            >
              <h2 className="text-base font-bold text-slate-900">Global Platform Configuration</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Commission %</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={settings.commissionPercentage}
                    onChange={(e) => setSettings({ ...settings, commissionPercentage: Number(e.target.value) || 0 })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Max Upload (MB)</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={settings.maxUploadSizeMb}
                    onChange={(e) => setSettings({ ...settings, maxUploadSizeMb: Number(e.target.value) || 10 })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Retention After Print (hrs)</label>
                  <input
                    type="number"
                    min={1}
                    value={settings.retentionHoursAfterPrint}
                    onChange={(e) => setSettings({ ...settings, retentionHoursAfterPrint: Number(e.target.value) || 24 })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Default A4 B&amp;W (PKR)</label>
                  <input
                    type="number"
                    min={1}
                    value={settings.defaultA4BwPkr}
                    onChange={(e) => setSettings({ ...settings, defaultA4BwPkr: Number(e.target.value) || 10 })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100">
                <h3 className="text-xs font-bold text-slate-700 mb-2">Server Payment Gateway Adapter Status</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  {gatewayStatuses.map((g) => (
                    <div key={g.provider} className="p-3 border border-slate-200 rounded-lg bg-slate-50">
                      <div className="font-bold text-slate-900">{g.displayName}</div>
                      <div className="text-slate-600 mt-1">
                        Status: {g.configured ? 'Live Keys Configured' : 'Unconfigured (Sandbox Mode)'}
                      </div>
                      {!g.configured && (
                        <div className="text-slate-500 mt-1">Missing env: {g.missingEnvVars.join(', ')}</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <button type="submit" className="px-5 py-2.5 bg-blue-700 text-white text-sm font-semibold rounded-lg">
                Save Platform Settings
              </button>
            </form>

            {/* Limited Admin Account Creator */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="text-base font-bold text-slate-900">Admin Accounts ({adminsList.length})</h2>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await setDoc(doc(db, 'admins', newAdminUid.trim()), {
                    uid: newAdminUid.trim(),
                    email: newAdminEmail.trim(),
                    role: 'limited_admin',
                    permissions: newAdminPerms
                      .split(',')
                      .map((p) => p.trim())
                      .filter(Boolean)
                      .slice(0, 20),
                    createdBy: user.uid,
                    createdAt: serverTimestamp(),
                  });
                  await writeAuditLog({
                    actorUid: user.uid,
                    actorEmail: user.email || '',
                    action: 'CREATE_LIMITED_ADMIN',
                    targetCollection: 'admins',
                    targetId: newAdminUid.trim(),
                    details: `Added limited admin ${newAdminEmail.trim()}`,
                  });
                  setNewAdminUid('');
                  setNewAdminEmail('');
                  setFeedback('Limited admin account added.');
                  await loadAll();
                }}
                className="grid grid-cols-1 sm:grid-cols-4 gap-3"
              >
                <input
                  required
                  value={newAdminUid}
                  onChange={(e) => setNewAdminUid(e.target.value)}
                  placeholder="Firebase User UID"
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-tabular"
                />
                <input
                  required
                  type="email"
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  placeholder="Admin Email"
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  required
                  value={newAdminPerms}
                  onChange={(e) => setNewAdminPerms(e.target.value)}
                  placeholder="Comma permissions"
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-tabular"
                />
                <button type="submit" className="px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg">
                  Create Limited Admin
                </button>
              </form>

              <div className="divide-y divide-slate-100 text-xs">
                {adminsList.map((a) => (
                  <div key={a.uid} className="py-2 flex items-center justify-between gap-3">
                    <span>{a.email} ({a.role})</span>
                    <div className="flex items-center gap-3">
                      <span className="font-mono-tabular text-slate-500">{a.permissions.join(', ')}</span>
                      {a.uid !== user.uid && (
                        <button
                          type="button"
                          onClick={async () => {
                            await adminDeleteDoc('admins', a.uid);
                            await writeAuditLog({
                              actorUid: user.uid,
                              actorEmail: user.email || '',
                              action: 'REMOVE_LIMITED_ADMIN',
                              targetCollection: 'admins',
                              targetId: a.uid,
                              details: `Removed admin access for ${a.email}`,
                            });
                            setFeedback(`Removed admin ${a.email}.`);
                            await loadAll();
                          }}
                          className="text-red-600 font-semibold hover:underline"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* AUDIT LOGS */}
        {activeTab === 'audit' && (
          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="text-base font-bold text-slate-900 mb-4">Immutable Audit Logs ({auditLogs.length})</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2 pr-3">Actor</th>
                    <th className="py-2 pr-3">Action</th>
                    <th className="py-2 pr-3">Target</th>
                    <th className="py-2">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((l) => (
                    <tr key={l.logId}>
                      <td className="py-2 pr-3 font-medium">{l.actorEmail}</td>
                      <td className="py-2 pr-3 font-mono-tabular">{l.action}</td>
                      <td className="py-2 pr-3 font-mono-tabular">{l.targetCollection}/{l.targetId}</td>
                      <td className="py-2 text-slate-600">{l.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
