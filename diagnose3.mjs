import Database from 'better-sqlite3';
const db = new Database('./data/database.sqlite');

// Fix stuck running task
db.prepare("UPDATE tasks SET status = 'pending' WHERE status = 'running'").run();
console.log('✅ 已修复卡住的 running 任务\n');

// Check pending tasks
console.log('=== 50个Pending任务详情 ===');
const pending = db.prepare(`
  SELECT t.id, s.name, s.submitUrl, s.url, s.status as siteStatus,
    CASE WHEN s.formMapping IS NULL OR s.formMapping = '{}' OR s.formMapping = '' 
      OR json_array_length(json_extract(s.formMapping, '$.fields')) = 0
      THEN 'NO' ELSE 'YES' END as hasMapping,
    s.isPaid, s.hasCaptcha, s.requiresRegistration
  FROM tasks t JOIN sites s ON t.siteId = s.id
  WHERE t.status = 'pending'
  ORDER BY hasMapping DESC, s.name
`).all();

let readyCount = 0;
let noMapCount = 0;
let blockedCount = 0;

pending.forEach(t => {
  const issues = [];
  if (t.hasMapping === 'NO') issues.push('无映射');
  if (t.siteStatus === 'inactive') issues.push('死站');
  if (t.isPaid) issues.push('付费');
  if (t.hasCaptcha) issues.push('验证码');
  
  if (issues.length === 0) {
    readyCount++;
    console.log(`  ✅ ${t.name} | ${t.submitUrl || t.url} | 映射:${t.hasMapping}`);
  } else {
    if (t.hasMapping === 'NO') noMapCount++;
    else blockedCount++;
    console.log(`  ❌ ${t.name} | ${issues.join(', ')}`);
  }
});

console.log(`\n准备就绪: ${readyCount} | 无映射: ${noMapCount} | 被阻塞: ${blockedCount}`);

// Show the "ready" sites that have mapping - these should succeed
console.log('\n=== 就绪站点的映射质量 ===');
const readySites = db.prepare(`
  SELECT DISTINCT s.name, 
    json_array_length(json_extract(s.formMapping, '$.fields')) as fieldCount,
    json_extract(s.formMapping, '$.submitButton') as submitBtn,
    s.submitUrl
  FROM tasks t JOIN sites s ON t.siteId = s.id
  WHERE t.status = 'pending' AND s.status = 'active'
    AND s.formMapping IS NOT NULL AND s.formMapping != '{}'
    AND json_array_length(json_extract(s.formMapping, '$.fields')) > 0
`).all();
readySites.forEach(s => {
  console.log(`  ${s.name} | 字段:${s.fieldCount} | 提交按钮:${s.submitBtn ? '有' : '无'} | ${s.submitUrl}`);
});

db.close();
