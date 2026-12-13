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

export const REPAIR_TYPES = ['Sửa tính phí', 'Kiểm tra'];
export const ONLINE_TYPES = ['Cài Windows Online', 'Cài phần mềm Online', 'Hỗ trợ từ xa', 'Khác'];

export const REPAIR_FIELDS = [
  ['device', 'Thiết bị / model', true, 'Dell Latitude 5300'],
  ['customer', 'Khách hàng (SĐT và tên)', true, '0912345678 Anh Nam'],
  ['issue', 'Lỗi khách báo', true, 'Không lên nguồn'],
  ['type', 'Loại phiếu (Sửa tính phí / Kiểm tra)', false, 'Sửa tính phí'],
  ['assignee', 'Kỹ thuật viên (tên hoặc mã NV)', false, 'Đạt'],
  ['due', 'Hẹn trả', false, 'mai 17h'],
  ['condition', 'Ngoại quan', false, 'Xước nhẹ nắp'],
  ['accessories', 'Phụ kiện nhận kèm', false, 'Sạc, túi'],
  ['serial', 'Serial', false, 'ABC123'],
  ['note', 'Ghi chú', false, 'Khách cần gấp'],
];

export const ONLINE_FIELDS = [
  ['name', 'Tên công việc', true, 'Cài Office 2021'],
  ['customer', 'Khách hàng (SĐT và tên)', true, '0912345678 Anh Nam'],
  ['remoteChannel', 'Kênh hỗ trợ (Zalo, UltraViewer, AnyDesk…)', false, 'UltraViewer'],
  ['type', `Loại việc (${ONLINE_TYPES.join(' / ')})`, false, 'Cài phần mềm Online'],
  ['priority', 'Ưu tiên (Thấp / Trung bình / Cao)', false, 'Trung bình'],
  ['due', 'Giờ hẹn', false, 'hôm nay 15h'],
  ['assignee', 'Nhân viên phụ trách (tên hoặc mã NV)', false, 'Đạt'],
  ['team', 'Người hỗ trợ', false, '-'],
  ['quote', 'Báo giá', false, '300k'],
  ['note', 'Ghi chú', false, 'Khách dùng Win 10'],
];

export const KINDS = {
  tc: { title: 'job thi công', cmd: '/taojob', fields: FIELD_ORDER },
  sc: { title: 'phiếu sửa chữa', cmd: '/taojob suachua', fields: REPAIR_FIELDS },
  ol: { title: 'việc online', cmd: '/taojob online', fields: ONLINE_FIELDS },
};

// "suachua" → sc, "online" → ol, "" → tc, từ khác → null
export function kindOf(word) {
  const w = fold(word).replace(/\s+/g, '');
  if (!w) return 'tc';
  if (/^(suachua|sc|phieusua|nhanmay)$/.test(w)) return 'sc';
  if (/^(online|ol|onl|tuxa)$/.test(w)) return 'ol';
  if (/^(thicong|tc)$/.test(w)) return 'tc';
  return null;
}

// Tách lệnh: "/taojob suachua\n..." → { kind:'sc', body:'...' }. Không phải lệnh tạo job → null.
const CMD_RE = /^\/?\s*t[aạ]o\s*job/i;
// Cách gõ tự nhiên cho cả dòng đầu: "tạo phiếu sửa chữa", "nhận máy", "tạo việc online", "tạo việc thi công"
const NATURAL_CMD = [
  [/^(tao (phieu )?(sua chua|sua may|phieu sua|phieu sc)|tao sc|nhan may( sua)?|nhan may moi)$/, 'sc'],
  [/^(tao (viec|job|phieu) online|tao ol)$/, 'ol'],
  [/^(tao (viec|job|cong viec)( thi cong)?|tao thi cong|tao tc)$/, 'tc'],
];
export function splitCmd(text) {
  const t = String(text || '').trim();
  const nl0 = t.indexOf('\n');
  const head = fold(nl0 < 0 ? t : t.slice(0, nl0)).replace(/^\//, '').replace(/[.!:]+$/, '').replace(/\s+/g, ' ');
  for (const [re, kind] of NATURAL_CMD) if (re.test(head)) return { kind, body: nl0 < 0 ? '' : t.slice(nl0 + 1).trim() };
  if (!CMD_RE.test(t)) return null;
  const rest = t.replace(CMD_RE, '');
  const nl = rest.indexOf('\n');
  const first = (nl < 0 ? rest : rest.slice(0, nl)).trim();
  const after = nl < 0 ? '' : rest.slice(nl + 1);
  const k = kindOf(first);
  if (k && first) return { kind: k, body: after.trim() };
  return { kind: 'tc', body: rest.trim() };
}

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
  'Phiếu sửa chữa: /taojob suachua · Việc online: /taojob online',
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
  device: ['thiet bi', 'may', 'model'],
  issue: ['loi', 'loi khach bao', 'benh'],
  serial: ['serial', 'sn', 's/n'],
  condition: ['ngoai quan', 'tinh trang'],
  accessories: ['phu kien'],
  remoteChannel: ['kenh', 'kenh ho tro', 'cong cu'],
};
const LABEL_OF = new Map(Object.entries(LABELS).flatMap(([k, arr]) => arr.map((a) => [a, k])));

// Tách "Nhãn: giá trị" theo từng dòng.
const isSkip = (v) => /^[-–—.]$|^(bo qua|khong|ko|k|trong)$/.test(fold(v));

export function splitFields(text, { positional = false, kind = 'tc' } = {}) {
  const order = KINDS[kind].fields;
  const cmd = splitCmd(text);
  const lines = (cmd ? cmd.body : String(text || '')).split(/\r?\n/).map((x) => x.trim());
  const body = lines.filter(Boolean);
  const labeled = body.some((line) => {
    const m = line.replace(/^[-•*+]\s*/, '').match(/^([^:：]{1,25})[:：]/);
    return m && LABEL_OF.has(fold(m[1]).replace(/\s+/g, ' '));
  });
  if (positional || !labeled) {
    // Theo thứ tự FIELD_ORDER, dòng thừa đưa vào ghi chú
    const out = {};
    body.forEach((v, i) => {
      if (i < order.length - 1) { if (!isSkip(v)) out[order[i][0]] = v; }
      else if (!isSkip(v)) out.note = out.note ? `${out.note}\n${v}` : v;
    });
    return out;
  }
  return splitLabeled(cmd ? cmd.body : text, order[0][0]);
}

function splitLabeled(text, first = 'name') {
  const out = {};
  const loose = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim().replace(/^[-•*+]\s*/, '');
    if (!line) continue;
    const m = line.match(/^([^:：]{1,25})[:：]\s*(.*)$/);
    const key = m && LABEL_OF.get(fold(m[1]).replace(/\s+/g, ' '));
    if (key) out[key] = out[key] ? `${out[key]}\n${m[2]}` : m[2];
    else loose.push(line);
  }
  if (!out[first] && loose.length) out[first] = loose.shift();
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

const money = (n) => Number(n).toLocaleString('vi-VN') + 'đ';
const fmtDue = (d) => (d ? `${d.slice(11, 16)} ${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '(chưa hẹn)');

function pickFrom(list, value, label, err, field) {
  const v = fold(value);
  const hit = list.find((x) => fold(x) === v) || list.find((x) => fold(x).includes(v) || v.includes(fold(x)));
  if (!hit) err(field, `${label} "${value}" không hợp lệ. Chọn: ${list.join(', ')}.`);
  return hit;
}

// Khách hàng: tìm theo SĐT (không có thì tạo mới) hoặc theo đúng tên.
function parseCustomer(custText, state, address, err) {
  const PHONE = /(?:\+?84|0)[\d .\-]{8,13}\d/;
  const phone = (custText.match(PHONE) || [])[0]?.replace(/\D/g, '').replace(/^84/, '0') || '';
  const name = custText.replace(PHONE, '').replace(/^[\s,\-–:]+|[\s,\-–]+$/g, '').trim();
  if (!custText) { err('customer', 'Thiếu Khách hàng (SĐT và tên).'); return undefined; }
  if (phone) {
    const found = (state.customers || []).filter((c) => String(c.phone || '').replace(/\D/g, '') === phone);
    if (found.length) return { id: found[0].id, same: found.length };
    return { create: { name: name || `Khách ${phone}`, phone, address } };
  }
  const found = (state.customers || []).filter((c) => fold(c.name) === fold(name));
  if (found.length === 1) return { id: found[0].id, same: 1 };
  err('customer', found.length > 1
    ? `Có ${found.length} khách tên "${name}". Hãy ghi kèm SĐT.`
    : `Không tìm thấy khách "${name}". Hãy ghi SĐT để tạo khách mới.`);
  return undefined;
}

// Thông tin khách để người tạo xác nhận đúng khách.
export function customerInfo(cust, state) {
  if (!cust) return '';
  if (cust.create) {
    return `🆕 Khách mới: ${cust.create.name} · ${cust.create.phone}\n(Chưa có trong LTHNShop, bot sẽ tạo khách mới.)`;
  }
  const c = (state.customers || []).find((x) => x.id === cust.id) || { id: cust.id };
  const lines = [`👤 ${c.id} ${c.name || ''}${c.phone ? ' · ' + c.phone : ''}`];
  if (c.address) lines.push(`📍 ${c.address}`);
  const past = [...(state.repairs || []), ...(state.jobs || [])]
    .filter((x) => x.customer === c.id)
    .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  if (past.length) {
    const x = past[0];
    const d = String(x.at || '');
    lines.push(`🗂 ${past.length} phiếu trước, gần nhất ${x.id} ${x.device || x.name || ''}${d ? ` (${d.slice(8, 10)}/${d.slice(5, 7)})` : ''}`);
  } else lines.push('🗂 Chưa có phiếu nào trước đây');
  if (cust.same > 1) lines.push(`⚠️ Có ${cust.same} khách cùng SĐT này, bot chọn khách đầu tiên.`);
  return lines.join('\n');
}

/**
 * Đọc tin nhắn → bản nháp. kind: 'tc' thi công, 'sc' phiếu sửa chữa, 'ol' việc online.
 * draft.customer: { id } (khách có sẵn) hoặc { create: {name, phone, address} } (khách mới).
 */
export function parseJob(text, state, me, now = new Date(), { positional = false, kind = 'tc' } = {}) {
  const f = splitFields(text, { positional, kind });
  const errors = [];
  const fieldErrors = {};
  const err = (field, msg) => { errors.push(msg); if (!fieldErrors[field]) fieldErrors[field] = msg; };
  const get = (k) => (f[k] || '').trim();
  const draft = { kind };

  if (kind === 'sc') {
    draft.device = get('device');
    if (!draft.device) err('device', 'Thiếu Thiết bị / model.');
  } else {
    draft.name = get('name');
    if (!draft.name) err('name', 'Thiếu Tên công việc.');
  }
  if (kind === 'tc') draft.address = get('address');
  draft.customer = parseCustomer(get('customer'), state, draft.address || '', err);

  if (kind === 'tc') {
    if (!draft.address && draft.customer?.id) {
      const c = (state.customers || []).find((x) => x.id === draft.customer.id);
      if (c?.address) draft.address = c.address;
    }
    if (!draft.address) err('address', 'Thiếu Địa chỉ thi công.');
  }

  if (kind === 'sc') {
    draft.issue = get('issue');
    if (!draft.issue) err('issue', 'Thiếu Lỗi khách báo.');
    draft.type = REPAIR_TYPES[0];
    if (f.type) {
      if (/bao hanh/.test(fold(f.type))) err('type', 'Phiếu bảo hành cần chọn hồ sơ bảo hành, hãy tạo trên web. Ở đây chọn: Sửa tính phí hoặc Kiểm tra.');
      else draft.type = pickFrom(REPAIR_TYPES, f.type, 'Loại phiếu', err, 'type') || draft.type;
    }
    for (const k of ['serial', 'condition', 'accessories']) draft[k] = get(k);
  } else {
    const types = kind === 'ol' ? ONLINE_TYPES : JOB_TYPES;
    draft.type = kind === 'ol' ? 'Hỗ trợ từ xa' : JOB_TYPES[0];
    if (f.type) draft.type = pickFrom(types, f.type, 'Loại việc', err, 'type') || draft.type;
    draft.priority = 'Trung bình';
    if (f.priority) draft.priority = pickFrom(PRIORITIES, f.priority, 'Ưu tiên', err, 'priority') || draft.priority;
    if (kind === 'ol') draft.remoteChannel = get('remoteChannel');
  }

  draft.due = '';
  if (f.due) {
    const d = parseDue(f.due, now);
    if (d) draft.due = d; else err('due', `Không hiểu giờ hẹn "${f.due}". Ví dụ: 10/12 9h, mai 14h30.`);
  }
  draft.assignee = '';
  const roleLabel = kind === 'sc' ? 'kỹ thuật viên' : kind === 'ol' ? 'phụ trách' : 'trưởng nhóm';
  if (f.assignee) {
    const e = pickOne(state, f.assignee.trim(), roleLabel, err, 'assignee');
    if (e) { draft.assignee = e.id; draft.assigneeName = e.name; }
  }

  if (kind !== 'sc') {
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
  }
  draft.note = [get('note'), `(Tạo qua Zalo Bot bởi ${me.name})`].filter(Boolean).join('\n');
  draft.branch = state.branches?.[0]?.id || '';
  return { draft, errors, fieldErrors, fields: f };
}

export function previewJob(draft, state) {
  const name = (id) => (state.employees || []).find((e) => e.id === id)?.name || id;
  const kind = draft.kind || 'tc';
  const L = [`📝 Xác nhận tạo ${KINDS[kind].title}:`];
  if (kind === 'sc') {
    L.push(`Thiết bị: ${draft.device}${draft.serial ? ' · SN ' + draft.serial : ''}`, `Lỗi khách báo: ${draft.issue}`);
  } else L.push(`Tên: ${draft.name}`);
  L.push(customerInfo(draft.customer, state));
  if (kind === 'tc') L.push(`Địa chỉ thi công: ${draft.address}`);
  if (kind === 'ol') L.push(`Kênh hỗ trợ: ${draft.remoteChannel || '(chưa ghi)'}`);
  if (kind === 'sc') {
    L.push(`Loại phiếu: ${draft.type}`, `Kỹ thuật viên: ${draft.assignee ? name(draft.assignee) : '(chưa giao)'}`, `Hẹn trả: ${fmtDue(draft.due)}`);
    if (draft.condition) L.push(`Ngoại quan: ${draft.condition}`);
    if (draft.accessories) L.push(`Phụ kiện: ${draft.accessories}`);
  } else {
    L.push(`Loại: ${draft.type} · Ưu tiên: ${draft.priority}`, `Hẹn: ${fmtDue(draft.due)}`,
      `${kind === 'ol' ? 'Phụ trách' : 'Trưởng nhóm'}: ${draft.assignee ? name(draft.assignee) : '(chưa giao)'}`);
    if (draft.team.length) L.push(`Hỗ trợ: ${draft.team.map(name).join(', ')}`);
    L.push(`Báo giá: ${draft.quotePending ? 'Chưa báo giá' : money(draft.quote)}`);
  }
  L.push(`Ghi chú: ${draft.note}`);
  L.push(`Nhắn OK để tạo, HỦY để bỏ, hoặc gửi lại ${KINDS[kind].cmd} với thông tin đã sửa.`);
  return L.filter(Boolean).join('\n');
}

// Gửi lên LTHNShop. Trả về mã phiếu mới.
export async function createJob(lthn, draft) {
  let customer = draft.customer.id;
  if (!customer) {
    const c = await lthn.action('record', { collection: 'customers', ...draft.customer.create, quickCustomer: true });
    customer = c.id;
    if (!customer) throw new Error('Không tạo được khách hàng mới');
  }
  const kind = draft.kind || 'tc';
  let payload;
  if (kind === 'sc') {
    payload = {
      collection: 'repairs', type: draft.type, customer,
      device: draft.device, serial: draft.serial, issue: draft.issue,
      assignee: draft.assignee, due: draft.due, pickup: '',
      condition: draft.condition, accessories: draft.accessories, note: draft.note,
    };
  } else {
    payload = {
      collection: 'jobs',
      name: draft.name, customer,
      type: draft.type, priority: draft.priority, due: draft.due,
      assignee: draft.assignee, team: draft.team,
      quote: draft.quotePending ? '' : draft.quote, quotePending: draft.quotePending,
      jobManager: draft.jobManager, note: draft.note,
    };
    if (kind === 'ol') Object.assign(payload, { workMode: 'online', remoteChannel: draft.remoteChannel || '' });
    else Object.assign(payload, { address: draft.address, jobGroupId: '', zaloImages: '' });
  }
  if (draft.branch) payload.branch = draft.branch;
  const r = await lthn.action('record', payload);
  if (!r.id) throw new Error('LTHNShop không trả về mã phiếu');
  return { id: r.id, customer };
}
