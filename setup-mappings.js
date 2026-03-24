// Update formMappings based on actual verification results
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const db = new Database(path.join(__dirname, 'data/database.sqlite'));

// 1. Mark 404/error sites as inactive
const deadSites = ['AI Tool Master', 'AI Scout', 'ToolPilot AI', 'ListMyAI', 'AI Parabellum', 'AIdirectoryBase', 'AI PEDIA HUB', 'Awesome AI Tools'];
for (const name of deadSites) {
  db.prepare("UPDATE sites SET status = 'inactive' WHERE name = ?").run(name);
}
console.log(`❌ 已将 ${deadSites.length} 个失效站点标记为不可用`);

// 2. Update formMappings with real verified selectors
const updates = [
  {
    name: 'FutureTools.io',
    hasCaptcha: true,
    formMapping: {
      fields: [
        { selector: '#submitter_name', type: 'text', mapTo: 'name', fixedValue: 'linbaolai' },
        { selector: '#tool_name', type: 'text', mapTo: 'name' },
        { selector: '#tool_url', type: 'url', mapTo: 'url' },
        { selector: '#description', type: 'textarea', mapTo: 'shortDesc' },
        { selector: '#category', type: 'select', mapTo: 'category', options: { 'AI Image Generator': 'Generative Art', 'Image': 'Generative Art' } },
        { selector: '#submitter_email', type: 'email', mapTo: 'contactEmail' }
      ],
      submitButton: 'button:has-text("Submit Tool")',
      successIndicator: '',
      notes: 'Cloudflare Turnstile 验证码'
    }
  },
  {
    name: 'GPTBot',
    formMapping: {
      fields: [
        { selector: '#websiteName', type: 'text', mapTo: 'name' },
        { selector: '#websiteUrl', type: 'url', mapTo: 'url' },
        { selector: '#email', type: 'email', mapTo: 'contactEmail' },
        { selector: '#description', type: 'textarea', mapTo: 'shortDesc' },
        { selector: '#additionalInfo', type: 'textarea', mapTo: 'url', fixedValue: '' }
      ],
      submitButton: 'button[type="submit"], button:has-text("Submit")',
      successIndicator: '',
      notes: '免费提交，无验证码，5个字段'
    }
  },
  {
    name: 'Toolify.ai',
    formMapping: {
      fields: [
        { selector: 'input[placeholder*="Copy AI"]', type: 'text', mapTo: 'name' },
        { selector: 'input[placeholder*="https://www.copy.ai"]', type: 'text', mapTo: 'url' }
      ],
      submitButton: 'button[type="submit"], button:has-text("Submit"), button:has-text("Next")',
      successIndicator: '',
      notes: '只有2个字段(name+url)，可能是分步表单'
    }
  },
  {
    name: 'AI Tool Trek',
    formMapping: {
      fields: [
        { selector: '#\\:r8\\:-form-item', type: 'text', mapTo: 'name' },
        { selector: '#\\:r9\\:-form-item', type: 'text', mapTo: 'url' }
      ],
      submitButton: 'button:has-text("Submit")',
      successIndicator: '',
      notes: '简单2字段表单，无验证码'
    }
  },
  {
    name: 'ZPlatform AI',
    hasCaptcha: true,
    formMapping: {
      fields: [
        { selector: '#ff_5_2_input_text', type: 'text', mapTo: 'name' },
        { selector: '#ff_5_2_email', type: 'email', mapTo: 'contactEmail' },
        { selector: '#ff_5_2_input_text_1', type: 'text', mapTo: 'url' },
        { selector: '#ff_5_2_description', type: 'textarea', mapTo: 'shortDesc' }
      ],
      submitButton: 'button:has-text("Submit AI Black Friday Offer")',
      successIndicator: '',
      notes: '有验证码，4个字段'
    }
  }
];

for (const u of updates) {
  const site = db.prepare('SELECT id FROM sites WHERE name = ?').get(u.name);
  if (!site) {
    console.log(`⚠ 未找到: ${u.name}`);
    continue;
  }
  let sql = 'UPDATE sites SET formMapping = ?';
  const params = [JSON.stringify(u.formMapping)];

  if (u.hasCaptcha !== undefined) {
    sql += ', hasCaptcha = ?';
    params.push(u.hasCaptcha ? 1 : 0);
  }
  sql += ' WHERE id = ?';
  params.push(site.id);
  db.prepare(sql).run(...params);
  console.log(`✅ ${u.name} — 已更新精确 formMapping`);
}

// 3. Clear formMapping for sites where submit URL doesn't work
const noFormSites = ['ToolsFine', 'TopAI.tools', 'Aixploria', "Ben's Bites", 'AiToolsDirectory', 'OpenTools.ai', 'Submit a Tool'];
for (const name of noFormSites) {
  db.prepare("UPDATE sites SET formMapping = '{}' WHERE name = ?").run(name);
}
console.log(`\n⚠ 已清空 ${noFormSites.length} 个无表单站点的 formMapping`);

// Summary
const stats = {
  total: db.prepare("SELECT COUNT(*) as c FROM sites").get().c,
  active: db.prepare("SELECT COUNT(*) as c FROM sites WHERE status = 'active'").get().c,
  inactive: db.prepare("SELECT COUNT(*) as c FROM sites WHERE status = 'inactive'").get().c,
  hasMapping: db.prepare("SELECT COUNT(*) as c FROM sites WHERE formMapping != '{}' AND formMapping != ''").get().c,
  captcha: db.prepare("SELECT COUNT(*) as c FROM sites WHERE hasCaptcha = 1").get().c,
};
console.log(`\n📊 数据库现状:`);
console.log(`   总站点: ${stats.total}`);
console.log(`   可用: ${stats.active} | 不可用: ${stats.inactive}`);
console.log(`   有表单映射: ${stats.hasMapping} | 有验证码: ${stats.captcha}`);

// Show actionable sites
const actionable = db.prepare("SELECT name, hasCaptcha FROM sites WHERE status = 'active' AND formMapping != '{}' AND formMapping != ''").all();
console.log(`\n🎯 可自动提交站点 (${actionable.length}):`);
actionable.forEach(s => console.log(`   ${s.hasCaptcha ? '⚠' : '✅'} ${s.name}${s.hasCaptcha ? ' (有验证码)' : ''}`));

db.close();
