'use strict';

const { AsyncLocalStorage } = require('node:async_hooks');

/**
 * Serializes explicit checks, activity notifications and periodic DOM checks.
 * isActive gates automatic work; an explicit request still reads an inactive
 * browser so the adapter can return its normal "no browser" state.
 * stop() ends this instance's lifetime. In-flight reads cannot be canceled, but
 * their results are discarded. Async onResult may use its second argument's
 * AbortSignal/isCurrent guard before performing a delayed side effect.
 */
class LoginMonitor {
  constructor({ read, onResult = () => {}, isActive = () => true, getRevision = () => 0, intervalMs = 750, eventDelayMs = 120 } = {}) {
    if ([read, onResult, isActive, getRevision].some(value => typeof value !== 'function')) throw new TypeError('LoginMonitor callbacks must be functions');
    if (!Number.isFinite(intervalMs) || intervalMs <= 0 || !Number.isFinite(eventDelayMs) || eventDelayMs < 0) throw new TypeError('LoginMonitor timer intervals are invalid');
    this.read = read;
    this.onResult = onResult;
    this.isActive = isActive;
    this.getRevision = getRevision;
    this.intervalMs = intervalMs;
    this.eventDelayMs = eventDelayMs;
    this._running = null;
    this._dirty = false;
    this._started = false;
    this._stopped = false;
    this._pollTimer = null;
    this._eventTimer = null;
    this._lastResult = undefined;
    this._notificationContext = new AsyncLocalStorage();
    this._abort = new AbortController();
  }

  start() {
    if (this._stopped || this._started) return this;
    this._started = true;
    this._armPoll(0);
    return this;
  }

  _active() {
    if (this._stopped) return false;
    try { return Boolean(this.isActive()); } catch { return false; }
  }

  _armPoll(delay = this.intervalMs) {
    if (!this._started || this._stopped || this._pollTimer !== null) return;
    this._pollTimer = setTimeout(async () => {
      this._pollTimer = null;
      if (this._stopped) return;
      try { if (this._active()) await this.request(); }
      catch { /* An automatic check may fail during navigation; try next tick. */ }
      finally { this._armPoll(); }
    }, delay);
  }

  schedule() {
    if (this._stopped || this._notificationContext.getStore() === this || !this._active()) return;
    if (this._running) { this._dirty = true; return; }
    // Keep the first deadline: a cookie or DOM event storm must not postpone
    // detection forever by continually resetting a trailing debounce timer.
    if (this._eventTimer !== null) return;
    this._eventTimer = setTimeout(() => {
      this._eventTimer = null;
      if (this._active()) this.request().catch(() => {});
    }, this.eventDelayMs);
  }

  request() {
    if (this._stopped) return Promise.resolve(undefined);
    // onResult may publish state that synchronously or asynchronously asks for
    // another check. It must not wait on the Promise currently awaiting itself.
    if (this._notificationContext.getStore() === this) return Promise.resolve(this._lastResult);
    if (this._running) return this._running;
    if (this._eventTimer !== null) { clearTimeout(this._eventTimer); this._eventTimer = null; }
    const running = this._drain().finally(() => {
      if (this._running === running) this._running = null;
      // A read/onResult failure must not lose an independently queued update.
      if (this._dirty && !this._stopped) this.schedule();
    });
    this._running = running;
    return running;
  }

  async _drain() {
    while (!this._stopped) {
      this._dirty = false;
      const revision = this.getRevision();
      const result = await this.read();
      if (this._stopped) return undefined;
      if (!Object.is(revision, this.getRevision())) {
        // Login attempts, navigation and gate changes can invalidate a result
        // without generating a later focus or cookie event.
        this._dirty = true;
        continue;
      }
      this._lastResult = result;
      const context = { signal: this._abort.signal, isCurrent: () => !this._stopped && Object.is(revision, this.getRevision()) };
      await this._notificationContext.run(this, () => this.onResult(result, context));
      if (this._stopped) return undefined;
      if (!this._dirty) return result;
    }
    return undefined;
  }

  stop() {
    if (this._stopped) return;
    this._stopped = true;
    this._started = false;
    this._dirty = false;
    this._abort.abort();
    if (this._pollTimer !== null) clearTimeout(this._pollTimer);
    if (this._eventTimer !== null) clearTimeout(this._eventTimer);
    this._pollTimer = null;
    this._eventTimer = null;
  }
}

module.exports = { LoginMonitor };
