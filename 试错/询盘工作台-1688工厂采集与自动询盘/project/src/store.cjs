'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const CONTACT_STATUSES = new Set(['sent', 'sending', 'unconfirmed']);
const DEFAULT_TEMPLATES = [{
  id: 'initial-inquiry', name: '初次询价',
  message: '您好，我们正在寻找{{品类}}合作工厂，想了解贵司的产品目录、起订量、报价及交期，方便介绍一下吗？',
}];

function canonicalUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/^(spm|_?t|timestamp|scene|from|traceId|__.*__)$/i.test(key) || key.startsWith('aHdkaW5n_')) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    return url.toString();
  } catch { return String(value).trim(); }
}

function merchantKey(merchant) {
  if (merchant.memberId) return `member:${String(merchant.memberId).trim()}`;
  const url = canonicalUrl(merchant.factoryUrl);
  return url ? `url:${url}` : '';
}

function sameMerchant(a, b) {
  if (a.memberId && b.memberId) return String(a.memberId) === String(b.memberId);
  return !!a.factoryUrl && !!b.factoryUrl && canonicalUrl(a.factoryUrl) === canonicalUrl(b.factoryUrl);
}

function csvCell(value) {
  let text = value == null ? '' : String(value);
  // A quoted CSV field alone does not stop Excel from evaluating a formula.
  if (/^\s*[=+\-@]/u.test(text) || /^[\t\r\n]/u.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function observedUrl(raw, host, validPath, allowedParameters) {
  let url;
  try { url = typeof raw === 'string' && raw === raw.trim() && !/[\u0000-\u0020\u007f]/u.test(raw) ? new URL(raw) : null; } catch { /* Reject below. */ }
  if (!url || url.protocol !== 'https:' || url.hostname !== host || url.port || url.username || url.password || !validPath(url.pathname)) {
    throw new Error('采集链接必须是已观察到的安全 1688 官方页面');
  }
  if (!allowedParameters) {
    const keys = [...url.searchParams.keys(), ...[...url.hash.matchAll(/(?:^#|[?&#])([^?&#=]+)=/g)].map(match => match[1])];
    if (keys.some(key => {
      try { key = decodeURIComponent(key); } catch { return true; }
      return /token|password|passwd|secret|cookie|authorization|credential/i.test(key) || /^(pwd|auth|sid|sessionid)$/i.test(key);
    })) throw new Error('观察到的业务链接包含认证凭据参数，无法保存');
    // Keep the exact verified business link, including observed parameters.
    return { url, clean: raw };
  }
  // Preserve observed query bytes: decoding and re-encoding GBK keywords would
  // corrupt the original search. Never persist unrelated account/token fields.
  const query = url.search.slice(1).split('&').filter(part => {
    try { return allowedParameters.has(decodeURIComponent(part.split('=')[0])); } catch { return false; }
  }).join('&');
  return { url, clean: `${url.origin}${url.pathname}${query ? `?${query}` : ''}` };
}

function captureChatUrl(raw) {
  const result = observedUrl(raw, 'air.1688.com', pathname => /\/def_cbu_web_im\/index\.html$/.test(pathname));
  const recipients = result.url.searchParams.getAll('touid');
  if (recipients.length !== 1 || !recipients[0].trim() || /[\u0000-\u001f\u007f]/u.test(recipients[0])) throw new Error('聊天链接缺少唯一有效的已观察收件人');
  return result.clean;
}
function searchSourceUrl(raw) {
  return observedUrl(raw, 's.1688.com', pathname => pathname === '/company/pc/factory_search.htm', new Set(['keywords', 'province', 'city', 'page', 'pageNo', 'beginPage', 'category', 'categoryId', 'catId', 'cat'])).clean;
}

class Store {
  constructor(dataDir) {
    if (!dataDir) throw new Error('必须指定本地数据目录');
    this.dataDir = path.resolve(dataDir);
    this.file = path.join(this.dataDir, 'state.json');
    fs.mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    this.data = { version: 1, task: null, records: [], templates: structuredClone(DEFAULT_TEMPLATES), logs: [], latestCapture: null };
    if (fs.existsSync(this.file)) {
      let loaded;
      try { loaded = JSON.parse(fs.readFileSync(this.file, 'utf8')); }
      catch (error) { throw new Error(`本地记录无法读取，为避免重复发送已停止启动。请保留 ${this.file} 并修复数据。`, { cause: error }); }
      if (!loaded || !Array.isArray(loaded.records) || !Array.isArray(loaded.templates) || !Array.isArray(loaded.logs)) {
        throw new Error('本地记录格式不完整，为避免重复发送已停止启动');
      }
      this.data = { ...this.data, ...loaded, version: 1 };
      let recovered = false;
      for (const record of this.data.records) {
        if (record.status === 'sending') {
          record.status = 'unconfirmed';
          record.detail = '上次运行在发送过程中中断，结果待人工核对；不会自动重发。';
          record.updatedAt = new Date().toISOString();
          recovered = true;
        }
      }
      if (this.data.task && ['running', 'paused', 'waiting_user'].includes(this.data.task.status)) {
        this.data.task.status = 'stopped';
        this.data.task.phase = 'stopped';
        this.data.task.message = '上次任务已中断。请核对待确认记录后创建新任务。';
        this.data.task.finishedAt = new Date().toISOString();
        recovered = true;
      }
      if (recovered && this.data.task) {
        const records = this.data.records.filter(record => record.taskId === this.data.task.id);
        this.data.task.processed = records.filter(record => record.status !== 'skipped').length;
        for (const status of ['sent', 'skipped', 'failed', 'unconfirmed']) {
          this.data.task[status] = records.filter(record => record.status === status).length;
        }
      }
      if (recovered) this._write();
    } else this._write();
  }

  _write() {
    // All mutations are synchronous on the main-process event loop. A durable
    // pre-send record therefore completes before an external send can start.
    const temporary = `${this.file}.${process.pid}.${randomUUID()}.tmp`;
    let fd;
    try {
      fd = fs.openSync(temporary, 'wx', 0o600);
      fs.writeFileSync(fd, JSON.stringify(this.data, null, 2), 'utf8');
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      fd = undefined;
      fs.renameSync(temporary, this.file);
      // Flush the directory entry as well when supported by the filesystem.
      try {
        const dirFd = fs.openSync(this.dataDir, 'r');
        try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
      } catch { /* Some filesystems do not support directory fsync. */ }
    } catch (error) {
      if (fd !== undefined) fs.closeSync(fd);
      try { fs.unlinkSync(temporary); } catch { /* File may not exist. */ }
      throw error;
    }
  }

  snapshot() { return structuredClone(this.data); }

  saveCapture(capture) {
    if (!capture || capture.scope !== 'current_page' || capture.filtersVerified !== false) throw new Error('此版仅保存当前页采集，筛选条件必须标记为未核对');
    const source = observedUrl(capture.sourceUrl, 's.1688.com', pathname => pathname === '/company/pc/factory_search.htm', new Set(['keywords', 'province', 'city', 'page', 'pageNo', 'beginPage', 'category', 'categoryId', 'catId', 'cat']));
    if (typeof capture.capturedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(capture.capturedAt) || !Number.isFinite(Date.parse(capture.capturedAt))) throw new Error('采集时间必须是有效的 UTC ISO 时间');
    if (new Date(capture.capturedAt).toISOString().slice(0, 19) !== capture.capturedAt.slice(0, 19)) throw new Error('采集时间包含无效的日期');
    if (!capture.selection || !['selected', 'keywords'].every(key => Array.isArray(capture.selection[key]) && capture.selection[key].length <= 500 && capture.selection[key].every(value => typeof value === 'string' && value.length <= 2000))) throw new Error('已观察筛选信息必须包含 selected 和 keywords 文本数组');
    if (!Array.isArray(capture.merchants) || capture.merchants.length > 500) throw new Error('当前页商家列表格式无效或超过 500 条');
    const id = randomUUID();
    const seen = new Set();
    const records = [];
    for (const merchant of capture.merchants) {
      if (!merchant || typeof merchant.merchantName !== 'string' || !merchant.merchantName.trim() || merchant.merchantName.length > 500 || typeof merchant.memberId !== 'string' || !merchant.memberId || merchant.memberId.length > 256 || /\s|[\u0000-\u001f\u007f]/u.test(merchant.memberId)) throw new Error('采集商家必须有明确的名称和商家 ID');
      if (merchant.region != null && typeof merchant.region !== 'string') throw new Error('商家地区必须是页面上观察到的原文');
      if (merchant.chatUrl != null && typeof merchant.chatUrl !== 'string') throw new Error('聊天链接必须是已观察到的官方链接文本');
      const factory = observedUrl(merchant.factoryUrl, 'sale.1688.com', pathname => pathname === '/factory/card.html');
      const members = factory.url.searchParams.getAll('memberId');
      if (members.length !== 1 || members[0] !== merchant.memberId) throw new Error('工厂链接中的商家 ID 与采集记录不一致');
      const chatUrl = merchant.chatUrl ? captureChatUrl(merchant.chatUrl) : '';
      if (seen.has(merchant.memberId)) continue;
      seen.add(merchant.memberId);
      records.push({
        id: randomUUID(), createdAt: capture.capturedAt, capturedAt: capture.capturedAt, captureId: id,
        sourceUrl: source.clean, scope: 'current_page', filtersVerified: false, chatVerified: false,
        selection: { selected: [...capture.selection.selected], keywords: [...capture.selection.keywords] },
        merchantName: merchant.merchantName, memberId: merchant.memberId, region: merchant.region ?? '',
        factoryUrl: factory.clean, chatUrl, status: 'collected', message: '', detail: '仅采集当前页；未核对筛选条件，未发送消息',
      });
    }
    const latestCapture = { id, sourceUrl: source.clean, capturedAt: capture.capturedAt, selection: { selected: [...capture.selection.selected], keywords: [...capture.selection.keywords] }, scope: 'current_page', filtersVerified: false, recordIds: records.map(record => record.id), count: records.length };
    const previous = this.data;
    this.data = { ...this.data, records: [...this.data.records, ...records], latestCapture };
    try { this._write(); } catch (error) { this.data = previous; throw error; }
    return structuredClone(latestCapture);
  }

  updateCaptureChat(recordId, { chatUrl, verified, detail = '' } = {}) {
    const index = this.data.records.findIndex(record => record.id === recordId);
    const record = this.data.records[index];
    if (!record || !['current_page', 'search_results'].includes(record.scope) || record.status !== 'collected') throw new Error('可核对的采集记录不存在');
    if (typeof verified !== 'boolean') throw new Error('聊天入口核对状态必须明确');
    const clean = chatUrl === '' && verified === false ? '' : captureChatUrl(chatUrl);
    const updated = { ...record, chatUrl: clean, chatVerified: verified, chatDetail: String(detail).slice(0, 1000), chatDiagnostics: null, ...(clean || verified ? { chatError: '' } : {}), updatedAt: new Date().toISOString() };
    const records = [...this.data.records];
    records[index] = updated;
    const previous = this.data;
    this.data = { ...this.data, records };
    try { this._write(); } catch (error) { this.data = previous; throw error; }
    return structuredClone(updated);
  }

  addRecord(record) {
    const saved = { id: randomUUID(), createdAt: new Date().toISOString(), ...structuredClone(record) };
    this.data.records.push(saved);
    this._write();
    return structuredClone(saved);
  }

  updateRecord(id, patch) {
    const index = this.data.records.findIndex(record => record.id === id);
    if (index < 0) throw new Error('询盘记录不存在');
    this.data.records[index] = { ...this.data.records[index], ...structuredClone(patch), id, updatedAt: new Date().toISOString() };
    this._write();
    return structuredClone(this.data.records[index]);
  }

  findContactRecord(merchant, statuses = CONTACT_STATUSES) {
    const accepted = statuses instanceof Set ? statuses : new Set(statuses);
    const record = this.data.records.findLast(item => accepted.has(item.status) && sameMerchant(item, merchant));
    return record ? structuredClone(record) : null;
  }

  isContacted(merchant) { return !!this.findContactRecord(merchant); }

  saveTemplates(templates) {
    if (!Array.isArray(templates) || templates.length > 100) throw new Error('话术模板必须为数组，最多 100 条');
    const ids = new Set();
    const saved = templates.map(template => {
      const id = String(template.id || randomUUID());
      const name = String(template.name || '').trim();
      const message = String(template.message || '').trim();
      if (!name || name.length > 80 || !message || [...message].length > 500) throw new Error('请填写模板名称和 1–500 字的话术');
      if (ids.has(id)) throw new Error('话术模板 ID 重复');
      ids.add(id);
      return { id, name, message };
    });
    this.data.templates = saved;
    this._write();
    return structuredClone(saved);
  }

  log(level, message) {
    this.data.logs.push({ time: new Date().toISOString(), level, message: String(message) });
    if (this.data.logs.length > 500) this.data.logs.splice(0, this.data.logs.length - 500);
    this._write();
  }

  setTask(task) { this.data.task = task ? structuredClone(task) : null; this._write(); }

  exportCsv(records = this.data.records) {
    const columns = [
      ['createdAt', '记录时间'], ['merchantName', '商家名称'], ['memberId', '商家 ID'],
      ['region', '地区'], ['factoryUrl', '工厂链接'], ['chatUrl', '聊天链接'],
      ['message', '发送话术'], ['status', '状态'], ['detail', '详情'], ['taskId', '任务 ID'],
      ['sourceUrl', '来源页面'], ['scope', '采集范围'], ['filtersVerified', '条件核对'], ['chatVerified', '聊天入口核对状态'],
      ['missingFilters', '未核对的查询条件'], ['selection', '页面观察到的筛选'],
    ];
    const labels = { sent: '已发送', sending: '发送中', unconfirmed: '待确认', failed: '失败', skipped: '已跳过', collected: '已采集' };
    const rows = [columns.map(([, label]) => csvCell(label)).join(',')];
    for (const record of records) {
      rows.push(columns.map(([key]) => {
        const value = record[key];
        if (key === 'status') return csvCell(labels[value] || value);
        if (key === 'scope' && value === 'current_page') return csvCell('仅当前页');
        if (key === 'scope' && value === 'search_results') return csvCell('搜索候选');
        if (key === 'missingFilters') return csvCell(value?.map(item => `${item.field}: ${item.value}`).join('；') || '');
        if (key === 'selection') return csvCell(value ? JSON.stringify(value) : '');
        if (['filtersVerified', 'chatVerified'].includes(key) && typeof value === 'boolean') return csvCell(value ? '已核对' : '未核对');
        return csvCell(value);
      }).join(','));
    }
    return '\uFEFF' + rows.join('\r\n') + '\r\n';
  }
}

module.exports = { Store, merchantKey, sameMerchant, canonicalUrl, csvCell, searchSourceUrl };
