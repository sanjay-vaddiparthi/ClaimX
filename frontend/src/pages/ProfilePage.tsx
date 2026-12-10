import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  BadgeCheck,
  Building2,
  Check,
  LockKeyhole,
  Mail,
  Phone,
  Save,
  Shield,
  UserRound,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { extractErrorMessage } from '../services/api';
import { formatLabel } from '../utils/format';

interface ProfileForm {
  full_name: string;
  organization: string;
  mobile_number: string;
  alternate_mobile_number: string;
}

const profileFormFromUser = (user: NonNullable<ReturnType<typeof useAuth>['user']>): ProfileForm => ({
  full_name: user.full_name,
  organization: user.organization || '',
  mobile_number: user.mobile_number || '',
  alternate_mobile_number: user.alternate_mobile_number || '',
});

export const ProfilePage: React.FC = () => {
  const { user, updateProfile } = useAuth();
  const [form, setForm] = useState<ProfileForm | null>(user ? profileFormFromUser(user) : null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (user) setForm(profileFormFromUser(user));
  }, [user]);

  if (!user || !form) return null;

  const isPatient = user.role === 'PATIENT';
  const initials = user.full_name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      await updateProfile({
        full_name: form.full_name.trim(),
        ...(isPatient ? {} : { organization: form.organization.trim() || null }),
        mobile_number: form.mobile_number.trim() || null,
        alternate_mobile_number: form.alternate_mobile_number.trim() || null,
      });
      setNotice('Your profile has been updated.');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="My profile"
        subtitle="Manage your personal details and keep your ClaimX account up to date."
      />

      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-700 via-violet-700 to-cyan-700 p-6 text-white shadow-elevated sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-28 h-72 w-72 rounded-full bg-cyan-300/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-36 left-1/3 h-72 w-72 rounded-full bg-fuchsia-300/20 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-xl font-extrabold text-white shadow-lg ring-1 ring-white/30 backdrop-blur">
              {initials || <UserRound className="h-7 w-7" />}
            </div>
            <div>
              <p className="text-sm font-medium text-indigo-100">Welcome to your account</p>
              <h2 className="mt-0.5 text-2xl font-extrabold tracking-tight text-white">{user.full_name}</h2>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-bold text-white">
                  <Shield className="h-3.5 w-3.5" />
                  {formatLabel(user.role)}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/30 bg-emerald-300/15 px-3 py-1 text-xs font-semibold text-emerald-50">
                  <BadgeCheck className="h-3.5 w-3.5" />
                  {user.is_active ? 'Active account' : 'Inactive account'}
                </span>
              </div>
            </div>
          </div>
          <Link
            to="/forgot-password"
            state={{ email: user.email }}
            className="inline-flex items-center justify-center gap-2 self-start rounded-xl border border-white/30 bg-white/10 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-white/20 sm:self-center"
          >
            Reset password
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,0.8fr)]">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card sm:p-7">
          <div className="mb-6 flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-100 to-cyan-100 text-indigo-700 ring-1 ring-indigo-200">
              <UserRound className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900">Personal details</h3>
              <p className="mt-0.5 text-sm text-slate-500">Update how your information appears across ClaimX.</p>
            </div>
          </div>

          {error && (
            <div role="alert" className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
              {error}
            </div>
          )}
          {notice && (
            <div role="status" className="mb-5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
              <Check className="h-4 w-4" />
              {notice}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="profile-name" className="label-field">Full name</label>
                <div className="relative">
                  <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-500" />
                  <input
                    id="profile-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={128}
                    autoComplete="name"
                    value={form.full_name}
                    onChange={(event) => setForm({ ...form, full_name: event.target.value })}
                    className="input-field pl-10"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="profile-email" className="label-field">Email address</label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="profile-email"
                    type="email"
                    value={user.email}
                    readOnly
                    className="input-field cursor-not-allowed bg-slate-50 pl-10 text-slate-500"
                  />
                </div>
                <p className="mt-1.5 text-xs text-slate-500">Email is used to sign in and cannot be changed here.</p>
              </div>
              {!isPatient && (
                <div className="sm:col-span-2">
                  <label htmlFor="profile-organization" className="label-field">
                    Organization / hospital
                  </label>
                  <div className="relative">
                    <Building2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-violet-500" />
                    <input
                      id="profile-organization"
                      type="text"
                      maxLength={200}
                      value={form.organization}
                      onChange={(event) => setForm({ ...form, organization: event.target.value })}
                      placeholder="Your organization"
                      className="input-field pl-10"
                    />
                  </div>
                </div>
              )}
              <div>
                <label htmlFor="profile-mobile" className="label-field">Mobile number</label>
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-cyan-700" />
                  <input
                    id="profile-mobile"
                    type="tel"
                    autoComplete="tel"
                    value={form.mobile_number}
                    onChange={(event) => setForm({ ...form, mobile_number: event.target.value })}
                    placeholder="+91 98765 43210"
                    className="input-field pl-10"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="profile-alt-mobile" className="label-field">Alternative mobile number</label>
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-teal-600" />
                  <input
                    id="profile-alt-mobile"
                    type="tel"
                    autoComplete="tel"
                    value={form.alternate_mobile_number}
                    onChange={(event) => setForm({ ...form, alternate_mobile_number: event.target.value })}
                    placeholder="Optional"
                    className="input-field pl-10"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-500">Phone numbers are optional. Include your country code when possible.</p>
              <button type="submit" disabled={loading} className="btn-primary min-w-36 py-2.5">
                <Save className="h-4 w-4" />
                {loading ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        </section>

        <aside className="space-y-5">
          <section className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50 via-white to-cyan-50 p-5 shadow-card sm:p-6">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-md">
              <Shield className="h-5 w-5" />
            </div>
            <h3 className="mt-4 text-base font-bold text-slate-900">Account access</h3>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              Your role determines which ClaimX tools and information are available to you.
            </p>
            <div className="mt-4 rounded-xl border border-indigo-100 bg-white/80 p-3.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Current role</p>
              <p className="mt-1 text-sm font-bold text-indigo-800">{formatLabel(user.role)}</p>
            </div>
          </section>

          <section className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-orange-50 p-5 shadow-card sm:p-6">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-sm">
              <LockKeyhole className="h-5 w-5" />
            </div>
            <h3 className="mt-4 text-base font-bold text-slate-900">Keep your account secure</h3>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              Change your password using a one-time code sent to your account email.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
};
