CREATE TABLE IF NOT EXISTS users (
 id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 email VARCHAR(254) NOT NULL UNIQUE,
 google_sub VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin UNIQUE,
 is_admin TINYINT NOT NULL DEFAULT 0,
 enabled TINYINT NOT NULL DEFAULT 1,
 invite_expires BIGINT NOT NULL,
 CHECK(is_admin IN (0,1)), CHECK(enabled IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS workspaces (
 id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 name VARCHAR(120) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS memberships (
 workspace_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 user_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 PRIMARY KEY(workspace_id,user_id),
 FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS sessions (
 token_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 user_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 expires BIGINT NOT NULL, INDEX sessions_expiry(expires),
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS oauth_attempts (
 state_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 browser_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 verifier VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 nonce VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 purpose ENUM('login','analytics','search','ads','drive','tiktok','youtube') NOT NULL,
 session_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
 workspace_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
 expires BIGINT NOT NULL, INDEX oauth_expiry(expires),
 FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS tiktok_connections (
 workspace_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 credential MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 lease_until BIGINT NOT NULL DEFAULT 0,
 FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS tiktok_snapshots (
 workspace_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 day CHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 counters MEDIUMTEXT NOT NULL,
 PRIMARY KEY(workspace_id,day),
 FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS analytics_connections (
 workspace_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 property_id VARCHAR(15) CHARACTER SET ascii COLLATE ascii_bin,
 refresh_cipher TEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 google_email VARCHAR(254) NOT NULL,
 status ENUM('connected','reauthorize') NOT NULL DEFAULT 'connected',
 updated_at BIGINT NOT NULL,
 FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS audit_events (
 id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 actor_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 workspace_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
 action VARCHAR(64) NOT NULL, created_at BIGINT NOT NULL,
 FOREIGN KEY(actor_id) REFERENCES users(id),
 FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS rate_limits (
 bucket VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 count INT NOT NULL, expires BIGINT NOT NULL, INDEX rate_expiry(expires)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS search_connections (
 workspace_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 site_url VARCHAR(512), refresh_cipher TEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 google_email VARCHAR(254) NOT NULL, status ENUM('connected','reauthorize') NOT NULL DEFAULT 'connected', updated_at BIGINT NOT NULL,
 FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ads_connections (
 workspace_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 customer_id VARCHAR(10), refresh_cipher TEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 google_email VARCHAR(254) NOT NULL, status ENUM('connected','reauthorize') NOT NULL DEFAULT 'connected', updated_at BIGINT NOT NULL,
 FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS keyword_ranking_months (
 workspace_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 month CHAR(7) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 snapshot MEDIUMTEXT NOT NULL,
 PRIMARY KEY(workspace_id,month),
 FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS drive_connections (
 workspace_id VARCHAR(36) PRIMARY KEY,
 refresh_cipher TEXT NOT NULL,
 google_email VARCHAR(254) NOT NULL,
 status VARCHAR(24) NOT NULL DEFAULT 'connected',
 folder_id VARCHAR(128), client_prefix VARCHAR(120),
 next_check BIGINT NOT NULL DEFAULT 0, lease_id VARCHAR(36), lease_until BIGINT NOT NULL DEFAULT 0,
 last_check BIGINT, last_error VARCHAR(64), last_imported INT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS drive_report_files (
 workspace_id VARCHAR(36) NOT NULL, file_id VARCHAR(128) NOT NULL, modified_time VARCHAR(64) NOT NULL,
 PRIMARY KEY(workspace_id,file_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS youtube_connections (
 workspace_id VARCHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 channel_id VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 refresh_cipher MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 FOREIGN KEY(workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
) ENGINE=InnoDB;
