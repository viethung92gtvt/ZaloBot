// Lịch làm việc / trực tối. Logic tính ca giống hệt hr.js của LTHNShop (hrPlan, hrDutyAt...).
import { fold, todayVN } from './commands.js';

const SHIFT_NAMES = {
  rest: 'Nghỉ', full: 'Cả ngày', morning: 'Sáng', afternoon: 'Chiều', evening: 'Tối',
  'full-evening': 'Cả ngày + Tối', 'morning-evening': 'Sáng + Tối', 'afternoon-evening': 'Chiều + Tối',
};
const DUTY_EFFECTIVE = '2026-11-21';
const SUNDAY_SHIFTS = ['rest', 'morning', 'afternoon', 'full'];
const WEEKDAYS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

const minute = (v) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
const addDays = (date, n) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
export const monday = (date) => addDays(date, -((new Date(date).getUTCDay() + 6) % 7));

function defaultRule(settings = {}) {
  const safe = (v, fb) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : fb);
  const start = safe(settings.shiftStart, '08:00'), end = safe(settings.shiftEnd, '17:00');
  const ok = minute(start) < 720 && minute(end) > 810 && minute(end) <= 1080;
  return { start: ok ? start : '08:00', end: ok ? end : '17:30', lunchStart: '12:00', lunchEnd: '13:30',
    afternoon: '13:30', eveningStart: '18:00', eveningEnd: '22:00', sundayStart: '08:30' };
}
const ruleAt = (state, date) => (state.hrRules || []).find((r) => r.effective <= date);
function employmentType(e) {
  const raw = e?.employmentType || e?.profile?.employmentType || '';
  return /part[\s-]*time|ban[\s-]*thoi[\s-]*gian/.test(fold(raw)) ? 'parttime' : 'fulltime';
}
function dutyAt(state, person, date, entry) {
  const stored = state.hrDuties?.[person]?.[date];
  const prior = entry ?? (state.hrSchedules || []).find((s) => s.person === person && s.week === monday(date) && s.status === 'Đã duyệt');
  const day = new Date(date).getUTCDay();
  const shift = prior?.shifts[(day + 6) % 7] || 'rest';
  const base = shift.split('-')[0];
  return { evening: stored?.evening ?? shift.endsWith('evening'),
    sunday: day === 0 ? (stored?.sunday ?? (SUNDAY_SHIFTS.includes(base) ? base : 'rest')) : 'rest' };
}

export function plan(state, person, date) {
  const week = monday(date);
  const entry = (state.hrSchedules || []).find((s) => s.person === person && s.week === week && s.status === 'Đã duyệt');
  const shift = entry?.shifts[(new Date(date).getUTCDay() + 6) % 7];
  const newPolicy = date >= DUTY_EFFECTIVE;
  const rule = ruleAt(state, date) || (entry || newPolicy ? entry?.fallbackRule || defaultRule(state.settings) : null);
  if (!rule) return null;
  const { evening: dutyEvening, sunday: dutySunday } = newPolicy ? dutyAt(state, person, date, entry) : {};
  const sunday = new Date(date).getUTCDay() === 0;
  const employee = (state.employees || []).find((e) => e.id === person);
  const regularShift = sunday ? dutySunday : employmentType(employee) === 'fulltime' ? 'full' : (shift?.split('-')[0] || 'rest');
  const dayShift = newPolicy
    ? (dutyEvening ? (regularShift === 'rest' || regularShift === 'evening' ? 'evening' : regularShift + '-evening')
      : (regularShift === 'evening' ? 'rest' : regularShift))
    : (shift || 'full');
  const base = dayShift.split('-')[0];
  const morning = [sunday ? rule.sundayStart : rule.start, rule.lunchStart];
  const afternoon = [rule.afternoon, rule.end];
  const regular = base === 'full' ? [morning, afternoon] : base === 'morning' ? [morning] : base === 'afternoon' ? [afternoon] : [];
  const evening = dayShift.endsWith('evening') ? [rule.eveningStart, rule.eveningEnd] : null;
  return { dayShift, base, regular, evening, rule };
}

const onLeave = (state, person, date) => (state.requests || []).find((r) =>
  r.type === 'Nghỉ phép' && r.status === 'Đã duyệt' && r.person === person && r.date <= date && date <= (r.endDate || r.date));

// "lich lam sang nay", "truc toi hom nay", "lich lam mai", "lich lam 12/12"
export function parseScheduleCmd(text, now = new Date()) {
  const t = fold(text).replace(/^\//, '').replace(/[?.!]+$/, '').trim();
  const m = t.match(/^(lich lam(?: viec)?|lichlam|lich|truc toi|tructoi|truc|ca lam|ai lam|ai truc)\b\s*(.*)$/);
  if (!m) return null;
  let rest = ` ${m[2]} `;
  let part = /truc/.test(m[1]) ? 'evening' : 'all';
  if (/ (sang|buoi sang)/.test(rest)) part = 'morning';
  else if (/ (chieu|buoi chieu)/.test(rest)) part = 'afternoon';
  else if (/ (toi|buoi toi|dem)/.test(rest)) part = 'evening';
  const today = todayVN(now);
  let date = today;
  const d = rest.match(/(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{2,4}))?/);
  if (d) {
    let y = Number(today.slice(0, 4));
    if (d[3]) y = Number(d[3].length === 2 ? '20' + d[3] : d[3]);
    date = `${y}-${String(d[2]).padStart(2, '0')}-${String(d[1]).padStart(2, '0')}`;
    if (!Number.isFinite(Date.parse(date))) return { error: 'Ngày không hợp lệ. Ví dụ: lich lam 12/12' };
  } else if (/ (ngay )?mai /.test(rest)) date = addDays(today, 1);
  else if (/ (hom qua) /.test(rest)) date = addDays(today, -1);
  return { part, date };
}

export function scheduleReport(state, { part, date }, today) {
  const people = (state.employees || []).filter((e) => /^NV\d+$/.test(e.id) && e.status === 'Đang hoạt động' && e.role !== 'Chủ tiệm');
  const rows = people.map((e) => ({ e, p: plan(state, e.id, date), leave: onLeave(state, e.id, date) })).filter((r) => r.p);
  const dow = WEEKDAYS[new Date(date).getUTCDay()];
  const dd = `${date.slice(8, 10)}/${date.slice(5, 7)}`;
  const when = date === today ? `hôm nay (${dow} ${dd})` : `${dow} ${dd}`;
  const time = (r) => (r ? `${r[0]}–${r[1]}` : '');
  const name = (r) => `• ${r.e.name}${r.e.role ? ' (' + r.e.role + ')' : ''}${r.leave ? ` ⚠️ có đơn ${r.leave.leaveType || 'nghỉ phép'}` : ''}`;
  const has = {
    morning: (r) => r.p.base === 'full' || r.p.base === 'morning',
    afternoon: (r) => r.p.base === 'full' || r.p.base === 'afternoon',
    evening: (r) => !!r.p.evening,
  };
  const anyRule = rows[0]?.p.rule || defaultRule(state.settings);
  const sunday = new Date(date).getUTCDay() === 0;
  const morningT = time([sunday ? anyRule.sundayStart : anyRule.start, anyRule.lunchStart]);
  const section = (title, list) => [`${title} (${list.length}):`, ...(list.length ? list.map(name) : ['  (không có ai)'])];

  if (part === 'evening') return [`🌙 Trực tối ${when}, ${time([anyRule.eveningStart, anyRule.eveningEnd])}:`, ...section('Người trực', rows.filter(has.evening)).slice(1)].join('\n');
  if (part === 'morning') return [`☀️ Lịch làm sáng ${when}, ${morningT}:`, ...section('Đi làm', rows.filter(has.morning)).slice(1)].join('\n');
  if (part === 'afternoon') return [`🌤 Lịch làm chiều ${when}, ${time([anyRule.afternoon, anyRule.end])}:`, ...section('Đi làm', rows.filter(has.afternoon)).slice(1)].join('\n');

  const out = [`📅 Lịch làm ${when}`];
  out.push('', ...section(`☀️ Cả ngày`, rows.filter((r) => r.p.base === 'full')));
  out.push('', ...section(`🌅 Chỉ sáng ${morningT}`, rows.filter((r) => r.p.base === 'morning')));
  out.push('', ...section(`🌤 Chỉ chiều ${time([anyRule.afternoon, anyRule.end])}`, rows.filter((r) => r.p.base === 'afternoon')));
  out.push('', ...section(`🌙 Trực tối ${time([anyRule.eveningStart, anyRule.eveningEnd])}`, rows.filter(has.evening)));
  const off = rows.filter((r) => r.p.dayShift === 'rest');
  if (off.length) out.push('', `😴 Nghỉ: ${off.map((r) => r.e.name).join(', ')}`);
  out.push('', 'Xem riêng: lich lam sang nay · lich lam chieu nay · truc toi hom nay · lich lam mai');
  return out.join('\n');
}
