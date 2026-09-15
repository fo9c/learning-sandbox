'use strict';

const $ = (id) => document.getElementById(id);
const icon = (name, extra = '') => `<svg ${extra}><use href="#i-${name}"/></svg>`;
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const api = window.inquiry;
const activeStatuses = new Set(['running', 'paused', 'waiting_user']);
const recordLabels = { sent: '页面已出现消息', collected: '已采集', unconfirmed: '发送待核实', failed: '异常', skipped: '已跳过', sending: '正在发送' };
const taskLabels = { running: '执行中', paused: '已暂停', waiting_user: '等待处理', stopped: '已结束', completed: '已完成', failed: '任务异常' };
const phaseLabels = { starting: '准备任务', searching: '正在查找工厂', collecting: '采集商家信息', opening_chat: '打开商家聊天', checking_login: '检测登录状态', sending: '正在发送消息', waiting: '等待下次发送', next_page: '翻页查找', paginating: '翻页查找', waiting_user: '等待手动处理', completed: '任务完成', stopped: '任务已结束', failed: '任务异常' };
const regionCities = {
  '': [], '江浙沪': [], '华东区': [], '华南区': [], '华中区': [], '华北区': [], '海外': [],
  '北京': ['北京'], '上海': ['上海'], '天津': ['天津'], '重庆': ['重庆'],
  '广东': ['广州','深圳','东莞','佛山','汕头','中山','惠州','江门','珠海','揭阳','潮州','湛江','肇庆','清远','茂名','阳江','韶关','梅州','河源','汕尾','云浮'],
  '浙江': ['杭州','金华','宁波','丽水','温州','湖州','绍兴','衢州','台州','舟山','嘉兴','义乌'],
  '江苏': ['南京','苏州','无锡','常州','南通','扬州','镇江','泰州','徐州','盐城','连云港','淮安','宿迁'],
  '山东': ['济南','青岛','烟台','潍坊','临沂','淄博','济宁','威海','泰安','德州','聊城','滨州','东营','菏泽','日照','枣庄'],
  '河北': ['石家庄','唐山','保定','廊坊','沧州','邯郸','邢台','衡水','承德','秦皇岛','张家口'],
  '河南': ['郑州','洛阳','许昌','新乡','焦作','安阳','南阳','商丘','周口','信阳','开封','平顶山','驻马店','濮阳','漯河','鹤壁','三门峡','济源'],
  '福建': ['福州','厦门','泉州','漳州','莆田','南平','三明','龙岩','宁德'],
  '安徽': ['合肥','芜湖','马鞍山','安庆','滁州','阜阳','蚌埠','六安','黄山','宣城','宿州','淮南','淮北','亳州','池州','铜陵'],
  '广西': ['南宁','柳州','桂林','玉林','梧州','贵港','北海','百色','河池','贺州','钦州','防城港','来宾','崇左'],
  '山西': ['太原','大同','运城','临汾','晋中','长治','晋城','吕梁','忻州','朔州','阳泉'],
  '海南': ['海口','三亚','儋州','琼海','文昌','万宁','东方','五指山'],
  '辽宁': ['沈阳','大连','鞍山','抚顺','营口','锦州','丹东','盘锦','本溪','辽阳','朝阳','阜新','铁岭','葫芦岛'],
  '吉林': ['长春','吉林','四平','辽源','通化','白山','松原','白城','延边'],
  '黑龙江': ['哈尔滨','齐齐哈尔','牡丹江','佳木斯','大庆','绥化','鸡西','鹤岗','双鸭山','伊春','七台河','黑河'],
  '湖北': ['武汉','宜昌','襄阳','荆州','黄石','孝感','荆门','十堰','黄冈','咸宁','随州','恩施','仙桃','潜江','天门'],
  '湖南': ['长沙','株洲','湘潭','衡阳','岳阳','常德','益阳','郴州','娄底','邵阳','永州','怀化','张家界','湘西'],
  '江西': ['南昌','九江','赣州','上饶','吉安','宜春','抚州','景德镇','萍乡','新余','鹰潭'],
  '新疆': ['乌鲁木齐','克拉玛依','吐鲁番','哈密','昌吉','喀什','阿克苏','库尔勒','伊犁'],
  '青海': ['西宁','海东','海西','海北','黄南','海南','果洛','玉树'],
  '陕西': ['西安','咸阳','宝鸡','渭南','汉中','榆林','延安','安康','商洛','铜川'],
  '甘肃': ['兰州','天水','酒泉','张掖','武威','庆阳','白银','平凉','定西','陇南','嘉峪关','金昌'],
  '宁夏': ['银川','吴忠','石嘴山','固原','中卫'],
  '云南': ['昆明','曲靖','玉溪','大理','楚雄','红河','文山','昭通','保山','丽江','普洱','临沧'],
  '贵州': ['贵阳','遵义','六盘水','安顺','毕节','铜仁','黔东南','黔南','黔西南'],
  '西藏': ['拉萨','日喀则','昌都','林芝','山南','那曲','阿里'],
  '四川': ['成都','绵阳','德阳','宜宾','泸州','南充','乐山','眉山','自贡','内江','遂宁','广元','达州','广安','巴中','雅安','资阳','攀枝花'],
  '内蒙古': ['呼和浩特','包头','鄂尔多斯','赤峰','通辽','呼伦贝尔','乌兰察布','巴彦淖尔','乌海','锡林郭勒'],
  '香港': [], '澳门': [], '台湾': ['台北','新北','台中','台南','高雄','桃园','新竹']
};
let state = { login: { status: 'unknown' }, browser: { open: false }, task: null, records: [], templates: [], logs: [] };
let currentView = 'discovery';
let renderedCaptureKey = '';
let latestCaptureId = null;
let templateSignature = '';
let configRestored = false;
let pendingConfig = null;
let editingTemplateId = null;
let actionPending = false;
let renderedRecordsKey = '';
let viewingRecordId = null;
const pendingCalls = new Set();

function missingFilterText(filters) {
  const labels = { province: '省份', city: '城市', keyword: '关键词' };
  return (Array.isArray(filters) ? filters : []).map(item => typeof item === 'string' ? labels[item] || item : `${labels[item?.field] || item?.field || '条件'}${item?.value ? `：${item.value}` : ''}`).join('、');
}

function filterEvidence(record) {
  if (record.filtersVerified === true) return '<span class="filter-badge verified">页面条件已核对</span>';
  if (record.filtersVerified !== false && !['search_results', 'current_page'].includes(record.scope)) return '';
  const missing = missingFilterText(record.missingFilters);
  return `<span class="filter-badge unverified">条件未核对</span>${missing ? `<div class="missing-filters">未核对 ${escapeHtml(missing)}</div>` : '<div class="missing-filters">请核对候选是否符合采购条件</div>'}`;
}

function canResolveRecord(record) {
  return record.status === 'collected' && Boolean(record.factoryUrl) && ['current_page', 'search_results'].includes(record.scope);
}

function linkActionsDisabled() {
  return Boolean(actionPending || state.discovery?.busy || pendingCalls.has('discovery') || pendingCalls.has('open-merchant') || activeStatuses.has(state.task?.status));
}

function errorMessage(error, fallback = '操作未完成，请重试。') {
  const original = String(typeof error === 'string' ? error : error?.message || '').trim();
  if (!original) return fallback;
  let message = original;
  const remotePrefix = /^(?:Error:\s*)?Error invoking remote method\s+(?:'[^'\r\n]+'|"[^"\r\n]+"):\s*/;
  while (remotePrefix.test(message)) {
    const reason = message.replace(remotePrefix, '').replace(/^Error:\s*/, '').trim();
    // Keep an incomplete error intact so a missing remote reason stays visible.
    if (!reason) break;
    message = reason;
  }
  return message;
}

function toast(message, type = 'info') {
  if (type === 'error') message = errorMessage(message);
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `${icon(type === 'error' ? 'info' : 'check')}<span>${escapeHtml(message)}</span>`;
  $('toast-stack').append(el);
  window.setTimeout(() => el.remove(), type === 'error' ? 7000 : 4200);
}

async function invoke(method, ...args) {
  if (!api || typeof api[method] !== 'function') throw new Error('请从询盘工作台桌面应用打开此界面。');
  const result = await api[method](...args);
  if (result && Array.isArray(result.records) && result.login) applyState(result);
  return result;
}

async function withBusy(key, elements, action) {
  if (pendingCalls.has(key)) return;
  pendingCalls.add(key);
  const buttons = Array.from(elements || []);
  buttons.forEach(el => { el.disabled = true; });
  if (key === 'open-merchant') renderTask();
  try { return await action(); }
  catch (error) { toast(errorMessage(error), 'error'); return undefined; }
  finally { pendingCalls.delete(key); buttons.forEach(el => { el.disabled = false; }); renderLogin(); renderTask(); }
}

function formatDate(value, withDate = false) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-CN', withDate ? {month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false} : {hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
}

function setView(view) {
  if (!['discovery', 'task', 'records', 'templates'].includes(view)) return;
  currentView = view;
  document.querySelectorAll('.view').forEach(el => el.classList.toggle('active', el.id === `view-${view}`));
  document.querySelectorAll('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.view === view));
  const titles = { discovery: ['先找到商家，再核对聊天入口', '采集当前页的真实商家与链接，自动发送已关闭。'], task: ['查找候选商家', '后台收集商家列表，保留实际地区与尚未核对的条件，不发送消息。'], records: ['查看商家与核对记录', '查询条件与商家实际地区分别记录，聊天入口可逐家核对。'], templates: ['好的沟通，从第一句话开始', '为不同的采购场景，准备合适的开场白。'] };
  $('page-title').innerHTML = `${titles[view][0]}<span class="edition">只读验证</span>`;
  $('page-subtitle').textContent = titles[view][1];
  if (view === 'records') renderHistory();
  if (view === 'templates') renderTemplates();
}

function populateRegions() {
  $('province').innerHTML = Object.keys(regionCities).map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name || '所有地区')}</option>`).join('');
  $('province').addEventListener('change', () => { $('city').value = ''; updateCities(); persistConfig(); });
  updateCities();
}

function updateCities() {
  const province = $('province').value;
  $('cities').innerHTML = (regionCities[province] || []).map(city => `<option value="${escapeHtml(city)}"></option>`).join('');
  $('city').placeholder = ['北京','上海','天津','重庆'].includes(province) ? '全部区域' : '全部城市 / 输入城市';
}

function getConfig() {
  return {
    keyword: $('keyword').value.trim(), province: $('province').value, city: $('city').value.trim(),
    limit: Number($('limit').value), intervalSeconds: Number($('interval').value),
    templateId: $('template').value, message: $('message').value.trim(),
    skipContacted: $('skip-contacted').checked,
    mode: 'preview'
  };
}

function persistConfig() {
  try { localStorage.setItem('inquiry-draft-v1', JSON.stringify(getConfig())); } catch (_) {}
}

function restoreConfig() {
  if (configRestored) return;
  configRestored = true;
  let config;
  try { config = JSON.parse(localStorage.getItem('inquiry-draft-v1')); } catch (_) {}
  if (!config) {
    const first = state.templates[0];
    if (first) { $('template').value = first.id; $('message').value = first.message; }
    updateForm(); return;
  }
  $('keyword').value = config.keyword || '';
  $('province').value = Object.hasOwn(regionCities, config.province) ? config.province : '';
  updateCities();
  $('city').value = config.city || '';
  $('limit').value = Number.isInteger(config.limit) && config.limit >= 1 && config.limit <= 500 ? config.limit : 10;
  $('interval').value = Number.isFinite(config.intervalSeconds) && config.intervalSeconds >= 10 && config.intervalSeconds <= 300 ? config.intervalSeconds : 30;
  $('template').value = state.templates.some(t => t.id === config.templateId) ? config.templateId : '';
  $('message').value = config.message || '';
  $('skip-contacted').checked = config.skipContacted !== false;
  // Every launch begins in preview mode. A sending task always has an explicit review step.
  document.querySelector('input[name="mode"][value="preview"]').checked = true;
  updateForm();
}

function updateForm() {
  const config = getConfig();
  $('message-length').textContent = `${[...$('message').value].length} / 500`;
  $('mode-description').textContent = '条件尚未核对时也会保留候选，并标明缺失条件。全程不发送消息。';
  $('start-task').querySelector('span').textContent = '开始查找候选';
  $('interval').closest('.field').style.opacity = config.mode === 'preview' ? '.6' : '1';
  $('form-error').hidden = true;
}

function applyState(next) {
  if (!next || typeof next !== 'object') return;
  state = { ...state, ...next, records: Array.isArray(next.records) ? next.records : state.records, templates: Array.isArray(next.templates) ? next.templates : state.templates, logs: Array.isArray(next.logs) ? next.logs : state.logs };
  renderLogin();
  renderDiscovery();
  renderTemplateOptions();
  restoreConfig();
  renderTask();
  const recordsKey = JSON.stringify([state.task?.id, state.task?.status, state.discovery?.busy, state.records]);
  if (recordsKey !== renderedRecordsKey) {
    renderedRecordsKey = recordsKey;
    renderTaskRecords();
    renderHistory();
  }
  if ($('record-dialog').open && viewingRecordId) renderRecordDetail(viewingRecordId);
  renderLogs();
  if (currentView === 'templates') renderTemplates();
  $('nav-record-count').textContent = state.records.length > 999 ? '999+' : state.records.length;
  $('app-version').textContent = state.app?.version ? `v${state.app.version}` : '';
}

function renderLogin() {
  const login = state.login || {};
  const meta = {
    unknown: ['尚未检测', 'neutral', '点击「官网登录」，使用 1688 官网顶部的登录入口。'],
    logged_in: ['已登录', 'success', login.account ? `当前账号：${login.account}` : '已识别登录状态，可以创建任务。'],
    logged_out: ['未登录', 'neutral', '请在 1688 官网完成登录，随后点击「检测登录」。'],
    login_failed: ['登录异常', 'warning', '登录跳转未完成，请从 1688 官网重新登录。'],
    verification: ['需要验证', 'warning', '请切换到浏览器，完成页面上的安全验证。']
  }[login.status] || ['尚未检测', 'neutral', '请检测当前登录状态。'];
  $('login-badge').className = `badge ${meta[1]}`;
  $('login-badge').textContent = meta[0];
  $('login-detail').textContent = login.detail ? errorMessage(login.detail) : meta[2];
  if (login.account && login.detail && !login.detail.includes(login.account)) $('login-detail').textContent = `${login.account} · ${errorMessage(login.detail)}`;
  const browser = state.browser || {};
  $('browser-status').textContent = !browser.open ? '浏览器尚未启动' : browser.visible ? '浏览器已显示' : '浏览器在后台';
  $('browser-status').classList.toggle('background', Boolean(browser.open && !browser.visible));
  document.querySelectorAll('[data-browser-open-label]').forEach(label => { label.textContent = browser.open && browser.visible ? '查看浏览器' : '显示浏览器'; });
  $('hide-browser-button').hidden = !browser.open || !browser.visible;
  $('hide-browser-button').disabled = pendingCalls.has('browser-account');
}

function renderTask() {
  const task = state.task;
  const active = task && activeStatuses.has(task.status);
  const badge = $('task-badge');
  const config = task?.config || {};
  badge.textContent = task ? (taskLabels[task.status] || task.status) : '待开始';
  badge.className = `badge ${task?.status === 'running' ? 'running' : task?.status === 'completed' ? 'success' : task?.status === 'failed' ? 'error' : ['waiting_user', 'paused'].includes(task?.status) ? 'warning' : 'neutral'}`;
  $('task-description').textContent = task ? `查询条件：${config.keyword || '工厂寻源'} · ${[config.province, config.city].filter(Boolean).join(' / ') || '所有地区'} · ${config.mode === 'send' ? '历史发送任务' : '候选采集'}` : '创建任务后，可在这里查看后台查找进度';
  $('metric-processed').innerHTML = `${Number(task?.processed || 0)}<small> / ${Number(config.limit || 0)}</small>`;
  $('metric-secondary-label').textContent = config.mode === 'send' ? '页面已出现消息' : '条件待核对';
  $('metric-sent').textContent = Number(config.mode === 'send' ? task?.sent || 0 : task?.unverifiedCount || 0);
  $('metric-other').innerHTML = `${Number(task?.skipped || 0)}<small> / ${Number(task?.failed || 0) + Number(task?.unconfirmed || 0)}</small>`;
  $('task-progress').style.width = `${config.limit ? Math.min(100, (task.processed || 0) / config.limit * 100) : 0}%`;
  $('task-phase').innerHTML = `<span class="status-dot${task?.status === 'running' ? ' running pulse' : ''}"></span><span>${escapeHtml(task?.message ? errorMessage(task.message) : phaseLabels[task?.phase] || '等待开始')}</span>`;
  $('task-page').textContent = task?.page ? `第 ${task.page} 页` : '自动分页';
  const requiresUser = task?.status === 'waiting_user';
  const taskFailure = task?.status === 'failed';
  const waitingCode = task?.waitingCode || task?.errorCode || '';
  const loginGate = ['NEEDS_LOGIN', 'VERIFICATION'].includes(waitingCode) || !waitingCode && /登录|登陆|验证码|人工验证|安全验证|滑块/.test(task?.message || '');
  $('task-alert').hidden = !requiresUser && !taskFailure;
  $('task-alert').querySelector('span').textContent = `${task?.message ? errorMessage(task.message) : '任务需要处理。'}${requiresUser ? loginGate ? ' 完成页面上的登录或验证后，回到工作台点击“继续任务”。' : ' 结果暂不可继续读取；请查看本页运行动态，处理后点击“继续任务”，或结束任务调整条件。' : ''}`;
  $('task-alert').querySelector('button').textContent = loginGate ? '查看登录 / 验证页' : '手动查看页面';
  const unverifiedCount = Number(task?.unverifiedCount || 0);
  const missing = missingFilterText(task?.missingFilters);
  $('task-filter-warning').hidden = !unverifiedCount && !missing;
  $('task-filter-warning').innerHTML = `<strong>${unverifiedCount ? `${unverifiedCount} 家候选的条件尚未核对` : '查询条件尚未核对'}</strong><span>${escapeHtml(missing ? `未核对 ${missing}。` : '')} 这些记录仅代表网页中出现的商家，请按页面实际地区核对；未发送消息。</span>`;
  $('task-controls').hidden = !active;
  $('pause-task').hidden = task?.status !== 'running';
  $('resume-task').hidden = !['paused', 'waiting_user'].includes(task?.status);
  $('resume-task').textContent = requiresUser && loginGate ? '已完成登录 / 验证，继续任务' : '继续任务';
  $('config-fields').disabled = Boolean(active || actionPending);
  document.querySelectorAll('input[name="mode"]').forEach(input => { input.disabled = Boolean(active || actionPending || state.discovery?.busy || input.value === 'send'); });
  $('start-task').disabled = Boolean(active || actionPending || state.discovery?.busy);
  ['pause-task', 'resume-task', 'stop-task'].forEach(id => { $(id).disabled = actionPending || pendingCalls.has('task-control'); });
  document.querySelectorAll('[data-open-url], [data-resolve-chat]').forEach(button => { button.disabled = linkActionsDisabled(); });
}

function emptyState(title, description, type = 'factory', showSteps = false) {
  return `<div class="empty-state"><div class="empty-illustration">${icon(type)}</div><strong>${escapeHtml(title)}</strong><p>${description}</p>${showSteps ? `<div class="empty-steps"><span><b>1</b>选择品类</span>${icon('chevron')}<span><b>2</b>筛选地区</span>${icon('chevron')}<span><b>3</b>开始查找</span></div>` : ''}</div>`;
}

function sortedRecords(records) {
  return records.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function recordRowActions(record) {
  const disabled = linkActionsDisabled() ? 'disabled' : '';
  const factory = record.factoryUrl ? `<button class="text-button" data-open-url="${escapeHtml(record.factoryUrl)}" ${disabled}>打开工厂</button>` : '<span class="chat-state-label">工厂链接未取得</span>';
  const chat = record.chatUrl
    ? `<button class="text-button" data-open-url="${escapeHtml(record.chatUrl)}" ${disabled}>打开聊天</button>`
    : canResolveRecord(record) ? `<button class="text-button" data-resolve-chat="${escapeHtml(record.id)}" ${disabled}>${state.discovery?.busy === `chat:${record.id}` ? '正在获取…' : '获取聊天入口'}</button>` : '';
  const chatState = record.chatVerified ? '聊天商家已核对' : record.chatUrl ? '链接已有 · 对象未核对' : '聊天链接待获取';
  return `<div class="record-row-actions">${factory}${chat}<span class="chat-state-label">${chatState}</span><button class="text-button secondary-link" data-record="${escapeHtml(record.id)}">详情</button></div>`;
}

function recordsTable(records, compact) {
  return `<div class="table-wrap"><table class="records-table ${compact ? 'task-table' : ''}"><thead><tr><th>商家 / 条件核对</th><th class="region-col">页面实际地区</th>${!compact ? '<th>消息内容</th>' : ''}<th>执行结果</th><th class="time-col">${compact ? '时间' : '记录时间'}</th><th>打开页面 / 详情</th></tr></thead><tbody>${records.map(record => `<tr><td><button class="merchant-name" data-record="${escapeHtml(record.id)}" title="${escapeHtml(record.merchantName)}">${escapeHtml(record.merchantName || '未识别商家')}</button><div class="record-filter-evidence">${filterEvidence(record)}</div>${!compact ? `<div class="merchant-sub">${escapeHtml(record.memberId || '—')}</div>` : ''}</td><td class="region-col">${escapeHtml(record.region || '页面未提供')}</td>${!compact ? `<td><div class="record-message" title="${escapeHtml(record.message)}">${escapeHtml(record.message || '未发送消息')}</div></td>` : ''}<td><span class="status-label ${escapeHtml(record.status)}">${escapeHtml(record.status === 'collected' && record.scope === 'search_results' ? '已采集候选' : recordLabels[record.status] || record.status || '待处理')}</span></td><td class="time-col">${escapeHtml(formatDate(record.createdAt, !compact))}</td><td>${recordRowActions(record)}</td></tr>`).join('')}</tbody></table></div>`;
}

function renderTaskRecords() {
  const records = state.task ? sortedRecords(state.records.filter(r => r.taskId === state.task.id)) : [];
  const unverified = records.filter(record => record.filtersVerified === false).length;
  $('results-subtitle').textContent = records.length ? `已记录 ${records.length} 家${unverified ? ` · ${unverified} 家条件待核对` : ''} · 右侧可直接打开页面` : '保留页面实际地区与条件核对状态';
  if (!records.length) {
    $('task-records').innerHTML = emptyState(state.task && activeStatuses.has(state.task.status) ? '正在等待候选商家' : '候选列表会显示在这里', state.task && activeStatuses.has(state.task.status) ? '查找在后台进行，进度与异常会显示在工作台<br>出现登录或验证时，处理后点击继续任务' : '填写查询条件，开始查找候选<br>实际地区与条件核对状态将分别保留', 'factory', !state.task);
    return;
  }
  const displayed = records.slice(0, 8);
  $('task-records').innerHTML = recordsTable(displayed, true) + `<div class="task-table-note"><span>${records.length > 8 ? `最近 8 条 / 共 ${records.length} 条` : `共 ${records.length} 条记录`}</span><span>${state.task?.config?.mode === 'preview' ? '候选采集 · 未发送消息' : '发送结果以聊天页面可见状态为准'}</span></div>`;
}

function renderHistory() {
  const records = state.records;
  $('history-total').textContent = records.length;
  $('history-sent').textContent = records.filter(r => r.status === 'sent').length;
  $('history-collected').textContent = records.filter(r => r.status === 'collected').length;
  $('history-errors').textContent = records.filter(r => ['failed', 'unconfirmed'].includes(r.status)).length;
  const query = $('record-search').value.trim().toLowerCase();
  const status = $('record-status').value;
  const filtered = sortedRecords(records.filter(record => (status === 'all' || record.status === status) && (!query || [record.merchantName,record.region,record.message,record.memberId].some(value => String(value || '').toLowerCase().includes(query)))));
  $('history-count-label').textContent = filtered.length === records.length ? `共 ${records.length} 条记录` : `匹配 ${filtered.length} 条 / 共 ${records.length} 条记录`;
  $('history-records').innerHTML = filtered.length ? recordsTable(filtered.slice(0, 500), false) : emptyState(records.length ? '没有找到匹配记录' : '还没有联系记录', records.length ? '试试其他关键词，或更换筛选状态。' : '完成首次采集或询盘后，记录会自动保存在这里。', 'history');
  if (filtered.length > 500) $('history-count-label').textContent += ' · 展示最近 500 条，导出可查看全部';
  $('export-records').disabled = !records.length || pendingCalls.has('export');
}

function renderTemplateOptions() {
  const signature = JSON.stringify(state.templates);
  if (signature === templateSignature) return;
  templateSignature = signature;
  const selected = $('template').value;
  $('template').innerHTML = '<option value="">自定义话术</option>' + state.templates.map(template => `<option value="${escapeHtml(template.id)}">${escapeHtml(template.name)}</option>`).join('');
  $('template').value = state.templates.some(t => t.id === selected) ? selected : '';
}

function renderTemplates() {
  $('template-grid').innerHTML = state.templates.length ? state.templates.map(template => `<article class="template-card"><span class="template-icon">${icon('message')}</span><h3>${escapeHtml(template.name)}</h3><p>${escapeHtml(template.message)}</p><div class="template-card-actions"><button class="text-button" data-use-template="${escapeHtml(template.id)}">使用此话术${icon('arrow')}</button><button class="icon-button" data-edit-template="${escapeHtml(template.id)}" aria-label="编辑 ${escapeHtml(template.name)}">${icon('edit')}</button><button class="icon-button" data-delete-template="${escapeHtml(template.id)}" aria-label="删除 ${escapeHtml(template.name)}">${icon('trash')}</button></div></article>`).join('') : emptyState('准备你的第一条询盘话术', '点击右上角「新建话术」，把常用的开场白保存下来。', 'message');
}

function renderLogs() {
  const logs = (state.logs || []).slice().sort((a,b) => new Date(b.time) - new Date(a.time)).slice(0, 50);
  $('latest-log').textContent = logs.length ? `${formatDate(logs[0].time)}  ${errorMessage(logs[0].message, '')}` : '工作台已就绪，等待新任务。';
  $('log-list').innerHTML = logs.length ? logs.map(log => `<div class="log-row ${escapeHtml(log.level || '')}"><span>${escapeHtml(formatDate(log.time))}</span><span>${escapeHtml(errorMessage(log.message, ''))}</span></div>`).join('') : '<div class="log-row">暂无运行日志</div>';
}

function validateConfig(config) {
  if (!config.keyword) return '请先填写采购品类或搜索关键词。';
  if (!Number.isInteger(config.limit) || config.limit < 1 || config.limit > 500) return '本次商家数量须为 1–500 的整数。';
  if (!Number.isFinite(config.intervalSeconds) || config.intervalSeconds < 10 || config.intervalSeconds > 300) return '发送间隔须为 10–300 秒。';
  if (config.mode === 'send' && !config.message) return '请填写本次询盘要发送的话术。';
  if ([...config.message].length > 500) return '话术请控制在 500 字以内。';
  return '';
}

function showReview(config) {
  pendingConfig = { ...config };
  const summary = [['采购品类', config.keyword], ['所在地区', [config.province, config.city].filter(Boolean).join(' / ') || '所有地区'], ['计划联系', `${config.limit} 家商家`], ['发送间隔', `${config.intervalSeconds} 秒`], ['历史商家', config.skipContacted ? '跳过已联系商家' : '允许再次联系'], ['使用话术', state.templates.find(t => t.id === config.templateId)?.name || '自定义话术']];
  $('review-summary').innerHTML = summary.map(([label,value]) => `<div class="summary-item"><span>${label}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
  $('review-message').textContent = config.message.replaceAll('{{品类}}', config.keyword).replaceAll('{{商家名称}}', '【当前商家名称】');
  $('review-dialog').showModal();
  $('confirm-start').focus();
}

async function startTask(config) {
  if (actionPending || activeStatuses.has(state.task?.status)) return;
  actionPending = true;
  renderTask();
  $('confirm-start').disabled = true;
  try {
    await invoke('startTask', config);
    $('review-dialog').close();
    pendingConfig = null;
    await invoke('getState');
    toast(config.mode === 'preview' ? '采集任务已开始' : '询盘任务已开始');
  } catch (error) {
    $('form-error').textContent = errorMessage(error, '任务创建失败，请重试。');
    $('form-error').hidden = false;
    toast(errorMessage(error, '任务创建失败，请重试。'), 'error');
  } finally {
    actionPending = false;
    $('confirm-start').disabled = false;
    renderTask();
  }
}

function editTemplate(id) {
  editingTemplateId = id || null;
  const template = state.templates.find(t => t.id === id);
  $('template-dialog-title').textContent = template ? '编辑话术' : '新建话术';
  $('template-name').value = template?.name || '';
  $('template-message').value = template?.message || '';
  $('template-dialog').showModal();
  $('template-name').focus();
}

function renderRecordDetail(id) {
  const record = state.records.find(r => r.id === id);
  if (!record) return;
  const disabled = linkActionsDisabled();
  const scope = { search_results: '自动查找候选', current_page: '手动当前页采集' }[record.scope];
  const keywords = (record.selection?.keywords || []).join('、');
  const selected = (record.selection?.selected || []).join('、');
  $('record-detail').innerHTML = `<div class="record-detail-heading"><h3>${escapeHtml(record.merchantName || '未识别商家')}</h3><span class="status-label ${escapeHtml(record.status)}">${escapeHtml(recordLabels[record.status] || record.status)}</span></div>${filterEvidence(record) ? `<div class="record-filter-panel">${filterEvidence(record)}<p>核对状态描述页面查询条件；商家是否符合采购要求，仍需结合页面实际地区确认。</p></div>` : ''}<dl class="record-details"><dt>页面实际地区</dt><dd>${escapeHtml(record.region || '页面未提供地区')}</dd><dt>商家 ID</dt><dd>${escapeHtml(record.memberId || '—')}</dd><dt>记录时间</dt><dd>${escapeHtml(new Date(record.createdAt).toLocaleString('zh-CN',{hour12:false}))}</dd>${scope ? `<dt>记录来源</dt><dd>${scope}</dd>` : ''}${record.selection ? `<dt>页面搜索框</dt><dd>${escapeHtml(keywords || '未识别')}</dd><dt>已识别标签</dt><dd>${escapeHtml(selected || '未识别')}</dd>` : ''}${record.sourceUrl ? `<dt>来源页面</dt><dd class="detail-source-url">${escapeHtml(record.sourceUrl)}</dd>` : ''}<dt>工厂链接</dt><dd>${record.factoryUrl ? `<div class="detail-source-url">${escapeHtml(record.factoryUrl)}</div><div class="link-actions"><button class="text-button" data-open-url="${escapeHtml(record.factoryUrl)}" ${disabled ? 'disabled' : ''}>打开工厂</button><button class="text-button secondary-link" data-copy-record="${escapeHtml(record.id)}" data-link-kind="factory">复制工厂链接</button></div>` : '未取得'}</dd><dt>聊天入口</dt><dd><span class="badge ${record.chatVerified ? 'success' : 'neutral'}">${record.chatVerified ? '聊天商家已核对' : record.chatUrl ? '链接已有 · 对象未核对' : '尚未取得链接'}</span>${record.chatUrl ? `<div class="detail-source-url">${escapeHtml(record.chatUrl)}</div><div class="link-actions"><button class="text-button" data-open-url="${escapeHtml(record.chatUrl)}" ${disabled ? 'disabled' : ''}>打开聊天</button><button class="text-button secondary-link" data-copy-record="${escapeHtml(record.id)}" data-link-kind="chat">复制聊天链接</button></div>` : ''}${canResolveRecord(record) ? `<button class="button outline compact detail-resolve" data-resolve-chat="${escapeHtml(record.id)}" ${disabled ? 'disabled' : ''}>${state.discovery?.busy === `chat:${record.id}` ? '正在核对聊天对象…' : record.chatUrl ? '重新核对聊天' : '获取聊天入口'}</button><p class="field-help">${activeStatuses.has(state.task?.status) ? '请先结束当前任务，再逐家核对。' : '只打开并核对聊天商家，不输入消息。'}</p>` : ''}${record.chatError ? `<p class="chat-error">${escapeHtml(errorMessage(record.chatError))}</p>` : ''}</dd></dl><label class="preview-label">${record.message ? '本次消息内容' : '消息内容'}</label><div class="message-preview">${escapeHtml(record.message || '本条记录尚未发送消息。')}</div>${record.detail ? `<div class="record-detail-note">${escapeHtml(errorMessage(record.detail))}</div>` : ''}${record.status === 'sent' ? '<p class="field-help">此状态表示消息已出现在聊天页面，不能据此判断对方已收到或已读。</p>' : ''}`;
}

function showRecord(id) {
  if (!state.records.some(record => record.id === id)) return;
  viewingRecordId = id;
  $('record-action-error').hidden = true;
  renderRecordDetail(id);
  $('record-dialog').showModal();
}

function renderDiscovery() {
  const capture = state.latestCapture;
  const ids = new Set(capture?.recordIds || []);
  const records = state.records.filter(record => ids.has(record.id));
  const busy = Boolean(state.discovery?.busy || pendingCalls.has('discovery'));
  const taskActive = activeStatuses.has(state.task?.status);
  $('collect-current-page').disabled = busy || taskActive;
  $('open-factory-search').disabled = busy || taskActive;
  $('export-capture').disabled = busy || !records.length;
  $('capture-count').textContent = `${records.length} 家`;
  const key = JSON.stringify([capture, records, busy, taskActive, linkActionsDisabled()]);
  if (key === renderedCaptureKey) return;
  renderedCaptureKey = key;
  if (capture?.id && capture.id !== latestCaptureId) { latestCaptureId = capture.id; setView('discovery'); }
  $('capture-summary').textContent = capture ? `${formatDate(capture.capturedAt, true)} 采集 · 当前页样本 · 条件未自动核对 · 未发送消息` : '尚未采集。请先在内置浏览器中打开商家列表。';
  $('capture-source').hidden = !capture;
  if (capture) {
    const keywords = (capture.selection?.keywords || []).join('、') || '未识别';
    const selected = (capture.selection?.selected || []).join('、') || '未识别';
    $('capture-source').innerHTML = `<div><strong>页面信息</strong><span>搜索框：${escapeHtml(keywords)} · 已识别标签：${escapeHtml(selected)}</span></div><div class="source-url">${escapeHtml(capture.sourceUrl)}</div>`;
  }
  $('capture-records').innerHTML = records.length ? `<div class="table-wrap"><table class="capture-table"><thead><tr><th>商家 / 页面地区</th><th>工厂链接</th><th>聊天入口</th><th>打开页面 / 详情</th></tr></thead><tbody>${records.map(record => `<tr><td><strong>${escapeHtml(record.merchantName)}</strong><div class="muted">${escapeHtml(record.region || '页面未提供地区')}</div></td><td>${record.factoryUrl ? `<div class="capture-link" title="${escapeHtml(record.factoryUrl)}">${escapeHtml(record.factoryUrl)}</div>` : '<p class="muted">尚未取得工厂链接</p>'}</td><td><span class="badge ${record.chatVerified ? 'success' : 'neutral'}">${record.chatVerified ? '已核对聊天商家' : record.chatUrl ? '页面提供 · 尚未核对' : '待获取'}</span>${record.chatUrl ? `<div class="capture-link" title="${escapeHtml(record.chatUrl)}">${escapeHtml(record.chatUrl)}</div>` : '<p class="muted">尚未从页面取得聊天链接</p>'}${record.chatError ? `<p class="chat-error">${escapeHtml(errorMessage(record.chatError))}</p>` : ''}</td><td>${recordRowActions(record)}<div class="muted action-note">只打开页面，不输入消息</div></td></tr>`).join('')}</tbody></table></div>` : emptyState('先采集一页商家', '打开找工厂，在网页里筛选后点击「采集当前页」。<br>随后可直接打开工厂、聊天，或获取聊天入口。', 'search');
}

async function discoveryAction(method, ...args) {
  if (pendingCalls.has('discovery') || pendingCalls.has('open-merchant')) return;
  const originView = currentView;
  pendingCalls.add('discovery'); $('discovery-error').hidden = true;
  $('record-action-error').hidden = true;
  renderDiscovery(); renderTask(); renderTaskRecords(); renderHistory();
  if ($('record-dialog').open && viewingRecordId) renderRecordDetail(viewingRecordId);
  try {
    const result = await invoke(method, ...args);
    if (method === 'collectCurrentPage') toast(`已采集 ${result.latestCapture?.count || 0} 家商家，未发送消息`);
    if (method === 'resolveChatLink') {
      const record = result.records?.find(item => item.id === args[0]);
      toast(record?.chatVerified ? '聊天商家已核对，链接已保存；未发送消息' : '聊天链接已保存，商家名称尚未核对；可点击“打开聊天”查看');
    }
    if (method === 'exportCapture' && !result?.canceled) toast('当前页商家与链接已导出');
  } catch (error) {
    const message = errorMessage(error);
    if ($('record-dialog').open) {
      $('record-action-error').textContent = message;
      $('record-action-error').hidden = false;
    } else if (originView === 'discovery') {
      $('discovery-error').textContent = message;
      $('discovery-error').hidden = false;
    } else if (originView === 'task') {
      $('form-error').textContent = message;
      $('form-error').hidden = false;
    }
    toast(message, 'error');
  } finally {
    pendingCalls.delete('discovery'); renderDiscovery(); renderTask(); renderTaskRecords(); renderHistory();
    if ($('record-dialog').open && viewingRecordId) renderRecordDetail(viewingRecordId);
  }
}

function bindEvents() {
  document.addEventListener('click', event => {
    if (event.target.closest('button')?.disabled) return;
    const discoveryButton = event.target.closest('[data-discovery-action]');
    if (discoveryButton) discoveryAction(discoveryButton.dataset.discoveryAction);
    const resolveButton = event.target.closest('[data-resolve-chat]');
    if (resolveButton && !linkActionsDisabled()) discoveryAction('resolveChatLink', resolveButton.dataset.resolveChat);
    const copyButton = event.target.closest('[data-copy-record]');
    if (copyButton) withBusy('copy-link', [copyButton], async () => { await invoke('copyRecordLink', copyButton.dataset.copyRecord, copyButton.dataset.linkKind); toast('链接已复制'); });
    const viewButton = event.target.closest('[data-view]');
    if (viewButton) setView(viewButton.dataset.view);
    const closeButton = event.target.closest('[data-close]');
    if (closeButton) $(closeButton.dataset.close)?.close();
    const actionButton = event.target.closest('[data-action]');
    if (actionButton) {
      const action = actionButton.dataset.action;
      const method = { 'login': 'login', 'check-login': 'checkLogin', 'open-browser': 'openBrowser', 'hide-browser': 'browserAction', 'reveal-data': 'revealData' }[action];
      if (method) {
        const accountAction = ['login', 'check-login', 'open-browser', 'hide-browser'].includes(action);
        const buttons = document.querySelectorAll(accountAction ? '[data-action="login"], [data-action="check-login"], [data-action="open-browser"], [data-action="hide-browser"]' : `[data-action="${action}"]`);
        withBusy(accountAction ? 'browser-account' : action, buttons, async () => {
          const label = action === 'login' ? $('login-button-label') : action === 'check-login' ? $('check-login-label') : null;
          const originalLabel = label?.textContent;
          if (label) label.textContent = action === 'login' ? '正在打开…' : '正在检测…';
          actionButton.setAttribute('aria-busy', 'true');
          try { await invoke(method, ...(action === 'hide-browser' ? ['hide'] : [])); }
          finally {
            actionButton.removeAttribute('aria-busy');
            if (label) label.textContent = originalLabel;
          }
        });
      }
    }
    const keywordButton = event.target.closest('[data-keyword]');
    if (keywordButton) { $('keyword').value = keywordButton.dataset.keyword; updateForm(); persistConfig(); }
    const variableButton = event.target.closest('[data-variable]');
    if (variableButton) {
      const textarea = $('message');
      textarea.setRangeText(variableButton.dataset.variable, textarea.selectionStart, textarea.selectionEnd, 'end');
      textarea.focus();
      $('template').value = '';
      updateForm(); persistConfig();
    }
    const recordButton = event.target.closest('[data-record]');
    if (recordButton) showRecord(recordButton.dataset.record);
    const openButton = event.target.closest('[data-open-url]');
    if (openButton && !linkActionsDisabled()) withBusy('open-merchant', [openButton], () => invoke('openMerchant', openButton.dataset.openUrl));
    const editButton = event.target.closest('[data-edit-template]');
    if (editButton) editTemplate(editButton.dataset.editTemplate);
    const useButton = event.target.closest('[data-use-template]');
    if (useButton) {
      if (activeStatuses.has(state.task?.status)) { toast('请先结束当前任务，再修改下一次任务话术。'); return; }
      const template = state.templates.find(t => t.id === useButton.dataset.useTemplate);
      if (template) { $('template').value = template.id; $('message').value = template.message; updateForm(); persistConfig(); setView('task'); toast('已应用话术，可继续设置询盘任务'); }
    }
    const deleteButton = event.target.closest('[data-delete-template]');
    if (deleteButton) {
      const id = deleteButton.dataset.deleteTemplate;
      const template = state.templates.find(t => t.id === id);
      if (template && window.confirm(`删除话术「${template.name}」？已执行任务的消息记录会保留。`)) withBusy('templates', [deleteButton], async () => { await invoke('saveTemplates', state.templates.filter(t => t.id !== id)); toast('话术已删除'); });
    }
  });
  $('task-form').addEventListener('submit', event => {
    event.preventDefault();
    if (actionPending || activeStatuses.has(state.task?.status)) return;
    const config = getConfig();
    const error = validateConfig(config);
    if (error) { $('form-error').textContent = error; $('form-error').hidden = false; return; }
    persistConfig();
    if (config.mode === 'send') showReview(config); else startTask(config);
  });
  $('task-form').addEventListener('input', () => { updateForm(); persistConfig(); });
  $('task-form').addEventListener('change', () => { updateForm(); persistConfig(); });
  $('template').addEventListener('change', () => {
    const template = state.templates.find(t => t.id === $('template').value);
    if (template) $('message').value = template.message;
    updateForm(); persistConfig();
  });
  $('message').addEventListener('input', () => {
    const template = state.templates.find(t => t.id === $('template').value);
    if (template && template.message !== $('message').value) $('template').value = '';
    persistConfig();
  });
  $('confirm-start').addEventListener('click', () => { if (pendingConfig) startTask(pendingConfig); });
  $('review-dialog').addEventListener('close', () => { if (!actionPending) pendingConfig = null; });
  $('record-dialog').addEventListener('close', () => { viewingRecordId = null; });
  $('pause-task').addEventListener('click', () => withBusy('task-control', [$('pause-task')], () => invoke('pauseTask')));
  $('resume-task').addEventListener('click', () => withBusy('task-control', [$('resume-task')], () => invoke('resumeTask')));
  $('stop-task').addEventListener('click', () => withBusy('task-control', [$('stop-task')], () => invoke('stopTask')));
  $('record-search').addEventListener('input', renderHistory);
  $('record-status').addEventListener('change', renderHistory);
  $('export-records').addEventListener('click', () => withBusy('export', [$('export-records')], async () => { const result = await invoke('exportRecords'); if (!result?.canceled) toast('联系记录已导出'); }));
  $('toggle-logs').addEventListener('click', () => {
    const expanded = $('toggle-logs').getAttribute('aria-expanded') === 'true';
    $('toggle-logs').setAttribute('aria-expanded', String(!expanded));
    $('toggle-logs').innerHTML = `${expanded ? '展开' : '收起'}${icon('chevron')}`;
    $('log-list').hidden = expanded;
    $('latest-log').hidden = !expanded;
  });
  $('new-template').addEventListener('click', () => editTemplate(null));
  $('template-form').addEventListener('submit', async event => {
    event.preventDefault();
    const name = $('template-name').value.trim();
    const message = $('template-message').value.trim();
    if (!name || !message) { toast('请填写话术名称和内容。', 'error'); return; }
    if ([...message].length > 500) { toast('话术请控制在 500 字以内。', 'error'); return; }
    const id = editingTemplateId || (typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `template-${Date.now()}`);
    const templates = state.templates.slice();
    const index = templates.findIndex(t => t.id === id);
    if (index >= 0) templates[index] = { id, name, message }; else templates.push({ id, name, message });
    await withBusy('templates', [$('save-template')], async () => {
      await invoke('saveTemplates', templates);
      if ($('template').value === id) { $('message').value = message; updateForm(); persistConfig(); }
      $('template-dialog').close(); toast('话术已保存');
    });
  });
  document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => {
    if (event.target !== dialog || actionPending) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  }));
}

populateRegions();
bindEvents();
renderDiscovery();
renderTask();
renderTaskRecords();
renderHistory();
renderTemplates();
renderLogs();
if (api) {
  api.onState(applyState);
  invoke('getState').catch(error => toast(error.message, 'error'));
} else {
  restoreConfig();
  $('login-detail').textContent = '桌面连接尚未建立，请从询盘工作台应用打开。';
}
