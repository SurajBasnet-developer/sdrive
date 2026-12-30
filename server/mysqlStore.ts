import mysql, { type Pool, type RowDataPacket } from 'mysql2/promise';
import type {
  ActivityLogRecord,
  AppSettings,
  CategoryRecord,
  DocumentRecord,
  FolderRecord,
  SessionRecord,
  UserRecord,
} from './types.ts';

let pool: Pool | null = null;

export function isMysqlConfigured(): boolean {
  return Boolean(
    process.env.DB_HOST?.trim() &&
      process.env.DB_NAME?.trim() &&
      process.env.DB_USER?.trim()
  );
}

function getPool(): Pool {
  if (!pool) {
    pool = mysql.createPool({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT) || 3306,
      database: process.env.DB_NAME,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD || '',
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      charset: 'utf8mb4',
    });
  }
  return pool;
}

const CREATE_TABLE_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(80) NOT NULL PRIMARY KEY,
    username VARCHAR(64) NOT NULL UNIQUE,
    email VARCHAR(160) NOT NULL UNIQUE,
    display_name VARCHAR(120) NOT NULL,
    department VARCHAR(120) NOT NULL DEFAULT 'General',
    role ENUM('admin', 'faculty', 'student') NOT NULL DEFAULT 'student',
    status ENUM('active', 'pending', 'suspended') NOT NULL DEFAULT 'active',
    password_hash TEXT NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    last_login_at VARCHAR(40) NULL,
    INDEX idx_users_role (role),
    INDEX idx_users_status (status)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS categories (
    id VARCHAR(80) NOT NULL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    code VARCHAR(24) NOT NULL UNIQUE,
    description VARCHAR(300) NOT NULL DEFAULT '',
    created_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS folders (
    id VARCHAR(80) NOT NULL PRIMARY KEY,
    name VARCHAR(140) NOT NULL,
    parent_id VARCHAR(80) NULL,
    owner_id VARCHAR(80) NOT NULL,
    owner_name VARCHAR(120) NOT NULL,
    is_starred TINYINT(1) NOT NULL DEFAULT 0,
    is_trashed TINYINT(1) NOT NULL DEFAULT 0,
    trashed_at VARCHAR(40) NULL,
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL,
    INDEX idx_folders_parent (parent_id),
    INDEX idx_folders_trashed (is_trashed)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS documents (
    id VARCHAR(80) NOT NULL PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    course_code VARCHAR(32) NOT NULL,
    subject VARCHAR(160) NOT NULL,
    category_id VARCHAR(80) NOT NULL,
    folder_id VARCHAR(80) NULL,
    doc_kind VARCHAR(20) NOT NULL DEFAULT 'pdf',
    is_starred TINYINT(1) NOT NULL DEFAULT 0,
    is_trashed TINYINT(1) NOT NULL DEFAULT 0,
    trashed_at VARCHAR(40) NULL,
    exam_type ENUM('Midterm', 'Final', 'Quiz', 'Practical', 'Supplementary', 'Assignment') NOT NULL DEFAULT 'Final',
    year INT NOT NULL,
    semester VARCHAR(40) NOT NULL,
    duration VARCHAR(40) NOT NULL DEFAULT '3 Hours',
    max_marks INT NOT NULL DEFAULT 100,
    description TEXT NOT NULL,
    file_name VARCHAR(180) NOT NULL,
    stored_file_name VARCHAR(180) NOT NULL,
    mime_type VARCHAR(100) NOT NULL,
    file_size BIGINT NOT NULL DEFAULT 0,
    uploaded_by VARCHAR(80) NOT NULL,
    uploaded_by_name VARCHAR(120) NOT NULL,
    visibility ENUM('public', 'restricted') NOT NULL DEFAULT 'public',
    share_token VARCHAR(64) NOT NULL UNIQUE,
    download_count INT NOT NULL DEFAULT 0,
    view_count INT NOT NULL DEFAULT 0,
    tags_json TEXT NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL,
    INDEX idx_docs_category (category_id),
    INDEX idx_docs_folder (folder_id),
    INDEX idx_docs_trashed (is_trashed),
    INDEX idx_docs_starred (is_starred),
    INDEX idx_docs_year (year),
    INDEX idx_docs_visibility (visibility),
    INDEX idx_docs_exam_type (exam_type)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS settings (
    id TINYINT NOT NULL PRIMARY KEY,
    site_name VARCHAR(80) NOT NULL,
    institution_name VARCHAR(140) NOT NULL,
    allow_self_registration TINYINT(1) NOT NULL DEFAULT 1,
    require_admin_approval TINYINT(1) NOT NULL DEFAULT 0,
    allow_public_browse TINYINT(1) NOT NULL DEFAULT 1,
    allow_guest_download TINYINT(1) NOT NULL DEFAULT 1,
    max_file_size_mb INT NOT NULL DEFAULT 25,
    allowed_extensions_json TEXT NOT NULL,
    default_visibility ENUM('public', 'restricted') NOT NULL DEFAULT 'public'
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS sessions (
    id VARCHAR(80) NOT NULL PRIMARY KEY,
    token_hash VARCHAR(128) NOT NULL UNIQUE,
    user_id VARCHAR(80) NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    expires_at VARCHAR(40) NOT NULL,
    user_agent VARCHAR(240) NOT NULL DEFAULT '',
    device_label VARCHAR(120) NOT NULL DEFAULT 'Unknown Device',
    INDEX idx_sessions_user (user_id),
    INDEX idx_sessions_expires (expires_at),
    CONSTRAINT fk_sessions_user
      FOREIGN KEY (user_id) REFERENCES users (id)
      ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS activity_logs (
    id VARCHAR(80) NOT NULL PRIMARY KEY,
    timestamp VARCHAR(40) NOT NULL,
    user_id VARCHAR(80) NULL,
    username VARCHAR(80) NOT NULL,
    role VARCHAR(24) NOT NULL,
    action VARCHAR(80) NOT NULL,
    target_type VARCHAR(32) NOT NULL,
    target_id VARCHAR(80) NULL,
    details TEXT NOT NULL,
    ip_address VARCHAR(80) NOT NULL DEFAULT 'unknown',
    INDEX idx_activity_timestamp (timestamp),
    INDEX idx_activity_type (target_type)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

export interface HydratedData {
  users: UserRecord[];
  categories: CategoryRecord[];
  folders: FolderRecord[];
  documents: DocumentRecord[];
  settings: Partial<AppSettings> | null;
  sessions: SessionRecord[];
  activity: ActivityLogRecord[];
}

function safeParseJsonArray(raw: unknown, fallback: string[] = []): string[] {
  if (typeof raw !== 'string') return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : fallback;
  } catch {
    return fallback;
  }
}

async function ensureColumn(db: Pool, table: string, column: string, definition: string): Promise<void> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  if (rows.length === 0) {
    await db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export async function ensureMysqlSchema(): Promise<void> {
  const db = getPool();
  for (const ddl of CREATE_TABLE_STATEMENTS) {
    await db.execute(ddl);
  }
  // Safe upgrades for databases created before Drive folders/trash/star support
  await ensureColumn(db, 'documents', 'folder_id', 'VARCHAR(80) NULL');
  await ensureColumn(db, 'documents', 'doc_kind', "VARCHAR(20) NOT NULL DEFAULT 'pdf'");
  await ensureColumn(db, 'documents', 'is_starred', 'TINYINT(1) NOT NULL DEFAULT 0');
  await ensureColumn(db, 'documents', 'is_trashed', 'TINYINT(1) NOT NULL DEFAULT 0');
  await ensureColumn(db, 'documents', 'trashed_at', 'VARCHAR(40) NULL');
}

export async function loadAllFromMysql(): Promise<HydratedData> {
  const db = getPool();

  const [userRows] = await db.execute<RowDataPacket[]>(
    'SELECT id, username, email, display_name, department, role, status, password_hash, created_at, last_login_at FROM users'
  );
  const users: UserRecord[] = userRows.map((r) => ({
    id: String(r.id),
    username: String(r.username),
    email: String(r.email),
    displayName: String(r.display_name),
    department: String(r.department),
    role: r.role as UserRecord['role'],
    status: r.status as UserRecord['status'],
    passwordHash: String(r.password_hash),
    createdAt: String(r.created_at),
    lastLoginAt: r.last_login_at ? String(r.last_login_at) : null,
  }));

  const [catRows] = await db.execute<RowDataPacket[]>(
    'SELECT id, name, code, description, created_at FROM categories ORDER BY name ASC'
  );
  const categories: CategoryRecord[] = catRows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    code: String(r.code),
    description: String(r.description || ''),
    createdAt: String(r.created_at),
  }));

  const [folderRows] = await db.execute<RowDataPacket[]>(
    'SELECT id, name, parent_id, owner_id, owner_name, is_starred, is_trashed, trashed_at, created_at, updated_at FROM folders ORDER BY name ASC'
  );
  const folders: FolderRecord[] = folderRows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    parentId: r.parent_id ? String(r.parent_id) : null,
    ownerId: String(r.owner_id),
    ownerName: String(r.owner_name),
    isStarred: Boolean(r.is_starred),
    isTrashed: Boolean(r.is_trashed),
    trashedAt: r.trashed_at ? String(r.trashed_at) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));

  const [docRows] = await db.execute<RowDataPacket[]>(
    `SELECT id, title, course_code, subject, category_id, folder_id, doc_kind, is_starred, is_trashed, trashed_at,
            exam_type, year, semester, duration, max_marks,
            description, file_name, stored_file_name, mime_type, file_size, uploaded_by, uploaded_by_name,
            visibility, share_token, download_count, view_count, tags_json, created_at, updated_at
     FROM documents ORDER BY created_at DESC`
  );
  const documents: DocumentRecord[] = docRows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    courseCode: String(r.course_code),
    subject: String(r.subject),
    categoryId: String(r.category_id),
    folderId: r.folder_id ? String(r.folder_id) : null,
    docKind: (r.doc_kind || 'pdf') as DocumentRecord['docKind'],
    isStarred: Boolean(r.is_starred),
    isTrashed: Boolean(r.is_trashed),
    trashedAt: r.trashed_at ? String(r.trashed_at) : null,
    examType: r.exam_type as DocumentRecord['examType'],
    year: Number(r.year),
    semester: String(r.semester),
    duration: String(r.duration),
    maxMarks: Number(r.max_marks),
    description: String(r.description || ''),
    fileName: String(r.file_name),
    storedFileName: String(r.stored_file_name),
    mimeType: String(r.mime_type),
    fileSize: Number(r.file_size),
    uploadedBy: String(r.uploaded_by),
    uploadedByName: String(r.uploaded_by_name),
    visibility: r.visibility as DocumentRecord['visibility'],
    shareToken: String(r.share_token),
    downloadCount: Number(r.download_count),
    viewCount: Number(r.view_count),
    tags: safeParseJsonArray(r.tags_json, []),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));

  const [settingsRows] = await db.execute<RowDataPacket[]>(
    `SELECT site_name, institution_name, allow_self_registration, require_admin_approval,
            allow_public_browse, allow_guest_download, max_file_size_mb, allowed_extensions_json, default_visibility
     FROM settings WHERE id = 1 LIMIT 1`
  );
  const settings: Partial<AppSettings> | null = settingsRows[0]
    ? {
        siteName: String(settingsRows[0].site_name),
        institutionName: String(settingsRows[0].institution_name),
        allowSelfRegistration: Boolean(settingsRows[0].allow_self_registration),
        requireAdminApproval: Boolean(settingsRows[0].require_admin_approval),
        allowPublicBrowse: Boolean(settingsRows[0].allow_public_browse),
        allowGuestDownload: Boolean(settingsRows[0].allow_guest_download),
        maxFileSizeMB: Number(settingsRows[0].max_file_size_mb),
        allowedExtensions: safeParseJsonArray(settingsRows[0].allowed_extensions_json, ['.pdf']),
        defaultVisibility: settingsRows[0].default_visibility as AppSettings['defaultVisibility'],
      }
    : null;

  const [sessionRows] = await db.execute<RowDataPacket[]>(
    'SELECT id, token_hash, user_id, created_at, expires_at, user_agent, device_label FROM sessions'
  );
  const sessions: SessionRecord[] = sessionRows.map((r) => ({
    id: String(r.id),
    tokenHash: String(r.token_hash),
    userId: String(r.user_id),
    createdAt: String(r.created_at),
    expiresAt: String(r.expires_at),
    userAgent: String(r.user_agent || ''),
    deviceLabel: String(r.device_label || 'Unknown Device'),
  }));

  const [logRows] = await db.execute<RowDataPacket[]>(
    `SELECT id, timestamp, user_id, username, role, action, target_type, target_id, details, ip_address
     FROM activity_logs ORDER BY timestamp DESC LIMIT 1000`
  );
  const activity: ActivityLogRecord[] = logRows.map((r) => ({
    id: String(r.id),
    timestamp: String(r.timestamp),
    userId: r.user_id ? String(r.user_id) : null,
    username: String(r.username),
    role: r.role as ActivityLogRecord['role'],
    action: String(r.action),
    targetType: r.target_type as ActivityLogRecord['targetType'],
    targetId: r.target_id ? String(r.target_id) : null,
    details: String(r.details),
    ipAddress: String(r.ip_address || 'unknown'),
  }));

  return { users, categories, folders, documents, settings, sessions, activity };
}

export async function syncUsersToMysql(users: UserRecord[]): Promise<void> {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    for (const u of users) {
      await conn.execute(
        `INSERT INTO users (id, username, email, display_name, department, role, status, password_hash, created_at, last_login_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           username = VALUES(username), email = VALUES(email), display_name = VALUES(display_name),
           department = VALUES(department), role = VALUES(role), status = VALUES(status),
           password_hash = VALUES(password_hash), last_login_at = VALUES(last_login_at)`,
        [u.id, u.username, u.email, u.displayName, u.department, u.role, u.status, u.passwordHash, u.createdAt, u.lastLoginAt]
      );
    }
    if (users.length === 0) {
      await conn.execute('DELETE FROM users');
    } else {
      const placeholders = users.map(() => '?').join(',');
      await conn.execute(`DELETE FROM users WHERE id NOT IN (${placeholders})`, users.map((u) => u.id));
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function syncCategoriesToMysql(categories: CategoryRecord[]): Promise<void> {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    for (const c of categories) {
      await conn.execute(
        `INSERT INTO categories (id, name, code, description, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE name = VALUES(name), code = VALUES(code), description = VALUES(description)`,
        [c.id, c.name, c.code, c.description, c.createdAt]
      );
    }
    if (categories.length === 0) {
      await conn.execute('DELETE FROM categories');
    } else {
      const placeholders = categories.map(() => '?').join(',');
      await conn.execute(`DELETE FROM categories WHERE id NOT IN (${placeholders})`, categories.map((c) => c.id));
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function syncFoldersToMysql(folders: FolderRecord[]): Promise<void> {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    for (const f of folders) {
      await conn.execute(
        `INSERT INTO folders (id, name, parent_id, owner_id, owner_name, is_starred, is_trashed, trashed_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           name = VALUES(name), parent_id = VALUES(parent_id),
           is_starred = VALUES(is_starred), is_trashed = VALUES(is_trashed),
           trashed_at = VALUES(trashed_at), updated_at = VALUES(updated_at)`,
        [f.id, f.name, f.parentId, f.ownerId, f.ownerName, f.isStarred ? 1 : 0, f.isTrashed ? 1 : 0, f.trashedAt, f.createdAt, f.updatedAt]
      );
    }
    if (folders.length === 0) {
      await conn.execute('DELETE FROM folders');
    } else {
      const placeholders = folders.map(() => '?').join(',');
      await conn.execute(`DELETE FROM folders WHERE id NOT IN (${placeholders})`, folders.map((f) => f.id));
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function syncDocumentsToMysql(documents: DocumentRecord[]): Promise<void> {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    for (const d of documents) {
      await conn.execute(
        `INSERT INTO documents (
           id, title, course_code, subject, category_id, folder_id, doc_kind, is_starred, is_trashed, trashed_at,
           exam_type, year, semester, duration, max_marks,
           description, file_name, stored_file_name, mime_type, file_size, uploaded_by, uploaded_by_name,
           visibility, share_token, download_count, view_count, tags_json, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           title = VALUES(title), course_code = VALUES(course_code), subject = VALUES(subject),
           category_id = VALUES(category_id), folder_id = VALUES(folder_id), doc_kind = VALUES(doc_kind),
           is_starred = VALUES(is_starred), is_trashed = VALUES(is_trashed), trashed_at = VALUES(trashed_at),
           exam_type = VALUES(exam_type), year = VALUES(year), semester = VALUES(semester),
           duration = VALUES(duration), max_marks = VALUES(max_marks), description = VALUES(description),
           visibility = VALUES(visibility), download_count = VALUES(download_count), view_count = VALUES(view_count),
           tags_json = VALUES(tags_json), updated_at = VALUES(updated_at)`,
        [
          d.id, d.title, d.courseCode, d.subject, d.categoryId, d.folderId ?? null, d.docKind || 'pdf',
          d.isStarred ? 1 : 0, d.isTrashed ? 1 : 0, d.trashedAt ?? null,
          d.examType, d.year, d.semester, d.duration, d.maxMarks, d.description, d.fileName,
          d.storedFileName, d.mimeType, d.fileSize, d.uploadedBy, d.uploadedByName, d.visibility,
          d.shareToken, d.downloadCount, d.viewCount, JSON.stringify(d.tags || []), d.createdAt, d.updatedAt,
        ]
      );
    }
    if (documents.length === 0) {
      await conn.execute('DELETE FROM documents');
    } else {
      const placeholders = documents.map(() => '?').join(',');
      await conn.execute(`DELETE FROM documents WHERE id NOT IN (${placeholders})`, documents.map((d) => d.id));
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function saveSettingsToMysql(settings: AppSettings): Promise<void> {
  await getPool().execute(
    `INSERT INTO settings (
       id, site_name, institution_name, allow_self_registration, require_admin_approval,
       allow_public_browse, allow_guest_download, max_file_size_mb, allowed_extensions_json, default_visibility
     ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       site_name = VALUES(site_name), institution_name = VALUES(institution_name),
       allow_self_registration = VALUES(allow_self_registration), require_admin_approval = VALUES(require_admin_approval),
       allow_public_browse = VALUES(allow_public_browse), allow_guest_download = VALUES(allow_guest_download),
       max_file_size_mb = VALUES(max_file_size_mb), allowed_extensions_json = VALUES(allowed_extensions_json),
       default_visibility = VALUES(default_visibility)`,
    [
      settings.siteName, settings.institutionName,
      settings.allowSelfRegistration ? 1 : 0, settings.requireAdminApproval ? 1 : 0,
      settings.allowPublicBrowse ? 1 : 0, settings.allowGuestDownload ? 1 : 0,
      settings.maxFileSizeMB, JSON.stringify(settings.allowedExtensions), settings.defaultVisibility,
    ]
  );
}

export async function syncSessionsToMysql(sessions: SessionRecord[]): Promise<void> {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    for (const s of sessions) {
      await conn.execute(
        `INSERT INTO sessions (id, token_hash, user_id, created_at, expires_at, user_agent, device_label)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE expires_at = VALUES(expires_at), device_label = VALUES(device_label)`,
        [s.id || s.tokenHash.slice(0, 32), s.tokenHash, s.userId, s.createdAt, s.expiresAt, s.userAgent, s.deviceLabel || 'Unknown Device']
      );
    }
    if (sessions.length === 0) {
      await conn.execute('DELETE FROM sessions');
    } else {
      const placeholders = sessions.map(() => '?').join(',');
      await conn.execute(`DELETE FROM sessions WHERE token_hash NOT IN (${placeholders})`, sessions.map((s) => s.tokenHash));
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function syncActivityToMysql(activity: ActivityLogRecord[]): Promise<void> {
  const latest = activity.slice(0, 1000);
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    for (const a of latest.slice(0, 50)) {
      await conn.execute(
        `INSERT IGNORE INTO activity_logs (id, timestamp, user_id, username, role, action, target_type, target_id, details, ip_address)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [a.id, a.timestamp, a.userId, a.username, a.role, a.action, a.targetType, a.targetId, a.details, a.ipAddress]
      );
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
