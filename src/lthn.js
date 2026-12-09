import crypto from 'node:crypto';
// Client đọc dữ liệu LTHNShop bằng tài khoản nhân viên riêng của bot.
// Website không có API công khai: bot đăng nhập như trình duyệt (cookie phiên)
// và đọc /api/state (toàn bộ dữ liệu, ~10 MB). Kết quả được cache vài chục giây.

export class LthnClient {
  constructor({ baseUrl, username, password, ttlSeconds = 60, fetchImpl = fetch, log = console }) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.username = username;
    this.password = password;
    this.ttlMs = ttlSeconds * 1000;
    this.fetch = fetchImpl;
    this.log = log;
    this.cookie = '';
    this.cache = null;
    this.cacheAt = 0;
    this.inflight = null;
  }

  // Website kiểm tra nguồn gửi request (chống CSRF), nên gửi kèm Origin/Referer như trình duyệt.
  originHeaders() {
    return { Origin: this.baseUrl, Referer: this.baseUrl + '/', 'User-Agent': 'Mozilla/5.0 (LTHNShop Zalo Bot)' };
  }

  async login() {
    const res = await this.fetch(`${this.baseUrl}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...this.originHeaders() },
      body: JSON.stringify({ username: this.username, phone: this.username, password: this.password }),
    });
    if (!res.ok) {
      let msg = '';
      try { msg = (await res.json()).error || ''; } catch {}
      throw new Error(`Đăng nhập LTHNShop thất bại (HTTP ${res.status}) ${msg}`.trim());
    }
    const cookies = typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [res.headers.get('set-cookie')].filter(Boolean);
    this.cookie = cookies.map((c) => c.split(';')[0]).join('; ');
    if (!this.cookie) throw new Error('LTHNShop không trả về cookie phiên sau khi đăng nhập');
    this.log.info?.('[lthn] đã đăng nhập');
  }

  async fetchState(retry = true) {
    if (!this.cookie) await this.login();
    const res = await this.fetch(`${this.baseUrl}/api/state`, {
      headers: { Cookie: this.cookie, Accept: 'application/json', ...this.originHeaders() },
      cache: 'no-store',
    });
    let body = null;
    if (res.ok) { try { body = await res.json(); } catch {} }
    const loggedIn = body && body.state && body.actor && body.actor.id;
    if (!loggedIn) {
      if (!retry) throw new Error(`Không đọc được dữ liệu LTHNShop (HTTP ${res.status})`);
      this.cookie = '';
      return this.fetchState(false);
    }
    return body;
  }

  // Ghi dữ liệu giống trình duyệt: POST /api/action {action, data, revision, token}.
  // token cố định cho mỗi thao tác để máy chủ không tạo trùng khi gửi lại.
  async action(action, data, { token = crypto.randomUUID() } = {}) {
    let revision = (await this.getState({ fresh: true })).revision;
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await this.fetch(`${this.baseUrl}/api/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: this.cookie, ...this.originHeaders() },
        body: JSON.stringify({ action, data, revision, token }),
      });
      let obj = {};
      try { obj = await res.json(); } catch {}
      if (res.status === 401 && attempt === 0) { await this.login(); continue; }
      if (res.ok) {
        this.cache = null;
        return obj;
      }
      if (obj.conflict && Number.isSafeInteger(obj.revision)) { revision = obj.revision; continue; }
      throw new Error(obj.error || `LTHNShop từ chối lưu (HTTP ${res.status})`);
    }
    throw new Error('LTHNShop đang bận (xung đột dữ liệu), thử lại sau.');
  }

  // Trả về { state, actor, revision, ... } — dùng cache nếu còn mới.
  async getState({ fresh = false } = {}) {
    const now = Date.now();
    if (!fresh && this.cache && now - this.cacheAt < this.ttlMs) return this.cache;
    if (!this.inflight) {
      this.inflight = this.fetchState()
        .then((data) => { this.cache = data; this.cacheAt = Date.now(); return data; })
        .finally(() => { this.inflight = null; });
    }
    return this.inflight;
  }
}
