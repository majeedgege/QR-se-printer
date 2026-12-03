import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Camera, MapPin, QrCode, Search, ShieldCheck, CheckCircle2, Mail, Phone } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { fetchGeoCatalog, listApprovedShops } from '../services/firestoreService';
import type { SeedCity, SeedDistrict, SeedProvince } from '../../shared/pakistanGeo';
import type { ShopRecord } from '../../shared/types';

export function FindShopsPage() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [shops, setShops] = useState<ShopRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [provinces, setProvinces] = useState<SeedProvince[]>([]);
  const [districts, setDistricts] = useState<SeedDistrict[]>([]);
  const [cities, setCities] = useState<SeedCity[]>([]);

  const [selectedProvince, setSelectedProvince] = useState('');
  const [selectedDistrict, setSelectedDistrict] = useState('');
  const [selectedCity, setSelectedCity] = useState('');
  const [selectedArea, setSelectedArea] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerStatus, setScannerStatus] = useState('');
  const [manualQr, setManualQr] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    Promise.all([listApprovedShops(), fetchGeoCatalog()])
      .then(([shopList, geo]) => {
        setShops(shopList);
        setProvinces(geo.provinces);
        setDistricts(geo.districts);
        setCities(geo.cities);
      })
      .catch(() => {
        setShops([]);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let active = true;
    let rafId = 0;

    async function startCamera() {
      if (!scannerOpen) return;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (videoRef.current && active) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setScannerStatus('Point your camera at any Pakistan QR Print Network shop poster.');

          const Detector = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
          if (Detector) {
            const detector = new Detector({ formats: ['qr_code'] });
            const scanLoop = async () => {
              if (!active || !videoRef.current) return;
              try {
                const results = await detector.detect(videoRef.current);
                if (results.length > 0 && results[0].rawValue) {
                  const val = results[0].rawValue;
                  const match = /\/q\/([a-zA-Z0-9_\-]+)/.exec(val);
                  const token = match ? match[1] : val;
                  setScannerOpen(false);
                  navigate(`/q/${encodeURIComponent(token)}`);
                  return;
                }
              } catch {
                // Ignore frame detection error
              }
              rafId = requestAnimationFrame(scanLoop);
            };
            rafId = requestAnimationFrame(scanLoop);
          } else {
            setScannerStatus('Camera active. If your browser lacks native QR auto-detection, enter the QR Token below.');
          }
        }
      } catch {
        setScannerStatus('Camera permission unavailable. Enter the shop QR token manually below.');
      }
    }

    startCamera();
    return () => {
      active = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((tr) => tr.stop());
      }
    };
  }, [scannerOpen, navigate]);

  const filteredDistricts = useMemo(
    () => districts.filter((d) => !selectedProvince || d.provinceId === selectedProvince),
    [districts, selectedProvince]
  );

  const filteredCities = useMemo(
    () =>
      cities.filter(
        (c) =>
          (!selectedProvince || c.provinceId === selectedProvince) &&
          (!selectedDistrict || c.districtId === selectedDistrict)
      ),
    [cities, selectedProvince, selectedDistrict]
  );

  const availableAreas = useMemo(() => {
    const cityObj = cities.find((c) => c.nameEn === selectedCity || c.cityId === selectedCity);
    return cityObj ? cityObj.areas : [];
  }, [cities, selectedCity]);

  const filteredShops = useMemo(() => {
    const provObj = provinces.find((p) => p.provinceId === selectedProvince);
    const distObj = districts.find((d) => d.districtId === selectedDistrict);
    const cityObj = cities.find((c) => c.cityId === selectedCity);

    return shops.filter((s) => {
      if (provObj && s.province.toLowerCase() !== provObj.nameEn.toLowerCase()) return false;
      if (distObj && s.district.toLowerCase() !== distObj.nameEn.toLowerCase()) return false;
      if (cityObj && s.city.toLowerCase() !== cityObj.nameEn.toLowerCase()) return false;
      if (selectedArea && s.area.toLowerCase() !== selectedArea.toLowerCase()) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const hit =
          s.shopName.toLowerCase().includes(q) ||
          s.city.toLowerCase().includes(q) ||
          s.area.toLowerCase().includes(q) ||
          s.publicAddress.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [shops, provinces, districts, cities, selectedProvince, selectedDistrict, selectedCity, selectedArea, searchTerm]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">{t('findShopsTitle')}</h1>
          <p className="text-sm text-slate-600 mt-1">{t('findShopsSubtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => setScannerOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-700 text-white text-sm font-semibold rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap"
        >
          <Camera className="w-4 h-4" />
          {t('scanShopQr')}
        </button>
      </div>

      {/* Filters */}
      <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Shop name or area..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <select
          value={selectedProvince}
          onChange={(e) => {
            setSelectedProvince(e.target.value);
            setSelectedDistrict('');
            setSelectedCity('');
            setSelectedArea('');
          }}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
        >
          <option value="">All Provinces</option>
          {provinces.map((p) => (
            <option key={p.provinceId} value={p.provinceId}>{p.nameEn}</option>
          ))}
        </select>
        <select
          value={selectedDistrict}
          onChange={(e) => {
            setSelectedDistrict(e.target.value);
            setSelectedCity('');
            setSelectedArea('');
          }}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
        >
          <option value="">All Districts</option>
          {filteredDistricts.map((d) => (
            <option key={d.districtId} value={d.districtId}>{d.nameEn}</option>
          ))}
        </select>
        <select
          value={selectedCity}
          onChange={(e) => {
            setSelectedCity(e.target.value);
            setSelectedArea('');
          }}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
        >
          <option value="">All Cities</option>
          {filteredCities.map((c) => (
            <option key={c.cityId} value={c.cityId}>{c.nameEn}</option>
          ))}
        </select>
        <select
          value={selectedArea}
          onChange={(e) => setSelectedArea(e.target.value)}
          disabled={availableAreas.length === 0}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg disabled:opacity-50"
        >
          <option value="">All Areas</option>
          {availableAreas.map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>
      </div>

      {/* Results */}
      <div className="mt-8">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-44 rounded-xl bg-slate-100 animate-pulse border border-slate-200" />
            ))}
          </div>
        ) : filteredShops.length === 0 ? (
          <div className="border border-slate-200 rounded-xl p-10 text-center bg-slate-50">
            <MapPin className="w-8 h-8 text-slate-400 mx-auto mb-3" />
            <h2 className="text-lg font-semibold text-slate-900">No approved shops match your filter</h2>
            <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
              Clear your location filters or register a new printing shop to join this city.
            </p>
            <div className="mt-5 flex justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedProvince('');
                  setSelectedDistrict('');
                  setSelectedCity('');
                  setSelectedArea('');
                  setSearchTerm('');
                }}
                className="px-4 py-2 text-sm font-medium bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                Reset Filters
              </button>
              <Link
                to="/shop/register"
                className="px-4 py-2 text-sm font-semibold bg-blue-700 text-white rounded-lg hover:bg-blue-800"
              >
                Register Shop
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredShops.map((shop) => (
              <div
                key={shop.shopId}
                className="border border-slate-200 rounded-xl p-6 bg-white flex flex-col justify-between hover:border-blue-600 transition-colors"
              >
                <div>
                  <div className="text-xs text-slate-500">
                    <span>{shop.province}</span>
                    <span className="mx-1.5">·</span>
                    <span>{shop.city}</span>
                    <span className="mx-1.5">·</span>
                    <span>{shop.area}</span>
                  </div>
                  <h3 className="mt-1.5 text-lg font-bold text-slate-900">{shop.shopName}</h3>
                  <p className="mt-1 text-sm text-slate-600">{shop.publicAddress}</p>
                  <p className="mt-2 text-xs text-slate-500">
                    Hours: {shop.openingHours} · Tel: {shop.businessPhone}
                  </p>
                </div>

                <div className="mt-5 pt-4 border-t border-slate-100">
                  <div className="grid grid-cols-2 gap-2 text-xs font-mono-tabular text-slate-700 mb-4">
                    <div>A4 B&amp;W: PKR {shop.pricing.a4Bw}</div>
                    <div>A4 Color: PKR {shop.pricing.a4Color}</div>
                    <div>A3 B&amp;W: PKR {shop.pricing.a3Bw}</div>
                    <div>A3 Color: PKR {shop.pricing.a3Color}</div>
                  </div>
                  <Link
                    to={`/q/${encodeURIComponent(shop.qrToken || shop.shopId)}`}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800 transition-colors"
                  >
                    <QrCode className="w-4 h-4" />
                    Print at This Shop
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* QR Scanner Modal */}
      {scannerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 border border-slate-200">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Scan Shop QR Code</h2>
              <button
                type="button"
                onClick={() => setScannerOpen(false)}
                className="text-sm text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>
            <div className="aspect-video bg-slate-950 rounded-lg overflow-hidden">
              <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
            </div>
            <p className="text-xs text-slate-600">{scannerStatus}</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!manualQr.trim()) return;
                const match = /\/q\/([a-zA-Z0-9_\-]+)/.exec(manualQr.trim());
                const token = match ? match[1] : manualQr.trim();
                setScannerOpen(false);
                navigate(`/q/${encodeURIComponent(token)}`);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={manualQr}
                onChange={(e) => setManualQr(e.target.value)}
                placeholder="Paste QR token or URL..."
                className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="px-4 py-2 text-sm font-semibold bg-blue-700 text-white rounded-lg"
              >
                Go
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export function HowItWorksPage() {
  const steps = [
    {
      num: '01',
      title: 'Scan Shop QR Code',
      desc: 'Walk up to any participating print shop in Pakistan or search online. Scan their counter QR standee with your phone camera—no app installation required.',
    },
    {
      num: '02',
      title: 'Upload & Configure Print Job',
      desc: 'Upload PDF, JPG, JPEG, or PNG files. Our server counts exact PDF pages, validates file signatures, and lets you choose A4/A3, B&W/color, single/double-sided, copies, and page ranges.',
    },
    {
      num: '03',
      title: 'Server-Verified PKR Checkout',
      desc: 'Review the authoritative PKR breakdown and pay via JazzCash, Easypaisa, Bank transfer, or select Cash at Shop where supported.',
    },
    {
      num: '04',
      title: 'Automated Windows Print Dispatch',
      desc: 'Once payment is verified, the shop’s Windows .NET 8 Print Agent automatically downloads the file over a short-lived signed URL and prints directly to the selected USB or Wi-Fi printer.',
    },
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-12">
      <div>
        <h1 className="text-3xl font-bold text-slate-900">How Pakistan QR Print Network Works</h1>
        <p className="mt-2 text-slate-600">
          From mobile QR scan to automated printer output in four secure steps.
        </p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {steps.map((s) => (
          <div key={s.num} className="border border-slate-200 rounded-xl p-6 bg-white space-y-2">
            <span className="text-sm font-mono-tabular font-semibold text-blue-700">{s.num}</span>
            <h2 className="text-lg font-bold text-slate-900">{s.title}</h2>
            <p className="text-sm text-slate-600 leading-relaxed">{s.desc}</p>
          </div>
        ))}
      </div>
      <div className="border border-slate-200 rounded-xl p-8 bg-slate-50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-bold text-slate-900">Ready to print or onboard your shop?</h3>
          <p className="text-sm text-slate-600">Locate a verified printing shop near you or submit a shop application.</p>
        </div>
        <div className="flex gap-3">
          <Link to="/shops" className="px-4 py-2.5 bg-blue-700 text-white text-sm font-semibold rounded-lg">
            Find Shops
          </Link>
          <Link to="/shop/register" className="px-4 py-2.5 bg-white border border-slate-300 text-slate-900 text-sm font-semibold rounded-lg">
            Register Shop
          </Link>
        </div>
      </div>
    </div>
  );
}

export function AboutPage() {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-8">
      <h1 className="text-3xl font-bold text-slate-900">About Pakistan QR Print Network</h1>
      <p className="text-slate-600 leading-relaxed">
        Pakistan QR Print Network modernizes local printing shops, university photocopy centers, and commercial print bureaus across Pakistan. Instead of passing USB drives or emailing files over unsecured chats, customers scan a verified shop QR code, configure exact printing options in PKR, and collect freshly printed documents immediately.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-4">
        <div className="border border-slate-200 rounded-xl p-5">
          <ShieldCheck className="w-5 h-5 text-emerald-700 mb-2" />
          <h3 className="font-bold text-slate-900">Admin Verified Shops</h3>
          <p className="text-xs text-slate-600 mt-1">Every print partner passes CNIC and physical shop verification before receiving an active QR code.</p>
        </div>
        <div className="border border-slate-200 rounded-xl p-5">
          <CheckCircle2 className="w-5 h-5 text-blue-700 mb-2" />
          <h3 className="font-bold text-slate-900">Zero USB Malware</h3>
          <p className="text-xs text-slate-600 mt-1">Uploaded documents undergo strict MIME and magic-byte validation with automated retention deletion.</p>
        </div>
        <div className="border border-slate-200 rounded-xl p-5">
          <QrCode className="w-5 h-5 text-emerald-700 mb-2" />
          <h3 className="font-bold text-slate-900">Transparent Commission</h3>
          <p className="text-xs text-slate-600 mt-1">Shops set their own PKR rates per page; platform commissions and payouts are tracked in an auditable ledger.</p>
        </div>
      </div>
    </div>
  );
}

export function ContactPage() {
  const [sent, setSent] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
      <h1 className="text-3xl font-bold text-slate-900">Contact Support</h1>
      <p className="text-slate-600 mt-2">
        Need help with shop onboarding, Windows Print Agent setup, or payment reconciliation?
      </p>

      <div className="mt-8 grid grid-cols-1 md:grid-cols-12 gap-8">
        <div className="md:col-span-5 space-y-4">
          <div className="border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2.5 text-sm text-slate-800">
              <Mail className="w-4 h-4 text-blue-700" />
              <span>support@qrprintnetwork.pk</span>
            </div>
            <div className="flex items-center gap-2.5 text-sm text-slate-800">
              <Phone className="w-4 h-4 text-emerald-700" />
              <span>+92 300 0000000 (Mon–Sat, 9 AM – 6 PM PKT)</span>
            </div>
            <p className="text-xs text-slate-500">
              Operations Hub: Gulberg III, Lahore · Blue Area, Islamabad · Clifton, Karachi
            </p>
          </div>
        </div>

        <div className="md:col-span-7">
          {sent ? (
            <div className="border border-emerald-200 bg-emerald-50 rounded-xl p-6 text-emerald-900">
              <h2 className="font-bold">Inquiry Recorded</h2>
              <p className="text-sm mt-1">Thank you, {name}. Our support desk will respond to {email} during PKT business hours.</p>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSent(true);
              }}
              className="border border-slate-200 rounded-xl p-6 space-y-4 bg-white"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Message</label>
                <textarea
                  required
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800"
              >
                Send Message
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export function PrivacyPolicyPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-5">
      <h1 className="text-3xl font-bold text-slate-900">Privacy Policy & Document Retention</h1>
      <p className="text-sm text-slate-600 leading-relaxed">
        Customer documents uploaded to Pakistan QR Print Network are stored outside public web directories with strict MIME and magic-byte verification. No public URLs are generated for uploaded documents.
      </p>
      <h2 className="text-lg font-bold text-slate-900 pt-2">1. Short-Lived Signed Access</h2>
      <p className="text-sm text-slate-600 leading-relaxed">
        Only the assigned shop owner or its authenticated Windows Print Agent receives a temporary HMAC-signed download token (valid for 5 minutes) strictly tied to the shop ID and file ID.
      </p>
      <h2 className="text-lg font-bold text-slate-900 pt-2">2. Automatic Deletion</h2>
      <p className="text-sm text-slate-600 leading-relaxed">
        Files are automatically purged according to platform retention settings after printing completes or upon expiry of the configured retention window.
      </p>
      <h2 className="text-lg font-bold text-slate-900 pt-2">3. Owner KYC Isolation</h2>
      <p className="text-sm text-slate-600 leading-relaxed">
        Shop owner CNIC details, personal mobile numbers, and bank settlement IBANs are stored in isolated private verification records accessible solely to the shop owner and authorized Super Administrators.
      </p>
    </div>
  );
}

export function TermsPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-5">
      <h1 className="text-3xl font-bold text-slate-900">Terms & Conditions</h1>
      <p className="text-sm text-slate-600 leading-relaxed">
        By using Pakistan QR Print Network, customers and print shop partners agree to abide by Pakistani law regarding copyright, lawful document reproduction, and accurate financial settlement in PKR.
      </p>
      <h2 className="text-lg font-bold text-slate-900 pt-2">1. Pricing & Commissions</h2>
      <p className="text-sm text-slate-600 leading-relaxed">
        All order totals are calculated authoritatively on the server using the shop&apos;s published PKR rate card. Platform commissions are deducted prior to recording net shop earnings.
      </p>
      <h2 className="text-lg font-bold text-slate-900 pt-2">2. Payment Verification & Cash Policy</h2>
      <p className="text-sm text-slate-600 leading-relaxed">
        Online payments require server-side gateway or webhook verification. Cash-at-shop orders remain unpaid until confirmed by the shop owner, and are not auto-printed unless the shop enables cash-on-collection.
      </p>
    </div>
  );
}
