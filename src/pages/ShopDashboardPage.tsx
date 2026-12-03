import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import {
  Bell,
  Check,
  Copy,
  Download,
  FileDown,
  Monitor,
  Printer,
  QrCode,
  RefreshCw,
  Settings,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  confirmOrderPayment,
  getMyShops,
  listShopFinancials,
  markNotificationRead,
  regenerateShopQrToken,
  subscribeShopOrders,
  subscribeUserNotifications,
  updateOrderPrintStatus,
  updateShopSettings,
} from '../services/firestoreService';
import {
  enqueueJobToAgent,
  fetchShopGuestOrders,
  getSignedDownloadUrl,
  listPrintAgentDevices,
  purgeExpiredDocuments,
  registerPrintAgentDevice,
  revokePrintAgentDevice,
  updateGuestOrderForShop,
  updatePrintQueueJob,
  type AgentQueueJobItem,
} from '../services/apiClient';
import type {
  CommissionRecord,
  NotificationItem,
  PaymentRecord,
  PrintOrderRecord,
  PrintStatus,
  ShopPayoutRecord,
  ShopPricing,
  ShopRecord,
} from '../../shared/types';

function toPktDateKey(val: unknown): string {
  if (!val) return '';
  let d: Date | null = null;
  if (typeof val === 'string') {
    d = new Date(val);
  } else if (typeof val === 'object' && val !== null) {
    const rec = val as { toDate?: () => Date; seconds?: number };
    if (typeof rec.toDate === 'function') d = rec.toDate();
    else if (typeof rec.seconds === 'number') d = new Date(rec.seconds * 1000);
  }
  if (!d || Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

type ShopTab = 'overview' | 'orders' | 'qr' | 'pricing' | 'devices' | 'reports';

export function ShopDashboardPage() {
  const { user, signInWithGoogle, logout } = useAuth();
  const [shops, setShops] = useState<ShopRecord[]>([]);
  const [selectedShopId, setSelectedShopId] = useState('');
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ShopTab>('overview');

  const [firestoreOrders, setFirestoreOrders] = useState<PrintOrderRecord[]>([]);
  const [guestOrders, setGuestOrders] = useState<PrintOrderRecord[]>([]);
  const [printQueue, setPrintQueue] = useState<AgentQueueJobItem[]>([]);
  const [shopPayments, setShopPayments] = useState<PaymentRecord[]>([]);
  const [shopCommissions, setShopCommissions] = useState<CommissionRecord[]>([]);
  const [shopPayouts, setShopPayouts] = useState<ShopPayoutRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [showNotifs, setShowNotifs] = useState(false);
  const [actionNotice, setActionNotice] = useState('');

  // QR Canvas
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Profile & Pricing state
  const [editShopName, setEditShopName] = useState('');
  const [editHours, setEditHours] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCashCollection, setEditCashCollection] = useState(false);
  const [editPricing, setEditPricing] = useState<ShopPricing | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [saveNotice, setSaveNotice] = useState('');

  // Windows Print Agent Devices
  const [devices, setDevices] = useState<
    Array<{
      deviceId: string;
      shopId: string;
      deviceName: string;
      osVersion: string;
      tokenPrefix: string;
      printerName: string;
      status: 'online' | 'offline' | 'revoked';
      lastSeenAtIso: string;
    }>
  >([]);
  const [newDeviceName, setNewDeviceName] = useState('Counter-PC-01');
  const [newPrinterName, setNewPrinterName] = useState('HP LaserJet Pro M404dn');
  const [newOsVersion, setNewOsVersion] = useState('Windows 11');
  const [issuedToken, setIssuedToken] = useState('');

  const activeShop = useMemo(
    () => shops.find((s) => s.shopId === selectedShopId) || shops[0] || null,
    [shops, selectedShopId]
  );

  const loadShops = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const list = await getMyShops(user.uid);
      setShops(list);
      if (list.length > 0 && !selectedShopId) {
        setSelectedShopId(list[0].shopId);
      }
    } finally {
      setLoading(false);
    }
  }, [user, selectedShopId]);

  useEffect(() => {
    loadShops();
  }, [loadShops]);

  useEffect(() => {
    if (!activeShop) return;
    setEditShopName(activeShop.shopName);
    setEditHours(activeShop.openingHours);
    setEditPhone(activeShop.businessPhone);
    setEditCashCollection(activeShop.allowCashOnCollection);
    setEditPricing(activeShop.pricing);

    fetchShopGuestOrders(activeShop.shopId).then((res) => {
      setGuestOrders(res.orders || []);
      setPrintQueue(res.printQueue || []);
    });
    listPrintAgentDevices(activeShop.shopId).then(setDevices);
  }, [activeShop]);

  useEffect(() => {
    if (!user) return;
    const unsubOrders = subscribeShopOrders(user.uid, setFirestoreOrders);
    const unsubNotifs = subscribeUserNotifications(user.uid, setNotifications);
    listShopFinancials(user.uid)
      .then((fin) => {
        setShopPayments(fin.payments);
        setShopCommissions(fin.commissions);
        setShopPayouts(fin.payouts);
      })
      .catch(() => {});
    return () => {
      unsubOrders();
      unsubNotifs();
    };
  }, [user]);

  const allOrders = useMemo(() => {
    if (!activeShop) return [];
    const fsForShop = firestoreOrders
      .filter((o) => o.shopId === activeShop.shopId)
      .map((o) => ({ ...o, source: 'firestore' as const }));
    const gForShop = guestOrders
      .filter((o) => o.shopId === activeShop.shopId)
      .map((o) => ({ ...o, source: 'guest_api' as const }));
    return [...fsForShop, ...gForShop];
  }, [firestoreOrders, guestOrders, activeShop]);

  const shopQrUrl = useMemo(() => {
    if (!activeShop || activeShop.status !== 'approved' || !activeShop.qrToken) return '';
    const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
    if (base === '.') {
      const pathPrefix = window.location.pathname.replace(/\/+$/, '');
      return `${window.location.origin}${pathPrefix}/#/q/${activeShop.qrToken}`;
    }
    return `${window.location.origin}${base}/q/${activeShop.qrToken}`;
  }, [activeShop]);

  useEffect(() => {
    if (activeTab === 'qr' && shopQrUrl && qrCanvasRef.current) {
      QRCode.toCanvas(qrCanvasRef.current, shopQrUrl, {
        width: 260,
        margin: 2,
        color: { dark: '#0F172A', light: '#FFFFFF' },
      });
    }
  }, [activeTab, shopQrUrl]);

  const stats = useMemo(() => {
    const todayPkt = toPktDateKey(new Date().toISOString());
    const monthPkt = todayPkt.slice(0, 7);

    const totalOrders = allOrders.length;
    const todayOrders = allOrders.filter((o) => toPktDateKey(o.createdAt) === todayPkt).length;
    const pendingOrders = allOrders.filter(
      (o) => o.printStatus === 'Waiting for Payment' || o.printStatus === 'Queued' || o.printStatus === 'Payment Verified'
    ).length;
    const printingOrders = allOrders.filter(
      (o) => o.printStatus === 'Downloading' || o.printStatus === 'Printing'
    ).length;
    const completedOrders = allOrders.filter((o) => o.printStatus === 'Printed').length;
    const paidOrders = allOrders.filter((o) => o.paymentStatus === 'paid');
    const dailyEarnings = paidOrders
      .filter((o) => toPktDateKey(o.createdAt) === todayPkt)
      .reduce((sum, o) => sum + Number(o.shopEarningsPkr || 0), 0);
    const monthlyEarnings = paidOrders
      .filter((o) => toPktDateKey(o.createdAt).startsWith(monthPkt))
      .reduce((sum, o) => sum + Number(o.shopEarningsPkr || 0), 0);
    const grossRevenue = paidOrders.reduce((sum, o) => sum + Number(o.subtotalPkr || 0), 0);
    const netEarnings = paidOrders.reduce((sum, o) => sum + Number(o.shopEarningsPkr || 0), 0);
    const commissionTotal = paidOrders.reduce((sum, o) => sum + Number(o.commissionPkr || 0), 0);
    return {
      totalOrders,
      todayOrders,
      pendingOrders,
      printingOrders,
      completedOrders,
      dailyEarnings,
      monthlyEarnings,
      grossRevenue,
      netEarnings,
      commissionTotal,
    };
  }, [allOrders]);

  const activeShopPayments = useMemo(
    () => (activeShop ? shopPayments.filter((p) => p.shopId === activeShop.shopId) : []),
    [shopPayments, activeShop]
  );
  const activeShopCommissions = useMemo(
    () => (activeShop ? shopCommissions.filter((c) => c.shopId === activeShop.shopId) : []),
    [shopCommissions, activeShop]
  );
  const activeShopPayouts = useMemo(
    () => (activeShop ? shopPayouts.filter((p) => p.shopId === activeShop.shopId) : []),
    [shopPayouts, activeShop]
  );

  const unreadNotifs = notifications.filter((n) => !n.read).length;

  const handleDownloadQrPng = () => {
    if (!qrCanvasRef.current || !activeShop) return;
    const url = qrCanvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeShop.shopName.replace(/\s+/g, '_')}_QR.png`;
    a.click();
  };

  const handleDownloadQrPdf = () => {
    if (!qrCanvasRef.current || !activeShop) return;
    const imgData = qrCanvasRef.current.toDataURL('image/png');
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    pdf.setFillColor(29, 78, 216);
    pdf.rect(0, 0, 210, 32, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFontSize(18);
    pdf.text('PAKISTAN QR PRINT NETWORK', 105, 15, { align: 'center' });
    pdf.setFontSize(11);
    pdf.text('Scan · Upload Document · Instant Print', 105, 24, { align: 'center' });

    pdf.setTextColor(15, 23, 42);
    pdf.setFontSize(22);
    pdf.text(activeShop.shopName, 105, 52, { align: 'center' });
    pdf.setFontSize(11);
    pdf.setTextColor(71, 85, 105);
    pdf.text(`${activeShop.publicAddress}, ${activeShop.area}, ${activeShop.city}`, 105, 60, { align: 'center' });

    pdf.addImage(imgData, 'PNG', 55, 72, 100, 100);

    pdf.setTextColor(5, 150, 105);
    pdf.setFontSize(13);
    pdf.text('Scan with Mobile Camera — No App Needed', 105, 185, { align: 'center' });

    pdf.setTextColor(15, 23, 42);
    pdf.setFontSize(11);
    pdf.text(
      `A4 B&W: PKR ${activeShop.pricing.a4Bw}   |   A4 Color: PKR ${activeShop.pricing.a4Color}   |   A3 B&W: PKR ${activeShop.pricing.a3Bw}`,
      105,
      205,
      { align: 'center' }
    );
    pdf.setFontSize(9);
    pdf.setTextColor(100, 116, 139);
    pdf.text(shopQrUrl, 105, 220, { align: 'center' });
    pdf.save(`${activeShop.shopName.replace(/\s+/g, '_')}_Poster.pdf`);
  };

  const handleConfirmCashAndDispatch = async (order: PrintOrderRecord) => {
    if (!user || !activeShop) return;
    if (order.source === 'guest_api') {
      const updated = await updateGuestOrderForShop(activeShop.shopId, order.orderId, {
        paymentStatus: 'paid',
        printStatus: 'Payment Verified',
      });
      setGuestOrders((prev) => prev.map((o) => (o.orderId === order.orderId ? updated : o)));
    } else {
      await confirmOrderPayment({
        order,
        provider: 'cash',
        transactionRef: `CASH-${Date.now()}`,
        verifiedByUid: user.uid,
      });
      await enqueueJobToAgent({
        ...order,
        paymentStatus: 'paid',
        printStatus: 'Payment Verified',
      });
    }
  };

  const handleStatusChange = async (order: PrintOrderRecord, nextStatus: PrintStatus) => {
    if (!activeShop) return;
    if (order.source === 'guest_api') {
      const updated = await updateGuestOrderForShop(activeShop.shopId, order.orderId, {
        printStatus: nextStatus,
      });
      setGuestOrders((prev) => prev.map((o) => (o.orderId === order.orderId ? updated : o)));
    } else {
      await updateOrderPrintStatus(order, nextStatus);
      if (nextStatus === 'Queued' || nextStatus === 'Payment Verified') {
        await enqueueJobToAgent({ ...order, printStatus: nextStatus });
      }
    }
  };

  const handleExportCsv = () => {
    const header = 'OrderNumber,Customer,File,Pages,Copies,SubtotalPKR,CommissionPKR,ShopEarningsPKR,PaymentStatus,PrintStatus\n';
    const rows = allOrders
      .map(
        (o) =>
          `"${o.orderNumber}","${o.customerName}","${o.fileName}",${o.pageCount},${o.copies},${o.subtotalPkr},${o.commissionPkr},${o.shopEarningsPkr},${o.paymentStatus},"${o.printStatus}"`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shop_orders_${activeShop?.shopId || 'export'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!user) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">Shop Owner Sign-In Required</h1>
        <p className="text-sm text-slate-600">Sign in with your Shop Owner Google account to access your dashboard.</p>
        <button
          type="button"
          onClick={() => signInWithGoogle('shop_owner')}
          className="px-5 py-2.5 bg-blue-700 text-white text-sm font-semibold rounded-lg"
        >
          Sign in with Google
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-12">
        <div className="h-48 rounded-xl bg-slate-100 animate-pulse border border-slate-200" />
      </div>
    );
  }

  if (!activeShop) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-bold text-slate-900">No Registered Print Shop Found</h1>
        <p className="text-sm text-slate-600">
          Your account ({user.email}) does not own a registered shop yet.
        </p>
        <Link
          to="/shop/register"
          className="inline-flex px-5 py-2.5 bg-blue-700 text-white text-sm font-semibold rounded-lg"
        >
          Register Your Shop Now
        </Link>
      </div>
    );
  }

  const navItems: Array<{ id: ShopTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <Printer className="w-4 h-4" /> },
    { id: 'orders', label: 'Orders', icon: <FileDown className="w-4 h-4" /> },
    { id: 'qr', label: 'QR Management', icon: <QrCode className="w-4 h-4" /> },
    { id: 'pricing', label: 'Profile & Prices', icon: <Settings className="w-4 h-4" /> },
    { id: 'devices', label: 'Print Devices', icon: <Monitor className="w-4 h-4" /> },
    { id: 'reports', label: 'Earnings & Reports', icon: <Download className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-50 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 p-4 space-y-4 shrink-0 no-print">
        <div>
          <label className="block text-xs text-slate-500 mb-1">Active Shop</label>
          <select
            value={activeShop.shopId}
            onChange={(e) => setSelectedShopId(e.target.value)}
            className="w-full px-2.5 py-2 text-sm font-semibold border border-slate-200 rounded-lg bg-slate-50"
          >
            {shops.map((s) => (
              <option key={s.shopId} value={s.shopId}>{s.shopName}</option>
            ))}
          </select>
          <p className="mt-1.5 text-xs text-slate-600 capitalize">
            Status: <span className="font-semibold">{activeShop.status}</span> · {activeShop.city}
          </p>
        </div>

        <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                activeTab === item.id
                  ? 'bg-blue-50 text-blue-700 font-semibold'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="pt-4 border-t border-slate-100 hidden lg:block">
          <button
            type="button"
            onClick={() => logout()}
            className="text-xs text-slate-500 hover:text-slate-900"
          >
            Sign Out ({user.email})
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 p-4 sm:p-8 max-w-6xl space-y-6">
        {/* Contextual Workspace Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 no-print">
          <div>
            <p className="text-xs text-slate-500">Shop Owner Workspace / {activeShop.shopName}</p>
            <h1 className="text-xl font-bold text-slate-900 capitalize">{activeTab}</h1>
          </div>
          <div className="relative flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowNotifs(!showNotifs)}
              className="relative inline-flex items-center gap-2 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Bell className="w-4 h-4" />
              <span>Notifications ({unreadNotifs})</span>
            </button>
            {showNotifs && (
              <div className="absolute right-0 top-12 w-80 bg-white border border-slate-200 rounded-xl shadow-lg p-4 z-30 space-y-2 max-h-80 overflow-y-auto">
                <div className="text-xs font-bold text-slate-900 pb-2 border-b border-slate-100">
                  Recent Alerts
                </div>
                {notifications.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3">No notifications yet.</p>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n.notificationId}
                      onClick={() => markNotificationRead(n.notificationId)}
                      className={`p-2.5 rounded-lg border text-xs cursor-pointer ${
                        n.read ? 'bg-white border-slate-100 text-slate-500' : 'bg-blue-50 border-blue-200 text-slate-900'
                      }`}
                    >
                      <div className="font-semibold">{n.title}</div>
                      <div className="mt-0.5">{n.body}</div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* Pending Approval Banner */}
        {activeShop.status !== 'approved' && (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3 text-amber-900 text-sm no-print">
            <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Shop Status: {activeShop.status.toUpperCase()}</p>
              <p className="text-xs mt-0.5">
                Customer QR ordering remains disabled until a Super Administrator approves your application.
              </p>
            </div>
          </div>
        )}

        {/* TAB: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Total / Today&apos;s Orders</p>
                <p className="mt-1 text-2xl font-bold text-slate-900 font-mono-tabular">
                  {stats.totalOrders} <span className="text-sm font-normal text-slate-500">({stats.todayOrders} today)</span>
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Pending / Printing</p>
                <p className="mt-1 text-2xl font-bold text-blue-700 font-mono-tabular">
                  {stats.pendingOrders} <span className="text-sm font-normal text-slate-500">({stats.printingOrders} active)</span>
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Completed Prints</p>
                <p className="mt-1 text-2xl font-bold text-emerald-700 font-mono-tabular">{stats.completedOrders}</p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs text-slate-500">Net Earnings (PKT)</p>
                <p className="mt-1 text-2xl font-bold text-slate-900 font-mono-tabular">
                  PKR {stats.netEarnings.toLocaleString()}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 font-mono-tabular">
                  Today: PKR {stats.dailyEarnings.toLocaleString()} · Month: PKR {stats.monthlyEarnings.toLocaleString()}
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-bold text-slate-900">Recent Print Queue</h2>
                <button
                  type="button"
                  onClick={() => setActiveTab('orders')}
                  className="text-xs font-semibold text-blue-700 hover:underline"
                >
                  Manage All Orders →
                </button>
              </div>
              {allOrders.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  No orders yet. Share your approved QR poster with customers to receive instant print jobs.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-2 pr-4">Order</th>
                        <th className="py-2 pr-4">Customer</th>
                        <th className="py-2 pr-4">Document</th>
                        <th className="py-2 pr-4 text-right">Amount</th>
                        <th className="py-2 pr-4">Payment</th>
                        <th className="py-2">Print Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {allOrders.slice(0, 6).map((o) => (
                        <tr key={o.orderId}>
                          <td className="py-2.5 pr-4 font-mono-tabular font-medium">{o.orderNumber}</td>
                          <td className="py-2.5 pr-4">{o.customerName}</td>
                          <td className="py-2.5 pr-4 truncate max-w-[180px]">{o.fileName}</td>
                          <td className="py-2.5 pr-4 text-right font-mono-tabular">PKR {o.subtotalPkr}</td>
                          <td className="py-2.5 pr-4 capitalize">{o.paymentStatus.replace('_', ' ')}</td>
                          <td className="py-2.5 font-medium">{o.printStatus}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: ORDERS */}
        {activeTab === 'orders' && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">All Shop Orders ({allOrders.length})</h2>
              <button
                type="button"
                onClick={() =>
                  fetchShopGuestOrders(activeShop.shopId).then((r) => {
                    setGuestOrders(r.orders || []);
                    setPrintQueue(r.printQueue || []);
                  })
                }
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh Guest Queue
              </button>
            </div>
            {allOrders.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">No print orders received yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2 pr-3">Order #</th>
                      <th className="py-2 pr-3">Customer</th>
                      <th className="py-2 pr-3">Specs</th>
                      <th className="py-2 pr-3 text-right">PKR</th>
                      <th className="py-2 pr-3">Payment</th>
                      <th className="py-2 pr-3">Print Status</th>
                      <th className="py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {allOrders.map((o) => (
                      <tr key={o.orderId} className="align-top">
                        <td className="py-3 pr-3 font-mono-tabular font-semibold">{o.orderNumber}</td>
                        <td className="py-3 pr-3">
                          <div className="font-medium text-slate-900">{o.customerName}</div>
                          <div className="text-xs text-slate-500 font-mono-tabular">{o.customerPhone}</div>
                        </td>
                        <td className="py-3 pr-3 text-xs text-slate-700">
                          <div className="font-medium truncate max-w-[180px]">{o.fileName}</div>
                          <div>
                            {o.pageCount}p × {o.copies} · {o.paperSize} · {o.colorMode.toUpperCase()} · {o.sides}
                          </div>
                          {o.instructions && (
                            <div className="text-[11px] text-slate-500 truncate max-w-[200px]">{o.instructions}</div>
                          )}
                        </td>
                        <td className="py-3 pr-3 text-right font-mono-tabular font-semibold">
                          PKR {o.subtotalPkr}
                        </td>
                        <td className="py-3 pr-3 text-xs">
                          <div className="capitalize font-medium">{o.paymentStatus.replace('_', ' ')}</div>
                          <div className="text-slate-500">{o.paymentMethod.replace(/_/g, ' ')}</div>
                        </td>
                        <td className="py-3 pr-3 text-xs font-semibold">{o.printStatus}</td>
                        <td className="py-3 space-y-1.5">
                          <div className="flex flex-wrap gap-1.5">
                            {o.paymentStatus !== 'paid' && o.printStatus !== 'Cancelled' && (
                              <button
                                type="button"
                                onClick={() => handleConfirmCashAndDispatch(o)}
                                className="px-2.5 py-1 bg-emerald-700 text-white text-xs font-medium rounded hover:bg-emerald-800"
                              >
                                Confirm Cash Paid
                              </button>
                            )}
                            {o.printStatus !== 'Printed' && o.printStatus !== 'Cancelled' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(o, 'Queued')}
                                  className="px-2.5 py-1 bg-blue-700 text-white text-xs font-medium rounded hover:bg-blue-800"
                                >
                                  Queue Agent
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(o, 'Printed')}
                                  className="px-2.5 py-1 bg-slate-800 text-white text-xs font-medium rounded hover:bg-slate-900"
                                >
                                  Mark Printed
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(o, 'Cancelled')}
                                  className="px-2.5 py-1 bg-red-600 text-white text-xs font-medium rounded hover:bg-red-700"
                                >
                                  Cancel
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                const url = await getSignedDownloadUrl(o.fileId, activeShop.shopId);
                                const a = document.createElement('a');
                                a.href = url;
                                a.download = o.fileName;
                                a.click();
                              }}
                              className="px-2.5 py-1 bg-white border border-slate-300 text-slate-700 text-xs font-medium rounded hover:bg-slate-50"
                            >
                              Download File
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB: QR MANAGEMENT */}
        {activeTab === 'qr' && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
            {activeShop.status !== 'approved' || !activeShop.qrToken ? (
              <div className="text-center py-10 space-y-2">
                <QrCode className="w-10 h-10 text-slate-400 mx-auto" />
                <h2 className="text-lg font-bold text-slate-900">QR Code Locked Until Approval</h2>
                <p className="text-sm text-slate-600 max-w-md mx-auto">
                  Your unique shop QR code will activate automatically once an administrator approves your shop application.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
                <div className="md:col-span-5 flex flex-col items-center p-6 border border-slate-200 rounded-xl bg-white">
                  <p className="text-xs font-semibold text-blue-700 mb-2">SCAN TO PRINT</p>
                  <canvas ref={qrCanvasRef} className="rounded-lg border border-slate-100" />
                  <p className="mt-3 text-sm font-bold text-slate-900 text-center">{activeShop.shopName}</p>
                  <p className="text-xs text-slate-500 text-center">{activeShop.area}, {activeShop.city}</p>
                </div>

                <div className="md:col-span-7 space-y-4 no-print">
                  <h2 className="text-xl font-bold text-slate-900">Shop QR Poster &amp; Portal Link</h2>
                  <p className="text-sm text-slate-600">
                    Place this QR code on your shop counter or storefront window. Customers scan it with any mobile camera to upload documents directly to your print queue.
                  </p>
                  <div className="flex gap-2">
                    <input
                      readOnly
                      value={shopQrUrl}
                      className="flex-1 px-3 py-2 text-xs font-mono-tabular bg-slate-50 border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(shopQrUrl);
                        setCopiedUrl(true);
                        setTimeout(() => setCopiedUrl(false), 2000);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 border border-slate-300 rounded-lg text-xs font-semibold"
                    >
                      {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedUrl ? 'Copied' : 'Copy URL'}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-3 pt-2">
                    <button
                      type="button"
                      onClick={handleDownloadQrPng}
                      className="px-4 py-2.5 bg-blue-700 text-white text-xs font-semibold rounded-lg hover:bg-blue-800"
                    >
                      Download PNG
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadQrPdf}
                      className="px-4 py-2.5 bg-emerald-700 text-white text-xs font-semibold rounded-lg hover:bg-emerald-800"
                    >
                      Download PDF Poster
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="px-4 py-2.5 bg-white border border-slate-300 text-slate-900 text-xs font-semibold rounded-lg hover:bg-slate-50"
                    >
                      Print Poster
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await regenerateShopQrToken(activeShop);
                        await loadShops();
                      }}
                      className="px-4 py-2.5 bg-white border border-red-200 text-red-700 text-xs font-semibold rounded-lg hover:bg-red-50"
                    >
                      Regenerate QR Token
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB: PROFILE & PRICING */}
        {activeTab === 'pricing' && editPricing && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSavingSettings(true);
              setSaveNotice('');
              try {
                await updateShopSettings(activeShop.shopId, {
                  shopName: editShopName,
                  openingHours: editHours,
                  businessPhone: editPhone,
                  allowCashOnCollection: editCashCollection,
                  pricing: editPricing,
                });
                await loadShops();
                setSaveNotice('Shop profile and PKR prices saved.');
              } finally {
                setSavingSettings(false);
              }
            }}
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-6"
          >
            <h2 className="text-lg font-bold text-slate-900">Shop Profile &amp; PKR Rate Card</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Shop Name</label>
                <input
                  required
                  value={editShopName}
                  onChange={(e) => setEditShopName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Business Phone</label>
                <input
                  required
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Opening Hours</label>
                <input
                  required
                  value={editHours}
                  onChange={(e) => setEditHours(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-100">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">A4 B&amp;W (PKR)</label>
                <input
                  type="number"
                  min={1}
                  value={editPricing.a4Bw}
                  onChange={(e) => setEditPricing({ ...editPricing, a4Bw: Number(e.target.value) || 1 })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">A4 Color (PKR)</label>
                <input
                  type="number"
                  min={1}
                  value={editPricing.a4Color}
                  onChange={(e) => setEditPricing({ ...editPricing, a4Color: Number(e.target.value) || 1 })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">A3 B&amp;W (PKR)</label>
                <input
                  type="number"
                  min={1}
                  value={editPricing.a3Bw}
                  onChange={(e) => setEditPricing({ ...editPricing, a3Bw: Number(e.target.value) || 1 })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">A3 Color (PKR)</label>
                <input
                  type="number"
                  min={1}
                  value={editPricing.a3Color}
                  onChange={(e) => setEditPricing({ ...editPricing, a3Color: Number(e.target.value) || 1 })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Double-Sided Discount %</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={editPricing.doubleSidedDiscountPct}
                  onChange={(e) =>
                    setEditPricing({ ...editPricing, doubleSidedDiscountPct: Number(e.target.value) || 0 })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Photocopy (PKR)</label>
                <input
                  type="number"
                  min={1}
                  value={editPricing.photocopy}
                  onChange={(e) => setEditPricing({ ...editPricing, photocopy: Number(e.target.value) || 1 })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Binding (PKR)</label>
                <input
                  type="number"
                  min={0}
                  value={editPricing.binding}
                  onChange={(e) => setEditPricing({ ...editPricing, binding: Number(e.target.value) || 0 })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 pt-2">
              <input
                type="checkbox"
                checked={editCashCollection}
                onChange={(e) => setEditCashCollection(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Allow auto-queuing Cash-on-Collection orders before payment confirmation (optional)</span>
            </label>

            {saveNotice && (
              <p className="text-xs font-semibold text-emerald-700">{saveNotice}</p>
            )}

            <button
              type="submit"
              disabled={savingSettings}
              className="px-5 py-2.5 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800"
            >
              {savingSettings ? 'Saving...' : 'Save Settings'}
            </button>
          </form>
        )}

        {/* TAB: PRINT DEVICES (WINDOWS AGENT) */}
        {activeTab === 'devices' && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="text-lg font-bold text-slate-900">Register Windows Print Agent (.NET 8)</h2>
              <p className="text-sm text-slate-600">
                Generate a scoped device token for your shop&apos;s Windows 10/11 PC. Paste the token into the Pakistan QR Print Windows Agent desktop app.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  value={newDeviceName}
                  onChange={(e) => setNewDeviceName(e.target.value)}
                  placeholder="Workstation Name"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  value={newPrinterName}
                  onChange={(e) => setNewPrinterName(e.target.value)}
                  placeholder="Target Windows Printer"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <select
                  value={newOsVersion}
                  onChange={(e) => setNewOsVersion(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Windows 11">Windows 11</option>
                  <option value="Windows 10">Windows 10</option>
                </select>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const res = await registerPrintAgentDevice({
                    shopId: activeShop.shopId,
                    deviceName: newDeviceName,
                    osVersion: newOsVersion,
                    printerName: newPrinterName,
                  });
                  setIssuedToken(res.plainToken);
                  setDevices(await listPrintAgentDevices(activeShop.shopId));
                }}
                className="px-4 py-2.5 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800"
              >
                Generate Device Auth Token
              </button>

              {issuedToken && (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg space-y-1.5">
                  <p className="text-xs font-bold text-emerald-900">
                    Copy this device token now (shown once only):
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 p-2 bg-white border border-emerald-200 rounded text-xs font-mono-tabular break-all">
                      {issuedToken}
                    </code>
                    <button
                      type="button"
                      onClick={() => navigator.clipboard.writeText(issuedToken)}
                      className="px-3 py-2 bg-emerald-700 text-white text-xs font-semibold rounded"
                    >
                      Copy
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="text-base font-bold text-slate-900 mb-4">Registered Workstations</h3>
              {devices.length === 0 ? (
                <p className="text-sm text-slate-500">No Windows Print Agent devices registered yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {devices.map((d) => (
                    <div key={d.deviceId} className="py-3 flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <p className="font-semibold text-sm text-slate-900">
                          {d.deviceName} · <span className="font-mono-tabular text-xs text-slate-500">{d.tokenPrefix}...</span>
                        </p>
                        <p className="text-xs text-slate-600">
                          {d.osVersion} · Printer: {d.printerName} · Status: <strong className="uppercase">{d.status}</strong>
                        </p>
                      </div>
                      {d.status !== 'revoked' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await revokePrintAgentDevice(d.deviceId);
                            setDevices(await listPrintAgentDevices(activeShop.shopId));
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-700 border border-red-200 rounded-lg hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Revoke Token
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Windows Print Agent Job Queue ({printQueue.length})</h3>
                  <p className="text-xs text-slate-500">Jobs dispatched to your registered .NET 8 desktop print workstations</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await fetchShopGuestOrders(activeShop.shopId);
                      setPrintQueue(res.printQueue || []);
                      setActionNotice('Print queue refreshed.');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Refresh Queue
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const count = await purgeExpiredDocuments();
                      setActionNotice(`Retention purge executed (${count} expired files removed).`);
                    }}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800"
                  >
                    Purge Expired Files
                  </button>
                </div>
              </div>

              {actionNotice && (
                <p className="text-xs font-medium text-emerald-700">{actionNotice}</p>
              )}

              {printQueue.length === 0 ? (
                <p className="text-sm text-slate-500">No print jobs queued on the server right now.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-2 pr-3">Order #</th>
                        <th className="py-2 pr-3">Document</th>
                        <th className="py-2 pr-3">Specs</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3">Attempts</th>
                        <th className="py-2">Queue Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {printQueue.map((j) => (
                        <tr key={j.jobId}>
                          <td className="py-2.5 pr-3 font-mono-tabular font-semibold">{j.orderNumber}</td>
                          <td className="py-2.5 pr-3 truncate max-w-[160px]">{j.fileName}</td>
                          <td className="py-2.5 pr-3">{j.pageCount}p × {j.copies} · {j.paperSize} · {j.colorMode.toUpperCase()}</td>
                          <td className="py-2.5 pr-3 font-semibold">{j.printStatus}</td>
                          <td className="py-2.5 pr-3 font-mono-tabular">{j.attempts}</td>
                          <td className="py-2.5 flex flex-wrap gap-1.5">
                            {j.printStatus !== 'Printed' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const updated = await updatePrintQueueJob(activeShop.shopId, j.jobId, 'Queued');
                                  setPrintQueue((prev) => prev.map((x) => (x.jobId === j.jobId ? updated : x)));
                                }}
                                className="px-2 py-1 bg-blue-700 text-white rounded"
                              >
                                Retry Queue
                              </button>
                            )}
                            {j.printStatus !== 'Cancelled' && j.printStatus !== 'Printed' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const updated = await updatePrintQueueJob(activeShop.shopId, j.jobId, 'Cancelled');
                                  setPrintQueue((prev) => prev.map((x) => (x.jobId === j.jobId ? updated : x)));
                                }}
                                className="px-2 py-1 border border-red-200 text-red-700 rounded"
                              >
                                Cancel Job
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: EARNINGS & REPORTS */}
        {activeTab === 'reports' && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Financial Ledger &amp; Commission Summary</h2>
                  <p className="text-xs text-slate-500">All figures computed from verified PKR transactions</p>
                </div>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg"
                >
                  <Download className="w-4 h-4" />
                  Download CSV Report
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div className="p-4 border border-slate-200 rounded-lg">
                  <span className="text-xs text-slate-500">Today&apos;s Net Earnings (PKT)</span>
                  <p className="text-xl font-bold font-mono-tabular mt-1">PKR {stats.dailyEarnings.toLocaleString()}</p>
                </div>
                <div className="p-4 border border-slate-200 rounded-lg">
                  <span className="text-xs text-slate-500">Monthly Net Earnings (PKT)</span>
                  <p className="text-xl font-bold font-mono-tabular mt-1">PKR {stats.monthlyEarnings.toLocaleString()}</p>
                </div>
                <div className="p-4 border border-slate-200 rounded-lg">
                  <span className="text-xs text-slate-500">Platform Commission</span>
                  <p className="text-xl font-bold font-mono-tabular mt-1 text-slate-700">PKR {stats.commissionTotal.toLocaleString()}</p>
                </div>
                <div className="p-4 border border-emerald-200 bg-emerald-50/60 rounded-lg">
                  <span className="text-xs text-emerald-800">Lifetime Net Shop Earnings</span>
                  <p className="text-xl font-bold font-mono-tabular mt-1 text-emerald-900">PKR {stats.netEarnings.toLocaleString()}</p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                <h3 className="text-base font-bold text-slate-900">Verified Payment History ({activeShopPayments.length})</h3>
                {activeShopPayments.length === 0 ? (
                  <p className="text-xs text-slate-500">No Firestore payment records yet.</p>
                ) : (
                  <div className="overflow-x-auto">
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
                        {activeShopPayments.map((p) => (
                          <tr key={p.paymentId}>
                            <td className="py-2 pr-3 font-mono-tabular">{p.transactionRef}</td>
                            <td className="py-2 pr-3 uppercase">{p.provider}</td>
                            <td className="py-2 pr-3 text-right font-mono-tabular font-semibold">PKR {p.amountPkr}</td>
                            <td className="py-2 capitalize">{p.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                <h3 className="text-base font-bold text-slate-900">Commission &amp; Payout History ({activeShopCommissions.length} / {activeShopPayouts.length})</h3>
                {activeShopCommissions.length === 0 && activeShopPayouts.length === 0 ? (
                  <p className="text-xs text-slate-500">No commission or settlement payout entries yet.</p>
                ) : (
                  <div className="space-y-3 text-xs">
                    {activeShopCommissions.map((c) => (
                      <div key={c.commissionId} className="flex justify-between py-1.5 border-b border-slate-100">
                        <span className="font-mono-tabular">Order {c.orderId} ({c.commissionRatePct}%)</span>
                        <span className="font-mono-tabular">
                          Net: <strong>PKR {c.shopNetPkr}</strong> · Fee: PKR {c.commissionAmountPkr}
                        </span>
                      </div>
                    ))}
                    {activeShopPayouts.map((py) => (
                      <div key={py.payoutId} className="flex justify-between py-1.5 border-b border-emerald-100 bg-emerald-50/40 px-2 rounded">
                        <span className="font-mono-tabular">Payout Ref: {py.referenceNumber}</span>
                        <span className="font-mono-tabular font-bold text-emerald-700">PKR {py.amountPkr} ({py.status})</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
