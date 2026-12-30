-- PaperVault MySQL / MariaDB Schema
-- Compatible with cPanel phpMyAdmin (MySQL 5.7+, MySQL 8.0+, MariaDB 10.3+).
-- Note: PaperVault also creates these tables automatically on first startup
-- when DB_HOST, DB_NAME, DB_USER, and DB_PASSWORD are configured in .env.

CREATE TABLE IF NOT EXISTS users (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS categories (
  id VARCHAR(80) NOT NULL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  code VARCHAR(24) NOT NULL UNIQUE,
  description VARCHAR(300) NOT NULL DEFAULT '',
  created_at VARCHAR(40) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS folders (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS documents (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS settings (
  id TINYINT NOT NULL PRIMARY KEY,
  site_name VARCHAR(80) NOT NULL,
  institution_name VARCHAR(140) NOT NULL,
  allow_self_registration TINYINT(1) NOT NULL DEFAULT 1,
  require_admin_approval TINYINT(1) NOT NULL DEFAULT 0,
  allow_public_browse TINYINT(1) NOT NULL DEFAULT 1,
  allow_guest_download TINYINT(1) NOT NULL DEFAULT 1,
  max_file_size_mb INT NOT NULL DEFAULT 20,
  allowed_extensions_json TEXT NOT NULL,
  default_visibility ENUM('public', 'restricted') NOT NULL DEFAULT 'public'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS activity_logs (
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
