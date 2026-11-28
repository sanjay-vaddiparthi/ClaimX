import React, { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { authApi, extractErrorMessage } from '../services/api';
import type { User, UserProvisionPayload } from '../types/api';
import { formatDateTime, formatLabel } from '../utils/format';

const EMPTY_FORM: UserProvisionPayload = {
  full_name: '',
  email: '',
  password: '',
  role: 'HOSPITAL_DESK',
  organization: '',
};

export const UserManagementPage: React.FC = () => {
  const [users, setUsers] = useState<User[]>([]);
  const [form, setForm] = useState<UserProvisionPayload>(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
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
    try {
      const created = await authApi.provisionUser({
        ...form,
        organization: form.organization?.trim() || undefined,
      });
      setUsers((previous) => [created, ...previous]);
      setForm(EMPTY_FORM);
      setNotice(`${created.full_name} was provisioned as ${formatLabel(created.role)}.`);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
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
            <label htmlFor="staff-password" className="label-field">Temporary password</label>
            <input id="staff-password" required type="password" minLength={8} maxLength={72}
              pattern="(?=.*[A-Z])(?=.*[0-9]).{8,72}"
              title="Use 8 to 72 characters, including an uppercase letter and a number."
              autoComplete="new-password" value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })} className="input-field" />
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
            {saving ? 'Creating account…' : 'Create account'}
          </button>
        </form>

        <section className="card overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="font-semibold text-slate-900">Accounts</h2>
            <p className="mt-1 text-sm text-slate-500">Patients sign up themselves. Use this page for hospital and insurance staff.</p>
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
                    <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800">
                      {formatLabel(user.role)}
                    </span>
                    <p className="mt-1 text-xs text-slate-500">Joined {formatDateTime(user.created_at)}</p>
                  </div>
                </div>
              ))}
              {users.length === 0 && <p className="p-5 text-sm text-slate-500">No accounts found.</p>}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
