import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, parse, fold } from '../src/commands.js';
import { createApp, parseUserMap, cleanText } from '../src/server.js';
import { splitText } from '../src/zalo.js';
import { LthnClient } from '../src/lthn.js';

const NOW = new Date('2026-12-09T03:00:00Z'); // 10:00 giờ VN
const state = {
  employees: [
    { id: 'NV0005', name: 'Quản Lý A', role: 'Quản lý', status: 'Đang hoạt động' },
    { id: 'NV0012', name: 'Kỹ Thuật B', role: 'Kỹ thuật viên', status: 'Đang hoạt động' },
    { id: 'NV0020', name: 'Nghỉ C', role: 'Bán hàng', status: 'Ngừng hoạt động' },
  ],
  customers: [{ id: 'KH0001', name: 'Nguyễn Văn Định', phone: '0912345678', address: 'Hà Nội' }],
  repairs: [
    { id: 'SC0016', customer: 'KH0001', assignee: 'NV0012', status: 'Đang sửa', device: 'X1 Carbon', issue: 'Không lên nguồn', due: '2026-12-08', history: [{ at: '2026-12-07T09:00', by: 'NV0005', status: 'Đã nhận máy', note: 'Tạo hồ sơ' }] },
    { id: 'SC0001', customer: 'KH0001', assignee: 'NV0012', status: 'Đã trả máy', device: 'Dell' },
  ],
  jobs: [
    { id: 'DV0071', customer: 'KH0001', assignee: 'NV0005', team: ['NV0012'], status: 'Đang làm', name: 'Cài Win tại nhà', due: '2026-12-09' },
    { id: 'DV0001', customer: 'KH0001', assignee: 'NV0012', status: 'Hoàn tất', name: 'Xong rồi' },
  ],
  products: [
    { id: 'SP0001', name: 'RAM DDR4 16GB Kingston', price: 950000, unit: 'Cái', status: 'Đang kinh doanh', kiotStock: { total: 7 } },
    { id: 'SP0002', name: 'RAM DDR4 8GB', price: 450000, status: 'Ngừng kinh doanh', kiotStock: { total: 3 } },
  ],
  tests: [], warranties: [],
};
const ctx = (nv) => ({ state, zaloId: 'z1', me: state.employees.find((e) => e.id === nv) || null, now: NOW });

test('parse', () => {
  assert.deepEqual(parse('/viec NV0012'), { cmd: 'viec', arg: 'NV0012' });
  assert.equal(parse('sc0016').cmd, 'phieu');
  assert.equal(parse('0912 345 678').cmd, 'khach');
  assert.equal(fold('Định Đức'), 'dinh duc');
});

test('người chưa liên kết nhận Zalo ID', () => {
  assert.match(handle('/viec', ctx(null)), /z1/);
  assert.match(handle('/id', ctx(null)), /z1/);
});

test('nhân viên ngừng hoạt động bị chặn', () => {
  assert.match(handle('/viec', ctx('NV0020')), /ngừng hoạt động/);
});

test('/viec chỉ hiện việc đang mở có liên quan', () => {
  const r = handle('/viec', ctx('NV0012'));
  assert.match(r, /SC0016/); assert.match(r, /DV0071/);
  assert.doesNotMatch(r, /SC0001|DV0001/);
});

test('/viec người khác chỉ cho quản lý', () => {
  assert.match(handle('/viec NV0005', ctx('NV0012')), /Chỉ quản lý/);
  assert.match(handle('/viec NV0012', ctx('NV0005')), /SC0016/);
});

test('/homnay đánh dấu quá hạn', () => {
  const r = handle('/homnay', ctx('NV0012'));
  assert.match(r, /QUÁ HẠN SC0016/); assert.match(r, /DV0071/);
});

test('/phieu và mã trần', () => {
  const r = handle('SC0016', ctx('NV0012'));
  assert.match(r, /X1 Carbon/); assert.match(r, /Nguyễn Văn Định/); assert.match(r, /Quản Lý A/);
  assert.match(handle('/phieu XX9999', ctx('NV0012')), /Không tìm thấy/);
});

test('/khach theo SĐT và tên không dấu', () => {
  assert.match(handle('0912345678', ctx('NV0012')), /KH0001/);
  assert.match(handle('/khach nguyen van dinh', ctx('NV0012')), /SC0016/);
});

test('/ton bỏ hàng ngừng kinh doanh', () => {
  const r = handle('/ton ram ddr4', ctx('NV0012'));
  assert.match(r, /SP0001/); assert.match(r, /Tồn: 7/); assert.doesNotMatch(r, /SP0002/);
});

test('/tongquan: từng job gọn + cập nhật mới nhất', () => {
  const r = handle('tongquan', ctx('NV0005'));
  assert.match(r, /Thi công tại nhà khách: 1 \(Đang làm 1\)/);
  assert.match(r, /Công việc online: 0/);
  assert.match(r, /• DV0071 Cài Win tại nhà · Đang làm · A · hạn 09\/12/);
  assert.match(r, /Sửa chữa tại cửa hàng: 1 \(Đang sửa 1\)/);
  assert.match(r, /• SC0016 X1 Carbon · Đang sửa · B · hạn 08\/12\n  👤 Nguyễn Văn Định · 0912345678\n  ↳ 09:00 07\/12 A: Đã nhận máy: Tạo hồ sơ/);
  assert.doesNotMatch(r, /SC0001|DV0001/);
});

test('tiện ích', () => {
  assert.deepEqual([...parseUserMap('a:nv0005, b:NV0012')], [['a', 'NV0005'], ['b', 'NV0012']]);
  assert.equal(cleanText('@Bot LTHN /viec'), '/viec');
  const parts = splitText(('dòng\n').repeat(900));
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 2000));
});

test('LthnClient đăng nhập lại khi phiên hết hạn', async () => {
  let logins = 0; let stateCalls = 0;
  const fakeFetch = async (url, opt) => {
    if (url.endsWith('/api/staff/login')) {
      logins++;
      const body = JSON.parse(opt.body);
      assert.equal(body.phone, '0900000000');
      return new Response('{}', { status: 200, headers: { 'Set-Cookie': `sid=s${logins}; Path=/; HttpOnly` } });
    }
    stateCalls++;
    if (opt.headers.Cookie === 'sid=s1') return new Response('{"error":"login"}', { status: 401 });
    return Response.json({ state, actor: { id: 'NV0099' }, revision: 1 });
  };
  const c = new LthnClient({ baseUrl: 'https://x.test', username: '0900000000', password: 'p', fetchImpl: fakeFetch, log: {} });
  const d = await c.getState();
  assert.equal(d.state.jobs.length, 2);
  assert.equal(logins, 2);
  await c.getState();
  assert.equal(stateCalls, 2, 'lần 2 dùng cache');
});

test('webhook: kiểm tra secret, trả lời đúng chat', async () => {
  const sent = [];
  const bot = { typing() {}, sendText: async (chat, text) => sent.push({ chat, text }) };
  const lthn = { getState: async () => ({ state }) };
  const { server } = createApp({ bot, lthn, secret: 'secret123', users: parseUserMap('u12:NV0012'), log: {}, now: () => NOW });
  await new Promise((r) => server.listen(0, r));
  const url = `http://127.0.0.1:${server.address().port}/webhook`;
  const update = { event_name: 'message.text.received', message: { from: { id: 'u12', display_name: 'B' }, chat: { id: 'u12', chat_type: 'PRIVATE' }, text: '/viec' } };
  const bad = await fetch(url, { method: 'POST', headers: { 'X-Bot-Api-Secret-Token': 'wrong' }, body: JSON.stringify(update) });
  assert.equal(bad.status, 401);
  const ok = await fetch(url, { method: 'POST', headers: { 'X-Bot-Api-Secret-Token': 'secret123' }, body: JSON.stringify(update) });
  assert.equal(ok.status, 200);
  await new Promise((r) => setTimeout(r, 50));
  server.close();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat, 'u12');
  assert.match(sent[0].text, /SC0016/);
});

import { reminderFor } from '../src/commands.js';
import { parseHours, dueSlot, createReminder } from '../src/server.js';

test('nhắc việc: quá hạn, hôm nay, việc khác', () => {
  const kt = state.employees[1];
  const r = reminderFor(state, kt, NOW);
  assert.match(r, /Quá hạn \(1\)/); assert.match(r, /SC0016/);
  assert.match(r, /Đến hạn hôm nay \(1\)/); assert.match(r, /DV0071/);
});

test('nhắc việc: quản lý thấy việc quá hạn của người khác', () => {
  const ql = state.employees[0];
  const r = reminderFor(state, ql, NOW);
  assert.match(r, /nhân viên khác \(1\)/); assert.match(r, /SC0016.*Kỹ Thuật B/);
});

test('nhắc việc: không có gì thì không gửi', () => {
  const empty = { ...state, repairs: [], jobs: [] };
  assert.equal(reminderFor(empty, state.employees[1], NOW), '');
});

test('khung giờ nhắc', () => {
  assert.deepEqual(parseHours('17, 8,14,99'), [8, 14, 17]);
  // NOW = 10h VN -> khung 9h còn trong cửa sổ 2 tiếng
  assert.equal(dueSlot([9, 14, 17], NOW), '2026-12-09@9');
  assert.equal(dueSlot([8], NOW), null, 'quá 2 tiếng thì bỏ');
  assert.equal(dueSlot([10], NOW, 15), '2026-12-09@10');
  assert.equal(dueSlot([9], NOW, 15), null, 'bộ hẹn giờ nội bộ chỉ trong 15 phút đầu');
  assert.equal(dueSlot([14, 17], NOW), null);
  assert.equal(dueSlot([7], NOW), null);
});

test('mỗi khung giờ chỉ gửi một lần, bỏ qua người ngừng hoạt động', async () => {
  const sent = [];
  const bot = { sendText: async (id, t) => sent.push(id) };
  const lthn = { getState: async () => ({ state }) };
  const users = parseUserMap('u12:NV0012,u5:NV0005,u20:NV0020');
  const rem = createReminder({ bot, lthn, users, hours: [9], log: {}, now: () => NOW });
  const a = await rem.tick();
  const b = await rem.tick();
  assert.equal(a.sent, true); assert.equal(a.count, 2);
  assert.equal(b.sent, false);
  assert.deepEqual(sent.sort(), ['u12', 'u5']);
});

test('/nhac theo yêu cầu', () => {
  assert.match(handle('/nhac', ctx('NV0012')), /Nhắc việc/);
});

test('lệnh không cần dấu / và /viec theo tên', () => {
  assert.equal(parse('tongquan').cmd, 'tongquan');
  assert.equal(parse('Hôm nay').cmd, 'homnay');
  assert.match(handle('/viec ky thuat', ctx('NV0005')), /Việc của Kỹ Thuật B/);
  assert.match(handle('viec khongcoai', ctx('NV0005')), /Không tìm thấy nhân viên/);
});

test('/nhanvien: danh sách, lọc, ẩn người đã nghỉ', () => {
  const st = { ...state, employees: [
    ...state.employees.map((e, i) => ({ ...e, email: i === 1 ? 'kythuatb@x.vn' : '', profile: { phone: '090000000' + i } })),
    { id: 'qLongAdminId', name: 'Admin', role: 'Chủ tiệm', status: 'Đang hoạt động' },
  ] };
  const c = { state: st, zaloId: 'z', me: st.employees[0], now: NOW };
  const r = handle('/nhanvien', c);
  assert.match(r, /đang hoạt động: 2/); assert.match(r, /NV0012 Kỹ Thuật B · 0900000001/); assert.match(r, /kythuatb/);
  assert.doesNotMatch(r, /NV0020|qLongAdminId/);
  assert.match(handle('nhanvien ky thuat', c), /: 1\n• NV0012/);
  assert.match(handle('/nv tat ca', c), /NV0020.*\n.*Ngừng hoạt động/);
});

test('tongquan lọc thicong / suachua / online', () => {
  const st = { ...state, jobs: [...state.jobs, { id: 'OL0020', name: 'Cài Office', status: 'Đang làm', workMode: 'online', customer: 'KH0001', assignee: 'NV0012' }] };
  const c = { state: st, zaloId: 'z', me: st.employees[0], now: NOW };
  const tc = handle('tongquan thicong', c);
  assert.match(tc, /DV0071/); assert.doesNotMatch(tc, /OL0020|SC0016|Lọc:/);
  const ol = handle('tongquan online', c);
  assert.match(ol, /Công việc online: 1[\s\S]*OL0020 Cài Office/); assert.doesNotMatch(ol, /DV0071|SC0016/);
  const sc = handle('/tongquan sửa chữa', c);
  assert.match(sc, /SC0016/); assert.doesNotMatch(sc, /DV0071|OL0020/);
  assert.match(handle('tongquan abc', c), /Dùng: tongquan/);
});

test('gõ tự nhiên', async () => {
  const { splitCmd } = await import('../src/jobs.js');
  const p = (t) => { const r = parse(t); return `${r.cmd}|${r.arg}`; };
  assert.equal(p('sửa chữa'), 'tongquan|suachua');
  assert.equal(p('Sửa chữa?'), 'tongquan|suachua');
  assert.equal(p('thi công'), 'tongquan|thicong');
  assert.equal(p('việc online'), 'tongquan|online');
  assert.equal(p('tổng quan'), 'tongquan|');
  assert.equal(p('việc của tôi'), 'viec|');
  assert.equal(p('việc của Đạt'), 'viec|Đạt');
  assert.equal(p('nhân viên'), 'nhanvien|');
  assert.equal(p('nhắc việc'), 'nhac|');
  assert.equal(p('tồn kho chuột logitech'), 'ton|chuột logitech');
  assert.equal(p('khách anh Nam'), 'khach|anh Nam');
  assert.equal(p('xem phiếu SC0016'), 'phieu|SC0016');
  assert.equal(p('hướng dẫn'), 'help|');
  assert.deepEqual(splitCmd('Tạo phiếu sửa chữa'), { kind: 'sc', body: '' });
  assert.deepEqual(splitCmd('nhận máy\nDell'), { kind: 'sc', body: 'Dell' });
  assert.deepEqual(splitCmd('tạo việc online'), { kind: 'ol', body: '' });
  assert.deepEqual(splitCmd('tạo việc'), { kind: 'tc', body: '' });
  assert.equal(splitCmd('sửa chữa'), null);
});
