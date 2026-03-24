/**
 * 🤖 CAPTCHA 自动解决服务
 * 支持: CapSolver, 2Captcha
 * 验证码类型: reCAPTCHA v2, reCAPTCHA v3, hCaptcha, Turnstile
 */

const CAPSOLVER_API = 'https://api.capsolver.com';
const TWOCAPTCHA_API = 'https://api.2captcha.com';

export class CaptchaSolver {
  constructor(config = {}) {
    this.provider = config.provider || 'capsolver'; // 'capsolver' | '2captcha'
    this.apiKey = config.apiKey || '';
    this.enabled = config.enabled && !!this.apiKey;
    this.timeout = config.timeout || 120000; // 2 minutes max wait
    this.pollInterval = 3000; // Check every 3 seconds
  }

  /**
   * Detect CAPTCHA type on page and return details
   * @returns {Object|null} { type, siteKey, action, pageUrl } or null if none found
   */
  async detectCaptchaDetails(page) {
    return await page.evaluate(() => {
      const result = { type: null, siteKey: null, action: null, pageUrl: window.location.href };

      // === hCaptcha === (MUST be checked before reCAPTCHA because hCaptcha also creates g-recaptcha-response elements)
      const hcaptcha = document.querySelector('.h-captcha[data-sitekey], [data-hcaptcha-sitekey]');
      if (hcaptcha) {
        const siteKey = hcaptcha.getAttribute('data-sitekey') || hcaptcha.getAttribute('data-hcaptcha-sitekey');
        if (siteKey) {
          result.type = 'hcaptcha';
          result.siteKey = siteKey;
          return result;
        }
      }

      const hcaptchaIframe = document.querySelector('iframe[src*="hcaptcha.com"]');
      if (hcaptchaIframe) {
        const src = hcaptchaIframe.src;
        const keyMatch = src.match(/sitekey=([^&]+)/);
        if (keyMatch) {
          result.type = 'hcaptcha';
          result.siteKey = keyMatch[1];
          return result;
        }
      }

      // === reCAPTCHA v2 === (checked after hCaptcha)
      // Use .g-recaptcha specifically, and [data-sitekey] only if not h-captcha
      const recaptchaV2 = document.querySelector('.g-recaptcha[data-sitekey]');
      if (recaptchaV2 && !recaptchaV2.classList.contains('h-captcha')) {
        const siteKey = recaptchaV2.getAttribute('data-sitekey');
        if (siteKey && siteKey.length >= 30) { // Google sitekeys are 40 chars
          result.type = 'recaptchav2';
          result.siteKey = siteKey;
          result.isInvisible = recaptchaV2.getAttribute('data-size') === 'invisible';
          return result;
        }
      }

      // Check for reCAPTCHA iframe
      const recaptchaIframe = document.querySelector('iframe[src*="recaptcha/api2"], iframe[src*="recaptcha/enterprise"]');
      if (recaptchaIframe) {
        const src = recaptchaIframe.src;
        const keyMatch = src.match(/[?&]k=([^&]+)/);
        if (keyMatch) {
          result.type = src.includes('enterprise') ? 'recaptchav2enterprise' : 'recaptchav2';
          result.siteKey = keyMatch[1];
          // Check if invisible from iframe src or badge presence
          result.isInvisible = src.includes('size=invisible') || !!document.querySelector('.grecaptcha-badge');
          return result;
        }
      }

      // === reCAPTCHA v3 ===
      // v3 is usually invisible, loaded via script
      const recaptchaV3Script = document.querySelector('script[src*="recaptcha/api.js?render="], script[src*="recaptcha/enterprise.js?render="]');
      if (recaptchaV3Script) {
        const src = recaptchaV3Script.src;
        const renderMatch = src.match(/render=([^&]+)/);
        if (renderMatch && renderMatch[1] !== 'explicit') {
          result.type = src.includes('enterprise') ? 'recaptchav3enterprise' : 'recaptchav3';
          result.siteKey = renderMatch[1];
          result.action = 'submit'; // default action
          return result;
        }
      }

      // === Cloudflare Turnstile ===
      const turnstile = document.querySelector('.cf-turnstile, [data-turnstile-sitekey]');
      if (turnstile) {
        const siteKey = turnstile.getAttribute('data-sitekey') || turnstile.getAttribute('data-turnstile-sitekey');
        if (siteKey) {
          result.type = 'turnstile';
          result.siteKey = siteKey;
          return result;
        }
      }

      // Check Turnstile iframe for siteKey
      const turnstileIframe = document.querySelector('iframe[src*="challenges.cloudflare.com/turnstile"]');
      if (turnstileIframe) {
        const src = turnstileIframe.src;
        // Try parent element's data-sitekey
        const parent = turnstileIframe.closest('[data-sitekey]');
        if (parent) {
          result.type = 'turnstile';
          result.siteKey = parent.getAttribute('data-sitekey');
          return result;
        }
        // Try extracting sitekey from iframe src
        const keyMatch = src.match(/[?&]k=([^&]+)/) || src.match(/sitekey=([^&]+)/);
        if (keyMatch) {
          result.type = 'turnstile';
          result.siteKey = keyMatch[1];
          return result;
        }
      }

      // Check Turnstile loaded via script (e.g. GPTs Hunter, BroUseAI)
      const turnstileScript = document.querySelector('script[src*="challenges.cloudflare.com/turnstile"]');
      if (turnstileScript) {
        // Try to find the sitekey from a rendered container or input
        const container = document.querySelector('[data-sitekey]');
        if (container && container.getAttribute('data-sitekey')?.length > 10) {
          result.type = 'turnstile';
          result.siteKey = container.getAttribute('data-sitekey');
          return result;
        }
        // Check for cf-turnstile-response input which is created after render
        const response = document.querySelector('input[name="cf-turnstile-response"]');
        if (response) {
          // Turnstile is present but we need the sitekey from the script
          const scriptSrc = turnstileScript.src;
          // Some Turnstile setups don't expose sitekey easily
          result.type = 'turnstile';
          result.siteKey = null; // Will need to be extracted differently
          return result;
        }
        // Turnstile script is loaded but no widget found yet - it's still a captcha page
        result.type = 'turnstile';
        result.siteKey = null;
        return result;
      }

      // Check for Cloudflare challenge page (managed challenge, not solvable via API)
      const cfChallenge = document.querySelector('script[src*="cdn-cgi/challenge-platform"]');
      if (cfChallenge) {
        result.type = 'cloudflare_challenge';
        return result;
      }

      // DO NOT use broad selectors like iframe[src*="captcha"] 
      // They match ad trackers like captcha-delivery.com from DataDome/Google Ads!

      return null;
    });
  }

  /**
   * Solve CAPTCHA and inject token into the page
   * @returns {boolean} true if solved successfully
   */
  async solve(page) {
    if (!this.enabled) {
      console.log('    ⚠ 验证码服务未启用');
      return false;
    }

    const details = await this.detectCaptchaDetails(page);
    if (!details) {
      console.log('    ⚠ 未检测到验证码详情');
      return false;
    }

    console.log(`    🔓 检测到验证码类型: ${details.type}, siteKey: ${details.siteKey?.substring(0, 20) || '(无)'}...`);

    // Cloudflare managed challenge - not solvable via captcha API
    if (details.type === 'cloudflare_challenge') {
      console.log(`    ⚠ Cloudflare 管理式挑战，无法通过 API 解决`);
      return false;
    }

    // Only support token-based captchas with known siteKey
    if (!['recaptchav2', 'recaptchav3', 'hcaptcha', 'turnstile', 'recaptchav2enterprise', 'recaptchav3enterprise'].includes(details.type)) {
      console.log(`    ⚠ 不支持的验证码类型: ${details.type}`);
      return false;
    }

    // Need siteKey for all supported types
    if (!details.siteKey) {
      console.log(`    ⚠ 无法获取 siteKey，跳过验证码`);
      return false;
    }

    try {
      let token;
      if (this.provider === 'capsolver') {
        token = await this.solveWithCapSolver(details);
      } else if (this.provider === '2captcha') {
        token = await this.solveWith2Captcha(details);
      } else {
        console.log(`    ⚠ 未知的验证码服务: ${this.provider}`);
        return false;
      }

      if (!token) {
        console.log('    ❌ 验证码解决失败: 未获得 token');
        return false;
      }

      console.log(`    ✓ 验证码已解决! Token: ${token.substring(0, 30)}...`);

      // Inject token into the page
      await this.injectToken(page, details, token);
      return true;

    } catch (err) {
      console.log(`    ❌ 验证码解决出错: ${err.message}`);
      return false;
    }
  }

  /**
   * Inject solved token into the page
   */
  async injectToken(page, details, token) {
    if (details.type.startsWith('recaptcha')) {
      // Set g-recaptcha-response textarea
      await page.evaluate((token) => {
        // Set the response textarea
        const textarea = document.querySelector('#g-recaptcha-response, [name="g-recaptcha-response"]');
        if (textarea) {
          textarea.style.display = 'block';
          textarea.value = token;
          textarea.style.display = 'none';
        }
        // Also try to create/set all response textareas (some pages have multiple)
        document.querySelectorAll('textarea[name="g-recaptcha-response"]').forEach(el => {
          el.value = token;
        });
        // Trigger callback if available
        if (typeof window.___grecaptcha_cfg !== 'undefined') {
          try {
            const clients = window.___grecaptcha_cfg.clients;
            for (const key in clients) {
              const client = clients[key];
              // Try to find and call the callback function
              for (const prop in client) {
                const obj = client[prop];
                if (typeof obj === 'object' && obj !== null) {
                  for (const subProp in obj) {
                    if (typeof obj[subProp] === 'object' && obj[subProp]?.callback) {
                      obj[subProp].callback(token);
                      return;
                    }
                  }
                }
              }
            }
          } catch {}
        }
        // Fallback: try global callback
        if (typeof window.captchaCallback === 'function') window.captchaCallback(token);
        if (typeof window.onCaptchaSuccess === 'function') window.onCaptchaSuccess(token);
        if (typeof window.recaptchaCallback === 'function') window.recaptchaCallback(token);
      }, token);
      console.log('    ✓ reCAPTCHA token 已注入');

    } else if (details.type === 'hcaptcha') {
      await page.evaluate((token) => {
        // Set h-captcha-response
        const textarea = document.querySelector('[name="h-captcha-response"], textarea[name="h-captcha-response"]');
        if (textarea) {
          textarea.value = token;
        }
        // Also set in g-recaptcha-response if present (hCaptcha compatibility mode)
        const gTextarea = document.querySelector('[name="g-recaptcha-response"]');
        if (gTextarea) gTextarea.value = token;

        // Try to trigger hcaptcha callback
        if (typeof hcaptcha !== 'undefined') {
          try {
            // This might not work in all cases
            document.querySelectorAll('[data-hcaptcha-widget-id]').forEach(el => {
              const widgetId = el.getAttribute('data-hcaptcha-widget-id');
              if (widgetId) hcaptcha.execute(widgetId);
            });
          } catch {}
        }
      }, token);
      console.log('    ✓ hCaptcha token 已注入');

    } else if (details.type === 'turnstile') {
      await page.evaluate((token) => {
        // Set cf-turnstile-response
        const input = document.querySelector('[name="cf-turnstile-response"], input[name="cf-turnstile-response"]');
        if (input) {
          input.value = token;
        }
        // Try turnstile callback
        if (typeof turnstile !== 'undefined') {
          try {
            const widgets = document.querySelectorAll('.cf-turnstile');
            widgets.forEach(w => {
              const callback = w.getAttribute('data-callback');
              if (callback && typeof window[callback] === 'function') {
                window[callback](token);
              }
            });
          } catch {}
        }
      }, token);
      console.log('    ✓ Turnstile token 已注入');
    }
  }

  // ===========================================
  // CapSolver API
  // ===========================================
  async solveWithCapSolver(details) {
    const taskTypeMap = {
      'recaptchav2': 'ReCaptchaV2TaskProxyLess',
      'recaptchav2enterprise': 'ReCaptchaV2EnterpriseTaskProxyLess',
      'recaptchav3': 'ReCaptchaV3TaskProxyLess',
      'recaptchav3enterprise': 'ReCaptchaV3EnterpriseTaskProxyLess',
      'hcaptcha': 'HCaptchaTaskProxyLess',
      'turnstile': 'AntiTurnstileTaskProxyLess',
    };

    const taskType = taskTypeMap[details.type];
    if (!taskType) return null;

    // For reCAPTCHA v2, try with detected invisible flag first,
    // then auto-retry with opposite flag if ERROR_INVALID_TASK_DATA
    const isRecaptchaV2 = details.type === 'recaptchav2' || details.type === 'recaptchav2enterprise';
    const invisibleOptions = isRecaptchaV2
      ? [!!details.isInvisible, !details.isInvisible] // Try detected first, then opposite
      : [undefined]; // Non-recaptcha: no invisible flag

    for (const tryInvisible of invisibleOptions) {
      try {
        const result = await this._capsolverCreateAndPoll(taskType, details, tryInvisible);
        if (result) return result;
      } catch (err) {
        // If INVALID_TASK_DATA on first attempt and we have a retry, try the other mode
        if (err.message.includes('ERROR_INVALID_TASK_DATA') && invisibleOptions.length > 1 && tryInvisible === invisibleOptions[0]) {
          console.log(`\n    → CapSolver: 切换为 ${!tryInvisible ? 'invisible' : 'visible'} 模式重试...`);
          continue;
        }
        throw err;
      }
    }
    return null;
  }

  /**
   * Internal: Create CapSolver task and poll for result
   */
  async _capsolverCreateAndPoll(taskType, details, isInvisible) {
    const taskPayload = {
      type: taskType,
      websiteURL: details.pageUrl,
      websiteKey: details.siteKey,
    };

    if (isInvisible !== undefined) {
      taskPayload.isInvisible = isInvisible;
      if (isInvisible) console.log('    → CapSolver: 使用 invisible 模式');
    }

    // Add action for v3
    if (details.type.includes('v3')) {
      taskPayload.pageAction = details.action || 'submit';
      taskPayload.minScore = 0.7;
    }

    // Create task
    console.log(`    → CapSolver: 创建任务 (${taskType})...`);
    const createRes = await this.httpPost(`${CAPSOLVER_API}/createTask`, {
      clientKey: this.apiKey,
      task: taskPayload,
    });

    if (createRes.errorId && createRes.errorId !== 0) {
      throw new Error(`CapSolver 创建任务失败: ${createRes.errorCode} - ${createRes.errorDescription}`);
    }

    const taskId = createRes.taskId;
    if (!taskId) throw new Error('CapSolver: 未返回 taskId');

    console.log(`    → CapSolver: 任务已创建 (${taskId}), 等待解决...`);

    // Poll for result
    const startTime = Date.now();
    while (Date.now() - startTime < this.timeout) {
      await this.sleep(this.pollInterval);

      const resultRes = await this.httpPost(`${CAPSOLVER_API}/getTaskResult`, {
        clientKey: this.apiKey,
        taskId: taskId,
      });

      if (resultRes.status === 'ready') {
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        console.log(`\n    → CapSolver: 解决完成! 耗时 ${elapsed}s`);
        return resultRes.solution?.gRecaptchaResponse 
          || resultRes.solution?.token
          || resultRes.solution?.text;
      }

      if (resultRes.errorId && resultRes.errorId !== 0) {
        throw new Error(`CapSolver 解决失败: ${resultRes.errorCode} - ${resultRes.errorDescription}`);
      }

      const elapsed = ((Date.now() - startTime) / 1000).toFixed(0);
      process.stdout.write(`\r    → CapSolver: 等待中... ${elapsed}s`);
    }

    throw new Error('CapSolver: 超时');
  }

  // ===========================================
  // 2Captcha API
  // ===========================================
  async solveWith2Captcha(details) {
    const methodMap = {
      'recaptchav2': 'userrecaptcha',
      'recaptchav2enterprise': 'userrecaptcha',
      'recaptchav3': 'userrecaptcha',
      'recaptchav3enterprise': 'userrecaptcha',
      'hcaptcha': 'hcaptcha',
      'turnstile': 'turnstile',
    };

    const method = methodMap[details.type];
    if (!method) return null;

    // Build request parameters
    const params = {
      key: this.apiKey,
      method: method,
      sitekey: details.siteKey,
      pageurl: details.pageUrl,
      json: 1,
    };

    // Add extra params for specific types
    if (details.type.includes('enterprise')) {
      params.enterprise = 1;
    }
    if (details.type.includes('v3')) {
      params.version = 'v3';
      params.action = details.action || 'submit';
      params.min_score = 0.7;
    }

    // Submit captcha
    console.log(`    → 2Captcha: 提交验证码 (${method})...`);
    const submitUrl = `${TWOCAPTCHA_API}/in.php?${new URLSearchParams(params)}`;
    const submitRes = await this.httpGet(submitUrl);

    if (submitRes.status !== 1) {
      throw new Error(`2Captcha 提交失败: ${submitRes.request || JSON.stringify(submitRes)}`);
    }

    const requestId = submitRes.request;
    console.log(`    → 2Captcha: 已提交 (ID: ${requestId}), 等待解决...`);

    // Poll for result
    const startTime = Date.now();
    await this.sleep(10000); // 2Captcha recommends waiting 10s before first check

    while (Date.now() - startTime < this.timeout) {
      const resultUrl = `${TWOCAPTCHA_API}/res.php?key=${this.apiKey}&action=get&id=${requestId}&json=1`;
      const resultRes = await this.httpGet(resultUrl);

      if (resultRes.status === 1) {
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        console.log(`    → 2Captcha: 解决完成! 耗时 ${elapsed}s`);
        return resultRes.request; // The token
      }

      if (resultRes.request === 'CAPCHA_NOT_READY') {
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(0);
        process.stdout.write(`\r    → 2Captcha: 等待中... ${elapsed}s`);
        await this.sleep(this.pollInterval);
        continue;
      }

      // Error
      throw new Error(`2Captcha 解决失败: ${resultRes.request}`);
    }

    throw new Error('2Captcha: 超时');
  }

  // ===========================================
  // HTTP helpers
  // ===========================================
  async httpPost(url, body) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return await res.json();
  }

  async httpGet(url) {
    const res = await fetch(url);
    return await res.json();
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Get balance from the captcha service
   */
  async getBalance() {
    if (!this.enabled) return null;

    try {
      if (this.provider === 'capsolver') {
        const res = await this.httpPost(`${CAPSOLVER_API}/getBalance`, {
          clientKey: this.apiKey,
        });
        return res.balance != null ? `$${res.balance.toFixed(4)}` : null;
      } else if (this.provider === '2captcha') {
        const res = await this.httpGet(
          `${TWOCAPTCHA_API}/res.php?key=${this.apiKey}&action=getbalance&json=1`
        );
        return res.status === 1 ? `$${parseFloat(res.request).toFixed(4)}` : null;
      }
    } catch (err) {
      console.log(`    ⚠ 获取余额失败: ${err.message}`);
      return null;
    }
  }
}
