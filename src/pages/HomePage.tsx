import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, QrCode, Search, ShieldCheck, Printer, Smartphone, Globe } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { listApprovedShops } from '../services/firestoreService';
import type { ShopRecord } from '../../shared/types';

export function HomePage() {
  const { t, toggleLang } = useLanguage();
  const navigate = useNavigate();
  const [qrInput, setQrInput] = useState('');
  const [featuredShops, setFeaturedShops] = useState<ShopRecord[]>([]);

  useEffect(() => {
    listApprovedShops()
      .then((shops) => setFeaturedShops(shops.slice(0, 4)))
      .catch(() => setFeaturedShops([]));
  }, []);

  const handleOpenQr = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = qrInput.trim();
    if (!cleaned) return;
    // Support pasting full URL or raw shop/QR token
    const match = /\/q\/([a-zA-Z0-9_\-]+)/.exec(cleaned);
    const token = match ? match[1] : cleaned;
    navigate(`/q/${encodeURIComponent(token)}`);
  };

  return (
    <main className="bg-white">
      {/* Compact Workspace Utility Strip (below top bar) */}
      <div className="border-b border-slate-100 bg-slate-50/70">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
          <div className="flex items-center gap-3">
            <span>All-Pakistan Verified Print Network</span>
            <span aria-hidden="true">·</span>
            <span>PKR Pricing</span>
            <span aria-hidden="true">·</span>
            <span>Asia/Karachi</span>
          </div>
          <div className="flex items-center gap-4">
            <Link to="/my-orders" className="font-medium text-slate-700 hover:text-blue-700">
              {t('myOrdersNav')}
            </Link>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={toggleLang}
              className="inline-flex items-center gap-1.5 font-medium text-blue-700 hover:underline"
            >
              <Globe className="w-3.5 h-3.5" />
              {t('languageToggle')}
            </button>
          </div>
        </div>
      </div>

      {/* Hero Section */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between space-y-8">
            <div className="space-y-5">
              <p className="text-sm font-medium text-emerald-700">
                National QR Printing Infrastructure · Punjab · Sindh · KPK · Balochistan · ICT
              </p>
              <h1 className="text-3xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-tight text-slate-900 leading-[1.15] text-balance">
                {t('heroTitle')}
              </h1>
              <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
                {t('heroSubtitle')}
              </p>
            </div>

            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  to="/shops"
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap"
                >
                  <Search className="w-4 h-4" />
                  {t('ctaFindShop')}
                </Link>
                <Link
                  to="/shop/register"
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap"
                >
                  {t('ctaRegisterShop')}
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>

              <form onSubmit={handleOpenQr} className="flex flex-col sm:flex-row gap-2 max-w-lg pt-2">
                <div className="relative flex-1">
                  <QrCode className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={qrInput}
                    onChange={(e) => setQrInput(e.target.value)}
                    placeholder="Enter shop QR code or shop ID..."
                    className="w-full pl-10 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2.5 text-sm font-medium text-slate-900 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap"
                >
                  Open Shop QR
                </button>
              </form>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[300px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
              <img
                src={`${import.meta.env.BASE_URL}src/assets/images/hero_print_network_1796206090207.jpg`}
                alt="Customer scanning QR code at a modern printing shop in Pakistan"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>

        {/* Full-width 4-Column Operational Summary Strip below Hero */}
        <div className="mt-12 pt-8 border-t border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-6">
          <div>
            <p className="text-xs font-medium text-slate-500">Customer Access</p>
            <p className="mt-1 text-xl font-bold text-slate-900">Zero App Required</p>
            <p className="mt-1 text-xs text-slate-600">Works in Chrome & Safari on any mobile camera scan</p>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Pricing & Settlement</p>
            <p className="mt-1 text-xl font-bold text-slate-900 font-mono-tabular">PKR Authoritative</p>
            <p className="mt-1 text-xs text-slate-600">Server-verified JazzCash, Easypaisa, Bank & Cash</p>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Shop Automation</p>
            <p className="mt-1 text-xl font-bold text-slate-900">.NET 8 Print Agent</p>
            <p className="mt-1 text-xs text-slate-600">Auto-dispatches verified jobs to USB & Wi-Fi printers</p>
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Document Privacy</p>
            <p className="mt-1 text-xl font-bold text-slate-900">Short-Lived Signed URLs</p>
            <p className="mt-1 text-xs text-slate-600">Magic-byte validation & auto-purge retention policy</p>
          </div>
        </div>
      </section>

      {/* Capabilities Asymmetric Grid */}
      <section className="bg-slate-50 border-y border-slate-200 py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              Built for Pakistan&apos;s printing ecosystem
            </h2>
            <p className="mt-2 text-slate-600">
              Every transaction is coordinated end-to-end across customer browsers, verified print shops, Windows printer spools, and Super Admin governance.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                <img
                  src={`${import.meta.env.BASE_URL}src/assets/images/showcase_qr_counter_1796206090646.jpg`}
                  alt="Countertop QR standee for walk-in printing"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-6 space-y-2 flex-1">
                <div className="flex items-center gap-2 text-blue-700 text-sm font-semibold">
                  <QrCode className="w-4 h-4" />
                  <span>01. Instant Countertop QR Portal</span>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Approved shops receive a unique downloadable PNG and printable PDF QR poster. Customers upload PDF, JPG, or PNG files, preview exact page counts and PKR totals, and pay in seconds.
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                <img
                  src={`${import.meta.env.BASE_URL}src/assets/images/showcase_print_agent_1796206091406.jpg`}
                  alt="Windows 10 and 11 Automatic Print Agent"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-6 space-y-2 flex-1">
                <div className="flex items-center gap-2 text-emerald-700 text-sm font-semibold">
                  <Printer className="w-4 h-4" />
                  <span>02. Windows Automatic Print Agent</span>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  A dedicated C# .NET 8 desktop agent connects via scoped device tokens, fetches verified jobs, enforces A4/A3, B&amp;W/color, duplex, and copies, and updates print status in real time.
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                <img
                  src={`${import.meta.env.BASE_URL}src/assets/images/showcase_mobile_companion_1796206091675.jpg`}
                  alt="Android Shop Management Application"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-6 space-y-2 flex-1">
                <div className="flex items-center gap-2 text-blue-700 text-sm font-semibold">
                  <Smartphone className="w-4 h-4" />
                  <span>03. Android Shop Companion</span>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Shop owners monitor live order alerts, confirm cash-at-shop collections, track daily PKR earnings, and show their shop QR code directly from the Kotlin Android Studio app.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Active Approved Shops Directory Preview */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Verified Printing Shops</h2>
            <p className="text-sm text-slate-600 mt-1">
              Approved shops live on the network with active QR portals and PKR rate cards.
            </p>
          </div>
          <Link to="/shops" className="text-sm font-semibold text-blue-700 hover:underline whitespace-nowrap">
            Browse All Locations →
          </Link>
        </div>

        {featuredShops.length === 0 ? (
          <div className="border border-slate-200 rounded-xl p-8 bg-slate-50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-slate-900 font-semibold">
                <ShieldCheck className="w-5 h-5 text-emerald-700" />
                <span>Ready for Shop Onboarding</span>
              </div>
              <p className="text-sm text-slate-600 max-w-xl">
                No printing shops have been approved yet. Register a shop through the Shop Portal and approve it from the Super Admin Dashboard to publish its live QR portal here.
              </p>
            </div>
            <Link
              to="/shop/register"
              className="px-4 py-2.5 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800 whitespace-nowrap"
            >
              Register First Shop
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {featuredShops.map((shop) => (
              <Link
                key={shop.shopId}
                to={`/q/${encodeURIComponent(shop.qrToken || shop.shopId)}`}
                className="border border-slate-200 rounded-xl p-5 hover:border-blue-600 transition-colors flex flex-col justify-between bg-white"
              >
                <div>
                  <div className="text-xs text-slate-500">
                    <span>{shop.city}</span>
                    <span className="mx-1.5">·</span>
                    <span>{shop.area}</span>
                  </div>
                  <h3 className="mt-1.5 text-base font-bold text-slate-900">{shop.shopName}</h3>
                  <p className="mt-1 text-xs text-slate-600 line-clamp-2">{shop.publicAddress}</p>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="font-mono-tabular text-slate-700">
                    A4 B&amp;W: PKR {shop.pricing.a4Bw}
                  </span>
                  <span className="font-semibold text-blue-700">Open QR →</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
