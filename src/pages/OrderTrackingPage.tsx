import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { collection, doc, getDoc, getDocs, onSnapshot, query, where } from 'firebase/firestore';
import { CheckCircle2, Clock, Printer, Search, XCircle } from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { cancelGuestOrder, trackGuestOrder } from '../services/apiClient';
import { cancelUnpaidCustomerOrder } from '../services/firestoreService';
import type { PrintOrderRecord, PrintStatus } from '../../shared/types';

const STATUS_SEQUENCE: PrintStatus[] = [
  'Waiting for Payment',
  'Payment Verified',
  'Queued',
  'Downloading',
  'Printing',
  'Printed',
];

export function OrderTrackingPage() {
  const { orderNumber } = useParams<{ orderNumber?: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { t } = useLanguage();

  const [lookupInput, setLookupInput] = useState(orderNumber || '');
  const [order, setOrder] = useState<PrintOrderRecord | null>(null);
  const [loading, setLoading] = useState(Boolean(orderNumber));
  const [error, setError] = useState('');
  const [cancelPhone, setCancelPhone] = useState('');
  const [cancelMsg, setCancelMsg] = useState('');

  useEffect(() => {
    if (!orderNumber) return;
    let unsub: (() => void) | null = null;
    let pollTimer: number | null = null;

    async function fetchOrder() {
      setLoading(true);
      setError('');

      const stateOrderId = (location.state as { orderId?: string } | null)?.orderId;

      if (user && stateOrderId) {
        unsub = onSnapshot(
          doc(db, 'orders', stateOrderId),
          (snap) => {
            if (snap.exists()) {
              setOrder(snap.data() as PrintOrderRecord);
              setLoading(false);
            }
          },
          () => {
            // Fall back to guest API lookup
            trackGuestOrder(orderNumber!)
              .then(setOrder)
              .catch(() => setError('Order not found.'))
              .finally(() => setLoading(false));
          }
        );
        return;
      }

      if (user) {
        try {
          const snap = await getDocs(
            query(
              collection(db, 'orders'),
              where('customerUid', '==', user.uid),
              where('orderNumber', '==', orderNumber)
            )
          );
          if (!snap.empty) {
            const found = snap.docs[0].data() as PrintOrderRecord;
            setOrder(found);
            unsub = onSnapshot(doc(db, 'orders', found.orderId), (s) => {
              if (s.exists()) setOrder(s.data() as PrintOrderRecord);
            });
            setLoading(false);
            return;
          }
        } catch {
          // Continue to guest lookup
        }
      }

      try {
        const guest = await trackGuestOrder(orderNumber!);
        setOrder(guest);
        pollTimer = window.setInterval(() => {
          trackGuestOrder(orderNumber!).then(setOrder).catch(() => {});
        }, 5000);
      } catch {
        // Also check direct doc id if user signed in
        if (user) {
          try {
            const direct = await getDoc(doc(db, 'orders', orderNumber!));
            if (direct.exists()) {
              setOrder(direct.data() as PrintOrderRecord);
              setLoading(false);
              return;
            }
          } catch {
            // ignore
          }
        }
        setError(`No order found matching "${orderNumber}".`);
      } finally {
        setLoading(false);
      }
    }

    fetchOrder();

    return () => {
      if (unsub) unsub();
      if (pollTimer) window.clearInterval(pollTimer);
    };
  }, [orderNumber, user, location.state]);

  const handleLookup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupInput.trim()) return;
    navigate(`/track/${encodeURIComponent(lookupInput.trim())}`);
  };

  const activeStepIdx = order ? STATUS_SEQUENCE.indexOf(order.printStatus) : -1;

  const handleCancelUnpaid = async () => {
    if (!order) return;
    setCancelMsg('');
    try {
      if (user && order.customerUid === user.uid) {
        await cancelUnpaidCustomerOrder(order);
        setCancelMsg('Order cancelled.');
      } else {
        const updated = await cancelGuestOrder(order.orderNumber, cancelPhone);
        setOrder(updated);
        setCancelMsg('Guest order cancelled.');
      }
    } catch (err) {
      setCancelMsg(err instanceof Error ? err.message : 'Unable to cancel order.');
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">{t('trackTitle')}</h1>
          <p className="text-sm text-slate-600 mt-1">{t('trackSubtitle')}</p>
        </div>
        <Link
          to="/my-orders"
          className="text-sm font-semibold text-blue-700 hover:underline whitespace-nowrap"
        >
          {t('myOrdersNav')} →
        </Link>
      </div>

      <form onSubmit={handleLookup} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={lookupInput}
            onChange={(e) => setLookupInput(e.target.value)}
            placeholder="Enter order number (e.g. PK-123456-AB12)"
            className="w-full pl-10 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg font-mono-tabular"
          />
        </div>
        <button
          type="submit"
          className="px-5 py-2.5 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800 whitespace-nowrap"
        >
          {t('trackButton')}
        </button>
      </form>

      {loading && (
        <div className="h-44 rounded-xl bg-slate-100 animate-pulse border border-slate-200" />
      )}

      {error && (
        <div className="p-5 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
          {error}
        </div>
      )}

      {order && !loading && (
        <div className="border border-slate-200 rounded-xl p-6 bg-white space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-100">
            <div>
              <p className="text-xs text-slate-500">Order Reference</p>
              <h2 className="text-xl font-bold text-slate-900 font-mono-tabular">{order.orderNumber}</h2>
              <p className="text-sm text-slate-600 mt-1">
                {order.fileName} · {order.pageCount} page(s) × {order.copies} copies ({order.paperSize} {order.colorMode.toUpperCase()})
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-500">Amount</p>
              <p className="text-xl font-bold text-blue-700 font-mono-tabular">PKR {order.subtotalPkr}</p>
              <p className="text-xs font-medium text-slate-600 capitalize mt-0.5">
                Payment: {order.paymentStatus.replace('_', ' ')} ({order.paymentMethod.replace(/_/g, ' ')})
              </p>
            </div>
          </div>

          {order.printStatus === 'Failed' || order.printStatus === 'Cancelled' ? (
            <div className="flex items-center gap-3 p-4 bg-red-50 border border-red-200 rounded-lg text-red-800">
              <XCircle className="w-5 h-5 shrink-0" />
              <div>
                <p className="font-bold text-sm">Print Status: {order.printStatus}</p>
                <p className="text-xs mt-0.5">
                  Contact the printing shop or{' '}
                  <Link to="/my-orders" className="underline font-semibold">
                    submit a refund request
                  </Link>{' '}
                  if already paid.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-slate-500">Live Print Progress</h3>
              <div className="space-y-2.5">
                {STATUS_SEQUENCE.map((st, idx) => {
                  const completed = activeStepIdx > idx || order.printStatus === 'Printed';
                  const current = activeStepIdx === idx && order.printStatus !== 'Printed';
                  return (
                    <div
                      key={st}
                      className={`flex items-center justify-between p-3 rounded-lg border text-sm ${
                        completed
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : current
                          ? 'bg-blue-50 border-blue-200 text-blue-900 font-semibold'
                          : 'bg-slate-50 border-slate-200 text-slate-400'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        {completed ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                        ) : current ? (
                          <Printer className="w-4 h-4 text-blue-700" />
                        ) : (
                          <Clock className="w-4 h-4 text-slate-400" />
                        )}
                        <span>{st}</span>
                      </div>
                      <span className="text-xs">
                        {completed ? 'Done' : current ? 'In Progress' : 'Pending'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {order.paymentStatus === 'unpaid' &&
            order.printStatus !== 'Printed' &&
            order.printStatus !== 'Cancelled' && (
              <div className="pt-4 border-t border-slate-100 space-y-2">
                <p className="text-xs font-medium text-slate-700">Need to cancel this unpaid order?</p>
                <div className="flex flex-wrap gap-2 items-center">
                  {!(user && order.customerUid === user.uid) && (
                    <input
                      type="text"
                      value={cancelPhone}
                      onChange={(e) => setCancelPhone(e.target.value)}
                      placeholder="Confirm mobile number (03XX...)"
                      className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg font-mono-tabular"
                    />
                  )}
                  <button
                    type="button"
                    onClick={handleCancelUnpaid}
                    className="px-3.5 py-1.5 bg-red-600 text-white text-xs font-semibold rounded-lg hover:bg-red-700"
                  >
                    Cancel Unpaid Order
                  </button>
                  {cancelMsg && <span className="text-xs text-slate-600">{cancelMsg}</span>}
                </div>
              </div>
            )}
        </div>
      )}
    </div>
  );
}
