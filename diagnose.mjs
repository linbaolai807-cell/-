import Database from 'better-sqlite3';
const db = new Database('./data/database.sqlite');

console.log('\n=== 错误分布 ===');
const errors = db.prepare(`
  SELECT t.errorType, t.status, COUNT(*) as cnt 
  FROM tasks t 
  WHERE t.status IN ('failed','skipped') 
  GROUP BY t.errorType, t.status 
  ORDER BY cnt DESC
`).all();
errors.forEach(r => console.log(`  [${r.status}] ${r.errorType}: ${r.cnt}`));

console.log('\n=== no_mapping 站点详情 ===');
const noMapping = db.prepare(`
  SELECT DISTINCT s.name, s.url, s.submitUrl, 
    CASE WHEN s.formMapping IS NULL OR s.formMapping = '{}' OR s.formMapping = '' THEN 'NO' ELSE 'YES' END as hasMapping,
    s.requiresRegistration as reg, s.hasCaptcha as cap, s.isPaid as paid
  FROM tasks t JOIN sites s ON t.siteId = s.id
  WHERE t.errorType = 'no_mapping'
  ORDER BY s.name
`).all();
noMapping.forEach(s => console.log(`  ${s.name} | ${s.submitUrl || s.url} | map:${s.hasMapping} reg:${s.reg} cap:${s.cap} paid:${s.paid}`));

console.log('\n=== unknown 错误站点 ===');
const unknown = db.prepare(`
  SELECT DISTINCT s.name, s.url, t.errorMessage,
    CASE WHEN s.formMapping IS NULL OR s.formMapping = '{}' OR s.formMapping = '' THEN 'NO' ELSE 'YES' END as hasMapping
  FROM tasks t JOIN sites s ON t.siteId = s.id
  WHERE t.errorType = 'unknown'
  ORDER BY s.name
`).all();
unknown.forEach(s => console.log(`  ${s.name} | map:${s.hasMapping} | ${s.errorMessage}`));

console.log('\n=== captcha 站点 ===');
const captchaSites = db.prepare(`
  SELECT DISTINCT s.name, s.url
  FROM tasks t JOIN sites s ON t.siteId = s.id
  WHERE t.errorType = 'captcha'
`).all();
captchaSites.forEach(s => console.log(`  ${s.name} | ${s.url}`));

console.log('\n=== 成功的站点 ===');
const success = db.prepare(`
  SELECT DISTINCT s.name, s.url FROM tasks t JOIN sites s ON t.siteId = s.id WHERE t.status = 'success'
`).all();
if (success.length) success.forEach(s => console.log(`  OK ${s.name}`));
else console.log('  暂无成功');

console.log('\n=== 有映射的站点 ===');
const withMap = db.prepare(`
  SELECT name, submitUrl, url FROM sites 
  WHERE formMapping IS NOT NULL AND formMapping != '{}' AND formMapping != ''
  AND json_array_length(json_extract(formMapping, '$.fields')) > 0
`).all();
console.log(`  共 ${withMap.length} 个`);
withMap.forEach(s => console.log(`  ${s.name} | ${s.submitUrl || s.url}`));

console.log('\n=== 总览 ===');
const stats = db.prepare(`SELECT 
  COUNT(*) as total,
  SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) as active,
  SUM(CASE WHEN isPaid=1 THEN 1 ELSE 0 END) as paid,
  SUM(CASE WHEN hasCaptcha=1 THEN 1 ELSE 0 END) as captcha,
  SUM(CASE WHEN requiresRegistration=1 THEN 1 ELSE 0 END) as reg
FROM sites`).get();
console.log(`  总:${stats.total} 活跃:${stats.active} 付费:${stats.paid} 验证码:${stats.captcha} 需注册:${stats.reg}`);

db.close();
