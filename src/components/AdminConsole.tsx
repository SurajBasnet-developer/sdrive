import {
  AlertCircle,
  CheckCircle2,
  Download,
  KeyRound,
  Plus,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import {
  apiRequest,
  formatBytes,
  formatDateShort,
  formatDateTime,
  getAuthToken,
} from '../api';
import type {
  ActivityLogItem,
  AdminOverview,
  AppSettings,
  CategoryItem,
  PublicUser,
  StorageStats,
  UserRole,
  UserStatus,
} from '../types';

export type AdminTab = 'overview' | 'users' | 'categories' | 'activity' | 'settings';

interface AdminConsoleProps {
  currentUser: PublicUser;
  activeTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  categories: CategoryItem[];
  onCategoriesChanged: () => Promise<void>;
  onSettingsChanged: () => Promise<void>;
}

const ALL_EXTENSIONS = [
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.csv',
  '.txt',
  '.md',
  '.rtf',
  '.json',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.zip',
];

export function AdminConsole({
  currentUser,
  activeTab,
  onTabChange,
  categories,
  onCategoriesChanged,
  onSettingsChanged,
}: AdminConsoleProps) {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [logs, setLogs] = useState<ActivityLogItem[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [storage, setStorage] = useState<StorageStats | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // User filters & modals
  const [userSearch, setUserSearch] = useState('');
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newDepartment, setNewDepartment] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('student');
  const [newPassword, setNewPassword] = useState('');
  const [resetTarget, setResetTarget] = useState<PublicUser | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);

  // Category form
  const [catName, setCatName] = useState('');
  const [catCode, setCatCode] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);

  // Activity filters
  const [logType, setLogType] = useState('all');
  const [logSearch, setLogSearch] = useState('');

  const showToast = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((prev) => (prev === msg ? null : prev)), 3200);
  };

  const loadTabData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (activeTab === 'overview') {
        const res = await apiRequest<AdminOverview>('/api/admin/overview');
        setOverview(res);
      } else if (activeTab === 'users') {
        const res = await apiRequest<{ users: PublicUser[] }>('/api/admin/users');
        setUsers(res.users);
      } else if (activeTab === 'activity') {
        const params = new URLSearchParams();
        if (logType !== 'all') params.set('type', logType);
        if (logSearch.trim()) params.set('q', logSearch.trim());
        const res = await apiRequest<{ logs: ActivityLogItem[] }>(
          `/api/admin/activity?${params.toString()}`
        );
        setLogs(res.logs);
      } else if (activeTab === 'settings') {
        const res = await apiRequest<{ settings: AppSettings; storage: StorageStats }>(
          '/api/admin/settings'
        );
        setSettings(res.settings);
        setStorage(res.storage);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load administrative data.');
    } finally {
      setLoading(false);
    }
  }, [activeTab, logType, logSearch]);

  useEffect(() => {
    void loadTabData();
  }, [loadTabData]);

  // Users CRUD
  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          username: newUsername,
          email: newEmail,
          displayName: newDisplayName,
          department: newDepartment || 'General',
          role: newRole,
          status: 'active',
          password: newPassword,
        }),
      });
      setShowCreateUser(false);
      setNewUsername('');
      setNewEmail('');
      setNewDisplayName('');
      setNewDepartment('');
      setNewRole('student');
      setNewPassword('');
      showToast('User account created and saved locally.');
      await loadTabData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create user.');
    }
  };

  const handleUpdateUser = async (
    id: string,
    patch: { role?: UserRole; status?: UserStatus; newPassword?: string }
  ) => {
    setError(null);
    try {
      await apiRequest(`/api/admin/users/${id}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      showToast('Account updated and saved automatically.');
      await loadTabData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update user.');
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setError(null);
    try {
      await apiRequest(`/api/admin/users/${resetTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify({ newPassword: resetPassword }),
      });
      setResetTarget(null);
      setResetPassword('');
      showToast(`Password updated for ${resetTarget.username}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    }
  };

  const handleDeleteUser = async (id: string) => {
    setError(null);
    try {
      await apiRequest(`/api/admin/users/${id}`, { method: 'DELETE' });
      setConfirmDeleteUserId(null);
      showToast('User account removed.');
      await loadTabData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete user.');
    }
  };

  // Categories CRUD
  const handleAddCategory = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/categories', {
        method: 'POST',
        body: JSON.stringify({ name: catName, code: catCode, description: catDesc }),
      });
      setCatName('');
      setCatCode('');
      setCatDesc('');
      await onCategoriesChanged();
      showToast('Category added and saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add category.');
    }
  };

  const handleDeleteCategory = async (id: string) => {
    setError(null);
    try {
      await apiRequest(`/api/categories/${id}`, { method: 'DELETE' });
      setConfirmDeleteCatId(null);
      await onCategoriesChanged();
      showToast('Category removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete category.');
    }
  };

  // Settings save
  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setError(null);
    try {
      const res = await apiRequest<{ settings: AppSettings }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      });
      setSettings(res.settings);
      await onSettingsChanged();
      showToast('System settings saved to local JSON.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save settings.');
    }
  };

  const toggleExtension = (ext: string) => {
    if (!settings) return;
    const exists = settings.allowedExtensions.includes(ext);
    if (exists && settings.allowedExtensions.length <= 1) return;
    setSettings({
      ...settings,
      allowedExtensions: exists
        ? settings.allowedExtensions.filter((e) => e !== ext)
        : [...settings.allowedExtensions, ext],
    });
  };

  const handleDownloadBackup = async () => {
    try {
      const token = getAuthToken();
      const resp = await fetch('/api/admin/backup', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) throw new Error('Backup export failed.');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `papervault-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('JSON backup downloaded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup export failed.');
    }
  };

  const filteredUsers = users.filter((u) => {
    if (!userSearch.trim()) return true;
    const q = userSearch.toLowerCase();
    return (
      u.username.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.displayName.toLowerCase().includes(q) ||
      u.department.toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q)
    );
  });

  const tabs: Array<{ id: AdminTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'users', label: 'Users' },
    { id: 'categories', label: 'Categories' },
    { id: 'activity', label: 'Activity Logs' },
    { id: 'settings', label: 'Settings' },
  ];

  return (
    <div className="space-y-6">
      {/* Admin Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'users' && (
          <button
            type="button"
            onClick={() => setShowCreateUser(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Add User
          </button>
        )}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      {/* OVERVIEW TAB */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {loading && !overview ? (
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-24 animate-pulse rounded-lg border border-slate-200 bg-white" />
              ))}
            </div>
          ) : overview ? (
            <>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <p className="text-xs font-medium text-slate-500">Total Files</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                    {overview.stats.totalPapers}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    {overview.stats.restrictedPapers} private · {overview.stats.publicPapers} standard
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <p className="text-xs font-medium text-slate-500">Registered Users</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                    {overview.stats.totalUsers}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    {overview.stats.activeUsers} active · {overview.stats.pendingUsers} pending
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <p className="text-xs font-medium text-slate-500">Total Downloads</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                    {overview.stats.totalDownloads}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    {overview.stats.totalViews} preview views
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <p className="text-xs font-medium text-slate-500">Local Disk Usage</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                    {formatBytes(overview.storage.totalUploadBytes + overview.storage.totalJsonBytes)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    {overview.storage.fileCount} stored files
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <h3 className="text-sm font-semibold text-slate-900">Files by Collection</h3>
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="pb-2 font-medium">Collection</th>
                          <th className="pb-2 text-right font-medium">Code</th>
                          <th className="pb-2 text-right font-medium">Files</th>
                          <th className="pb-2 text-right font-medium">Downloads</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {overview.byCategory.map((c) => (
                          <tr key={c.id} className="hover:bg-slate-50">
                            <td className="py-2.5 font-medium text-slate-900">{c.name}</td>
                            <td className="py-2.5 text-right font-mono text-slate-500">{c.code}</td>
                            <td className="py-2.5 text-right font-mono text-slate-900 tabular-nums">
                              {c.papers}
                            </td>
                            <td className="py-2.5 text-right font-mono text-slate-600 tabular-nums">
                              {c.downloads}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">Recent Activity</h3>
                    <button
                      type="button"
                      onClick={() => onTabChange('activity')}
                      className="text-xs font-medium text-zinc-900 hover:underline cursor-pointer"
                    >
                      View all
                    </button>
                  </div>
                  <ul className="mt-4 divide-y divide-slate-100">
                    {overview.recentActivity.slice(0, 6).map((item) => (
                      <li key={item.id} className="py-2.5 text-xs">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="font-medium text-slate-900">{item.details}</span>
                          <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                            {formatDateShort(item.timestamp)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {item.username} · {item.role}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* USERS TAB */}
      {activeTab === 'users' && (
        <div className="space-y-4">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search users by name, email, or role…"
              className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
            />
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600">
                  <th className="px-4 py-3 font-medium">User</th>
                  <th className="px-4 py-3 font-medium">Department</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Last Sign-In</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{u.displayName}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        <span className="font-mono">{u.username}</span> · {u.email}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{u.department}</td>
                    <td className="px-4 py-3">
                      <select
                        aria-label={`Role for ${u.username}`}
                        value={u.role}
                        onChange={(e) =>
                          void handleUpdateUser(u.id, { role: e.target.value as UserRole })
                        }
                        className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 focus:border-zinc-900 focus:outline-none"
                      >
                        <option value="student">Viewer</option>
                        <option value="faculty">Editor</option>
                        <option value="admin">Owner</option>
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        aria-label={`Status for ${u.username}`}
                        value={u.status}
                        onChange={(e) =>
                          void handleUpdateUser(u.id, { status: e.target.value as UserStatus })
                        }
                        className={`rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium focus:border-zinc-900 focus:outline-none ${
                          u.status === 'active'
                            ? 'text-emerald-700'
                            : u.status === 'pending'
                            ? 'text-amber-700'
                            : 'text-red-700'
                        }`}
                      >
                        <option value="active">Active</option>
                        <option value="pending">Pending</option>
                        <option value="suspended">Suspended</option>
                      </select>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500 tabular-nums">
                      {formatDateShort(u.lastLoginAt)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setResetTarget(u);
                            setResetPassword('');
                          }}
                          title="Reset password"
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          Reset
                        </button>
                        {u.id !== currentUser.id && (
                          confirmDeleteUserId === u.id ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDeleteUser(u.id)}
                                className="rounded bg-red-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-red-800 cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUserId(null)}
                                className="rounded px-1.5 py-1 text-[11px] text-slate-600 hover:bg-slate-100 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUserId(u.id)}
                              title="Delete user"
                              className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredUsers.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-xs text-slate-500">
                      No matching users found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CATEGORIES TAB */}
      {activeTab === 'categories' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <form
              onSubmit={handleAddCategory}
              className="rounded-lg border border-slate-200 bg-white p-5 space-y-4"
            >
              <h3 className="text-sm font-semibold text-slate-900">Add Collection</h3>
              <div>
                <label htmlFor="cat-name" className="block text-xs font-medium text-slate-700">
                  Name
                </label>
                <input
                  id="cat-name"
                  type="text"
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="e.g. Civil Engineering"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
                />
              </div>
              <div>
                <label htmlFor="cat-code" className="block text-xs font-medium text-slate-700">
                  Short Code
                </label>
                <input
                  id="cat-code"
                  type="text"
                  required
                  value={catCode}
                  onChange={(e) => setCatCode(e.target.value)}
                  placeholder="CE"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs uppercase text-slate-900 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
                />
              </div>
              <div>
                <label htmlFor="cat-desc" className="block text-xs font-medium text-slate-700">
                  Description
                </label>
                <textarea
                  id="cat-desc"
                  rows={2}
                  value={catDesc}
                  onChange={(e) => setCatDesc(e.target.value)}
                  placeholder="Brief scope of subjects covered…"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
                />
              </div>
              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-zinc-900 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Category
              </button>
            </form>
          </div>

          <div className="lg:col-span-8">
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600">
                    <th className="px-4 py-3 font-medium">Category</th>
                    <th className="px-4 py-3 font-medium">Code</th>
                    <th className="px-4 py-3 text-right font-medium">Papers</th>
                    <th className="px-4 py-3 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {categories.map((cat) => (
                    <tr key={cat.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{cat.name}</div>
                        {cat.description && (
                          <div className="mt-0.5 text-[11px] text-slate-500">{cat.description}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-700">{cat.code}</td>
                      <td className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums">
                        {cat.paperCount}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {confirmDeleteCatId === cat.id ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteCategory(cat.id)}
                              className="rounded bg-red-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-red-800 cursor-pointer"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCatId(null)}
                              className="rounded px-1.5 py-1 text-[11px] text-slate-600 hover:bg-slate-100 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCatId(cat.id)}
                            disabled={cat.paperCount > 0}
                            title={
                              cat.paperCount > 0
                                ? 'Cannot delete a category that contains papers'
                                : 'Delete category'
                            }
                            className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-30 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ACTIVITY LOGS TAB */}
      {activeTab === 'activity' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Search activity logs…"
                className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
              />
            </div>
            <select
              value={logType}
              onChange={(e) => setLogType(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-zinc-900 focus:outline-none"
            >
              <option value="all">All Event Types</option>
              <option value="auth">Authentication</option>
              <option value="paper">Files & Downloads</option>
              <option value="folder">Folders</option>
              <option value="user">User Accounts</option>
              <option value="category">Categories</option>
              <option value="settings">Settings</option>
            </select>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full min-w-[740px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-600">
                  <th className="px-4 py-3 font-medium">Timestamp</th>
                  <th className="px-4 py-3 font-medium">Actor</th>
                  <th className="px-4 py-3 font-medium">Event</th>
                  <th className="px-4 py-3 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-slate-500 tabular-nums">
                      {formatDateTime(entry.timestamp)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">
                      <span className="font-medium text-slate-900">{entry.username}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="text-slate-500">{entry.role}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-slate-600">
                      {entry.action}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">{entry.details}</td>
                  </tr>
                ))}
                {logs.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-10 text-center text-xs text-slate-500">
                      No activity entries match your current filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SETTINGS TAB */}
      {activeTab === 'settings' && settings && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleSaveSettings}
            className="space-y-5 rounded-lg border border-slate-200 bg-white p-6 lg:col-span-8"
          >
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Repository Settings</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Changes save automatically to local server storage.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="set-site" className="block text-xs font-medium text-slate-700">
                  Application Name
                </label>
                <input
                  id="set-site"
                  type="text"
                  required
                  value={settings.siteName}
                  onChange={(e) => setSettings({ ...settings, siteName: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-zinc-900 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="set-inst" className="block text-xs font-medium text-slate-700">
                  Institution Name
                </label>
                <input
                  id="set-inst"
                  type="text"
                  required
                  value={settings.institutionName}
                  onChange={(e) => setSettings({ ...settings, institutionName: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-zinc-900 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="set-max" className="block text-xs font-medium text-slate-700">
                  Maximum Upload Size (MB)
                </label>
                <input
                  id="set-max"
                  type="number"
                  min={1}
                  max={25}
                  value={settings.maxFileSizeMB}
                  onChange={(e) =>
                    setSettings({ ...settings, maxFileSizeMB: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 tabular-nums focus:border-zinc-900 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="set-vis" className="block text-xs font-medium text-slate-700">
                  Default File Visibility
                </label>
                <select
                  id="set-vis"
                  value={settings.defaultVisibility}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      defaultVisibility: e.target.value as 'public' | 'restricted',
                    })
                  }
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-zinc-900 focus:outline-none"
                >
                  <option value="restricted">Private (Signed-in users only)</option>
                  <option value="public">Standard (Follows Drive policy)</option>
                </select>
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700">Allowed File Types</span>
              <div className="mt-2 flex flex-wrap gap-2">
                {ALL_EXTENSIONS.map((ext) => {
                  const checked = settings.allowedExtensions.includes(ext);
                  return (
                    <button
                      key={ext}
                      type="button"
                      onClick={() => toggleExtension(ext)}
                      className={`rounded-md border px-3 py-1.5 font-mono text-xs transition-colors cursor-pointer ${
                        checked
                          ? 'border-zinc-900 bg-zinc-900 text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {ext}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3 border-t border-slate-100 pt-4">
              <label className="flex items-start gap-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.allowPublicBrowse}
                  onChange={(e) =>
                    setSettings({ ...settings, allowPublicBrowse: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 accent-zinc-900"
                />
                <span>
                  <span className="font-medium text-slate-900">Allow public browsing</span>
                  <span className="block text-slate-500">
                    Keep off for a private Drive where users must sign in before viewing files.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.allowGuestDownload}
                  onChange={(e) =>
                    setSettings({ ...settings, allowGuestDownload: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 accent-zinc-900"
                />
                <span>
                  <span className="font-medium text-slate-900">
                    Allow guest downloads without sign-in
                  </span>
                  <span className="block text-slate-500">
                    Keep off so only signed-in users can download files from your Drive.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.allowSelfRegistration}
                  onChange={(e) =>
                    setSettings({ ...settings, allowSelfRegistration: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 accent-zinc-900"
                />
                <span>
                  <span className="font-medium text-slate-900">Allow manual account creation</span>
                  <span className="block text-slate-500">
                    Allow new users to register with username, email, and password.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.requireAdminApproval}
                  onChange={(e) =>
                    setSettings({ ...settings, requireAdminApproval: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 accent-zinc-900"
                />
                <span>
                  <span className="font-medium text-slate-900">
                    Require admin approval for new accounts
                  </span>
                  <span className="block text-slate-500">
                    Newly registered accounts stay pending until approved in the Users tab.
                  </span>
                </span>
              </label>
            </div>

            <div className="flex justify-end border-t border-slate-100 pt-4">
              <button
                type="submit"
                className="rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
              >
                Save Settings
              </button>
            </div>
          </form>

          <div className="space-y-4 lg:col-span-4">
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-semibold text-slate-900">Local File Storage</h3>
              <p className="mt-1 text-xs text-slate-500">
                All application state is persisted as atomic JSON files under{' '}
                <span className="font-mono text-slate-700">data/</span>.
              </p>
              {storage && (
                <dl className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-xs">
                  {storage.jsonFiles.map((jf) => (
                    <div key={jf.name} className="flex justify-between">
                      <dt className="font-mono text-slate-600">{jf.name}</dt>
                      <dd className="font-mono text-slate-900 tabular-nums">
                        {formatBytes(jf.bytes)}
                      </dd>
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-slate-100 pt-2 font-medium">
                    <dt className="text-slate-700">Uploaded Files ({storage.fileCount})</dt>
                    <dd className="font-mono text-slate-900 tabular-nums">
                      {formatBytes(storage.totalUploadBytes)}
                    </dd>
                  </div>
                </dl>
              )}
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="mt-5 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Export JSON Backup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CREATE USER MODAL */}
      {showCreateUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowCreateUser(false)}
        >
          <div
            className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Create User Account</h3>
              <button
                type="button"
                onClick={() => setShowCreateUser(false)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700">Full Name</label>
                <input
                  type="text"
                  required
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Username</label>
                  <input
                    type="text"
                    required
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Role</label>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as UserRole)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="student">Viewer</option>
                    <option value="faculty">Editor</option>
                    <option value="admin">Owner</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Email</label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Department</label>
                <input
                  type="text"
                  value={newDepartment}
                  onChange={(e) => setNewDepartment(e.target.value)}
                  placeholder="General"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowCreateUser(false)}
                  className="rounded-md border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
                >
                  Create Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RESET PASSWORD MODAL */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setResetTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-slate-900">Reset Password</h3>
            <p className="mt-1 text-xs text-slate-500">
              Set a new password for <span className="font-mono text-slate-900">{resetTarget.username}</span>.
            </p>
            <form onSubmit={handleResetPassword} className="mt-4 space-y-4">
              <input
                type="password"
                required
                minLength={8}
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder="New password (min 8 characters)"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="rounded-md border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 cursor-pointer"
                >
                  Update Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
