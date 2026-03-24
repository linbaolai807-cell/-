/**
 * 批量扫描站点表单 — 深度分析版
 * 
 * 用 Playwright 打开每个无映射站点，深度提取表单信息，
 * 分类为：可自动化 / 需登录 / 验证码 / 无表单 / 死站
 */
import { chromium } from 'playwright';
import Database from 'better-sqlite3';
import fs from 'fs';

const db = new Database('./data/database.sqlite');
const SCAN_DIR = './data/scan-results';
if (!fs.existsSync(SCAN_DIR)) fs.mkdirSync(SCAN_DIR, { recursive: true });

// Get all unmapped active sites (excluding known iframe/dead sites)
const sites = db.prepare(`
  SELECT id, name, url, submitUrl, hasCaptcha, requiresRegistration
  FROM sites 
  WHERE status = 'active'
    AND (formMapping IS NULL OR formMapping = '{}' OR formMapping = ''
         OR json_array_length(json_extract(formMapping, '$.fields')) < 2)
    AND submitUrl NOT LIKE '%forms.gle%'
    AND submitUrl NOT LIKE '%google.com/forms%'
    AND submitUrl NOT LIKE '%typeform.com%'
    AND submitUrl NOT LIKE '%docs.google.com%'
    AND submitUrl NOT LIKE '%tally.so%'
    AND submitUrl NOT LIKE '%eu.frms.link%'
    AND submitUrl NOT LIKE '%github.com%'
  ORDER BY name
`).all();

console.log(`\n🔍 准备扫描 ${sites.length} 个站点...\n`);

const results = {
  hasForm: [],      // 有表单，可以生成映射
  needsLogin: [],   // 需要登录后才能提交
  hasCaptcha: [],   // 有验证码
  noForm: [],       // 页面上没有表单
  dead: [],         // 连接失败
  error: [],        // 其他错误
};

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  locale: 'en-US',
  ignoreHTTPSErrors: true,
});
context.setDefaultTimeout(20000);
context.setDefaultNavigationTimeout(25000);

for (let i = 0; i < sites.length; i++) {
  const site = sites[i];
  const targetUrl = site.submitUrl || site.url;
  const safeName = site.name.replace(/[^a-zA-Z0-9]/g, '_').substring(0, 30);
  
  console.log(`[${i+1}/${sites.length}] ${site.name} → ${targetUrl}`);
  
  const page = await context.newPage();
  
  try {
    // Navigate
    try {
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
    } catch (navErr) {
      const msg = navErr.message || '';
      if (msg.includes('ERR_CONNECTION') || msg.includes('ERR_CERT') || msg.includes('ERR_NAME') || msg.includes('ERR_HTTP')) {
        console.log(`  ❌ 死站`);
        results.dead.push({ ...site, error: msg.split('\n')[0] });
        await page.close();
        continue;
      }
      if (msg.includes('Timeout')) {
        console.log(`  ⏰ 超时`);
        results.dead.push({ ...site, error: 'timeout' });
        await page.close();
        continue;
      }
      throw navErr;
    }

    // Wait for JS to render
    try { await page.waitForLoadState('networkidle', { timeout: 8000 }); } catch {}
    await new Promise(r => setTimeout(r, 2000));
    
    // Scroll down to trigger lazy load
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 3));
    await new Promise(r => setTimeout(r, 1500));
    await page.evaluate(() => window.scrollTo(0, 0));

    // Deep form extraction
    const analysis = await page.evaluate(() => {
      const result = {
        url: window.location.href,
        title: document.title,
        hasCaptcha: false,
        isLoginPage: false,
        hasForm: false,
        fields: [],
        buttons: [],
        passwordFields: 0,
        textareaCount: 0,
      };

      // Check captcha
      const captchaSelectors = ['iframe[src*="recaptcha"]', 'iframe[src*="hcaptcha"]', '.g-recaptcha', '.h-captcha', '[data-sitekey]', 'iframe[src*="captcha"]', '#captcha', '.captcha', 'iframe[src*="turnstile"]', '[data-cf-turnstile]'];
      result.hasCaptcha = captchaSelectors.some(s => document.querySelector(s));

      // Check login page
      result.passwordFields = document.querySelectorAll('input[type="password"]').length;
      const bodyText = (document.body?.innerText || '').toLowerCase();
      const urlLower = window.location.href.toLowerCase();
      result.isLoginPage = (result.passwordFields > 0 && document.querySelectorAll('textarea').length === 0)
        || urlLower.includes('/login') || urlLower.includes('/signin') || urlLower.includes('/sign-in')
        || (urlLower.includes('/accounts/new') && !bodyText.includes('submit'));

      // Extract ALL visible input/textarea/select elements
      const fieldSelectors = 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="password"]):not([type="checkbox"]):not([type="radio"]), textarea, select';
      const elements = document.querySelectorAll(fieldSelectors);
      
      function getLabel(el) {
        if (el.id) {
          const label = document.querySelector(`label[for="${el.id}"]`);
          if (label) return label.textContent.trim().substring(0, 80);
        }
        const parentLabel = el.closest('label');
        if (parentLabel) return parentLabel.textContent.trim().substring(0, 80);
        let prev = el.previousElementSibling;
        if (prev && ['LABEL', 'SPAN', 'P', 'DIV'].includes(prev.tagName)) {
          const t = prev.textContent.trim();
          if (t.length < 80) return t;
        }
        const parent = el.parentElement;
        if (parent) {
          const lbl = parent.querySelector('label, .label, .form-label, [class*="label"]');
          if (lbl && lbl !== el) return lbl.textContent.trim().substring(0, 80);
        }
        return '';
      }

      for (const el of elements) {
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || el.offsetWidth === 0) continue;
        
        const tag = el.tagName.toLowerCase();
        const type = el.type?.toLowerCase() || '';
        const name = el.name || '';
        const id = el.id || '';
        const placeholder = el.placeholder || '';
        const label = getLabel(el);
        const ariaLabel = el.getAttribute('aria-label') || '';
        const required = el.required || el.hasAttribute('required');
        
        // Build best selector
        let selector = '';
        if (id) selector = `#${CSS.escape(id)}`;
        else if (name) selector = `${tag}[name="${name}"]`;
        else if (placeholder) selector = `${tag}[placeholder="${placeholder}"]`;
        else {
          // Try to build a unique selector
          const parent = el.closest('form, .form, [class*="form"]');
          const siblings = (parent || document).querySelectorAll(tag + (type ? `[type="${type}"]` : ''));
          const idx = Array.from(siblings).indexOf(el);
          selector = `${tag}${type ? `[type="${type}"]` : ''}:nth-of-type(${idx + 1})`;
        }

        // Get select options
        let options = null;
        if (tag === 'select') {
          options = Array.from(el.options).filter(o => o.value).slice(0, 15).map(o => ({ value: o.value, text: o.textContent.trim() }));
        }

        result.fields.push({
          tag, type, name, id, placeholder, label, ariaLabel, required, selector, options,
          hints: [label, placeholder, name, id, ariaLabel].filter(Boolean).join(' | ')
        });
      }

      // Extract buttons
      const btns = document.querySelectorAll('button, input[type="submit"], a[class*="submit"], a[class*="btn"]');
      for (const btn of btns) {
        const style = window.getComputedStyle(btn);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const text = btn.textContent?.trim().substring(0, 50) || '';
        const type = btn.type || '';
        let selector = '';
        if (btn.id) selector = `#${CSS.escape(btn.id)}`;
        else if (type === 'submit') selector = `${btn.tagName.toLowerCase()}[type="submit"]`;
        else if (text) selector = `${btn.tagName.toLowerCase()}:has-text("${text.replace(/"/g, '\\"')}")`;
        
        if (text.length > 0 && text.length < 50) {
          result.buttons.push({ text, type, selector });
        }
      }

      // Check for checkboxes too  
      const checkboxes = document.querySelectorAll('input[type="checkbox"]');
      result.checkboxCount = Array.from(checkboxes).filter(cb => {
        const s = window.getComputedStyle(cb);
        return s.display !== 'none' && s.visibility !== 'hidden';
      }).length;

      // Check for radio buttons
      const radios = document.querySelectorAll('input[type="radio"]');
      result.radioCount = Array.from(radios).filter(r => {
        const s = window.getComputedStyle(r);
        return s.display !== 'none' && s.visibility !== 'hidden';
      }).length;

      result.hasForm = result.fields.length >= 2;
      result.textareaCount = document.querySelectorAll('textarea').length;
      
      return result;
    });

    // Take screenshot
    await page.screenshot({ path: `${SCAN_DIR}/${safeName}.png`, fullPage: false });

    // Categorize
    if (analysis.hasCaptcha) {
      console.log(`  🤖 验证码 (${analysis.fields.length} fields)`);
      results.hasCaptcha.push({ ...site, analysis });
      // Mark in DB
      db.prepare("UPDATE sites SET hasCaptcha = 1 WHERE id = ?").run(site.id);
    } else if (analysis.isLoginPage && analysis.fields.length < 3) {
      console.log(`  🔒 登录页`);
      results.needsLogin.push({ ...site, analysis });
    } else if (analysis.hasForm) {
      console.log(`  ✅ 有表单! ${analysis.fields.length} 字段, ${analysis.buttons.length} 按钮`);
      analysis.fields.forEach(f => {
        console.log(`     [${f.type || f.tag}] ${f.hints}`);
      });
      results.hasForm.push({ ...site, analysis });
    } else {
      console.log(`  ⚠ 无表单 (${analysis.fields.length} 可见字段)`);
      results.noForm.push({ ...site, analysis });
    }
    
  } catch (err) {
    console.log(`  💥 错误: ${err.message.substring(0, 80)}`);
    results.error.push({ ...site, error: err.message });
  }
  
  await page.close();
}

await browser.close();

// Summary
console.log('\n' + '='.repeat(60));
console.log('📊 扫描完成');
console.log('='.repeat(60));
console.log(`  ✅ 有表单可映射: ${results.hasForm.length}`);
console.log(`  🤖 验证码拦截: ${results.hasCaptcha.length}`);
console.log(`  🔒 需要登录: ${results.needsLogin.length}`);
console.log(`  ⚠ 无表单: ${results.noForm.length}`);
console.log(`  ❌ 死站/超时: ${results.dead.length}`);
console.log(`  💥 错误: ${results.error.length}`);

// Save detailed results
const report = {
  scanTime: new Date().toISOString(),
  summary: {
    hasForm: results.hasForm.length,
    hasCaptcha: results.hasCaptcha.length,
    needsLogin: results.needsLogin.length,
    noForm: results.noForm.length,
    dead: results.dead.length,
    error: results.error.length,
  },
  // Save the actionable ones
  formSites: results.hasForm.map(s => ({
    name: s.name,
    url: s.submitUrl || s.url,
    fields: s.analysis.fields.map(f => ({
      type: f.type || f.tag,
      selector: f.selector,
      hints: f.hints,
      required: f.required,
      options: f.options
    })),
    buttons: s.analysis.buttons,
    checkboxes: s.analysis.checkboxCount,
    radios: s.analysis.radioCount
  })),
  captchaSites: results.hasCaptcha.map(s => s.name),
  loginSites: results.needsLogin.map(s => s.name),
  deadSites: results.dead.map(s => ({ name: s.name, error: s.error })),
  noFormSites: results.noForm.map(s => s.name),
};

fs.writeFileSync(`${SCAN_DIR}/scan-report.json`, JSON.stringify(report, null, 2));
console.log(`\n📄 详细报告已保存: ${SCAN_DIR}/scan-report.json`);

// Print the actionable sites with all their fields
if (results.hasForm.length > 0) {
  console.log('\n' + '='.repeat(60));
  console.log('🎯 可生成映射的站点:');
  console.log('='.repeat(60));
  results.hasForm.forEach(s => {
    console.log(`\n[${s.name}] ${s.submitUrl || s.url}`);
    s.analysis.fields.forEach(f => {
      console.log(`  [${f.type || f.tag}] ${f.selector} → ${f.hints}`);
    });
    if (s.analysis.buttons.length) {
      console.log(`  [提交] ${s.analysis.buttons.map(b => `"${b.text}" (${b.selector})`).join(', ')}`);
    }
  });
}

// Auto-mark dead sites
const markDead = db.prepare("UPDATE sites SET status = 'inactive' WHERE id = ?");
for (const s of results.dead) {
  markDead.run(s.id);
}
console.log(`\n✅ 已标记 ${results.dead.length} 个死站为 inactive`);

db.close();
