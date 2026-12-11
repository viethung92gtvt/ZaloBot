import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseScheduleCmd, scheduleReport, plan } from '../src/schedule.js';
import { handle } from '../src/commands.js';

const now = new Date('2026-12-11T06:00:00Z'); // Thứ 6, 13h VN
const state = {
  settings: {},
  hrRules: [{ effective: '2026-11-17', start: '08:00', end: '17:30', lunchStart: '12:00', lunchEnd: '13:30', afternoon: '13:30', eveningStart: '18:00', eveningEnd: '22:00', sundayStart: '08:30' }],
  employees: [
    { id: 'NV0002', name: 'Nguyễn Việt Hưng', role: 'Chủ tiệm', status: 'Đang hoạt động', employmentType: 'fulltime' },
    { id: 'NV0009', name: 'Trần Văn Bình', role: 'Kỹ thuật viên', status: 'Đang hoạt động', employmentType: 'fulltime' },
    { id: 'NV0017', name: 'Lê Thị Hoa', role: 'Bán hàng', status: 'Đang hoạt động', employmentType: 'parttime' },
    { id: 'NV0014', name: 'Phạm Minh', role: 'Kỹ thuật viên', status: 'Đang hoạt động', employmentType: 'parttime' },
  ],
  hrSchedules: [
    { person: 'NV0017', week: '2026-12-07', status: 'Đã duyệt', shifts: ['full', 'full', 'full', 'full', 'morning', 'afternoon', 'rest'] },
    { person: 'NV0014', week: '2026-12-07', status: 'Đã duyệt', shifts: ['full', 'full', 'full', 'full', 'rest', 'full', 'rest'] },
  ],
  hrDuties: { NV0009: { '2026-12-11': { evening: true } } },
  requests: [{ type: 'Nghỉ phép', status: 'Đã duyệt', person: 'NV0009', date: '2026-12-11', endDate: '2026-12-11', leaveType: 'Nghỉ việc riêng' }],
};

test('hiểu lệnh lịch làm / trực tối', () => {
  assert.deepEqual(parseScheduleCmd('trực tối hôm nay', now), { part: 'evening', date: '2026-12-11' });
  assert.deepEqual(parseScheduleCmd('Lịch làm sáng nay', now), { part: 'morning', date: '2026-12-11' });
  assert.deepEqual(parseScheduleCmd('lich lam chieu nay?', now), { part: 'afternoon', date: '2026-12-11' });
  assert.deepEqual(parseScheduleCmd('lịch làm hôm nay', now), { part: 'all', date: '2026-12-11' });
  assert.deepEqual(parseScheduleCmd('lịch làm mai', now), { part: 'all', date: '2026-12-12' });
  assert.deepEqual(parseScheduleCmd('trực tối 13/12', now), { part: 'evening', date: '2026-12-13' });
  assert.equal(parseScheduleCmd('tongquan', now), null);
});

test('tính ca giống LTHNShop', () => {
  assert.equal(plan(state, 'NV0009', '2026-12-11').dayShift, 'full-evening');
  assert.equal(plan(state, 'NV0017', '2026-12-11').dayShift, 'morning');
  assert.equal(plan(state, 'NV0014', '2026-12-11').dayShift, 'rest');
  assert.equal(plan(state, 'NV0017', '2026-12-12').dayShift, 'afternoon');
});

test('báo cáo lịch làm', () => {
  const ev = scheduleReport(state, { part: 'evening', date: '2026-12-11' }, '2026-12-11');
  assert.match(ev, /🌙 Trực tối hôm nay \(Thứ 6 11\/12\), 18:00–22:00:\n• Trần Văn Bình \(Kỹ thuật viên\) ⚠️ có đơn Nghỉ việc riêng/);
  const mo = scheduleReport(state, { part: 'morning', date: '2026-12-11' }, '2026-12-11');
  assert.doesNotMatch(mo, /Nguyễn Việt Hưng/, 'bỏ chủ tiệm');
  assert.match(mo, /Lê Thị Hoa/);
  const af = scheduleReport(state, { part: 'afternoon', date: '2026-12-11' }, '2026-12-11');
  assert.doesNotMatch(af, /Lê Thị Hoa/);
  const all = scheduleReport(state, { part: 'all', date: '2026-12-11' }, '2026-12-11');
  assert.match(all, /🌅 Chỉ sáng 08:00–12:00 \(1\):\n• Lê Thị Hoa/);
  assert.match(all, /😴 Nghỉ: Phạm Minh/);
  const me = state.employees[0];
  assert.match(handle('truc toi hom nay', { state, me, now, zaloId: 'x' }), /Trần Văn Bình/);
});
