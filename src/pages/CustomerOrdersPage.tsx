import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { jsPDF } from 'jspdf';
import {
  CheckCircle2,
  Clock,
  FileDown,
  LogIn,
  RotateCcw,
  Search,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  cancelUnpaidCustomerOrder,
  listCustomerRefunds,
  submitCustomerRefundRequest,
  subscribeCustomerOrders,
} from '../services/firestoreService';
import type { PrintOrderRecord, RefundRecord } from '../../shared/types';

export function CustomerOrdersPage() {
  const { user, signInWithGoogle } = useAuth();
  const [orders, setOrders] = useState<PrintOrderRecord[]>([]);
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // Refund modal state
  const [refundTarget, setRefundTarget] = useState<PrintOrderRecord | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [submittingRefund, setSubmittingRefund] = useState(false);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const unsub = subscribeCustomerOrders(user.uid, (list) => {
      setOrders(list);
      setLoading(false);
    });
    listCustomerRefunds(user.uid)
      .then(setRefunds)
      .catch(() => {});
    return () => unsub();
  }, [user]);

  const stats = useMemo(() => {
    const active = orders.filter((o) => !['Printed', 'Cancelled', 'Failed'].includes(o.printStatus)).length;
    const completed = orders.filter((o) => o.printStatus === 'Printed').length;
    const totalSpent = orders
      .filter((o) => o.paymentStatus === 'paid')
      .reduce((sum, o) => sum + Number(o.subtotalPkr || 0), 0);
    return { total: orders.length, active, completed, totalSpent };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    if (!search.trim()) return orders;
    const q = search.trim().toLowerCase();
    return orders.filter(
      (o) =>
        o.orderNumber.toLowerCase().includes(q) ||
        o.fileName.toLowerCase().includes(q)
    );
  }, [orders, search]);

  const handleDownloadReceipt = (order: PrintOrderRecord) => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a5' });
    doc.setFillColor(29, 78, 216);
    doc.rect(0, 0, 148, 24, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(13);
    doc.text('PAKISTAN QR PRINT NETWORK', 74, 11, { align: 'center' });
    doc.setFontSize(9);
    doc.text('Customer Print Receipt (PKR)', 74, 18, { align: 'center' });

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(11);
    doc.text(`Order #: ${order.orderNumber}`, 14, 38);
    doc.setFontSize(9);
    doc.text(`Customer: ${order.customerName} (${order.customerPhone})`, 14, 46);
    doc.text(`Document: ${order.fileName}`, 14, 54);
    doc.text(
      `Specs: ${order.pageCount} page(s) x ${order.copies} · ${order.paperSize} · ${order.colorMode.toUpperCase()} · ${order.sides}`,
      14,
      62
    );
    doc.text(`Payment Method: ${order.paymentMethod.replace(/_/g, ' ').toUpperCase()}`, 14, 70);
    doc.text(`Payment Status: ${order.paymentStatus.toUpperCase()}`, 14, 78);
    doc.text(`Print Status: ${order.printStatus}`, 14, 86);

    doc.setFontSize(14);
    doc.text(`Total Paid: PKR ${order.subtotalPkr}`, 14, 102);

    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Integrity Signature: ${order.pricingSignature.slice(0, 28)}...`, 14, 118);
    doc.save(`Receipt_${order.orderNumber}.pdf`);
  };

  const handleCancelOrder = async (order: PrintOrderRecord) => {
    setError('');
    setFeedback('');
    try {
      await cancelUnpaidCustomerOrder(order);
      setFeedback(`Order ${order.orderNumber} has been cancelled.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel order.');
    }
  };

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !refundTarget) return;
    setSubmittingRefund(true);
    setError('');
    try {
      await submitCustomerRefundRequest({
        order: refundTarget,
        customerUid: user.uid,
        reason: refundReason,
      });
      setRefunds(await listCustomerRefunds(user.uid));
      setFeedback(`Refund request submitted for ${refundTarget.orderNumber}.`);
      setRefundTarget(null);
      setRefundReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit refund request.');
    } finally {
      setSubmittingRefund(false);
    }
  };

  if (!user) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-5">
        <div className="border border-slate-200 rounded-xl p-8 bg-white space-y-4">
          <Clock className="w-9 h-9 text-blue-700 mx-auto" />
          <h1 className="text-2xl font-bold text-slate-900">My Print Orders &amp; Refunds</h1>
          <p className="text-sm text-slate-600">
            Sign in with your Google account to view your complete print history, download PKR receipts, cancel unpaid jobs, or request refunds.
          </p>
          <button
            type="button"
            onClick={() => signInWithGoogle('customer')}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-5 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800"
          >
            <LogIn className="w-4 h-4" />
            Sign in with Google
          </button>
          <div className="pt-3 border-t border-slate-100 text-xs text-slate-500">
            Placed a walk-in guest order without signing in?{' '}
            <Link to="/track" className="text-blue-700 font-semibold hover:underline">
              Track by PK Order Number →
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500">Customer Account · {user.email}</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">My Print Orders &amp; Refunds</h1>
        </div>
        <div className="flex gap-3">
          <Link
            to="/shops"
            className="px-4 py-2 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800"
          >
            New Print Order
          </Link>
          <Link
            to="/track"
            className="px-4 py-2 bg-white border border-slate-300 text-slate-800 text-sm font-semibold rounded-lg hover:bg-slate-50"
          >
            Track by Order #
          </Link>
        </div>
      </div>

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="border border-slate-200 rounded-xl p-5 bg-white">
          <p className="text-xs text-slate-500">Total Orders</p>
          <p className="mt-1 text-2xl font-bold font-mono-tabular">{stats.total}</p>
        </div>
        <div className="border border-slate-200 rounded-xl p-5 bg-white">
          <p className="text-xs text-slate-500">Active / In Queue</p>
          <p className="mt-1 text-2xl font-bold text-blue-700 font-mono-tabular">{stats.active}</p>
        </div>
        <div className="border border-slate-200 rounded-xl p-5 bg-white">
          <p className="text-xs text-slate-500">Printed</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700 font-mono-tabular">{stats.completed}</p>
        </div>
        <div className="border border-slate-200 rounded-xl p-5 bg-white">
          <p className="text-xs text-slate-500">Total Paid (PKR)</p>
          <p className="mt-1 text-2xl font-bold font-mono-tabular">PKR {stats.totalSpent.toLocaleString()}</p>
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-medium text-emerald-900 flex items-center justify-between">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback('')} className="underline">Dismiss</button>
        </div>
      )}
      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      {/* Orders List */}
      <section className="border border-slate-200 rounded-xl p-6 bg-white space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900">Order History</h2>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by PK order # or file..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        {loading ? (
          <div className="h-32 bg-slate-100 rounded-lg animate-pulse" />
        ) : filteredOrders.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500">
            No print orders found for your account yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2 pr-3">Order #</th>
                  <th className="py-2 pr-3">Document &amp; Specs</th>
                  <th className="py-2 pr-3 text-right">Amount</th>
                  <th className="py-2 pr-3">Payment</th>
                  <th className="py-2 pr-3">Print Status</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOrders.map((o) => {
                  const existingRefund = refunds.find((r) => r.orderId === o.orderId);
                  return (
                    <tr key={o.orderId} className="align-top">
                      <td className="py-3 pr-3 font-mono-tabular font-semibold">
                        <Link
                          to={`/track/${encodeURIComponent(o.orderNumber)}`}
                          state={{ orderId: o.orderId }}
                          className="text-blue-700 hover:underline"
                        >
                          {o.orderNumber}
                        </Link>
                      </td>
                      <td className="py-3 pr-3 text-xs">
                        <div className="font-medium text-slate-900 truncate max-w-[220px]">{o.fileName}</div>
                        <div className="text-slate-500">
                          {o.pageCount}p × {o.copies} · {o.paperSize} · {o.colorMode.toUpperCase()} · {o.sides}
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-right font-mono-tabular font-semibold">
                        PKR {o.subtotalPkr}
                      </td>
                      <td className="py-3 pr-3 text-xs">
                        <div className="capitalize font-medium">{o.paymentStatus.replace('_', ' ')}</div>
                        <div className="text-slate-500">{o.paymentMethod.replace(/_/g, ' ')}</div>
                      </td>
                      <td className="py-3 pr-3 text-xs font-semibold">
                        {o.printStatus}
                        {existingRefund && (
                          <div className="text-[11px] text-amber-700 font-normal mt-0.5 capitalize">
                            Refund: {existingRefund.status}
                          </div>
                        )}
                      </td>
                      <td className="py-3">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDownloadReceipt(o)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 text-xs rounded hover:bg-slate-50"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                            Receipt
                          </button>
                          {o.paymentStatus === 'unpaid' &&
                            o.printStatus !== 'Printed' &&
                            o.printStatus !== 'Cancelled' && (
                              <button
                                type="button"
                                onClick={() => handleCancelOrder(o)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-600 text-white text-xs rounded hover:bg-red-700"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                Cancel
                              </button>
                            )}
                          {o.paymentStatus === 'paid' && !existingRefund && (
                            <button
                              type="button"
                              onClick={() => {
                                setRefundTarget(o);
                                setRefundReason('');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-600 text-white text-xs rounded hover:bg-amber-700"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Request Refund
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Refund Requests History */}
      {refunds.length > 0 && (
        <section className="border border-slate-200 rounded-xl p-6 bg-white space-y-3">
          <h2 className="text-base font-bold text-slate-900">My Refund Requests ({refunds.length})</h2>
          <div className="divide-y divide-slate-100 text-sm">
            {refunds.map((r) => (
              <div key={r.refundId} className="py-3 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="font-semibold text-slate-900 font-mono-tabular">
                    PKR {r.amountPkr} · Order {r.orderId}
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">Reason: {r.reason}</p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase text-blue-700">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {r.status}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Refund Request Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitRefund}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Request Refund</h3>
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Order <span className="font-mono-tabular font-semibold">{refundTarget.orderNumber}</span> · Amount:{' '}
              <span className="font-mono-tabular font-semibold">PKR {refundTarget.subtotalPkr}</span>
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Reason for Refund *
              </label>
              <textarea
                required
                minLength={5}
                maxLength={300}
                rows={3}
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="e.g. Print failed due to paper jam or shop closed before collection..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingRefund}
                className="px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded-lg hover:bg-amber-700 disabled:opacity-50"
              >
                {submittingRefund ? 'Submitting...' : 'Submit Refund Request'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
