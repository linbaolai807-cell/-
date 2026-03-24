import Database from 'better-sqlite3';
const db = new Database('./data/database.sqlite');

console.log('=== 任务执行结果 ===');
const stats = db.prepare(`
  SELECT status, COUNT(*) as cnt FROM tasks GROUP BY status ORDER BY cnt DESC
`).all();
stats.forEach(s => console.log(`  ${s.status}: ${s.cnt}`));

console.log('\n=== 成功的站点 ===');
const success = db.prepare(`
  SELECT DISTINCT s.name, s.url, s.submitUrl
  FROM tasks t JOIN sites s ON t.siteId = s.id
  WHERE t.status = 'success'
`).all();
success.forEach(s => console.log(`  ✅ ${s.name} | ${s.submitUrl || s.url}`));

console.log('\n=== 错误类型分布 ===');
const errors = db.prepare(`
  SELECT t.errorType, COUNT(*) as cnt 
  FROM tasks t WHERE t.status IN ('failed','skipped') 
  GROUP BY t.errorType ORDER BY cnt DESC
`).all();
errors.forEach(e => console.log(`  ${e.errorType}: ${e.cnt}`));

console.log('\n=== uncertain (表单已填但结果不确定) ===');
const uncertain = db.prepare(`
  SELECT s.name, s.submitUrl, t.errorMessage
  FROM tasks t JOIN sites s ON t.siteId = s.id
  WHERE t.errorType = 'uncertain'
`).all();
uncertain.forEach(s => console.log(`  ❓ ${s.name} | ${s.submitUrl}`));

console.log('\n=== submit_failed (表单验证失败) ===');
const submitFailed = db.prepare(`
  SELECT s.name, t.errorMessage
  FROM tasks t JOIN sites s ON t.siteId = s.id
  WHERE t.errorType = 'submit_failed'
`).all();
submitFailed.forEach(s => console.log(`  ❌ ${s.name}: ${s.errorMessage}`));

console.log('\n=== login_failed ===');
const loginFailed = db.prepare(`
  SELECT s.name, t.errorMessage
  FROM tasks t JOIN sites s ON t.siteId = s.id
  WHERE t.errorType = 'login_failed'
`).all();
loginFailed.forEach(s => console.log(`  🔒 ${s.name}: ${s.errorMessage}`));

db.close();
