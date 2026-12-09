// Cập nhật tình hình phiếu (giống nút "Cập nhật tình hình" trên web):
// POST /api/action {action:'service-progress', data:{collection, id, note}}
import { fold } from './commands.js';

const CLOSED = new Set(['Hoàn tất', 'Đã hủy', 'Đã trả máy', 'Khách từ chối']);
const MANAGER_ROLES = new Set(['Quản lý', 'Tổng quản', 'Chủ tiệm']);

export function findRecord(state, code) {
  const id = String(code || '').toUpperCase();
  for (const collection of ['repairs', 'jobs']) {
    const r = (state[collection] || []).find((x) => String(x.id).toUpperCase() === id);
    if (r) return { collection, record: r };
  }
  return null;
}

// Kiểm tra mã phiếu và quyền. Trả về { collection, record } hoặc { error }.
export function checkTarget(state, me, code) {
  if (!code) return { error: 'Nhập mã phiếu, ví dụ: capnhat SC0030 Đã thay xong màn hình' };
  const hit = findRecord(state, code);
  if (!hit) return { error: `Không tìm thấy phiếu ${code.toUpperCase()}.` };
  const r = hit.record;
  if (CLOSED.has(r.status)) return { error: `${r.id} đã ở trạng thái "${r.status}", không cập nhật được nữa.` };
  const mine = r.assignee === me.id || r.jobManager === me.id || (r.team || []).includes(me.id);
  if (!mine && !MANAGER_ROLES.has(me.role)) return { error: `Bạn không phụ trách ${r.id} nên không cập nhật được.` };
  return hit;
}

export function brief(state, r) {
  const c = (state.customers || []).find((x) => x.id === r.customer);
  const lines = [`${r.id} · ${r.status || ''}`];
  const work = r.device
    ? [r.device, r.issue].filter(Boolean).join(' — ')
    : [r.name, r.type].filter(Boolean).join(' · ');
  if (work) lines.push(`🔧 ${work}`);
  if (c || r.customer) {
    const cust = c ? [c.name, c.phone].filter(Boolean).join(' · ') : r.customer;
    lines.push(`👤 ${cust}`);
  }
  const addr = r.address || c?.address;
  if (addr && !r.device) lines.push(`📍 ${addr}`);
  return lines.join('\n');
}

export function noteFor(me, text) {
  return `${me.name} (Zalo): ${String(text).trim()}`.slice(0, 2000);
}

export async function saveProgress(lthn, collection, id, note) {
  return lthn.action('service-progress', { collection, id, note });
}

// "capnhat SC0030 nội dung" / "cập nhật SC0030 nội dung" → { code, text }
export function parseUpdate(text) {
  const words = String(text).trim().replace(/^\//, '').split(/(\s+)/); // giữ khoảng trắng để ghép lại nội dung
  const w = words.filter((x, i) => i % 2 === 0);
  let n = 0;
  if (['capnhat', 'cn', 'update'].includes(fold(w[0]))) n = 1;
  else if (fold(w[0]) === 'cap' && fold(w[1]) === 'nhat') n = 2;
  else return null;
  let code = '';
  const tok = (w[n] || '').replace(/[:,.;]+$/, '');
  if (/^[A-Za-z]{2}\d{3,}$/.test(tok)) { code = tok.toUpperCase(); n++; }
  const rest = words.slice(n * 2).join('').replace(/^[\s:,-]+/, '').trim();
  return { code, text: rest };
}
export const isUpdateCmd = (text) => parseUpdate(text) !== null;
