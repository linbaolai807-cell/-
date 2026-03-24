// 诊断脚本2: 检查有映射但提交失败的站点
import Database from 'better-sqlite3';
const db = new Database('./data/database.sqlite');

// 1. 标记死站为 inactive
console.log('\n=== 标记死站 ===');
const deadSites = db.prepare(`
  SELECT DISTINCT s.id, s.name, t.errorMessage 
  FROM tasks t JOIN sites s ON t.siteId = s.id
  WHERE t.errorType = 'unknown' 
    AND (t.errorMessage LIKE '%ERR_CONNECTION%' OR t.errorMessage LIKE '%ERR_CERT%' OR t.errorMessage LIKE '%Timeout%' OR t.errorMessage LIKE '%ERR_HTTP_RESPONSE%')
`).all();
console.log(`  发现 ${deadSites.length} 个死站:`);
deadSites.forEach(s => console.log(`  ❌ ${s.name}`));

const markInactive = db.prepare("UPDATE sites SET status = 'inactive', notes = notes || ' [自动标记:连接失败]' WHERE id = ?");
let marked = 0;
for (const s of deadSites) {
  markInactive.run(s.id);
  marked++;
}
console.log(`  ✅ 已标记 ${marked} 个站点为 inactive`);

// 2. 检查有映射但失败的站点
console.log('\n=== 有映射但从未成功的站点 ===');
const mappedFailed = db.prepare(`
  SELECT s.name, s.submitUrl, s.url, t.errorType, t.errorMessage,
    json_array_length(json_extract(s.formMapping, '$.fields')) as fieldCount,
    json_extract(s.formMapping, '$.submitButton') as submitBtn
  FROM tasks t JOIN sites s ON t.siteId = s.id
  WHERE s.formMapping IS NOT NULL AND s.formMapping != '{}' 
    AND json_array_length(json_extract(s.formMapping, '$.fields')) > 0
    AND t.status IN ('failed', 'skipped')
  ORDER BY s.name
`).all();
mappedFailed.forEach(s => {
  console.log(`  ${s.name} | ${s.submitUrl || s.url}`);
  console.log(`    字段数:${s.fieldCount} | 提交按钮:${s.submitBtn || '无'} | 错误:${s.errorType} - ${s.errorMessage}`);
});

// 3. 检查所有任务状态
console.log('\n=== 任务状态分布 ===');
const taskStats = db.prepare(`
  SELECT status, COUNT(*) as cnt FROM tasks GROUP BY status
`).all();
taskStats.forEach(s => console.log(`  ${s.status}: ${s.cnt}`));

// 4. 查看具体一个有映射站点的映射内容
console.log('\n=== 示例映射(第一个有映射的失败站) ===');
if (mappedFailed.length > 0) {
  const example = db.prepare('SELECT formMapping FROM sites WHERE name = ?').get(mappedFailed[0].name);
  console.log(example.formMapping.substring(0, 500));
}

db.close();
