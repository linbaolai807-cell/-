import { Router } from 'express';
import { getDb } from '../db/database.js';

const router = Router();

// GET /api/reports/overview - Dashboard overview data
router.get('/overview', (req, res) => {
  try {
    const db = getDb();
    const today = new Date().toISOString().slice(0, 10);

    const totalProducts = db.prepare('SELECT COUNT(*) as count FROM products').get();
    const totalSites = db.prepare('SELECT COUNT(*) as count FROM sites').get();
    const activeSites = db.prepare("SELECT COUNT(*) as count FROM sites WHERE status = 'active'").get();
    const paidSites = db.prepare('SELECT COUNT(*) as count FROM sites WHERE isPaid = 1').get();

    const totalTasks = db.prepare('SELECT COUNT(*) as count FROM tasks').get();
    const tasksByStatus = db.prepare('SELECT status, COUNT(*) as count FROM tasks GROUP BY status').all();
    const todayTasks = db.prepare("SELECT status, COUNT(*) as count FROM tasks WHERE date(completedAt) = ? OR (status = 'pending' AND date(createdAt) = ?) GROUP BY status").all(today, today);

    // Recent activity
    const recentTasks = db.prepare(`
      SELECT t.*, p.name as productName, s.name as siteName
      FROM tasks t
      LEFT JOIN products p ON t.productId = p.id
      LEFT JOIN sites s ON t.siteId = s.id
      ORDER BY t.completedAt DESC, t.createdAt DESC
      LIMIT 10
    `).all();

    // Success rate
    const successCount = db.prepare("SELECT COUNT(*) as count FROM tasks WHERE status = 'success'").get();
    const totalProcessed = db.prepare("SELECT COUNT(*) as count FROM tasks WHERE status IN ('success', 'failed', 'skipped')").get();
    const successRate = totalProcessed.count > 0 ? (successCount.count / totalProcessed.count * 100).toFixed(1) : 0;

    // Daily submission trend (last 7 days)
    const dailyTrend = db.prepare(`
      SELECT date(completedAt) as date, 
             COUNT(*) as total,
             SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success,
             SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed,
             SUM(CASE WHEN status = 'skipped' THEN 1 ELSE 0 END) as skipped
      FROM tasks 
      WHERE completedAt IS NOT NULL AND date(completedAt) >= date('now', '-7 days')
      GROUP BY date(completedAt)
      ORDER BY date ASC
    `).all();

    // Error type breakdown
    const errorBreakdown = db.prepare(`
      SELECT errorType, COUNT(*) as count FROM tasks 
      WHERE errorType != '' AND errorType IS NOT NULL
      GROUP BY errorType ORDER BY count DESC
    `).all();

    const statusMap = {};
    tasksByStatus.forEach(s => statusMap[s.status] = s.count);
    const todayMap = {};
    todayTasks.forEach(s => todayMap[s.status] = s.count);

    res.json({
      success: true,
      data: {
        products: totalProducts.count,
        sites: { total: totalSites.count, active: activeSites.count, paid: paidSites.count },
        tasks: {
          total: totalTasks.count,
          byStatus: statusMap,
          today: todayMap,
          successRate: parseFloat(successRate)
        },
        recentTasks,
        dailyTrend,
        errorBreakdown
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/reports/backlinks - All successful submission URLs
router.get('/backlinks', (req, res) => {
  try {
    const db = getDb();
    const backlinks = db.prepare(`
      SELECT t.submittedUrl, t.completedAt, p.name as productName, p.url as productUrl, s.name as siteName, s.url as siteUrl
      FROM tasks t
      JOIN products p ON t.productId = p.id
      JOIN sites s ON t.siteId = s.id
      WHERE t.status = 'success' AND t.submittedUrl != ''
      ORDER BY t.completedAt DESC
    `).all();
    res.json({ success: true, data: backlinks });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/reports/product-stats - Per-product submission stats
router.get('/product-stats', (req, res) => {
  try {
    const db = getDb();
    const stats = db.prepare(`
      SELECT p.id, p.name, p.url,
        COUNT(t.id) as totalTasks,
        SUM(CASE WHEN t.status = 'success' THEN 1 ELSE 0 END) as successCount,
        SUM(CASE WHEN t.status = 'failed' THEN 1 ELSE 0 END) as failedCount,
        SUM(CASE WHEN t.status = 'skipped' THEN 1 ELSE 0 END) as skippedCount,
        SUM(CASE WHEN t.status = 'pending' THEN 1 ELSE 0 END) as pendingCount
      FROM products p
      LEFT JOIN tasks t ON t.productId = p.id
      GROUP BY p.id
      ORDER BY successCount DESC
    `).all();
    res.json({ success: true, data: stats });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/reports/site-stats - Per-site success rates
router.get('/site-stats', (req, res) => {
  try {
    const db = getDb();
    const stats = db.prepare(`
      SELECT s.id, s.name, s.url, s.dr, s.monthlyVisits, s.status,
        s.successRate, s.totalSubmissions, s.successCount, s.avgSubmitTime,
        COUNT(CASE WHEN t.status = 'failed' THEN 1 END) as failedCount,
        COUNT(CASE WHEN t.status = 'skipped' THEN 1 END) as skippedCount,
        COUNT(CASE WHEN t.status = 'pending' THEN 1 END) as pendingCount,
        GROUP_CONCAT(DISTINCT t.errorType) as errorTypes
      FROM sites s
      LEFT JOIN tasks t ON t.siteId = s.id
      WHERE s.status = 'active'
      GROUP BY s.id
      ORDER BY s.successRate DESC, s.dr DESC
    `).all();
    res.json({ success: true, data: stats });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/reports/ai-spend - AI API spending
router.get('/ai-spend', (req, res) => {
  try {
    const db = getDb();
    const daily = db.prepare(`
      SELECT date(createdAt) as date,
        COUNT(*) as calls,
        SUM(totalTokens) as tokens,
        SUM(estimatedCost) as cost
      FROM ai_usage
      WHERE createdAt >= datetime('now', '-30 days')
      GROUP BY date(createdAt)
      ORDER BY date ASC
    `).all();

    const total = db.prepare(`
      SELECT COUNT(*) as calls, SUM(totalTokens) as tokens, SUM(estimatedCost) as cost
      FROM ai_usage
    `).get();

    res.json({ success: true, data: { daily, total } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
