import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Building2, CheckCircle2, LogIn, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  DEFAULT_PLATFORM_SETTINGS,
  fetchGeoCatalog,
  getMyShops,
  registerNewShop,
} from '../services/firestoreService';
import type { SeedCity, SeedDistrict, SeedProvince } from '../../shared/pakistanGeo';

export function ShopLoginPage() {
  const { user, signInWithGoogle } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');

  useEffect(() => {
    if (user) {
      getMyShops(user.uid).then((shops) => {
        if (shops.length > 0) {
          navigate('/shop/dashboard');
        }
      });
    }
  }, [user, navigate]);

  const handleLogin = async () => {
    setError('');
    try {
      const signed = await signInWithGoogle('shop_owner');
      if (signed) {
        const shops = await getMyShops(signed.uid);
        navigate(shops.length > 0 ? '/shop/dashboard' : '/shop/register');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-16">
      <div className="border border-slate-200 rounded-xl p-8 bg-white space-y-6">
        <div className="space-y-2 text-center">
          <Building2 className="w-8 h-8 text-blue-700 mx-auto" />
          <h1 className="text-2xl font-bold text-slate-900">Shop Owner Portal</h1>
          <p className="text-sm text-slate-600">
            Sign in with your verified Google account to manage orders, PKR rates, QR posters, and Windows Print Agents.
          </p>
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={handleLogin}
          className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800 transition-colors"
        >
          <LogIn className="w-4 h-4" />
          Sign in with Google
        </button>

        <div className="pt-4 border-t border-slate-100 text-center text-xs text-slate-600">
          New printing partner?{' '}
          <Link to="/shop/register" className="text-blue-700 font-semibold hover:underline">
            Register your shop
          </Link>
        </div>
      </div>
    </div>
  );
}

export function ShopRegisterPage() {
  const { user, signInWithGoogle } = useAuth();
  const navigate = useNavigate();

  const [provinces, setProvinces] = useState<SeedProvince[]>([]);
  const [districts, setDistricts] = useState<SeedDistrict[]>([]);
  const [cities, setCities] = useState<SeedCity[]>([]);

  const [ownerFullName, setOwnerFullName] = useState('');
  const [shopName, setShopName] = useState('');
  const [mobile, setMobile] = useState('');
  const [provinceId, setProvinceId] = useState('punjab');
  const [districtId, setDistrictId] = useState('lahore');
  const [cityId, setCityId] = useState('lahore');
  const [area, setArea] = useState('Gulberg III');
  const [address, setAddress] = useState('');
  const [openingHours, setOpeningHours] = useState('09:00 AM - 09:00 PM');
  const [cnicNumber, setCnicNumber] = useState('');
  const [bankTitle, setBankTitle] = useState('');
  const [bankIban, setBankIban] = useState('');
  const [shopPhotoUrl, setShopPhotoUrl] = useState('');
  const [businessDocUrl, setBusinessDocUrl] = useState('');

  const [a4Bw, setA4Bw] = useState(DEFAULT_PLATFORM_SETTINGS.defaultA4BwPkr);
  const [a4Color, setA4Color] = useState(DEFAULT_PLATFORM_SETTINGS.defaultA4ColorPkr);
  const [a3Bw, setA3Bw] = useState(DEFAULT_PLATFORM_SETTINGS.defaultA3BwPkr);
  const [a3Color, setA3Color] = useState(DEFAULT_PLATFORM_SETTINGS.defaultA3ColorPkr);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedShopId, setSubmittedShopId] = useState('');

  useEffect(() => {
    fetchGeoCatalog().then((geo) => {
      setProvinces(geo.provinces);
      setDistricts(geo.districts);
      setCities(geo.cities);
    });
  }, []);

  useEffect(() => {
    if (user?.displayName && !ownerFullName) {
      setOwnerFullName(user.displayName);
    }
  }, [user, ownerFullName]);

  const filteredDistricts = useMemo(
    () => districts.filter((d) => d.provinceId === provinceId),
    [districts, provinceId]
  );

  const filteredCities = useMemo(
    () => cities.filter((c) => c.provinceId === provinceId && (!districtId || c.districtId === districtId)),
    [cities, provinceId, districtId]
  );

  const selectedCityObj = useMemo(
    () => cities.find((c) => c.cityId === cityId),
    [cities, cityId]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    let activeUser = user;
    if (!activeUser) {
      try {
        activeUser = await signInWithGoogle('shop_owner');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Google Sign-In required to register a shop.');
        return;
      }
    }
    if (!activeUser || !activeUser.email) {
      setError('Verified Google account is required.');
      return;
    }

    const provName = provinces.find((p) => p.provinceId === provinceId)?.nameEn || provinceId;
    const distName = districts.find((d) => d.districtId === districtId)?.nameEn || districtId;
    const cityName = selectedCityObj?.nameEn || cityId;

    setSubmitting(true);
    try {
      const res = await registerNewShop({
        ownerUid: activeUser.uid,
        ownerFullName,
        ownerEmail: activeUser.email,
        mobile,
        shopName,
        province: provName,
        district: distName,
        city: cityName,
        area: area || 'Main Market',
        address,
        openingHours,
        cnicNumber,
        bankTitle,
        bankIban,
        shopPhotoUrl,
        businessDocUrl,
        pricing: {
          a4Bw,
          a4Color,
          a3Bw,
          a3Color,
          doubleSidedDiscountPct: 10,
          photocopy: a4Bw,
          binding: 100,
        },
      });
      setSubmittedShopId(res.shopId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Shop registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedShopId) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="border border-emerald-200 bg-emerald-50 rounded-xl p-8 space-y-4">
          <CheckCircle2 className="w-10 h-10 text-emerald-700" />
          <h1 className="text-2xl font-bold text-slate-900">Application Submitted for Review</h1>
          <p className="text-sm text-slate-700 leading-relaxed">
            Your shop registration (<span className="font-mono-tabular font-semibold">{submittedShopId}</span>) is currently <strong>Pending</strong>. An administrator will verify your CNIC and shop details before activating your customer-facing QR code.
          </p>
          <button
            type="button"
            onClick={() => navigate('/shop/dashboard')}
            className="px-5 py-2.5 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800"
          >
            Go to Shop Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="mb-8 space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">Register Your Printing Shop</h1>
        <p className="text-sm text-slate-600">
          Join the Pakistan QR Print Network. Approved shops receive a unique QR portal, PKR settlement ledger, and Windows Automatic Print Agent access.
        </p>
      </div>

      {!user && (
        <div className="mb-6 p-4 bg-blue-50 border border-blue-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-sm text-blue-900">
            <ShieldCheck className="w-5 h-5 text-blue-700 shrink-0" />
            <span>Sign in with your verified Google account to bind ownership to your shop.</span>
          </div>
          <button
            type="button"
            onClick={() => signInWithGoogle('shop_owner')}
            className="px-4 py-2 bg-blue-700 text-white text-xs font-semibold rounded-lg hover:bg-blue-800 whitespace-nowrap"
          >
            Connect Google Account
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="border border-slate-200 rounded-xl p-6 sm:p-8 bg-white space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Owner Full Name *</label>
            <input
              required
              value={ownerFullName}
              onChange={(e) => setOwnerFullName(e.target.value)}
              placeholder="e.g. Muhammad Bilal"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Shop Name *</label>
            <input
              required
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              placeholder="e.g. Al-Noor Digital Print Center"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Mobile Number *</label>
            <input
              required
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder="0300-1234567"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Owner CNIC Number *</label>
            <input
              required
              minLength={13}
              maxLength={18}
              value={cnicNumber}
              onChange={(e) => setCnicNumber(e.target.value)}
              placeholder="35202-1234567-1"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
            />
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100">
          <h2 className="text-sm font-bold text-slate-900 mb-3">Shop Location (Pakistan)</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Province *</label>
              <select
                value={provinceId}
                onChange={(e) => {
                  const p = e.target.value;
                  setProvinceId(p);
                  const firstDist = districts.find((d) => d.provinceId === p);
                  setDistrictId(firstDist?.districtId || '');
                  const firstCity = cities.find((c) => c.provinceId === p);
                  setCityId(firstCity?.cityId || '');
                  setArea(firstCity?.areas[0] || '');
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {provinces.map((p) => (
                  <option key={p.provinceId} value={p.provinceId}>{p.nameEn}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">District *</label>
              <select
                value={districtId}
                onChange={(e) => {
                  const d = e.target.value;
                  setDistrictId(d);
                  const firstCity = cities.find((c) => c.districtId === d);
                  setCityId(firstCity?.cityId || '');
                  setArea(firstCity?.areas[0] || '');
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {filteredDistricts.map((d) => (
                  <option key={d.districtId} value={d.districtId}>{d.nameEn}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">City *</label>
              <select
                value={cityId}
                onChange={(e) => {
                  const cId = e.target.value;
                  setCityId(cId);
                  const cObj = cities.find((c) => c.cityId === cId);
                  setArea(cObj?.areas[0] || '');
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {filteredCities.map((c) => (
                  <option key={c.cityId} value={c.cityId}>{c.nameEn}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Area / Sector *</label>
              {selectedCityObj && selectedCityObj.areas.length > 0 ? (
                <select
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {selectedCityObj.areas.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              ) : (
                <input
                  required
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Complete Shop Address *</label>
              <input
                required
                minLength={5}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Shop #14, Ground Floor, Liberty Plaza"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Opening Hours *</label>
              <input
                required
                value={openingHours}
                onChange={(e) => setOpeningHours(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100">
          <h2 className="text-sm font-bold text-slate-900 mb-3">Initial PKR Printing Prices (Per Page)</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">A4 B&amp;W (PKR)</label>
              <input
                type="number"
                min={1}
                value={a4Bw}
                onChange={(e) => setA4Bw(Number(e.target.value) || 1)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">A4 Color (PKR)</label>
              <input
                type="number"
                min={1}
                value={a4Color}
                onChange={(e) => setA4Color(Number(e.target.value) || 1)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">A3 B&amp;W (PKR)</label>
              <input
                type="number"
                min={1}
                value={a3Bw}
                onChange={(e) => setA3Bw(Number(e.target.value) || 1)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">A3 Color (PKR)</label>
              <input
                type="number"
                min={1}
                value={a3Color}
                onChange={(e) => setA3Color(Number(e.target.value) || 1)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100">
          <h2 className="text-sm font-bold text-slate-900 mb-3">Optional Verification &amp; Payout Details</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Bank Account Title</label>
              <input
                value={bankTitle}
                onChange={(e) => setBankTitle(e.target.value)}
                placeholder="Account Holder Name"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">PK IBAN / Wallet Account</label>
              <input
                value={bankIban}
                onChange={(e) => setBankIban(e.target.value)}
                placeholder="PK00MEZN0000..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Shop Front Photo URL (Optional)</label>
              <input
                type="url"
                value={shopPhotoUrl}
                onChange={(e) => setShopPhotoUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Business NTN / Reg Document URL (Optional)</label>
              <input
                type="url"
                value={businessDocUrl}
                onChange={(e) => setBusinessDocUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="px-6 py-3 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800 disabled:opacity-50"
          >
            {submitting ? 'Submitting Application...' : 'Submit Shop Application'}
          </button>
        </div>
      </form>
    </div>
  );
}
