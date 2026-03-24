/**
 * 重置假成功任务
 * 将所有之前标记为 "success" 的任务重置为 "pending"，以便用新的智能检测逻辑重新执行
 */
import Database from 'better-sqlite3';
const db = new Database('data/database.sqlite');

// 查看当前成功任务
const successTasks = db.prepare(`
  SELECT t.id, t.submittedUrl, s.name as siteName 
  FROM tasks t JOIN sites s ON t.siteId = s.id 
  WHERE t.status = 'success'
`).all();

console.log(`\n📊 当前有 ${successTasks.length} 个标记为"成功"的任务：\n`);
successTasks.forEach((t, i) => {
  console.log(`  ${i + 1}. ${t.siteName} → ${t.submittedUrl || '无URL'}`);
});

// 重置所有成功任务为 pending
const result = db.prepare(`
  UPDATE tasks 
  SET status = 'pending', 
      errorType = '', 
      errorMessage = '', 
      submittedUrl = '',
      completedAt = NULL,
      attempts = 0
  WHERE status = 'success'
`).run();

console.log(`\n✅ 已将 ${result.changes} 个假成功任务重置为 pending`);
console.log('   下次执行时将使用新的智能成功检测逻辑\n');

// 同时重置 uncertain 状态的任务（如果有的话）
const uncertainResult = db.prepare(`
  UPDATE tasks 
  SET status = 'pending', 
      errorType = '', 
      errorMessage = '', 
      submittedUrl = '',
      completedAt = NULL,
      attempts = 0
  WHERE errorType = 'uncertain'
`).run();

if (uncertainResult.changes > 0) {
  console.log(`   额外重置了 ${uncertainResult.changes} 个不确定状态的任务\n`);
}

// 显示重置后的任务统计
const stats = db.prepare(`
  SELECT status, COUNT(*) as count 
  FROM tasks 
  GROUP BY status
`).all();

console.log('📈 重置后任务统计：');
stats.forEach(s => console.log(`   ${s.status}: ${s.count}`));

db.close();
