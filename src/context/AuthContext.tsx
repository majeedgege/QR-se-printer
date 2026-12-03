import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import type { UserRole } from '../../shared/types';

interface AuthContextValue {
  user: User | null;
  role: UserRole | null;
  isAdmin: boolean;
  adminPermissions: string[];
  loading: boolean;
  signInWithGoogle: (preferredRole?: 'customer' | 'shop_owner') => Promise<User | null>;
  logout: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminPermissions, setAdminPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const syncUserDocs = async (firebaseUser: User, preferredRole: 'customer' | 'shop_owner' = 'customer') => {
    const isBootAdmin =
      firebaseUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() &&
      firebaseUser.emailVerified;

    const userPath = `users/${firebaseUser.uid}`;
    const userRef = doc(db, 'users', firebaseUser.uid);
    let resolvedRole: UserRole = isBootAdmin ? 'super_admin' : preferredRole;

    try {
      const snap = await getDoc(userRef);
      if (!snap.exists()) {
        await setDoc(userRef, {
          uid: firebaseUser.uid,
          displayName: (firebaseUser.displayName || firebaseUser.email || 'User').slice(0, 120),
          role: resolvedRole,
          preferredLanguage: 'en',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        resolvedRole = (snap.data().role as UserRole) || resolvedRole;
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, userPath);
    }

    const privPath = `users/${firebaseUser.uid}/private/profile`;
    const privRef = doc(db, 'users', firebaseUser.uid, 'private', 'profile');
    try {
      const privSnap = await getDoc(privRef);
      if (!privSnap.exists() && firebaseUser.email) {
        await setDoc(privRef, {
          uid: firebaseUser.uid,
          email: firebaseUser.email.slice(0, 180),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, privPath);
    }

    // Check /admins collection
    let adminFlag = isBootAdmin;
    let perms: string[] = isBootAdmin ? ['*'] : [];

    try {
      const adminRef = doc(db, 'admins', firebaseUser.uid);
      const adminSnap = await getDoc(adminRef);
      if (adminSnap.exists()) {
        adminFlag = true;
        resolvedRole = adminSnap.data().role === 'super_admin' ? 'super_admin' : 'admin';
        perms = Array.isArray(adminSnap.data().permissions) ? adminSnap.data().permissions : [];
      } else if (isBootAdmin && firebaseUser.email) {
        await setDoc(adminRef, {
          uid: firebaseUser.uid,
          email: firebaseUser.email,
          role: 'super_admin',
          permissions: ['*'],
          createdBy: firebaseUser.uid,
          createdAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-admin users will get permission-denied on /admins/{other} if not admin; own doc read is allowed by rule
    }

    setRole(resolvedRole);
    setIsAdmin(adminFlag);
    setAdminPermissions(perms);
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        try {
          await syncUserDocs(nextUser);
        } catch (err) {
          console.error('Auth sync error:', err);
        }
      } else {
        setRole(null);
        setIsAdmin(false);
        setAdminPermissions([]);
      }
      setLoading(false);
    });
    return () => unsub();
  }, []);

  const signInWithGoogle = async (preferredRole: 'customer' | 'shop_owner' = 'customer') => {
    const res = await signInWithPopup(auth, googleProvider);
    if (res.user) {
      await syncUserDocs(res.user, preferredRole);
    }
    return res.user;
  };

  const logout = async () => {
    await signOut(auth);
  };

  const getIdToken = async () => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  };

  const refreshProfile = async () => {
    if (auth.currentUser) {
      await syncUserDocs(auth.currentUser);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        isAdmin,
        adminPermissions,
        loading,
        signInWithGoogle,
        logout,
        getIdToken,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
