export type UserRole = 'admin' | 'faculty' | 'student';
export type UserStatus = 'active' | 'pending' | 'suspended';
export type PaperVisibility = 'public' | 'restricted';
export type ExamType = 'Midterm' | 'Final' | 'Quiz' | 'Practical' | 'Supplementary' | 'Assignment';
export type DocKind = 'pdf' | 'image' | 'doc' | 'sheet' | 'slide' | 'text' | 'archive' | 'other';

export interface FolderRecord {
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
}

export interface UserRecord {
  id: string;
  username: string;
  email: string;
  displayName: string;
  department: string;
  role: UserRole;
  status: UserStatus;
  passwordHash: string;
  createdAt: string;
  lastLoginAt: string | null;
}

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

export interface CategoryRecord {
  id: string;
  name: string;
  code: string;
  description: string;
  createdAt: string;
}

export interface DocumentRecord {
  id: string;
  title: string;
  courseCode: string;
  subject: string;
  categoryId: string;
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
  storedFileName: string;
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

export interface ActivityLogRecord {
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

export interface SessionRecord {
  id?: string;
  tokenHash: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
  userAgent: string;
  deviceLabel?: string;
}

export interface PublicSession {
  id: string;
  deviceLabel: string;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}
