import { Router } from 'express';
import { getDb } from '../db/database.js';
import { v4 as uuidv4 } from 'uuid';
import { getTaskScheduler } from '../services/taskScheduler.js';

const router = Router();

// GET /api/tasks - List tasks with filters
router.get('/', (req, res) => {
  try {
    const db = getDb();
    const { status, productId, siteId, limit = 100, offset = 0 } = req.query;
    let sql = `
      SELECT t.*, p.name as productName, p.url as productUrl, s.name as siteName, s.url as siteUrl
      FROM tasks t
      LEFT JOIN products p ON t.productId = p.id
      LEFT JOIN sites s ON t.siteId = s.id
      WHERE 1=1
    `;
    const params = [];

    if (status) { sql += ' AND t.status = ?'; params.push(status); }
    if (productId) { sql += ' AND t.productId = ?'; params.push(productId); }
    if (siteId) { sql += ' AND t.siteId = ?'; params.push(siteId); }

    sql += ' ORDER BY t.createdAt DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));

    const tasks = db.prepare(sql).all(...params);
    const total = db.prepare(`
      SELECT COUNT(*) as count FROM tasks t WHERE 1=1
      ${status ? 'AND t.status = ?' : ''}
      ${productId ? 'AND t.productId = ?' : ''}
      ${siteId ? 'AND t.siteId = ?' : ''}
    `).get(...params.slice(0, -2));

    res.json({ success: true, data: tasks, total: total.count });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/tasks/stats - Get task statistics
router.get('/stats', (req, res) => {
  try {
    const db = getDb();
    const today = new Date().toISOString().slice(0, 10);

    const total = db.prepare('SELECT COUNT(*) as count FROM tasks').get();
    const byStatus = db.prepare(`
      SELECT status, COUNT(*) as count FROM tasks GROUP BY status
    `).all();
    const todayStats = db.prepare(`
      SELECT status, COUNT(*) as count FROM tasks 
      WHERE date(createdAt) = ? GROUP BY status
    `).all(today);
    const todayTotal = db.prepare(`
      SELECT COUNT(*) as count FROM tasks WHERE date(createdAt) = ?
    `).get(today);

    const statusMap = {};
    byStatus.forEach(s => statusMap[s.status] = s.count);
    const todayMap = {};
    todayStats.forEach(s => todayMap[s.status] = s.count);

    res.json({
      success: true,
      data: {
        total: total.count,
        byStatus: statusMap,
        today: {
          total: todayTotal.count,
          byStatus: todayMap
        }
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/tasks/create-batch - Create batch submission tasks
router.post('/create-batch', (req, res) => {
  try {
    const db = getDb();
    const { productId, siteIds } = req.body;

    if (!productId || !siteIds?.length) {
      return res.status(400).json({ success: false, error: '请选择产品和目标站点' });
    }

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
    if (!product) return res.status(404).json({ success: false, error: '产品不存在' });

    const created = [];
    const skipped = [];
    const insertStmt = db.prepare(`
      INSERT OR IGNORE INTO tasks (id, productId, siteId, status) VALUES (?, ?, ?, 'pending')
    `);

    for (const siteId of siteIds) {
      const site = db.prepare('SELECT * FROM sites WHERE id = ?').get(siteId);
      if (!site) continue;
      if (site.isPaid) { skipped.push({ siteId, reason: '付费站' }); continue; }

      const existing = db.prepare(
        'SELECT id, status FROM tasks WHERE productId = ? AND siteId = ?'
      ).get(productId, siteId);

      if (existing && existing.status === 'success') {
        skipped.push({ siteId, reason: '已提交成功' });
        continue;
      }

      // If previously failed, update to pending for retry
      if (existing) {
        db.prepare('UPDATE tasks SET status = ?, attempts = 0, errorType = ?, errorMessage = ? WHERE id = ?')
          .run('pending', '', '', existing.id);
        created.push(existing.id);
      } else {
        const id = uuidv4();
        insertStmt.run(id, productId, siteId);
        created.push(id);
      }
    }

    res.json({
      success: true,
      data: { created: created.length, skipped: skipped.length, skippedDetails: skipped }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/tasks/start - Start executing pending tasks
router.post('/start', (req, res) => {
  try {
    const scheduler = getTaskScheduler();
    if (scheduler.isRunning) {
      return res.json({ success: false, error: '任务已在运行中' });
    }
    scheduler.start();
    res.json({ success: true, message: '任务已开始执行' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/tasks/stop - Stop task execution
router.post('/stop', (req, res) => {
  try {
    const scheduler = getTaskScheduler();
    scheduler.stop();
    res.json({ success: true, message: '任务已停止' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/tasks/running - Get running status
router.get('/running', (req, res) => {
  try {
    const scheduler = getTaskScheduler();
    res.json({
      success: true,
      data: {
        isRunning: scheduler.isRunning,
        currentTask: scheduler.currentTaskId,
        currentTaskInfo: scheduler.currentTaskInfo,
        progress: scheduler.progress,
        startTime: scheduler.startTime,
        elapsed: scheduler.startTime ? Math.round((Date.now() - scheduler.startTime) / 1000) : 0
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/tasks/retry-all - Retry all failed/skipped tasks
router.post('/retry-all', (req, res) => {
  try {
    const db = getDb();
    const result = db.prepare(`
      UPDATE tasks SET status = 'pending', attempts = 0, retryAfter = NULL, errorType = '', errorMessage = ''
      WHERE status IN ('failed', 'skipped') 
        AND siteId IN (SELECT id FROM sites WHERE status = 'active')
    `).run();
    res.json({ success: true, data: { updated: result.changes } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/tasks/logs - Get execution logs
router.get('/logs', (req, res) => {
  try {
    const scheduler = getTaskScheduler();
    res.json({
      success: true,
      data: scheduler.logs || []
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/tasks/:id/retry - Retry a failed task
router.post('/:id/retry', (req, res) => {
  try {
    const db = getDb();
    db.prepare(`
      UPDATE tasks SET status = 'pending', attempts = 0, errorType = '', errorMessage = ''
      WHERE id = ? AND status IN ('failed', 'skipped')
    `).run(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/tasks/retry-all - Retry all failed/skipped tasks
router.post('/retry-all', (req, res) => {
  try {
    const db = getDb();
    const { errorType } = req.body;
    let sql = "UPDATE tasks SET status = 'pending', attempts = 0, errorType = '', errorMessage = '' WHERE status IN ('failed', 'skipped')";
    const params = [];
    if (errorType) { sql += ' AND errorType = ?'; params.push(errorType); }

    const result = db.prepare(sql).run(...params);
    res.json({ success: true, data: { updated: result.changes } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/tasks/:id
router.delete('/:id', (req, res) => {
  try {
    const db = getDb();
    db.prepare('DELETE FROM tasks WHERE id = ?').run(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/tasks/purge/completed - Purge old completed tasks
router.delete('/purge/completed', (req, res) => {
  try {
    const db = getDb();
    const { days = 30 } = req.query;
    const result = db.prepare(`
      DELETE FROM tasks WHERE status IN ('success', 'failed', 'skipped')
      AND completedAt < datetime('now', '-' || ? || ' days')
    `).run(parseInt(days));
    res.json({ success: true, data: { deleted: result.changes } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/tasks/error-summary - Error type summary with counts
router.get('/error-summary', (req, res) => {
  try {
    const db = getDb();
    const summary = db.prepare(`
      SELECT errorType, COUNT(*) as count,
        GROUP_CONCAT(DISTINCT s.name) as siteNames
      FROM tasks t
      LEFT JOIN sites s ON t.siteId = s.id
      WHERE t.status IN ('failed', 'skipped') AND t.errorType != ''
      GROUP BY t.errorType
      ORDER BY count DESC
    `).all();
    res.json({ success: true, data: summary });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
