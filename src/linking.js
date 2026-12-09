// Liên kết Zalo ID với nhân viên LTHNShop ngay trong Zalo.
// Nhân viên lạ nhắn bot → bot báo cho quản lý kèm mã yêu cầu → quản lý nhắn /gan <mã> [NV] → xong.
// Lưu vĩnh viễn bằng cách cập nhật biến ZALO_USERS của dịch vụ qua Render API (cần RENDER_API_KEY).
import { fold } from './commands.js';

export const ADMIN_ROLES = new Set(['Chủ tiệm', 'Tổng quản', 'Quản lý']);
const ACTIVE = 'Đang hoạt động';
const digits = (s) => String(s ?? '').replace(/\D/g, '').replace(/^84/, '0');

export function serializeUsers(users) {
  return [...users].map(([z, nv]) => `${z}:${nv}`).join(',');
}

export function findEmployee(state, q) {
  const emps = (state.employees || []).filter((e) => /^NV\d+$/.test(e.id) && e.status === ACTIVE);
  const code = String(q).match(/NV\d+/i)?.[0]?.toUpperCase();
  if (code) return emps.filter((e) => e.id === code);
  const d = digits(q);
  if (d.length >= 9) return emps.filter((e) => digits(e.profile?.phone) === d);
  const f = fold(q);
  if (!f) return [];
  const login = emps.filter((e) => fold(String(e.email || '').split('@')[0]) === f);
  if (login.length) return login;
  const exact = emps.filter((e) => fold(e.name) === f);
  return exact.length ? exact : emps.filter((e) => fold(e.name).includes(f));
}

export function createLinking({ bot, users, persist, log = console, now = () => Date.now() }) {
  const requests = new Map(); // mã -> { zaloId, name, guess, at }
  const byZalo = new Map(); // zaloId -> mã

  function newCode() {
    for (;;) {
      const c = String(1000 + Math.floor(Math.random() * 9000));
      if (!requests.has(c)) return c;
    }
  }

  const admins = (state) => [...users].filter(([, nv]) => {
    const e = (state.employees || []).find((x) => x.id === nv);
    return e && e.status === ACTIVE && ADMIN_ROLES.has(e.role);
  }).map(([z]) => z);

  // Tin nhắn từ người chưa liên kết. Trả về câu trả lời cho họ.
  async function onUnknown(msg, state) {
    const zaloId = msg.from.id;
    const name = msg.from.display_name || msg.from.name || 'Không rõ tên';
    if (/^\/?id$/i.test(msg.text.trim())) return `Zalo ID của bạn: ${zaloId}`;
    let code = byZalo.get(zaloId);
    const old = code && requests.get(code);
    // Đoán nhân viên nếu họ nhắn SĐT hoặc tên
    const hits = findEmployee(state, msg.text);
    const guess = hits.length === 1 && !users.has(zaloId) ? hits[0] : null;
    const fresh = !old || now() - old.at > 30 * 60e3;
    if (fresh) {
      code = newCode();
      requests.set(code, { zaloId, name, guess: guess?.id || '', at: now() });
      byZalo.set(zaloId, code);
    } else if (guess && old.guess !== guess.id) {
      old.guess = guess.id;
    } else if (!guess) {
      return `Yêu cầu của bạn (mã ${code}) đang chờ quản lý duyệt. Bạn có thể nhắn SĐT đã đăng ký trên LTHNShop để quản lý duyệt nhanh hơn.`;
    }
    const req = requests.get(code);
    const g = req.guess ? (state.employees || []).find((e) => e.id === req.guess) : null;
    const note = `📥 Yêu cầu dùng bot từ "${name}" (mã ${code})` +
      (g ? `\nCó thể là: ${g.id} ${g.name} · ${g.profile?.phone || ''}\nDuyệt: /gan ${code}` : `\nDuyệt: /gan ${code} NV00xx (hoặc tên / SĐT nhân viên)`) +
      `\nXem mã NV: /nhanvien`;
    for (const z of admins(state)) await bot.sendText(z, note).catch((e) => log.warn?.(`[liên kết] báo ${z}: ${e.message}`));
    log.info?.(`[liên kết] yêu cầu ${code} từ ${zaloId}${req.guess ? ' đoán ' + req.guess : ''}`);
    return `Chào ${name}! Bạn chưa được liên kết với nhân viên LTHNShop. Đã gửi yêu cầu (mã ${code}) cho quản lý.` +
      (g ? '' : '\nĐể duyệt nhanh, hãy nhắn SĐT của bạn đã đăng ký trên LTHNShop.');
  }

  // Lệnh quản trị. Trả về null nếu không phải lệnh liên kết.
  async function onAdmin(text, me, state) {
    const m = text.trim().match(/^\/?(gan|bogan|lienket)\b\s*([\s\S]*)$/i);
    if (!m) return null;
    const cmd = fold(m[1]);
    const arg = m[2].trim();
    if (!ADMIN_ROLES.has(me.role)) return 'Chỉ quản lý mới gán được Zalo cho nhân viên.';
    const name = (nv) => (state.employees || []).find((e) => e.id === nv)?.name || nv;

    if (cmd === 'lienket') {
      const lines = [...users].map(([z, nv]) => `• ${nv} ${name(nv)} · Zalo ${z}`);
      const waiting = [...requests].filter(([, r]) => !users.has(r.zaloId)).map(([c, r]) => `• mã ${c}: ${r.name}${r.guess ? ' → ' + r.guess : ''}`);
      return [`🔗 Đã liên kết (${users.size}):`, ...lines, waiting.length ? `\n⏳ Đang chờ duyệt (${waiting.length}):` : '', ...waiting].filter(Boolean).join('\n');
    }

    if (cmd === 'bogan') {
      const nv = arg.match(/NV\d+/i)?.[0]?.toUpperCase();
      const entry = [...users].find(([z, v]) => z === arg || v === nv);
      if (!entry) return `Không thấy liên kết "${arg}". Xem danh sách: /lienket`;
      if (entry[1] === me.id) return 'Không thể tự bỏ liên kết của chính mình.';
      users.delete(entry[0]);
      return `Đã bỏ liên kết ${entry[1]} ${name(entry[1])}.` + (await persistNote());
    }

    // /gan <mã yêu cầu | Zalo ID> [NV / tên / SĐT]
    const [target, ...rest] = arg.split(/\s+/);
    if (!target) return 'Cách dùng: /gan <mã yêu cầu> [mã NV]. Xem yêu cầu đang chờ: /lienket';
    const req = requests.get(target);
    const zaloId = req ? req.zaloId : target;
    if (!req && !/^[0-9a-f]{12,}$/i.test(target)) return `Không thấy mã yêu cầu ${target}. Xem: /lienket`;
    const who = rest.join(' ').trim();
    let emp;
    if (who) {
      const list = findEmployee(state, who);
      if (list.length !== 1) {
        return list.length ? `"${who}" khớp ${list.length} người: ${list.slice(0, 6).map((e) => `${e.id} ${e.name}`).join(', ')}. Hãy ghi mã NV.` : `Không tìm thấy nhân viên đang hoạt động "${who}".`;
      }
      emp = list[0];
    } else if (req?.guess) {
      emp = (state.employees || []).find((e) => e.id === req.guess);
    }
    if (!emp) return `Hãy ghi kèm mã NV: /gan ${target} NV00xx`;
    const prev = [...users].find(([, v]) => v === emp.id);
    if (prev && prev[0] !== zaloId) users.delete(prev[0]);
    users.set(zaloId, emp.id);
    if (req) { requests.delete(target); byZalo.delete(zaloId); }
    await bot.sendText(zaloId, `✅ Bạn đã được liên kết với ${emp.id} ${emp.name}. Nhắn /help để xem các lệnh.`).catch(() => {});
    log.info?.(`[liên kết] ${me.id} gán ${zaloId} → ${emp.id}`);
    return `✅ Đã gán Zalo của "${req?.name || zaloId}" cho ${emp.id} ${emp.name}${prev && prev[0] !== zaloId ? ' (thay Zalo cũ)' : ''}.` + (await persistNote());
  }

  async function persistNote() {
    try {
      const saved = await persist(serializeUsers(users));
      return saved ? '' : `\n⚠️ Chưa lưu vĩnh viễn (thiếu RENDER_API_KEY). Liên kết sẽ mất khi bot khởi động lại. Dán chuỗi sau vào biến ZALO_USERS trên Render:\n${serializeUsers(users)}`;
    } catch (e) {
      log.error?.('[liên kết] lưu lỗi:', e.message);
      return `\n⚠️ Lưu vĩnh viễn lỗi: ${e.message}. Dán chuỗi sau vào ZALO_USERS trên Render:\n${serializeUsers(users)}`;
    }
  }

  return { onUnknown, onAdmin, requests };
}

// Lưu ZALO_USERS vào cấu hình dịch vụ Render (không khởi động lại dịch vụ).
export function renderPersist({ apiKey, serviceId, fetchImpl = fetch, key = 'ZALO_USERS' }) {
  return async (value) => {
    if (!apiKey || !serviceId) return false;
    const res = await fetchImpl(`https://api.render.com/v1/services/${serviceId}/env-vars/${key}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ value }),
    });
    if (!res.ok) throw new Error(`Render API HTTP ${res.status}`);
    return true;
  };
}
