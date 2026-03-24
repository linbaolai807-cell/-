import { Router } from 'express';
import { getDb } from '../db/database.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIG_PATH = path.join(__dirname, '../../config/default.json');

const router = Router();

function readConfig() {
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
}

function writeConfig(config) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf-8');
}

// GET /api/settings - Get all settings
router.get('/', (req, res) => {
  try {
    const config = readConfig();
    // Hide sensitive fields
    const safe = { ...config };
    if (safe.ai?.apiKey) safe.ai.apiKey = safe.ai.apiKey.slice(0, 8) + '***';
    if (safe.email?.appPassword) safe.email.appPassword = '***';
    if (safe.server?.password) safe.server.password = '***';
    if (safe.captcha?.apiKey) safe.captcha.apiKey = safe.captcha.apiKey.slice(0, 8) + '***';
    res.json({ success: true, data: safe });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/settings - Update settings
router.put('/', (req, res) => {
  try {
    const config = readConfig();
    const updates = req.body;

    // Deep merge
    for (const [section, values] of Object.entries(updates)) {
      if (typeof values === 'object' && !Array.isArray(values)) {
        if (!config[section]) config[section] = {};
        for (const [key, val] of Object.entries(values)) {
          // Don't overwrite with masked values
          if (val === '***' || (typeof val === 'string' && val.endsWith('***'))) continue;
          config[section][key] = val;
        }
      } else {
        config[section] = values;
      }
    }

    writeConfig(config);
    res.json({ success: true, message: '设置已保存' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/settings/ai-usage - Get AI API usage stats
router.get('/ai-usage', (req, res) => {
  try {
    const db = getDb();
    const today = new Date().toISOString().slice(0, 10);

    const totalUsage = db.prepare(`
      SELECT 
        SUM(totalTokens) as totalTokens,
        SUM(estimatedCost) as totalCost,
        COUNT(*) as totalCalls
      FROM ai_usage
    `).get();

    const todayUsage = db.prepare(`
      SELECT 
        SUM(totalTokens) as totalTokens,
        SUM(estimatedCost) as totalCost,
        COUNT(*) as totalCalls
      FROM ai_usage WHERE date(createdAt) = ?
    `).get(today);

    const recentUsage = db.prepare(`
      SELECT * FROM ai_usage ORDER BY createdAt DESC LIMIT 20
    `).all();

    res.json({
      success: true,
      data: {
        total: totalUsage,
        today: todayUsage,
        recent: recentUsage
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/settings/captcha-balance - Check CAPTCHA service balance
router.get('/captcha-balance', async (req, res) => {
  try {
    const config = readConfig();
    const { CaptchaSolver } = await import('../services/captchaSolver.js');
    const solver = new CaptchaSolver(config.captcha || {});
    
    if (!solver.enabled) {
      return res.json({ success: true, data: { balance: null, message: '验证码服务未启用' } });
    }

    const balance = await solver.getBalance();
    res.json({ success: true, data: { balance, provider: config.captcha.provider } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
