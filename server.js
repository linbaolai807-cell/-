import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { initializeDatabase } from './src/db/database.js';
import productsRouter from './src/routes/products.js';
import sitesRouter from './src/routes/sites.js';
import tasksRouter from './src/routes/tasks.js';
import settingsRouter from './src/routes/settings.js';
import reportsRouter from './src/routes/reports.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load config
const CONFIG_PATH = path.join(__dirname, 'config/default.json');
const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));

const app = express();
const PORT = config.server?.port || 3700;

// Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Static files
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'data/uploads')));
app.use('/task-screenshots', express.static(path.join(__dirname, 'data/task-screenshots')));

// Simple auth middleware
const authMiddleware = (req, res, next) => {
  // Skip auth for login page and static files
  if (req.path === '/api/auth/login' || !req.path.startsWith('/api/')) {
    return next();
  }

  const password = config.server?.password;
  if (!password) return next();

  const token = req.headers['x-auth-token'] || req.query.token;
  if (token === password) return next();

  res.status(401).json({ success: false, error: '未授权访问' });
};

app.use(authMiddleware);

// Auth route
app.post('/api/auth/login', (req, res) => {
  const { password } = req.body;
  const correctPassword = config.server?.password || 'admin123';
  if (password === correctPassword) {
    res.json({ success: true, token: correctPassword });
  } else {
    res.status(401).json({ success: false, error: '密码错误' });
  }
});

// API routes
app.use('/api/products', productsRouter);
app.use('/api/sites', sitesRouter);
app.use('/api/tasks', tasksRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/reports', reportsRouter);

// SPA fallback
app.get('{*path}', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found' });
  res.sendFile(path.join(__dirname, 'public/index.html'));
});

// Initialize database and start server
initializeDatabase();

app.listen(PORT, () => {
  console.log(`
╔══════════════════════════════════════════════════╗
║                                                  ║
║     🔗 自动外链提交工具 v1.0                      ║
║                                                  ║
║     仪表盘: http://localhost:${PORT}                ║
║                                                  ║
╚══════════════════════════════════════════════════╝
  `);
});
