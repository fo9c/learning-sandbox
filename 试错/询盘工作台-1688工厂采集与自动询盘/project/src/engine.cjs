'use strict';

const { randomUUID } = require('node:crypto');
const { merchantKey } = require('./store.cjs');

const RECOVERABLE = new Set(['NEEDS_LOGIN', 'VERIFICATION', 'RECIPIENT_UNVERIFIED', 'SELECTOR_CHANGED']);
const ACTIVE = new Set(['running', 'paused', 'waiting_user']);
const stoppedError = () => Object.assign(new Error('任务已停止'), { code: 'TASK_STOPPED' });

function normalizeConfig(input, templates = []) {
  const config = { ...input };
  config.keyword = String(config.keyword || '').trim();
  config.province = String(config.province || '').trim();
  config.city = String(config.city || '').trim();
  config.mode = config.mode || 'preview';
  config.limit = Number(config.limit ?? 10);
  config.intervalSeconds = Number(config.intervalSeconds ?? 30);
  config.skipContacted = config.skipContacted !== false;
  config.message = String(config.message ?? templates.find(item => item.id === config.templateId)?.message ?? '').trim();
  if (!config.keyword || [...config.keyword].length > 100) throw new Error('请填写 1–100 字的品类或关键词');
  if (!['preview', 'send'].includes(config.mode)) throw new Error('任务模式无效');
  if (!Number.isInteger(config.limit) || config.limit < 1 || config.limit > 500) throw new Error('任务数量须为 1–500 的整数');
  if (!Number.isFinite(config.intervalSeconds) || config.intervalSeconds < 10 || config.intervalSeconds > 300) throw new Error('发送间隔须为 10–300 秒');
  if (config.mode === 'send' && !config.message) throw new Error('发送前请填写话术');
  if ([...config.message].length > 500) throw new Error('话术不能超过 500 字');
  return config;
}

function renderMessage(message, merchant, config) {
  const rendered = message.replaceAll('{{商家名称}}', merchant.merchantName || '').replaceAll('{{品类}}', config.keyword);
  if ([...rendered].length > 500) throw new Error('替换商家名称和品类后话术超过 500 字，请缩短话术');
  if (!rendered.trim()) throw new Error('发送话术不能为空');
  return rendered;
}

function pageMetadata(result) {
  return {
    sourceUrl: typeof result.sourceUrl === 'string' ? result.sourceUrl : '',
    capturedAt: typeof result.capturedAt === 'string' ? result.capturedAt : '',
    selection: {
      selected: Array.isArray(result.selection?.selected) ? result.selection.selected.filter(value => typeof value === 'string') : [],
      keywords: Array.isArray(result.selection?.keywords) ? result.selection.keywords.filter(value => typeof value === 'string') : [],
    },
    scope: 'search_results', filtersVerified: result.filtersVerified === true,
    missingFilters: Array.isArray(result.missingFilters) ? result.missingFilters.filter(item => item && typeof item.field === 'string' && typeof item.value === 'string').map(({ field, value }) => ({ field, value })) : [],
  };
}

class Engine {
  constructor({ store, adapter, onChange = () => {} }) {
    this.store = store;
    this.adapter = adapter;
    this.onChange = onChange;
    this.task = store.snapshot().task;
    this._runPromise = null;
    this._abort = null;
    this._wake = null;
  }

  getTask() { return this.task ? structuredClone(this.task) : null; }
  _emit() { try { this.onChange(this.getTask()); } catch { /* UI errors must not trigger a resend. */ } }
  _update(patch) { Object.assign(this.task, patch); this.store.setTask(this.task); this._emit(); }
  _log(level, message) { this.store.log(level, message); this._emit(); }

  start(input) {
    if (this._runPromise || (this.task && ACTIVE.has(this.task.status))) throw new Error('已有任务正在执行或等待处理，请先停止当前任务');
    const config = normalizeConfig(input, this.store.snapshot().templates);
    this.task = {
      id: randomUUID(), status: 'running', phase: 'starting', config,
      processed: 0, sent: 0, skipped: 0, failed: 0, unconfirmed: 0, page: 1,
      unverifiedCount: 0, missingFilters: [], waitingCode: '',
      message: config.mode === 'preview' ? '正在采集工厂，不发送消息' : '正在检查登录状态',
      startedAt: new Date().toISOString(),
    };
    this._abort = new AbortController();
    this.store.setTask(this.task);
    this._log('info', `${config.mode === 'preview' ? '采集' : '询盘'}任务开始：${config.keyword}，目标 ${config.limit} 家`);
    // Defer so _runPromise is assigned before a synchronous adapter can finish.
    this._runPromise = Promise.resolve().then(() => this._run()).catch(error => {
      if (error.code === 'TASK_STOPPED' || this._abort.signal.aborted) return;
      Object.assign(this.task, { status: 'failed', phase: 'failed', message: error.message || '任务执行失败', finishedAt: new Date().toISOString() });
      // A full disk must stop the task even if its failure cannot be persisted.
      try { this.store.setTask(this.task); this.store.log('error', this.task.message); } catch { /* Keep the failed state in memory. */ }
      this._emit();
    }).finally(() => { this._runPromise = null; this._emit(); });
    this._emit();
    return this.getTask();
  }

  pause() {
    if (this.task?.status === 'running') {
      this._update({ status: 'paused', message: '任务已暂停；正在进行的单次操作会先完成' });
      this._wake?.();
    }
    return this.getTask();
  }

  resume() {
    if (this._runPromise && ['paused', 'waiting_user'].includes(this.task?.status)) {
      this._update({ status: 'running', waitingCode: '', message: '继续执行任务' });
      this._wake?.();
    }
    return this.getTask();
  }

  stop() {
    if (this.task && ACTIVE.has(this.task.status)) {
      this._update({ status: 'stopped', phase: 'stopped', message: this.task.config.mode === 'preview' ? '任务已停止；已采集的候选保留，未发送消息' : '任务已停止；已开始发送的消息会保留最终结果', finishedAt: new Date().toISOString() });
      this._abort?.abort();
      this._wake?.();
    }
    return this.getTask();
  }

  async waitForIdle() { await this._runPromise; return this.getTask(); }

  async _checkpoint() {
    if (this._abort.signal.aborted) throw stoppedError();
    while (['paused', 'waiting_user'].includes(this.task.status)) {
      await new Promise(resolve => { this._wake = resolve; });
      this._wake = null;
      if (this._abort.signal.aborted) throw stoppedError();
    }
    if (this.task.status !== 'running') throw stoppedError();
  }

  async _waitForUser(error) {
    if (this._abort.signal.aborted) throw stoppedError();
    this._update({ status: 'waiting_user', phase: 'waiting_user', waitingCode: error.code || 'NEEDS_ATTENTION', message: error.message || '请检查当前页面，再点击继续' });
    this._log('warn', this.task.message);
    if (['NEEDS_LOGIN', 'VERIFICATION'].includes(error.code)) {
      try { await this.adapter.showForAttention?.(error); } catch { /* UI remains usable if the browser is closed. */ }
    }
    await this._checkpoint();
  }

  async _safeAction(phase, action) {
    while (true) {
      await this._checkpoint();
      this._update({ phase });
      try {
        const result = await action();
        await this._checkpoint();
        return result;
      } catch (error) {
        if (error.code === 'TASK_STOPPED' || this._abort.signal.aborted) throw stoppedError();
        if (!RECOVERABLE.has(error.code)) throw error;
        await this._waitForUser(error);
      }
    }
  }

  async _checkLogin() {
    return this._safeAction('checking_login', async () => {
      const login = await this.adapter.checkLogin();
      if (!['logged_in', 'loggedIn', 'authenticated', 'ready'].includes(login?.status)) {
        throw Object.assign(new Error(login?.detail || '请先在内置浏览器登录 1688，再点击继续'), { code: login?.status === 'verification' ? 'VERIFICATION' : 'NEEDS_LOGIN' });
      }
      return login;
    });
  }

  async _delay(seconds) {
    let remaining = seconds * 1000;
    this._update({ phase: 'waiting', message: `等待 ${seconds} 秒后继续` });
    while (remaining > 0) {
      await this._checkpoint();
      const started = Date.now();
      await new Promise(resolve => {
        let timer;
        const finish = () => {
          clearTimeout(timer);
          this._abort.signal.removeEventListener('abort', finish);
          if (this._wake === finish) this._wake = null;
          resolve();
        };
        timer = setTimeout(finish, remaining);
        this._wake = finish;
        this._abort.signal.addEventListener('abort', finish, { once: true });
        if (this._abort.signal.aborted) finish();
      });
      remaining -= Date.now() - started;
    }
    await this._checkpoint();
  }

  _record(merchant, extra, metadata) {
    return this.store.addRecord({
      taskId: this.task.id, merchantName: merchant.merchantName || '', memberId: merchant.memberId || '',
      region: typeof merchant.region === 'string' ? merchant.region : '',
      factoryUrl: merchant.factoryUrl || '', chatUrl: merchant.chatUrl || '', message: '', ...metadata, ...extra,
    });
  }

  async _processMerchant(merchant, metadata) {
    const config = this.task.config;
    const uncertain = this.store.findContactRecord(merchant, ['sending', 'unconfirmed']);
    const previous = config.skipContacted ? this.store.findContactRecord(merchant, ['sent']) : null;
    if (uncertain || previous) {
      this._record(merchant, { status: 'skipped', detail: uncertain ? '历史发送结果待确认，为避免重复发送已跳过' : '该商家已有发送成功记录，已跳过' }, metadata);
      this._update({ skipped: this.task.skipped + 1 });
      return false;
    }
    await this._checkpoint();
    const detail = config.mode === 'preview'
      ? (metadata.filtersVerified ? '已采集搜索候选，页面筛选条件已核对；未发送消息' : '已采集搜索候选，筛选条件待核对，不代表符合所选地区或品类；未发送消息')
      : '已采集，页面筛选条件已核对；尚未发送';
    const record = this._record(merchant, { status: 'collected', detail }, metadata);
    this._update({ processed: this.task.processed + 1, unverifiedCount: this.task.unverifiedCount + (metadata.filtersVerified ? 0 : 1), message: `正在处理：${merchant.merchantName}` });
    if (config.mode === 'preview') return false;

    let message;
    try { message = renderMessage(config.message, merchant, config); }
    catch (error) {
      this.store.updateRecord(record.id, { status: 'failed', detail: error.message });
      this._update({ failed: this.task.failed + 1 });
      return false;
    }
    let chat;
    try {
      chat = await this._safeAction('opening_chat', () => this.adapter.openChat(merchant));
    } catch (error) {
      if (error.code === 'TASK_STOPPED') throw error;
      this.store.updateRecord(record.id, { status: 'failed', message, detail: error.message || '无法打开商家聊天' });
      this._update({ failed: this.task.failed + 1 });
      this._log('error', `${merchant.merchantName}：${error.message}`);
      return false;
    }
    await this._checkpoint();
    // The persistent sending marker must precede the send invocation. Any error
    // from this point is ambiguous; neither resume nor a new task retries it.
    this._update({ phase: 'sending', message: `正在发送：${merchant.merchantName}` });
    await this._checkpoint();
    this.store.updateRecord(record.id, { status: 'sending', message, chatUrl: chat?.chatUrl || merchant.chatUrl || '', detail: '发送已开始，等待页面确认' });
    let result;
    try {
      result = await this.adapter.sendMessage({ ...merchant, chatUrl: chat?.chatUrl || merchant.chatUrl }, message);
      if (!result || !['sent', 'unconfirmed'].includes(result.status)) {
        result = { status: 'unconfirmed', detail: '页面未返回可验证的发送结果，请人工核对' };
      }
    } catch (error) {
      result = { status: 'unconfirmed', detail: `发送结果待确认：${error.message || '发送过程发生异常'}；不会自动重发。` };
    }
    this.store.updateRecord(record.id, { status: result.status, detail: result.detail || (result.status === 'sent' ? '聊天页面已确认出现该消息' : '请人工核对聊天记录，不会自动重发'), chatUrl: result.chatUrl || chat?.chatUrl || merchant.chatUrl || '' });
    this._update(result.status === 'sent' ? { sent: this.task.sent + 1 } : { unconfirmed: this.task.unconfirmed + 1 });
    this._log(result.status === 'sent' ? 'info' : 'warn', `${merchant.merchantName}：${result.status === 'sent' ? '已发送' : '发送结果待确认'}`);
    if (this._abort.signal.aborted) throw stoppedError();
    if (result.status === 'unconfirmed') await this._waitForUser(Object.assign(new Error(`${merchant.merchantName} 的发送结果待确认，请检查聊天记录。继续后将处理下一家，不会重发。`), { code: 'SEND_UNCONFIRMED' }));
    return true;
  }

  async _run() {
    const config = this.task.config;
    if (config.mode === 'send') await this._checkLogin();
    await this._safeAction('searching', () => this.adapter.search({ ...config, taskId: this.task.id }));
    const seen = new Set();
    let pages = 0;
    let duplicatePages = 0;
    let needsInterval = false;
    let completionMessage = '';
    while (this.task.processed < config.limit) {
      const result = await this._safeAction('collecting', async () => {
        const page = await this.adapter.collectPage();
        if (!page || !Array.isArray(page.merchants)) throw new Error('工厂列表数据格式异常，请检查页面');
        const missingFilters = [...this.task.missingFilters];
        for (const missing of pageMetadata(page).missingFilters) {
          if (!missingFilters.some(item => item.field === missing.field && item.value === missing.value)) missingFilters.push(missing);
        }
        this._update({ page: Number(page.page) || pages + 1, missingFilters });
        if (config.mode === 'send' && page.filtersVerified !== true) {
          throw Object.assign(new Error('当前页筛选条件尚未核对，已暂停发送。请检查地区和品类后点击继续。'), { code: 'SELECTOR_CHANGED' });
        }
        return page;
      });
      const metadata = pageMetadata(result);
      pages += 1;
      let newOnPage = 0;
      for (const merchant of result.merchants) {
        if (this.task.processed >= config.limit) break;
        const key = merchantKey(merchant);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        newOnPage += 1;
        if (needsInterval) { await this._delay(config.intervalSeconds); needsInterval = false; }
        needsInterval = await this._processMerchant(merchant, metadata);
      }
      if (this.task.processed >= config.limit) break;
      duplicatePages = newOnPage === 0 ? duplicatePages + 1 : 0;
      if (duplicatePages >= 2) { completionMessage = '连续两页没有新商家，任务已结束'; break; }
      if (pages >= 200 || seen.size >= 5000) { completionMessage = '已达到本次扫描上限，请缩小品类或地区后继续'; break; }
      const hasNext = await this._safeAction('next_page', () => this.adapter.nextPage());
      if (!hasNext) { completionMessage = '已到最后一页'; break; }
    }
    await this._checkpoint();
    this._update({
      status: 'completed', phase: 'completed', finishedAt: new Date().toISOString(),
      message: `${completionMessage || '任务完成'}，${config.mode === 'preview' ? `共采集 ${this.task.processed} 家候选，其中 ${this.task.unverifiedCount} 家筛选条件待核对；未发送消息` : `共处理 ${this.task.processed} 家，已发送 ${this.task.sent} 条，待确认 ${this.task.unconfirmed} 条`}`,
    });
    this._log('info', this.task.message);
  }
}

module.exports = { Engine, normalizeConfig, renderMessage };
