import { test } from 'node:test';
import assert from 'node:assert/strict';
import { staleItems, staleReport, vnTime } from '../src/stale.js';
import { createApp, createStaleNotifier, parseUserMap } from '../src/server.js';

const now = new Date('2026-12-09T07:00:00Z'); // 14:00 giờ VN
const state = {
  employees: [
    { id: 'NV0002', name: 'Nguyễn Việt Hưng', role: 'Chủ tiệm', status: 'Đang hoạt động' },
    { id: 'NV0012', name: 'Mai Thành Đạt', role: 'Kỹ thuật viên', status: 'Đang hoạt động' },
  ],
  customers: [{ id: 'KH1', name: 'Anh Nam', phone: '0912345678' }],
  repairs: [
    { id: 'SC0030', device: 'Dell 7490', status: 'Đang sửa', assignee: 'NV0012', customer: 'KH1', history: [{ at: '2026-12-08T17:00', by: 'NV0012', note: 'chờ màn' }] },
    { id: 'SC0031', device: 'HP', status: 'Đang sửa', history: [{ at: '2026-12-09T09:30', note: 'mới' }] },
    { id: 'SC0001', device: 'HP', status: 'Đã trả máy', history: [{ at: '2026-12-01T09:30' }] },
  ],
  jobs: [
    { id: 'DV0071', name: 'Lắp mạng', status: 'Đang làm', assignee: 'NV0012', history: [{ at: '2026-12-06T10:00' }] },
    { id: 'OL0002', name: 'Cài phần mềm', status: 'Đang làm', history: [{ at: '2026-12-09T13:00' }] },
  ],
};

test('giờ LTHNShop là giờ VN', () => {
  assert.equal(new Date(vnTime('2026-12-09T14:00')).toISOString(), '2026-12-09T07:00:00.000Z');
});

test('lọc việc quá 8 tiếng chưa cập nhật', () => {
  const g = staleItems(state, now, 8);
  assert.deepEqual(g.sc.map((e) => e.x.id), ['SC0030']);
  assert.deepEqual(g.tc.map((e) => e.x.id), ['DV0071']);
  assert.equal(g.ol.length, 0);
  const text = staleReport(state, now, 8);
  assert.match(text, /2 việc chưa cập nhật/);
  assert.match(text, /SC0030 Dell 7490[\s\S]*👤 Anh Nam[\s\S]*21 tiếng chưa cập nhật/);
  assert.match(text, /DV0071[\s\S]*3 ngày/);
  assert.equal(staleReport(state, new Date('2026-12-08T10:30:00Z'), 8)?.includes('SC0030') ?? false, false);
});

test('đặt nhóm và gửi đúng giờ', async () => {
  const sent = [];
  const bot = { typing() {}, sendText: async (c, t) => sent.push([c, t]) };
  const lthn = { getState: async () => ({ state }), action: async () => ({}) };
  const stale = createStaleNotifier({ bot, lthn, checkHours: [14, 17], log: {}, now: () => now });
  const { processUpdate } = createApp({ bot, lthn, secret: 'x'.repeat(10), users: parseUserMap('o:NV0002,d:NV0012'), stale, log: {}, now: () => now });
  const say = (from, chat, text) => processUpdate({ message: { from: { id: from }, chat: { id: chat, chat_type: chat === from ? 'PRIVATE' : 'GROUP' }, text: '@Bot Notification LaptopHN ' + text } });
  assert.equal((await stale.tick()).sent, false, 'chưa có nhóm thì không gửi');
  await say('d', 'grp', 'nhomnhac');
  assert.match(sent.at(-1)[1], /Chỉ quản lý/);
  await say('o', 'o', 'nhomnhac');
  assert.match(sent.at(-1)[1], /trong nhóm/);
  await say('o', 'grp', 'nhomnhac');
  assert.match(sent.at(-1)[1], /✅ Đã đặt nhóm/);
  assert.equal(stale.group.id, 'grp');
  sent.length = 0;
  assert.equal((await stale.tick()).sent, true);
  assert.equal(sent[0][0], 'grp');
  assert.match(sent[0][1], /⏰ 2 việc/);
  assert.equal((await stale.tick()).sent, false, 'không gửi lặp trong cùng khung giờ');
  await say('d', 'grp', 'chuacapnhat');
  assert.match(sent.at(-1)[1], /SC0030/);
  await say('o', 'grp', 'nhomnhac tat');
  assert.equal(stale.group.id, '');
});

test('tin nhắc riêng có mục việc lâu chưa cập nhật', async () => {
  const { reminderFor } = await import('../src/commands.js');
  const dat = state.employees[1];
  const text = reminderFor(state, dat, now, 8);
  assert.match(text, /🕗 Các việc lâu chưa cập nhật tình hình \(quá 8 tiếng\) \(2\):\n• DV0071 Lắp mạng — Đang làm · 3 ngày chưa cập nhật[\s\S]*• SC0030 Dell 7490 — Đang sửa · 21 tiếng chưa cập nhật\n  ↳ lần cuối 17:00 08\/12: chờ màn/);
  assert.doesNotMatch(reminderFor(state, dat, new Date('2026-12-06T04:00:00Z'), 8), /🕗/);
});

test('chủ tiệm: mục lâu chưa cập nhật gồm việc của tất cả nhân viên', async () => {
  const { reminderFor } = await import('../src/commands.js');
  const boss = state.employees[0];
  const text = reminderFor(state, boss, now, 8);
  assert.match(text, /🕗 Các việc lâu chưa cập nhật tình hình \(quá 8 tiếng\) — tất cả nhân viên \(2\):\n\nDV0071 · Khách lẻ\n🔧 Lắp mạng\n↳ 10:00 06\/12\n\nSC0030 · Anh Nam\n🔧 Dell 7490\n↳ 17:00 08\/12: chờ màn\n\nCập nhật:/);
});

test('khởi động lại giữa khung giờ thì không gửi lặp', async () => {
  const { createReminder } = await import('../src/server.js');
  const sent = [];
  const bot = { sendText: async (c, t) => sent.push(c) };
  const lthn = { getState: async () => ({ state }) };
  const at = (iso) => () => new Date(iso);
  const r1 = createReminder({ bot, lthn, users: new Map([['d', 'NV0012']]), hours: [8], log: {}, now: at('2026-12-09T01:25:00Z') });
  assert.equal(r1.skipStartedSlot(), '2026-12-09@8');
  assert.equal((await r1.tick()).sent, false);
  const r2 = createReminder({ bot, lthn, users: new Map([['d', 'NV0012']]), hours: [8], log: {}, now: at('2026-12-09T01:05:00Z') });
  assert.equal(r2.skipStartedSlot(), null);
  assert.equal((await r2.tick()).sent, true);
});
