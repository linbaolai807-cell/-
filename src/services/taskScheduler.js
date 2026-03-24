import { getDb } from '../db/database.js';
import { AutomationEngine } from './automation.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIG_PATH = path.join(__dirname, '../../config/default.json');

let instance = null;

export class TaskScheduler {
  constructor() {
    this.isRunning = false;
    this.currentTaskId = null;
    this.currentTaskInfo = null;
    this.progress = { total: 0, completed: 0, failed: 0, skipped: 0 };
    this.engine = null;
    this.shouldStop = false;
    this.todayCount = 0;
    this.hourCount = 0;
    this.hourStart = Date.now();
    this.startTime = null;
    this.logs = []; // Recent execution logs
    this.maxLogs = 200;
  }

  getConfig() {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
  }

  addLog(level, message) {
    const entry = { time: new Date().toISOString(), level, message };
    this.logs.push(entry);
    if (this.logs.length > this.maxLogs) this.logs.shift();
    const icons = { info: 'ℹ', success: '✅', warning: '⚠', error: '❌' };
    console.log(`  ${icons[level] || '·'} ${message}`);
  }

  async start() {
    if (this.isRunning) return;

    this.isRunning = true;
    this.shouldStop = false;
    this.startTime = Date.now();
    this.logs = [];
    const config = this.getConfig();

    console.log('\n🚀 任务调度器启动');
    console.log(`  模式: ${config.browser?.headless ? '无头' : '有头'}`);
    console.log(`  代理: ${config.proxy?.enabled ? config.proxy.host + ':' + config.proxy.port : '关闭'}`);
    console.log(`  验证码: ${config.captcha?.enabled ? config.captcha.provider + ' ✅' : '关闭'}`);
    console.log(`  间隔: ${config.submission?.minInterval}-${config.submission?.maxInterval}秒`);
    this.addLog('info', `任务调度器启动 (验证码: ${config.captcha?.enabled ? config.captcha.provider : '关闭'})`);

    try {
      // Auto-cleanup stuck running tasks from previous sessions
      const db = getDb();
      const stuckTasks = db.prepare(
        "UPDATE tasks SET status = 'pending', attempts = CASE WHEN attempts > 0 THEN attempts - 1 ELSE 0 END WHERE status = 'running'"
      ).run();
      if (stuckTasks.changes > 0) {
        this.addLog('warning', `已重置 ${stuckTasks.changes} 个卡住的任务`);
      }

      this.engine = new AutomationEngine(config);
      await this.engine.launch();
      this.addLog('success', '浏览器已启动');

      await this.processTasks(config);
    } catch (err) {
      this.addLog('error', `调度器错误: ${err.message}`);
      console.error('❌ 调度器错误:', err.message);
    } finally {
      if (this.engine) await this.engine.close();
      this.isRunning = false;
      this.currentTaskId = null;
      this.currentTaskInfo = null;
      this.addLog('info', '任务调度器已停止');
      console.log('\n⏹ 任务调度器已停止');
    }
  }

  stop() {
    this.shouldStop = true;
    this.addLog('warning', '用户请求停止...');
    console.log('⏸ 正在停止任务调度器...');
  }

  async processTasks(config) {
    const db = getDb();
    const maxPerDay = config.submission?.maxPerDay || 100;
    const maxPerHour = config.submission?.maxPerHour || 30;

    // Count today's completed tasks
    const today = new Date().toISOString().slice(0, 10);
    const todayDone = db.prepare(
      "SELECT COUNT(*) as count FROM tasks WHERE date(completedAt) = ? AND status = 'success'"
    ).get(today);
    this.todayCount = todayDone?.count || 0;

    // Get pending tasks - 智能排序：优先选择已有映射、成功率高的站点
    const captchaEnabled = config.captcha?.enabled;
    const pendingTasks = db.prepare(`
      SELECT t.*, p.name as productName, s.name as siteName,
             s.successRate as siteSuccessRate, s.dr as siteDR,
             s.submitUrl as siteSubmitUrl,
             CASE 
               WHEN s.formMapping IS NOT NULL AND s.formMapping != '{}' 
                    AND json_array_length(json_extract(s.formMapping, '$.fields')) >= 2 THEN 1
               ELSE 0
             END as hasGoodMapping,
             s.requiresRegistration, s.hasCaptcha
      FROM tasks t
      JOIN products p ON t.productId = p.id
      JOIN sites s ON t.siteId = s.id
      WHERE t.status = 'pending' AND s.status = 'active' AND s.isPaid = 0
        AND (t.retryAfter IS NULL OR t.retryAfter <= datetime('now'))
      ORDER BY 
        hasGoodMapping DESC,
        ${captchaEnabled ? '' : 's.hasCaptcha ASC,'}
        s.requiresRegistration ASC,
        s.successRate DESC,
        s.dr DESC,
        t.attempts ASC,
        t.createdAt ASC
    `).all();

    if (pendingTasks.length === 0) {
      this.addLog('info', '没有待处理的任务');
      console.log('📭 没有待处理的任务');
      return;
    }

    this.progress = {
      total: pendingTasks.length,
      completed: 0,
      failed: 0,
      skipped: 0
    };

    this.addLog('info', `共 ${pendingTasks.length} 个待处理任务`);
    console.log(`📋 共 ${pendingTasks.length} 个待处理任务\n`);

    for (const task of pendingTasks) {
      if (this.shouldStop) {
        this.addLog('warning', '用户中止任务');
        console.log('🛑 用户中止任务');
        break;
      }

      // Check daily limit
      if (this.todayCount >= maxPerDay) {
        this.addLog('info', `已达到每日上限 (${maxPerDay})`);
        console.log(`📊 已达到每日上限 (${maxPerDay})，明天继续`);
        break;
      }

      // Check hourly limit
      const now = Date.now();
      if (now - this.hourStart > 3600000) {
        this.hourStart = now;
        this.hourCount = 0;
      }
      if (this.hourCount >= maxPerHour) {
        const waitMs = 3600000 - (now - this.hourStart);
        this.addLog('warning', `已达到每小时上限 (${maxPerHour}), 等待 ${Math.ceil(waitMs / 60000)} 分钟`);
        console.log(`⏰ 已达到每小时上限 (${maxPerHour}), 等待 ${Math.ceil(waitMs / 60000)} 分钟...`);
        await new Promise(r => setTimeout(r, waitMs));
        this.hourStart = Date.now();
        this.hourCount = 0;
      }

      // Execute task
      this.currentTaskId = task.id;
      this.currentTaskInfo = { productName: task.productName, siteName: task.siteName };
      const taskIndex = this.progress.completed + this.progress.failed + this.progress.skipped + 1;
      this.addLog('info', `[${taskIndex}/${this.progress.total}] ${task.productName} → ${task.siteName}`);
      console.log(`\n▶ [${taskIndex}/${this.progress.total}] ${task.productName} → ${task.siteName}`);

      // Update task status to running
      const taskStartTime = Date.now();
      db.prepare("UPDATE tasks SET status = 'running', startedAt = datetime('now'), attempts = attempts + 1 WHERE id = ?")
        .run(task.id);

      // Get full product and site data
      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(task.productId);
      const site = db.prepare('SELECT * FROM sites WHERE id = ?').get(task.siteId);

      if (!product || !site) {
        db.prepare("UPDATE tasks SET status = 'failed', errorType = 'missing_data', errorMessage = '产品或站点数据缺失' WHERE id = ?")
          .run(task.id);
        this.progress.failed++;
        this.addLog('error', '产品或站点数据缺失');
        continue;
      }

      try {
        const result = await this.engine.executeTask(task, product, site);
        const duration = (Date.now() - taskStartTime) / 1000;

        if (result.success) {
          db.prepare(`
            UPDATE tasks SET status = 'success', completedAt = datetime('now'),
            screenshotPath = ?, submittedUrl = ?, duration = ? WHERE id = ?
          `).run(result.screenshotPath, result.submittedUrl, duration, task.id);
          this.progress.completed++;
          this.todayCount++;
          this.hourCount++;
          this.addLog('success', `提交成功 (${duration.toFixed(1)}s)`);
          console.log(`  ✅ 提交成功 (${duration.toFixed(1)}s)`);

          // Update site success stats
          this.updateSiteStats(db, task.siteId, true, duration);
        } else if (result.errorType) {
          const isRetriable = ['submit_failed', 'unknown', 'uncertain', 'exception'].includes(result.errorType);
          const currentAttempts = (task.attempts || 0) + 1;
          const maxRetries = task.maxRetries || 2;

          if (isRetriable && currentAttempts < maxRetries) {
            // Schedule retry with exponential backoff
            const backoffMinutes = Math.pow(2, currentAttempts) * 5; // 10min, 20min, 40min...
            const retryAfter = new Date(Date.now() + backoffMinutes * 60000).toISOString();
            db.prepare(`
              UPDATE tasks SET status = 'pending', errorType = ?, errorMessage = ?,
              screenshotPath = ?, retryAfter = ?, duration = ? WHERE id = ?
            `).run(result.errorType, result.errorMessage, result.screenshotPath, retryAfter, duration, task.id);
            this.addLog('warning', `将在 ${backoffMinutes} 分钟后重试: ${result.errorMessage}`);
            console.log(`  🔄 将在 ${backoffMinutes} 分钟后重试: ${result.errorMessage}`);
          } else {
            const status = ['captcha', 'email_verify', 'phone_required', 'paid_site'].includes(result.errorType)
              ? 'skipped' : 'failed';
            db.prepare(`
              UPDATE tasks SET status = ?, errorType = ?, errorMessage = ?,
              screenshotPath = ?, completedAt = datetime('now'), duration = ? WHERE id = ?
            `).run(status, result.errorType, result.errorMessage, result.screenshotPath, duration, task.id);

            if (status === 'skipped') {
              this.progress.skipped++;
              this.addLog('warning', `跳过: ${result.errorMessage}`);
              console.log(`  ⏭ 跳过: ${result.errorMessage}`);
            } else {
              this.progress.failed++;
              this.addLog('error', `失败: ${result.errorMessage}`);
              console.log(`  ❌ 失败: ${result.errorMessage}`);
            }

            // Update site stats
            this.updateSiteStats(db, task.siteId, false, duration);
          }
        }
      } catch (err) {
        const duration = (Date.now() - taskStartTime) / 1000;
        db.prepare(`
          UPDATE tasks SET status = 'failed', errorType = 'exception', errorMessage = ?,
          completedAt = datetime('now'), duration = ? WHERE id = ?
        `).run(err.message, duration, task.id);
        this.progress.failed++;
        this.addLog('error', `异常: ${err.message}`);
        console.log(`  ❌ 异常: ${err.message}`);
        this.updateSiteStats(db, task.siteId, false, duration);
      }

      // Random delay between tasks
      if (!this.shouldStop) {
        const minDelay = (config.submission?.minInterval || 30) * 1000;
        const maxDelay = (config.submission?.maxInterval || 120) * 1000;
        const delay = Math.floor(Math.random() * (maxDelay - minDelay + 1)) + minDelay;
        this.addLog('info', `等待 ${Math.round(delay / 1000)}秒...`);
        console.log(`  ⏳ 等待 ${Math.round(delay / 1000)}秒...`);
        await new Promise(r => setTimeout(r, delay));
      }
    }

    const elapsed = this.startTime ? Math.round((Date.now() - this.startTime) / 1000) : 0;
    const summary = `任务完成: 成功 ${this.progress.completed} | 失败 ${this.progress.failed} | 跳过 ${this.progress.skipped} | 耗时 ${Math.floor(elapsed / 60)}分${elapsed % 60}秒`;
    this.addLog('info', summary);
    console.log(`\n📊 ${summary}`);
  }

  /**
   * 更新站点成功率统计
   */
  updateSiteStats(db, siteId, success, duration) {
    try {
      const site = db.prepare('SELECT totalSubmissions, successCount, avgSubmitTime FROM sites WHERE id = ?').get(siteId);
      if (!site) return;

      const newTotal = (site.totalSubmissions || 0) + 1;
      const newSuccess = (site.successCount || 0) + (success ? 1 : 0);
      const newRate = newTotal > 0 ? (newSuccess / newTotal * 100) : 0;
      // Running average for submit time
      const oldAvg = site.avgSubmitTime || 0;
      const newAvg = oldAvg > 0 ? (oldAvg * 0.7 + duration * 0.3) : duration;

      db.prepare(`
        UPDATE sites SET totalSubmissions = ?, successCount = ?, successRate = ?, avgSubmitTime = ?
        WHERE id = ?
      `).run(newTotal, newSuccess, Math.round(newRate * 10) / 10, Math.round(newAvg * 10) / 10, siteId);
    } catch (e) {
      // Silent
    }
  }
}

export function getTaskScheduler() {
  if (!instance) {
    instance = new TaskScheduler();
  }
  return instance;
}
