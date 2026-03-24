// Quick reset: set all failed tasks back to pending (only for active sites)
import Database from 'better-sqlite3';
const db = new Database('./data/database.sqlite');

const res = db.prepare(`
  UPDATE tasks SET status = 'pending', attempts = 0, retryAfter = NULL, errorType = '', errorMessage = ''
  WHERE status IN ('failed', 'skipped') 
    AND siteId IN (SELECT id FROM sites WHERE status = 'active')
`).run();

console.log(`重置 ${res.changes} 个任务为 pending`);

// Show what will be processed first
const first10 = db.prepare(`
  SELECT t.id, s.name as siteName,
    CASE 
      WHEN s.formMapping IS NOT NULL AND s.formMapping != '{}' 
           AND json_array_length(json_extract(s.formMapping, '$.fields')) >= 2 THEN 'YES'
      ELSE 'NO'
    END as hasGoodMapping,
    s.hasCaptcha, s.requiresRegistration
  FROM tasks t
  JOIN sites s ON t.siteId = s.id
  WHERE t.status = 'pending' AND s.status = 'active' AND s.isPaid = 0
  ORDER BY 
    hasGoodMapping DESC,
    s.hasCaptcha ASC,
    s.requiresRegistration ASC,
    s.successRate DESC
  LIMIT 15
`).all();

console.log('\n前15个将执行的任务:');
first10.forEach((t, i) => console.log(`  ${i+1}. ${t.siteName} | 映射:${t.hasGoodMapping} | 验证码:${t.hasCaptcha} | 需注册:${t.requiresRegistration}`));

db.close();
