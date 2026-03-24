/**
 * AI 自动表单识别引擎
 * 
 * 当站点没有 formMapping 配置时，自动：
 * 1. 提取页面 DOM 中的表单元素信息
 * 2. 调用 AI 分析并生成 formMapping
 * 3. 用生成的 mapping 填写表单
 * 4. 成功后缓存到数据库
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getDb } from '../db/database.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIG_PATH = path.join(__dirname, '../../config/default.json');

function getConfig() {
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
}

/**
 * 从页面中提取所有表单元素信息
 * @param {import('playwright').Page} page
 * @returns {Promise<Object>} 表单分析结果
 */
export async function extractFormInfo(page) {
  const formInfo = await page.evaluate(() => {
    const results = {
      forms: [],
      orphanFields: [],  // 不在 form 标签内的字段
      buttons: [],
      pageTitle: document.title,
      pageUrl: window.location.href
    };

    // 辅助：获取元素的可见标签文本
    function getLabel(el) {
      // 1. 关联的 <label>
      if (el.id) {
        const label = document.querySelector(`label[for="${el.id}"]`);
        if (label) return label.textContent.trim();
      }

      // 2. 父级 <label>
      const parentLabel = el.closest('label');
      if (parentLabel) {
        const text = parentLabel.textContent.trim();
        // 去掉输入框自身的文本
        return text.replace(el.value || '', '').trim();
      }

      // 3. 前面的兄弟元素（常见 label 在 input 前面）
      let prev = el.previousElementSibling;
      if (prev && ['LABEL', 'SPAN', 'P', 'DIV'].includes(prev.tagName)) {
        const text = prev.textContent.trim();
        if (text.length < 100) return text;
      }

      // 4. 父级中找最近的文本
      const parent = el.parentElement;
      if (parent) {
        const labelEl = parent.querySelector('label, .label, .form-label, [class*="label"]');
        if (labelEl && labelEl !== el) return labelEl.textContent.trim();
      }

      return '';
    }

    // 辅助：检查元素是否可见
    function isVisible(el) {
      const style = window.getComputedStyle(el);
      return style.display !== 'none'
        && style.visibility !== 'hidden'
        && style.opacity !== '0'
        && el.offsetWidth > 0;
    }

    // 辅助：获取 select 的选项
    function getSelectOptions(el) {
      return Array.from(el.options)
        .filter(opt => opt.value)
        .slice(0, 30)  // 限制数量
        .map(opt => ({ value: opt.value, text: opt.textContent.trim() }));
    }

    // 辅助：提取单个字段信息
    function extractField(el) {
      if (!isVisible(el)) return null;

      const tag = el.tagName.toLowerCase();
      const type = el.type?.toLowerCase() || '';
      const name = el.name || '';
      const id = el.id || '';
      const placeholder = el.placeholder || '';
      const label = getLabel(el);
      const required = el.required || el.hasAttribute('required');
      const ariaLabel = el.getAttribute('aria-label') || '';
      const dataAttr = el.getAttribute('data-field') || el.getAttribute('data-name') || '';

      // 跳过隐藏字段和不相关字段
      if (type === 'hidden' || type === 'csrf' || name.includes('csrf') || name.includes('token')
        || name.includes('_next') || name.includes('honeypot')) return null;

      const info = {
        tag,
        type: tag === 'select' ? 'select' : (tag === 'textarea' ? 'textarea' : type || 'text'),
        name,
        id,
        placeholder,
        label,
        ariaLabel,
        dataAttr,
        required,
        // 生成可靠的 CSS 选择器
        selector: id ? `#${CSS.escape(id)}`
          : name ? `${tag}[name="${CSS.escape(name)}"]`
            : null,
        // 内容相关标识（帮助 AI 判断字段用途）
        hints: [label, placeholder, ariaLabel, name, id, dataAttr]
          .filter(Boolean)
          .join(' | ')
      };

      if (tag === 'select') {
        info.options = getSelectOptions(el);
      }

      // contenteditable 检查
      if (el.contentEditable === 'true') {
        info.type = 'richtext';
      }

      return info;
    }

    // 收集所有表单
    const forms = document.querySelectorAll('form');
    forms.forEach((form, idx) => {
      const formData = {
        id: form.id || `form_${idx}`,
        action: form.action || '',
        method: form.method || 'get',
        fields: []
      };

      const inputs = form.querySelectorAll('input, textarea, select, [contenteditable="true"]');
      inputs.forEach(el => {
        const field = extractField(el);
        if (field) formData.fields.push(field);
      });

      // 只收集有有效字段的表单
      if (formData.fields.length > 0) {
        results.forms.push(formData);
      }
    });

    // 收集不在 form 内的字段（有些站点用 JS 处理提交）
    const allInputs = document.querySelectorAll('input, textarea, select, [contenteditable="true"]');
    allInputs.forEach(el => {
      if (!el.closest('form')) {
        const field = extractField(el);
        if (field) results.orphanFields.push(field);
      }
    });

    // 收集提交按钮
    const btnSelectors = [
      'button[type="submit"]',
      'input[type="submit"]',
      'button:not([type="button"]):not([type="reset"])',
      'a.btn, a.button',
      '[role="button"]'
    ];
    const seenBtns = new Set();
    btnSelectors.forEach(sel => {
      document.querySelectorAll(sel).forEach(btn => {
        if (seenBtns.has(btn) || !isVisible(btn)) return;
        seenBtns.add(btn);
        const text = btn.textContent.trim().toLowerCase();
        // 只收集看起来像提交的按钮
        if (text.includes('submit') || text.includes('send') || text.includes('post')
          || text.includes('add') || text.includes('create') || text.includes('save')
          || text.includes('list') || text.includes('go') || text.includes('提交')
          || text.includes('发布') || text.includes('publish') || text.includes('register')
          || text.includes('launch') || text.includes('apply') || text.includes('continue')
          || text.includes('next') || text.includes('confirm') || text.includes('proceed')
          || text.includes('upload') || text.includes('suggest') || text.includes('recommend')
          || btn.type === 'submit') {
          results.buttons.push({
            tag: btn.tagName.toLowerCase(),
            text: btn.textContent.trim(),
            type: btn.type || '',
            id: btn.id || '',
            className: btn.className || '',
            selector: btn.id ? `#${CSS.escape(btn.id)}`
              : btn.type === 'submit' ? `${btn.tagName.toLowerCase()}[type="submit"]`
                : null
          });
        }
      });
    });

    return results;
  });

  return formInfo;
}

/**
 * 调用 AI 分析表单结构，生成 formMapping
 * @param {Object} formInfo - extractFormInfo 的结果
 * @param {Object} product - 产品信息
 * @returns {Promise<Object>} formMapping
 */
export async function analyzeWithAI(formInfo, product) {
  const config = getConfig();
  const aiConfig = config.ai;

  if (!aiConfig?.apiKey) {
    throw new Error('AI 配置缺失，请在 config/default.json 中设置 ai.apiKey');
  }

  // 准备产品字段列表
  const productFields = {
    name: product.name,
    url: product.url,
    shortDesc: product.shortDesc?.substring(0, 100) + '...',
    longDesc: '(available, 500+ chars)',
    category: product.category,
    tags: product.tags,
    pricingModel: product.pricingModel,
    contactEmail: product.contactEmail,
    socialLinks: product.socialLinks
  };

  // 选择最相关的表单（最多字段的那个）
  let targetForm = null;
  if (formInfo.forms.length > 0) {
    targetForm = formInfo.forms.reduce((best, f) =>
      f.fields.length > best.fields.length ? f : best
    );
  }

  const fields = targetForm ? targetForm.fields : formInfo.orphanFields;

  if (fields.length === 0) {
    throw new Error('页面中未检测到表单字段');
  }

  const prompt = `You are a form-filling automation expert. Analyze the following form fields from a PRODUCT/TOOL SUBMISSION website and generate a formMapping JSON.

IMPORTANT CONTEXT: This is a website directory listing page where users submit their tool/product. The form should collect information ABOUT the product (name, URL, description, etc). If the page appears to be a LOGIN or REGISTRATION form (only email+password), return {"fields":[], "submitButton":"", "notes":"login page, not a submit form"}.

PAGE: ${formInfo.pageTitle} (${formInfo.pageUrl})

FORM FIELDS DETECTED (${fields.length} total):
${JSON.stringify(fields.map(f => ({
    type: f.type,
    selector: f.selector,
    hints: f.hints,
    required: f.required,
    options: f.options?.slice(0, 10)
  })), null, 2)}

SUBMIT BUTTONS:
${JSON.stringify(formInfo.buttons.map(b => ({
    text: b.text,
    selector: b.selector,
    type: b.type
  })), null, 2)}

PRODUCT DATA AVAILABLE:
${JSON.stringify(productFields, null, 2)}

TASK: Map each form field to the right product data. Focus on these CRITICAL mappings:
- Tool/product NAME field → mapTo "name" (MOST IMPORTANT)
- Website/tool URL field → mapTo "url" (MOST IMPORTANT) 
- Description/about field → mapTo "shortDesc" or "longDesc"
- Email field → mapTo "contactEmail"
- Category/type dropdown → mapTo "category"
- Tags/keywords → mapTo "tags"
- Pricing → mapTo "pricingModel"

Rules:
1. "mapTo" must be one of: name, url, shortDesc, longDesc, category, tags, pricingModel, contactEmail, twitter, github, facebook
2. For fields labeled "your name" or "submitter name" → use fixedValue "linbaolai"
3. For fields labeled "your email" or "contact email" → mapTo "contactEmail" 
4. CRITICAL: Look carefully at hints (placeholder, label, name attribute) to determine field purpose. A field with placeholder="https://..." is a URL field. A field with name="tool-name" is a name field.
5. For textarea/description fields: short ones (1-2 rows) → "shortDesc", large ones → "longDesc"
6. For category dropdowns, include an "options" mapping
7. Skip hidden fields, password fields, CAPTCHA fields
8. Use the EXACT selectors from the input
9. A valid submission form MUST have at least a name or URL field. If you can't find either, the page is probably not a submission form.
10. For the submitButton, look for buttons with text like "Submit", "Add", "Post", "Send", "List"

Return ONLY valid JSON (no markdown, no explanation):
{
  "fields": [
    { "selector": "#exact_selector", "type": "text|email|url|textarea|select|checkbox|radio|file", "mapTo": "name|url|shortDesc|longDesc|category|tags|pricingModel|contactEmail" }
  ],
  "submitButton": "button[type=\\"submit\\"]",
  "successIndicator": "",
  "notes": "brief description"
}`;

  const maxTokensParam = (aiConfig.model || '').includes('gpt-5') || (aiConfig.model || '').includes('o3') || (aiConfig.model || '').includes('o4')
    ? { max_completion_tokens: aiConfig.maxTokens || 2000 }
    : { max_tokens: aiConfig.maxTokens || 2000 };

  const response = await fetch(`${aiConfig.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${aiConfig.apiKey}`
    },
    body: JSON.stringify({
      model: aiConfig.model || 'gpt-4',
      messages: [
        { role: 'system', content: 'You are a web automation expert. Output only valid JSON. No markdown.' },
        { role: 'user', content: prompt }
      ],
      ...maxTokensParam,
      temperature: 0.3  // 低温度保证结构化输出
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`AI API 调用失败 (${response.status}): ${errText}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;

  if (!content) {
    throw new Error('AI 返回空内容');
  }

  // 记录 AI 使用量
  try {
    const db = getDb();
    const usage = data.usage || {};
    db.prepare(`
      INSERT INTO ai_usage (action, model, promptTokens, completionTokens, totalTokens, estimatedCost)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      'form_detection',
      aiConfig.model || 'gpt-4',
      usage.prompt_tokens || 0,
      usage.completion_tokens || 0,
      usage.total_tokens || 0,
      (usage.total_tokens || 0) * 0.00003 // 大概估算
    );
  } catch (e) {
    console.log('  ⚠ AI 使用量记录失败:', e.message);
  }

  // 解析 JSON
  let mapping;
  try {
    // 尝试直接解析
    mapping = JSON.parse(content);
  } catch {
    // 尝试提取 JSON 部分
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      mapping = JSON.parse(jsonMatch[0]);
    } else {
      throw new Error(`AI 返回的不是有效 JSON: ${content.substring(0, 200)}`);
    }
  }

  // 验证基本结构
  if (!mapping.fields || !Array.isArray(mapping.fields)) {
    throw new Error('AI 返回的 formMapping 缺少 fields 数组');
  }

  // 过滤掉没有有效选择器的字段
  mapping.fields = mapping.fields.filter(f => f.selector && f.mapTo);

  // 标记为 AI 生成
  mapping.autoDetected = true;
  mapping.detectedAt = new Date().toISOString();

  return mapping;
}

/**
 * 自动检测并生成表单映射（完整流程）
 * @param {import('playwright').Page} page - 已加载提交页面的 Playwright page
 * @param {Object} product - 产品数据
 * @param {Object} site - 站点数据
 * @returns {Promise<Object|null>} 生成的 formMapping，或 null
 */
export async function autoDetectForm(page, product, site) {
  console.log(`  🤖 AI 自动识别表单: ${site.name}`);

  try {
    // Step 0: Check for Google Forms (can't be automated easily)
    const currentUrl = page.url();
    if (currentUrl.includes('docs.google.com/forms') || currentUrl.includes('forms.gle/')) {
      console.log('    ⚠ Google Forms 链接，无法自动化处理');
      // Mark the site for manual handling
      try {
        const db = getDb();
        db.prepare("UPDATE sites SET notes = COALESCE(notes,'') || ' [Google Form - 需手动处理]' WHERE id = ?").run(site.id);
      } catch {}
      return null;
    }

    // Step 0b: 等待动态内容加载 (SPA/React/Vue)
    try {
      await page.waitForLoadState('networkidle', { timeout: 10000 });
    } catch { /* networkidle timeout is fine */ }
    
    // Wait specifically for form elements
    try {
      await page.waitForSelector('form, input:not([type="hidden"]), textarea, select, [contenteditable="true"]', { timeout: 8000 });
    } catch { /* no form yet, continue */ }
    
    // Multi-pass scroll to trigger lazy-loaded content
    await page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight / 3);
    });
    await new Promise(r => setTimeout(r, 1500));
    await page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight * 2 / 3);
    });
    await new Promise(r => setTimeout(r, 1500));
    await page.evaluate(() => window.scrollTo(0, 0));
    await new Promise(r => setTimeout(r, 1000));
    
    // Final wait for any newly rendered forms
    try {
      await page.waitForSelector('form, input:not([type="hidden"]), textarea', { timeout: 3000 });
    } catch { /* OK */ }

    // Step 1: 检测是否是登录页
    const pageCheck = await page.evaluate(() => {
      const url = window.location.href.toLowerCase();
      const text = document.body?.innerText?.toLowerCase() || '';
      const isLogin = url.includes('/login') || url.includes('/signin') || url.includes('/sign-in')
        || url.includes('/register') || url.includes('/signup') || url.includes('/sign-up')
        || url.includes('/account/new') || url.includes('/accounts/new');
      // Check if page content suggests login
      const loginKeywords = ['sign in', 'log in', 'create account', 'sign up', 'forgot password'];
      const submitKeywords = ['submit your', 'submit a tool', 'add your', 'list your', 'submit product'];
      const hasLoginText = loginKeywords.some(k => text.includes(k));
      const hasSubmitText = submitKeywords.some(k => text.includes(k));
      // Count field types
      const passwordFields = document.querySelectorAll('input[type="password"]').length;
      const allInputs = document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"])').length;
      const textareas = document.querySelectorAll('textarea').length;
      return { isLogin, hasLoginText, hasSubmitText, passwordFields, allInputs, textareas, url };
    });

    // If this looks like a login page, skip it
    if (pageCheck.passwordFields > 0 && pageCheck.allInputs <= 3 && pageCheck.textareas === 0) {
      console.log('    ⚠ 检测到登录页面，跳过');
      return null;
    }
    if (pageCheck.isLogin && !pageCheck.hasSubmitText) {
      console.log('    ⚠ URL 指向登录/注册页面，跳过');
      return null;
    }

    // Step 2: 提取表单信息
    console.log('    → 分析页面 DOM...');
    const formInfo = await extractFormInfo(page);

    const totalFields = formInfo.forms.reduce((sum, f) => sum + f.fields.length, 0) + formInfo.orphanFields.length;
    console.log(`    → 发现 ${formInfo.forms.length} 个表单, ${totalFields} 个字段, ${formInfo.buttons.length} 个按钮`);

    if (totalFields === 0) {
      // Try to detect what the page actually is
      const pageAnalysis = await page.evaluate(() => {
        const text = document.body?.innerText?.toLowerCase() || '';
        const url = window.location.href.toLowerCase();
        return {
          hasPaywall: text.includes('upgrade') || text.includes('pricing') || text.includes('subscribe'),
          has404: text.includes('page not found') || text.includes('404') || text.includes('not found'),
          hasLogin: text.includes('log in') || text.includes('sign in') || text.includes('create account'),
          isEmpty: text.trim().length < 50,
          textLength: text.length,
          url
        };
      });
      
      if (pageAnalysis.has404) {
        console.log('    ⚠ 页面返回 404');
      } else if (pageAnalysis.hasLogin) {
        console.log('    ⚠ 页面需要登录才能访问提交表单');
      } else if (pageAnalysis.hasPaywall) {
        console.log('    ⚠ 页面需要付费');
      } else if (pageAnalysis.isEmpty) {
        console.log('    ⚠ 页面内容为空(可能是SPA未正确加载)');
      } else {
        console.log(`    ⚠ 页面中未检测到表单字段 (文本长度: ${pageAnalysis.textLength})`);
      }
      return null;
    }

    // Step 3: 调用 AI 分析
    console.log('    → 调用 AI 分析表单结构...');
    const mapping = await analyzeWithAI(formInfo, product);
    console.log(`    ✓ AI 生成了 ${mapping.fields.length} 个字段映射`);

    // Step 4: 验证映射质量 — 真正的提交表单至少有 name 或 url 字段
    const mappedKeys = mapping.fields.map(f => f.mapTo);
    const hasCoreName = mappedKeys.includes('name') || mappedKeys.includes('url');
    if (!hasCoreName && mapping.fields.length < 3) {
      console.log(`    ⚠ 映射质量不够: 缺少 name/url 核心字段, 仅有 ${mappedKeys.join(',')}`);
      // 仍然保存但在notes中标记质量低
      mapping.notes = (mapping.notes || '') + ' [低质量映射: 缺少核心字段]';
    }

    // Step 5: 保存到数据库
    try {
      const db = getDb();
      db.prepare('UPDATE sites SET formMapping = ? WHERE id = ?')
        .run(JSON.stringify(mapping), site.id);
      console.log('    ✓ formMapping 已缓存到数据库');
    } catch (e) {
      console.log('    ⚠ 缓存保存失败:', e.message);
    }

    return mapping;

  } catch (err) {
    console.log(`    ❌ AI 识别失败: ${err.message}`);
    return null;
  }
}

/**
 * 手动触发站点表单扫描（从 API 调用）
 * @param {string} siteId
 * @param {Object} config - 浏览器配置
 * @returns {Promise<Object>} 扫描结果
 */
export async function scanSiteForm(siteId, config = {}) {
  const db = getDb();
  const site = db.prepare('SELECT * FROM sites WHERE id = ?').get(siteId);
  if (!site) throw new Error('站点不存在');
  if (!site.submitUrl) throw new Error('站点没有配置提交 URL');

  // 获取产品（使用第一个产品作为参考）
  const product = db.prepare('SELECT * FROM products LIMIT 1').get();
  if (!product) throw new Error('没有产品数据');

  // 启动浏览器
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({
    headless: config.browser?.headless !== false,
    proxy: config.proxy?.enabled ? {
      server: `${config.proxy.type || 'http'}://${config.proxy.host}:${config.proxy.port}`
    } : undefined
  });

  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      locale: 'en-US'
    });
    context.setDefaultTimeout(30000);
    context.setDefaultNavigationTimeout(60000);

    const page = await context.newPage();
    
    try {
      await page.goto(site.submitUrl, { waitUntil: 'networkidle' });
    } catch {
      // networkidle 超时后 fallback
      console.log(`  ⚠ networkidle 超时，继续分析...`);
    }
    await new Promise(r => setTimeout(r, 5000)); // 等待 JS 渲染

    // 滚动页面以触发懒加载
    await page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight / 2);
    });
    await new Promise(r => setTimeout(r, 1000));

    // 提取表单信息
    const formInfo = await extractFormInfo(page);

    // 调用 AI 分析
    const mapping = await analyzeWithAI(formInfo, product);

    // 保存
    db.prepare('UPDATE sites SET formMapping = ? WHERE id = ?')
      .run(JSON.stringify(mapping), site.id);

    await page.close();
    await context.close();

    return {
      success: true,
      formInfo: {
        formsCount: formInfo.forms.length,
        fieldsCount: formInfo.forms.reduce((s, f) => s + f.fields.length, 0) + formInfo.orphanFields.length,
        buttonsCount: formInfo.buttons.length
      },
      mapping
    };

  } finally {
    await browser.close();
  }
}
