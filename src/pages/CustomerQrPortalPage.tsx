import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  MapPin,
  Phone,
  Printer,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  confirmOrderPayment,
  createAuthenticatedOrder,
  getPlatformSettings,
  getShopByIdOrQr,
  makeId,
} from '../services/firestoreService';
import {
  calculateServerQuote,
  enqueueJobToAgent,
  fetchGatewayStatuses,
  initiateOnlinePayment,
  submitGuestOrder,
  uploadDocumentSecurely,
  verifySandboxPaymentCallback,
} from '../services/apiClient';
import type {
  ColorMode,
  PaperSize,
  PaymentMethod,
  PlatformSettingsRecord,
  PriceQuoteResult,
  PrintOrderRecord,
  PrintOrientation,
  PrintSides,
  ShopRecord,
} from '../../shared/types';

export function CustomerQrPortalPage() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { user, signInWithGoogle } = useAuth();
  const { t } = useLanguage();

  const [shop, setShop] = useState<ShopRecord | null>(null);
  const [settings, setSettings] = useState<PlatformSettingsRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Upload state
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [uploadedFile, setUploadedFile] = useState<{
    fileId: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    pageCount: number;
    sha256: string;
  } | null>(null);

  // Print configuration
  const [serviceType, setServiceType] = useState<'print' | 'photocopy'>('print');
  const [includeBinding, setIncludeBinding] = useState(false);
  const [paperSize, setPaperSize] = useState<PaperSize>('A4');
  const [colorMode, setColorMode] = useState<ColorMode>('bw');
  const [sides, setSides] = useState<PrintSides>('single');
  const [copies, setCopies] = useState(1);
  const [pageSelection, setPageSelection] = useState<'all' | 'custom'>('all');
  const [pageRange, setPageRange] = useState('');
  const [orientation, setOrientation] = useState<PrintOrientation>('portrait');

  // Authoritative server quote
  const [quote, setQuote] = useState<PriceQuoteResult | null>(null);
  const [quoting, setQuoting] = useState(false);

  // Customer info & payment
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [instructions, setInstructions] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('jazzcash');
  const [gateways, setGateways] = useState<
    Array<{
      provider: 'jazzcash' | 'easypaisa' | 'bank';
      displayName: string;
      configured: boolean;
      mode: string;
    }>
  >([]);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [pendingOnlineCheckout, setPendingOnlineCheckout] = useState<{
    orderId: string;
    orderNumber: string;
    provider: 'jazzcash' | 'easypaisa' | 'bank';
    mode: 'live' | 'sandbox_test';
    txnRefNo: string;
    amountPkr: number;
    message: string;
    endpointUrl?: string;
    signedPayload?: Record<string, string>;
    authenticatedOrder?: PrintOrderRecord;
  } | null>(null);

  useEffect(() => {
    if (user) {
      if (!customerName && user.displayName) setCustomerName(user.displayName);
      if (!customerEmail && user.email) setCustomerEmail(user.email);
    }
  }, [user, customerName, customerEmail]);

  useEffect(() => {
    async function load() {
      if (!token) return;
      setLoading(true);
      try {
        const [s, cfg, gws] = await Promise.all([
          getShopByIdOrQr(token),
          getPlatformSettings(),
          fetchGatewayStatuses(),
        ]);
        if (!s) {
          setLoadError('This QR code does not match any active printing shop.');
        } else if (s.status !== 'approved') {
          setLoadError(`This shop is currently "${s.status}" and cannot accept QR orders.`);
        } else {
          setShop(s);
        }
        setSettings(cfg);
        setGateways(gws);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Unable to load shop details.');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [token]);

  useEffect(() => {
    if (!shop || !uploadedFile || !settings) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    setQuoting(true);
    const commissionPct =
      typeof shop.commissionRateOverride === 'number' && shop.commissionRateOverride >= 0
        ? shop.commissionRateOverride
        : settings.commissionPercentage;

    calculateServerQuote({
      shopId: shop.shopId,
      pricing: shop.pricing,
      commissionPercentage: commissionPct,
      pageCount: uploadedFile.pageCount,
      copies,
      paperSize,
      colorMode,
      sides,
      pageRange: pageSelection === 'custom' ? pageRange : 'all',
      serviceType,
      includeBinding,
    })
      .then((q) => {
        if (!cancelled) setQuote(q);
      })
      .catch(() => {
        if (!cancelled) setQuote(null);
      })
      .finally(() => {
        if (!cancelled) setQuoting(false);
      });

    return () => {
      cancelled = true;
    };
  }, [shop, uploadedFile, settings, copies, paperSize, colorMode, sides, pageSelection, pageRange, serviceType, includeBinding]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !shop || !settings) return;
    setUploadError('');
    setUploading(true);
    try {
      const meta = await uploadDocumentSecurely({
        file,
        shopId: shop.shopId,
        maxUploadSizeMb: settings.maxUploadSizeMb,
        retentionHours: settings.retentionHoursAfterPrint,
      });
      setUploadedFile(meta);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'File upload failed.');
      setUploadedFile(null);
    } finally {
      setUploading(false);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !uploadedFile || !quote) return;
    setSubmitError('');
    setSubmitting(true);

    try {
      const isOnline = paymentMethod === 'jazzcash' || paymentMethod === 'easypaisa' || paymentMethod === 'bank';
      const isCash = paymentMethod === 'cash_at_shop' || paymentMethod === 'pay_at_collection';

      let createdOrderId = '';
      let createdOrderNumber = '';
      let createdAuthenticatedOrder: PrintOrderRecord | undefined;

      if (user && user.emailVerified) {
        const orderId = makeId('ord');
        const orderNumber = `PK-${String(Date.now()).slice(-6)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
        const initialPrintStatus =
          isCash && shop.allowCashOnCollection ? 'Queued' : 'Waiting for Payment';

        const orderObj: PrintOrderRecord = {
          orderId,
          orderNumber,
          shopId: shop.shopId,
          shopOwnerUid: shop.ownerUid,
          customerUid: user.uid,
          customerName,
          customerPhone,
          customerEmail: customerEmail || undefined,
          fileId: uploadedFile.fileId,
          fileName: uploadedFile.originalName,
          fileMimeType: uploadedFile.mimeType,
          fileSizeBytes: uploadedFile.sizeBytes,
          pageCount: quote.effectivePages,
          copies,
          paperSize,
          colorMode,
          sides,
          orientation,
          pageRange: pageSelection === 'custom' ? pageRange : undefined,
          instructions: [
            serviceType === 'photocopy' ? 'Service: Photocopy' : '',
            includeBinding ? 'Binding Requested' : '',
            instructions.trim(),
          ]
            .filter(Boolean)
            .join(' · ') || undefined,
          subtotalPkr: quote.subtotalPkr,
          commissionPkr: quote.commissionPkr,
          shopEarningsPkr: quote.shopEarningsPkr,
          paymentMethod,
          paymentStatus: 'unpaid',
          printStatus: initialPrintStatus,
          pricingSignature: quote.pricingSignature,
        };

        await createAuthenticatedOrder({
          ...orderObj,
          unitPagePricePkr: quote.unitPagePricePkr,
          sha256: uploadedFile.sha256,
        });

        createdAuthenticatedOrder = orderObj;

        if (isCash && shop.allowCashOnCollection) {
          await enqueueJobToAgent(orderObj);
        }

        createdOrderId = orderId;
        createdOrderNumber = orderNumber;
      } else {
        const guestOrder = await submitGuestOrder({
          shopId: shop.shopId,
          shopOwnerUid: shop.ownerUid,
          allowCashOnCollection: shop.allowCashOnCollection,
          customerName,
          customerPhone,
          customerEmail: customerEmail || undefined,
          fileId: uploadedFile.fileId,
          fileName: uploadedFile.originalName,
          fileMimeType: uploadedFile.mimeType,
          fileSizeBytes: uploadedFile.sizeBytes,
          effectivePages: quote.effectivePages,
          copies,
          paperSize,
          colorMode,
          sides,
          orientation,
          pageRange: pageSelection === 'custom' ? pageRange : undefined,
          instructions:
            [
              serviceType === 'photocopy' ? 'Service: Photocopy' : '',
              includeBinding ? 'Binding Requested' : '',
              instructions.trim(),
            ]
              .filter(Boolean)
              .join(' · ') || undefined,
          subtotalPkr: quote.subtotalPkr,
          commissionPkr: quote.commissionPkr,
          shopEarningsPkr: quote.shopEarningsPkr,
          pricingSignature: quote.pricingSignature,
          paymentMethod,
        });
        createdOrderId = guestOrder.orderId;
        createdOrderNumber = guestOrder.orderNumber;
      }

      if (isOnline) {
        const session = await initiateOnlinePayment({
          provider: paymentMethod,
          orderId: createdOrderId,
          orderNumber: createdOrderNumber,
          amountPkr: quote.subtotalPkr,
          customerPhone,
          customerEmail: customerEmail || undefined,
        });
        setPendingOnlineCheckout({
          orderId: createdOrderId,
          orderNumber: createdOrderNumber,
          provider: session.provider,
          mode: session.mode,
          txnRefNo: session.txnRefNo,
          amountPkr: quote.subtotalPkr,
          message: session.message,
          endpointUrl: session.endpointUrl,
          signedPayload: session.signedPayload,
          authenticatedOrder: createdAuthenticatedOrder,
        });
      } else {
        navigate(`/track/${encodeURIComponent(createdOrderNumber)}`, {
          state: { orderId: createdOrderId },
        });
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to create order.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSandboxVerify = async () => {
    if (!pendingOnlineCheckout) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      await verifySandboxPaymentCallback({
        provider: pendingOnlineCheckout.provider,
        txnRefNo: pendingOnlineCheckout.txnRefNo,
        orderId: pendingOnlineCheckout.orderNumber,
        amountPkr: pendingOnlineCheckout.amountPkr,
      });

      // Also sync authenticated Firestore order + payments + commissions + printJobs + agent queue
      if (pendingOnlineCheckout.authenticatedOrder && user && user.emailVerified) {
        await confirmOrderPayment({
          order: pendingOnlineCheckout.authenticatedOrder,
          provider: pendingOnlineCheckout.provider,
          transactionRef: pendingOnlineCheckout.txnRefNo,
          verifiedByUid: user.uid,
        });
        await enqueueJobToAgent({
          ...pendingOnlineCheckout.authenticatedOrder,
          paymentStatus: 'paid',
          printStatus: 'Payment Verified',
        });
      }

      navigate(`/track/${encodeURIComponent(pendingOnlineCheckout.orderNumber)}`, {
        state: { orderId: pendingOnlineCheckout.orderId },
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Sandbox verification failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16">
        <div className="h-48 rounded-xl bg-slate-100 animate-pulse border border-slate-200" />
      </div>
    );
  }

  if (loadError || !shop) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="border border-slate-200 rounded-xl p-8 bg-white text-center space-y-4">
          <ShieldAlert className="w-10 h-10 text-amber-600 mx-auto" />
          <h1 className="text-xl font-bold text-slate-900">Shop Unavailable</h1>
          <p className="text-sm text-slate-600">{loadError || 'Shop not found.'}</p>
          <Link
            to="/shops"
            className="inline-flex px-4 py-2 bg-blue-700 text-white text-sm font-semibold rounded-lg"
          >
            Browse Approved Shops
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      {/* Shop Header */}
      <div className="border border-slate-200 rounded-xl p-6 bg-white mb-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-1.5">
          <div className="text-xs text-emerald-700 font-medium">
            Verified Print Partner · {shop.city}, {shop.province}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">{shop.shopName}</h1>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-slate-600 pt-1">
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-slate-400" />
              {shop.publicAddress}, {shop.area}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Phone className="w-4 h-4 text-slate-400" />
              {shop.businessPhone}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-slate-400" />
              {shop.openingHours}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono-tabular bg-slate-50 p-3.5 rounded-lg border border-slate-200 shrink-0">
          <div>
            <span className="text-slate-500 block">A4 B&amp;W</span>
            <span className="font-bold text-slate-900">PKR {shop.pricing.a4Bw}</span>
          </div>
          <div>
            <span className="text-slate-500 block">A4 Color</span>
            <span className="font-bold text-slate-900">PKR {shop.pricing.a4Color}</span>
          </div>
          <div>
            <span className="text-slate-500 block">A3 B&amp;W</span>
            <span className="font-bold text-slate-900">PKR {shop.pricing.a3Bw}</span>
          </div>
          <div>
            <span className="text-slate-500 block">A3 Color</span>
            <span className="font-bold text-slate-900">PKR {shop.pricing.a3Color}</span>
          </div>
        </div>
      </div>

      {/* Payment Gateway Sandbox/Live Checkout Step if order placed online */}
      {pendingOnlineCheckout ? (
        <div className="max-w-2xl mx-auto border border-slate-200 rounded-xl p-8 bg-white space-y-6">
          <div className="flex items-start gap-3">
            <Lock className="w-6 h-6 text-blue-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                Complete Online Payment — {pendingOnlineCheckout.orderNumber}
              </h2>
              <p className="text-sm text-slate-600 mt-1">{pendingOnlineCheckout.message}</p>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-sm space-y-2 font-mono-tabular">
            <div className="flex justify-between">
              <span className="text-slate-500">Provider</span>
              <span className="font-semibold uppercase">{pendingOnlineCheckout.provider}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Transaction Ref</span>
              <span className="font-semibold">{pendingOnlineCheckout.txnRefNo}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Payable Total</span>
              <span className="font-bold text-slate-900">PKR {pendingOnlineCheckout.amountPkr}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Gateway Mode</span>
              <span className="font-semibold">
                {pendingOnlineCheckout.mode === 'live' ? 'Live Merchant API' : 'Sandbox Test Mode (Keys Unconfigured)'}
              </span>
            </div>
          </div>

          {submitError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              {submitError}
            </div>
          )}

          {pendingOnlineCheckout.mode === 'live' && pendingOnlineCheckout.endpointUrl && pendingOnlineCheckout.signedPayload ? (
            <form method="POST" action={pendingOnlineCheckout.endpointUrl} className="space-y-3">
              {Object.entries(pendingOnlineCheckout.signedPayload).map(([k, v]) => (
                <input key={k} type="hidden" name={k} value={v} />
              ))}
              <button
                type="submit"
                className="w-full py-3 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800"
              >
                Proceed to {pendingOnlineCheckout.provider.toUpperCase()} Secure Checkout
              </button>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                Merchant API keys for {pendingOnlineCheckout.provider.toUpperCase()} are not set in server environment variables. Order remains <strong>Unpaid</strong> until verified. For integration testing, you may run the explicit Sandbox Verification callback or track your unpaid order.
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSandboxVerify}
                  className="flex-1 py-2.5 px-4 bg-emerald-700 text-white text-sm font-semibold rounded-lg hover:bg-emerald-800 disabled:opacity-50"
                >
                  Simulate Sandbox Callback Verification
                </button>
                <button
                  type="button"
                  onClick={() =>
                    navigate(`/track/${encodeURIComponent(pendingOnlineCheckout.orderNumber)}`, {
                      state: { orderId: pendingOnlineCheckout.orderId },
                    })
                  }
                  className="flex-1 py-2.5 px-4 bg-white border border-slate-300 text-slate-900 text-sm font-semibold rounded-lg hover:bg-slate-50"
                >
                  View Unpaid Order Tracker
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={handlePlaceOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left 7 Columns: Upload + Print Configuration + Customer Info */}
          <div className="lg:col-span-7 space-y-6">
            {/* Step 1: Document Upload */}
            <section className="border border-slate-200 rounded-xl p-6 bg-white space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-slate-900">{t('uploadDocHeading')}</h2>
                <span className="text-xs text-slate-500">
                  PDF, JPG, JPEG, PNG · Max {settings?.maxUploadSizeMb || 20} MB
                </span>
              </div>

              <label className="block border-2 border-dashed border-slate-300 rounded-xl p-6 text-center cursor-pointer hover:border-blue-600 transition-colors bg-slate-50/50">
                <Upload className="w-7 h-7 text-blue-700 mx-auto mb-2" />
                <span className="text-sm font-semibold text-slate-900 block">
                  {uploading ? 'Validating & scanning file...' : 'Select PDF or Image from Device'}
                </span>
                <span className="text-xs text-slate-500 mt-1 block">
                  Files are validated by magic bytes and stored privately with auto-deletion
                </span>
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>

              {uploadError && (
                <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}

              {uploadedFile && (
                <div className="flex items-center justify-between p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg text-sm">
                  <div className="flex items-center gap-3 min-w-0">
                    <FileText className="w-5 h-5 text-emerald-700 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">{uploadedFile.originalName}</p>
                      <p className="text-xs text-slate-600 font-mono-tabular">
                        {uploadedFile.pageCount} page(s) · {(uploadedFile.sizeBytes / 1024).toFixed(1)} KB
                      </p>
                    </div>
                  </div>
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                </div>
              )}
            </section>

            {/* Step 2: Print Options */}
            <section className="border border-slate-200 rounded-xl p-6 bg-white space-y-4">
              <h2 className="text-lg font-bold text-slate-900">{t('printConfigHeading')}</h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Service Mode</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setServiceType('print')}
                      className={`py-2 text-sm font-semibold rounded-lg border transition-colors ${
                        serviceType === 'print'
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Digital Print
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setServiceType('photocopy');
                        setColorMode('bw');
                      }}
                      className={`py-2 text-sm font-semibold rounded-lg border transition-colors ${
                        serviceType === 'photocopy'
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Photocopy (PKR {shop.pricing.photocopy})
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Document Binding</label>
                  <button
                    type="button"
                    onClick={() => setIncludeBinding(!includeBinding)}
                    className={`w-full py-2 px-3 text-sm font-semibold rounded-lg border transition-colors ${
                      includeBinding
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {includeBinding
                      ? `Binding Added (+PKR ${shop.pricing.binding}/copy)`
                      : `Add Spiral Binding (+PKR ${shop.pricing.binding})`}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Paper Size</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['A4', 'A3'] as PaperSize[]).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setPaperSize(sz)}
                        className={`py-2 text-sm font-semibold rounded-lg border transition-colors ${
                          paperSize === sz
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Color Mode</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setColorMode('bw')}
                      className={`py-2 text-sm font-semibold rounded-lg border transition-colors ${
                        colorMode === 'bw'
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Black &amp; White
                    </button>
                    <button
                      type="button"
                      onClick={() => setColorMode('color')}
                      className={`py-2 text-sm font-semibold rounded-lg border transition-colors ${
                        colorMode === 'color'
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Full Color
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Sides</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSides('single')}
                      className={`py-2 text-sm font-semibold rounded-lg border transition-colors ${
                        sides === 'single'
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Single-Sided
                    </button>
                    <button
                      type="button"
                      onClick={() => setSides('double')}
                      className={`py-2 text-sm font-semibold rounded-lg border transition-colors ${
                        sides === 'double'
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Double-Sided
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Orientation</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['portrait', 'landscape'] as PrintOrientation[]).map((or) => (
                      <button
                        key={or}
                        type="button"
                        onClick={() => setOrientation(or)}
                        className={`py-2 text-sm font-semibold rounded-lg border capitalize transition-colors ${
                          orientation === or
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {or}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Number of Copies</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={copies}
                    onChange={(e) => setCopies(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Page Selection</label>
                  <select
                    value={pageSelection}
                    onChange={(e) => setPageSelection(e.target.value === 'custom' ? 'custom' : 'all')}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="all">All Pages</option>
                    <option value="custom">Custom Page Range</option>
                  </select>
                </div>
              </div>

              {pageSelection === 'custom' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Page Range (e.g. 1-4, 7, 9-12)
                  </label>
                  <input
                    type="text"
                    value={pageRange}
                    onChange={(e) => setPageRange(e.target.value)}
                    placeholder="1-5, 8"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                  />
                </div>
              )}
            </section>

            {/* Step 3: Customer & Payment Details */}
            <section className="border border-slate-200 rounded-xl p-6 bg-white space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-slate-900">{t('customerPaymentHeading')}</h2>
                {!user && (
                  <button
                    type="button"
                    onClick={() => signInWithGoogle('customer')}
                    className="text-xs font-semibold text-blue-700 hover:underline"
                  >
                    Optional: Sign in with Google for order history
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Customer Name *</label>
                  <input
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Hamza Tariq"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Mobile Number *</label>
                  <input
                    required
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="03XX-XXXXXXX"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email (Optional)</label>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Instructions (Optional)</label>
                  <input
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                    placeholder="Spiral binding, staple top-left..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-2">
                <label className="block text-xs font-medium text-slate-700 mb-2">Select Payment Method</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {[
                    { id: 'jazzcash', label: 'JazzCash Mobile Account' },
                    { id: 'easypaisa', label: 'Easypaisa Wallet' },
                    { id: 'bank', label: 'Bank / 1Link Payment' },
                    { id: 'cash_at_shop', label: 'Cash at Shop Counter' },
                    { id: 'pay_at_collection', label: 'Pay at Collection' },
                  ].map((m) => {
                    const gw = gateways.find((g) => g.provider === m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPaymentMethod(m.id as PaymentMethod)}
                        className={`p-3 text-left rounded-lg border transition-colors ${
                          paymentMethod === m.id
                            ? 'border-blue-700 bg-blue-50/70'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="text-sm font-semibold text-slate-900">{m.label}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {gw
                            ? gw.configured
                              ? 'Live Merchant Gateway'
                              : 'Sandbox Test Mode (Requires server verification)'
                            : shop.allowCashOnCollection
                            ? 'Shop allows cash-on-collection queue'
                            : 'Shop confirms cash before printing'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          </div>

          {/* Right 5 Columns: Authoritative Print Summary */}
          <aside className="lg:col-span-5 lg:sticky lg:top-24 border border-slate-200 rounded-xl p-6 bg-white space-y-5">
            <div className="flex items-center gap-2 text-slate-900 font-bold text-lg pb-3 border-b border-slate-100">
              <Printer className="w-5 h-5 text-blue-700" />
              <span>{t('orderSummaryHeading')}</span>
            </div>

            {!uploadedFile ? (
              <p className="text-sm text-slate-500 py-4">
                Upload a PDF or image document to calculate the exact server-verified PKR quote.
              </p>
            ) : (
              <div className="space-y-3 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">File</span>
                  <span className="font-medium text-slate-900 truncate max-w-[210px]">
                    {uploadedFile.originalName}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Pages × Copies</span>
                  <span className="font-mono-tabular font-medium">
                    {quote ? quote.effectivePages : uploadedFile.pageCount} × {copies}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Configuration</span>
                  <span className="font-medium">
                    {serviceType === 'photocopy' ? 'Photocopy' : 'Print'} · {paperSize} · {colorMode === 'color' ? 'Color' : 'B&W'} · {sides === 'double' ? 'Double' : 'Single'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Rate / Page</span>
                  <span className="font-mono-tabular font-medium">
                    {quoting ? 'Calculating...' : quote ? `PKR ${quote.unitPagePricePkr}` : '—'}
                  </span>
                </div>
                {quote && quote.bindingFeePkr > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Binding Fee</span>
                    <span className="font-mono-tabular font-medium">PKR {quote.bindingFeePkr}</span>
                  </div>
                )}
                <div className="pt-3 border-t border-slate-200 flex justify-between items-baseline">
                  <span className="font-bold text-slate-900">Server-Verified Total</span>
                  <span className="text-2xl font-bold text-blue-700 font-mono-tabular">
                    {quote ? `PKR ${quote.subtotalPkr}` : '—'}
                  </span>
                </div>
              </div>
            )}

            {submitError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                {submitError}
              </div>
            )}

            <button
              type="submit"
              disabled={!uploadedFile || !quote || submitting || quoting}
              className="w-full py-3 px-4 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800 disabled:opacity-50 transition-colors"
            >
              {submitting ? 'Creating Order...' : t('placeOrderBtn')}
            </button>

            <p className="text-xs text-slate-500 leading-relaxed">
              Prices are calculated and signed on the server. Unpaid cash orders remain held until verified by {shop.shopName}.
            </p>
          </aside>
        </form>
      )}
    </div>
  );
}
