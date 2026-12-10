import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const ProtectedRoute: React.FC<{
  children: React.ReactNode;
  allowedRoles?: string[];
}> = ({ children, allowedRoles }) => {
  const { isAuthenticated, isLoading, user } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FFFFFF] p-6">
        <div className="card flex flex-col items-center gap-3 px-8 py-7 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#1E405F] text-[#FFFFFF] animate-pulse">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold text-slate-900">Signing you in…</p>
          <p className="text-xs text-slate-600">Opening your ClaimX workspace</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (allowedRoles && (!user || !allowedRoles.includes(user.role))) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
};
