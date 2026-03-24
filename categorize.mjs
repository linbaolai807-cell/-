import Database from 'better-sqlite3';
const db = new Database('./data/database.sqlite');

// 分类所有站点
const allSites = db.prepare(`
  SELECT s.*, 
    CASE WHEN s.formMapping IS NOT NULL AND s.formMapping != '{}' AND s.formMapping != ''
         AND json_array_length(json_extract(s.formMapping, '$.fields')) >= 2 THEN 1 ELSE 0 END as hasGoodMapping
  FROM sites s WHERE s.status = 'active'
`).all();

let categories = {
  dead: 0, captcha: 0, loginWall: 0, paid: 0, 
  thirdParty: 0, spa: 0, goodMapping: 0, badMapping: 0
};

let automatable = [];
let needsManualMapping = [];

for (const s of allSites) {
  const url = (s.submitUrl || s.url || '').toLowerCase();
  
  if (s.hasCaptcha) { categories.captcha++; continue; }
  if (s.isPaid) { categories.paid++; continue; }
  
  // Third party forms (iframe-based, can't extract)
  if (url.includes('forms.gle') || url.includes('google.com/forms') || url.includes('typeform.com') || url.includes('tally.so') || url.includes('docs.google.com') || url.includes('eu.frms.link')) {
    categories.thirdParty++;
    continue;
  }
  
  // Known SPA/login-wall sites  
  if (url.includes('crunchbase.com') || url.includes('stackshare.io') || url.includes('sourceforge.net') || url.includes('alternative.me') || url.includes('betalist.com') || url.includes('webwiki.com') || url.includes('f6s.com') || url.includes('financesonline.com')) {
    categories.spa++;
    continue;
  }

  // Check mapping quality
  if (s.hasGoodMapping) {
    categories.goodMapping++;
    automatable.push(s);
  } else {
    categories.badMapping++;
    needsManualMapping.push(s);
  }
}

console.log('=== 168个站点的真实分类 ===');
console.log(`  已标inactive(死站): ${db.prepare("SELECT COUNT(*) as c FROM sites WHERE status='inactive'").get().c}`);
console.log(`  验证码拦截: ${categories.captcha}`);
console.log(`  付费站: ${categories.paid}`);
console.log(`  第三方表单(iframe): ${categories.thirdParty}`);
console.log(`  SPA/登录墙大站: ${categories.spa}`);
console.log(`  有高质量映射: ${categories.goodMapping}`);
console.log(`  无映射/低质量: ${categories.badMapping}`);

console.log(`\n=== 已有映射可自动化的 ${automatable.length} 个站 ===`);
automatable.forEach(s => {
  const fm = JSON.parse(s.formMapping || '{}');
  const fields = (fm.fields || []).map(f => f.mapTo).join(', ');
  const task = db.prepare("SELECT status, errorType FROM tasks WHERE siteId = ? ORDER BY completedAt DESC LIMIT 1").get(s.id);
  console.log(`  ${task?.status === 'success' ? '✅' : task?.errorType === 'uncertain' ? '❓' : '❌'} ${s.name} | 字段: ${fields} | 上次: ${task?.status || '未执行'} ${task?.errorType || ''}`);
});

console.log(`\n=== 无映射但可能可自动化的 ${needsManualMapping.length} 个站 ===`);
needsManualMapping.forEach(s => {
  console.log(`  🔧 ${s.name} | ${s.submitUrl || s.url}`);
});

db.close();
