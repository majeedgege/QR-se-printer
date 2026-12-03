import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { AuthProvider } from './context/AuthContext';
import { LanguageProvider } from './context/LanguageContext';
import { HomePage } from './pages/HomePage';
import {
  AboutPage,
  ContactPage,
  FindShopsPage,
  HowItWorksPage,
  PrivacyPolicyPage,
  TermsPage,
} from './pages/PublicPages';
import { CustomerQrPortalPage } from './pages/CustomerQrPortalPage';
import { CustomerOrdersPage } from './pages/CustomerOrdersPage';
import { OrderTrackingPage } from './pages/OrderTrackingPage';
import { ShopLoginPage, ShopRegisterPage } from './pages/ShopAuthPages';
import { ShopDashboardPage } from './pages/ShopDashboardPage';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';

export default function App() {
  return (
    <ErrorBoundary>
      <LanguageProvider>
        <AuthProvider>
          <BrowserRouter>
            <div className="min-h-screen flex flex-col bg-white text-slate-900">
              <Navbar />
              <div className="flex-1">
                <Routes>
                  {/* Public Routes */}
                  <Route path="/" element={<HomePage />} />
                  <Route path="/about" element={<AboutPage />} />
                  <Route path="/how-it-works" element={<HowItWorksPage />} />
                  <Route path="/shops" element={<FindShopsPage />} />
                  <Route path="/contact" element={<ContactPage />} />
                  <Route path="/privacy" element={<PrivacyPolicyPage />} />
                  <Route path="/terms" element={<TermsPage />} />

                  {/* Customer QR Portal & Tracking */}
                  <Route path="/q/:token" element={<CustomerQrPortalPage />} />
                  <Route path="/my-orders" element={<CustomerOrdersPage />} />
                  <Route path="/track" element={<OrderTrackingPage />} />
                  <Route path="/track/:orderNumber" element={<OrderTrackingPage />} />

                  {/* Shop Owner Portal */}
                  <Route path="/shop/register" element={<ShopRegisterPage />} />
                  <Route path="/shop/login" element={<ShopLoginPage />} />
                  <Route path="/shop/dashboard" element={<ShopDashboardPage />} />

                  {/* Super Admin Panel */}
                  <Route path="/admin/login" element={<AdminLoginPage />} />
                  <Route path="/admin" element={<AdminDashboardPage />} />

                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </div>
              <Footer />
            </div>
          </BrowserRouter>
        </AuthProvider>
      </LanguageProvider>
    </ErrorBoundary>
  );
}
