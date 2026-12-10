import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { authApi, extractErrorMessage } from '../services/api';

export const RegisterPage: React.FC = () => {
  const { register, verifyEmail } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [verificationStep, setVerificationStep] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const confirmPasswordRef = useRef<HTMLInputElement>(null);

  const hasMinLen = password.length >= 8;
  const hasUpper = /[A-Z]/.test(password);
  const hasNumber = /\d/.test(password);
  const passwordsMatch = password.length > 0 && password === confirmPassword;

  useEffect(() => {
    confirmPasswordRef.current?.setCustomValidity(
      confirmPassword && confirmPassword !== password ? 'Passwords do not match.' : ''
    );
  }, [confirmPassword, password]);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = window.setTimeout(() => setResendCooldown((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (fullName.trim().length < 2) {
      setError('Enter your full name.');
      return;
    }
    if (!hasMinLen || !hasUpper || !hasNumber) {
      setError('Use at least 8 characters, including an uppercase letter and a number.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const response = await register({
        full_name: fullName.trim(),
        email: email.trim(),
        password,
        role: 'PATIENT',
      });
      setVerificationStep(true);
      setNotice(response.message);
      setResendCooldown(response.resend_after_seconds);
    } catch (err) {
      const message = extractErrorMessage(err);
      if (message.includes('Signup is already in progress')) {
        setVerificationStep(true);
        setResendCooldown(60);
        setNotice('A code was already sent for this email. Enter it to continue, or request a new one after the wait.');
      } else {
        setError(message);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      await verifyEmail({
        email: email.trim(),
        verification_code: verificationCode.trim(),
      });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResendCode = async () => {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const response = await authApi.resendVerification(email.trim());
      setNotice(response.message);
      setResendCooldown(response.resend_after_seconds);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const startOver = () => {
    setVerificationStep(false);
    setVerificationCode('');
    setError(null);
    setNotice(null);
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
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-[#FFFFFF]">
            Create an account to follow your claim.
          </h1>
          <p className="text-sm leading-relaxed text-white">
            Keep your claim details and documents together, and get updates when something needs your attention.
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
          <div className="grid grid-cols-2 gap-3 pt-2">
            {[
              { title: 'One place', desc: 'Keep claim details together' },
              { title: 'Clear updates', desc: 'Know what happens next' },
              { title: 'Document list', desc: 'See what has been received' },
              { title: 'Human review', desc: 'Insurance teams make decisions' },
            ].map((item) => (
              <div key={item.title} className="rounded-xl border border-white/30 bg-white/10 p-3.5 shadow-inner">
                <p className="text-sm font-bold text-[#FFFFFF]">{item.title}</p>
                <p className="mt-0.5 text-xs text-white">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 border-t border-white/30 pt-6 text-xs text-white">
          Already registered?{' '}
          <Link to="/login" className="font-bold text-[#FFFFFF] underline">
            Sign in here
          </Link>
        </div>
      </div>

      {/* Right Register Form Panel */}
      <div className="flex flex-col items-center justify-center p-6 sm:p-10 lg:col-span-7">
        <div className="w-full max-w-lg">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-teal-700 to-cyan-700 text-white shadow-md">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-base font-extrabold text-slate-900">ClaimX</p>
              <p className="text-xs text-slate-900">Create your account</p>
            </div>
          </div>

          <div className="card auth-form-card border-slate-200 p-8 shadow-elevated ring-1 ring-teal-100">
            <div className="mb-6">
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                {verificationStep ? 'Verify your email' : 'Create an account'}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {verificationStep
                  ? `Enter the 6-digit code sent to ${email}.`
                  : 'Create a patient account to manage your own claim. Staff access is provisioned by an administrator.'}
              </p>
            </div>

            {error && (
              <div role="alert" className="mb-5 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
                {error}
              </div>
            )}

            {notice && (
              <div role="status" className="mb-5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-medium text-blue-800">
                {notice}
              </div>
            )}

            <form
              onSubmit={verificationStep ? handleVerifyEmail : handleSubmit}
              className="space-y-4"
            >
              {!verificationStep ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="reg-name" className="label-field">
                        Full Name
                      </label>
                      <div className="relative">
                        <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-900" />
                        <input
                          id="reg-name"
                          type="text"
                          required
                          minLength={2}
                          maxLength={128}
                          pattern=".*\S.*"
                          title="Enter your name using at least two non-space characters."
                          autoComplete="name"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Dr. Kavita Rao"
                          className="input-field pl-10"
                        />
                      </div>
                    </div>

                    <div>
                      <p id="reg-account-type-label" className="label-field">
                        Account type
                      </p>
                      <div
                        id="reg-account-type"
                        aria-labelledby="reg-account-type-label"
                        aria-describedby="account-type-note"
                        className="input-field flex items-center justify-between bg-slate-50"
                      >
                        <span className="font-semibold text-slate-800">Patient</span>
                        <span className="rounded-full bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800">
                          Self-service
                        </span>
                      </div>
                    </div>
                  </div>
                  <p id="account-type-note" className="-mt-2 text-xs text-slate-600">
                    Signup is for patient accounts. Staff and administrator accounts are provisioned by an administrator.
                  </p>

                  <div>
                    <label htmlFor="reg-email" className="label-field">Email Address</label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-900" />
                      <input
                        id="reg-email"
                        type="email"
                        required
                        maxLength={255}
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="input-field pl-10"
                      />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="reg-password" className="label-field">
                        Password
                      </label>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-900" />
                        <input
                          id="reg-password"
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={8}
                          maxLength={72}
                          pattern="(?=.*[A-Z])(?=.*[0-9]).{8,72}"
                          title="Use 8 to 72 characters, including an uppercase letter and a number."
                          autoComplete="new-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Min 8 characters"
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

                    <div>
                      <label htmlFor="reg-confirm" className="label-field">
                        Confirm Password
                      </label>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-900" />
                        <input
                          ref={confirmPasswordRef}
                          id="reg-confirm"
                          type={showPassword ? 'text' : 'password'}
                          required
                          maxLength={72}
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className="input-field pl-10"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-lg border border-blue-200 bg-slate-50 p-3 text-xs">
                    {[
                      { ok: hasMinLen, label: 'At least 8 characters' },
                      { ok: hasUpper, label: 'Uppercase letter' },
                      { ok: hasNumber, label: 'Contains a number' },
                      { ok: passwordsMatch, label: 'Passwords match' },
                    ].map((rule) => (
                      <div
                        key={rule.label}
                        className={`flex items-center gap-1.5 font-medium ${
                          rule.ok ? 'text-green-800' : 'text-slate-600'
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span>{rule.label}</span>
                      </div>
                    ))}
                  </div>

                  <button type="submit" disabled={loading} className="btn-primary w-full py-3">
                    {loading ? 'Sending verification code…' : 'Send verification code'}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <>
                  <div>
                    <label htmlFor="reg-verification-code" className="label-field">
                      Email verification code
                    </label>
                    <input
                      id="reg-verification-code"
                      type="text"
                      required
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      minLength={6}
                      title="Enter the 6-digit code from your email."
                      value={verificationCode}
                      onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="6-digit code"
                      className="input-field text-center text-lg tracking-[0.35em]"
                    />
                    <p className="mt-2 text-xs text-slate-600">
                      The code expires in 10 minutes. Check your spam folder if it is not in your inbox.
                    </p>
                  </div>

                  <button type="submit" disabled={loading} className="btn-primary w-full py-3">
                    {loading ? 'Verifying…' : 'Verify email and create account'}
                    <ArrowRight className="h-4 w-4" />
                  </button>

                  <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                    <button type="button" onClick={startOver} className="font-semibold text-slate-900 underline">
                      Use a different email
                    </button>
                    <button
                      type="button"
                      onClick={handleResendCode}
                      disabled={loading || resendCooldown > 0}
                      className="font-semibold text-slate-900 underline disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : 'Resend code'}
                    </button>
                  </div>
                </>
              )}
            </form>

            <p className="mt-6 text-center text-sm text-slate-600">
              Already have an account?{' '}
              <Link to="/login" className="font-bold text-slate-900 hover:text-slate-900 hover:underline">
                Sign in
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
