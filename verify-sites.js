// Site URL Verifier & Form Auto-Detector
// Uses Playwright to visit each site and check if the submit form exists
import { chromium } from 'playwright';
import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const db = new Database(path.join(__dirname, 'data/database.sqlite'));

const screenshotDir = path.join(__dirname, 'data/site-verify');
if (!fs.existsSync(screenshotDir)) fs.mkdirSync(screenshotDir, { recursive: true });

async function verifySites() {
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  });
  context.setDefaultTimeout(15000);
  context.setDefaultNavigationTimeout(20000);

  const sites = db.prepare("SELECT * FROM sites WHERE status = 'active'").all();
  console.log(`\n🔍 验证 ${sites.length} 个可用站点的提交URL...\n`);

  const results = [];

  for (const site of sites) {
    const url = site.submitUrl || site.url;
    console.log(`\n━━━ ${site.name} ━━━`);
    console.log(`  URL: ${url}`);

    const page = await context.newPage();
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await page.waitForTimeout(3000); // Wait for JS rendering

      // Take screenshot
      const safeName = site.name.replace(/[^a-zA-Z0-9]/g, '_');
      await page.screenshot({ path: path.join(screenshotDir, `${safeName}.png`), fullPage: false });

      // Check page status
      const title = await page.title();
      const pageUrl = page.url();

      // Check for 404/error pages
      const bodyText = await page.textContent('body').catch(() => '');
      const is404 = /404|not found|page not found/i.test(title) || /404|not found|page not found/i.test(bodyText.substring(0, 500));
      const isError = /error|500|502|520|503/i.test(title) || /server error|error 5\d\d/i.test(bodyText.substring(0, 500));

      if (is404 || isError) {
        console.log(`  ❌ 页面错误: ${is404 ? '404' : 'Server Error'}`);
        results.push({ name: site.name, status: 'error', reason: is404 ? '404' : 'Server Error' });
        await page.close();
        continue;
      }

      // Auto-detect form fields
      const formData = await page.evaluate(() => {
        const fields = [];
        
        // Find all text inputs
        document.querySelectorAll('input[type="text"], input[type="url"], input[type="email"], input:not([type])').forEach(el => {
          if (el.offsetParent === null) return; // skip hidden
          const info = {
            tag: 'input',
            type: el.type || 'text',
            id: el.id,
            name: el.name,
            placeholder: el.placeholder,
            label: '',
            className: el.className.substring(0, 80),
            selector: el.id ? `#${el.id}` : el.name ? `input[name="${el.name}"]` : ''
          };
          // Find label
          if (el.id) {
            const label = document.querySelector(`label[for="${el.id}"]`);
            if (label) info.label = label.textContent.trim();
          }
          if (!info.label) {
            const parent = el.closest('.form-group, .field, .input-group, div');
            if (parent) {
              const label = parent.querySelector('label');
              if (label) info.label = label.textContent.trim();
            }
          }
          fields.push(info);
        });

        // Find all textareas
        document.querySelectorAll('textarea').forEach(el => {
          if (el.offsetParent === null) return;
          fields.push({
            tag: 'textarea',
            type: 'textarea',
            id: el.id,
            name: el.name,
            placeholder: el.placeholder,
            label: '',
            selector: el.id ? `#${el.id}` : el.name ? `textarea[name="${el.name}"]` : 'textarea'
          });
        });

        // Find all selects
        document.querySelectorAll('select').forEach(el => {
          if (el.offsetParent === null) return;
          const options = Array.from(el.options).map(o => o.text).slice(0, 10);
          fields.push({
            tag: 'select',
            type: 'select',
            id: el.id,
            name: el.name,
            options,
            selector: el.id ? `#${el.id}` : el.name ? `select[name="${el.name}"]` : 'select'
          });
        });

        // Find submit buttons
        const submitBtns = [];
        document.querySelectorAll('button[type="submit"], input[type="submit"], button').forEach(el => {
          if (el.offsetParent === null) return;
          const text = el.textContent?.trim() || el.value || '';
          if (/submit|send|提交|add|post/i.test(text)) {
            submitBtns.push({
              tag: el.tagName.toLowerCase(),
              text: text.substring(0, 50),
              id: el.id,
              type: el.type,
              selector: el.id ? `#${el.id}` : `button:has-text("${text.substring(0, 30)}")`
            });
          }
        });

        // Check for captcha
        const hasCaptcha = !!(
          document.querySelector('iframe[src*="recaptcha"]') ||
          document.querySelector('iframe[src*="hcaptcha"]') ||
          document.querySelector('.g-recaptcha') ||
          document.querySelector('.h-captcha') ||
          document.querySelector('.cf-turnstile') ||
          document.querySelector('[data-sitekey]')
        );

        return { fields, submitBtns, hasCaptcha, formCount: document.querySelectorAll('form').length };
      });

      if (formData.fields.length === 0) {
        console.log(`  ⚠ 未检测到表单字段`);
        console.log(`    页面标题: ${title}`);
        console.log(`    表单数量: ${formData.formCount}`);
        results.push({ name: site.name, status: 'no_form', title });
      } else {
        console.log(`  ✅ 检测到 ${formData.fields.length} 个字段, ${formData.submitBtns.length} 个提交按钮`);
        console.log(`    验证码: ${formData.hasCaptcha ? '有' : '无'}`);
        formData.fields.forEach(f => {
          console.log(`    📝 [${f.type}] ${f.label || f.placeholder || f.name || f.id || '(unknown)'} → ${f.selector}`);
        });
        formData.submitBtns.forEach(b => {
          console.log(`    🔘 提交: "${b.text}" → ${b.selector}`);
        });
        results.push({ 
          name: site.name, 
          status: 'has_form',
          fields: formData.fields,
          submitBtns: formData.submitBtns,
          hasCaptcha: formData.hasCaptcha
        });
      }
    } catch (err) {
      console.log(`  ❌ 访问失败: ${err.message.substring(0, 100)}`);
      results.push({ name: site.name, status: 'failed', reason: err.message.substring(0, 100) });
    }
    await page.close();
  }

  await browser.close();

  // Summary
  console.log('\n\n══════════════════════════════════════');
  console.log('           验证结果总结');
  console.log('══════════════════════════════════════\n');

  const hasForm = results.filter(r => r.status === 'has_form');
  const noForm = results.filter(r => r.status === 'no_form');
  const errors = results.filter(r => r.status === 'error' || r.status === 'failed');

  console.log(`  ✅ 有表单: ${hasForm.length} 个站点`);
  hasForm.forEach(r => console.log(`     • ${r.name} (${r.fields.length} 字段${r.hasCaptcha ? ', 有验证码' : ''})`));

  console.log(`\n  ⚠ 无表单: ${noForm.length} 个站点`);
  noForm.forEach(r => console.log(`     • ${r.name}`));

  console.log(`\n  ❌ 错误/不可用: ${errors.length} 个站点`);
  errors.forEach(r => console.log(`     • ${r.name}: ${r.reason || ''}`));

  // Save results
  fs.writeFileSync(path.join(screenshotDir, 'verify-results.json'), JSON.stringify(results, null, 2));
  console.log('\n📁 详细结果已保存到 data/site-verify/verify-results.json');

  db.close();
}

verifySites().catch(console.error);
