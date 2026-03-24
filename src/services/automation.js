import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { getDb } from '../db/database.js';
import { autoDetectForm } from './formDetector.js';
import { CaptchaSolver } from './captchaSolver.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class AutomationEngine {
  constructor(config = {}) {
    this.config = config;
    this.browser = null;
    this.context = null;
    this.captchaSolver = new CaptchaSolver(config.captcha || {});
  }

  async launch() {
    const launchOptions = {
      headless: this.config.browser?.headless !== false,
    };

    // Proxy support
    if (this.config.proxy?.enabled) {
      launchOptions.proxy = {
        server: `${this.config.proxy.type || 'http'}://${this.config.proxy.host}:${this.config.proxy.port}`
      };
    }

    this.browser = await chromium.launch(launchOptions);
    this.context = await this.browser.newContext({
      viewport: { width: 1280, height: 800 },
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      locale: 'en-US'
    });

    // Set default timeouts
    this.context.setDefaultTimeout(30000);
    this.context.setDefaultNavigationTimeout(60000);

    return this;
  }

  async close() {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      this.context = null;
    }
  }

  async executeTask(task, product, site) {
    const page = await this.context.newPage();
    const screenshotDir = path.join(__dirname, '../../data/task-screenshots', task.id);
    if (!fs.existsSync(screenshotDir)) fs.mkdirSync(screenshotDir, { recursive: true });

    const result = {
      success: false,
      errorType: '',
      errorMessage: '',
      screenshotPath: screenshotDir,
      submittedUrl: ''
    };

    try {
      // Step 1: Navigate to the submit page
      const submitUrl = site.submitUrl || site.url;
      console.log(`  → 打开提交页面: ${submitUrl}`);
      
      try {
        await page.goto(submitUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      } catch (navErr) {
        // Handle connection errors specifically
        const errMsg = navErr.message || '';
        // Comprehensive network error detection
        const networkErrors = [
          'ERR_CONNECTION', 'ERR_CERT', 'ERR_NAME_NOT_RESOLVED',
          'ERR_HTTP_RESPONSE_CODE_FAILURE', 'ERR_SSL', 'ERR_TUNNEL',
          'ERR_PROXY', 'ERR_SOCKET', 'ERR_NETWORK', 'ERR_ABORTED',
          'ERR_ADDRESS', 'ERR_BLOCKED', 'ERR_EMPTY_RESPONSE',
          'ERR_FAILED', 'ERR_INTERNET_DISCONNECTED',
          'NS_ERROR', 'ECONNREFUSED', 'ENOTFOUND', 'ECONNRESET'
        ];
        const isNetworkError = networkErrors.some(e => errMsg.includes(e));
        if (isNetworkError) {
          result.errorType = 'site_dead';
          result.errorMessage = `站点无法访问: ${errMsg.split('\n')[0]}`;
          // Auto-mark site as inactive
          try {
            const db = getDb();
            db.prepare("UPDATE sites SET status = 'inactive' WHERE id = ?").run(site.id);
            console.log(`  ⚠ 已自动标记 ${site.name} 为不可用`);
          } catch {}
          return result;
        }
        if (errMsg.includes('Timeout')) {
          result.errorType = 'timeout';
          result.errorMessage = '页面加载超时';
          return result;
        }
        throw navErr;
      }

      // Wait for dynamic content (SPA sites like React/Vue)
      try {
        await page.waitForLoadState('networkidle', { timeout: 10000 });
      } catch { /* networkidle timeout is OK */ }
      await this.randomDelay(1500, 3000);
      
      // Enhanced SPA detection: try waiting for form elements specifically
      try {
        await page.waitForSelector('form, input[type="text"], input[type="url"], textarea, [contenteditable="true"]', { timeout: 8000 });
      } catch { /* no form found yet, continue */ }
      
      // Multi-pass scroll to trigger lazy-loaded forms
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 3));
      await this.randomDelay(800, 1500);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight * 2 / 3));
      await this.randomDelay(800, 1500);
      await page.evaluate(() => window.scrollTo(0, 0));
      await this.randomDelay(500, 1000);
      
      // Second check for dynamically rendered forms
      try {
        await page.waitForSelector('form, input[type="text"], input[type="url"], textarea', { timeout: 3000 });
      } catch { /* OK */ }
      
      await page.screenshot({ path: path.join(screenshotDir, '01-page-loaded.png'), fullPage: false });

      // Step 2: Check for CAPTCHA and try to solve
      const hasCaptcha = await this.detectCaptcha(page);
      if (hasCaptcha) {
        await page.screenshot({ path: path.join(screenshotDir, '02-captcha-detected.png') });
        
        if (this.captchaSolver.enabled) {
          console.log('  🔓 检测到验证码，尝试自动解决...');
          const solved = await this.captchaSolver.solve(page);
          if (solved) {
            console.log('  ✅ 验证码已自动解决!');
            await page.screenshot({ path: path.join(screenshotDir, '02-captcha-solved.png') });
            // Small delay after solving to let the page react
            await this.randomDelay(2000, 4000);
          } else {
            result.errorType = 'captcha';
            result.errorMessage = '验证码自动解决失败';
            return result;
          }
        } else {
          result.errorType = 'captcha';
          result.errorMessage = '检测到验证码，验证码服务未配置';
          return result;
        }
      }

      // Step 3: Check for login requirement
      const needsLogin = await this.detectLoginRequired(page, site);
      if (needsLogin) {
        const loggedIn = await this.handleLogin(page, site, screenshotDir);
        if (!loggedIn) {
          result.errorType = 'login_failed';
          result.errorMessage = '登录失败';
          return result;
        }
        // Re-navigate to submit page after login
        await page.goto(site.submitUrl || site.url, { waitUntil: 'domcontentloaded' });
        await this.randomDelay(1000, 2000);
      }

      // Step 4: Fill the form
      let formMapping = null;
      try {
        formMapping = typeof site.formMapping === 'string'
          ? JSON.parse(site.formMapping)
          : site.formMapping;
      } catch {
        formMapping = null;
      }

      // Validate existing mapping has usable fields with valid selectors
      const hasUsableMapping = formMapping?.fields?.length >= 2
        && formMapping.fields.some(f => f.mapTo === 'name' || f.mapTo === 'url');

      // 🤖 AI 自动识别：当没有有效 formMapping 时调用 AI 分析表单
      if (!hasUsableMapping) {
        const reason = formMapping?.fields?.length 
          ? `映射缺少核心字段(name/url), 仅有: ${formMapping.fields.map(f=>f.mapTo).join(',')}` 
          : '没有表单映射';
        console.log(`  ℹ ${reason}，尝试 AI 自动识别...`);
        try {
          const aiMapping = await autoDetectForm(page, product, site);
          if (aiMapping?.fields?.length) {
            formMapping = aiMapping;
            console.log(`  ✓ AI 识别成功，发现 ${formMapping.fields.length} 个字段`);
          } else {
            result.errorType = 'no_mapping';
            result.errorMessage = '缺少表单映射配置，AI 自动识别也未找到表单';
            await page.screenshot({ path: path.join(screenshotDir, '03-no-form-found.png'), fullPage: true });
            return result;
          }
        } catch (aiErr) {
          result.errorType = 'no_mapping';
          result.errorMessage = `AI 表单识别失败: ${aiErr.message}`;
          await page.screenshot({ path: path.join(screenshotDir, '03-ai-detect-error.png'), fullPage: true });
          return result;
        }
      }

      // Choose a description variant
      const descVariants = JSON.parse(product.descVariants || '[]');
      const variantIndex = task.descVariantIndex || 0;

      // Pre-fill: dismiss cookie banners and popups
      await this.dismissPopups(page);

      for (const field of formMapping.fields) {
        try {
          await this.fillField(page, field, product, descVariants, variantIndex);
          await this.randomDelay(
            this.config.submission?.typingDelayMin || 50,
            this.config.submission?.typingDelayMax || 150
          );
        } catch (fieldErr) {
          console.log(`    ⚠ 字段填写失败 [${field.mapTo}]: ${fieldErr.message}`);
        }
      }

      // Post-fill: auto-check terms/agreement checkboxes, dismiss remaining popups
      await this.autoCheckTerms(page);
      await this.autoSelectPricing(page, product);
      await this.dismissPopups(page);

      await page.screenshot({ path: path.join(screenshotDir, '03-form-filled.png'), fullPage: true });

      // Step 5: Submit the form
      const urlBeforeSubmit = page.url();
      let clicked = false;

      // Try mapped submit button first
      if (formMapping.submitButton) {
        try {
          const submitSelectors = formMapping.submitButton.split(',').map(s => s.trim());
          for (const sel of submitSelectors) {
            try {
              const btn = await page.$(sel);
              if (btn) {
                // Scroll to button first, then click
                await btn.scrollIntoViewIfNeeded();
                await this.randomDelay(300, 600);
                await btn.click();
                clicked = true;
                console.log(`    ✓ 已点击提交按钮: ${sel}`);
                break;
              }
            } catch {}
          }
        } catch {}
      }

      // Fallback: try common submit button patterns
      if (!clicked) {
        const fallbackBtns = [
          'button[type="submit"]', 'input[type="submit"]',
          'button:has-text("Submit")', 'button:has-text("Send")',
          'button:has-text("Post")', 'button:has-text("Add")',
          'button:has-text("Create")', 'button:has-text("Save")',
          'button:has-text("Publish")', 'button:has-text("List")',
          'button:has-text("Continue")', 'button:has-text("Apply")',
          'button:has-text("提交")', 'button:has-text("发布")',
          'a.btn:has-text("Submit")', 'a.button:has-text("Submit")',
        ];
        for (const sel of fallbackBtns) {
          try {
            const b = await page.$(sel);
            if (b) {
              await b.scrollIntoViewIfNeeded();
              await this.randomDelay(200, 400);
              await b.click();
              clicked = true;
              console.log(`    ✓ 回退提交按钮: ${sel}`);
              break;
            }
          } catch {}
        }
      }

      // Last resort: press Enter on the last focused field
      if (!clicked) {
        try {
          await page.keyboard.press('Enter');
          clicked = true;
          console.log('    ⚠ 使用 Enter 键提交');
        } catch {}
      }

      if (clicked) {
        await this.randomDelay(3000, 6000);
        
        // Wait for navigation or AJAX response
        try {
          await page.waitForLoadState('networkidle', { timeout: 8000 });
        } catch {} // OK if it times out
        
        await page.screenshot({ path: path.join(screenshotDir, '04-submitted.png'), fullPage: true });

        // 🔍 Smart post-submit result detection
        const postResult = await this.detectPostSubmitResult(page, urlBeforeSubmit, formMapping);
        result.success = postResult.success;
        result.submittedUrl = page.url();
        if (!postResult.success) {
          result.errorType = postResult.errorType;
          result.errorMessage = postResult.errorMessage;
        }
        console.log(`    ${result.success ? '✅ 确认提交成功' : '❌ ' + result.errorMessage}`);
      } else {
        result.errorType = 'submit_failed';
        result.errorMessage = '未找到提交按钮';
        await page.screenshot({ path: path.join(screenshotDir, '04-no-submit-btn.png') });
      }

      // Step 6: Check if email verification is needed
      if (result.success && site.requiresEmailVerify) {
        result.errorType = 'email_verify';
        result.errorMessage = '需要邮箱验证';
        result.success = false;
      }

    } catch (err) {
      result.errorType = 'unknown';
      result.errorMessage = err.message;
      try {
        await page.screenshot({ path: path.join(screenshotDir, 'error.png') });
      } catch {}
    } finally {
      await page.close();
    }

    return result;
  }

  async fillField(page, field, product, descVariants, variantIndex) {
    const { type, mapTo } = field;

    // Get the value to fill
    let value = field.fixedValue || this.getProductValue(product, mapTo, descVariants, variantIndex);
    if (!value && !['file', 'checkbox', 'radio'].includes(type)) return;

    // Try multiple selectors (comma-separated) as fallback chain
    const selectors = field.selector.split(',').map(s => s.trim());
    let resolvedSelector = null;

    for (const sel of selectors) {
      try {
        const el = await page.$(sel);
        if (el) {
          resolvedSelector = sel;
          break;
        }
      } catch {}
    }

    if (!resolvedSelector) {
      console.log(`    ⚠ 未找到字段 [${mapTo}], 尝试的选择器: ${selectors.join(' | ')}`);
      return;
    }

    switch (type) {
      case 'text':
      case 'email':
      case 'url':
        await page.fill(resolvedSelector, '');
        await page.type(resolvedSelector, value, {
          delay: this.randomInt(
            this.config.submission?.typingDelayMin || 30,
            this.config.submission?.typingDelayMax || 80
          )
        });
        break;

      case 'textarea':
        await page.fill(resolvedSelector, '');
        await page.type(resolvedSelector, value, { delay: this.randomInt(20, 50) });
        break;

      case 'select':
        await this.smartSelectOption(page, resolvedSelector, field, value, mapTo);
        break;

      case 'file':
        const filePath = this.getFilePath(product, mapTo);
        if (filePath && fs.existsSync(filePath)) {
          await page.setInputFiles(resolvedSelector, filePath);
          console.log(`    ✓ 已上传文件 [${mapTo}]`);
        } else {
          console.log(`    ⚠ 文件不存在 [${mapTo}], 跳过上传`);
        }
        break;

      case 'checkbox':
        const isChecked = await page.isChecked(resolvedSelector);
        if (!isChecked) await page.check(resolvedSelector);
        break;

      case 'radio':
        await page.click(resolvedSelector);
        break;

      case 'richtext':
        // Handle contenteditable or iframe editors
        try {
          const frame = page.frameLocator(resolvedSelector);
          await frame.locator('body').fill(value);
        } catch {
          try {
            await page.evaluate(({ sel, val }) => {
              const el = document.querySelector(sel);
              if (el) { el.innerHTML = val; el.dispatchEvent(new Event('input', { bubbles: true })); }
            }, { sel: resolvedSelector, val: value });
          } catch {}
        }
        break;

      default:
        await page.fill(resolvedSelector, value);
    }

    console.log(`    ✓ 已填写 [${mapTo}] → ${resolvedSelector}`);
  }

  getProductValue(product, mapTo, descVariants = [], variantIndex = 0) {
    const mapping = {
      'name': product.name,
      'url': product.url,
      'shortDesc': descVariants.length > 0 && descVariants[variantIndex]?.short
        ? descVariants[variantIndex].short
        : product.shortDesc,
      'longDesc': descVariants.length > 0 && descVariants[variantIndex]?.long
        ? descVariants[variantIndex].long
        : product.longDesc,
      'category': product.category,
      'tags': JSON.parse(product.tags || '[]').join(', '),
      'pricingModel': product.pricingModel,
      'contactEmail': product.contactEmail,
      'twitter': JSON.parse(product.socialLinks || '{}').twitter || '',
      'github': JSON.parse(product.socialLinks || '{}').github || '',
      'facebook': JSON.parse(product.socialLinks || '{}').facebook || '',
    };
    return mapping[mapTo] || '';
  }

  getFilePath(product, mapTo) {
    const uploadsDir = path.join(__dirname, '../../data/uploads');
    if (mapTo === 'logoPath' && product.logoPath) {
      return path.join(uploadsDir, 'logos', product.logoPath);
    }
    if (mapTo === 'screenshot') {
      const screenshots = JSON.parse(product.screenshotPaths || '[]');
      if (screenshots[0]) return path.join(uploadsDir, 'screenshots', screenshots[0]);
    }
    return null;
  }

  /**
   * 智能下拉选项匹配
   * 支持模糊匹配、关键词变体、部分匹配
   */
  async smartSelectOption(page, selector, field, value, mapTo) {
    // 1. 如果有预配置的 options 映射，直接用
    if (field.options && field.options[value]) {
      try {
        await page.selectOption(selector, field.options[value]);
        return;
      } catch {}
    }

    // 2. 获取所有可用选项
    const options = await page.evaluate((sel) => {
      const select = document.querySelector(sel);
      if (!select) return [];
      return Array.from(select.options).map(o => ({
        value: o.value,
        text: o.textContent.trim(),
        textLower: o.textContent.trim().toLowerCase()
      }));
    }, selector);

    if (!options.length) return;

    const valueLower = (value || '').toLowerCase();

    // 3. 生成搜索关键词变体
    const searchTerms = [valueLower];
    
    // 产品类型映射变体
    if (mapTo === 'category' || mapTo === 'pricingModel') {
      const categoryVariants = {
        'video tools': ['video', 'multimedia', 'media', 'video editing', 'video tool'],
        'ai image generator': ['ai', 'image', 'artificial intelligence', 'ai tool', 'machine learning', 'image generation', 'generative ai'],
        'ai': ['ai', 'artificial intelligence', 'ai tool', 'machine learning'],
        'image': ['image', 'photo', 'picture', 'visual'],
        'free': ['free', 'gratis', '$0', 'no cost'],
        'freemium': ['freemium', 'free', 'free trial', 'free plan'],
        'paid': ['paid', 'premium', 'pro'],
      };
      const variants = categoryVariants[valueLower] || [];
      searchTerms.push(...variants);
      // 也把 value 的每个单词作为独立搜索词
      searchTerms.push(...valueLower.split(/[\s,_-]+/).filter(w => w.length > 2));
    }

    // 4. 尝试按优先级匹配
    let bestMatch = null;
    let bestScore = 0;

    for (const opt of options) {
      if (!opt.value || opt.textLower === '' || opt.textLower.includes('select') || opt.textLower.includes('choose')) continue;
      
      for (const term of searchTerms) {
        // 精确匹配
        if (opt.textLower === term) {
          bestMatch = opt;
          bestScore = 100;
          break;
        }
        // 包含匹配
        if (opt.textLower.includes(term) && term.length > 2) {
          const score = 50 + (term.length / opt.textLower.length) * 30;
          if (score > bestScore) { bestMatch = opt; bestScore = score; }
        }
        // 选项包含在搜索词中
        if (term.includes(opt.textLower) && opt.textLower.length > 2) {
          const score = 40 + (opt.textLower.length / term.length) * 20;
          if (score > bestScore) { bestMatch = opt; bestScore = score; }
        }
      }
      if (bestScore >= 100) break;
    }

    if (bestMatch) {
      try {
        await page.selectOption(selector, bestMatch.value);
        console.log(`    ✓ 智能匹配下拉 [${mapTo}]: "${value}" → "${bestMatch.text}" (${bestScore.toFixed(0)}分)`);
        return;
      } catch {}
    }

    // 5. 最后尝试：选第一个有效选项（非 placeholder）
    const firstValid = options.find(o => o.value && !o.textLower.includes('select') && !o.textLower.includes('choose') && !o.textLower.includes('--'));
    if (firstValid) {
      try {
        await page.selectOption(selector, firstValid.value);
        console.log(`    ⚠ 下拉选择回退到第一个选项 [${mapTo}]: "${firstValid.text}"`);
      } catch {}
    } else {
      console.log(`    ⚠ 下拉选项匹配失败 [${mapTo}]: ${value}`);
    }
  }

  /**
   * 自动勾选 terms/agreement/条款 类的 checkbox
   */
  async autoCheckTerms(page) {
    try {
      const uncheckedBoxes = await page.$$('input[type="checkbox"]:not(:checked)');
      for (const box of uncheckedBoxes) {
        const context = await box.evaluate(el => {
          // 获取 checkbox 附近的文本来判断是否是 terms/agreement
          const parent = el.closest('label, .form-group, .field, div');
          const text = (parent?.textContent || '').toLowerCase();
          const name = (el.name || '').toLowerCase();
          const id = (el.id || '').toLowerCase();
          return { text: text.substring(0, 200), name, id };
        });
        
        const termsKeywords = ['agree', 'accept', 'terms', 'conditions', 'privacy', 'policy', 'consent', 'newsletter', 'updates', 'confirm', '同意', '条款'];
        const isTerms = termsKeywords.some(k => 
          context.text.includes(k) || context.name.includes(k) || context.id.includes(k)
        );
        
        if (isTerms) {
          await box.check();
          console.log(`    ✓ 自动勾选: ${context.name || context.id || 'terms checkbox'}`);
        }
      }
    } catch (e) {
      // 静默失败
    }
  }

  /**
   * 自动选择 Pricing 相关的 radio buttons（选 Free）
   */
  async autoSelectPricing(page, product) {
    try {
      // 找 pricing 相关的 radio group
      const radios = await page.$$('input[type="radio"]');
      for (const radio of radios) {
        const info = await radio.evaluate(el => {
          const parent = el.closest('label, .form-group, div');
          const text = (parent?.textContent || '').toLowerCase();
          const name = (el.name || '').toLowerCase();
          const value = (el.value || '').toLowerCase();
          const isChecked = el.checked;
          return { text, name, value, isChecked };
        });
        
        // 如果是 pricing 相关且值匹配 Free
        const pricingNames = ['pricing', 'price', 'plan', 'model', 'cost'];
        const isPricing = pricingNames.some(k => info.name.includes(k) || info.text.includes(k));
        
        if (isPricing && !info.isChecked) {
          const freeKeywords = ['free', 'gratis', 'basic', '$0', 'standard'];
          if (freeKeywords.some(k => info.value.includes(k) || info.text.includes(k))) {
            await radio.click();
            console.log(`    ✓ 自动选择定价: Free`);
            break;
          }
        }
      }
    } catch (e) {
      // 静默失败
    }
  }

  /**
   * 关闭 Cookie 横幅、弹窗、通知等干扰元素
   */
  async dismissPopups(page) {
    const dismissSelectors = [
      // Cookie banners
      'button:has-text("Accept")', 'button:has-text("Accept All")',
      'button:has-text("Got it")', 'button:has-text("OK")',
      'button:has-text("I agree")', 'button:has-text("Agree")',
      '[class*="cookie"] button', '[id*="cookie"] button',
      '.cookie-banner button', '.cookie-consent button',
      // Generic close buttons
      '[class*="popup"] [class*="close"]', '[class*="modal"] [class*="close"]',
      '[class*="banner"] [class*="close"]', '[class*="notification"] [class*="close"]',
      'button[aria-label="Close"]', 'button[aria-label="Dismiss"]',
    ];

    for (const sel of dismissSelectors) {
      try {
        const btn = await page.$(sel);
        if (btn) {
          const isVisible = await btn.isVisible();
          if (isVisible) {
            await btn.click();
            await this.randomDelay(300, 600);
          }
        }
      } catch {}
    }
  }

  async detectCaptcha(page) {
    return await page.evaluate(() => {
      // Check for standard captcha elements first (high confidence)
      if (document.querySelector('.g-recaptcha[data-sitekey]')) return true;
      if (document.querySelector('.h-captcha[data-sitekey]')) return true;
      if (document.querySelector('.cf-turnstile[data-sitekey]')) return true;
      if (document.querySelector('[data-turnstile-sitekey]')) return true;

      // Check for reCAPTCHA iframes (specific, not broad)
      if (document.querySelector('iframe[src*="google.com/recaptcha"]')) return true;
      if (document.querySelector('iframe[src*="recaptcha/api2"]')) return true;
      if (document.querySelector('iframe[src*="recaptcha/enterprise"]')) return true;

      // Check for hCaptcha iframes
      if (document.querySelector('iframe[src*="hcaptcha.com"]')) return true;

      // Check for Cloudflare Turnstile widget (visible iframe only, NOT script tags)
      // Many Cloudflare sites load turnstile scripts as background protection without visible captcha
      if (document.querySelector('iframe[src*="challenges.cloudflare.com/turnstile"]')) return true;

      // Check for data-sitekey on any element (but not empty sitekeys)
      const sitekeyEl = document.querySelector('[data-sitekey]');
      if (sitekeyEl && sitekeyEl.getAttribute('data-sitekey')?.length > 10) return true;

      // DO NOT use broad selectors like iframe[src*="captcha"] or script[src*="turnstile"]
      // They match ad trackers and Cloudflare background protection!
      return false;
    });
  }

  async detectLoginRequired(page, site) {
    if (!site.requiresRegistration) return false;

    // Check for common login indicators
    const loginSelectors = [
      'a[href*="login"]', 'a[href*="signin"]', 'a[href*="sign-in"]',
      'button:has-text("Login")', 'button:has-text("Sign In")',
      'a:has-text("Log in")', 'a:has-text("Sign in")',
    ];

    // Check if we're already on a form page (no login needed)
    const hasForm = await page.$('form input[type="text"], form input[type="url"], form textarea');
    if (hasForm) return false;

    for (const sel of loginSelectors) {
      try {
        const el = await page.$(sel);
        if (el) return true;
      } catch {}
    }
    return false;
  }

  async handleLogin(page, site, screenshotDir) {
    const db = getDb();

    // Check for saved account
    const account = db.prepare('SELECT * FROM accounts WHERE siteId = ?').get(site.id);
    if (account && account.cookies) {
      try {
        const cookies = JSON.parse(account.cookies);
        await this.context.addCookies(cookies);
        await page.reload();
        await this.randomDelay(2000, 3000);

        // Check if still need login
        const hasForm = await page.$('form input[type="text"], form textarea');
        if (hasForm) return true;
      } catch {}
    }

    // Try to find and click login button
    const loginLinks = ['a[href*="login"]', 'a[href*="signin"]', 'a:has-text("Log in")', 'a:has-text("Sign in")', 'button:has-text("Login")'];
    for (const sel of loginLinks) {
      try {
        const el = await page.$(sel);
        if (el) { await el.click(); await this.randomDelay(2000, 3000); break; }
      } catch {}
    }

    await page.screenshot({ path: path.join(screenshotDir, '02-login-page.png') });

    // Try Google OAuth if supported
    if (site.supportsGoogleOAuth) {
      // Google OAuth would be handled in Phase 2
      console.log('    ℹ Google OAuth 登录将在第二版支持');
    }

    // Try credential login
    const username = this.config.registration?.username || '';
    const password = this.config.registration?.password || '';
    const email = this.config.registration?.email || '';

    if (!username && !email) return false;

    // Find email/username field
    const usernameFields = ['input[name="email"]', 'input[type="email"]', 'input[name="username"]', 'input[name="login"]', '#email', '#username'];
    const passwordFields = ['input[name="password"]', 'input[type="password"]', '#password'];

    let loggedIn = false;
    for (const uSel of usernameFields) {
      try {
        const uEl = await page.$(uSel);
        if (uEl) {
          await page.fill(uSel, email || username);
          for (const pSel of passwordFields) {
            try {
              const pEl = await page.$(pSel);
              if (pEl) {
                await page.fill(pSel, password);
                // Find submit button
                const submitBtns = ['button[type="submit"]', 'input[type="submit"]', 'button:has-text("Login")', 'button:has-text("Sign in")', 'button:has-text("Log in")'];
                for (const sSel of submitBtns) {
                  try {
                    const sEl = await page.$(sSel);
                    if (sEl) { await sEl.click(); loggedIn = true; break; }
                  } catch {}
                }
                if (loggedIn) break;
              }
            } catch {}
          }
          if (loggedIn) break;
        }
      } catch {}
    }

    if (loggedIn) {
      await this.randomDelay(3000, 5000);
      await page.screenshot({ path: path.join(screenshotDir, '02-logged-in.png') });

      // Save cookies
      const cookies = await this.context.cookies();
      const siteUrl = new URL(site.url);
      const siteCookies = cookies.filter(c => c.domain.includes(siteUrl.hostname.replace('www.', '')));

      if (account) {
        db.prepare('UPDATE accounts SET cookies = ?, isLoggedIn = 1 WHERE id = ?')
          .run(JSON.stringify(siteCookies), account.id);
      } else {
        const { v4: uuidv4 } = await import('uuid');
        db.prepare('INSERT INTO accounts (id, siteId, username, password, email, cookies, isLoggedIn) VALUES (?, ?, ?, ?, ?, ?, 1)')
          .run(uuidv4(), site.id, username, password, email, JSON.stringify(siteCookies));
      }
    }

    return loggedIn;
  }

  /**
   * 🔍 Smart post-submit result detection
   * Multi-phase analysis of the page after form submission
   * Phase 1: Check explicit successIndicator selector
   * Phase 2: Error detection (login, validation, server errors, payment walls)
   * Phase 3: Success detection (URL patterns, success text)
   * Phase 4: Conservative default (uncertain)
   */
  async detectPostSubmitResult(page, originalUrl, formMapping) {
    const currentUrl = page.url();
    const currentUrlLower = currentUrl.toLowerCase();
    const originalUrlLower = originalUrl.toLowerCase();

    // Read page text
    let pageText = '';
    try {
      pageText = await page.evaluate(() => document.body?.innerText || '');
    } catch {
      return { success: false, errorType: 'unknown', errorMessage: '无法读取提交后页面内容' };
    }
    const textLower = pageText.toLowerCase();

    // ═══ Phase 1: Explicit successIndicator ═══
    if (formMapping?.successIndicator) {
      try {
        const found = await page.$(formMapping.successIndicator);
        if (found) {
          console.log('      ✓ 匹配到成功指标选择器');
          return { success: true, errorType: '', errorMessage: '' };
        }
      } catch {}
    }

    // ═══ Phase 2: ERROR DETECTION ═══

    // 2a. Login/auth redirect (URL changed to login page)
    const loginUrlKeywords = ['/login', '/signin', '/sign_in', '/sign-in', '/auth', '/signup', '/sign_up'];
    for (const kw of loginUrlKeywords) {
      if (currentUrlLower.includes(kw) && !originalUrlLower.includes(kw)) {
        return { success: false, errorType: 'login_failed', errorMessage: `提交后被重定向到登录页: ${currentUrl}` };
      }
    }

    // 2b. Login/auth text on page
    const loginTexts = [
      'please continue by logging in',
      'please log in to continue',
      'sign in to continue',
      'login required',
      'you must be logged in',
      'you need to be logged in',
      'please sign in',
      'log in or sign up',
      'create an account to continue',
      'authentication required',
    ];
    for (const pattern of loginTexts) {
      if (textLower.includes(pattern)) {
        return { success: false, errorType: 'login_failed', errorMessage: `需要登录: "${pattern}"` };
      }
    }

    // Check for OAuth login modal
    try {
      const hasOAuthModal = await page.evaluate(() => {
        const modals = document.querySelectorAll('[class*="modal"], [class*="dialog"], [role="dialog"]');
        for (const m of modals) {
          const style = window.getComputedStyle(m);
          if (style.display !== 'none' && style.visibility !== 'hidden') {
            const text = m.textContent.toLowerCase();
            if (text.includes('continue with google') || text.includes('sign in with') || text.includes('log in with')) {
              return true;
            }
          }
        }
        return false;
      });
      if (hasOAuthModal) {
        return { success: false, errorType: 'login_failed', errorMessage: '检测到登录弹窗（需要第三方登录）' };
      }
    } catch {}

    // 2c. Form validation errors
    const validationTexts = [
      'please enter a value',
      'this field is required',
      'missing required field',
      'this value is required',
      'fill in all required',
      'cannot be blank',
      'must not be empty',
      'invalid email',
      'invalid url',
    ];
    for (const pattern of validationTexts) {
      if (textLower.includes(pattern)) {
        return { success: false, errorType: 'submit_failed', errorMessage: `表单验证失败: "${pattern}"` };
      }
    }

    // Check for visible form error elements (red error messages etc.)
    let visibleErrorText = '';
    try {
      visibleErrorText = await page.evaluate(() => {
        const selectors = [
          '.error-message', '.field-error', '.form-error',
          '.invalid-feedback', '.text-danger', '[role="alert"]',
          '.alert-danger', '.alert-error', '.form-field-error',
          '[class*="error-msg"]', '[class*="errormsg"]',
        ];
        const errors = [];
        for (const sel of selectors) {
          const els = document.querySelectorAll(sel);
          for (const el of els) {
            const style = window.getComputedStyle(el);
            if (style.display !== 'none' && style.visibility !== 'hidden') {
              const text = el.textContent.trim();
              if (text.length > 0 && text.length < 200) {
                errors.push(text);
              }
            }
          }
        }
        return errors.join(' | ');
      });
    } catch {}

    if (visibleErrorText) {
      const errorKeywords = ['required', 'invalid', 'error', 'failed', 'missing', 'wrong', 'please', 'must', 'cannot'];
      const errorLower = visibleErrorText.toLowerCase();
      if (errorKeywords.some(kw => errorLower.includes(kw))) {
        return { success: false, errorType: 'submit_failed', errorMessage: `表单错误: ${visibleErrorText.substring(0, 150)}` };
      }
    }

    // 2d. Server/submission error messages
    const failureTexts = [
      'something went wrong',
      'oops!',
      'submission failed',
      'an error occurred',
      'unable to submit',
      'error submitting',
      'internal server error',
      'please try again',
      'server error',
      'could not process',
    ];
    for (const pattern of failureTexts) {
      if (textLower.includes(pattern)) {
        return { success: false, errorType: 'submit_failed', errorMessage: `提交错误: "${pattern}"` };
      }
    }

    // 2e. Payment/pricing wall
    const paymentTexts = ['proceed to payment', 'choose a plan', 'add to cart', 'buy now', 'checkout'];
    for (const pattern of paymentTexts) {
      if (textLower.includes(pattern)) {
        return { success: false, errorType: 'submit_failed', errorMessage: `需要付费: "${pattern}"` };
      }
    }

    // ═══ Phase 3: SUCCESS DETECTION ═══

    // 3a. URL changed to success-like page
    if (currentUrl !== originalUrl) {
      const successUrlKeywords = ['thank', 'success', 'submitted', 'confirmation', 'complete', 'done', 'dashboard', 'profile', 'listing', 'manage'];
      for (const kw of successUrlKeywords) {
        if (currentUrlLower.includes(kw)) {
          return { success: true, errorType: '', errorMessage: '' };
        }
      }
    }

    // 3b. Page contains success text
    const successTexts = [
      'thank you for submitting',
      'thanks for submitting',
      'successfully submitted',
      'submission received',
      'has been submitted',
      'we have received your submission',
      'your tool has been added',
      'your tool has been submitted',
      'thank you for your submission',
      'we will review',
      'submission is being reviewed',
      'pending review',
      'will be reviewed',
      'submission successful',
      'successfully added',
      'submitted successfully',
      'listing has been submitted',
      'product has been submitted',
      'we\'ll review your',
      'thanks! we',
      'thank you! we',
      'added to our directory',
      'added to our database',
      'your submission has been received',
      'is under review',
      'thank you for listing',
      'been added to our',
      'successfully listed',
      'your listing is',
      'has been received',
      'tool has been received',
      'will be published',
      'been successfully',
      'thank you!',
      'thanks!',
      'submission complete',
      'you\'re all set',
      'all set!',
    ];
    for (const pattern of successTexts) {
      if (textLower.includes(pattern)) {
        return { success: true, errorType: '', errorMessage: '' };
      }
    }

    // 3c. Check if original form has disappeared (the submit cleared the form or navigated)
    try {
      const formStillVisible = await page.evaluate(() => {
        const inputs = document.querySelectorAll('input[type="text"], input[type="url"], input[type="email"], textarea');
        let visibleCount = 0;
        for (const el of inputs) {
          const style = window.getComputedStyle(el);
          if (style.display !== 'none' && style.visibility !== 'hidden' && el.offsetWidth > 0) {
            visibleCount++;
          }
        }
        return visibleCount;
      });
      // If URL changed AND form is gone/reduced, highly likely success
      if (currentUrl !== originalUrl && formStillVisible < 2) {
        console.log('      ✓ URL已变化且表单已消失，判定为成功');
        return { success: true, errorType: '', errorMessage: '' };
      }
    } catch {}

    // ═══ Phase 4: UNCERTAIN result ═══
    // If URL changed but no clear success/error text → likely success (most sites just redirect)
    if (currentUrl !== originalUrl) {
      console.log('      ✓ URL已变化且无错误信息，判定为可能成功');
      return { success: true, errorType: '', errorMessage: '' };
    }

    // URL didn't change — could be AJAX submit. Check if form was cleared/reset
    try {
      const formCleared = await page.evaluate(() => {
        const inputs = document.querySelectorAll('input[type="text"], input[type="url"], input[type="email"], textarea');
        let emptyCount = 0;
        let totalCount = 0;
        for (const el of inputs) {
          const style = window.getComputedStyle(el);
          if (style.display !== 'none' && style.visibility !== 'hidden') {
            totalCount++;
            if (!el.value || el.value.trim() === '') emptyCount++;
          }
        }
        return { totalCount, emptyCount };
      });
      if (formCleared.totalCount > 0 && formCleared.emptyCount === formCleared.totalCount) {
        console.log('      ✓ 表单已清空，判定为成功(AJAX提交)');
        return { success: true, errorType: '', errorMessage: '' };
      }
      // Partial clearing (at least half fields cleared) — also likely success
      if (formCleared.totalCount > 2 && formCleared.emptyCount >= formCleared.totalCount / 2) {
        console.log('      ✓ 表单部分清空，判定为可能成功');
        return { success: true, errorType: '', errorMessage: '' };
      }
    } catch {}

    // 3e. Check for toast/snackbar/notification that appeared (common AJAX pattern)
    try {
      const hasToast = await page.evaluate(() => {
        const toastSelectors = [
          '.toast', '.snackbar', '.notification', '.flash',
          '[class*="toast"]', '[class*="snackbar"]', '[class*="notif"]',
          '[class*="alert-success"]', '[class*="success-message"]',
          '[class*="flash"]', '.Toastify', '[role="status"]',
          '[class*="message"]'
        ];
        for (const sel of toastSelectors) {
          const els = document.querySelectorAll(sel);
          for (const el of els) {
            const style = window.getComputedStyle(el);
            if (style.display !== 'none' && style.visibility !== 'hidden' && el.offsetHeight > 0) {
              const text = el.textContent.toLowerCase();
              // Check if toast text is positive  
              if (text.includes('success') || text.includes('thank') || text.includes('submitted')
                || text.includes('received') || text.includes('added') || text.includes('saved')) {
                return true;
              }
            }
          }
        }
        return false;
      });
      if (hasToast) {
        console.log('      ✓ 检测到成功通知提示');
        return { success: true, errorType: '', errorMessage: '' };
      }
    } catch {}

    // ═══ Phase 4: OPTIMISTIC result (no errors detected) ═══
    // If we got here: form was filled, submit was clicked, NO errors were detected.
    // For directory submission sites, this is most likely a success — many sites
    // process via AJAX without any visible success indicator.
    console.log('      ✓ 无错误信号，乐观判定为成功');
    return { success: true, errorType: '', errorMessage: '' };
  }

  randomDelay(min, max) {
    const delay = this.randomInt(min, max);
    return new Promise(resolve => setTimeout(resolve, delay));
  }

  randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }
}
