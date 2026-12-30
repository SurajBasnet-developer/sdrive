export type UserRole = 'admin' | 'faculty' | 'student';
export type UserStatus = 'active' | 'pending' | 'suspended';
export type PaperVisibility = 'public' | 'restricted';
export type ExamType = 'Midterm' | 'Final' | 'Quiz' | 'Practical' | 'Supplementary' | 'Assignment';
export type DocKind = 'pdf' | 'document' | 'spreadsheet' | 'presentation' | 'image' | 'text' | 'archive' | 'other';
export type DriveViewMode = 'my-drive' | 'recent' | 'starred' | 'public' | 'trash';

export interface PublicUser {
  id: string;
  username: string;
  email: string;
  displayName: string;
  department: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface CategoryItem {
  id: string;
  name: string;
  code: string;
  description: string;
  createdAt: string;
  paperCount: number;
}

export interface FolderItem {
  id: string;
  name: string;
  parentId: string | null;
  ownerId: string;
  ownerName: string;
  isStarred: boolean;
  isTrashed: boolean;
  trashedAt: string | null;
  createdAt: string;
  updatedAt: string;
  itemCount: number;
}

export interface DriveBreadcrumb {
  id: string | null;
  name: string;
}

export interface PaperItem {
  id: string;
  title: string;
  courseCode: string;
  subject: string;
  categoryId: string;
  categoryName: string;
  categoryCode: string;
  folderId?: string | null;
  docKind?: DocKind;
  isStarred?: boolean;
  isTrashed?: boolean;
  trashedAt?: string | null;
  examType: ExamType;
  year: number;
  semester: string;
  duration: string;
  maxMarks: number;
  description: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  uploadedBy: string;
  uploadedByName: string;
  visibility: PaperVisibility;
  shareToken: string;
  downloadCount: number;
  viewCount: number;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface DriveResponse {
  folders: FolderItem[];
  files: PaperItem[];
  breadcrumbs: DriveBreadcrumb[];
  storageUsed: number;
  totalFiles: number;
  trashedCount: number;
}

export interface PublicSettings {
  siteName: string;
  institutionName: string;
  allowSelfRegistration: boolean;
  requireAdminApproval: boolean;
  allowPublicBrowse: boolean;
  allowGuestDownload: boolean;
  maxFileSizeMB: number;
  allowedExtensions: string[];
  defaultVisibility: PaperVisibility;
  setupRequired: boolean;
  publicBaseUrl?: string | null;
}

export interface PublicSession {
  id: string;
  deviceLabel: string;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface AppSettings {
  siteName: string;
  institutionName: string;
  allowSelfRegistration: boolean;
  requireAdminApproval: boolean;
  allowPublicBrowse: boolean;
  allowGuestDownload: boolean;
  maxFileSizeMB: number;
  allowedExtensions: string[];
  defaultVisibility: PaperVisibility;
}

export interface ActivityLogItem {
  id: string;
  timestamp: string;
  userId: string | null;
  username: string;
  role: UserRole | 'guest' | 'system';
  action: string;
  targetType: 'auth' | 'paper' | 'folder' | 'user' | 'category' | 'settings' | 'system';
  targetId: string | null;
  details: string;
  ipAddress: string;
}

export interface StorageStats {
  totalUploadBytes: number;
  totalJsonBytes: number;
  fileCount: number;
  jsonFiles: Array<{ name: string; bytes: number }>;
}

export interface AdminOverview {
  stats: {
    totalPapers: number;
    publicPapers: number;
    restrictedPapers: number;
    totalUsers: number;
    activeUsers: number;
    pendingUsers: number;
    totalCategories: number;
    totalDownloads: number;
    totalViews: number;
  };
  storage: StorageStats;
  byCategory: Array<{ id: string; name: string; code: string; papers: number; downloads: number }>;
  recentActivity: ActivityLogItem[];
}
