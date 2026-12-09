// Tạo công việc thi công (jobs) trên LTHNShop từ tin nhắn Zalo.
// Website tạo job bằng POST /api/action {action:'record', data:{collection:'jobs', ...}}.
import { fold, todayVN } from './commands.js';

export const JOB_TYPES = ['Sửa tại chỗ', 'Lắp đặt', 'Bảo trì', 'Khảo sát'];
export const PRIORITIES = ['Thấp', 'Trung bình', 'Cao'];
const ACTIVE = 'Đang hoạt động';

// Thứ tự trường khi nhắn không có tiêu đề
export const FIELD_ORDER = [
  ['name', 'Tên công việc', true, 'Lắp camera 4 mắt'],
  ['customer', 'Khách hàng (SĐT và tên)', true, '0912345678 Anh Nam'],
  ['address', 'Địa chỉ thi công', true, '12 Nguyễn Trãi, Thanh Xuân'],
  ['type', 'Loại việc (Sửa tại chỗ / Lắp đặt / Bảo trì / Khảo sát)', false, 'Lắp đặt'],
  ['priority', 'Ưu tiên (Thấp / Trung bình / Cao)', false, 'Cao'],
  ['due', 'Giờ hẹn', false, 'mai 9h'],
  ['assignee', 'Trưởng nhóm (tên hoặc mã NV)', false, 'Đạt'],
  ['team', 'Người hỗ trợ', false, 'Tuấn, NV0012'],
  ['quote', 'Báo giá', false, '1.5tr'],
  ['note', 'Ghi chú', false, 'mang thêm dây mạng'],
];

export const TEMPLATE = [
  'Nhắn /taojob rồi xuống dòng ghi lần lượt (không cần tiêu đề), dòng nào bỏ trống thì ghi dấu -:',
  ...FIELD_ORDER.map(([, label, req], i) => `${i + 1}. ${label}${req ? ' *' : ''}`),
  '(* bắt buộc; có thể dừng sau dòng 3)',
  '',
  'Ví dụ:',
  '/taojob',
  ...FIELD_ORDER.map(([, , , ex]) => ex),
  '',
  'Hoặc chỉ nhắn /taojob trống, bot sẽ hỏi từng thông tin.',
].join('\n');

const LABELS = {
  name: ['ten', 'ten job', 'ten cong viec', 'cong viec', 'job', 'viec'],
  customer: ['khach', 'khach hang', 'kh', 'sdt', 'so dien thoai', 'dt'],
  address: ['dia chi', 'dc', 'd/c', 'dia diem', 'dia chi thi cong'],
  type: ['loai', 'loai viec'],
  priority: ['uu tien', 'muc do'],
  due: ['hen', 'gio hen', 'ngay hen', 'thoi gian', 'han'],
  assignee: ['giao', 'giao cho', 'truong nhom', 'phu trach', 'ky thuat', 'ktv'],
  team: ['ho tro', 'thanh vien', 'nhom'],
  quote: ['bao gia', 'gia', 'chi phi'],
  note: ['ghi chu', 'mo ta', 'noi dung', 'note'],
};
const LABEL_OF = new Map(Object.entries(LABELS).flatMap(([k, arr]) => arr.map((a) => [a, k])));

// Tách "Nhãn: giá trị" theo từng dòng.
const isSkip = (v) => /^[-–—.]$|^(bo qua|khong|ko|k|trong)$/.test(fold(v));

export function splitFields(text, { positional = false } = {}) {
  const lines = String(text || '').split(/\r?\n/).map((x) => x.trim());
  if (lines.length && /^\/?\s*t[aạ]o\s*job/i.test(lines[0])) lines[0] = lines[0].replace(/^\/?\s*t[aạ]o\s*job/i, '').trim();
  const body = lines.filter((x, i) => x || i > 0).filter(Boolean);
  const labeled = body.some((line) => {
    const m = line.replace(/^[-•*+]\s*/, '').match(/^([^:：]{1,25})[:：]/);
    return m && LABEL_OF.has(fold(m[1]).replace(/\s+/g, ' '));
  });
  if (positional || !labeled) {
    // Theo thứ tự FIELD_ORDER, dòng thừa đưa vào ghi chú
    const out = {};
    body.forEach((v, i) => {
      if (i < FIELD_ORDER.length - 1) { if (!isSkip(v)) out[FIELD_ORDER[i][0]] = v; }
      else if (!isSkip(v)) out.note = out.note ? `${out.note}\n${v}` : v;
    });
    return out;
  }
  return splitLabeled(text);
}

function splitLabeled(text) {
  const out = {};
  const loose = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim().replace(/^[-•*+]\s*/, '');
    if (!line || /^\/taojob\b/i.test(line)) {
      const rest = line.replace(/^\/taojob\b/i, '').trim();
      if (rest) loose.push(rest);
      continue;
    }
    const m = line.match(/^([^:：]{1,25})[:：]\s*(.*)$/);
    const key = m && LABEL_OF.get(fold(m[1]).replace(/\s+/g, ' '));
    if (key) out[key] = out[key] ? `${out[key]}\n${m[2]}` : m[2];
    else loose.push(line);
  }
  if (!out.name && loose.length) out.name = loose.shift();
  if (loose.length) out.note = [out.note, ...loose].filter(Boolean).join('\n');
  return out;
}

const pad = (n) => String(n).padStart(2, '0');

// Hiểu giờ hẹn kiểu Việt: "10/12 9h", "10/12/2026 14:30", "mai 9h", "hôm nay 15h30", "9h".
export function parseDue(s, now = new Date()) {
  const t = fold(s);
  if (!t) return '';
  const today = todayVN(now);
  let [y, mo, d] = today.split('-').map(Number);
  const time = t.match(/(\d{1,2})\s*(?:h|g|:|gio)\s*(\d{2})?/);
  const date = t.match(/(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{2,4}))?/);
  if (date) {
    d = Number(date[1]); mo = Number(date[2]);
    if (date[3]) y = Number(date[3].length === 2 ? '20' + date[3] : date[3]);
    else if (`${y}-${pad(mo)}-${pad(d)}` < today) y += 1;
  } else if (/\b(ngay )?mai\b/.test(t) || /\bngay mai\b/.test(t)) {
    const dt = new Date(Date.UTC(y, mo - 1, d + 1)); y = dt.getUTCFullYear(); mo = dt.getUTCMonth() + 1; d = dt.getUTCDate();
  } else if (/\bngay kia\b|\bmot\b/.test(t)) {
    const dt = new Date(Date.UTC(y, mo - 1, d + 2)); y = dt.getUTCFullYear(); mo = dt.getUTCMonth() + 1; d = dt.getUTCDate();
  } else if (!time) return null;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  let hh = 8, mm = 0;
  if (time) {
    hh = Number(time[1]); mm = Number(time[2] || 0);
    if (/chieu|toi/.test(t) && hh < 12) hh += 12;
    if (hh > 23 || mm > 59) return null;
  }
  return `${y}-${pad(mo)}-${pad(d)}T${pad(hh)}:${pad(mm)}`;
}

export function parseMoney(s) {
  const t = fold(s).replace(/\s/g, '');
  if (!t) return null;
  const m = t.match(/^(\d+(?:[.,]\d+)*)(tr|trieu|k|nghin|ngan|d|vnd)?$/);
  if (!m) return NaN;
  const unit = m[2] || '';
  if (unit === 'tr' || unit === 'trieu') return Math.round(Number(m[1].replace(',', '.')) * 1e6);
  const n = Number(m[1].replace(/[.,]/g, ''));
  return unit === 'k' || unit === 'nghin' || unit === 'ngan' ? n * 1000 : n;
}

function findEmployees(state, q) {
  const f = fold(q);
  const emps = (state.employees || []).filter((e) => /^NV\d+$/.test(e.id) && e.status === ACTIVE);
  const code = q.match(/NV\d+/i)?.[0]?.toUpperCase();
  if (code) return emps.filter((e) => e.id === code);
  const byLogin = emps.filter((e) => fold(String(e.email || '').split('@')[0]) === f);
  if (byLogin.length) return byLogin;
  const exact = emps.filter((e) => fold(e.name) === f);
  if (exact.length) return exact;
  return emps.filter((e) => fold(e.name).split(/\s+/).includes(f) || fold(e.name).endsWith(' ' + f) || fold(e.name).includes(f));
}

function pickOne(state, q, label, err, field) {
  const list = findEmployees(state, q);
  if (list.length === 1) return list[0];
  if (!list.length) err(field, `Không tìm thấy nhân viên "${q}" (${label}).`);
  else err(field, `"${q}" khớp nhiều người (${label}): ${list.slice(0, 6).map((e) => `${e.id} ${e.name}`).join(', ')}. Hãy ghi mã NV.`);
  return null;
}

/**
 * Đọc tin nhắn → bản nháp job. Trả về { draft, errors }.
 * draft.customer: { id } (khách có sẵn) hoặc { create: {name, phone, address} } (khách mới).
 */
export function parseJob(text, state, me, now = new Date(), { positional = false } = {}) {
  const f = splitFields(text, { positional });
  const errors = [];
  const fieldErrors = {};
  const err = (field, msg) => { errors.push(msg); if (!fieldErrors[field]) fieldErrors[field] = msg; };
  const draft = { name: (f.name || '').trim(), address: (f.address || '').trim() };
  if (!draft.name) err('name', 'Thiếu Tên công việc.');

  // Khách hàng: tìm theo SĐT, không có thì tạo mới
  const custText = (f.customer || '').trim();
  const phone = (custText.match(/(?:\+?84|0)[\d .\-]{8,13}\d/) || [])[0]?.replace(/\D/g, '').replace(/^84/, '0') || '';
  const custName = custText.replace(/(?:\+?84|0)[\d .\-]{8,13}\d/, '').replace(/^[\s,\-–:]+|[\s,\-–]+$/g, '').trim();
  if (!custText) err('customer', 'Thiếu Khách hàng (SĐT và tên).');
  else if (phone) {
    const found = (state.customers || []).filter((c) => String(c.phone || '').replace(/\D/g, '') === phone);
    if (found.length) draft.customer = { id: found[0].id, label: `${found[0].id} ${found[0].name || ''} · ${found[0].phone}` };
    else draft.customer = { create: { name: custName || `Khách ${phone}`, phone, address: draft.address }, label: `KHÁCH MỚI: ${custName || '(chưa có tên)'} · ${phone}` };
  } else {
    const found = (state.customers || []).filter((c) => fold(c.name) === fold(custName));
    if (found.length === 1) draft.customer = { id: found[0].id, label: `${found[0].id} ${found[0].name} · ${found[0].phone || ''}` };
    else err('customer', found.length > 1
      ? `Có ${found.length} khách tên "${custName}". Hãy ghi kèm SĐT.`
      : `Không tìm thấy khách "${custName}". Hãy ghi SĐT để tạo khách mới.`);
  }
  if (!draft.address && draft.customer?.id) {
    const c = (state.customers || []).find((x) => x.id === draft.customer.id);
    if (c?.address) draft.address = c.address;
  }
  if (!draft.address) err('address', 'Thiếu Địa chỉ thi công.');

  draft.type = JOB_TYPES[0];
  if (f.type) {
    const t = JOB_TYPES.find((x) => fold(x).includes(fold(f.type)) || fold(f.type).includes(fold(x)));
    if (t) draft.type = t; else err('type', `Loại việc "${f.type}" không hợp lệ. Chọn: ${JOB_TYPES.join(', ')}.`);
  }
  draft.priority = 'Trung bình';
  if (f.priority) {
    const p = PRIORITIES.find((x) => fold(x) === fold(f.priority) || fold(f.priority).includes(fold(x)));
    if (p) draft.priority = p; else err('priority', `Ưu tiên "${f.priority}" không hợp lệ. Chọn: ${PRIORITIES.join(', ')}.`);
  }
  draft.due = '';
  if (f.due) {
    const d = parseDue(f.due, now);
    if (d) draft.due = d; else err('due', `Không hiểu giờ hẹn "${f.due}". Ví dụ: 10/12 9h, mai 14h30.`);
  }
  draft.assignee = '';
  if (f.assignee) {
    const e = pickOne(state, f.assignee.trim(), 'trưởng nhóm', err, 'assignee');
    if (e) { draft.assignee = e.id; draft.assigneeName = e.name; }
  }
  draft.team = [];
  if (f.team) {
    for (const q of f.team.split(/[,;\n]| và /).map((x) => x.trim()).filter(Boolean)) {
      const e = pickOne(state, q, 'hỗ trợ', err, 'team');
      if (e && e.id !== draft.assignee && !draft.team.includes(e.id)) draft.team.push(e.id);
    }
  }
  draft.quote = 0; draft.quotePending = true;
  if (f.quote) {
    const n = parseMoney(f.quote);
    if (Number.isFinite(n) && n >= 0) { draft.quote = n; draft.quotePending = false; }
    else err('quote', `Không hiểu báo giá "${f.quote}". Ví dụ: 1.500.000 hoặc 1.5tr.`);
  }
  const managerRoles = new Set(['Quản lý', 'Tổng quản', 'Chủ tiệm']);
  draft.jobManager = managerRoles.has(me.role) ? me.id : '';
  draft.note = [(f.note || '').trim(), `(Tạo qua Zalo Bot bởi ${me.name})`].filter(Boolean).join('\n');
  draft.branch = state.branches?.[0]?.id || '';
  return { draft, errors, fieldErrors, fields: f };
}

export function previewJob(draft, state) {
  const name = (id) => (state.employees || []).find((e) => e.id === id)?.name || id;
  const money = (n) => Number(n).toLocaleString('vi-VN') + 'đ';
  const due = draft.due ? `${draft.due.slice(11, 16)} ${draft.due.slice(8, 10)}/${draft.due.slice(5, 7)}/${draft.due.slice(0, 4)}` : '(chưa hẹn)';
  return [
    '📝 Xác nhận tạo job:',
    `Tên: ${draft.name}`,
    `Khách: ${draft.customer?.label || ''}`,
    `Địa chỉ: ${draft.address}`,
    `Loại: ${draft.type} · Ưu tiên: ${draft.priority}`,
    `Hẹn: ${due}`,
    `Trưởng nhóm: ${draft.assignee ? name(draft.assignee) : '(chưa giao)'}`,
    draft.team.length ? `Hỗ trợ: ${draft.team.map(name).join(', ')}` : '',
    `Báo giá: ${draft.quotePending ? 'Chưa báo giá' : money(draft.quote)}`,
    `Ghi chú: ${draft.note}`,
    '',
    'Nhắn OK để tạo, HỦY để bỏ, hoặc gửi lại /taojob với thông tin đã sửa.',
  ].filter((x) => x !== '').join('\n').replace('\n\nNhắn', '\nNhắn');
}

// Gửi lên LTHNShop. Trả về mã job mới.
export async function createJob(lthn, draft) {
  let customer = draft.customer.id;
  if (!customer) {
    const c = await lthn.action('record', { collection: 'customers', ...draft.customer.create, quickCustomer: true });
    customer = c.id;
    if (!customer) throw new Error('Không tạo được khách hàng mới');
  }
  const payload = {
    collection: 'jobs',
    name: draft.name, customer, address: draft.address,
    type: draft.type, priority: draft.priority, due: draft.due,
    assignee: draft.assignee, team: draft.team,
    quote: draft.quotePending ? '' : draft.quote, quotePending: draft.quotePending,
    jobManager: draft.jobManager, note: draft.note, jobGroupId: '', zaloImages: '',
  };
  if (draft.branch) payload.branch = draft.branch;
  const r = await lthn.action('record', payload);
  if (!r.id) throw new Error('LTHNShop không trả về mã job');
  return { id: r.id, customer };
}
