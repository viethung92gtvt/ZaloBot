import { parseScheduleCmd, scheduleReport } from './schedule.js';
// Xử lý lệnh của bot. Chỉ ĐỌC dữ liệu LTHNShop (giai đoạn 1).

const JOB_DONE = new Set(['Hoàn tất', 'Đã hủy']);
const REPAIR_DONE = new Set(['Đã trả máy', 'Khách từ chối', 'Đã hủy']);
const MANAGER_ROLES = new Set(['Quản lý', 'Tổng quản', 'Chủ tiệm']);
const ACTIVE = 'Đang hoạt động';

export const HELP = [
  'Trợ lý LTHNShop — gõ tự nhiên, có dấu hay không dấu đều được:',
  '📋 Việc',
  '• viec của tôi — việc đang giao cho tôi (quản lý: viec Đạt, viec NV0012)',
  '• hôm nay — việc đến hạn hôm nay và quá hạn',
  '• tổng quan — mọi việc đang mở · sửa chữa · thi công · online',
  '• nhắc việc — bản nhắc việc chưa hoàn thành của tôi',
  '• chưa cập nhật — việc quá 8 tiếng chưa cập nhật',
  '• SC0016 — xem chi tiết phiếu (gõ thẳng mã)',
  '✍️ Ghi',
  '• cập nhật SC0030 <nội dung> — cập nhật tình hình phiếu',
  '• tạo job · tạo phiếu sửa chữa · tạo việc online',
  '🔎 Tra cứu',
  '• 0912345678 hoặc khách <tên> — tra khách',
  '• tồn kho <tên sản phẩm> — tồn kho và giá',
  '• nhân viên — danh sách nhân viên, mã NV, SĐT',
  '📅 Lịch',
  '• lịch làm hôm nay · lịch làm sáng nay · lịch làm chiều nay · trực tối hôm nay (thay "hôm nay" bằng "mai" hoặc 12/12)',
  '⚙️ Quản lý',
  '• nhomnhac (gõ trong nhóm) · /lienket · /gan <mã> [NV] · /bogan NV · /id',
].join('\n');

export function fold(s) {
  return String(s ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().trim();
}
const digits = (s) => String(s ?? '').replace(/\D/g, '');
const money = (n) => (Number(n) ? Number(n).toLocaleString('vi-VN') + 'đ' : '');
const day = (s) => String(s || '').slice(0, 10);
const fmtDate = (s) => {
  const d = day(s);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '';
};
export function todayVN(now = new Date()) {
  return new Date(now.getTime() + 7 * 3600e3).toISOString().slice(0, 10);
}

export function index(state) {
  const byId = (arr) => new Map((arr || []).map((x) => [x.id, x]));
  return { emp: byId(state.employees), cust: byId(state.customers) };
}
const empName = (ix, id) => (ix.emp.get(id)?.name || id || '—');
const custName = (ix, id) => {
  const c = ix.cust.get(id);
  return c ? `${c.name || id}${c.phone ? ' · ' + c.phone : ''}` : (id || '—');
};

export const openJobs = (s) => (s.jobs || []).filter((j) => !JOB_DONE.has(j.status));
export const openRepairs = (s) => (s.repairs || []).filter((r) => !REPAIR_DONE.has(r.status));
const involves = (item, nv) => item.assignee === nv || item.jobManager === nv || (item.team || []).includes(nv);

function lineJob(ix, j) {
  const due = fmtDate(j.due);
  return `• ${j.id} ${j.name || j.type || ''} — ${j.status}${due ? ' · hạn ' + due : ''}\n  ${custName(ix, j.customer)}${j.address ? ' · ' + j.address : ''}`;
}
function lineRepair(ix, r) {
  const due = fmtDate(r.due);
  return `• ${r.id} ${r.device || ''} — ${r.status}${due ? ' · hẹn ' + due : ''}\n  ${custName(ix, r.customer)}${r.issue ? ' · ' + r.issue : ''}`;
}

function listFor(state, nv, title) {
  const ix = index(state);
  const jobs = openJobs(state).filter((j) => involves(j, nv));
  const reps = openRepairs(state).filter((r) => involves(r, nv));
  if (!jobs.length && !reps.length) return `${title}: không có việc nào đang mở.`;
  const out = [`${title}:`];
  if (reps.length) out.push(`\nSửa chữa tại cửa hàng (${reps.length}):`, ...reps.map((r) => lineRepair(ix, r)));
  if (jobs.length) out.push(`\nThi công / dịch vụ (${jobs.length}):`, ...jobs.map((j) => lineJob(ix, j)));
  return out.join('\n');
}

function cmdViec(ctx, arg) {
  const { state, me } = ctx;
  let target = (arg.match(/NV\d+/i) || [])[0]?.toUpperCase();
  const q = fold(arg);
  if (!target && q) {
    // Tìm theo tên đăng nhập (phần trước @ của email) hoặc tên nhân viên
    const emps = (state.employees || []).filter((e) => /^NV\d+$/.test(e.id));
    const hit = emps.filter((e) => fold(String(e.email || '').split('@')[0]) === q)
      .concat(emps.filter((e) => fold(e.name).includes(q)));
    const uniq = [...new Map(hit.map((e) => [e.id, e])).values()];
    if (!uniq.length) return `Không tìm thấy nhân viên "${arg.trim()}".`;
    if (uniq.length > 1) return `Có ${uniq.length} nhân viên khớp "${arg.trim()}":\n` + uniq.slice(0, 10).map((e) => `• ${e.id} ${e.name}`).join('\n') + '\nNhắn /viec kèm mã NV.';
    target = uniq[0].id;
  }
  if (target && target !== me.id) {
    if (!MANAGER_ROLES.has(me.role)) return 'Chỉ quản lý mới xem được việc của người khác.';
    if (!index(state).emp.has(target)) return `Không tìm thấy nhân viên ${target}.`;
    return listFor(state, target, `Việc của ${empName(index(state), target)}`);
  }
  return listFor(state, me.id, `Việc của ${me.name}`);
}

function cmdHomNay(ctx) {
  const { state, me, now } = ctx;
  const ix = index(state);
  const today = todayVN(now);
  const mine = MANAGER_ROLES.has(me.role) ? () => true : (x) => involves(x, me.id);
  const pick = (arr) => arr.filter(mine).filter((x) => day(x.due) && day(x.due) <= today);
  const reps = pick(openRepairs(state));
  const jobs = pick(openJobs(state));
  if (!reps.length && !jobs.length) return 'Hôm nay không có việc đến hạn hoặc quá hạn. 👍';
  const tag = (x) => (day(x.due) < today ? '⚠️ QUÁ HẠN ' : '');
  const out = [`Đến hạn hôm nay / quá hạn (${reps.length + jobs.length}):`];
  for (const r of reps) out.push(tag(r) + lineRepair(ix, r).slice(2) + ` · ${empName(ix, r.assignee)}`);
  for (const j of jobs) out.push(tag(j) + lineJob(ix, j).slice(2) + ` · ${empName(ix, j.assignee)}`);
  return out.join('\n');
}

// Tên gọi ngắn: chữ cuối của họ tên (Mai Thành Đạt → Đạt)
export const shortName = (ix, id) => {
  const n = ix.emp.get(id)?.name;
  return n ? n.trim().split(/\s+/).pop() : (id || '');
};
export const fmtTime = (s) => {
  const t = String(s || '');
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(t) ? `${t.slice(11, 16)} ${t.slice(8, 10)}/${t.slice(5, 7)}` : fmtDate(t);
};
export const cut = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
export function lastUpdate(x) {
  const h = (x.history || []).filter((e) => e && e.at);
  return h.reduce((a, b) => (String(b.at) > String(a.at) ? b : a), h[0] || { at: x.at, by: x.by, status: x.status, note: '' });
}

function compactLine(ix, x, kind) {
  const what = kind === 'r' ? (x.device || x.issue || '') : (x.name || x.type || '');
  const due = fmtDate(x.due);
  const u = lastUpdate(x);
  const upd = [u.status && u.status !== x.status ? u.status : '', u.note].filter(Boolean).join(': ');
  const c = ix.cust.get(x.customer);
  const cust = c ? [c.name, c.phone].filter(Boolean).join(' · ') : (x.customer || '');
  return `• ${x.id} ${cut(what, 32)} · ${x.status}${x.assignee ? ' · ' + shortName(ix, x.assignee) : ''}${due ? ' · hạn ' + due : ''}` +
    (cust ? `\n  👤 ${cut(cust, 50)}` : '') +
    `\n  ↳ ${fmtTime(u.at)}${u.by ? ' ' + shortName(ix, u.by) : ''}${upd ? ': ' + cut(upd, 60) : ''}`;
}

const isOnline = (j) => j.workMode === 'online' || /^OL/i.test(String(j.id));

function cmdTongQuan(ctx, arg = '') {
  const { state } = ctx;
  const ix = index(state);
  const q = fold(arg).replace(/\s+/g, '');
  const want = /^(thicong|tc|dichvu)/.test(q) ? 'tc' : /^(suachua|sc|sua|may)/.test(q) ? 'sc' : /^(online|ol|onl)/.test(q) ? 'ol' : q ? '?' : '';
  if (want === '?') return 'Dùng: tongquan, tongquan thicong, tongquan suachua, tongquan online';
  const byUpdate = (a, b) => String(lastUpdate(b).at).localeCompare(String(lastUpdate(a).at));
  const count = (arr) => {
    const m = new Map();
    for (const x of arr) m.set(x.status, (m.get(x.status) || 0) + 1);
    return [...m].map(([k, v]) => `${k} ${v}`).join(' · ') || 'không có';
  };
  const jobs = openJobs(state).sort(byUpdate);
  const sections = [
    ['tc', '🛠 Thi công tại nhà khách', jobs.filter((j) => !isOnline(j)), 'j'],
    ['ol', '🌐 Công việc online', jobs.filter(isOnline), 'j'],
    ['sc', '💻 Sửa chữa tại cửa hàng', openRepairs(state).sort(byUpdate), 'r'],
  ].filter(([k]) => !want || k === want);
  const out = [`📊 TỔNG QUAN${want ? '' : ' (mới cập nhật lên trước)'}`];
  for (const [, title, list, kind] of sections) {
    out.push(`\n${title}: ${list.length} (${count(list)})`);
    for (const x of list) out.push('\n' + compactLine(ix, x, kind));
  }
  if (!want) out.push('\nLọc: tongquan thicong · tongquan suachua · tongquan online');
  return out.join('\n');
}

function cmdPhieu(ctx, arg) {
  const { state } = ctx;
  const code = (arg.match(/[A-Z]{2}\d{3,}/i) || [])[0]?.toUpperCase();
  if (!code) return 'Nhập mã phiếu, ví dụ: /phieu SC0016';
  const ix = index(state);
  const all = [...(state.repairs || []), ...(state.jobs || []), ...(state.tests || []), ...(state.warranties || [])];
  const x = all.find((i) => String(i.id).toUpperCase() === code);
  if (!x) return `Không tìm thấy phiếu ${code}.`;
  const L = [`📋 ${x.id}${x.name ? ' — ' + x.name : ''}`];
  const add = (label, v) => { if (v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)) L.push(`${label}: ${v}`); };
  add('Trạng thái', x.status);
  add('Loại', x.type);
  add('Khách', x.customer ? custName(ix, x.customer) : '');
  add('Địa chỉ', x.address);
  add('Thiết bị', x.device);
  add('Serial', x.serial);
  add('Lỗi', x.issue);
  add('Tình trạng máy', x.condition);
  add('Phụ kiện', x.accessories);
  add('Phụ trách', x.assignee ? empName(ix, x.assignee) : '');
  add('Nhóm', (x.team || []).map((id) => empName(ix, id)).join(', '));
  add('Ưu tiên', x.priority);
  add('Hạn', fmtDate(x.due));
  add('Báo giá', money(x.quote));
  add('Ghi chú', x.note);
  const hist = (x.history || []).slice(-3);
  if (hist.length) {
    L.push('Lịch sử gần nhất:');
    for (const h of hist) L.push(`  ${fmtDate(h.at)} ${h.status || ''}${h.note ? ' — ' + h.note : ''} (${empName(ix, h.by)})`);
  }
  return L.join('\n');
}

function cmdKhach(ctx, arg) {
  const { state } = ctx;
  const q = arg.trim();
  if (q.length < 3) return 'Nhập SĐT hoặc tên khách, ví dụ: /khach 0912345678';
  const qd = digits(q);
  const qf = fold(q);
  const list = (state.customers || []).filter((c) =>
    (qd.length >= 4 && digits(c.phone).includes(qd)) || (!/^\d+$/.test(q) && fold(c.name).includes(qf)));
  if (!list.length) return `Không tìm thấy khách "${q}".`;
  const ix = index(state);
  const out = [];
  for (const c of list.slice(0, 5)) {
    out.push(`👤 ${c.id} ${c.name || ''}${c.phone ? ' · ' + c.phone : ''}${c.address ? '\n  ' + c.address : ''}`);
    const reps = (state.repairs || []).filter((r) => r.customer === c.id).slice(-3);
    const jobs = (state.jobs || []).filter((j) => j.customer === c.id).slice(-3);
    for (const r of reps) out.push(`  ${lineRepair(ix, r).split('\n')[0]}`);
    for (const j of jobs) out.push(`  ${lineJob(ix, j).split('\n')[0]}`);
  }
  if (list.length > 5) out.push(`… và ${list.length - 5} khách khác, hãy gõ cụ thể hơn.`);
  return out.join('\n');
}

function cmdTon(ctx, arg) {
  const { state } = ctx;
  const q = fold(arg);
  if (q.length < 2) return 'Nhập tên hoặc mã sản phẩm, ví dụ: /ton ram 16gb';
  const words = q.split(/\s+/);
  const list = (state.products || [])
    .filter((p) => p.status !== 'Ngừng kinh doanh')
    .filter((p) => {
      const hay = fold(`${p.id} ${p.name} ${p.barcode} ${p.category}`);
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => (b.kiotStock?.total || 0) - (a.kiotStock?.total || 0));
  if (!list.length) return `Không tìm thấy sản phẩm "${arg.trim()}".`;
  const out = list.slice(0, 10).map((p) => {
    const stock = p.kiotStock && typeof p.kiotStock.total === 'number' ? p.kiotStock.total : '?';
    return `• ${p.id} ${p.name}\n  Tồn: ${stock} ${p.unit || ''} · Giá: ${money(p.price) || '—'}`;
  });
  if (list.length > 10) out.push(`… còn ${list.length - 10} sản phẩm khác, hãy gõ cụ thể hơn.`);
  return out.join('\n');
}

// Tin nhắc việc chưa hoàn thành cho một nhân viên. Trả về '' nếu không có gì cần nhắc.
// Thời gian LTHNShop lưu theo giờ VN, không kèm múi giờ ("2026-12-09T18:28").
export function vnTime(s) {
  const t = String(s || '');
  if (!/^\d{4}-\d{2}-\d{2}/.test(t)) return NaN;
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(t)) return Date.parse(t);
  return Date.parse((t.length === 10 ? t + 'T00:00' : t) + '+07:00');
}

export function reminderFor(state, me, now = new Date(), staleHours = 8) {
  const ix = index(state);
  const today = todayVN(now);
  const mineR = openRepairs(state).filter((r) => involves(r, me.id));
  const mineJ = openJobs(state).filter((j) => involves(j, me.id));
  const all = [...mineR.map((x) => ['r', x]), ...mineJ.map((x) => ['j', x])];
  const line = ([k, x]) => (k === 'r' ? lineRepair(ix, x) : lineJob(ix, x));
  const overdue = all.filter(([, x]) => day(x.due) && day(x.due) < today);
  const dueToday = all.filter(([, x]) => day(x.due) === today);
  const others = all.length - overdue.length - dueToday.length;
  const out = [];
  if (overdue.length) out.push(`⚠️ Quá hạn (${overdue.length}):`, ...overdue.map(line));
  if (dueToday.length) out.push(`📅 Đến hạn hôm nay (${dueToday.length}):`, ...dueToday.map(line));
  if (others > 0) out.push(`📌 Còn ${others} việc đang mở khác. Nhắn /viec để xem chi tiết.`);

  // Việc của mình quá N tiếng chưa có cập nhật tình hình mới
  const limit = now.getTime() - staleHours * 3600e3;
  // Chủ tiệm: gồm việc của tất cả nhân viên
  const everyone = me.role === 'Chủ tiệm';
  const pool = everyone
    ? [...openRepairs(state).map((x) => ['r', x]), ...openJobs(state).map((x) => ['j', x])]
    : all;
  const stale = pool
    .map(([k, x]) => ({ k, x, u: lastUpdate(x), t: vnTime(lastUpdate(x).at) }))
    .filter((e) => Number.isFinite(e.t) && e.t < limit)
    .sort((a, b) => a.t - b.t);
  if (stale.length) {
    out.push(`\n🕗 Các việc lâu chưa cập nhật tình hình (quá ${staleHours} tiếng)${everyone ? ' — tất cả nhân viên' : ''} (${stale.length}):`);
    for (const { k, x, u, t } of stale) {
      if (everyone) {
        // Chủ tiệm: ngắn gọn — mã, khách, công việc, lần cập nhật gần nhất; mỗi việc cách 1 dòng
        const c = ix.cust.get(x.customer);
        const work = k === 'r' ? [x.device, x.issue].filter(Boolean).join(' — ') : (x.name || x.type || '');
        out.push(`\n${x.id} · ${cut(c?.name || x.customer || 'Khách lẻ', 30)}\n🔧 ${cut(work, 60)}\n↳ ${fmtTime(u.at)}${u.note ? ': ' + cut(u.note, 60) : ''}`);
        continue;
      }
      const h = Math.floor((now.getTime() - t) / 3600e3);
      const ago = h >= 48 ? `${Math.floor(h / 24)} ngày` : `${h} tiếng`;
      out.push(`• ${x.id} ${cut(k === 'r' ? (x.device || x.issue || '') : (x.name || x.type || ''), 32)} — ${x.status}${everyone ? ' · ' + (x.assignee ? shortName(ix, x.assignee) : 'chưa giao') : ''} · ${ago} chưa cập nhật` +
        (u.note ? `\n  ↳ lần cuối ${fmtTime(u.at)}: ${cut(u.note, 50)}` : `\n  ↳ lần cuối ${fmtTime(u.at)}`));
    }
    out.push(`${everyone ? '\n' : ''}Cập nhật: capnhat <mã> <nội dung>`);
  }

  if (MANAGER_ROLES.has(me.role)) {
    const shop = [...openRepairs(state).map((x) => ['r', x]), ...openJobs(state).map((x) => ['j', x])]
      .filter(([, x]) => day(x.due) && day(x.due) < today && !involves(x, me.id));
    if (shop.length) {
      out.push(`\n🏪 Việc quá hạn của nhân viên khác (${shop.length}):`);
      for (const [k, x] of shop.slice(0, 15)) {
        out.push(`• ${x.id} ${k === 'r' ? (x.device || '') : (x.name || x.type || '')} — ${x.status} · hạn ${fmtDate(x.due)} · ${empName(ix, x.assignee)}`);
      }
      if (shop.length > 15) out.push(`… và ${shop.length - 15} việc khác. Nhắn /homnay để xem tất cả.`);
    }
  }
  if (!out.length) return '';
  return [`🔔 Nhắc việc chưa hoàn thành — ${me.name}`, ...out].join('\n');
}

function cmdNhac(ctx) {
  return reminderFor(ctx.state, ctx.me, ctx.now) || 'Bạn không có việc nào chưa hoàn thành. 👍';
}

function cmdNhanVien(ctx, arg) {
  const { state, me } = ctx;
  let q = fold(arg);
  const all = /\b(tat ca|het|all)\b/.test(q) && MANAGER_ROLES.has(me.role);
  q = q.replace(/\b(tat ca|het|all)\b/, '').trim();
  const list = (state.employees || [])
    .filter((e) => /^NV\d+$/.test(e.id))
    .filter((e) => all || e.status === ACTIVE)
    .filter((e) => !q || fold(`${e.id} ${e.name} ${e.role} ${String(e.email || '').split('@')[0]} ${e.profile?.phone || ''}`).includes(q))
    .sort((a, b) => a.id.localeCompare(b.id));
  if (!list.length) return `Không tìm thấy nhân viên "${arg.trim()}".`;
  const out = [`👥 Nhân viên${q ? ` khớp "${arg.trim()}"` : all ? ' (gồm cả đã nghỉ)' : ' đang hoạt động'}: ${list.length}`];
  for (const e of list) {
    const phone = e.profile?.phone || '—';
    const login = String(e.email || '').split('@')[0];
    out.push(`• ${e.id} ${e.name} · ${phone}\n  ${e.role || ''}${login ? ' · ' + login : ''}${e.status !== ACTIVE ? ' · ' + e.status : ''}`);
  }
  return out.join('\n');
}

const COMMANDS = {
  nhanvien: cmdNhanVien,
  nv: cmdNhanVien,
  nhac: cmdNhac,
  viec: cmdViec, homnay: cmdHomNay, tongquan: cmdTongQuan,
  phieu: cmdPhieu, khach: cmdKhach, ton: cmdTon,
};

// Lệnh gõ không cần dấu "/"
const ALIASES = { nhanvien: 'nhanvien', 'nhan vien': 'nhanvien', nv: 'nhanvien', danhba: 'nhanvien', viec: 'viec', homnay: 'homnay', tongquan: 'tongquan', phieu: 'phieu', khach: 'khach', ton: 'ton', tonkho: 'ton', nhac: 'nhac', id: 'id', help: 'help', trogiup: 'help' };

// Câu gõ tự nhiên (đã bỏ dấu, viết thường) → lệnh. So khớp cả tin nhắn.
const NATURAL = [
  [/^(tong quan )?(sua chua|may sua|may dang sua|may sua chua|phieu sua chua|sua may|sc)$/, 'tongquan', 'suachua'],
  [/^(tong quan )?(thi cong|viec thi cong|job thi cong|tc)$/, 'tongquan', 'thicong'],
  [/^(tong quan )?(online|viec online|job online|ol)$/, 'tongquan', 'online'],
  [/^(tong quan|tat ca viec|toan bo viec|viec cua tiem|tinh hinh)$/, 'tongquan', ''],
  [/^(viec cua (toi|em|anh|chi|minh)|viec (toi|em|minh)|viec cua toi la gi|toi co viec gi|em co viec gi)$/, 'viec', ''],
  [/^(viec )?(hom nay|den han|qua han|viec gap)$/, 'homnay', ''],
  [/^(danh sach nhan vien|ds nhan vien|nhan vien|danh ba|sdt nhan vien)$/, 'nhanvien', ''],
  [/^(nhac viec|nhac nho|viec chua xong|viec chua hoan thanh)$/, 'nhac', ''],
  [/^(huong dan|tro giup|giup|lenh|cac lenh|menu|\?)$/, 'help', ''],
];
const NATURAL_PREFIX = [
  [/^(tim khach|tra khach|khach hang|kh) (.+)$/, 'khach'],
  [/^(ton kho|con hang|gia|tim hang|hang) (.+)$/, 'ton'],
  [/^(xem phieu|phieu|xem) ([a-z]{2}\d{3,})$/, 'phieu'],
  [/^(viec cua|viec) (.+)$/, 'viec'],
];

// Đoán lệnh khi người dùng nhắn tự do.
export function parse(text) {
  const t = String(text || '').trim();
  const f = fold(t).replace(/[.!?…]+$/, '').replace(/\s+/g, ' ').trim();
  for (const [re, cmd, arg] of NATURAL) if (re.test(f)) return { cmd, arg };
  const m = t.match(/^\/(\w+)(?:@\S+)?\s*([\s\S]*)$/);
  if (m) return { cmd: fold(m[1]), arg: m[2] || '' };
  for (const [re, cmd] of NATURAL_PREFIX) {
    const m2 = f.match(re);
    if (m2) return { cmd, arg: t.slice(t.length - m2[2].length) };
  }
  const w = t.match(/^(\S+)\s*([\s\S]*)$/);
  if (w && Object.hasOwn(ALIASES, fold(w[1]))) return { cmd: ALIASES[fold(w[1])], arg: w[2] || '' };
  if (/^[A-Z]{2}\d{3,}$/i.test(t)) return { cmd: 'phieu', arg: t };
  if (/^[\d\s.+-]{9,}$/.test(t)) return { cmd: 'khach', arg: t };
  return { cmd: '', arg: t };
}

/**
 * ctx: { state, me (nhân viên đã liên kết, hoặc null), zaloId, now }
 * Trả về chuỗi trả lời.
 */
export function handle(text, ctx) {
  const { cmd, arg } = parse(text);
  if (cmd === 'id') return `Zalo ID của bạn: ${ctx.zaloId}`;
  if (!ctx.me) {
    return `Xin chào! Bạn chưa được liên kết với nhân viên LTHNShop.\nGửi mã này cho quản lý để được cấp quyền: ${ctx.zaloId}`;
  }
  if (ctx.me.status && ctx.me.status !== ACTIVE) return 'Tài khoản nhân viên của bạn đang ngừng hoạt động.';
  if (cmd === 'start' || cmd === 'help' || cmd === 'trogiup') return `Chào ${ctx.me.name}!\n${HELP}`;
  const sc = parseScheduleCmd(text, ctx.now || new Date());
  if (sc) return sc.error || scheduleReport(ctx.state, sc, todayVN(ctx.now || new Date()));
  const fn = COMMANDS[cmd];
  if (fn) return fn(ctx, arg);
  return `Mình chưa hiểu "${arg.slice(0, 50)}".\n${HELP}`;
}
