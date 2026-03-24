import { Router } from 'express';
import { getDb } from '../db/database.js';
import { v4 as uuidv4 } from 'uuid';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { scanSiteForm } from '../services/formDetector.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIG_PATH = path.join(__dirname, '../../config/default.json');

const router = Router();

// GET /api/sites - List all sites
router.get('/', (req, res) => {
  try {
    const db = getDb();
    const { type, status, isPaid } = req.query;
    let sql = 'SELECT * FROM sites WHERE 1=1';
    const params = [];

    if (type) { sql += ' AND siteType = ?'; params.push(type); }
    if (status) { sql += ' AND status = ?'; params.push(status); }
    if (isPaid !== undefined) { sql += ' AND isPaid = ?'; params.push(isPaid === 'true' ? 1 : 0); }

    sql += ' ORDER BY createdAt DESC';
    const sites = db.prepare(sql).all(...params);
    const parsed = sites.map(s => ({
      ...s,
      formMapping: JSON.parse(s.formMapping || '{}'),
      isPaid: !!s.isPaid,
      requiresRegistration: !!s.requiresRegistration,
      supportsGoogleOAuth: !!s.supportsGoogleOAuth,
      requiresEmailVerify: !!s.requiresEmailVerify,
      hasCaptcha: !!s.hasCaptcha
    }));
    res.json({ success: true, data: parsed });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/sites/:id
router.get('/:id', (req, res) => {
  try {
    const db = getDb();
    const site = db.prepare('SELECT * FROM sites WHERE id = ?').get(req.params.id);
    if (!site) return res.status(404).json({ success: false, error: '站点不存在' });
    res.json({
      success: true,
      data: {
        ...site,
        formMapping: JSON.parse(site.formMapping || '{}'),
        isPaid: !!site.isPaid,
        requiresRegistration: !!site.requiresRegistration,
        supportsGoogleOAuth: !!site.supportsGoogleOAuth,
        requiresEmailVerify: !!site.requiresEmailVerify,
        hasCaptcha: !!site.hasCaptcha
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/sites - Create a site
router.post('/', (req, res) => {
  try {
    const db = getDb();
    const id = uuidv4();
    const {
      name, url, submitUrl, siteType, isPaid, paidInfo,
      requiresRegistration, supportsGoogleOAuth, requiresEmailVerify,
      hasCaptcha, formMapping, status, notes, dr, monthlyVisits
    } = req.body;

    // Check duplicate URL
    const existing = db.prepare('SELECT id FROM sites WHERE url = ?').get(url);
    if (existing) {
      return res.status(409).json({ success: false, error: '该站点已存在' });
    }

    db.prepare(`
      INSERT INTO sites (id, name, url, submitUrl, siteType, isPaid, paidInfo,
        requiresRegistration, supportsGoogleOAuth, requiresEmailVerify,
        hasCaptcha, formMapping, status, notes, dr, monthlyVisits)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, name || '', url, submitUrl || '',
      siteType || 'general', isPaid ? 1 : 0, paidInfo || '',
      requiresRegistration !== false ? 1 : 0,
      supportsGoogleOAuth ? 1 : 0,
      requiresEmailVerify ? 1 : 0,
      hasCaptcha ? 1 : 0,
      typeof formMapping === 'string' ? formMapping : JSON.stringify(formMapping || {}),
      status || 'active', notes || '',
      parseInt(dr) || 0, parseInt(monthlyVisits) || 0
    );

    const site = db.prepare('SELECT * FROM sites WHERE id = ?').get(id);
    res.json({ success: true, data: { ...site, formMapping: JSON.parse(site.formMapping), isPaid: !!site.isPaid } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/sites/:id
router.put('/:id', (req, res) => {
  try {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM sites WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ success: false, error: '站点不存在' });

    const {
      name, url, submitUrl, siteType, isPaid, paidInfo,
      requiresRegistration, supportsGoogleOAuth, requiresEmailVerify,
      hasCaptcha, formMapping, status, notes, dr, monthlyVisits
    } = req.body;

    db.prepare(`
      UPDATE sites SET 
        name = ?, url = ?, submitUrl = ?, siteType = ?, isPaid = ?, paidInfo = ?,
        requiresRegistration = ?, supportsGoogleOAuth = ?, requiresEmailVerify = ?,
        hasCaptcha = ?, formMapping = ?, status = ?, notes = ?, dr = ?, monthlyVisits = ?
      WHERE id = ?
    `).run(
      name !== undefined ? name : existing.name,
      url || existing.url,
      submitUrl !== undefined ? submitUrl : existing.submitUrl,
      siteType || existing.siteType,
      isPaid !== undefined ? (isPaid ? 1 : 0) : existing.isPaid,
      paidInfo !== undefined ? paidInfo : existing.paidInfo,
      requiresRegistration !== undefined ? (requiresRegistration ? 1 : 0) : existing.requiresRegistration,
      supportsGoogleOAuth !== undefined ? (supportsGoogleOAuth ? 1 : 0) : existing.supportsGoogleOAuth,
      requiresEmailVerify !== undefined ? (requiresEmailVerify ? 1 : 0) : existing.requiresEmailVerify,
      hasCaptcha !== undefined ? (hasCaptcha ? 1 : 0) : existing.hasCaptcha,
      formMapping ? (typeof formMapping === 'string' ? formMapping : JSON.stringify(formMapping)) : existing.formMapping,
      status || existing.status,
      notes !== undefined ? notes : existing.notes,
      dr !== undefined ? (parseInt(dr) || 0) : (existing.dr || 0),
      monthlyVisits !== undefined ? (parseInt(monthlyVisits) || 0) : (existing.monthlyVisits || 0),
      req.params.id
    );

    const site = db.prepare('SELECT * FROM sites WHERE id = ?').get(req.params.id);
    res.json({ success: true, data: { ...site, formMapping: JSON.parse(site.formMapping), isPaid: !!site.isPaid } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/sites/:id/scan-form - AI 自动扫描站点表单
router.post('/:id/scan-form', async (req, res) => {
  try {
    const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
    console.log(`🔍 开始扫描站点表单: ${req.params.id}`);
    const result = await scanSiteForm(req.params.id, config);
    res.json({ success: true, data: result });
  } catch (err) {
    console.error(`❌ 表单扫描失败: ${err.message}`);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/sites/batch-scan - 批量扫描多个站点表单
router.post('/batch-scan', async (req, res) => {
  try {
    const { siteIds } = req.body;
    if (!siteIds?.length) {
      return res.status(400).json({ success: false, error: '请提供站点 ID 列表' });
    }

    const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
    const results = [];

    for (const siteId of siteIds) {
      try {
        console.log(`🔍 扫描: ${siteId}`);
        const result = await scanSiteForm(siteId, config);
        results.push({ siteId, success: true, fieldsCount: result.mapping?.fields?.length || 0 });
        // 扫描间隔，避免过快
        await new Promise(r => setTimeout(r, 5000));
      } catch (err) {
        results.push({ siteId, success: false, error: err.message });
      }
    }

    res.json({
      success: true,
      data: {
        total: siteIds.length,
        scanned: results.filter(r => r.success).length,
        failed: results.filter(r => !r.success).length,
        details: results
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/sites/:id
router.delete('/:id', (req, res) => {
  try {
    const db = getDb();
    db.prepare('DELETE FROM sites WHERE id = ?').run(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
