import React, { useEffect, useState } from 'react';
import { Check, Copy, UserCheck, UserPlus, UserX } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { ActionMenu } from '../components/ActionMenu';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { authApi, extractErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import type { User, UserProvisionPayload, UserProvisionResult } from '../types/api';
import { formatDateTime, formatLabel } from '../utils/format';

const EMPTY_FORM: UserProvisionPayload = {
  full_name: '',
  email: '',
  role: 'HOSPITAL_DESK',
  organization: '',
};

export const UserManagementPage: React.FC = () => {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [form, setForm] = useState<UserProvisionPayload>(EMPTY_FORM);
  const [provisionResult, setProvisionResult] = useState<UserProvisionResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [pendingUserStatus, setPendingUserStatus] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadUsers = async () => {
    setLoading(true);
    setError(null);
    try {
      setUsers(await authApi.listUsers());
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    setProvisionResult(null);
    try {
      const result = await authApi.provisionUser({
        ...form,
        organization: form.organization?.trim() || undefined,
      });
      setUsers((previous) => [result.user, ...previous]);
      setProvisionResult(result);
      setForm(EMPTY_FORM);
      if (result.email_sent) {
        setNotice(`${result.user.full_name} was provisioned as ${formatLabel(result.user.role)}. Credentials were emailed.`);
      } else {
        setError(
          `The account was created, but the email could not be sent: ${result.email_error || 'Email delivery failed.'} ` +
          'The temporary password is shown below.'
        );
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = (target: User) => {
    setPendingUserStatus(target);
  };

  const confirmToggleActive = async () => {
    if (!pendingUserStatus) return;
    const target = pendingUserStatus;
    setUpdatingUserId(target.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await authApi.setUserActive(target.id, !target.is_active);
      setUsers((previous) => previous.map((entry) => entry.id === updated.id ? updated : entry));
      setNotice(`${updated.full_name}'s account is now ${updated.is_active ? 'active' : 'deactivated'}.`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setUpdatingUserId(null);
      setPendingUserStatus(null);
    }
  };

  const copyTemporaryPassword = async () => {
    if (!provisionResult) return;
    try {
      await navigator.clipboard.writeText(provisionResult.temporary_password);
      setNotice('Temporary password copied to clipboard.');
    } catch {
      setError('Could not access the clipboard. Select and copy the displayed password manually.');
    }
  };

  return (
    <div>
      <PageHeader
        title="Team members"
        subtitle="Add hospital and insurance team members and choose what they can access."
        breadcrumbs={[{ label: 'Administration' }, { label: 'Team members' }]}
      />
      {error && <div role="alert" className="mb-5 rounded-xl bg-rose-50 p-4 text-sm text-rose-800">{error}</div>}
      {notice && <div role="status" className="mb-5 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</div>}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(300px,0.8fr)_minmax(0,1.4fr)]">
        <div className="space-y-6">
          <form onSubmit={submit} className="card space-y-4 p-5">
          <div className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-blue-700" />
            <h2 className="text-base font-semibold text-slate-900">Add a team member</h2>
          </div>
          <div>
            <label htmlFor="staff-name" className="label-field">Full name</label>
            <input id="staff-name" required minLength={2} maxLength={128} pattern=".*\S.*"
              title="Enter a name using at least two non-space characters." value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="input-field" />
          </div>
          <div>
            <label htmlFor="staff-email" className="label-field">Work email</label>
            <input id="staff-email" required type="email" maxLength={255} autoComplete="email" value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })} className="input-field" />
          </div>
          <div>
            <label htmlFor="staff-role" className="label-field">Team role</label>
            <select id="staff-role" value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as UserProvisionPayload['role'] })}
              className="input-field">
              <option value="HOSPITAL_DESK">Hospital team</option>
              <option value="CLAIMS_REVIEWER">Claims reviewer</option>
              <option value="ADMIN">Platform administrator</option>
            </select>
          </div>
          {form.role === 'HOSPITAL_DESK' && (
            <div>
              <label htmlFor="staff-org" className="label-field">Hospital name</label>
              <input id="staff-org" required minLength={2} maxLength={200} pattern=".*\S.*" value={form.organization}
                onChange={(e) => setForm({ ...form, organization: e.target.value })} className="input-field" />
            </div>
          )}
          <button type="submit" disabled={saving} className="btn-primary w-full">
            <UserPlus className="h-4 w-4" />
            {saving ? 'Creating account…' : 'Create account and email credentials'}
          </button>
          </form>

          {provisionResult && (
            <section className={`card p-5 ${provisionResult.email_sent ? 'border-emerald-200' : 'border-amber-300'}`}>
              <div className="flex items-start gap-3">
                {provisionResult.email_sent
                  ? <Check className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
                  : <UserX className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />}
                <div className="min-w-0 flex-1">
                  <h2 className="font-bold text-slate-900">
                    {provisionResult.email_sent ? 'Account created and credentials emailed' : 'Account created; email delivery failed'}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    {provisionResult.user.full_name} · {provisionResult.user.email} · {formatLabel(provisionResult.user.role)}
                  </p>
                  <p className="mt-3 text-xs font-semibold text-slate-700">Temporary password — shown only once:</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <code className="break-all rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900">
                      {provisionResult.temporary_password}
                    </code>
                    <button type="button" onClick={copyTemporaryPassword} className="btn-secondary py-2 text-xs">
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-slate-600">
                    Ask the user to sign in and use Forgot password to choose a personal password. This credential will not be shown again.
                  </p>
                </div>
              </div>
            </section>
          )}
        </div>

        <section className="card overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="font-semibold text-slate-900">Accounts</h2>
            <p className="mt-1 text-sm text-slate-500">Patients sign up themselves. Use this page for hospital and insurance staff.</p>
            <p className="mt-1 text-xs text-slate-500">
              Account editing and permanent deletion are not available through the current user-management API. Access can be activated or deactivated.
            </p>
          </div>
          {loading ? (
            <p className="p-5 text-sm text-slate-500">Loading team…</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {users.map((user) => (
                <div key={user.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{user.full_name}</p>
                    <p className="text-sm text-slate-500">{user.email}</p>
                    {user.organization && <p className="mt-0.5 text-xs text-slate-500">{user.organization}</p>}
                  </div>
                  <div className="text-right">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                      user.is_active ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'
                    }`}>
                      {user.is_active ? 'Active' : 'Deactivated'} · {formatLabel(user.role)}
                    </span>
                    <p className="mt-1 text-xs text-slate-500">Joined {formatDateTime(user.created_at)}</p>
                  </div>
                  <ActionMenu
                    label={`More actions for ${user.full_name}`}
                    items={[{
                      label: updatingUserId === user.id
                        ? (user.is_active ? 'Deactivating…' : 'Activating…')
                        : (user.is_active ? 'Deactivate account' : 'Activate account'),
                      icon: user.is_active ? UserX : UserCheck,
                      destructive: user.is_active,
                      disabled: updatingUserId === user.id || user.id === currentUser?.id,
                      title: user.id === currentUser?.id ? 'You cannot deactivate your own account.' : undefined,
                      onSelect: () => handleToggleActive(user),
                    }]}
                  />
                </div>
              ))}
              {users.length === 0 && <p className="p-5 text-sm text-slate-500">No accounts found.</p>}
            </div>
          )}
        </section>
      </div>
      {pendingUserStatus && (
        <ConfirmDialog
          title={pendingUserStatus.is_active ? 'Deactivate account?' : 'Activate account?'}
          message={
            pendingUserStatus.is_active
              ? `Deactivate ${pendingUserStatus.full_name}? They will lose access to ClaimX immediately.`
              : `Activate ${pendingUserStatus.full_name}'s account and restore their access to ClaimX?`
          }
          confirmLabel={pendingUserStatus.is_active ? 'Deactivate account' : 'Activate account'}
          variant={pendingUserStatus.is_active ? 'warning' : 'default'}
          onConfirm={confirmToggleActive}
          onCancel={() => setPendingUserStatus(null)}
        />
      )}
    </div>
  );
};
