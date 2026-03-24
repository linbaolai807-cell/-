import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_PATH = path.join(__dirname, '../../data/database.sqlite');

// Ensure data directory exists
const dataDir = path.dirname(DB_PATH);
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

let db;

export function getDb() {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
  }
  return db;
}

export function initializeDatabase() {
  const db = getDb();

  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      shortDesc TEXT NOT NULL DEFAULT '',
      longDesc TEXT NOT NULL DEFAULT '',
      descVariants TEXT DEFAULT '[]',
      category TEXT NOT NULL DEFAULT '',
      tags TEXT DEFAULT '[]',
      productType TEXT NOT NULL DEFAULT 'other',
      pricingModel TEXT NOT NULL DEFAULT 'free',
      logoPath TEXT DEFAULT '',
      screenshotPaths TEXT DEFAULT '[]',
      socialLinks TEXT DEFAULT '{}',
      contactEmail TEXT DEFAULT '',
      createdAt TEXT NOT NULL DEFAULT (datetime('now')),
      updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sites (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      submitUrl TEXT NOT NULL DEFAULT '',
      siteType TEXT NOT NULL DEFAULT 'general',
      isPaid INTEGER NOT NULL DEFAULT 0,
      paidInfo TEXT DEFAULT '',
      requiresRegistration INTEGER NOT NULL DEFAULT 1,
      supportsGoogleOAuth INTEGER NOT NULL DEFAULT 0,
      requiresEmailVerify INTEGER NOT NULL DEFAULT 0,
      hasCaptcha INTEGER NOT NULL DEFAULT 0,
      formMapping TEXT DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'active',
      lastCheckedAt TEXT,
      notes TEXT DEFAULT '',
      dr INTEGER DEFAULT 0,
      monthlyVisits INTEGER DEFAULT 0,
      successRate REAL DEFAULT 0,
      totalSubmissions INTEGER DEFAULT 0,
      successCount INTEGER DEFAULT 0,
      avgSubmitTime REAL DEFAULT 0,
      createdAt TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      siteId TEXT NOT NULL,
      username TEXT NOT NULL DEFAULT '',
      password TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      loginMethod TEXT NOT NULL DEFAULT 'credentials',
      cookies TEXT DEFAULT '',
      isLoggedIn INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (siteId) REFERENCES sites(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      productId TEXT NOT NULL,
      siteId TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      errorType TEXT DEFAULT '',
      errorMessage TEXT DEFAULT '',
      screenshotPath TEXT DEFAULT '',
      submittedUrl TEXT DEFAULT '',
      descVariantIndex INTEGER DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      maxRetries INTEGER NOT NULL DEFAULT 2,
      retryAfter TEXT,
      duration REAL DEFAULT 0,
      startedAt TEXT,
      completedAt TEXT,
      createdAt TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (productId) REFERENCES products(id) ON DELETE CASCADE,
      FOREIGN KEY (siteId) REFERENCES sites(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL,
      model TEXT NOT NULL DEFAULT '',
      promptTokens INTEGER NOT NULL DEFAULT 0,
      completionTokens INTEGER NOT NULL DEFAULT 0,
      totalTokens INTEGER NOT NULL DEFAULT 0,
      estimatedCost REAL NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_task_product_site 
      ON tasks(productId, siteId);

    CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
    CREATE INDEX IF NOT EXISTS idx_tasks_completed ON tasks(completedAt);
    CREATE INDEX IF NOT EXISTS idx_tasks_site ON tasks(siteId);
    CREATE INDEX IF NOT EXISTS idx_accounts_site ON accounts(siteId);
    CREATE INDEX IF NOT EXISTS idx_sites_status ON sites(status);
    CREATE INDEX IF NOT EXISTS idx_ai_usage_date ON ai_usage(createdAt);
  `);

  // Migrations: add new columns to existing tables (safe - ignores if already exists)
  const migrations = [
    'ALTER TABLE sites ADD COLUMN dr INTEGER DEFAULT 0',
    'ALTER TABLE sites ADD COLUMN monthlyVisits INTEGER DEFAULT 0',
    'ALTER TABLE sites ADD COLUMN successRate REAL DEFAULT 0',
    'ALTER TABLE sites ADD COLUMN totalSubmissions INTEGER DEFAULT 0',
    'ALTER TABLE sites ADD COLUMN successCount INTEGER DEFAULT 0',
    'ALTER TABLE sites ADD COLUMN avgSubmitTime REAL DEFAULT 0',
    'ALTER TABLE tasks ADD COLUMN maxRetries INTEGER NOT NULL DEFAULT 2',
    'ALTER TABLE tasks ADD COLUMN retryAfter TEXT',
    'ALTER TABLE tasks ADD COLUMN duration REAL DEFAULT 0',
  ];
  for (const sql of migrations) {
    try { db.exec(sql); } catch (e) { /* column already exists */ }
  }

  console.log('✅ 数据库初始化完成');
}
