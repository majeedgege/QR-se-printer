import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';

export function Navbar() {
  const { t } = useLanguage();
  const { user, isAdmin } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navLinks = [
    { to: '/shops', label: t('navFindShops') },
    { to: '/how-it-works', label: t('navHowItWorks') },
    { to: '/track', label: t('navTrackOrder') },
    { to: '/shop/dashboard', label: t('navShopPortal') },
    { to: isAdmin ? '/admin' : '/admin/login', label: t('navAdmin') },
  ];

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200 no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <Link
          to="/"
          className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          <img
            src={`${import.meta.env.BASE_URL}src/assets/images/brand_logo_mark_1796206090123.jpg`}
            alt="Pakistan QR Print Network"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-md object-cover border border-slate-200"
          />
          <span>{t('brandName')}</span>
        </Link>

        {/* Zone 2: 4-5 concise single-line nav links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          {navLinks.map((link) => {
            const active = location.pathname === link.to;
            return (
              <Link
                key={link.to}
                to={link.to}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors hover:text-blue-700 ${
                  active ? 'text-blue-700 underline underline-offset-8 decoration-2' : ''
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-3 shrink-0">
          <Link
            to={user ? '/shop/register' : '/shop/register'}
            className="hidden sm:inline-flex items-center px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
          >
            {t('primaryCta')}
          </Link>
          <button
            type="button"
            aria-label="Toggle Menu"
            onClick={() => setMobileOpen(!mobileOpen)}
            className="md:hidden p-2 text-slate-700 hover:bg-slate-100 rounded-lg"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-2">
          {navLinks.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              onClick={() => setMobileOpen(false)}
              className="block py-2.5 text-sm font-medium text-slate-700 hover:text-blue-700"
            >
              {link.label}
            </Link>
          ))}
          <Link
            to="/shop/register"
            onClick={() => setMobileOpen(false)}
            className="block w-full text-center py-2.5 mt-2 text-sm font-semibold text-white bg-blue-700 rounded-lg"
          >
            {t('primaryCta')}
          </Link>
        </div>
      )}
    </header>
  );
}
