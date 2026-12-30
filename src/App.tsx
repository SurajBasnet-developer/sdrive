import {
  Activity,
  Clock,
  FilePlus2,
  FolderKanban,
  FolderPlus,
  HardDrive,
  Lock,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  User,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  apiRequest,
  formatBytes,
  setAuthToken,
  triggerPaperDownload,
} from './api';
import { AdminConsole, type AdminTab } from './components/AdminConsole';
import { AuthView } from './components/AuthView';
import { DriveView } from './components/DriveView';
import { PdfPreviewModal } from './components/PdfPreviewModal';
import { ProfileView } from './components/ProfileView';
import { ShareDeviceModal } from './components/ShareDeviceModal';
import { UploadPaperModal } from './components/UploadPaperModal';
import type {
  CategoryItem,
  DriveBreadcrumb,
  DriveResponse,
  DriveViewMode,
  FolderItem,
  PaperItem,
  PublicSettings,
  PublicUser,
} from './types';

type AppSection = 'drive' | 'profile' | 'admin';

const DEFAULT_PUBLIC_SETTINGS: PublicSettings = {
  siteName: 'MyVault',
  institutionName: 'Private Personal Drive',
  allowSelfRegistration: true,
  requireAdminApproval: false,
  allowPublicBrowse: false,
  allowGuestDownload: false,
  maxFileSizeMB: 25,
  allowedExtensions: [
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
  ],
  defaultVisibility: 'restricted',
  setupRequired: false,
};

export default function App() {
  const [settings, setSettings] = useState<PublicSettings>(DEFAULT_PUBLIC_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const [user, setUser] = useState<PublicUser | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register' | 'setup' | undefined>(
    undefined
  );

  const [section, setSection] = useState<AppSection>('drive');
  const [driveView, setDriveView] = useState<DriveViewMode>('my-drive');
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [adminTab, setAdminTab] = useState<AdminTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [newFolderSignal, setNewFolderSignal] = useState(0);

  // Drive state
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [files, setFiles] = useState<PaperItem[]>([]);
  const [breadcrumbs, setBreadcrumbs] = useState<DriveBreadcrumb[]>([{ id: null, name: 'My Drive' }]);
  const [storageUsed, setStorageUsed] = useState(0);
  const [totalFiles, setTotalFiles] = useState(0);
  const [trashedCount, setTrashedCount] = useState(0);
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  // Search & View preferences
  const [searchQuery, setSearchQuery] = useState('');
  const [fileTypeFilter, setFileTypeFilter] = useState('all');
  const [sortBy, setSortBy] = useState('name');
  const [layoutMode, setLayoutMode] = useState<'list' | 'grid'>('list');

  // Modals & transient feedback
  const [previewPaper, setPreviewPaper] = useState<PaperItem | null>(null);
  const [sharePaper, setSharePaper] = useState<PaperItem | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [editingPaper, setEditingPaper] = useState<PaperItem | null>(null);
  const [uploadingBatch, setUploadingBatch] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const quickFileInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    setTimeout(() => setToast((curr) => (curr === message ? null : curr)), 3200);
  }, []);

  useEffect(() => {
    if (!newMenuOpen) return;
    const close = () => setNewMenuOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNewMenuOpen(false);
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [newMenuOpen]);

  const fetchSettings = useCallback(async () => {
    try {
      const data = await apiRequest<PublicSettings>('/api/public/settings');
      setSettings(data);
    } catch {
      // keep defaults
    } finally {
      setSettingsLoaded(true);
    }
  }, []);

  const fetchCategories = useCallback(async () => {
    if (!user && !settings.allowPublicBrowse) return;
    try {
      const res = await apiRequest<{ categories: CategoryItem[] }>('/api/categories');
      setCategories(res.categories);
    } catch {
      // ignore
    }
  }, [user, settings.allowPublicBrowse]);

  const fetchDrive = useCallback(async () => {
    if (!user && !settings.allowPublicBrowse) {
      setFolders([]);
      setFiles([]);
      setLoadingDrive(false);
      return;
    }
    setLoadingDrive(true);
    setDriveError(null);
    try {
      const params = new URLSearchParams();
      params.set('view', driveView);
      if (driveView === 'my-drive' && currentFolderId) {
        params.set('folderId', currentFolderId);
      }
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (fileTypeFilter !== 'all') params.set('fileType', fileTypeFilter);
      params.set('sort', sortBy);

      const res = await apiRequest<DriveResponse>(`/api/drive?${params.toString()}`);
      setFolders(res.folders);
      setFiles(res.files);
      setBreadcrumbs(res.breadcrumbs);
      setStorageUsed(res.storageUsed);
      setTotalFiles(res.totalFiles);
      setTrashedCount(res.trashedCount);
    } catch (err) {
      setFolders([]);
      setFiles([]);
      setDriveError(err instanceof Error ? err.message : 'Unable to load Drive contents.');
    } finally {
      setLoadingDrive(false);
    }
  }, [user, settings.allowPublicBrowse, driveView, currentFolderId, searchQuery, fileTypeFilter, sortBy]);

  useEffect(() => {
    void fetchSettings();
  }, [fetchSettings]);

  useEffect(() => {
    if (!settingsLoaded) return;
    void fetchCategories();
    void fetchDrive();
  }, [settingsLoaded, user, fetchCategories, fetchDrive]);

  useEffect(() => {
    document.title = `${settings.siteName} — ${settings.institutionName}`;
  }, [settings.siteName, settings.institutionName]);

  const handleAuthSuccess = (authedUser: PublicUser, token: string) => {
    setAuthToken(token);
    setUser(authedUser);
    setShowAuth(false);
    setAuthInitialMode(undefined);
    showToast(`Signed in as ${authedUser.displayName}.`);
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // clear local state regardless
    }
    setAuthToken(null);
    setUser(null);
    setFolders([]);
    setFiles([]);
    setCategories([]);
    setPreviewPaper(null);
    setSharePaper(null);
    setSection('drive');
    setDriveView('my-drive');
    setCurrentFolderId(null);
    showToast('Signed out.');
  };

  const openLogin = (mode?: 'login' | 'register' | 'setup') => {
    setAuthInitialMode(mode);
    setShowAuth(true);
    setMobileNavOpen(false);
  };

  const canWrite = Boolean(user && (user.role === 'admin' || user.role === 'faculty'));

  const handleBatchUpload = async (pickedFiles: File[]) => {
    if (!canWrite || pickedFiles.length === 0) return;
    const limited = pickedFiles.slice(0, 10);
    setUploadingBatch(true);
    try {
      const formData = new FormData();
      if (driveView === 'my-drive' && currentFolderId) {
        formData.append('folderId', currentFolderId);
      }
      formData.append('visibility', 'restricted');
      for (const f of limited) {
        formData.append('files', f);
      }
      const res = await apiRequest<{
        files: PaperItem[];
        rejected: Array<{ name: string; reason: string }>;
      }>('/api/papers/batch', {
        method: 'POST',
        body: formData,
      });
      await fetchDrive();
      await fetchCategories();
      if (res.rejected && res.rejected.length > 0) {
        showToast(
          `Uploaded ${res.files.length} file(s). Skipped ${res.rejected.length}: ${res.rejected[0].reason}.`
        );
      } else {
        showToast(
          `Uploaded ${res.files.length} ${res.files.length === 1 ? 'file' : 'files'} privately.`
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingBatch(false);
    }
  };

  const handleDownload = async (paper: PaperItem) => {
    if (!user) {
      openLogin('login');
      return;
    }
    try {
      await triggerPaperDownload(paper.id, paper.fileName, true);
      showToast(`Downloading ${paper.fileName}`);
      setTimeout(() => void fetchDrive(), 400);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const navigateDrive = (nextView: DriveViewMode, folderId: string | null = null) => {
    setSection('drive');
    setDriveView(nextView);
    setCurrentFolderId(folderId);
    setMobileNavOpen(false);
  };

  const navigateAdmin = (tab: AdminTab) => {
    setSection('admin');
    setAdminTab(tab);
    setMobileNavOpen(false);
  };

  // Boot placeholder while checking private mode
  if (!settingsLoaded) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F5F2] text-sm text-zinc-500">
        Loading your Drive…
      </div>
    );
  }

  // Strictly gate the app behind sign-in for private personal Drive
  if (showAuth || (!user && !settings.allowPublicBrowse)) {
    return (
      <AuthView
        settings={settings}
        initialMode={authInitialMode}
        onSuccess={handleAuthSuccess}
        onCancel={user && settings.allowPublicBrowse ? () => setShowAuth(false) : undefined}
        onRefreshSettings={fetchSettings}
      />
    );
  }

  const navItems: Array<{
    view: DriveViewMode;
    label: string;
    icon: typeof HardDrive;
    count?: number;
  }> = [
    { view: 'my-drive', label: 'My Drive', icon: HardDrive },
    { view: 'recent', label: 'Recent', icon: Clock },
    { view: 'starred', label: 'Starred', icon: Star },
    { view: 'trash', label: 'Trash', icon: Trash2, count: trashedCount },
  ];

  const storagePercent = Math.min(
    100,
    Math.max(storageUsed > 0 ? 5 : 0, Math.round((storageUsed / (250 * 1024 * 1024)) * 100))
  );

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white">
      {/* Brand Wordmark */}
      <div className="flex h-16 items-center justify-between border-b border-stone-100 px-5">
        <button
          type="button"
          onClick={() => navigateDrive('my-drive', null)}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-900 text-white shadow-xs">
            <Lock className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <span className="block font-display text-sm font-semibold tracking-tight text-zinc-900 whitespace-nowrap">
              {settings.siteName}
            </span>
            <span className="block text-[10px] font-medium text-zinc-400">Personal Drive</span>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation"
          className="rounded-lg p-1 text-zinc-500 hover:bg-stone-100 lg:hidden cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary + New button */}
      {canWrite && (
        <div className="relative px-3.5 pt-4 pb-1">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setNewMenuOpen((o) => !o);
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 px-4 py-2.5 text-xs font-medium text-white shadow-sm transition-all hover:bg-zinc-800 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            New
          </button>

          {newMenuOpen && (
            <div
              className="absolute left-3.5 right-3.5 top-16 z-40 rounded-xl border border-stone-200 bg-white py-1.5 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => {
                  setNewMenuOpen(false);
                  setSection('drive');
                  if (driveView === 'trash') {
                    setDriveView('my-drive');
                    setCurrentFolderId(null);
                  }
                  setNewFolderSignal((s) => s + 1);
                  setMobileNavOpen(false);
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs text-zinc-700 hover:bg-stone-50 cursor-pointer"
              >
                <FolderPlus className="h-4 w-4 text-zinc-500" />
                New folder
              </button>
              <div className="my-1 border-t border-stone-100" />
              <button
                type="button"
                onClick={() => {
                  setNewMenuOpen(false);
                  quickFileInputRef.current?.click();
                  setMobileNavOpen(false);
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs text-zinc-700 hover:bg-stone-50 cursor-pointer"
              >
                <Upload className="h-4 w-4 text-zinc-500" />
                Upload file(s)
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewMenuOpen(false);
                  setEditingPaper(null);
                  setUploadOpen(true);
                  setMobileNavOpen(false);
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs text-zinc-700 hover:bg-stone-50 cursor-pointer"
              >
                <FilePlus2 className="h-4 w-4 text-zinc-500" />
                Upload with details
              </button>
            </div>
          )}
        </div>
      )}

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3.5 py-4 space-y-6">
        <ul className="space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === 'drive' && driveView === item.view;
            return (
              <li key={item.view}>
                <button
                  type="button"
                  onClick={() => navigateDrive(item.view, null)}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-stone-100 text-zinc-900'
                      : 'text-zinc-600 hover:bg-stone-50 hover:text-zinc-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5 whitespace-nowrap">
                    <Icon className={`h-4 w-4 ${active ? 'text-zinc-900' : 'text-zinc-400'}`} />
                    {item.label}
                  </span>
                  {typeof item.count === 'number' && item.count > 0 && (
                    <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                      {item.count}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>

        {user?.role === 'admin' && (
          <div>
            <p className="px-3 text-[11px] font-medium text-zinc-400">Management</p>
            <ul className="mt-1.5 space-y-0.5">
              {(
                [
                  { tab: 'overview', label: 'Overview', icon: ShieldCheck },
                  { tab: 'users', label: 'Users', icon: Users },
                  { tab: 'categories', label: 'Collections', icon: FolderKanban },
                  { tab: 'activity', label: 'Activity', icon: Activity },
                  { tab: 'settings', label: 'Settings', icon: Settings },
                ] as Array<{ tab: AdminTab; label: string; icon: typeof ShieldCheck }>
              ).map((item) => {
                const Icon = item.icon;
                const active = section === 'admin' && adminTab === item.tab;
                return (
                  <li key={item.tab}>
                    <button
                      type="button"
                      onClick={() => navigateAdmin(item.tab)}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-stone-100 text-zinc-900'
                          : 'text-zinc-600 hover:bg-stone-50 hover:text-zinc-900'
                      }`}
                    >
                      <Icon className={`h-4 w-4 ${active ? 'text-zinc-900' : 'text-zinc-400'}`} />
                      {item.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {/* Storage Meter */}
        <div className="border-t border-stone-100 px-3 pt-4">
          <div className="flex items-center justify-between text-[11px] text-zinc-500">
            <span className="font-medium text-zinc-700">Private Storage</span>
            <span className="font-mono tabular-nums">{totalFiles} files</span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-stone-100">
            <div
              className="h-full rounded-full bg-zinc-900 transition-all"
              style={{ width: `${storagePercent}%` }}
            />
          </div>
          <p className="mt-1.5 font-mono text-[11px] text-zinc-500 tabular-nums">
            {formatBytes(storageUsed)} used
          </p>
        </div>
      </nav>

      {/* Account Footer */}
      <div className="border-t border-stone-100 p-3.5">
        {user && (
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                setSection('profile');
                setMobileNavOpen(false);
              }}
              className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                section === 'profile' ? 'bg-stone-100 text-zinc-900' : 'hover:bg-stone-50'
              }`}
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-xs font-semibold text-white">
                {user.displayName.slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-zinc-900">{user.displayName}</p>
                <p className="truncate text-[11px] text-zinc-500">{user.email}</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs font-medium text-zinc-500 hover:bg-stone-50 hover:text-zinc-900 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F6F5F2] text-zinc-900">
      {/* Hidden global batch upload input */}
      <input
        ref={quickFileInputRef}
        type="file"
        multiple
        accept={settings.allowedExtensions.join(',')}
        className="sr-only"
        onChange={(e) => {
          const picked = Array.from(e.target.files || []);
          e.target.value = '';
          if (picked.length > 0) void handleBatchUpload(picked);
        }}
      />

      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-stone-200/80 bg-white lg:block lg:sticky lg:top-0 lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 flex bg-zinc-950/40 backdrop-blur-[1px] lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <aside
            className="h-full w-64 border-r border-stone-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar: Minimalist Search + 1 Primary Right Action */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-stone-200/80 bg-white/85 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg p-2 text-zinc-600 hover:bg-stone-100 lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="relative flex-1 max-w-xl">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (section !== 'drive') setSection('drive');
                }}
                placeholder="Search your files, folders, and tags…"
                className="w-full rounded-xl border border-stone-200 bg-stone-50/80 py-2 pl-10 pr-8 text-xs text-zinc-900 placeholder:text-zinc-400 transition-colors focus:border-zinc-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {canWrite ? (
              <button
                type="button"
                disabled={uploadingBatch}
                onClick={() => quickFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white shadow-xs transition-all hover:bg-zinc-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                {uploadingBatch ? 'Uploading…' : 'Upload'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSection('profile')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-stone-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <User className="h-3.5 w-3.5" />
                Account
              </button>
            )}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-6xl">
            {section === 'drive' && (
              <DriveView
                driveView={driveView}
                currentFolderId={currentFolderId}
                folders={folders}
                files={files}
                breadcrumbs={breadcrumbs}
                loading={loadingDrive}
                error={driveError}
                searchQuery={searchQuery}
                fileTypeFilter={fileTypeFilter}
                sortBy={sortBy}
                layoutMode={layoutMode}
                user={user}
                canWrite={canWrite}
                allowedExtensions={settings.allowedExtensions}
                maxFileSizeMB={settings.maxFileSizeMB}
                onNavigateFolder={(id) => navigateDrive('my-drive', id)}
                onFileTypeFilterChange={setFileTypeFilter}
                onSortChange={setSortBy}
                onLayoutModeChange={setLayoutMode}
                onClearSearch={() => setSearchQuery('')}
                onPreviewFile={(file) => setPreviewPaper(file)}
                onDownloadFile={(file) => void handleDownload(file)}
                onShareFile={(file) => setSharePaper(file)}
                onEditFileDetails={(file) => {
                  setEditingPaper(file);
                  setUploadOpen(true);
                }}
                onOpenNewFolder={() => setNewFolderSignal((s) => s + 1)}
                onTriggerBatchUpload={(picked) => void handleBatchUpload(picked)}
                onRefresh={async () => {
                  await fetchDrive();
                  await fetchCategories();
                }}
                onToast={showToast}
                openNewFolderSignal={newFolderSignal}
              />
            )}

            {section === 'profile' && user && (
              <ProfileView
                user={user}
                onUpdated={(updated) => {
                  setUser(updated);
                  showToast('Account updated.');
                }}
              />
            )}

            {section === 'admin' && user?.role === 'admin' && (
              <AdminConsole
                currentUser={user}
                activeTab={adminTab}
                onTabChange={setAdminTab}
                categories={categories}
                onCategoriesChanged={async () => {
                  await fetchCategories();
                  await fetchDrive();
                }}
                onSettingsChanged={fetchSettings}
              />
            )}
          </div>
        </main>

        {/* Quiet Footer */}
        <footer className="border-t border-stone-200/70 bg-white/70 px-4 py-3 text-xs text-zinc-500 sm:px-6 lg:px-8">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <span>{settings.institutionName}</span>
            <span className="tabular-nums">
              Login required for previews & downloads · Max {settings.maxFileSizeMB} MB per file
            </span>
          </div>
        </footer>
      </div>

      {/* Preview Modal */}
      {previewPaper && (
        <PdfPreviewModal
          paper={previewPaper}
          canGuestDownload={settings.allowGuestDownload}
          isAuthenticated={Boolean(user)}
          onClose={() => setPreviewPaper(null)}
          onDownloaded={() => void fetchDrive()}
          onRequireLogin={() => {
            setPreviewPaper(null);
            openLogin('login');
          }}
          onShareDevice={(paper) => setSharePaper(paper)}
        />
      )}

      {/* Share / Other Device QR Modal */}
      {sharePaper && (
        <ShareDeviceModal
          paper={sharePaper}
          isAuthenticated={Boolean(user)}
          allowGuestDownload={settings.allowGuestDownload}
          publicBaseUrl={settings.publicBaseUrl}
          onClose={() => setSharePaper(null)}
          onRequireLogin={() => {
            setSharePaper(null);
            openLogin('login');
          }}
        />
      )}

      {/* Detailed Upload / Edit Metadata Modal */}
      {uploadOpen && (
        <UploadPaperModal
          categories={categories}
          settings={settings}
          editingPaper={editingPaper}
          folderId={driveView === 'my-drive' ? currentFolderId : null}
          onClose={() => {
            setUploadOpen(false);
            setEditingPaper(null);
          }}
          onSaved={async () => {
            setUploadOpen(false);
            const wasEdit = Boolean(editingPaper);
            setEditingPaper(null);
            await fetchDrive();
            await fetchCategories();
            showToast(wasEdit ? 'File details updated.' : 'File uploaded privately.');
          }}
        />
      )}

      {/* Transient Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-xs font-medium text-white shadow-xl"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
