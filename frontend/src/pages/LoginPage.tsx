import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  FileCheck2,
  HeartPulse,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { extractErrorMessage } from '../services/api';

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: { pathname: string } } | null)?.from?.pathname || '/dashboard';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await login({ email: email.trim(), password });
      navigate(from, { replace: true });
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (demoEmail: string) => {
    setEmail(demoEmail);
    setPassword('Demo@1234');
    setError(null);
  };

  return (
    <div className="auth-shell grid min-h-screen lg:grid-cols-12">
      {/* Left Brand Panel */}
      <div className="auth-illustration relative hidden flex-col justify-between overflow-hidden p-12 text-white shadow-2xl lg:col-span-5 lg:flex">

        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-brand-ink shadow-lg ring-1 ring-white/70">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <p className="text-lg font-extrabold tracking-tight">ClaimX</p>
            <p className="text-xs font-medium text-[#FFFFFF]">Health insurance claims</p>
          </div>
        </div>

        <div className="relative z-10 my-auto space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/40 bg-white/15 px-3.5 py-1.5 text-xs font-semibold text-white">
            <Sparkles className="h-3.5 w-3.5" />
            For patients, hospitals, and insurance teams
          </div>
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-[#FFFFFF]">
            A clearer way to manage health insurance claims.
          </h1>
          <p className="text-sm leading-relaxed text-white">
            Upload documents, follow progress, and see what needs attention. Insurance reviewers make the final decision.
          </p>

          <div aria-hidden="true" className="auth-art flex items-center gap-3 py-1">
            <div className="auth-art-main flex h-24 w-24 items-center justify-center rounded-3xl">
              <ShieldCheck className="h-12 w-12" />
            </div>
            <div className="grid gap-3">
              <div className="auth-art-chip flex h-10 w-36 items-center gap-2 rounded-xl px-3">
                <FileCheck2 className="h-4 w-4 text-amber-300" />
                <span className="text-xs font-semibold">Documents reviewed</span>
              </div>
              <div className="auth-art-chip flex h-10 w-36 items-center gap-2 rounded-xl px-3">
                <HeartPulse className="h-4 w-4 text-teal-200" />
                <span className="text-xs font-semibold">Care comes first</span>
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-2">
            {[
              'See which documents are needed',
              'Understand policy and bill checks',
              'Get clear updates about claim status',
            ].map((point) => (
              <div key={point} className="flex items-start gap-2.5 text-sm text-[#FFFFFF]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <span className="text-[#FFFFFF]">{point}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between border-t border-white/30 pt-6 text-xs text-white">
          <span>Clear updates at every step</span>
          <span>AI assists; people decide</span>
        </div>
      </div>

      {/* Right Login Form Panel */}
      <div className="flex flex-col items-center justify-center p-6 sm:p-10 lg:col-span-7">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-teal-700 to-cyan-700 text-white shadow-md">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-base font-extrabold text-slate-900">ClaimX</p>
              <p className="text-xs text-slate-900">Health insurance claims</p>
            </div>
          </div>

          <div className="card auth-form-card border-slate-200 p-8 shadow-elevated ring-1 ring-teal-100">
            <div className="mb-6">
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">Welcome back</h2>
              <p className="mt-1 text-sm text-slate-600">
                Sign in to see claims and next steps.
              </p>
            </div>

            {error && (
              <div role="alert" className="mb-5 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="login-email" className="label-field">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-900" />
                  <input
                    id="login-email"
                    type="email"
                    required
                    maxLength={255}
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@organization.com"
                    className="input-field pl-10"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="login-password" className="label-field mb-0">Password</label>
                  <Link to="/forgot-password" className="text-xs font-bold text-blue-700 hover:text-blue-900 hover:underline">
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-900" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    maxLength={72}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="input-field pl-10 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-600 hover:text-blue-800"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button type="submit" disabled={loading} className="btn-primary w-full py-3">
                {loading ? 'Signing in…' : 'Sign in'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            {/* Quick Demo Credentials */}
            <div className="mt-6 rounded-xl border border-blue-200 bg-blue-50 p-4">
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-blue-800">
                Try a demo account
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => fillDemo('reviewer@claimscopilot.ai')}
                  className="rounded-lg border border-blue-200 bg-white px-3 py-2 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-blue-400 hover:bg-white hover:shadow-card"
                >
                  <p className="text-xs font-bold text-slate-900">Insurance reviewer</p>
                  <p className="truncate text-[11px] text-slate-600">reviewer@claimscopilot.ai</p>
                </button>
                <button
                  type="button"
                  onClick={() => fillDemo('hospital@apollodesk.in')}
                  className="rounded-lg border border-blue-200 bg-white px-3 py-2 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-blue-400 hover:bg-white hover:shadow-card"
                >
                  <p className="text-xs font-bold text-slate-900">Hospital Desk</p>
                  <p className="truncate text-[11px] text-slate-600">hospital@apollodesk.in</p>
                </button>
              </div>
            </div>

            <p className="mt-6 text-center text-sm text-slate-600">
              Don&apos;t have an account?{' '}
              <Link to="/register" className="font-bold text-slate-900 hover:text-slate-900 hover:underline">
                Create an account
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
