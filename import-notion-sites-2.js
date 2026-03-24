// Import remaining sites from Notion screenshots (DR 23-0 gap fill)
import Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';

const db = new Database('data/database.sqlite');

// New sites from the latest 3 screenshots (DR 22 down to 8)
const newSites = [
  // Screenshot 1: DR 22-14
  { name: 'Startup Collections', submitUrl: 'https://startupcollections.com/submit/', dr: 22, mv: '5000' },
  { name: 'Startup Roulette', submitUrl: 'https://startuproulette.com/promote-startup', dr: 21, mv: '0' },
  { name: 'Apps and Websites', submitUrl: 'https://landing.mycloudmedia.co.uk/app-submit/', dr: 21, mv: '<5K' },
  { name: 'The AI Library', submitUrl: 'https://theailibrary.co/accounts/new', dr: 21, mv: '19.3K' },
  { name: 'Advanced Innovation', submitUrl: 'https://advanced-innovation.io/ki-submit/', dr: 20, mv: '25K' },
  { name: 'Super Tools', submitUrl: 'https://supertools.therundown.ai/submit', dr: 20, mv: '380K' },
  { name: 'BPLDIRECTORY.info', submitUrl: 'https://blpdirectory.info/submit?TYPE=2', dr: 19, mv: '' },
  { name: 'Micro Launch', submitUrl: 'https://tally.so/r/mYaR6N', dr: 19, mv: '60K' },
  { name: 'Site-Plus', submitUrl: 'https://sites.plus.com/submit?TYPE=9', dr: 18, mv: '' },
  { name: 'ChatGate AI', submitUrl: 'https://chatgate.ai/submit-tool/', dr: 18, mv: '<5K' },
  { name: 'Critiqs AI', submitUrl: 'https://critiqs.ai/submit/', dr: 17, mv: '2000' },
  { name: 'PayOnceApps', submitUrl: 'https://payonceapps.com/add-your-app/', dr: 16, mv: '' },
  { name: 'Pay Once Alternatives', submitUrl: 'https://payoncealternatives.com/submit', dr: 16, mv: '' },
  { name: 'AppRater', submitUrl: 'https://apprater.net/add/', dr: 15, mv: '' },
  { name: 'AI to Grow', submitUrl: 'https://aitogrow.com/#se-tories', dr: 15, mv: '5K' },
  { name: 'Tools.so', submitUrl: 'https://tools.so/submit', dr: 15, mv: 'N/A' },
  { name: 'riseofmachine', submitUrl: 'https://docs.google.com/forms/', dr: 14, mv: '' },
  { name: 'Gpt Forge', submitUrl: 'https://forms.gle/8h1wkbaZ8', dr: 14, mv: '41K' },

  // Screenshot 2: DR 14-8
  { name: 'AI tools for Market', submitUrl: 'https://airadar.getinference.com/', dr: 14, mv: '50K' },
  { name: 'Wailworld', submitUrl: 'https://waildworld.com/', dr: 13, mv: '' },
  { name: 'Tool Battles', submitUrl: 'https://toolbattles.com/submit-product/', dr: 12, mv: '' },
  { name: 'Live Apps', submitUrl: 'https://liveapps.ai/', dr: 12, mv: '500' },
  { name: 'AI Marketing', submitUrl: 'https://aimarketing.directory/submit', dr: 12, mv: '9.6K' },
  { name: 'NextGenTool', submitUrl: 'https://nextgentool.io/submit/', dr: 12, mv: '300' },
  { name: 'AI Depot', submitUrl: 'https://aidepot.co/', dr: 11, mv: '30K' },
  { name: 'The ai Generation', submitUrl: 'https://theaigeneration.com/add/', dr: 11, mv: '77K' },
];

// Also update monthly visits for existing sites from screenshot 3
const updates = [
  { name: 'AI Tools Arena', mv: '700' },
  { name: 'AI Top Rank', mv: '5K' },
  { name: 'Tool AI', mv: '75K' },
  { name: 'Every AI', mv: '100' },
  { name: 'Look AI Tools', mv: '130' },
  { name: 'Orbic AI', mv: '100' },
  { name: 'Trackbes', mv: '20K' },
  { name: 'Future AGI Tools', mv: '5K' },
  { name: 'Human or Not', mv: '10K' },
  { name: 'SaasBaba', mv: '9.0K' },
  { name: 'Inventlist', mv: '200' },
  { name: 'AI Tools Up', mv: '700' },
  { name: 'Intersys', mv: '100' },
  { name: 'Tool Summary', mv: '100' },
  { name: 'Sick Tools', mv: '100' },
  { name: 'Nextpedia', mv: '8000' },
  { name: 'AI Tools Hunter', mv: '25K' },
  { name: 'AI Directory', mv: '5.7K' },
  { name: 'The Hack Stack', mv: '5000' },
  { name: 'AI Tool Net', mv: '21K' },
  { name: 'ToolScout', mv: '23K' },
  { name: 'Faind AI', mv: '5K' },
  { name: 'Startup AI Tools', mv: '900' },
  { name: 'Tools AI Online', mv: '67K' },
];

const existingMap = new Map(
  db.prepare('SELECT id, name FROM sites').all().map(r => [r.name.toLowerCase(), r])
);

const insert = db.prepare(`
  INSERT INTO sites (id, name, url, submitUrl, siteType, status, requiresRegistration, hasCaptcha, requiresEmailVerify, formMapping, notes, dr, monthlyVisits, createdAt)
  VALUES (?, ?, ?, ?, 'ai_tool', 'active', 0, 0, 0, '{}', ?, ?, ?, datetime('now'))
`);

let added = 0;
for (const site of newSites) {
  if (existingMap.has(site.name.toLowerCase())) {
    db.prepare('UPDATE sites SET dr = ?, monthlyVisits = ? WHERE name = ?').run(site.dr, site.mv, site.name);
    continue;
  }
  let baseUrl;
  try { const u = new URL(site.submitUrl); baseUrl = `${u.protocol}//${u.hostname}`; } catch { baseUrl = site.submitUrl; }
  insert.run(uuidv4(), site.name, baseUrl, site.submitUrl, `DR${site.dr} | Notion导入`, site.dr, site.mv);
  added++;
}
console.log(`✅ 新增 ${added} 个站点`);

// Update monthly visits
let updatedCount = 0;
for (const u of updates) {
  const r = db.prepare('UPDATE sites SET monthlyVisits = ? WHERE name = ?').run(u.mv, u.name);
  if (r.changes > 0) updatedCount++;
}
console.log(`📊 更新 ${updatedCount} 个站点的月访问量`);

// Final summary
const total = db.prepare("SELECT COUNT(*) as c FROM sites").get().c;
const active = db.prepare("SELECT COUNT(*) as c FROM sites WHERE status = 'active'").get().c;
console.log(`\n📊 数据库最终状态: 总 ${total} 个站点 | 可用 ${active} 个`);

db.close();
