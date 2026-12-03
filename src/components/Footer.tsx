import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';

export function Footer() {
  const { t, toggleLang } = useLanguage();

  return (
    <footer className="border-t border-slate-200 bg-slate-50 text-slate-600 no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
          <div className="md:col-span-1 space-y-3">
            <div className="flex items-center gap-2.5">
              <img
                src={`${import.meta.env.BASE_URL}src/assets/images/brand_logo_mark_1796206090123.jpg`}
                alt="Pakistan QR Print Network"
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded object-cover border border-slate-200"
              />
              <span className="font-bold text-slate-900 text-sm">{t('brandName')}</span>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              National QR-based printing infrastructure serving customers and verified print shops across Punjab, Sindh, KPK, Balochistan, Islamabad, GB, and AJK.
            </p>
            <div className="text-xs text-slate-500">
              <span>{t('currency')}</span>
              <span className="mx-1.5">·</span>
              <span>{t('timezoneLabel')}</span>
            </div>
          </div>

          <div>
            <h4 className="text-xs font-semibold text-slate-900 mb-3">Marketplace</h4>
            <ul className="space-y-2 text-sm">
              <li><Link to="/shops" className="hover:text-blue-700">Find Printing Shops</Link></li>
              <li><Link to="/how-it-works" className="hover:text-blue-700">How It Works</Link></li>
              <li><Link to="/track" className="hover:text-blue-700">Track Print Order</Link></li>
              <li><Link to="/my-orders" className="hover:text-blue-700">My Orders &amp; Refunds</Link></li>
              <li><Link to="/about" className="hover:text-blue-700">About Network</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-semibold text-slate-900 mb-3">Partners & Agents</h4>
            <ul className="space-y-2 text-sm">
              <li><Link to="/shop/register" className="hover:text-blue-700">Register a Print Shop</Link></li>
              <li><Link to="/shop/login" className="hover:text-blue-700">Shop Owner Login</Link></li>
              <li><Link to="/shop/dashboard" className="hover:text-blue-700">Shop Dashboard</Link></li>
              <li><Link to="/admin/login" className="hover:text-blue-700">Super Admin Panel</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-semibold text-slate-900 mb-3">Legal & Support</h4>
            <ul className="space-y-2 text-sm">
              <li><Link to="/contact" className="hover:text-blue-700">Contact Support</Link></li>
              <li><Link to="/privacy" className="hover:text-blue-700">Privacy & File Retention</Link></li>
              <li><Link to="/terms" className="hover:text-blue-700">Terms & Conditions</Link></li>
            </ul>
            <button
              type="button"
              onClick={toggleLang}
              className="mt-4 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md bg-white text-slate-800 hover:bg-slate-100 transition-colors"
            >
              Switch Language: {t('languageToggle')}
            </button>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <p>© {new Date().getFullYear()} Pakistan QR Print Network. All rights reserved.</p>
          <p>Automated Windows Print Agent · Android Companion · JazzCash & Easypaisa Ready</p>
        </div>
      </div>
    </footer>
  );
}
