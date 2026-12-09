// Gọi Zalo Bot API: https://bot-api.zaloplatforms.com/bot<TOKEN>/<method>
const API = 'https://bot-api.zaloplatforms.com';
export const MAX_TEXT = 2000;

export class ZaloBot {
  constructor({ token, fetchImpl = fetch, log = console }) {
    this.token = String(token || '').trim().replace(/^bot/i, '');
    this.fetch = fetchImpl;
    this.log = log;
  }

  async call(method, params = {}) {
    const res = await this.fetch(`${API}/bot${this.token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok || !data || data.ok === false) {
      const desc = data && (data.description || data.error_code) ? ` ${data.error_code || ''} ${data.description || ''}` : '';
      throw new Error(`Zalo ${method} lỗi HTTP ${res.status}${desc}`);
    }
    return data.result;
  }

  getMe() { return this.call('getMe'); }
  setWebhook(url, secretToken) { return this.call('setWebhook', { url, secret_token: secretToken }); }
  deleteWebhook() { return this.call('deleteWebhook'); }
  getWebhookInfo() { return this.call('getWebhookInfo'); }
  typing(chatId) { return this.call('sendChatAction', { chat_id: chatId, action: 'typing' }).catch(() => {}); }

  async sendText(chatId, text) {
    for (const part of splitText(text)) {
      await this.call('sendMessage', { chat_id: chatId, text: part });
    }
  }
}

// Chia tin dài thành các đoạn ≤ 2000 ký tự, ưu tiên cắt ở xuống dòng.
export function splitText(text, max = MAX_TEXT) {
  const out = [];
  let rest = String(text || '').trim() || '(trống)';
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n\n', max); // ưu tiên cắt giữa hai việc
    if (cut < max * 0.5) cut = rest.lastIndexOf('\n', max);
    if (cut < max * 0.5) cut = max;
    out.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  out.push(rest);
  return out;
}
