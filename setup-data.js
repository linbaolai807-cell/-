import Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const db = new Database(path.join(__dirname, 'data/database.sqlite'));

// === CHECK OR CREATE PRODUCT ===
let product = db.prepare("SELECT * FROM products WHERE name = 'SnapStyle AI'").get();

if (!product) {
  const productId = uuidv4();
  db.prepare(`
    INSERT INTO products (id, name, url, shortDesc, longDesc, descVariants, category, tags, productType, pricingModel, contactEmail)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    productId,
    'SnapStyle AI',
    'https://snapstyleai.com',
    'AI-powered image & video generation platform with virtual try-on, style transfer, and text-to-image capabilities. Free daily credits, no credit card required.',
    'SnapStyle AI is a professional AI image and video generation platform that makes creative content accessible to everyone. Upload a selfie and instantly try on any outfit with our AI virtual try-on feature, create stunning images from text prompts, transform photos with style transfer, and generate AI-powered videos - all in one platform. With support for multiple state-of-the-art AI models, SnapStyle AI delivers high-quality results in seconds. Our free tier includes 10 daily credits with no credit card required, making it easy to explore AI-powered creativity. Pro plans start at $19.90/month for 1,500 credits with access to premium AI models. Key features: Text-to-Image generation, AI Virtual Try-On, Style Transfer, AI Video Generation, AI Portraits, and more.',
    JSON.stringify([
      {
        short: 'AI-powered image & video generation platform with virtual try-on, style transfer, and text-to-image capabilities. Free daily credits, no credit card required.',
        long: 'SnapStyle AI is a professional AI image and video generation platform that makes creative content accessible to everyone. Upload a selfie and instantly try on any outfit with our AI virtual try-on feature, create stunning images from text prompts, transform photos with style transfer, and generate AI-powered videos - all in one platform. With support for multiple state-of-the-art AI models, SnapStyle AI delivers high-quality results in seconds. Our free tier includes 10 daily credits with no credit card required, making it easy to explore AI-powered creativity. Pro plans start at $19.90/month for 1,500 credits with access to premium AI models. Key features: Text-to-Image generation, AI Virtual Try-On, Style Transfer, AI Video Generation, AI Portraits, and more.'
      },
      {
        short: 'Try on any outfit online with AI. Upload your photo and see how clothes look on you instantly. Plus text-to-image, style transfer, and AI video generation.',
        long: 'SnapStyle AI is the easiest way to try on clothes online using AI. Simply upload your photo and any outfit image - our AI realistically renders the garment onto your body, preserving your face, skin tone, and proportions. No more guessing how clothes will look before buying. Beyond virtual try-on, SnapStyle AI offers a full suite of AI creative tools: text-to-image generation, style transfer, AI portraits, and video generation. Powered by cutting-edge AI models, results are delivered in 10-30 seconds. Start free with 10 daily credits, no signup required.'
      },
      {
        short: 'Professional AI creative toolkit for image and video generation. Multi-model support, virtual try-on, style transfer, and more. Free tier available.',
        long: 'SnapStyle AI empowers creators, designers, and everyday users with professional-grade AI image and video generation. From transforming text prompts into stunning visuals to applying artistic style transfers, our platform offers the most versatile AI creative toolkit available today. Features include multi-model support for diverse artistic styles, AI virtual clothing try-on, portrait generation, and AI-powered video creation. With a generous free tier and affordable pro plans, SnapStyle AI makes AI creativity accessible without breaking the bank.'
      }
    ]),
    'AI Image Generator',
    JSON.stringify(['AI image generator', 'virtual try-on', 'AI fashion', 'text to image', 'style transfer', 'AI video generator', 'AI portrait', 'image editing', 'AI art', 'fashion tech', 'online try on clothes', 'AI photo editor', 'free AI tools']),
    'ai_tool',
    'freemium',
    'support@snapstyleai.com'
  );
  product = db.prepare("SELECT * FROM products WHERE id = ?").get(productId);
  console.log('✅ 产品已创建: SnapStyle AI');
} else {
  // Update desc variants
  db.prepare(`UPDATE products SET descVariants = ? WHERE id = ?`).run(
    JSON.stringify([
      {
        short: 'AI-powered image & video generation platform with virtual try-on, style transfer, and text-to-image capabilities. Free daily credits, no credit card required.',
        long: 'SnapStyle AI is a professional AI image and video generation platform that makes creative content accessible to everyone. Upload a selfie and instantly try on any outfit with our AI virtual try-on feature, create stunning images from text prompts, transform photos with style transfer, and generate AI-powered videos - all in one platform. With support for multiple state-of-the-art AI models, SnapStyle AI delivers high-quality results in seconds. Our free tier includes 10 daily credits with no credit card required, making it easy to explore AI-powered creativity. Pro plans start at $19.90/month for 1,500 credits with access to premium AI models. Key features: Text-to-Image generation, AI Virtual Try-On, Style Transfer, AI Video Generation, AI Portraits, and more.'
      },
      {
        short: 'Try on any outfit online with AI. Upload your photo and see how clothes look on you instantly. Plus text-to-image, style transfer, and AI video generation.',
        long: 'SnapStyle AI is the easiest way to try on clothes online using AI. Simply upload your photo and any outfit image - our AI realistically renders the garment onto your body, preserving your face, skin tone, and proportions. No more guessing how clothes will look before buying. Beyond virtual try-on, SnapStyle AI offers a full suite of AI creative tools: text-to-image generation, style transfer, AI portraits, and video generation. Powered by cutting-edge AI models, results are delivered in 10-30 seconds. Start free with 10 daily credits, no signup required.'
      },
      {
        short: 'Professional AI creative toolkit for image and video generation. Multi-model support, virtual try-on, style transfer, and more. Free tier available.',
        long: 'SnapStyle AI empowers creators, designers, and everyday users with professional-grade AI image and video generation. From transforming text prompts into stunning visuals to applying artistic style transfers, our platform offers the most versatile AI creative toolkit available today. Features include multi-model support for diverse artistic styles, AI virtual clothing try-on, portrait generation, and AI-powered video creation. With a generous free tier and affordable pro plans, SnapStyle AI makes AI creativity accessible without breaking the bank.'
      }
    ]),
    product.id
  );
  console.log('✅ 产品已存在, 已更新描述版本');
}

console.log('   产品ID:', product.id);

// === ADD SITES ===
const sites = [
  // Already submitted (record to prevent re-submission)
  { name: 'AlternativeTo', url: 'https://alternativeto.net', submitUrl: '', siteType: 'general', status: 'inactive', notes: '已手动提交 3/11, 等审核 DA80+' },
  { name: 'SaaSHub', url: 'https://www.saashub.com', submitUrl: '', siteType: 'general', status: 'inactive', notes: '已手动提交 3/11, 等审核 DA50+' },
  { name: 'Uneed', url: 'https://www.uneed.best', submitUrl: '', siteType: 'general', status: 'inactive', notes: '已手动提交 3/11, 排队中 DA40+' },
  { name: 'IndieHackers', url: 'https://www.indiehackers.com', submitUrl: '', siteType: 'general', status: 'inactive', notes: '已手动提交 3/11, 已上线 DA80+' },
  
  // Paid site
  { name: 'TAAFT', url: 'https://theresanaiforthat.com', submitUrl: '', siteType: 'ai_tool', isPaid: true, paidInfo: '已改为付费提交', status: 'inactive', notes: '付费站, 不再免费' },

  // Tier 1
  { name: 'Futurepedia', url: 'https://www.futurepedia.io', submitUrl: 'https://www.futurepedia.io/submit-tool', siteType: 'ai_tool', requiresRegistration: true, requiresEmailVerify: true, notes: '⭐⭐⭐⭐⭐ 5000+ AI工具, 高DA' },
  { name: 'Toolify.ai', url: 'https://www.toolify.ai', submitUrl: 'https://www.toolify.ai/submit', siteType: 'ai_tool', requiresRegistration: true, requiresEmailVerify: true, notes: '⭐⭐⭐⭐⭐ 增长快, 有Product Launch' },
  { name: 'Product Hunt', url: 'https://www.producthunt.com', submitUrl: 'https://www.producthunt.com/posts/new', siteType: 'general', requiresRegistration: true, requiresEmailVerify: true, status: 'inactive', notes: '⚠️ 建议手动Launch, 不适合自动化' },

  // Tier 2
  { name: 'TopAI.tools', url: 'https://topai.tools', submitUrl: 'https://topai.tools/submit', siteType: 'ai_tool', requiresRegistration: true, notes: '⭐⭐⭐⭐ 大型AI目录' },
  { name: 'FutureTools.io', url: 'https://www.futuretools.io', submitUrl: 'https://www.futuretools.io/submit-a-tool', siteType: 'ai_tool', requiresRegistration: false, requiresEmailVerify: false, notes: '⭐⭐⭐⭐ Matt Wolfe目录, 简单表单, 无需注册' },
  { name: 'ToolsFine', url: 'https://toolsfine.com', submitUrl: 'https://toolsfine.com/submit', siteType: 'ai_tool', requiresRegistration: false, notes: '⭐⭐⭐ 简洁提交' },
  { name: 'AI Tool Master', url: 'https://aitoolmaster.com', submitUrl: 'https://aitoolmaster.com/submit', siteType: 'ai_tool', requiresRegistration: false, notes: '⭐⭐⭐ 简洁提交' },
  { name: 'AI Scout', url: 'https://aiscout.net', submitUrl: 'https://aiscout.net/submit/', siteType: 'ai_tool', requiresRegistration: false, notes: '⭐⭐⭐ 1700+工具' },
  { name: 'ToolPilot AI', url: 'https://www.toolpilot.ai', submitUrl: 'https://www.toolpilot.ai/submit', siteType: 'ai_tool', requiresRegistration: true, notes: '⭐⭐⭐ 带过滤的AI目录' },
  { name: 'Aixploria', url: 'https://www.aixploria.com', submitUrl: 'https://www.aixploria.com/en/submit/', siteType: 'ai_tool', requiresRegistration: false, notes: '⭐⭐⭐ 5000+工具, 每日更新, 无需注册' },
  { name: 'ListMyAI', url: 'https://listmyai.net', submitUrl: 'https://listmyai.net/submit', siteType: 'ai_tool', requiresRegistration: true, notes: '⭐⭐⭐ 快速审核, dofollow' },
  { name: 'LaunchBoosts', url: 'https://launchboosts.com', submitUrl: 'https://launchboosts.com/submit', siteType: 'ai_tool', requiresRegistration: true, notes: '⭐⭐⭐ 快速审批, dofollow' },
  { name: 'GPTBot', url: 'https://gptbot.io', submitUrl: 'https://gptbot.io/submit-ai-tool/', siteType: 'ai_tool', requiresRegistration: false, notes: '⭐⭐⭐ 免费标准提交, 无需注册' },
  { name: 'BetaList', url: 'https://betalist.com', submitUrl: 'https://betalist.com/submit', siteType: 'general', requiresRegistration: true, requiresEmailVerify: true, notes: '⭐⭐⭐ DA60+, 新产品曝光' },
  { name: "Ben's Bites", url: 'https://news.bensbites.com', submitUrl: 'https://news.bensbites.com/submit', siteType: 'ai_tool', requiresRegistration: false, notes: '⭐⭐⭐ AI newsletter 知名' },

  // Tier 3
  { name: 'AiToolsDirectory', url: 'https://aitoolsdirectory.com', submitUrl: 'https://aitoolsdirectory.com/submit-tool', siteType: 'ai_tool', requiresRegistration: true, notes: '综合AI目录' },
  { name: 'OpenTools.ai', url: 'https://opentools.ai', submitUrl: 'https://opentools.ai/submit', siteType: 'ai_tool', requiresRegistration: false, notes: '开源AI工具社区' },
  { name: 'AI Parabellum', url: 'https://aiparabellum.com', submitUrl: 'https://aiparabellum.com/submit-tool/', siteType: 'ai_tool', requiresRegistration: false, notes: 'AI工具社区' },
  { name: 'AIdirectoryBase', url: 'https://aidirectorybase.com', submitUrl: 'https://aidirectorybase.com/submit', siteType: 'ai_tool', requiresRegistration: false, notes: '分类清晰' },
  { name: 'FindMyAITool', url: 'https://findmyaitool.com', submitUrl: 'https://findmyaitool.com/submit', siteType: 'ai_tool', requiresRegistration: false, notes: '1500+ AI应用' },
  { name: 'AI Tool Trek', url: 'https://aitooltrek.com', submitUrl: 'https://aitooltrek.com/submit', siteType: 'ai_tool', requiresRegistration: false, notes: '最新AI工具' },
  { name: 'AI PEDIA HUB', url: 'https://aipediahub.com', submitUrl: 'https://aipediahub.com/submit', siteType: 'ai_tool', requiresRegistration: false, notes: '大型AI目录' },
  { name: 'Awesome AI Tools', url: 'https://awesomeaitools.com', submitUrl: 'https://awesomeaitools.com/submit', siteType: 'ai_tool', requiresRegistration: false, notes: '策展AI工具列表' },
  { name: 'AIDir', url: 'https://aidir.cc', submitUrl: 'https://aidir.cc/submit', siteType: 'ai_tool', requiresRegistration: false, notes: '首批AI目录站' },
  { name: 'ZPlatform AI', url: 'https://zplatform.ai', submitUrl: 'https://zplatform.ai/submit', siteType: 'ai_tool', requiresRegistration: true, notes: '含优惠/终身版' },
  { name: 'Submit a Tool', url: 'https://submitatool.com', submitUrl: 'https://submitatool.com/', siteType: 'ai_tool', requiresRegistration: false, notes: '一站式提交平台' },
];

let added = 0, skipped = 0;
const insertSite = db.prepare(`
  INSERT OR IGNORE INTO sites (id, name, url, submitUrl, siteType, isPaid, paidInfo, requiresRegistration, supportsGoogleOAuth, requiresEmailVerify, hasCaptcha, formMapping, status, notes)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?)
`);

for (const s of sites) {
  const existing = db.prepare('SELECT id FROM sites WHERE url = ?').get(s.url);
  if (existing) { skipped++; continue; }
  
  insertSite.run(
    uuidv4(),
    s.name, s.url, s.submitUrl || '',
    s.siteType || 'general',
    s.isPaid ? 1 : 0,
    s.paidInfo || '',
    s.requiresRegistration !== false ? 1 : 0,
    s.supportsGoogleOAuth ? 1 : 0,
    s.requiresEmailVerify ? 1 : 0,
    s.hasCaptcha ? 1 : 0,
    s.status || 'active',
    s.notes || ''
  );
  added++;
}

console.log(`\n✅ 站点录入完成: 新增 ${added} 个, 跳过 ${skipped} 个 (已存在)`);

// Summary
const totalSites = db.prepare('SELECT COUNT(*) as c FROM sites').get();
const activeSites = db.prepare("SELECT COUNT(*) as c FROM sites WHERE status = 'active'").get();
const paidSites = db.prepare("SELECT COUNT(*) as c FROM sites WHERE isPaid = 1").get();
console.log(`   总站点: ${totalSites.c} | 可用: ${activeSites.c} | 付费: ${paidSites.c}`);

db.close();
console.log('\n🎉 数据导入完成!');
