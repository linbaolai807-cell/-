// === AUTH ===
let authToken = localStorage.getItem('authToken') || '';

function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', 'X-Auth-Token': authToken, ...options.headers };
  if (options.body instanceof FormData) delete headers['Content-Type'];
  return fetch(`/api${path}`, { ...options, headers })
    .then(async r => {
      const data = await r.json();
      if (!r.ok && r.status === 401) { logout(); throw new Error('未授权'); }
      return data;
    });
}

function handleLogin() {
  const pw = document.getElementById('loginPassword').value;
  fetch('/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: pw })
  }).then(r => r.json()).then(d => {
    if (d.success) {
      authToken = d.token;
      localStorage.setItem('authToken', authToken);
      showApp();
    } else { toast('密码错误', 'error'); }
  }).catch(() => toast('连接失败', 'error'));
}

document.getElementById('loginPassword')?.addEventListener('keypress', e => {
  if (e.key === 'Enter') handleLogin();
});

function logout() {
  authToken = '';
  localStorage.removeItem('authToken');
  document.getElementById('loginScreen').style.display = '';
  document.getElementById('mainApp').style.display = 'none';
}

function showApp() {
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('mainApp').style.display = '';
  navigate('dashboard');
  startPolling();
}

// Auto-login if token exists
if (authToken) {
  api('/reports/overview').then(d => {
    if (d.success) showApp();
    else logout();
  }).catch(() => logout());
}

// === NAVIGATION ===
let currentPage = 'dashboard';
function navigate(page) {
  currentPage = page;
  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.toggle('active', el.dataset.page === page);
  });
  renderPage(page);
}

function renderPage(page) {
  const main = document.getElementById('mainContent');
  switch (page) {
    case 'dashboard': renderDashboard(main); break;
    case 'products': renderProducts(main); break;
    case 'sites': renderSites(main); break;
    case 'tasks': renderTasks(main); break;
    case 'reports': renderReports(main); break;
    case 'settings': renderSettings(main); break;
  }
}

// === TOAST ===
function toast(msg, type = 'info') {
  const c = document.getElementById('toastContainer');
  const icons = { success: '✅', error: '❌', warning: '⚠️', info: 'ℹ️' };
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span>${icons[type] || ''}</span><span>${msg}</span>`;
  c.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

// === POLLING ===
let pollInterval;
function startPolling() {
  if (pollInterval) clearInterval(pollInterval);
  pollInterval = setInterval(() => {
    if (currentPage === 'dashboard') renderDashboard(document.getElementById('mainContent'));
    updateRunningStatus();
  }, 5000);
}

async function updateRunningStatus() {
  try {
    const d = await api('/tasks/running');
    if (d.success && d.data.isRunning) {
      const badge = document.getElementById('pendingBadge');
      if (badge) { badge.style.display = ''; badge.textContent = '运行中'; }
      // Auto-refresh exec log if visible
      if (document.getElementById('execLog')) refreshExecLog();
    } else {
      const badge = document.getElementById('pendingBadge');
      if (badge) badge.style.display = 'none';
    }
  } catch {}
}

// ======================================
// === DASHBOARD PAGE ===
// ======================================
async function renderDashboard(container) {
  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">仪表盘</div><div class="page-subtitle">系统概览和近期活动</div></div>
    </div>
    <div class="page-body fade-in">
      <div id="runningBanner"></div>
      <div class="stat-grid" id="dashStats">
        <div class="stat-card accent"><div class="stat-icon">📦</div><div class="stat-value">-</div><div class="stat-label">产品数</div></div>
        <div class="stat-card success"><div class="stat-icon">✅</div><div class="stat-value">-</div><div class="stat-label">成功率</div></div>
        <div class="stat-card warning"><div class="stat-icon">📊</div><div class="stat-value">-</div><div class="stat-label">总提交</div></div>
        <div class="stat-card info"><div class="stat-icon">🌐</div><div class="stat-value">-</div><div class="stat-label">目录站数</div></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
        <div class="card">
          <div class="card-header"><span class="card-title">任务概览</span></div>
          <div class="card-body" id="dashTaskOverview">加载中...</div>
        </div>
        <div class="card">
          <div class="card-header"><span class="card-title">错误分布</span></div>
          <div class="card-body" id="dashErrorBreakdown">加载中...</div>
        </div>
      </div>
      <div id="execLogSection" style="margin-top:16px;display:none;">
        <div class="card">
          <div class="card-header"><span class="card-title">📋 实时执行日志</span><button class="btn btn-ghost btn-sm" onclick="refreshExecLog()">刷新</button></div>
          <div class="card-body" style="padding:0;"><div class="exec-log" id="execLog"></div></div>
        </div>
      </div>
      <div class="card mt-4">
        <div class="card-header"><span class="card-title">最近活动</span></div>
        <div class="card-body" id="dashRecent">加载中...</div>
      </div>
    </div>
  `;

  try {
    const [overview, running] = await Promise.all([
      api('/reports/overview'),
      api('/tasks/running')
    ]);

    if (!overview.success) return;
    const d = overview.data;

    // Running banner with progress bar
    if (running.success && running.data.isRunning) {
      const p = running.data.progress || {};
      const done = (p.completed || 0) + (p.failed || 0) + (p.skipped || 0);
      const pct = p.total > 0 ? Math.round(done / p.total * 100) : 0;
      const elapsed = running.data.elapsed || 0;
      const avgPerTask = done > 0 ? elapsed / done : 0;
      const remaining = p.total - done;
      const eta = avgPerTask > 0 ? Math.round(remaining * avgPerTask) : 0;
      const etaStr = eta > 60 ? `${Math.floor(eta/60)}分${eta%60}秒` : `${eta}秒`;
      const taskInfo = running.data.currentTaskInfo;

      document.getElementById('runningBanner').innerHTML = `
        <div class="running-banner">
          <div style="flex:1;">
            <div class="flex items-center gap-4">
              <div class="pulse"></div>
              <div>
                <strong>任务执行中${taskInfo ? ` — ${taskInfo.siteName}` : ''}...</strong>
                <div class="progress-detail">
                  <div class="pd-item"><div class="pd-dot green"></div> 成功 ${p.completed||0}</div>
                  <div class="pd-item"><div class="pd-dot red"></div> 失败 ${p.failed||0}</div>
                  <div class="pd-item"><div class="pd-dot yellow"></div> 跳过 ${p.skipped||0}</div>
                  <div class="pd-item"><div class="pd-dot blue"></div> 剩余 ${remaining}</div>
                </div>
              </div>
            </div>
            <div class="progress-bar" style="margin-top:10px;"><div class="progress-fill" style="width:${pct}%"></div></div>
            <div class="eta">${pct}% · 已用 ${Math.floor(elapsed/60)}分${elapsed%60}秒${eta > 0 ? ` · 预计剩余 ${etaStr}` : ''}</div>
          </div>
          <button class="btn btn-danger btn-sm" onclick="stopTasks()" style="margin-left:16px;">⏹ 停止</button>
        </div>
      `;
      // Show exec log section
      document.getElementById('execLogSection').style.display = '';
      refreshExecLog();
    }

    // Stats
    const bs = d.tasks.byStatus || {};
    document.getElementById('dashStats').innerHTML = `
      <div class="stat-card accent"><div class="stat-icon">📦</div><div class="stat-value">${d.products}</div><div class="stat-label">产品数</div></div>
      <div class="stat-card success"><div class="stat-icon">✅</div><div class="stat-value">${d.tasks.successRate}%</div><div class="stat-label">成功率 (${bs.success||0}/${(bs.success||0)+(bs.failed||0)+(bs.skipped||0)})</div></div>
      <div class="stat-card warning"><div class="stat-icon">📊</div><div class="stat-value">${d.tasks.total}</div><div class="stat-label">总任务 · 成功 ${bs.success||0} / 待处理 ${bs.pending||0}</div></div>
      <div class="stat-card info"><div class="stat-icon">🌐</div><div class="stat-value">${d.sites.active}/${d.sites.total}</div><div class="stat-label">可用/总站点 · 付费 ${d.sites.paid}</div></div>
    `;

    // Task overview
    document.getElementById('dashTaskOverview').innerHTML = `
      <div>
        <div class="flex justify-between mb-4"><span>总任务数</span><strong>${d.tasks.total}</strong></div>
        <div class="flex justify-between mb-4"><span class="badge badge-success">成功</span><strong>${bs.success || 0}</strong></div>
        <div class="flex justify-between mb-4"><span class="badge badge-danger">失败</span><strong>${bs.failed || 0}</strong></div>
        <div class="flex justify-between mb-4"><span class="badge badge-warning">跳过</span><strong>${bs.skipped || 0}</strong></div>
        <div class="flex justify-between mb-4"><span class="badge badge-info">待处理</span><strong>${bs.pending || 0}</strong></div>
        <div class="flex justify-between mb-4"><span>成功率</span><strong>${d.tasks.successRate}%</strong></div>
      </div>
    `;

    // Error breakdown as bar chart
    if (d.errorBreakdown?.length) {
      const errorLabels = { captcha: '验证码', email_verify: '需邮箱验证', login_failed: '登录失败', no_mapping: '无表单配置', submit_failed: '提交失败', phone_required: '需手机号', paid_site: '付费站', exception: '异常错误', unknown: '未知错误', missing_data: '数据缺失', uncertain: '结果不确定' };
      const maxCount = Math.max(...d.errorBreakdown.map(e => e.count));
      const colors = ['orange', 'purple', 'blue', 'green'];
      document.getElementById('dashErrorBreakdown').innerHTML = `<div class="bar-chart">${d.errorBreakdown.map((e, i) => {
        const pct = maxCount > 0 ? Math.round(e.count / maxCount * 100) : 0;
        return `<div class="bar-row">
          <div class="bar-label">${errorLabels[e.errorType] || e.errorType}</div>
          <div class="bar-track"><div class="bar-fill ${colors[i % colors.length]}" style="width:${pct}%">${e.count}</div></div>
        </div>`;
      }).join('')}</div>`;
    } else {
      document.getElementById('dashErrorBreakdown').innerHTML = '<div class="empty-state"><div class="empty-icon">🎉</div><div class="empty-title">暂无错误</div></div>';
    }

    // Recent activity
    if (d.recentTasks?.length) {
      const statusBadge = s => {
        const m = { success: ['badge-success', '成功'], failed: ['badge-danger', '失败'], skipped: ['badge-warning', '跳过'], pending: ['badge-info', '待处理'], running: ['badge-info', '运行中'] };
        const [cls, txt] = m[s] || ['badge-muted', s];
        return `<span class="badge ${cls}">${txt}</span>`;
      };
      document.getElementById('dashRecent').innerHTML = `
        <div class="table-wrapper"><table>
          <thead><tr><th>产品</th><th>目录站</th><th>状态</th><th>耗时</th><th>时间</th></tr></thead>
          <tbody>${d.recentTasks.map(t => `
            <tr>
              <td>${t.productName || '-'}</td>
              <td>${t.siteName || '-'}</td>
              <td>${statusBadge(t.status)}</td>
              <td style="color:var(--text-muted)">${t.duration ? t.duration.toFixed(1) + 's' : '—'}</td>
              <td style="color:var(--text-muted)">${t.completedAt || t.createdAt || '-'}</td>
            </tr>
          `).join('')}</tbody>
        </table></div>
      `;
    } else {
      document.getElementById('dashRecent').innerHTML = '<div class="empty-state"><div class="empty-icon">📭</div><div class="empty-title">暂无活动</div><div class="empty-desc">创建产品并添加站点后开始提交</div></div>';
    }
  } catch (e) { console.error(e); }
}

async function refreshExecLog() {
  try {
    const d = await api('/tasks/logs');
    if (!d.success) return;
    const el = document.getElementById('execLog');
    if (!el) return;
    el.innerHTML = d.data.map(l => {
      const time = l.time ? l.time.substring(11, 19) : '';
      return `<div class="log-entry"><span class="log-time">${time}</span><span class="log-msg log-${l.level}">${l.message}</span></div>`;
    }).join('');
    el.scrollTop = el.scrollHeight;
  } catch {}
}

// ======================================
// === PRODUCTS PAGE ===
// ======================================
async function renderProducts(container) {
  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">产品管理</div><div class="page-subtitle">管理你的产品信息</div></div>
      <button class="btn btn-primary" onclick="showProductModal()">➕ 添加产品</button>
    </div>
    <div class="page-body fade-in" id="productsList">加载中...</div>
  `;

  const d = await api('/products');
  if (!d.success) return;

  if (!d.data.length) {
    document.getElementById('productsList').innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📦</div>
        <div class="empty-title">还没有产品</div>
        <div class="empty-desc">添加你的第一个产品开始提交外链</div>
        <button class="btn btn-primary" onclick="showProductModal()">➕ 添加产品</button>
      </div>
    `;
    return;
  }

  const typeLabels = { ai_tool: 'AI 工具', game: '游戏', news: '资讯', saas: 'SaaS', other: '其他' };
  document.getElementById('productsList').innerHTML = `
    <div class="card"><div class="table-wrapper"><table>
      <thead><tr><th>Logo</th><th>名称</th><th>URL</th><th>类型</th><th>分类</th><th>操作</th></tr></thead>
      <tbody>${d.data.map(p => `
        <tr>
          <td>${p.logoPath ? `<img src="/uploads/logos/${p.logoPath}" class="logo-preview">` : '—'}</td>
          <td><strong>${p.name}</strong></td>
          <td><a href="${p.url}" target="_blank" style="color:var(--accent)">${p.url}</a></td>
          <td><span class="badge badge-info">${typeLabels[p.productType] || p.productType}</span></td>
          <td>${p.category || '—'}</td>
          <td class="btn-group">
            <button class="btn btn-ghost btn-sm" onclick="showProductModal('${p.id}')">✏️</button>
            <button class="btn btn-ghost btn-sm" onclick="deleteProduct('${p.id}')">🗑️</button>
          </td>
        </tr>
      `).join('')}</tbody>
    </table></div></div>
  `;
}

async function showProductModal(editId = null) {
  let product = null;
  if (editId) {
    const d = await api(`/products/${editId}`);
    if (d.success) product = d.data;
  }

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay active';
  overlay.innerHTML = `
    <div class="modal" style="max-width:700px;">
      <div class="modal-header">
        <span class="modal-title">${product ? '编辑产品' : '添加产品'}</span>
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">&times;</button>
      </div>
      <div class="modal-body">
        <form id="productForm" onsubmit="saveProduct(event, '${editId || ''}')">
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">产品名称 <span class="required">*</span></label>
              <input class="form-input" name="name" required value="${product?.name || ''}">
            </div>
            <div class="form-group">
              <label class="form-label">网站 URL <span class="required">*</span></label>
              <input class="form-input" name="url" required value="${product?.url || ''}" placeholder="https://...">
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">短描述 <span class="required">*</span></label>
            <input class="form-input" name="shortDesc" required maxlength="160" value="${product?.shortDesc || ''}" placeholder="一句话介绍（≤160字符）">
          </div>
          <div class="form-group">
            <label class="form-label">详细描述 <span class="required">*</span></label>
            <textarea class="form-textarea" name="longDesc" required placeholder="详细产品介绍">${product?.longDesc || ''}</textarea>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">产品类型 <span class="required">*</span></label>
              <select class="form-select" name="productType">
                <option value="ai_tool" ${product?.productType === 'ai_tool' ? 'selected' : ''}>AI 工具</option>
                <option value="saas" ${product?.productType === 'saas' ? 'selected' : ''}>SaaS</option>
                <option value="game" ${product?.productType === 'game' ? 'selected' : ''}>游戏</option>
                <option value="news" ${product?.productType === 'news' ? 'selected' : ''}>资讯</option>
                <option value="other" ${product?.productType === 'other' ? 'selected' : ''}>其他</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">定价模式</label>
              <select class="form-select" name="pricingModel">
                <option value="free" ${product?.pricingModel === 'free' ? 'selected' : ''}>Free</option>
                <option value="freemium" ${product?.pricingModel === 'freemium' ? 'selected' : ''}>Freemium</option>
                <option value="paid" ${product?.pricingModel === 'paid' ? 'selected' : ''}>Paid</option>
              </select>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">分类</label>
            <input class="form-input" name="category" value="${product?.category || ''}" placeholder="如: AI, Image Generation">
          </div>
          <div class="form-group">
            <label class="form-label">标签（逗号分隔）</label>
            <input class="form-input" name="tags" value="${(product?.tags || []).join(', ')}" placeholder="如: AI, SaaS, image editor">
          </div>
          <div class="form-group">
            <label class="form-label">联系邮箱</label>
            <input class="form-input" name="contactEmail" type="email" value="${product?.contactEmail || ''}">
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Logo</label>
              <input type="file" name="logo" accept="image/*" class="form-input">
              ${product?.logoPath ? `<div class="mt-4"><img src="/uploads/logos/${product.logoPath}" style="height:40px;border-radius:8px;"></div>` : ''}
            </div>
            <div class="form-group">
              <label class="form-label">截图</label>
              <input type="file" name="screenshots" accept="image/*" multiple class="form-input">
            </div>
          </div>
          <div class="modal-footer" style="padding:16px 0 0;">
            <button type="button" class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">取消</button>
            <button type="submit" class="btn btn-primary">${product ? '保存修改' : '创建产品'}</button>
          </div>
        </form>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
}

async function saveProduct(e, editId) {
  e.preventDefault();
  const form = e.target;
  const fd = new FormData(form);

  // Handle tags
  const tags = fd.get('tags').split(',').map(t => t.trim()).filter(Boolean);
  fd.delete('tags');
  fd.append('tags', JSON.stringify(tags));

  const url = editId ? `/products/${editId}` : '/products';
  const method = editId ? 'PUT' : 'POST';

  try {
    const res = await fetch(`/api${url}`, {
      method, headers: { 'X-Auth-Token': authToken }, body: fd
    });
    const d = await res.json();
    if (d.success) {
      toast(editId ? '产品已更新' : '产品已创建', 'success');
      document.querySelector('.modal-overlay')?.remove();
      renderProducts(document.getElementById('mainContent'));
    } else { toast(d.error || '操作失败', 'error'); }
  } catch (err) { toast('网络错误', 'error'); }
}

async function deleteProduct(id) {
  if (!confirm('确定要删除这个产品吗？相关的任务记录也会被删除。')) return;
  const d = await api(`/products/${id}`, { method: 'DELETE' });
  if (d.success) {
    toast('产品已删除', 'success');
    renderProducts(document.getElementById('mainContent'));
  } else { toast(d.error, 'error'); }
}

// ======================================
// === SITES PAGE ===
// ======================================
let allSitesData = [];
let siteFilterType = '';
let siteFilterStatus = '';

async function renderSites(container) {
  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">站点管理</div><div class="page-subtitle">管理目录站配置</div></div>
      <button class="btn btn-primary" onclick="showSiteModal()">➕ 添加站点</button>
    </div>
    <div class="page-body fade-in">
      <div class="filter-bar" id="siteFilters">
        <div class="filter-group">
          <span class="filter-label">类型</span>
          <div class="tabs compact" id="siteTypeTabs"></div>
        </div>
        <div class="filter-group">
          <span class="filter-label">状态</span>
          <div class="tabs compact" id="siteStatusTabs"></div>
        </div>
      </div>
      <div class="site-count" id="siteCount"></div>
      <div id="sitesList">加载中...</div>
    </div>
  `;

  const d = await api('/sites');
  if (!d.success) return;
  allSitesData = d.data;

  if (!allSitesData.length) {
    document.getElementById('siteFilters').style.display = 'none';
    document.getElementById('sitesList').innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🌐</div>
        <div class="empty-title">还没有目录站</div>
        <div class="empty-desc">添加你的第一个目录站开始配置</div>
        <button class="btn btn-primary" onclick="showSiteModal()">➕ 添加站点</button>
      </div>
    `;
    return;
  }

  // Build type filter tabs
  const typeLabels = { '': '全部', ai_tool: 'AI 工具', game: '游戏', news: '资讯', general: '通用', other: '其他' };
  const typeCounts = {};
  allSitesData.forEach(s => { typeCounts[s.siteType] = (typeCounts[s.siteType] || 0) + 1; });
  const typeOptions = Object.entries(typeLabels).filter(([k]) => k === '' || typeCounts[k]);
  document.getElementById('siteTypeTabs').innerHTML = typeOptions.map(([val, label]) => {
    const count = val === '' ? allSitesData.length : (typeCounts[val] || 0);
    return `<div class="tab ${siteFilterType === val ? 'active' : ''}" onclick="filterSitesByType('${val}', this)">${label} <span class="tab-count">${count}</span></div>`;
  }).join('');

  // Build status filter tabs
  const statusOptions = [
    { val: '', label: '全部', icon: '' },
    { val: 'active', label: '可用', icon: '🟢' },
    { val: 'inactive', label: '不可用', icon: '🔴' },
    { val: 'paid', label: '付费', icon: '💰' },
    { val: 'email_verify', label: '需邮箱验证', icon: '📧' },
    { val: 'captcha', label: '有验证码', icon: '🤖' },
  ];
  const statusCounts = {
    active: allSitesData.filter(s => s.status === 'active').length,
    inactive: allSitesData.filter(s => s.status === 'inactive').length,
    paid: allSitesData.filter(s => s.isPaid).length,
    email_verify: allSitesData.filter(s => s.requiresEmailVerify).length,
    captcha: allSitesData.filter(s => s.hasCaptcha).length,
  };
  document.getElementById('siteStatusTabs').innerHTML = statusOptions.map(({ val, label, icon }) => {
    const count = val === '' ? allSitesData.length : (statusCounts[val] || 0);
    if (val && !count) return '';
    return `<div class="tab ${siteFilterStatus === val ? 'active' : ''}" onclick="filterSitesByStatus('${val}', this)">${icon ? icon + ' ' : ''}${label} <span class="tab-count">${count}</span></div>`;
  }).join('');

  renderSitesTable();
}

function filterSitesByType(type, el) {
  siteFilterType = type;
  document.querySelectorAll('#siteTypeTabs .tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  renderSitesTable();
}

function filterSitesByStatus(status, el) {
  siteFilterStatus = status;
  document.querySelectorAll('#siteStatusTabs .tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  renderSitesTable();
}

function renderSitesTable() {
  let filtered = allSitesData;

  // Apply type filter
  if (siteFilterType) {
    filtered = filtered.filter(s => s.siteType === siteFilterType);
  }

  // Apply status filter
  if (siteFilterStatus === 'active') filtered = filtered.filter(s => s.status === 'active');
  else if (siteFilterStatus === 'inactive') filtered = filtered.filter(s => s.status === 'inactive');
  else if (siteFilterStatus === 'paid') filtered = filtered.filter(s => s.isPaid);
  else if (siteFilterStatus === 'email_verify') filtered = filtered.filter(s => s.requiresEmailVerify);
  else if (siteFilterStatus === 'captcha') filtered = filtered.filter(s => s.hasCaptcha);

  const countEl = document.getElementById('siteCount');
  if (countEl) {
    countEl.innerHTML = `显示 <strong>${filtered.length}</strong> / ${allSitesData.length} 个站点`;
  }

  if (!filtered.length) {
    document.getElementById('sitesList').innerHTML = `
      <div class="empty-state" style="padding:40px;">
        <div class="empty-icon">🔍</div>
        <div class="empty-title">无匹配站点</div>
        <div class="empty-desc">当前筛选条件下没有站点</div>
      </div>
    `;
    return;
  }

  const typeLabels = { ai_tool: 'AI 工具', game: '游戏', general: '通用', news: '资讯', other: '其他' };
  const statusBadge = s => {
    const m = { active: ['badge-success', '可用'], inactive: ['badge-danger', '不可用'], unchecked: ['badge-muted', '未验证'] };
    const [cls, txt] = m[s] || ['badge-muted', s]; return `<span class="badge ${cls}">${txt}</span>`;
  };

  document.getElementById('sitesList').innerHTML = `
    <div class="card"><div class="table-wrapper"><table>
      <thead><tr><th>名称</th><th>URL</th><th>类型</th><th>状态</th><th>特征</th><th>操作</th></tr></thead>
      <tbody>${filtered.map(s => `
        <tr>
          <td><strong>${s.name || '未命名'}</strong></td>
          <td><a href="${s.url}" target="_blank" style="color:var(--accent)" class="text-truncate">${s.url}</a></td>
          <td><span class="badge badge-info">${typeLabels[s.siteType] || s.siteType}</span></td>
          <td>${statusBadge(s.status)}</td>
          <td class="flex gap-2">
            ${s.isPaid ? '<span class="badge badge-warning">💰 付费</span>' : ''}
            ${s.hasCaptcha ? '<span class="badge badge-danger">🤖 验证码</span>' : ''}
            ${s.requiresEmailVerify ? '<span class="badge badge-info">📧 邮箱验证</span>' : ''}
            ${s.supportsGoogleOAuth ? '<span class="badge badge-success">G 登录</span>' : ''}
          </td>
          <td class="btn-group">
            <button class="btn btn-ghost btn-sm" onclick="showSiteModal('${s.id}')">✏️</button>
            <button class="btn btn-ghost btn-sm" onclick="deleteSite('${s.id}')">🗑️</button>
          </td>
        </tr>
      `).join('')}</tbody>
    </table></div></div>
  `;
}

async function showSiteModal(editId = null) {
  let site = null;
  if (editId) {
    const d = await api(`/sites/${editId}`);
    if (d.success) site = d.data;
  }

  const fm = site?.formMapping || { fields: [], submitButton: '', successIndicator: '' };

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay active';
  overlay.innerHTML = `
    <div class="modal" style="max-width:700px;">
      <div class="modal-header">
        <span class="modal-title">${site ? '编辑站点' : '添加站点'}</span>
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">&times;</button>
      </div>
      <div class="modal-body">
        <form id="siteForm" onsubmit="saveSite(event, '${editId || ''}')">
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">站点名称</label>
              <input class="form-input" name="name" value="${site?.name || ''}" placeholder="如: Product Hunt">
            </div>
            <div class="form-group">
              <label class="form-label">站点 URL <span class="required">*</span></label>
              <input class="form-input" name="url" required value="${site?.url || ''}" placeholder="https://...">
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">提交页面 URL</label>
            <input class="form-input" name="submitUrl" value="${site?.submitUrl || ''}" placeholder="提交表单的页面URL">
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">站点类型</label>
              <select class="form-select" name="siteType">
                <option value="ai_tool" ${site?.siteType === 'ai_tool' ? 'selected' : ''}>AI 工具</option>
                <option value="game" ${site?.siteType === 'game' ? 'selected' : ''}>游戏</option>
                <option value="news" ${site?.siteType === 'news' ? 'selected' : ''}>资讯</option>
                <option value="general" ${site?.siteType === 'general' ? 'selected' : ''}>通用</option>
                <option value="other" ${site?.siteType === 'other' ? 'selected' : ''}>其他</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">状态</label>
              <select class="form-select" name="status">
                <option value="active" ${site?.status === 'active' ? 'selected' : ''}>可用</option>
                <option value="inactive" ${site?.status === 'inactive' ? 'selected' : ''}>不可用</option>
                <option value="unchecked" ${site?.status === 'unchecked' ? 'selected' : ''}>未验证</option>
              </select>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:12px;margin:16px 0;">
            <label class="flex items-center gap-2" style="font-size:13px;cursor:pointer;">
              <input type="checkbox" name="isPaid" ${site?.isPaid ? 'checked' : ''}> 💰 付费
            </label>
            <label class="flex items-center gap-2" style="font-size:13px;cursor:pointer;">
              <input type="checkbox" name="hasCaptcha" ${site?.hasCaptcha ? 'checked' : ''}> 🤖 验证码
            </label>
            <label class="flex items-center gap-2" style="font-size:13px;cursor:pointer;">
              <input type="checkbox" name="requiresEmailVerify" ${site?.requiresEmailVerify ? 'checked' : ''}> 📧 邮箱验证
            </label>
            <label class="flex items-center gap-2" style="font-size:13px;cursor:pointer;">
              <input type="checkbox" name="supportsGoogleOAuth" ${site?.supportsGoogleOAuth ? 'checked' : ''}> G 登录
            </label>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">DR (Domain Rating)</label>
              <input class="form-input" name="dr" type="number" min="0" max="100" value="${site?.dr || 0}" placeholder="0-100">
            </div>
            <div class="form-group">
              <label class="form-label">月访问量</label>
              <input class="form-input" name="monthlyVisits" type="number" min="0" value="${site?.monthlyVisits || 0}" placeholder="0">
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">表单映射配置 (JSON)</label>
            <textarea class="form-textarea" name="formMapping" style="min-height:200px;font-family:monospace;font-size:13px;" placeholder='{"fields":[{"selector":"#name","type":"text","mapTo":"name"}],"submitButton":"#submit"}'>${JSON.stringify(fm, null, 2)}</textarea>
            <div class="form-hint">字段映射: selector(CSS选择器), type(text/textarea/select/file/checkbox), mapTo(name/url/shortDesc/longDesc/category/tags/logoPath), submitButton(提交按钮选择器)</div>
          </div>
          <div class="form-group">
            <label class="form-label">备注</label>
            <textarea class="form-textarea" name="notes" style="min-height:60px;">${site?.notes || ''}</textarea>
          </div>
          <div class="modal-footer" style="padding:16px 0 0;">
            <button type="button" class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">取消</button>
            <button type="submit" class="btn btn-primary">${site ? '保存修改' : '添加站点'}</button>
          </div>
        </form>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
}

async function saveSite(e, editId) {
  e.preventDefault();
  const form = e.target;
  const body = {
    name: form.name.value,
    url: form.url.value,
    submitUrl: form.submitUrl.value,
    siteType: form.siteType.value,
    status: form.status.value,
    isPaid: form.isPaid.checked,
    hasCaptcha: form.hasCaptcha.checked,
    requiresEmailVerify: form.requiresEmailVerify.checked,
    supportsGoogleOAuth: form.supportsGoogleOAuth.checked,
    dr: parseInt(form.dr.value) || 0,
    monthlyVisits: parseInt(form.monthlyVisits.value) || 0,
    notes: form.notes.value
  };

  try {
    body.formMapping = JSON.parse(form.formMapping.value || '{}');
  } catch { toast('表单映射 JSON 格式错误', 'error'); return; }

  const url = editId ? `/sites/${editId}` : '/sites';
  const method = editId ? 'PUT' : 'POST';
  const d = await api(url, { method, body: JSON.stringify(body) });

  if (d.success) {
    toast(editId ? '站点已更新' : '站点已添加', 'success');
    document.querySelector('.modal-overlay')?.remove();
    renderSites(document.getElementById('mainContent'));
  } else { toast(d.error || '操作失败', 'error'); }
}

async function deleteSite(id) {
  if (!confirm('确定要删除这个站点吗？')) return;
  const d = await api(`/sites/${id}`, { method: 'DELETE' });
  if (d.success) {
    toast('站点已删除', 'success');
    renderSites(document.getElementById('mainContent'));
  }
}

// ======================================
// === TASKS PAGE ===
// ======================================
async function renderTasks(container) {
  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">任务中心</div><div class="page-subtitle">管理和执行外链提交任务</div></div>
      <div class="btn-group">
        <button class="btn btn-primary" onclick="showCreateTaskModal()">➕ 创建任务</button>
        <button class="btn btn-secondary" onclick="retryAllFailed()">🔄 全部重试</button>
        <button class="btn btn-success" id="btnStartTasks" onclick="startTasks()">▶ 开始执行</button>
        <button class="btn btn-danger" id="btnStopTasks" onclick="stopTasks()" style="display:none;">⏹ 停止</button>
      </div>
    </div>
    <div class="page-body fade-in">
      <div id="taskRunningBanner"></div>
      <div class="tabs" id="taskTabs">
        <div class="tab active" data-status="" onclick="filterTasks(this, '')">全部</div>
        <div class="tab" data-status="pending" onclick="filterTasks(this, 'pending')">待处理</div>
        <div class="tab" data-status="running" onclick="filterTasks(this, 'running')">运行中</div>
        <div class="tab" data-status="success" onclick="filterTasks(this, 'success')">成功</div>
        <div class="tab" data-status="failed" onclick="filterTasks(this, 'failed')">失败</div>
        <div class="tab" data-status="skipped" onclick="filterTasks(this, 'skipped')">跳过</div>
      </div>
      <div id="taskList">加载中...</div>
    </div>
  `;

  await loadTasks('');
  await checkRunningStatus();
}

let currentTaskFilter = '';
async function filterTasks(el, status) {
  currentTaskFilter = status;
  document.querySelectorAll('#taskTabs .tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  await loadTasks(status);
}

async function loadTasks(status) {
  const params = status ? `?status=${status}` : '';
  const d = await api(`/tasks${params}`);
  if (!d.success) return;

  if (!d.data.length) {
    document.getElementById('taskList').innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📭</div>
        <div class="empty-title">没有任务</div>
        <div class="empty-desc">创建提交任务来开始</div>
      </div>
    `;
    return;
  }

  const statusBadge = s => {
    const m = { success: ['badge-success', '✅ 成功'], failed: ['badge-danger', '❌ 失败'], skipped: ['badge-warning', '⏭ 跳过'], pending: ['badge-info', '⏳ 待处理'], running: ['badge-info', '🔄 运行中'] };
    const [cls, txt] = m[s] || ['badge-muted', s]; return `<span class="badge ${cls}">${txt}</span>`;
  };

  document.getElementById('taskList').innerHTML = `
    <div class="card"><div class="table-wrapper"><table>
      <thead><tr><th>产品</th><th>目录站</th><th>状态</th><th>错误信息</th><th>截图</th><th>时间</th><th>操作</th></tr></thead>
      <tbody>${d.data.map(t => `
        <tr>
          <td>${t.productName || '-'}</td>
          <td>${t.siteName || '-'}</td>
          <td>${statusBadge(t.status)}</td>
          <td class="text-truncate" title="${t.errorMessage || ''}" style="color:var(--text-muted)">${t.errorMessage || '—'}</td>
          <td>${t.screenshotPath ? `<button class="btn btn-ghost btn-sm" onclick="viewScreenshots('${t.id}')">📷</button>` : '—'}</td>
          <td style="color:var(--text-muted);font-size:13px;">${t.completedAt || t.createdAt || '-'}</td>
          <td class="btn-group">
            ${['failed', 'skipped'].includes(t.status) ? `<button class="btn btn-ghost btn-sm" onclick="retryTask('${t.id}')">🔄</button>` : ''}
            <button class="btn btn-ghost btn-sm" onclick="deleteTask('${t.id}')">🗑️</button>
          </td>
        </tr>
      `).join('')}</tbody>
    </table></div></div>
  `;
}

async function showCreateTaskModal() {
  const [products, sites] = await Promise.all([api('/products'), api('/sites?isPaid=false')]);
  if (!products.success || !sites.success) return;

  if (!products.data.length) { toast('请先添加产品', 'warning'); return; }
  if (!sites.data.length) { toast('请先添加目录站', 'warning'); return; }

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay active';
  overlay.innerHTML = `
    <div class="modal" style="max-width:600px;">
      <div class="modal-header">
        <span class="modal-title">创建提交任务</span>
        <button class="modal-close" onclick="this.closest('.modal-overlay').remove()">&times;</button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label class="form-label">选择产品 <span class="required">*</span></label>
          <select class="form-select" id="taskProductId">
            ${products.data.map(p => `<option value="${p.id}">${p.name}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">选择目标站点</label>
          <div style="margin-bottom:8px;">
            <button class="btn btn-ghost btn-sm" onclick="document.querySelectorAll('#taskSiteList input').forEach(i=>i.checked=true)">全选</button>
            <button class="btn btn-ghost btn-sm" onclick="document.querySelectorAll('#taskSiteList input').forEach(i=>i.checked=false)">全不选</button>
          </div>
          <div class="checkbox-list" id="taskSiteList">
            ${sites.data.filter(s => s.status === 'active').map(s => `
              <label class="checkbox-item">
                <input type="checkbox" value="${s.id}" checked>
                <span>${s.name || s.url}</span>
                <span class="badge badge-info" style="margin-left:auto;">${s.siteType}</span>
              </label>
            `).join('')}
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="this.closest('.modal-overlay').remove()">取消</button>
        <button class="btn btn-primary" onclick="createBatchTasks()">创建任务</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
}

async function createBatchTasks() {
  const productId = document.getElementById('taskProductId').value;
  const siteIds = [...document.querySelectorAll('#taskSiteList input:checked')].map(i => i.value);
  if (!siteIds.length) { toast('请至少选择一个站点', 'warning'); return; }

  const d = await api('/tasks/create-batch', {
    method: 'POST', body: JSON.stringify({ productId, siteIds })
  });

  if (d.success) {
    toast(`已创建 ${d.data.created} 个任务，跳过 ${d.data.skipped} 个`, 'success');
    document.querySelector('.modal-overlay')?.remove();
    renderTasks(document.getElementById('mainContent'));
  } else { toast(d.error, 'error'); }
}

async function startTasks() {
  const d = await api('/tasks/start', { method: 'POST' });
  if (d.success) {
    toast('任务开始执行！', 'success');
    document.getElementById('btnStartTasks').style.display = 'none';
    document.getElementById('btnStopTasks').style.display = '';
  } else { toast(d.error || '启动失败', 'error'); }
}

async function stopTasks() {
  const d = await api('/tasks/stop', { method: 'POST' });
  if (d.success) {
    toast('任务正在停止...', 'warning');
    document.getElementById('btnStartTasks').style.display = '';
    document.getElementById('btnStopTasks').style.display = 'none';
  }
}

async function checkRunningStatus() {
  const d = await api('/tasks/running');
  if (d.success && d.data.isRunning) {
    if (document.getElementById('btnStartTasks')) document.getElementById('btnStartTasks').style.display = 'none';
    if (document.getElementById('btnStopTasks')) document.getElementById('btnStopTasks').style.display = '';
    const banner = document.getElementById('taskRunningBanner');
    if (banner) {
      const p = d.data.progress || {};
      const done = (p.completed||0) + (p.failed||0) + (p.skipped||0);
      const pct = p.total > 0 ? Math.round(done / p.total * 100) : 0;
      const elapsed = d.data.elapsed || 0;
      const avgPerTask = done > 0 ? elapsed / done : 0;
      const remaining = p.total - done;
      const eta = avgPerTask > 0 ? Math.round(remaining * avgPerTask) : 0;
      const etaStr = eta > 60 ? `${Math.floor(eta/60)}分${eta%60}秒` : `${eta}秒`;
      const taskInfo = d.data.currentTaskInfo;
      banner.innerHTML = `
        <div class="running-banner">
          <div style="flex:1;">
            <div class="flex items-center gap-4">
              <div class="pulse"></div>
              <div>
                <strong>正在执行${taskInfo ? ` — ${taskInfo.siteName}` : ''}...</strong>
                <div class="progress-detail">
                  <div class="pd-item"><div class="pd-dot green"></div> ${p.completed||0}</div>
                  <div class="pd-item"><div class="pd-dot red"></div> ${p.failed||0}</div>
                  <div class="pd-item"><div class="pd-dot yellow"></div> ${p.skipped||0}</div>
                  <div class="pd-item"><div class="pd-dot blue"></div> 剩余 ${remaining}</div>
                </div>
              </div>
            </div>
            <div class="progress-bar" style="margin-top:10px;"><div class="progress-fill" style="width:${pct}%"></div></div>
            <div class="eta">${pct}%${eta > 0 ? ` · 预计剩余 ${etaStr}` : ''}</div>
          </div>
          <button class="btn btn-danger btn-sm" onclick="stopTasks()" style="margin-left:16px;">⏹ 停止</button>
        </div>
      `;
    }
  }
}

async function retryAllFailed() {
  if (!confirm('确定要将所有失败和跳过的任务重新排队吗？')) return;
  const d = await api('/tasks/retry-all', { method: 'POST' });
  if (d.success) {
    toast(`已重新排队 ${d.data.updated} 个任务`, 'success');
    loadTasks(currentTaskFilter);
  } else { toast(d.error || '操作失败', 'error'); }
}

async function retryTask(id) {
  const d = await api(`/tasks/${id}/retry`, { method: 'POST' });
  if (d.success) { toast('任务已重新排队', 'success'); loadTasks(currentTaskFilter); }
}

async function deleteTask(id) {
  if (!confirm('确定删除这个任务吗？')) return;
  const d = await api(`/tasks/${id}`, { method: 'DELETE' });
  if (d.success) { toast('任务已删除', 'success'); loadTasks(currentTaskFilter); }
}

function viewScreenshots(taskId) {
  window.open(`/task-screenshots/${taskId}/`, '_blank');
}

// ======================================
// === REPORTS PAGE ===
// ======================================
async function renderReports(container) {
  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">数据报告</div><div class="page-subtitle">提交数据和外链统计</div></div>
    </div>
    <div class="page-body fade-in">
      <div class="tabs">
        <div class="tab active" onclick="loadReportTab('backlinks', this)">外链列表</div>
        <div class="tab" onclick="loadReportTab('product-stats', this)">产品统计</div>
        <div class="tab" onclick="loadReportTab('site-stats', this)">站点排行</div>
        <div class="tab" onclick="loadReportTab('ai-spend', this)">AI 消耗</div>
      </div>
      <div id="reportContent">加载中...</div>
    </div>
  `;
  await loadReportTab('backlinks');
}

async function loadReportTab(tab, el) {
  if (el) {
    el.parentElement.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    el.classList.add('active');
  }

  const d = await api(`/reports/${tab}`);
  if (!d.success) return;

  if (tab === 'backlinks') {
    if (!d.data.length) {
      document.getElementById('reportContent').innerHTML = '<div class="empty-state"><div class="empty-icon">🔗</div><div class="empty-title">暂无外链</div></div>';
      return;
    }
    document.getElementById('reportContent').innerHTML = `
      <div class="card"><div class="table-wrapper"><table>
        <thead><tr><th>产品</th><th>目录站</th><th>外链 URL</th><th>提交时间</th></tr></thead>
        <tbody>${d.data.map(b => `
          <tr>
            <td>${b.productName}</td>
            <td>${b.siteName}</td>
            <td><a href="${b.submittedUrl}" target="_blank" style="color:var(--accent)" class="text-truncate">${b.submittedUrl}</a></td>
            <td style="color:var(--text-muted)">${b.completedAt}</td>
          </tr>
        `).join('')}</tbody>
      </table></div></div>
    `;
  } else if (tab === 'product-stats') {
    document.getElementById('reportContent').innerHTML = `
      <div class="card"><div class="table-wrapper"><table>
        <thead><tr><th>产品</th><th>URL</th><th>总任务</th><th>成功</th><th>失败</th><th>跳过</th><th>待处理</th></tr></thead>
        <tbody>${d.data.map(s => `
          <tr>
            <td><strong>${s.name}</strong></td>
            <td><a href="${s.url}" target="_blank" style="color:var(--accent)">${s.url}</a></td>
            <td>${s.totalTasks}</td>
            <td style="color:var(--success)">${s.successCount}</td>
            <td style="color:var(--danger)">${s.failedCount}</td>
            <td style="color:var(--warning)">${s.skippedCount}</td>
            <td style="color:var(--info)">${s.pendingCount}</td>
          </tr>
        `).join('')}</tbody>
      </table></div></div>
    `;
  } else if (tab === 'site-stats') {
    const sites = d.data.filter(s => s.totalSubmissions > 0);
    if (!sites.length) {
      document.getElementById('reportContent').innerHTML = '<div class="empty-state"><div class="empty-icon">📊</div><div class="empty-title">暂无提交数据</div></div>';
      return;
    }
    const rankClass = i => i === 0 ? 'gold' : i === 1 ? 'silver' : i === 2 ? 'bronze' : 'default';
    const rateColor = r => r >= 80 ? 'var(--success)' : r >= 40 ? 'var(--warning)' : 'var(--danger)';
    document.getElementById('reportContent').innerHTML = `
      <div class="card"><div class="table-wrapper"><table>
        <thead><tr><th>#</th><th>站点</th><th>DR</th><th>成功率</th><th>提交数</th><th>成功</th><th>平均耗时</th><th>常见错误</th></tr></thead>
        <tbody>${sites.map((s, i) => `
          <tr>
            <td><span class="rank-num ${rankClass(i)}">${i+1}</span></td>
            <td><a href="${s.url}" target="_blank" style="color:var(--accent)">${s.name || s.url}</a></td>
            <td>${s.dr || '—'}</td>
            <td><strong style="color:${rateColor(s.successRate)}">${s.successRate}%</strong></td>
            <td>${s.totalSubmissions}</td>
            <td style="color:var(--success)">${s.successCount}</td>
            <td style="color:var(--text-muted)">${s.avgSubmitTime ? s.avgSubmitTime.toFixed(1) + 's' : '—'}</td>
            <td style="color:var(--text-muted);font-size:12px;">${s.errorTypes ? s.errorTypes.split(',').filter(e => e).slice(0,2).join(', ') : '—'}</td>
          </tr>
        `).join('')}</tbody>
      </table></div></div>
    `;
  } else if (tab === 'ai-spend') {
    const t = d.data.total || {};
    document.getElementById('reportContent').innerHTML = `
      <div class="stat-grid" style="margin-bottom:16px;">
        <div class="stat-card accent"><div class="stat-icon">🤖</div><div class="stat-value">${t.calls || 0}</div><div class="stat-label">总 API 调用</div></div>
        <div class="stat-card info"><div class="stat-icon">📝</div><div class="stat-value">${t.tokens ? Math.round(t.tokens/1000) + 'K' : '0'}</div><div class="stat-label">总 Token 消耗</div></div>
        <div class="stat-card warning"><div class="stat-icon">💰</div><div class="stat-value">$${t.cost ? t.cost.toFixed(4) : '0'}</div><div class="stat-label">估算成本</div></div>
      </div>
      ${d.data.daily?.length ? `<div class="card"><div class="card-header"><span class="card-title">每日消耗</span></div><div class="card-body">
        <div class="bar-chart">${d.data.daily.map(r => {
          const maxTokens = Math.max(...d.data.daily.map(x => x.tokens || 0));
          const pct = maxTokens > 0 ? Math.round((r.tokens || 0) / maxTokens * 100) : 0;
          return `<div class="bar-row"><div class="bar-label">${r.date}</div><div class="bar-track"><div class="bar-fill blue" style="width:${pct}%">${r.calls}次</div></div><div class="bar-value">${Math.round((r.tokens||0)/1000)}K</div></div>`;
        }).join('')}</div>
      </div></div>` : '<div class="empty-state"><div class="empty-title">暂无消耗数据</div></div>'}
    `;
  }
}

// ======================================
// === SETTINGS PAGE ===
// ======================================
async function renderSettings(container) {
  container.innerHTML = `
    <div class="page-header">
      <div><div class="page-title">设置</div><div class="page-subtitle">系统配置和参数设置</div></div>
    </div>
    <div class="page-body fade-in" id="settingsContent">加载中...</div>
  `;

  const d = await api('/settings');
  if (!d.success) return;
  const c = d.data;

  document.getElementById('settingsContent').innerHTML = `
    <form id="settingsForm" onsubmit="saveSettings(event)">
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;">
        
        <!-- Registration -->
        <div class="card">
          <div class="card-header"><span class="card-title">🔐 注册账号</span></div>
          <div class="card-body">
            <div class="form-group">
              <label class="form-label">固定用户名</label>
              <input class="form-input" name="reg_username" value="${c.registration?.username || ''}">
            </div>
            <div class="form-group">
              <label class="form-label">固定密码</label>
              <input class="form-input" type="password" name="reg_password" value="${c.registration?.password || ''}">
            </div>
            <div class="form-group">
              <label class="form-label">注册邮箱 (Gmail)</label>
              <input class="form-input" type="email" name="reg_email" value="${c.registration?.email || ''}">
            </div>
          </div>
        </div>

        <!-- AI API -->
        <div class="card">
          <div class="card-header"><span class="card-title">🤖 AI API</span></div>
          <div class="card-body">
            <div class="form-group">
              <label class="form-label">API Base URL</label>
              <input class="form-input" name="ai_baseUrl" value="${c.ai?.baseUrl || ''}" placeholder="https://api.xxx.com/v1">
            </div>
            <div class="form-group">
              <label class="form-label">API Key</label>
              <input class="form-input" name="ai_apiKey" value="${c.ai?.apiKey || ''}" placeholder="sk-...">
            </div>
            <div class="form-group">
              <label class="form-label">模型</label>
              <input class="form-input" name="ai_model" value="${c.ai?.model || 'gpt-5.4'}">
            </div>
          </div>
        </div>

        <!-- Proxy -->
        <div class="card">
          <div class="card-header"><span class="card-title">🌐 代理</span></div>
          <div class="card-body">
            <div class="form-group flex items-center gap-4">
              <label class="form-label" style="margin:0;">启用代理</label>
              <label class="toggle">
                <input type="checkbox" name="proxy_enabled" ${c.proxy?.enabled ? 'checked' : ''}>
                <span class="toggle-slider"></span>
              </label>
            </div>
            <div class="form-row">
              <div class="form-group">
                <label class="form-label">主机</label>
                <input class="form-input" name="proxy_host" value="${c.proxy?.host || '127.0.0.1'}">
              </div>
              <div class="form-group">
                <label class="form-label">端口</label>
                <input class="form-input" name="proxy_port" type="number" value="${c.proxy?.port || 7890}">
              </div>
            </div>
          </div>
        </div>

        <!-- Browser -->
        <div class="card">
          <div class="card-header"><span class="card-title">🖥️ 浏览器</span></div>
          <div class="card-body">
            <div class="form-group flex items-center gap-4">
              <label class="form-label" style="margin:0;">无头模式</label>
              <label class="toggle">
                <input type="checkbox" name="browser_headless" ${c.browser?.headless !== false ? 'checked' : ''}>
                <span class="toggle-slider"></span>
              </label>
            </div>
            <div class="form-hint">关闭无头模式可以看到浏览器实际操作过程</div>
          </div>
        </div>

        <!-- CAPTCHA Service -->
        <div class="card">
          <div class="card-header">
            <span class="card-title">🔓 验证码服务</span>
            <button type="button" class="btn btn-ghost btn-sm" onclick="checkCaptchaBalance()" id="btnCheckBalance">💰 查余额</button>
          </div>
          <div class="card-body">
            <div class="form-group flex items-center gap-4">
              <label class="form-label" style="margin:0;">启用验证码自动解决</label>
              <label class="toggle">
                <input type="checkbox" name="captcha_enabled" ${c.captcha?.enabled ? 'checked' : ''}>
                <span class="toggle-slider"></span>
              </label>
            </div>
            <div class="form-hint" style="margin-bottom:12px;">启用后，遇到 reCAPTCHA / hCaptcha / Turnstile 将自动调用服务解决</div>
            <div id="captchaBalanceInfo" style="margin-bottom:12px;"></div>
            <div class="form-group">
              <label class="form-label">服务商</label>
              <select class="form-select" name="captcha_provider">
                <option value="capsolver" ${c.captcha?.provider === 'capsolver' ? 'selected' : ''}>CapSolver (capsolver.com)</option>
                <option value="2captcha" ${c.captcha?.provider === '2captcha' ? 'selected' : ''}>2Captcha (2captcha.com)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">API Key</label>
              <input class="form-input" name="captcha_apiKey" value="${c.captcha?.apiKey || ''}" placeholder="输入验证码服务的 API Key">
            </div>
            <div class="form-group">
              <label class="form-label">超时时间 (毫秒)</label>
              <input class="form-input" name="captcha_timeout" type="number" value="${c.captcha?.timeout || 120000}" placeholder="120000">
              <div class="form-hint">等待验证码解决的最长时间，默认 120 秒</div>
            </div>
          </div>
        </div>

        <!-- Submission Pacing -->
        <div class="card" style="grid-column:span 2;">
          <div class="card-header"><span class="card-title">⏱️ 提交节奏</span></div>
          <div class="card-body">
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:16px;">
              <div class="form-group">
                <label class="form-label">最小间隔 (秒)</label>
                <input class="form-input" name="sub_minInterval" type="number" value="${c.submission?.minInterval || 30}">
              </div>
              <div class="form-group">
                <label class="form-label">最大间隔 (秒)</label>
                <input class="form-input" name="sub_maxInterval" type="number" value="${c.submission?.maxInterval || 120}">
              </div>
              <div class="form-group">
                <label class="form-label">每小时上限</label>
                <input class="form-input" name="sub_maxPerHour" type="number" value="${c.submission?.maxPerHour || 30}">
              </div>
              <div class="form-group">
                <label class="form-label">每日上限</label>
                <input class="form-input" name="sub_maxPerDay" type="number" value="${c.submission?.maxPerDay || 100}">
              </div>
            </div>
          </div>
        </div>

        <!-- Server -->
        <div class="card" style="grid-column:span 2;">
          <div class="card-header"><span class="card-title">🔒 服务器</span></div>
          <div class="card-body">
            <div class="form-row">
              <div class="form-group">
                <label class="form-label">服务端口</label>
                <input class="form-input" name="server_port" type="number" value="${c.server?.port || 3700}">
              </div>
              <div class="form-group">
                <label class="form-label">访问密码</label>
                <input class="form-input" type="password" name="server_password" value="${c.server?.password || ''}">
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="flex justify-between mt-4">
        <div></div>
        <button type="submit" class="btn btn-primary btn-lg">💾 保存设置</button>
      </div>
    </form>
  `;
}

async function saveSettings(e) {
  e.preventDefault();
  const f = e.target;
  const body = {
    registration: {
      username: f.reg_username.value,
      password: f.reg_password.value,
      email: f.reg_email.value,
    },
    ai: {
      baseUrl: f.ai_baseUrl.value,
      apiKey: f.ai_apiKey.value,
      model: f.ai_model.value,
    },
    proxy: {
      enabled: f.proxy_enabled.checked,
      host: f.proxy_host.value,
      port: parseInt(f.proxy_port.value),
    },
    browser: {
      headless: f.browser_headless.checked,
    },
    captcha: {
      enabled: f.captcha_enabled.checked,
      provider: f.captcha_provider.value,
      apiKey: f.captcha_apiKey.value,
      timeout: parseInt(f.captcha_timeout.value) || 120000,
    },
    submission: {
      minInterval: parseInt(f.sub_minInterval.value),
      maxInterval: parseInt(f.sub_maxInterval.value),
      maxPerHour: parseInt(f.sub_maxPerHour.value),
      maxPerDay: parseInt(f.sub_maxPerDay.value),
    },
    server: {
      port: parseInt(f.server_port.value),
      password: f.server_password.value,
    }
  };

  const d = await api('/settings', { method: 'PUT', body: JSON.stringify(body) });
  if (d.success) toast('设置已保存', 'success');
  else toast(d.error, 'error');
}

async function checkCaptchaBalance() {
  const btn = document.getElementById('btnCheckBalance');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ 查询中...'; }
  try {
    const d = await api('/settings/captcha-balance');
    const info = document.getElementById('captchaBalanceInfo');
    if (d.success && d.data.balance != null) {
      if (info) info.innerHTML = `<div class="badge badge-success" style="font-size:14px;padding:6px 12px;">💰 ${d.data.provider} 余额: <strong>${d.data.balance}</strong></div>`;
      toast(`余额: ${d.data.balance}`, 'success');
    } else {
      if (info) info.innerHTML = `<div class="badge badge-warning" style="font-size:14px;padding:6px 12px;">${d.data?.message || '无法获取余额'}</div>`;
      toast(d.data?.message || '无法获取余额', 'warning');
    }
  } catch (err) {
    toast('查询余额失败: ' + err.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '💰 查余额'; }
  }
}
