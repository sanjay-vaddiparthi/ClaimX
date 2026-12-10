import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  Mail,
  Shield,
  Sparkles,
} from 'lucide-react';
import { authApi, extractErrorMessage } from '../services/api';

export const ForgotPasswordPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const initialEmail = (location.state as { email?: string } | null)?.email || '';
  const [email, setEmail] = useState(initialEmail);
  const [verificationCode, setVerificationCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [verificationStep, setVerificationStep] = useState(false);
  const [complete, setComplete] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = window.setTimeout(() => setResendCooldown((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const requestCode = async () => {
    const response = await authApi.requestPasswordReset(email.trim());
    setVerificationStep(true);
    setResendCooldown(response.resend_after_seconds);
    setNotice(response.message);
  };

  const handleRequestCode = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      await requestCode();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (newPassword !== confirmPassword) {
      setError('Your passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      await authApi.resetPassword({
        email: email.trim(),
        verification_code: verificationCode.trim(),
        new_password: newPassword,
      });
      setComplete(true);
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
      await requestCode();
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
      <aside className="auth-illustration relative hidden flex-col justify-between overflow-hidden p-12 text-white shadow-2xl lg:col-span-5 lg:flex">
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-cyan-200/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 -left-20 h-96 w-96 rounded-full bg-teal-200/20 blur-3xl" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-brand-ink shadow-lg ring-1 ring-white/70">
            <Shield className="h-6 w-6" />
          </div>
          <div>
            <p className="text-lg font-extrabold tracking-tight">ClaimX</p>
            <p className="text-xs font-medium text-teal-50">Health insurance claims</p>
          </div>
        </div>

        <div className="relative z-10 my-auto space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white">
            <Sparkles className="h-3.5 w-3.5 text-amber-300" />
            Account security, made simple
          </div>
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-white">
            Get back to what matters.
          </h1>
          <p className="max-w-md text-sm leading-relaxed text-teal-50">
            Verify your email with a one-time code and securely choose a new password.
          </p>
          <div className="space-y-3 pt-2">
            {[
              'A one-time code sent to your inbox',
              'Codes expire after 10 minutes',
              'Your password is securely protected',
            ].map((point) => (
              <div key={point} className="flex items-start gap-2.5 text-sm text-white">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <span>{point}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between border-t border-white/20 pt-6 text-xs text-teal-50">
          <span>Private by design</span>
          <span>Protected with ClaimX</span>
        </div>
      </aside>

      <main className="flex flex-col items-center justify-center p-6 sm:p-10 lg:col-span-7">
        <div className="w-full max-w-md">
          <div className="mb-7 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-teal-700 to-cyan-700 text-white shadow-md">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <p className="text-base font-extrabold text-slate-900">ClaimX</p>
              <p className="text-xs text-slate-600">Account recovery</p>
            </div>
          </div>

          <div className="card auth-form-card border-slate-200 p-7 shadow-elevated ring-1 ring-teal-100 sm:p-8">
            {complete ? (
              <div className="py-4 text-center">
                <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-100 to-cyan-100 text-emerald-700 ring-1 ring-emerald-200">
                  <CheckCircle2 className="h-8 w-8" />
                </div>
                <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Password updated</h1>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  Your password has been changed. Sign in with your new password to continue.
                </p>
                <button type="button" onClick={() => navigate('/login', { replace: true })} className="btn-primary mt-7 w-full py-3">
                  Continue to sign in
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <>
                <div className="mb-6">
                  <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-teal-100 to-cyan-100 text-teal-800 ring-1 ring-teal-200">
                    {verificationStep ? <KeyRound className="h-6 w-6" /> : <LockKeyhole className="h-6 w-6" />}
                  </div>
                  <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
                    {verificationStep ? 'Create a new password' : 'Forgot your password?'}
                  </h1>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    {verificationStep
                      ? `Enter the 6-digit code sent to ${email}, then choose a new password.`
                      : 'No worries. Enter the email linked to your account and we’ll send you a secure reset code.'}
                  </p>
                </div>

                {error && (
                  <div role="alert" className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
                    {error}
                  </div>
                )}
                {notice && (
                  <div role="status" className="mb-5 rounded-lg border border-cyan-200 bg-gradient-to-r from-teal-50 to-cyan-50 px-4 py-3 text-sm font-medium text-teal-900">
                    {notice}
                  </div>
                )}

                <form onSubmit={verificationStep ? handleResetPassword : handleRequestCode} className="space-y-4">
                  {!verificationStep ? (
                    <div>
                      <label htmlFor="reset-email" className="label-field">Email address</label>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-teal-700" />
                        <input
                          id="reset-email"
                          type="email"
                          required
                          maxLength={255}
                          autoComplete="email"
                          value={email}
                          onChange={(event) => setEmail(event.target.value)}
                          placeholder="you@example.com"
                          className="input-field pl-10"
                        />
                      </div>
                    </div>
                  ) : (
                    <>
                      <div>
                        <label htmlFor="reset-code" className="label-field">6-digit verification code</label>
                        <input
                          id="reset-code"
                          type="text"
                          required
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          pattern="[0-9]{6}"
                          maxLength={6}
                          minLength={6}
                          value={verificationCode}
                          onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="Enter code"
                          className="input-field text-center text-lg tracking-[0.35em]"
                        />
                        <p className="mt-2 text-xs text-slate-500">The code expires in 10 minutes. Check your spam folder if needed.</p>
                      </div>
                      <div>
                        <label htmlFor="reset-password" className="label-field">New password</label>
                        <div className="relative">
                          <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-teal-700" />
                          <input
                            id="reset-password"
                            type={showPassword ? 'text' : 'password'}
                            required
                            minLength={8}
                            maxLength={72}
                            pattern="(?=.*[A-Z])(?=.*[0-9]).{8,72}"
                            title="Use 8 to 72 characters, including an uppercase letter and a number."
                            autoComplete="new-password"
                            value={newPassword}
                            onChange={(event) => setNewPassword(event.target.value)}
                            placeholder="At least 8 characters"
                            className="input-field pl-10 pr-10"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((visible) => !visible)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-teal-800"
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                          >
                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                        <p className="mt-1.5 text-xs text-slate-500">Use an uppercase letter and a number.</p>
                      </div>
                      <div>
                        <label htmlFor="reset-confirm-password" className="label-field">Confirm new password</label>
                        <input
                          id="reset-confirm-password"
                          type={showPassword ? 'text' : 'password'}
                          required
                          maxLength={72}
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(event) => setConfirmPassword(event.target.value)}
                          placeholder="Enter your new password again"
                          className="input-field"
                        />
                      </div>
                    </>
                  )}

                  <button type="submit" disabled={loading} className="btn-primary w-full py-3">
                    {loading
                      ? verificationStep ? 'Updating password…' : 'Sending reset code…'
                      : verificationStep ? 'Reset password' : 'Send reset code'}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </form>

                {verificationStep && (
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm">
                    <button type="button" onClick={startOver} className="font-semibold text-teal-800 hover:text-teal-950 hover:underline">
                      Use a different email
                    </button>
                    <button
                      type="button"
                      onClick={handleResendCode}
                      disabled={loading || resendCooldown > 0}
                      className="font-semibold text-teal-800 hover:text-teal-950 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : 'Resend code'}
                    </button>
                  </div>
                )}

                <Link to="/login" className="mt-7 inline-flex w-full items-center justify-center gap-2 border-t border-slate-100 pt-5 text-sm font-semibold text-slate-600 transition-colors hover:text-teal-800">
                  <ArrowLeft className="h-4 w-4" />
                  Back to sign in
                </Link>
              </>
            )}
          </div>
          <p className="mt-5 text-center text-xs text-slate-500">Your account security is important to us.</p>
        </div>
      </main>
    </div>
  );
};
