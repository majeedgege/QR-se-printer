import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogIn, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../firebase';

export function AdminLoginPage() {
  const { user, isAdmin, loading, signInWithGoogle, logout } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');

  useEffect(() => {
    if (!loading && user && isAdmin) {
      navigate('/admin');
    }
  }, [loading, user, isAdmin, navigate]);

  const handleAdminSignIn = async () => {
    setError('');
    try {
      const signed = await signInWithGoogle('customer');
      if (signed && signed.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
        navigate('/admin');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin sign-in failed.');
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-16">
      <div className="border border-slate-200 rounded-xl p-8 bg-white space-y-6">
        <div className="text-center space-y-2">
          <ShieldCheck className="w-8 h-8 text-blue-700 mx-auto" />
          <h1 className="text-2xl font-bold text-slate-900">Super Admin Console</h1>
          <p className="text-sm text-slate-600">
            Restricted to authorized Pakistan QR Print Network administrators.
          </p>
        </div>

        {user && !isAdmin && !loading && (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-2">
            <p>
              Signed in as <strong>{user.email}</strong>, which does not have administrator privileges.
            </p>
            <button
              type="button"
              onClick={() => logout()}
              className="underline font-semibold"
            >
              Sign out and switch account
            </button>
          </div>
        )}

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={handleAdminSignIn}
          className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 bg-slate-900 text-white text-sm font-semibold rounded-lg hover:bg-slate-800"
        >
          <LogIn className="w-4 h-4" />
          Sign in with Authorized Google Account
        </button>
      </div>
    </div>
  );
}
