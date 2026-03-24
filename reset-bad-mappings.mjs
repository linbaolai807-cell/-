/**
 * 重置低质量映射 & 准备重新扫描
 * 
 * 清除只有1个字段（通常只有contactEmail）的映射，
 * 让下次执行时重新用改进后的AI扫描
 */
import Database from 'better-sqlite3';
const db = new Database('./data/database.sqlite');

// 1. 找出低质量映射（1-2字段且缺少name/url/shortDesc/longDesc）
const lowQuality = db.prepare(`
  SELECT id, name, submitUrl, url, formMapping
  FROM sites 
  WHERE formMapping IS NOT NULL AND formMapping != '{}'
    AND json_array_length(json_extract(formMapping, '$.fields')) > 0
    AND status = 'active'
`).all();

let resetCount = 0;
let goodCount = 0;

for (const site of lowQuality) {
  try {
    const fm = JSON.parse(site.formMapping);
    const mapTos = (fm.fields || []).map(f => f.mapTo);
    const hasCore = mapTos.includes('name') || mapTos.includes('url') 
      || mapTos.includes('shortDesc') || mapTos.includes('longDesc');
    
    if (!hasCore || fm.fields.length < 2) {
      // Low quality - reset
      db.prepare("UPDATE sites SET formMapping = '{}' WHERE id = ?").run(site.id);
      console.log(`🔄 重置: ${site.name} (字段: ${mapTos.join(', ')})`);
      resetCount++;
    } else {
      goodCount++;
    }
  } catch {
    resetCount++;
    db.prepare("UPDATE sites SET formMapping = '{}' WHERE id = ?").run(site.id);
  }
}

// 2. 重置所有失败的任务为pending，让它们重试
const resetTasks = db.prepare(`
  UPDATE tasks SET status = 'pending', attempts = 0, retryAfter = NULL, errorType = '', errorMessage = ''
  WHERE status IN ('failed', 'skipped') 
    AND siteId IN (SELECT id FROM sites WHERE status = 'active')
`).run();

// 3. 跳过死站的任务
const skipDead = db.prepare(`
  UPDATE tasks SET status = 'skipped', errorType = 'site_dead', errorMessage = '站点不可用'
  WHERE status = 'pending'
    AND siteId IN (SELECT id FROM sites WHERE status = 'inactive')
`).run();

console.log(`\n=== 完成 ===`);
console.log(`重置映射: ${resetCount} 个 (保留 ${goodCount} 个高质量映射)`);
console.log(`重置任务: ${resetTasks.changes} 个 → pending`);
console.log(`跳过死站: ${skipDead.changes} 个 → skipped`);

// 4. 最终统计
const stats = db.prepare(`
  SELECT status, COUNT(*) as cnt FROM tasks GROUP BY status
`).all();
console.log('\n当前任务状态:');
stats.forEach(s => console.log(`  ${s.status}: ${s.cnt}`));

db.close();
