import Database from 'better-sqlite3';
const db = new Database('./data/database.sqlite');

// Check mapping quality for 1-field sites
const sites = db.prepare(`
  SELECT name, formMapping, submitUrl, url
  FROM sites 
  WHERE formMapping IS NOT NULL AND formMapping != '{}'
    AND json_array_length(json_extract(formMapping, '$.fields')) <= 2
    AND status = 'active'
  ORDER BY name
`).all();

console.log(`=== 映射只有1-2个字段的站点 (${sites.length}个) ===\n`);
sites.forEach(s => {
  const fm = JSON.parse(s.formMapping);
  console.log(`${s.name} | ${s.submitUrl || s.url}`);
  console.log(`  字段: ${JSON.stringify(fm.fields?.map(f => f.mapTo))}`);
  console.log(`  提交按钮: ${fm.submitButton || '无'}`);
  console.log('');
});

// Check a few good ones (5+ fields)
console.log('\n=== 映射5+字段的站点 ===\n');
const goodSites = db.prepare(`
  SELECT name, formMapping, submitUrl
  FROM sites 
  WHERE json_array_length(json_extract(formMapping, '$.fields')) >= 5
    AND status = 'active'
  LIMIT 3
`).all();
goodSites.forEach(s => {
  const fm = JSON.parse(s.formMapping);
  console.log(`${s.name} | ${s.submitUrl}`);
  fm.fields.forEach(f => console.log(`  [${f.type}] ${f.mapTo} → ${f.selector.substring(0,60)}`));
  console.log('');
});

db.close();
