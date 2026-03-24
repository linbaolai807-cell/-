import Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
const db = new Database('data/database.sqlite');

// Delete old tasks
db.prepare("DELETE FROM tasks").run();
console.log('🧹 已清空所有旧任务');

// Get product
const product = db.prepare("SELECT id FROM products WHERE name = 'SnapStyle AI'").get();

// Get sites that are ready for auto-submit (no captcha, has mapping)
const sites = db.prepare(`
  SELECT id, name FROM sites 
  WHERE status = 'active' 
    AND hasCaptcha = 0 
    AND formMapping != '{}' 
    AND formMapping != ''
`).all();

console.log(`\n🎯 创建任务 (${sites.length} 个无验证码站点):`);
for (const site of sites) {
  db.prepare(`INSERT INTO tasks (id, productId, siteId, status, descVariantIndex, createdAt) VALUES (?, ?, ?, 'pending', 0, datetime('now'))`).run(uuidv4(), product.id, site.id);
  console.log(`  ✅ ${site.name}`);
}
console.log(`\n🎉 已创建 ${sites.length} 个任务，准备执行`);
db.close();
