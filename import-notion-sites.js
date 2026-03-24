// Import ALL sites from Notion 100+ DIR database
// Data extracted from user screenshots (6 pages)
import Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';

const db = new Database('data/database.sqlite');

// Add DR and monthlyVisits columns if they don't exist
try { db.exec('ALTER TABLE sites ADD COLUMN dr INTEGER DEFAULT 0'); } catch {}
try { db.exec('ALTER TABLE sites ADD COLUMN monthlyVisits TEXT DEFAULT ""'); } catch {}

// Complete site list from Notion screenshots (DR desc, 144 sites)
const notionSites = [
  // Screenshot 1: DR 98-71
  { name: 'G2', submitUrl: 'https://g2.com/products/new', dr: 98, mv: '3.2M', type: 'general' },
  { name: 'Source Forge', submitUrl: 'https://sourceforge.net/software/product/new', dr: 92, mv: '2.5M', type: 'general' },
  { name: 'AI Tools Neil Patel', submitUrl: 'https://aitools.neilpatel.com/submit', dr: 91, mv: '6K', type: 'ai_tool' },
  { name: 'AI Infinity', submitUrl: 'https://forms.gle/Ze6fKWnLA', dr: 90, mv: '2K', type: 'ai_tool' },
  { name: 'Startup88', submitUrl: 'https://startup88.typeform.com/to/CRjWqM', dr: 88, mv: '1K', type: 'general' },
  { name: 'FinancesOnline', submitUrl: 'https://financesonline.com/add-product/', dr: 87, mv: '1.5M', type: 'general' },
  { name: 'F6S', submitUrl: 'https://f6s.com/?ref=aidirectori.es', dr: 86, mv: '1.6M', type: 'general' },
  { name: 'Your Story', submitUrl: 'https://eu.frms.link/g4j', dr: 86, mv: '8.5M', type: 'general' },
  { name: 'AlternativeTo', submitUrl: 'https://alternativeto.net/manage/', dr: 80, mv: '1.3M', type: 'general' },
  { name: 'Crunchbase', submitUrl: 'https://crunchbase.com/add/', dr: 80, mv: '10M', type: 'general' },
  { name: 'Stackshare', submitUrl: 'https://stackshare.io/submit', dr: 79, mv: '1.6M', type: 'general' },
  { name: 'Webwiki', submitUrl: 'https://webwiki.com/info/submit.html', dr: 77, mv: '15K', type: 'general' },
  { name: 'Alternative.me', submitUrl: 'https://alternative.me/how-to-submit-software/', dr: 77, mv: '2.0M', type: 'general' },
  { name: 'Digital Agency Network', submitUrl: 'https://digitalagencynetwork.com/join-ai-tools/', dr: 76, mv: '528K', type: 'general' },
  { name: 'EU Startups', submitUrl: 'https://eu-startups.com/directory/listing', dr: 76, mv: '323K', type: 'general' },
  { name: 'Software World', submitUrl: 'https://softwareworld.co/vendor/create/', dr: 75, mv: '65K', type: 'general' },
  { name: 'Product Hunt', submitUrl: 'https://producthunt.com/posts/new', dr: 75, mv: '6.0M', type: 'general' },
  { name: 'SaasWorthy', submitUrl: 'https://saasworthy.com/offerings', dr: 72, mv: '172K', type: 'general' },
  { name: 'Getlatka', submitUrl: 'https://getlatka.com/saas/submit', dr: 71, mv: '20K', type: 'general' },

  // Screenshot 2: DR 70-51
  { name: 'Sitelike', submitUrl: 'https://sitelike.org/add/', dr: 70, mv: '1.3M', type: 'general' },
  { name: 'Beta List', submitUrl: 'https://betalist.com/submissions/new', dr: 70, mv: '180K', type: 'general' },
  { name: 'SaasHub', submitUrl: 'https://saashub.com/submit', dr: 68, mv: '1.6M', type: 'general' },
  { name: 'SideProjectors', submitUrl: 'https://sideprojectors.com', dr: 67, mv: '52.6K', type: 'general' },
  { name: 'Startup Ranking', submitUrl: 'https://startupranking.com/startup/submit', dr: 67, mv: '25K', type: 'general' },
  { name: 'Pitchwall', submitUrl: 'https://pitchwall.co/products/submit', dr: 64, mv: '59K', type: 'general' },
  { name: 'Submission Web Directory', submitUrl: 'https://submissionwebdirectory.com/submit.php', dr: 64, mv: '10K', type: 'general' },
  { name: 'SoMuch', submitUrl: 'https://somuch.com/submit-links/', dr: 64, mv: '10.6K', type: 'general' },
  { name: 'Marketing Internet Directory', submitUrl: 'https://marketinginternetdirectory.com/submit', dr: 61, mv: '', type: 'general' },
  { name: 'GPTs Hunter', submitUrl: 'https://gptshunter.com/submit', dr: 59, mv: '400K', type: 'ai_tool' },
  { name: 'KitPloit', submitUrl: 'https://kitploit.com/p/submit', dr: 57, mv: '2.5M', type: 'general' },
  { name: 'Afford Hunt', submitUrl: 'https://affordhunt.com/submit', dr: 56, mv: '80K', type: 'general' },
  { name: 'Business Software', submitUrl: 'https://business.software/add-product/', dr: 55, mv: '100K', type: 'general' },
  { name: 'AITOOLS.inc', submitUrl: 'https://aitools.inc/submit', dr: 53, mv: '', type: 'ai_tool' },
  { name: 'FiveTaco', submitUrl: 'https://fivetaco.com/submit', dr: 53, mv: '106K', type: 'general' },
  { name: 'uneed', submitUrl: 'https://uneed.best/submit-a-tool', dr: 52, mv: '', type: 'general' },
  { name: 'Launching Next', submitUrl: 'https://launchingnext.com/submit/', dr: 51, mv: '13K', type: 'general' },
  { name: 'Tool Pilot', submitUrl: 'https://toolpilot.ai/pages/submit-ai-tool', dr: 51, mv: '600K', type: 'ai_tool' },

  // Screenshot 3: DR 50-37
  { name: 'Startup Base', submitUrl: 'https://startupbase.io/submit', dr: 50, mv: '3K', type: 'general' },
  { name: 'TechPluto', submitUrl: 'https://techpluto.com/submit/', dr: 47, mv: '', type: 'general' },
  { name: 'EZWeb Directory', submitUrl: 'https://ezwebdirectory.com/item/new', dr: 47, mv: '3.5K', type: 'general' },
  { name: 'Ismailblogger', submitUrl: 'https://ismailblogger.com/submit/', dr: 46, mv: '10K', type: 'general' },
  { name: 'Future Tools', submitUrl: 'https://futuretools.io/submit-a-tool', dr: 44, mv: '3.0M', type: 'ai_tool' },
  { name: 'Hacker News', submitUrl: 'https://hackernews.com/', dr: 44, mv: '300K', type: 'general' },
  { name: 'StartupTracker', submitUrl: 'https://startuptracker.io/crowdsourcing/', dr: 44, mv: '12.5K', type: 'general' },
  { name: 'Tiny Startups', submitUrl: 'https://tally.so/r/wMcP8X', dr: 44, mv: '10K', type: 'general' },
  { name: '100L5', submitUrl: 'https://100l5.io/products/submit', dr: 41, mv: '', type: 'general' },
  { name: 'Insidr AI', submitUrl: 'https://insidr.ai/submit-tools/', dr: 40, mv: '150K', type: 'ai_tool' },
  { name: 'Resource fyi', submitUrl: 'https://resource.fyi/account/', dr: 39, mv: '5K', type: 'general' },
  { name: "Ben's Bites News", submitUrl: 'https://news.bensbites.com/submit', dr: 39, mv: '13K', type: 'ai_tool' },
  { name: 'Startup Buffer', submitUrl: 'https://startupbuffer.com/site/submit', dr: 39, mv: '16K', type: 'general' },
  { name: 'AlterOpen', submitUrl: 'https://alteropen.com/submit/', dr: 39, mv: '2K', type: 'general' },
  { name: 'Launched', submitUrl: 'https://launched.io/SubmitStartup', dr: 38, mv: '2.4K', type: 'general' },
  { name: 'AI Library', submitUrl: 'https://library.phygital.plus/tool-submit', dr: 38, mv: '255K', type: 'ai_tool' },
  { name: 'ToolsFine', submitUrl: 'https://tally.so/r/3qVzOG', dr: 38, mv: '34K', type: 'ai_tool' },
  { name: 'Dockey AI', submitUrl: 'https://dokeyai.com/submit/', dr: 37, mv: '3.9K', type: 'ai_tool' },

  // Screenshot 4: DR 35-27
  { name: 'Paggu', submitUrl: 'https://paggu.com/submit-startup/', dr: 35, mv: '1K', type: 'general' },
  { name: 'BroUseAI', submitUrl: 'https://brouseai.com/submission/ai', dr: 35, mv: '31K', type: 'ai_tool' },
  { name: 'PromoteProject', submitUrl: 'https://promoteproject.com/login', dr: 34, mv: '5K', type: 'general' },
  { name: 'Startup Lister', submitUrl: 'https://startuplister.com/', dr: 33, mv: '', type: 'general' },
  { name: 'AllStartups Info', submitUrl: 'https://allstartups.info/startups/submit', dr: 33, mv: '17K', type: 'general' },
  { name: 'Anyfp', submitUrl: 'https://anyfp.com/contact/', dr: 33, mv: '1K', type: 'general' },
  { name: 'Saas AI Tools', submitUrl: 'https://saasaitools.com/submit/', dr: 33, mv: '73K', type: 'ai_tool' },
  { name: 'Robingood', submitUrl: 'https://tools.robingood.com/', dr: 33, mv: '5.6K', type: 'ai_tool' },
  { name: 'Crazy About Startups', submitUrl: 'https://crazyaboutstartups.com/share-startup-2', dr: 33, mv: '5K', type: 'general' },
  { name: 'That AI Collection', submitUrl: 'https://thataicollection.com/submit/', dr: 32, mv: '34K', type: 'ai_tool' },
  { name: 'AI Tool guru', submitUrl: 'https://aitoolguru.com/submit-ai-tool', dr: 31, mv: '27K', type: 'ai_tool' },
  { name: 'Open Future', submitUrl: 'https://openfuture.ai/submit/', dr: 31, mv: '496K', type: 'ai_tool' },
  { name: 'DEV Resources', submitUrl: 'https://github.com/marcelscruz/dev-resources', dr: 31, mv: '2.7K', type: 'general' },
  { name: 'Mars AI directory', submitUrl: 'https://marsx.dev/ai-startups', dr: 30, mv: '90K', type: 'ai_tool' },
  { name: 'ChatGPT demo', submitUrl: 'https://chatgptdemo.com/submit/', dr: 30, mv: '400K', type: 'ai_tool' },
  { name: 'Saas Po', submitUrl: 'https://saaspo.com/submit/', dr: 29, mv: '69K', type: 'general' },
  { name: 'What the AI', submitUrl: 'https://whattheai.tech/submit-tool/', dr: 28, mv: '50K', type: 'ai_tool' },
  { name: 'Next Gen Tools', submitUrl: 'https://nextgentools.me/submit/', dr: 27, mv: '47K', type: 'ai_tool' },

  // Screenshot 5: DR 27-23
  { name: 'TipSeason', submitUrl: 'https://tipseason.com/ai-tools/', dr: 27, mv: '30K', type: 'ai_tool' },
  { name: 'Gate2AI', submitUrl: 'https://gate2ai.com/submit/', dr: 27, mv: '129K', type: 'ai_tool' },
  { name: 'THE NEXT AI TOOL', submitUrl: 'https://thenextaitool.com/', dr: 26, mv: '', type: 'ai_tool' },
  { name: 'Early Tools', submitUrl: 'https://early.tools/submit', dr: 26, mv: '', type: 'general' },
  { name: 'Favird', submitUrl: 'https://favird.com/', dr: 26, mv: '30K', type: 'general' },
  { name: 'Dev Pages', submitUrl: 'https://devpages.io/submit-a-tool', dr: 26, mv: '50K', type: 'general' },
  { name: 'Bestwebsites', submitUrl: 'https://bestwebsites.info/en/submit', dr: 25, mv: '', type: 'general' },
  { name: 'Promptzone', submitUrl: 'https://promptzone.com/new', dr: 25, mv: '', type: 'ai_tool' },
  { name: 'GptDemo.net', submitUrl: 'https://gptdemo.net/gpt-add-tool', dr: 25, mv: '', type: 'ai_tool' },
  { name: 'Startup Stage', submitUrl: 'https://startupstage.app/submit/', dr: 25, mv: '3K', type: 'general' },
  { name: 'Startups fyi', submitUrl: 'https://tally.so/r/3lOGLk', dr: 25, mv: '13K', type: 'general' },
  { name: 'Educator Tools', submitUrl: 'https://docs.google.com/forms/', dr: 25, mv: '131K', type: 'general' },
  { name: 'AI Valley', submitUrl: 'https://aivalley.ai/submit/', dr: 25, mv: '230K', type: 'ai_tool' },
  { name: 'BestOfAI', submitUrl: 'https://bestofai.com/tool/add', dr: 25, mv: '1K', type: 'ai_tool' },
  { name: 'RayDay', submitUrl: 'https://raiday.ai/submit-tool/', dr: 25, mv: '134K', type: 'ai_tool' },
  { name: 'AI Mojo', submitUrl: 'https://aimojo.io/submit/', dr: 23, mv: '', type: 'ai_tool' },
  { name: 'Simple Lister', submitUrl: 'https://simplelister.com/submit', dr: 23, mv: '', type: 'general' },
  { name: 'Lachief', submitUrl: 'https://tally.so/r/w4lb4b', dr: 23, mv: '266K', type: 'general' },

  // From previous extraction (DR < 23)
  { name: 'Nextpedia', submitUrl: 'https://www.nextpedia.io/submit-tool/', dr: 11, mv: '', type: 'ai_tool' },
  { name: 'AI Tools Hunter', submitUrl: 'https://ai-hunter.io/submit-ai-tool/', dr: 11, mv: '', type: 'ai_tool' },
  { name: 'AI Directory', submitUrl: 'https://www.aidirectory.org/user-submit/', dr: 10, mv: '', type: 'ai_tool' },
  { name: 'The Hack Stack', submitUrl: 'https://thehackstack.com/', dr: 10, mv: '', type: 'general' },
  { name: 'AI Tool Net', submitUrl: 'https://www.aitoolnet.com/submit', dr: 10, mv: '', type: 'ai_tool' },
  { name: 'ToolScout', submitUrl: 'https://toolscout.ai/submit', dr: 10, mv: '', type: 'ai_tool' },
  { name: 'Faind AI', submitUrl: 'https://faind.ai/submit-a-tool/', dr: 10, mv: '', type: 'ai_tool' },
  { name: 'Startup AI Tools', submitUrl: 'https://www.startupaitools.com/submit-ai-tools/', dr: 10, mv: '', type: 'ai_tool' },
  { name: 'Tools AI Online', submitUrl: 'https://www.tools-ai.online/tool-submit', dr: 8, mv: '', type: 'ai_tool' },
  { name: 'AI Tools Arena', submitUrl: 'https://aitoolsarena.com/', dr: 8, mv: '', type: 'ai_tool' },
  { name: 'AI Top Rank', submitUrl: 'https://www.aitoprank.com/', dr: 8, mv: '', type: 'ai_tool' },
  { name: 'Tool AI', submitUrl: 'https://toolai.io/en/submit', dr: 7, mv: '', type: 'ai_tool' },
  { name: 'Every AI', submitUrl: 'https://every-ai.com/submit-tool/', dr: 7, mv: '', type: 'ai_tool' },
  { name: 'Look AI Tools', submitUrl: 'https://lookaitools.com/submission-service/', dr: 6, mv: '', type: 'ai_tool' },
  { name: 'Orbic AI', submitUrl: 'https://orbic.ai/submit/tools', dr: 5, mv: '', type: 'ai_tool' },
  { name: 'Trackbes', submitUrl: 'https://trackbes.com/submit-tool', dr: 4, mv: '', type: 'general' },
  { name: 'Future AGI Tools', submitUrl: 'https://www.futureagitools.com/submit-a-site', dr: 3, mv: '5K', type: 'ai_tool' },
  { name: 'Human or Not', submitUrl: 'https://www.humanornot.co/submit-tool', dr: 3, mv: '', type: 'ai_tool' },
  { name: 'SaasBaba', submitUrl: 'https://saasbaba.com/add-ai-tool/', dr: 3, mv: '', type: 'ai_tool' },
  { name: 'Inventlist', submitUrl: 'https://inventlist.com/sites/new', dr: 3, mv: '', type: 'general' },
  { name: 'Micro Startups', submitUrl: 'https://www.microstartups.co/list-your-startup', dr: 3, mv: '', type: 'general' },
  { name: 'AI Tools Up', submitUrl: 'https://aitoolsup.com/submit-tool/', dr: 2, mv: '', type: 'ai_tool' },
  { name: 'Intersys', submitUrl: 'https://intersys.ai/submit', dr: 1, mv: '', type: 'ai_tool' },
  { name: 'Tool Summary', submitUrl: 'https://toolsummary.com/submit-ai-tool/', dr: 1, mv: '', type: 'ai_tool' },
  { name: 'Sick Tools', submitUrl: 'https://www.sick.tools/', dr: 0, mv: '', type: 'ai_tool' },
];

console.log(`📋 准备导入 ${notionSites.length} 个站点...\n`);

// Get existing site names (case-insensitive)
const existingRows = db.prepare('SELECT id, name FROM sites').all();
const existingMap = new Map(existingRows.map(r => [r.name.toLowerCase(), r]));

const insert = db.prepare(`
  INSERT INTO sites (id, name, url, submitUrl, siteType, status, requiresRegistration, hasCaptcha, requiresEmailVerify, formMapping, notes, dr, monthlyVisits, createdAt)
  VALUES (?, ?, ?, ?, ?, 'active', 0, 0, 0, '{}', ?, ?, ?, datetime('now'))
`);

const update = db.prepare('UPDATE sites SET dr = ?, monthlyVisits = ?, submitUrl = ? WHERE id = ?');

let added = 0, updated = 0;

for (const site of notionSites) {
  const key = site.name.toLowerCase();
  const existing = existingMap.get(key);
  
  if (existing) {
    update.run(site.dr, site.mv, site.submitUrl, existing.id);
    updated++;
    continue;
  }

  // Extract base URL
  let baseUrl;
  try { baseUrl = new URL(site.submitUrl); baseUrl = `${baseUrl.protocol}//${baseUrl.hostname}`; } 
  catch { baseUrl = site.submitUrl; }

  insert.run(
    uuidv4(), site.name, baseUrl, site.submitUrl, site.type,
    `DR${site.dr} | Notion导入`, site.dr, site.mv
  );
  added++;
}

console.log(`✅ 导入完成:`);
console.log(`   新增: ${added} 个站点`);
console.log(`   更新: ${updated} 个站点`);

// Summary
const total = db.prepare("SELECT COUNT(*) as c FROM sites").get().c;
const active = db.prepare("SELECT COUNT(*) as c FROM sites WHERE status = 'active'").get().c;
console.log(`\n📊 数据库总览:`);
console.log(`   总站点: ${total} | 可用: ${active}`);

db.close();
