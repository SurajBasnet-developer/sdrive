import crypto from 'crypto';
import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  ALL_ALLOWED_EXTENSIONS,
  createSignedFileSignature,
  getSeededPasscodeConfigured,
  hashPassword,
  inferDocKind,
  resolveUploadPath,
  sanitizeDownloadFilename,
  sanitizeUser,
  store,
  UPLOADS_DIR,
  verifyAdminEnvPasscode,
  verifyPassword,
  verifySignedFileSignature,
} from './server/store.ts';
import type { DocumentRecord, ExamType, FolderRecord, PaperVisibility, UserRecord, UserRole, UserStatus } from './server/types.ts';

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

// Security headers (iframe-compatible: no X-Frame-Options)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Simple in-memory rate limiter for authentication routes
const authAttempts = new Map<string, { count: number; resetAt: number }>();
function rateLimitAuth(req: Request, res: Response, next: NextFunction): void {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const max = 25;
  const current = authAttempts.get(key);
  if (!current || now > current.resetAt) {
    authAttempts.set(key, { count: 1, resetAt: now + windowMs });
    next();
    return;
  }
  if (current.count >= max) {
    res.status(429).json({ error: 'Too many authentication attempts. Please try again later.' });
    return;
  }
  current.count += 1;
  next();
}

// Helper: extract Bearer token from Authorization header
function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

interface AuthedRequest extends Request {
  user?: UserRecord;
  authToken?: string;
}

function attachUser(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (token) {
    const user = store.getUserFromToken(token);
    if (user) {
      req.user = user;
      req.authToken = token;
    }
  }
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  next();
}

function requireRoles(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'You do not have permission for this action.' });
      return;
    }
    next();
  };
}

app.use(attachUser);

// Magic-byte validation for uploaded documents
const MIME_MAP: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.csv': 'text/csv; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.rtf': 'application/rtf',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.zip': 'application/zip',
};

// Formats allowed to render inline in preview (SVG/Office/ZIP force attachment to prevent XSS/execution)
const SAFE_INLINE_EXTENSIONS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.txt', '.md', '.csv', '.json']);

function isValidFileSignature(buffer: Buffer, ext: string): boolean {
  if (!buffer || buffer.length === 0) return false;
  if (ext === '.pdf') {
    return buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (ext === '.png') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
      buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
    );
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ext === '.gif') {
    const hdr = buffer.subarray(0, 6).toString('ascii');
    return hdr === 'GIF87a' || hdr === 'GIF89a';
  }
  if (ext === '.webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (ext === '.zip' || ext === '.docx' || ext === '.xlsx' || ext === '.pptx') {
    // ZIP/OpenXML PK signature
    return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
  }
  if (ext === '.doc' || ext === '.xls' || ext === '.ppt') {
    // Legacy OLE2 Compound Document header (or RTF/PK variants occasionally saved with legacy ext)
    const isOle =
      buffer.length >= 8 &&
      buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
    const isPk = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
    const isRtf = buffer.subarray(0, 5).toString('ascii') === '{\\rtf';
    return isOle || isPk || isRtf;
  }
  if (ext === '.rtf') {
    return buffer.subarray(0, 5).toString('ascii') === '{\\rtf';
  }
  if (ext === '.txt' || ext === '.csv' || ext === '.md' || ext === '.json' || ext === '.svg') {
    const sample = buffer.subarray(0, Math.min(2048, buffer.length));
    return !sample.includes(0);
  }
  return false;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024, // hard ceiling; settings.maxFileSizeMB further constrains
    files: 1,
  },
});

const uploadBatch = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024,
    files: 10,
  },
});

const folderCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  parentId: z.string().trim().max(80).nullable().optional(),
});

const folderUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  parentId: z.string().trim().max(80).nullable().optional(),
  isStarred: z.boolean().optional(),
  isTrashed: z.boolean().optional(),
});

const fileDriveUpdateSchema = z.object({
  title: z.string().trim().min(1).max(180).optional(),
  folderId: z.string().trim().max(80).nullable().optional(),
  isStarred: z.boolean().optional(),
  isTrashed: z.boolean().optional(),
  visibility: z.enum(['public', 'restricted']).optional(),
});

function isDescendantFolder(folderId: string, candidateParentId: string): boolean {
  let curr: string | null = candidateParentId;
  const visited = new Set<string>();
  while (curr) {
    if (curr === folderId) return true;
    if (visited.has(curr)) return true;
    visited.add(curr);
    const found = store.folders.find((f) => f.id === curr);
    curr = found ? found.parentId : null;
  }
  return false;
}

function collectFolderSubtreeIds(rootId: string): Set<string> {
  const result = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const f of store.folders) {
      if (f.parentId && result.has(f.parentId) && !result.has(f.id)) {
        result.add(f.id);
        added = true;
      }
    }
  }
  return result;
}

function buildBreadcrumbs(folderId: string | null): Array<{ id: string | null; name: string }> {
  const trail: Array<{ id: string | null; name: string }> = [];
  let curr = folderId;
  const visited = new Set<string>();
  while (curr && !visited.has(curr)) {
    visited.add(curr);
    const folder = store.folders.find((f) => f.id === curr);
    if (!folder) break;
    trail.unshift({ id: folder.id, name: folder.name });
    curr = folder.parentId;
  }
  return [{ id: null, name: 'My Drive' }, ...trail];
}

function enrichDoc(d: DocumentRecord, categoryMap: Map<string, { name: string; code: string }>) {
  return {
    ...d,
    folderId: d.folderId ?? null,
    docKind: d.docKind || inferDocKind(d.fileName),
    isStarred: Boolean(d.isStarred),
    isTrashed: Boolean(d.isTrashed),
    trashedAt: d.trashedAt ?? null,
    categoryName: categoryMap.get(d.categoryId)?.name || 'General',
    categoryCode: categoryMap.get(d.categoryId)?.code || 'GEN',
  };
}

const EXAM_TYPES: readonly [ExamType, ...ExamType[]] = [
  'Midterm',
  'Final',
  'Quiz',
  'Practical',
  'Supplementary',
  'Assignment',
];

const setupAdminSchema = z.object({
  username: z.string().trim().min(3).max(32).regex(/^[a-zA-Z0-9._-]+$/, 'Username can only contain letters, numbers, dots, underscores, or hyphens.'),
  email: z.string().trim().email().max(120),
  displayName: z.string().trim().min(2).max(80),
  department: z.string().trim().max(80).optional().default('Administration'),
  password: z.string().min(8).max(128),
});

const registerSchema = z.object({
  username: z.string().trim().min(3).max(32).regex(/^[a-zA-Z0-9._-]+$/, 'Username can only contain letters, numbers, dots, underscores, or hyphens.'),
  email: z.string().trim().email().max(120),
  displayName: z.string().trim().min(2).max(80),
  department: z.string().trim().max(80).optional().default('General'),
  password: z.string().min(8).max(128),
  role: z.enum(['student', 'faculty']).optional().default('student'),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(128),
});

const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(2).max(80).optional(),
  email: z.string().trim().email().max(120).optional(),
  department: z.string().trim().max(80).optional(),
  currentPassword: z.string().min(1).max(128).optional(),
  newPassword: z.string().min(8).max(128).optional(),
});

const paperMetaSchema = z.object({
  title: z.string().trim().min(3).max(160),
  courseCode: z.string().trim().min(2).max(24),
  subject: z.string().trim().min(2).max(120),
  categoryId: z.string().trim().min(1).max(60),
  examType: z.enum(EXAM_TYPES),
  year: z.coerce.number().int().min(1990).max(2100),
  semester: z.string().trim().min(2).max(32),
  duration: z.string().trim().min(1).max(32).optional().default('3 Hours'),
  maxMarks: z.coerce.number().int().min(1).max(1000).optional().default(100),
  description: z.string().trim().max(800).optional().default(''),
  visibility: z.enum(['public', 'restricted']).optional(),
  tags: z.union([z.string(), z.array(z.string())]).optional(),
});

const categorySchema = z.object({
  name: z.string().trim().min(2).max(60),
  code: z.string().trim().min(1).max(12).regex(/^[A-Za-z0-9-]+$/, 'Code may only contain letters, numbers, and hyphens.'),
  description: z.string().trim().max(240).optional().default(''),
});

const adminCreateUserSchema = z.object({
  username: z.string().trim().min(3).max(32).regex(/^[a-zA-Z0-9._-]+$/),
  email: z.string().trim().email().max(120),
  displayName: z.string().trim().min(2).max(80),
  department: z.string().trim().max(80).optional().default('General'),
  role: z.enum(['admin', 'faculty', 'student']),
  status: z.enum(['active', 'pending', 'suspended']).optional().default('active'),
  password: z.string().min(8).max(128),
});

const adminUpdateUserSchema = z.object({
  displayName: z.string().trim().min(2).max(80).optional(),
  email: z.string().trim().email().max(120).optional(),
  department: z.string().trim().max(80).optional(),
  role: z.enum(['admin', 'faculty', 'student']).optional(),
  status: z.enum(['active', 'pending', 'suspended']).optional(),
  newPassword: z.string().min(8).max(128).optional(),
});

const settingsSchema = z.object({
  siteName: z.string().trim().min(2).max(60).optional(),
  institutionName: z.string().trim().min(2).max(100).optional(),
  allowSelfRegistration: z.boolean().optional(),
  requireAdminApproval: z.boolean().optional(),
  allowPublicBrowse: z.boolean().optional(),
  allowGuestDownload: z.boolean().optional(),
  maxFileSizeMB: z.coerce.number().int().min(1).max(25).optional(),
  allowedExtensions: z.array(z.string().regex(/^\.[a-z0-9]+$/)).min(1).optional(),
  defaultVisibility: z.enum(['public', 'restricted']).optional(),
});

function parseTags(raw: string | string[] | undefined): string[] {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : raw.split(',');
  return Array.from(
    new Set(
      list
        .map((t) => t.trim().toLowerCase().slice(0, 30))
        .filter((t) => t.length > 0)
    )
  ).slice(0, 10);
}

// ---------------------------------------------------------------------------
// Public Settings & Setup Status
// ---------------------------------------------------------------------------
function getValidatedPublicBaseUrl(): string | null {
  const raw = process.env.APP_URL?.trim();
  if (!raw || raw === 'MY_APP_URL') return null;
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      return u.origin;
    }
    return null;
  } catch {
    return null;
  }
}

app.get('/api/public/settings', (_req, res) => {
  const setupRequired = !store.hasAnyAdmin() && !getSeededPasscodeConfigured();
  res.json({
    siteName: store.settings.siteName,
    institutionName: store.settings.institutionName,
    allowSelfRegistration: store.settings.allowSelfRegistration,
    requireAdminApproval: store.settings.requireAdminApproval,
    allowPublicBrowse: store.settings.allowPublicBrowse,
    allowGuestDownload: store.settings.allowGuestDownload,
    maxFileSizeMB: store.settings.maxFileSizeMB,
    allowedExtensions: store.settings.allowedExtensions,
    defaultVisibility: store.settings.defaultVisibility,
    setupRequired,
    publicBaseUrl: getValidatedPublicBaseUrl(),
  });
});

app.get('/api/auth/setup-status', (_req, res) => {
  res.json({
    setupRequired: !store.hasAnyAdmin() && !getSeededPasscodeConfigured(),
    envOverrideActive: getSeededPasscodeConfigured(),
  });
});

// ---------------------------------------------------------------------------
// Authentication Routes (Manual Username/Email + Password, Local JSON Store)
// ---------------------------------------------------------------------------
let adminClaimInFlight = false;
app.post('/api/auth/setup-admin', rateLimitAuth, async (req, res) => {
  if (adminClaimInFlight || store.hasAnyAdmin() || getSeededPasscodeConfigured()) {
    res.status(403).json({ error: 'Administrator setup has already been completed or is configured via server environment.' });
    return;
  }
  const parsed = setupAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid setup fields.' });
    return;
  }

  adminClaimInFlight = true;
  try {
    const { username, email, displayName, department, password } = parsed.data;
    const lowerUser = username.toLowerCase();
    const lowerEmail = email.toLowerCase();
    if (store.users.some((u) => u.username.toLowerCase() === lowerUser || u.email.toLowerCase() === lowerEmail)) {
      res.status(409).json({ error: 'Username or email is already registered.' });
      return;
    }

    const now = new Date().toISOString();
    const adminUser: UserRecord = {
      id: `usr-${crypto.randomUUID()}`,
      username,
      email: lowerEmail,
      displayName,
      department: department || 'Administration',
      role: 'admin',
      status: 'active',
      passwordHash: hashPassword(password),
      createdAt: now,
      lastLoginAt: now,
    };

    store.users.push(adminUser);
    await store.saveUsers();
    const token = await store.createSession(adminUser.id, req.headers['user-agent'] || '');
    await store.logActivity({
      userId: adminUser.id,
      username: adminUser.username,
      role: 'admin',
      action: 'ADMIN_SETUP_CLAIMED',
      targetType: 'auth',
      targetId: adminUser.id,
      details: `First-run administrator account "${adminUser.username}" claimed and saved locally.`,
      ipAddress: req.ip,
    });

    res.status(201).json({ user: sanitizeUser(adminUser), token });
  } finally {
    adminClaimInFlight = false;
  }
});

app.post('/api/auth/register', rateLimitAuth, async (req, res) => {
  if (!store.settings.allowSelfRegistration) {
    res.status(403).json({ error: 'Self-registration is disabled. Contact your administrator for an account.' });
    return;
  }
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration details.' });
    return;
  }
  const { username, email, displayName, department, password, role } = parsed.data;
  const lowerUser = username.toLowerCase();
  const lowerEmail = email.toLowerCase();
  if (store.users.some((u) => u.username.toLowerCase() === lowerUser)) {
    res.status(409).json({ error: 'Username is already taken.' });
    return;
  }
  if (store.users.some((u) => u.email.toLowerCase() === lowerEmail)) {
    res.status(409).json({ error: 'Email address is already registered.' });
    return;
  }

  const now = new Date().toISOString();
  const status: UserStatus = store.settings.requireAdminApproval ? 'pending' : 'active';
  const newUser: UserRecord = {
    id: `usr-${crypto.randomUUID()}`,
    username,
    email: lowerEmail,
    displayName,
    department: department || 'General',
    role: role === 'faculty' ? 'faculty' : 'student',
    status,
    passwordHash: hashPassword(password),
    createdAt: now,
    lastLoginAt: status === 'active' ? now : null,
  };

  store.users.push(newUser);
  await store.saveUsers();

  await store.logActivity({
    userId: newUser.id,
    username: newUser.username,
    role: newUser.role,
    action: 'USER_REGISTERED',
    targetType: 'auth',
    targetId: newUser.id,
    details: `Registered new ${newUser.role} account (${status}).`,
    ipAddress: req.ip,
  });

  if (status === 'pending') {
    res.status(201).json({
      pendingApproval: true,
      message: 'Account created. Please wait for an administrator to approve your account before signing in.',
    });
    return;
  }

  const token = await store.createSession(newUser.id, req.headers['user-agent'] || '');
  res.status(201).json({ user: sanitizeUser(newUser), token });
});

app.post('/api/auth/login', rateLimitAuth, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter both username/email and password.' });
    return;
  }
  const { identifier, password } = parsed.data;
  const lowerId = identifier.toLowerCase();

  // Check optional server-side ADMIN_PASSCODE override
  if (lowerId === 'admin' && getSeededPasscodeConfigured() && verifyAdminEnvPasscode(password)) {
    let envAdmin = store.users.find((u) => u.username.toLowerCase() === 'admin' && u.role === 'admin');
    const now = new Date().toISOString();
    if (!envAdmin) {
      envAdmin = {
        id: 'usr-env-admin',
        username: 'admin',
        email: 'admin@papervault.local',
        displayName: 'System Administrator',
        department: 'Administration',
        role: 'admin',
        status: 'active',
        passwordHash: '',
        createdAt: now,
        lastLoginAt: now,
      };
      store.users.push(envAdmin);
    } else {
      envAdmin.status = 'active';
      envAdmin.lastLoginAt = now;
    }
    await store.saveUsers();
    const token = await store.createSession(envAdmin.id, req.headers['user-agent'] || '');
    await store.logActivity({
      userId: envAdmin.id,
      username: envAdmin.username,
      role: 'admin',
      action: 'USER_LOGIN',
      targetType: 'auth',
      targetId: envAdmin.id,
      details: 'Administrator signed in using configured server passcode.',
      ipAddress: req.ip,
    });
    res.json({ user: sanitizeUser(envAdmin), token });
    return;
  }

  const user = store.users.find(
    (u) => u.username.toLowerCase() === lowerId || u.email.toLowerCase() === lowerId
  );

  if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
    res.status(401).json({ error: 'Invalid username/email or password.' });
    return;
  }
  if (user.status === 'pending') {
    res.status(403).json({ error: 'Your account is pending administrator approval.' });
    return;
  }
  if (user.status === 'suspended') {
    res.status(403).json({ error: 'Your account has been suspended. Contact an administrator.' });
    return;
  }

  user.lastLoginAt = new Date().toISOString();
  await store.saveUsers();

  const token = await store.createSession(user.id, req.headers['user-agent'] || '');
  await store.logActivity({
    userId: user.id,
    username: user.username,
    role: user.role,
    action: 'USER_LOGIN',
    targetType: 'auth',
    targetId: user.id,
    details: `Signed in as ${user.role}.`,
    ipAddress: req.ip,
  });

  res.json({ user: sanitizeUser(user), token });
});

app.post('/api/auth/logout', async (req: AuthedRequest, res) => {
  if (req.authToken) {
    await store.destroySession(req.authToken);
    if (req.user) {
      await store.logActivity({
        userId: req.user.id,
        username: req.user.username,
        role: req.user.role,
        action: 'USER_LOGOUT',
        targetType: 'auth',
        targetId: req.user.id,
        details: 'Signed out cleanly.',
        ipAddress: req.ip,
      });
    }
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', (req: AuthedRequest, res) => {
  if (!req.user) {
    res.status(401).json({ error: 'Not authenticated.' });
    return;
  }
  res.json({ user: sanitizeUser(req.user) });
});

app.get('/api/auth/sessions', requireAuth, (req: AuthedRequest, res) => {
  const sessions = store.listUserSessions(req.user!.id, req.authToken);
  res.json({ sessions });
});

app.post('/api/auth/sessions/revoke-others', requireAuth, async (req: AuthedRequest, res) => {
  const removed = await store.destroyOtherSessions(req.user!.id, req.authToken!);
  await store.logActivity({
    userId: req.user!.id,
    username: req.user!.username,
    role: req.user!.role,
    action: 'OTHER_SESSIONS_REVOKED',
    targetType: 'auth',
    targetId: req.user!.id,
    details: `Signed out ${removed} other device session(s).`,
    ipAddress: req.ip,
  });
  res.json({ removed });
});

app.delete('/api/auth/sessions/:id', requireAuth, async (req: AuthedRequest, res) => {
  const removed = await store.destroySessionById(req.user!.id, String(req.params.id));
  if (!removed) {
    res.status(404).json({ error: 'Device session not found.' });
    return;
  }
  await store.logActivity({
    userId: req.user!.id,
    username: req.user!.username,
    role: req.user!.role,
    action: 'SESSION_REVOKED',
    targetType: 'auth',
    targetId: req.user!.id,
    details: 'Signed out a remote device session.',
    ipAddress: req.ip,
  });
  res.json({ ok: true });
});

app.put('/api/auth/profile', requireAuth, async (req: AuthedRequest, res) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update.' });
    return;
  }
  const user = req.user!;
  const data = parsed.data;

  if (data.email && data.email.toLowerCase() !== user.email.toLowerCase()) {
    const taken = store.users.some((u) => u.id !== user.id && u.email.toLowerCase() === data.email!.toLowerCase());
    if (taken) {
      res.status(409).json({ error: 'That email address is already in use.' });
      return;
    }
    user.email = data.email.toLowerCase();
  }
  if (data.displayName) user.displayName = data.displayName;
  if (data.department) user.department = data.department;

  if (data.newPassword) {
    if (!user.passwordHash) {
      res.status(400).json({ error: 'Environment-managed admin password must be changed in server Secrets.' });
      return;
    }
    if (!data.currentPassword || !verifyPassword(data.currentPassword, user.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    user.passwordHash = hashPassword(data.newPassword);
  }

  await store.saveUsers();
  await store.logActivity({
    userId: user.id,
    username: user.username,
    role: user.role,
    action: 'PROFILE_UPDATED',
    targetType: 'user',
    targetId: user.id,
    details: data.newPassword ? 'Updated profile details and changed password.' : 'Updated profile details.',
    ipAddress: req.ip,
  });

  res.json({ user: sanitizeUser(user) });
});

// ---------------------------------------------------------------------------
// Categories Routes
// ---------------------------------------------------------------------------
app.get('/api/categories', (req: AuthedRequest, res) => {
  const isAuthed = Boolean(req.user);
  if (!isAuthed && !store.settings.allowPublicBrowse) {
    res.status(401).json({ error: 'Please sign in to access folders and categories.' });
    return;
  }
  const categories = store.categories.map((cat) => {
    const count = store.documents.filter(
      (d) => d.categoryId === cat.id && !d.isTrashed && (isAuthed || d.visibility === 'public')
    ).length;
    return { ...cat, paperCount: count };
  });
  res.json({ categories });
});

app.post('/api/categories', requireRoles('admin'), async (req: AuthedRequest, res) => {
  const parsed = categorySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid category data.' });
    return;
  }
  const { name, code, description } = parsed.data;
  const upperCode = code.toUpperCase();
  if (store.categories.some((c) => c.code.toUpperCase() === upperCode || c.name.toLowerCase() === name.toLowerCase())) {
    res.status(409).json({ error: 'A category with that name or code already exists.' });
    return;
  }
  const cat = {
    id: `cat-${crypto.randomBytes(6).toString('hex')}`,
    name,
    code: upperCode,
    description: description || '',
    createdAt: new Date().toISOString(),
  };
  store.categories.push(cat);
  await store.saveCategories();
  await store.logActivity({
    userId: req.user!.id,
    username: req.user!.username,
    role: req.user!.role,
    action: 'CATEGORY_CREATED',
    targetType: 'category',
    targetId: cat.id,
    details: `Created category "${cat.name}" (${cat.code}).`,
    ipAddress: req.ip,
  });
  res.status(201).json({ category: { ...cat, paperCount: 0 } });
});

app.put('/api/categories/:id', requireRoles('admin'), async (req: AuthedRequest, res) => {
  const cat = store.categories.find((c) => c.id === req.params.id);
  if (!cat) {
    res.status(404).json({ error: 'Category not found.' });
    return;
  }
  const parsed = categorySchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid category data.' });
    return;
  }
  if (parsed.data.name) cat.name = parsed.data.name;
  if (parsed.data.code) cat.code = parsed.data.code.toUpperCase();
  if (parsed.data.description !== undefined) cat.description = parsed.data.description;
  await store.saveCategories();
  await store.logActivity({
    userId: req.user!.id,
    username: req.user!.username,
    role: req.user!.role,
    action: 'CATEGORY_UPDATED',
    targetType: 'category',
    targetId: cat.id,
    details: `Updated category "${cat.name}" (${cat.code}).`,
    ipAddress: req.ip,
  });
  const count = store.documents.filter((d) => d.categoryId === cat.id).length;
  res.json({ category: { ...cat, paperCount: count } });
});

app.delete('/api/categories/:id', requireRoles('admin'), async (req: AuthedRequest, res) => {
  const idx = store.categories.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Category not found.' });
    return;
  }
  const cat = store.categories[idx];
  const inUseCount = store.documents.filter((d) => d.categoryId === cat.id).length;
  if (inUseCount > 0) {
    res.status(409).json({ error: `Cannot delete "${cat.name}" because ${inUseCount} question paper(s) are assigned to it.` });
    return;
  }
  store.categories.splice(idx, 1);
  await store.saveCategories();
  await store.logActivity({
    userId: req.user!.id,
    username: req.user!.username,
    role: req.user!.role,
    action: 'CATEGORY_DELETED',
    targetType: 'category',
    targetId: cat.id,
    details: `Deleted category "${cat.name}".`,
    ipAddress: req.ip,
  });
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Papers / Documents Routes
// ---------------------------------------------------------------------------
app.get('/api/papers', (req: AuthedRequest, res) => {
  const isAuthed = Boolean(req.user);
  if (!isAuthed && !store.settings.allowPublicBrowse) {
    res.status(401).json({ error: 'Please sign in to browse question papers.' });
    return;
  }

  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId.trim() : '';
  const year = typeof req.query.year === 'string' && req.query.year !== 'all' ? Number(req.query.year) : null;
  const examType = typeof req.query.examType === 'string' ? req.query.examType.trim() : '';
  const semester = typeof req.query.semester === 'string' ? req.query.semester.trim() : '';
  const visibility = typeof req.query.visibility === 'string' ? req.query.visibility.trim() : '';
  const sort = typeof req.query.sort === 'string' ? req.query.sort : 'newest';

  let list = store.documents.filter((doc) => {
    if (!isAuthed && doc.visibility !== 'public') return false;
    if (categoryId && categoryId !== 'all' && doc.categoryId !== categoryId) return false;
    if (year && Number.isFinite(year) && doc.year !== year) return false;
    if (examType && examType !== 'all' && doc.examType !== examType) return false;
    if (semester && semester !== 'all' && doc.semester.toLowerCase() !== semester.toLowerCase()) return false;
    if (visibility && visibility !== 'all' && doc.visibility !== visibility) return false;
    if (q) {
      const hay = `${doc.title} ${doc.courseCode} ${doc.subject} ${doc.description} ${doc.tags.join(' ')} ${doc.uploadedByName} ${doc.year} ${doc.semester}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (sort === 'oldest') {
    list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  } else if (sort === 'downloads') {
    list.sort((a, b) => b.downloadCount - a.downloadCount);
  } else if (sort === 'year-desc') {
    list.sort((a, b) => b.year - a.year || a.courseCode.localeCompare(b.courseCode));
  } else if (sort === 'title') {
    list.sort((a, b) => a.title.localeCompare(b.title));
  } else {
    list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  const allVisible = store.documents.filter((d) => isAuthed || d.visibility === 'public');
  const years = Array.from(new Set(allVisible.map((d) => d.year))).sort((a, b) => b - a);
  const semesters = Array.from(new Set(allVisible.map((d) => d.semester))).sort();

  const categoryMap = new Map(store.categories.map((c) => [c.id, c]));
  const enriched = list.map((d) => ({
    ...d,
    categoryName: categoryMap.get(d.categoryId)?.name || 'Uncategorized',
    categoryCode: categoryMap.get(d.categoryId)?.code || 'GEN',
  }));

  res.json({
    papers: enriched,
    total: enriched.length,
    availableYears: years,
    availableSemesters: semesters,
  });
});

app.get('/api/papers/:id', (req: AuthedRequest, res) => {
  const doc = store.documents.find((d) => d.id === req.params.id);
  if (!doc) {
    res.status(404).json({ error: 'Question paper not found.' });
    return;
  }
  if ((doc.visibility === 'restricted' || !store.settings.allowPublicBrowse) && !req.user) {
    res.status(401).json({ error: 'Please sign in to access this file.' });
    return;
  }
  const cat = store.categories.find((c) => c.id === doc.categoryId);
  res.json({
    paper: {
      ...doc,
      categoryName: cat?.name || 'Uncategorized',
      categoryCode: cat?.code || 'GEN',
    },
  });
});

app.post('/api/papers', requireRoles('admin', 'faculty'), upload.single('file'), async (req: AuthedRequest, res) => {
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'Please attach a question paper file.' });
    return;
  }

  const maxBytes = store.settings.maxFileSizeMB * 1024 * 1024;
  if (file.size > maxBytes) {
    res.status(400).json({ error: `File exceeds the configured ${store.settings.maxFileSizeMB} MB upload limit.` });
    return;
  }

  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!store.settings.allowedExtensions.includes(ext) || !MIME_MAP[ext]) {
    res.status(400).json({
      error: `Unsupported file type. Allowed formats: ${store.settings.allowedExtensions.join(', ')}`,
    });
    return;
  }

  if (!isValidFileSignature(file.buffer, ext)) {
    res.status(400).json({ error: 'The uploaded file content does not match its extension.' });
    return;
  }

  const parsed = paperMetaSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid paper metadata.' });
    return;
  }

  const category = store.categories.find((c) => c.id === parsed.data.categoryId);
  if (!category) {
    res.status(400).json({ error: 'Selected category does not exist.' });
    return;
  }

  const docId = `doc-${crypto.randomUUID()}`;
  const storedFileName = `${docId}${ext}`;
  const targetPath = resolveUploadPath(storedFileName);
  if (!targetPath) {
    res.status(400).json({ error: 'Invalid upload file path.' });
    return;
  }

  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  await fs.promises.writeFile(targetPath, file.buffer);

  const requestedFolderId =
    typeof req.body?.folderId === 'string' && req.body.folderId.trim() !== '' && req.body.folderId !== 'root'
      ? req.body.folderId.trim()
      : null;
  const matchingFolder = requestedFolderId && store.folders.some((f) => f.id === requestedFolderId && !f.isTrashed)
    ? requestedFolderId
    : store.folders.some((f) => f.id === category.id && !f.isTrashed)
    ? category.id
    : null;

  const now = new Date().toISOString();
  const visibility: PaperVisibility = parsed.data.visibility || store.settings.defaultVisibility;
  const doc: DocumentRecord = {
    id: docId,
    title: parsed.data.title,
    courseCode: parsed.data.courseCode.toUpperCase(),
    subject: parsed.data.subject,
    categoryId: category.id,
    folderId: matchingFolder,
    docKind: inferDocKind(ext),
    isStarred: false,
    isTrashed: false,
    trashedAt: null,
    examType: parsed.data.examType,
    year: parsed.data.year,
    semester: parsed.data.semester,
    duration: parsed.data.duration,
    maxMarks: parsed.data.maxMarks,
    description: parsed.data.description || '',
    fileName: sanitizeDownloadFilename(file.originalname),
    storedFileName,
    mimeType: MIME_MAP[ext],
    fileSize: file.size,
    uploadedBy: req.user!.id,
    uploadedByName: req.user!.displayName,
    visibility,
    shareToken: crypto.randomBytes(12).toString('hex'),
    downloadCount: 0,
    viewCount: 0,
    tags: parseTags(parsed.data.tags),
    createdAt: now,
    updatedAt: now,
  };

  store.documents.unshift(doc);
  await store.saveDocuments();
  await store.logActivity({
    userId: req.user!.id,
    username: req.user!.username,
    role: req.user!.role,
    action: 'PAPER_UPLOADED',
    targetType: 'paper',
    targetId: doc.id,
    details: `Uploaded "${doc.title}" (${doc.courseCode}, ${doc.year}).`,
    ipAddress: req.ip,
  });

  res.status(201).json({
    paper: { ...doc, categoryName: category.name, categoryCode: category.code },
  });
});

app.put('/api/papers/:id', requireRoles('admin', 'faculty'), async (req: AuthedRequest, res) => {
  const doc = store.documents.find((d) => d.id === req.params.id);
  if (!doc) {
    res.status(404).json({ error: 'Question paper not found.' });
    return;
  }
  if (req.user!.role !== 'admin' && doc.uploadedBy !== req.user!.id) {
    res.status(403).json({ error: 'You can only edit papers that you uploaded.' });
    return;
  }

  const parsed = paperMetaSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid paper metadata.' });
    return;
  }
  const d = parsed.data;
  if (d.categoryId && !store.categories.some((c) => c.id === d.categoryId)) {
    res.status(400).json({ error: 'Selected category does not exist.' });
    return;
  }

  if (d.title) doc.title = d.title;
  if (d.courseCode) doc.courseCode = d.courseCode.toUpperCase();
  if (d.subject) doc.subject = d.subject;
  if (d.categoryId) doc.categoryId = d.categoryId;
  if (d.examType) doc.examType = d.examType;
  if (d.year) doc.year = d.year;
  if (d.semester) doc.semester = d.semester;
  if (d.duration) doc.duration = d.duration;
  if (d.maxMarks) doc.maxMarks = d.maxMarks;
  if (d.description !== undefined) doc.description = d.description;
  if (d.visibility) doc.visibility = d.visibility;
  if (d.tags !== undefined) doc.tags = parseTags(d.tags);
  doc.updatedAt = new Date().toISOString();

  await store.saveDocuments();
  await store.logActivity({
    userId: req.user!.id,
    username: req.user!.username,
    role: req.user!.role,
    action: 'PAPER_UPDATED',
    targetType: 'paper',
    targetId: doc.id,
    details: `Updated metadata for "${doc.title}".`,
    ipAddress: req.ip,
  });

  const cat = store.categories.find((c) => c.id === doc.categoryId);
  res.json({ paper: { ...doc, categoryName: cat?.name || 'General', categoryCode: cat?.code || 'GEN' } });
});

// Quick Drive file actions: rename, move folder, star/unstar, trash/restore, toggle visibility
app.put('/api/papers/:id/drive', requireRoles('admin', 'faculty'), async (req: AuthedRequest, res) => {
  const doc = store.documents.find((d) => d.id === req.params.id);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  if (req.user!.role !== 'admin' && doc.uploadedBy !== req.user!.id) {
    res.status(403).json({ error: 'You can only modify files that you uploaded.' });
    return;
  }
  const parsed = fileDriveUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid file update.' });
    return;
  }
  const p = parsed.data;
  if (p.title) doc.title = p.title;
  if (p.folderId !== undefined) {
    if (p.folderId && !store.folders.some((f) => f.id === p.folderId && !f.isTrashed)) {
      res.status(400).json({ error: 'Target folder does not exist.' });
      return;
    }
    doc.folderId = p.folderId || null;
  }
  if (p.isStarred !== undefined) doc.isStarred = p.isStarred;
  if (p.isTrashed !== undefined) {
    doc.isTrashed = p.isTrashed;
    doc.trashedAt = p.isTrashed ? new Date().toISOString() : null;
  }
  if (p.visibility) doc.visibility = p.visibility;
  doc.updatedAt = new Date().toISOString();

  await store.saveDocuments();
  await store.logActivity({
    userId: req.user!.id,
    username: req.user!.username,
    role: req.user!.role,
    action: p.isTrashed ? 'FILE_TRASHED' : p.isTrashed === false ? 'FILE_RESTORED' : 'FILE_UPDATED',
    targetType: 'paper',
    targetId: doc.id,
    details: `Updated "${doc.title}" in Drive.`,
    ipAddress: req.ip,
  });

  const categoryMap = new Map(store.categories.map((c) => [c.id, c]));
  res.json({ file: enrichDoc(doc, categoryMap) });
});

// Multi-file Drive quick upload directly into any folder
app.post('/api/papers/batch', requireRoles('admin', 'faculty'), uploadBatch.array('files', 10), async (req: AuthedRequest, res) => {
  const uploadedFiles = req.files as Express.Multer.File[] | undefined;
  if (!uploadedFiles || uploadedFiles.length === 0) {
    res.status(400).json({ error: 'Please select at least one file to upload.' });
    return;
  }

  const rawFolderId = typeof req.body?.folderId === 'string' && req.body.folderId.trim() !== '' && req.body.folderId !== 'root'
    ? req.body.folderId.trim()
    : null;
  if (rawFolderId && !store.folders.some((f) => f.id === rawFolderId && !f.isTrashed)) {
    res.status(400).json({ error: 'Target folder does not exist.' });
    return;
  }

  const visibility: PaperVisibility =
    req.body?.visibility === 'restricted' || req.body?.visibility === 'public'
      ? req.body.visibility
      : store.settings.defaultVisibility;
  const maxBytes = store.settings.maxFileSizeMB * 1024 * 1024;
  const defaultCategory = store.categories[0]?.id || 'cat-cs';
  const categoryId = rawFolderId && store.categories.some((c) => c.id === rawFolderId) ? rawFolderId : defaultCategory;

  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const created: DocumentRecord[] = [];
  const rejected: Array<{ name: string; reason: string }> = [];

  for (const file of uploadedFiles) {
    if (file.size > maxBytes) {
      rejected.push({ name: file.originalname, reason: `Exceeds ${store.settings.maxFileSizeMB} MB limit` });
      continue;
    }
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!store.settings.allowedExtensions.includes(ext) || !MIME_MAP[ext]) {
      rejected.push({ name: file.originalname, reason: `File type ${ext || 'unknown'} is not allowed` });
      continue;
    }
    if (!isValidFileSignature(file.buffer, ext)) {
      rejected.push({ name: file.originalname, reason: 'File contents do not match its extension' });
      continue;
    }

    const docId = `doc-${crypto.randomUUID()}`;
    const storedFileName = `${docId}${ext}`;
    const targetPath = resolveUploadPath(storedFileName);
    if (!targetPath) {
      rejected.push({ name: file.originalname, reason: 'Invalid file name' });
      continue;
    }

    await fs.promises.writeFile(targetPath, file.buffer);
    const now = new Date().toISOString();
    const baseTitle = path.basename(file.originalname, ext).replace(/[_-]+/g, ' ').trim() || file.originalname;

    const doc: DocumentRecord = {
      id: docId,
      title: baseTitle.slice(0, 160),
      courseCode: ext.replace('.', '').toUpperCase() || 'DOC',
      subject: store.folders.find((f) => f.id === rawFolderId)?.name || 'General Document',
      categoryId,
      folderId: rawFolderId,
      docKind: inferDocKind(ext),
      isStarred: false,
      isTrashed: false,
      trashedAt: null,
      examType: 'Assignment',
      year: new Date().getFullYear(),
      semester: 'General',
      duration: '—',
      maxMarks: 100,
      description: '',
      fileName: sanitizeDownloadFilename(file.originalname),
      storedFileName,
      mimeType: MIME_MAP[ext],
      fileSize: file.size,
      uploadedBy: req.user!.id,
      uploadedByName: req.user!.displayName,
      visibility,
      shareToken: crypto.randomBytes(12).toString('hex'),
      downloadCount: 0,
      viewCount: 0,
      tags: [],
      createdAt: now,
      updatedAt: now,
    };
    store.documents.unshift(doc);
    created.push(doc);
  }

  if (created.length > 0) {
    await store.saveDocuments();
    await store.logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      role: req.user!.role,
      action: 'FILES_UPLOADED',
      targetType: 'paper',
      targetId: created[0].id,
      details: `Uploaded ${created.length} file(s) to Drive.`,
      ipAddress: req.ip,
    });
  }

  if (created.length === 0) {
    res.status(400).json({ error: rejected[0]?.reason || 'No valid files were uploaded.', rejected });
    return;
  }

  const categoryMap = new Map(store.categories.map((c) => [c.id, c]));
  res.status(201).json({ files: created.map((d) => enrichDoc(d, categoryMap)), rejected });
});

app.delete('/api/papers/:id', requireRoles('admin', 'faculty'), async (req: AuthedRequest, res) => {
  const idx = store.documents.findIndex((d) => d.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  const doc = store.documents[idx];
  if (req.user!.role !== 'admin' && doc.uploadedBy !== req.user!.id) {
    res.status(403).json({ error: 'You can only delete files that you uploaded.' });
    return;
  }

  const permanent = req.query.permanent === '1' || req.query.permanent === 'true';
  if (!permanent && !doc.isTrashed) {
    doc.isTrashed = true;
    doc.trashedAt = new Date().toISOString();
    doc.updatedAt = doc.trashedAt;
    await store.saveDocuments();
    await store.logActivity({
      userId: req.user!.id,
      username: req.user!.username,
      role: req.user!.role,
      action: 'FILE_TRASHED',
      targetType: 'paper',
      targetId: doc.id,
      details: `Moved "${doc.title}" to Trash.`,
      ipAddress: req.ip,
    });
    res.json({ ok: true, trashed: true });
    return;
  }

  store.documents.splice(idx, 1);
  await store.saveDocuments();

  const filePath = resolveUploadPath(doc.storedFileName);
  if (filePath && fs.existsSync(filePath)) {
    await fs.promises.unlink(filePath).catch(() => undefined);
  }

  await store.logActivity({
    userId: req.user!.id,
    username: req.user!.username,
    role: req.user!.role,
    action: 'PAPER_DELETED',
    targetType: 'paper',
    targetId: doc.id,
    details: `Permanently deleted "${doc.title}".`,
    ipAddress: req.ip,
  });

  res.json({ ok: true, deleted: true });
});

// Unified Google Drive listing endpoint
app.get('/api/drive', (req: AuthedRequest, res) => {
  const isAuthed = Boolean(req.user);
  if (!isAuthed && !store.settings.allowPublicBrowse) {
    res.status(401).json({ error: 'Please sign in to browse Drive.' });
    return;
  }

  const view = typeof req.query.view === 'string' ? req.query.view : 'my-drive';
  const rawFolderId = typeof req.query.folderId === 'string' && req.query.folderId.trim() !== '' && req.query.folderId !== 'root'
    ? req.query.folderId.trim()
    : null;
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const fileType = typeof req.query.fileType === 'string' ? req.query.fileType : 'all';
  const sort = typeof req.query.sort === 'string' ? req.query.sort : 'name';

  const canSeeDoc = (d: DocumentRecord) => isAuthed || d.visibility === 'public';
  const categoryMap = new Map(store.categories.map((c) => [c.id, c]));

  let visibleFolders: FolderRecord[] = [];
  let visibleDocs: DocumentRecord[] = [];

  if (view === 'trash') {
    if (!isAuthed) {
      res.json({ folders: [], files: [], breadcrumbs: [{ id: null, name: 'Trash' }], storageUsed: 0, totalFiles: 0, trashedCount: 0, allowedExtensions: ALL_ALLOWED_EXTENSIONS });
      return;
    }
    visibleFolders = store.folders.filter((f) => f.isTrashed);
    visibleDocs = store.documents.filter((d) => Boolean(d.isTrashed) && canSeeDoc(d));
  } else if (view === 'starred') {
    visibleFolders = store.folders.filter((f) => !f.isTrashed && f.isStarred);
    visibleDocs = store.documents.filter((d) => !d.isTrashed && Boolean(d.isStarred) && canSeeDoc(d));
  } else if (view === 'recent') {
    visibleDocs = store.documents
      .filter((d) => !d.isTrashed && canSeeDoc(d))
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 50);
  } else if (view === 'public') {
    visibleDocs = store.documents.filter((d) => !d.isTrashed && d.visibility === 'public');
  } else {
    // 'my-drive'
    if (q) {
      visibleFolders = store.folders.filter((f) => !f.isTrashed && f.name.toLowerCase().includes(q));
      visibleDocs = store.documents.filter((d) => !d.isTrashed && canSeeDoc(d));
    } else {
      visibleFolders = store.folders.filter((f) => !f.isTrashed && (f.parentId || null) === rawFolderId);
      visibleDocs = store.documents.filter((d) => !d.isTrashed && (d.folderId ?? null) === rawFolderId && canSeeDoc(d));
    }
  }

  // Apply search filter to documents
  if (q) {
    visibleDocs = visibleDocs.filter((d) => {
      const hay = `${d.title} ${d.fileName} ${d.courseCode} ${d.subject} ${d.description} ${d.tags.join(' ')} ${d.uploadedByName}`.toLowerCase();
      return hay.includes(q);
    });
    if (view !== 'my-drive') {
      visibleFolders = visibleFolders.filter((f) => f.name.toLowerCase().includes(q));
    }
  }

  // Apply fileType filter
  if (fileType && fileType !== 'all') {
    visibleDocs = visibleDocs.filter((d) => (d.docKind || inferDocKind(d.fileName)) === fileType);
  }

  // Apply sorting
  if (sort === 'size') {
    visibleDocs.sort((a, b) => b.fileSize - a.fileSize);
    visibleFolders.sort((a, b) => a.name.localeCompare(b.name));
  } else if (sort === 'downloads') {
    visibleDocs.sort((a, b) => b.downloadCount - a.downloadCount);
    visibleFolders.sort((a, b) => a.name.localeCompare(b.name));
  } else if (sort === 'modified') {
    visibleDocs.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    visibleFolders.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  } else {
    visibleFolders.sort((a, b) => a.name.localeCompare(b.name));
    visibleDocs.sort((a, b) => a.title.localeCompare(b.title));
  }

  // Hide empty folders from guests so visitors only see relevant public folders
  const folderItemCounts = new Map<string, number>();
  for (const f of store.folders) {
    const childFiles = store.documents.filter((d) => !d.isTrashed && d.folderId === f.id && canSeeDoc(d)).length;
    const childFolders = store.folders.filter((sf) => !sf.isTrashed && sf.parentId === f.id).length;
    folderItemCounts.set(f.id, childFiles + childFolders);
  }

  const enrichedFolders = visibleFolders.map((f) => ({
    ...f,
    itemCount: folderItemCounts.get(f.id) || 0,
  }));

  const breadcrumbs =
    view === 'my-drive'
      ? buildBreadcrumbs(rawFolderId)
      : [{ id: null, name: view === 'recent' ? 'Recent' : view === 'starred' ? 'Starred' : view === 'public' ? 'Public Downloads' : 'Trash' }];

  const activeDocsAll = store.documents.filter((d) => !d.isTrashed && canSeeDoc(d));
  const storageUsed = activeDocsAll.reduce((sum, d) => sum + d.fileSize, 0);
  const trashedCount = isAuthed
    ? store.documents.filter((d) => Boolean(d.isTrashed)).length + store.folders.filter((f) => f.isTrashed).length
    : 0;

  res.json({
    folders: enrichedFolders,
    files: visibleDocs.map((d) => enrichDoc(d, categoryMap)),
    breadcrumbs,
    storageUsed,
    totalFiles: activeDocsAll.length,
    trashedCount,
  });
});

// Folder CRUD
app.post('/api/folders', requireRoles('admin', 'faculty'), async (req: AuthedRequest, res) => {
  const parsed = folderCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid folder name.' });
    return;
  }
  const parentId = parsed.data.parentId && parsed.data.parentId !== 'root' ? parsed.data.parentId : null;
  if (parentId && !store.folders.some((f) => f.id === parentId && !f.isTrashed)) {
    res.status(400).json({ error: 'Parent folder not found.' });
    return;
  }
  const now = new Date().toISOString();
  const folder: FolderRecord = {
    id: `fld-${crypto.randomUUID()}`,
    name: parsed.data.name,
    parentId,
    ownerId: req.user!.id,
    ownerName: req.user!.displayName,
    isStarred: false,
    isTrashed: false,
    trashedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  store.folders.push(folder);
  await store.saveFolders();
  await store.logActivity({
    userId: req.user!.id,
    username: req.user!.username,
    role: req.user!.role,
    action: 'FOLDER_CREATED',
    targetType: 'folder',
    targetId: folder.id,
    details: `Created folder "${folder.name}".`,
    ipAddress: req.ip,
  });
  res.status(201).json({ folder: { ...folder, itemCount: 0 } });
});

app.put('/api/folders/:id', requireRoles('admin', 'faculty'), async (req: AuthedRequest, res) => {
  const folder = store.folders.find((f) => f.id === req.params.id);
  if (!folder) {
    res.status(404).json({ error: 'Folder not found.' });
    return;
  }
  const parsed = folderUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid folder update.' });
    return;
  }
  const d = parsed.data;
  if (d.name) folder.name = d.name;
  if (d.parentId !== undefined) {
    const nextParent = d.parentId && d.parentId !== 'root' ? d.parentId : null;
    if (nextParent) {
      if (!store.folders.some((f) => f.id === nextParent && !f.isTrashed)) {
        res.status(400).json({ error: 'Target parent folder not found.' });
        return;
      }
      if (isDescendantFolder(folder.id, nextParent)) {
        res.status(400).json({ error: 'Cannot move a folder inside itself or its subfolder.' });
        return;
      }
    }
    folder.parentId = nextParent;
  }
  if (d.isStarred !== undefined) folder.isStarred = d.isStarred;
  if (d.isTrashed !== undefined) {
    const now = new Date().toISOString();
    const subtree = collectFolderSubtreeIds(folder.id);
    for (const sf of store.folders) {
      if (subtree.has(sf.id)) {
        sf.isTrashed = d.isTrashed;
        sf.trashedAt = d.isTrashed ? now : null;
        sf.updatedAt = now;
      }
    }
    for (const doc of store.documents) {
      if (doc.folderId && subtree.has(doc.folderId)) {
        doc.isTrashed = d.isTrashed;
        doc.trashedAt = d.isTrashed ? now : null;
        doc.updatedAt = now;
      }
    }
    await store.saveDocuments();
  }
  folder.updatedAt = new Date().toISOString();
  await store.saveFolders();
  res.json({ folder });
});

app.delete('/api/folders/:id', requireRoles('admin', 'faculty'), async (req: AuthedRequest, res) => {
  const folder = store.folders.find((f) => f.id === req.params.id);
  if (!folder) {
    res.status(404).json({ error: 'Folder not found.' });
    return;
  }
  const subtree = collectFolderSubtreeIds(folder.id);
  const toDeleteDocs = store.documents.filter((d) => d.folderId && subtree.has(d.folderId));
  store.documents = store.documents.filter((d) => !(d.folderId && subtree.has(d.folderId)));
  store.folders = store.folders.filter((f) => !subtree.has(f.id));

  await store.saveDocuments();
  await store.saveFolders();

  for (const doc of toDeleteDocs) {
    const filePath = resolveUploadPath(doc.storedFileName);
    if (filePath && fs.existsSync(filePath)) {
      await fs.promises.unlink(filePath).catch(() => undefined);
    }
  }

  await store.logActivity({
    userId: req.user!.id,
    username: req.user!.username,
    role: req.user!.role,
    action: 'FOLDER_DELETED',
    targetType: 'folder',
    targetId: folder.id,
    details: `Permanently deleted folder "${folder.name}" and ${toDeleteDocs.length} file(s).`,
    ipAddress: req.ip,
  });
  res.json({ ok: true });
});

// Empty Trash
app.post('/api/trash/empty', requireRoles('admin', 'faculty'), async (req: AuthedRequest, res) => {
  const trashedDocs = store.documents.filter(
    (d) => d.isTrashed && (req.user!.role === 'admin' || d.uploadedBy === req.user!.id)
  );
  const trashedDocIds = new Set(trashedDocs.map((d) => d.id));
  store.documents = store.documents.filter((d) => !trashedDocIds.has(d.id));

  if (req.user!.role === 'admin') {
    store.folders = store.folders.filter((f) => !f.isTrashed);
  } else {
    store.folders = store.folders.filter((f) => !(f.isTrashed && f.ownerId === req.user!.id));
  }

  await store.saveDocuments();
  await store.saveFolders();

  for (const doc of trashedDocs) {
    const filePath = resolveUploadPath(doc.storedFileName);
    if (filePath && fs.existsSync(filePath)) {
      await fs.promises.unlink(filePath).catch(() => undefined);
    }
  }

  await store.logActivity({
    userId: req.user!.id,
    username: req.user!.username,
    role: req.user!.role,
    action: 'TRASH_EMPTIED',
    targetType: 'paper',
    targetId: null,
    details: `Permanently cleared ${trashedDocs.length} trashed file(s).`,
    ipAddress: req.ip,
  });

  res.json({ ok: true, removedFiles: trashedDocs.length });
});

// Issue short-lived signed URL for restricted paper preview or download
app.post('/api/papers/:id/signed-url', (req: AuthedRequest, res) => {
  const doc = store.documents.find((d) => d.id === req.params.id);
  if (!doc) {
    res.status(404).json({ error: 'Question paper not found.' });
    return;
  }
  const disposition: 'preview' | 'download' = req.body?.disposition === 'download' ? 'download' : 'preview';

  if (!req.user) {
    res.status(401).json({ error: 'Sign in required to generate a device link.' });
    return;
  }

  const rawTtl = Number(req.body?.ttlMinutes);
  const ttlMinutes = Number.isFinite(rawTtl) ? Math.min(60, Math.max(5, Math.round(rawTtl))) : 15;
  const exp = Date.now() + ttlMinutes * 60 * 1000;
  const sig = createSignedFileSignature(doc.id, disposition, exp);
  const url = `/api/papers/${encodeURIComponent(doc.id)}/${disposition}?exp=${exp}&sig=${sig}`;
  res.json({ url, expiresAt: new Date(exp).toISOString() });
});

// Inline PDF / file preview
app.get('/api/papers/:id/preview', async (req: AuthedRequest, res) => {
  const doc = store.documents.find((d) => d.id === req.params.id);
  if (!doc) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }

  const hasValidSig = verifySignedFileSignature(doc.id, 'preview', req.query.exp, req.query.sig);
  const canGuestPreview = doc.visibility === 'public' && store.settings.allowPublicBrowse;
  if (!canGuestPreview && !req.user && !hasValidSig) {
    res.status(401).json({ error: 'Please sign in to preview this file.' });
    return;
  }

  const filePath = resolveUploadPath(doc.storedFileName);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'File asset could not be found on server storage.' });
    return;
  }

  doc.viewCount += 1;
  void store.saveDocuments();

  const safeName = sanitizeDownloadFilename(doc.fileName);
  const ext = path.extname(doc.fileName || '').toLowerCase();
  const allowInline = SAFE_INLINE_EXTENSIONS.has(ext);
  res.setHeader('Content-Type', doc.mimeType);
  res.setHeader('Content-Disposition', `${allowInline ? 'inline' : 'attachment'}; filename="${safeName}"`);
  res.setHeader('Cache-Control', doc.visibility === 'public' ? 'public, max-age=300' : 'private, no-store');
  res.sendFile(filePath);
});

// Direct download (login required unless explicitly enabled as public + guest download)
app.get('/api/papers/:id/download', async (req: AuthedRequest, res) => {
  const doc = store.documents.find((d) => d.id === req.params.id);
  if (!doc) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }

  const hasValidSig = verifySignedFileSignature(doc.id, 'download', req.query.exp, req.query.sig);
  const canGuestDownload =
    doc.visibility === 'public' &&
    store.settings.allowGuestDownload &&
    store.settings.allowPublicBrowse;

  if (!canGuestDownload && !req.user && !hasValidSig) {
    res.status(401).json({ error: 'Please sign in to download this file.' });
    return;
  }

  const filePath = resolveUploadPath(doc.storedFileName);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'File asset could not be found on server storage.' });
    return;
  }

  doc.downloadCount += 1;
  await store.saveDocuments();
  await store.logActivity({
    userId: req.user?.id || null,
    username: req.user?.username || 'signed-link',
    role: req.user?.role || 'guest',
    action: 'FILE_DOWNLOADED',
    targetType: 'paper',
    targetId: doc.id,
    details: `Downloaded "${doc.fileName}".`,
    ipAddress: req.ip,
  });

  if (canGuestDownload) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }

  const safeName = sanitizeDownloadFilename(doc.fileName);
  res.setHeader('Content-Type', doc.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.sendFile(filePath);
});

// Share link route (respects login-only setting)
app.get('/api/share/:shareToken', async (req: AuthedRequest, res) => {
  const doc = store.documents.find((d) => d.shareToken === req.params.shareToken);
  if (!doc) {
    res.status(404).json({ error: 'Shared link is invalid or file was removed.' });
    return;
  }
  const canGuestAccess =
    doc.visibility === 'public' &&
    store.settings.allowGuestDownload &&
    store.settings.allowPublicBrowse;
  if (!canGuestAccess && !req.user) {
    res.status(401).json({ error: 'Please sign in to access or download this file.' });
    return;
  }
  if (req.query.download === '1') {
    const filePath = resolveUploadPath(doc.storedFileName);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'File missing on server.' });
      return;
    }
    doc.downloadCount += 1;
    await store.saveDocuments();
    await store.logActivity({
      userId: req.user?.id || null,
      username: req.user?.username || 'visitor',
      role: req.user?.role || 'guest',
      action: 'FILE_SHARED_DOWNLOAD',
      targetType: 'paper',
      targetId: doc.id,
      details: `Downloaded "${doc.fileName}" via share link.`,
      ipAddress: req.ip,
    });
    if (canGuestAccess) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${sanitizeDownloadFilename(doc.fileName)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(filePath);
    return;
  }

  const cat = store.categories.find((c) => c.id === doc.categoryId);
  res.json({
    paper: { ...doc, categoryName: cat?.name || 'Uncategorized', categoryCode: cat?.code || 'GEN' },
  });
});

// ---------------------------------------------------------------------------
// Admin Routes (Strict Admin Role Enforcement)
// ---------------------------------------------------------------------------
app.get('/api/admin/overview', requireRoles('admin'), (_req, res) => {
  const storage = store.getStorageStats();
  const totalDownloads = store.documents.reduce((acc, d) => acc + d.downloadCount, 0);
  const totalViews = store.documents.reduce((acc, d) => acc + d.viewCount, 0);
  const pendingUsers = store.users.filter((u) => u.status === 'pending').length;

  const byCategory = store.categories.map((c) => ({
    id: c.id,
    name: c.name,
    code: c.code,
    papers: store.documents.filter((d) => d.categoryId === c.id).length,
    downloads: store.documents.filter((d) => d.categoryId === c.id).reduce((s, d) => s + d.downloadCount, 0),
  }));

  res.json({
    stats: {
      totalPapers: store.documents.length,
      publicPapers: store.documents.filter((d) => d.visibility === 'public').length,
      restrictedPapers: store.documents.filter((d) => d.visibility === 'restricted').length,
      totalUsers: store.users.length,
      activeUsers: store.users.filter((u) => u.status === 'active').length,
      pendingUsers,
      totalCategories: store.categories.length,
      totalDownloads,
      totalViews,
    },
    storage,
    byCategory,
    recentActivity: store.activity.slice(0, 12),
  });
});

app.get('/api/admin/users', requireRoles('admin'), (_req, res) => {
  res.json({ users: store.users.map(sanitizeUser) });
});

app.post('/api/admin/users', requireRoles('admin'), async (req: AuthedRequest, res) => {
  const parsed = adminCreateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user data.' });
    return;
  }
  const { username, email, displayName, department, role, status, password } = parsed.data;
  if (store.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
    res.status(409).json({ error: 'Username already exists.' });
    return;
  }
  if (store.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) {
    res.status(409).json({ error: 'Email already exists.' });
    return;
  }
  const newUser: UserRecord = {
    id: `usr-${crypto.randomUUID()}`,
    username,
    email: email.toLowerCase(),
    displayName,
    department: department || 'General',
    role,
    status: status || 'active',
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString(),
    lastLoginAt: null,
  };
  store.users.push(newUser);
  await store.saveUsers();
  await store.logActivity({
    userId: req.user!.id,
    username: req.user!.username,
    role: 'admin',
    action: 'USER_CREATED_BY_ADMIN',
    targetType: 'user',
    targetId: newUser.id,
    details: `Created account "${newUser.username}" with role ${newUser.role}.`,
    ipAddress: req.ip,
  });
  res.status(201).json({ user: sanitizeUser(newUser) });
});

app.put('/api/admin/users/:id', requireRoles('admin'), async (req: AuthedRequest, res) => {
  const target = store.users.find((u) => u.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const parsed = adminUpdateUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user update.' });
    return;
  }
  const d = parsed.data;

  // Prevent locking out the last active admin
  const activeAdmins = store.users.filter((u) => u.role === 'admin' && u.status === 'active');
  const losingAdmin =
    target.role === 'admin' &&
    target.status === 'active' &&
    ((d.role && d.role !== 'admin') || (d.status && d.status !== 'active'));
  if (losingAdmin && activeAdmins.length <= 1) {
    res.status(400).json({ error: 'Cannot demote or suspend the last active administrator.' });
    return;
  }

  if (d.email && d.email.toLowerCase() !== target.email.toLowerCase()) {
    if (store.users.some((u) => u.id !== target.id && u.email.toLowerCase() === d.email!.toLowerCase())) {
      res.status(409).json({ error: 'Email address already in use.' });
      return;
    }
    target.email = d.email.toLowerCase();
  }
  if (d.displayName) target.displayName = d.displayName;
  if (d.department) target.department = d.department;
  if (d.role) target.role = d.role;
  if (d.status) target.status = d.status;
  if (d.newPassword) target.passwordHash = hashPassword(d.newPassword);

  if (d.status && d.status !== 'active') {
    await store.destroyUserSessions(target.id);
  }

  await store.saveUsers();
  await store.logActivity({
    userId: req.user!.id,
    username: req.user!.username,
    role: 'admin',
    action: 'USER_UPDATED_BY_ADMIN',
    targetType: 'user',
    targetId: target.id,
    details: `Updated user "${target.username}" (role: ${target.role}, status: ${target.status}${d.newPassword ? ', password reset' : ''}).`,
    ipAddress: req.ip,
  });

  res.json({ user: sanitizeUser(target) });
});

app.delete('/api/admin/users/:id', requireRoles('admin'), async (req: AuthedRequest, res) => {
  const idx = store.users.findIndex((u) => u.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const target = store.users[idx];
  if (target.id === req.user!.id) {
    res.status(400).json({ error: 'You cannot delete your own active administrator account.' });
    return;
  }
  const activeAdmins = store.users.filter((u) => u.role === 'admin' && u.status === 'active');
  if (target.role === 'admin' && target.status === 'active' && activeAdmins.length <= 1) {
    res.status(400).json({ error: 'Cannot delete the last active administrator.' });
    return;
  }
  store.users.splice(idx, 1);
  await store.destroyUserSessions(target.id);
  await store.saveUsers();
  await store.logActivity({
    userId: req.user!.id,
    username: req.user!.username,
    role: 'admin',
    action: 'USER_DELETED_BY_ADMIN',
    targetType: 'user',
    targetId: target.id,
    details: `Deleted account "${target.username}".`,
    ipAddress: req.ip,
  });
  res.json({ ok: true });
});

app.get('/api/admin/activity', requireRoles('admin'), (req, res) => {
  const typeFilter = typeof req.query.type === 'string' ? req.query.type : 'all';
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const filtered = store.activity.filter((entry) => {
    if (typeFilter !== 'all' && entry.targetType !== typeFilter) return false;
    if (q) {
      const hay = `${entry.username} ${entry.action} ${entry.details}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  res.json({ logs: filtered.slice(0, 250), total: filtered.length });
});

app.get('/api/admin/settings', requireRoles('admin'), (_req, res) => {
  res.json({ settings: store.settings, storage: store.getStorageStats() });
});

app.put('/api/admin/settings', requireRoles('admin'), async (req: AuthedRequest, res) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings update.' });
    return;
  }
  store.settings = { ...store.settings, ...parsed.data };
  await store.saveSettings();
  await store.logActivity({
    userId: req.user!.id,
    username: req.user!.username,
    role: 'admin',
    action: 'SETTINGS_UPDATED',
    targetType: 'settings',
    targetId: null,
    details: 'Updated system configuration settings.',
    ipAddress: req.ip,
  });
  res.json({ settings: store.settings });
});

app.get('/api/admin/backup', requireRoles('admin'), async (req: AuthedRequest, res) => {
  const snapshot = {
    exportedAt: new Date().toISOString(),
    siteName: store.settings.siteName,
    settings: store.settings,
    categories: store.categories,
    documents: store.documents,
    users: store.users.map(sanitizeUser),
    activity: store.activity,
  };
  await store.logActivity({
    userId: req.user!.id,
    username: req.user!.username,
    role: 'admin',
    action: 'BACKUP_EXPORTED',
    targetType: 'system',
    targetId: null,
    details: 'Exported JSON metadata backup.',
    ipAddress: req.ip,
  });
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="papervault-backup-${stamp}.json"`);
  res.send(JSON.stringify(snapshot, null, 2));
});

// Handle multer upload errors cleanly
app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(400).json({ error: 'Uploaded file is too large (maximum server cap is 25 MB).' });
      return;
    }
    res.status(400).json({ error: err.message });
    return;
  }
  next(err);
});

// ---------------------------------------------------------------------------
// Frontend Serving (Vite dev middleware or built dist/)
// ---------------------------------------------------------------------------
async function startServer(): Promise<void> {
  await store.init();
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`PaperVault server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
