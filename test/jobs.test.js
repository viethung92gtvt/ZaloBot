import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseJob, parseDue, parseMoney, splitFields, previewJob, createJob } from '../src/jobs.js';
import { createApp, parseUserMap } from '../src/server.js';
import { LthnClient } from '../src/lthn.js';

const NOW = new Date('2026-12-09T03:00:00Z'); // 10:00 VN
const state = {
  branches: [{ id: 'CN1' }],
  employees: [
    { id: 'NV0002', name: 'Nguyễn Việt Hưng', role: 'Chủ tiệm', status: 'Đang hoạt động', email: 'hungnv@x.vn' },
    { id: 'NV0012', name: 'Mai Thành Đạt', role: 'Kỹ thuật viên', status: 'Đang hoạt động', email: 'thanhdt@x.vn' },
    { id: 'NV0013', name: 'Nguyễn Văn Tuấn', role: 'Kỹ thuật viên', status: 'Đang hoạt động' },
    { id: 'NV0014', name: 'Trần Văn Tuấn', role: 'Kỹ thuật viên', status: 'Đang hoạt động' },
    { id: 'NV0009', name: 'Nghỉ Việc', role: 'Kỹ thuật viên', status: 'Ngừng hoạt động' },
  ],
  customers: [{ id: 'KH0001', name: 'Anh Nam', phone: '0912345678', address: '5 Láng Hạ' }],
  jobs: [], repairs: [],
};
const owner = state.employees[0];

test('đọc thời gian hẹn', () => {
  assert.equal(parseDue('10/12 9h', NOW), '2026-12-10T09:00');
  assert.equal(parseDue('mai 14h30', NOW), '2026-12-10T14:30');
  assert.equal(parseDue('hôm nay 3h chiều', NOW), '2026-12-09T15:00');
  assert.equal(parseDue('5/1', NOW), '2027-01-05T08:00');
  assert.equal(parseDue('1/2/2027 08:15', NOW), '2027-02-01T08:15');
  assert.equal(parseDue('linh tinh', NOW), null);
});

test('đọc tiền', () => {
  assert.equal(parseMoney('1.500.000'), 1500000);
  assert.equal(parseMoney('1.5tr'), 1500000);
  assert.equal(parseMoney('500k'), 500000);
  assert.ok(Number.isNaN(parseMoney('abc')));
});

test('tách nhãn, dòng không nhãn đầu tiên là tên job', () => {
  const f = splitFields('/taojob Lắp camera\nĐ/c: 12 Nguyễn Trãi\nSĐT: 0988\nmang thang');
  assert.equal(f.name, 'Lắp camera'); assert.equal(f.address, '12 Nguyễn Trãi'); assert.equal(f.customer, '0988'); assert.equal(f.note, 'mang thang');
});

test('job đầy đủ với khách có sẵn', () => {
  const { draft, errors } = parseJob(`/taojob
Tên: Lắp camera 4 mắt
Khách: 0912.345.678
Loại: lắp đặt
Ưu tiên: cao
Hẹn: mai 9h
Giao: thanhdt
Hỗ trợ: NV0013
Báo giá: 2tr
Ghi chú: mang dây`, state, owner, NOW);
  assert.deepEqual(errors, []);
  assert.equal(draft.customer.id, 'KH0001');
  assert.equal(draft.address, '5 Láng Hạ', 'lấy địa chỉ khách khi không ghi');
  assert.equal(draft.type, 'Lắp đặt'); assert.equal(draft.priority, 'Cao');
  assert.equal(draft.due, '2026-12-10T09:00');
  assert.equal(draft.assignee, 'NV0012'); assert.deepEqual(draft.team, ['NV0013']);
  assert.equal(draft.quote, 2000000); assert.equal(draft.quotePending, false);
  assert.equal(draft.jobManager, 'NV0002'); assert.equal(draft.branch, 'CN1');
  assert.match(draft.note, /mang dây\n\(Tạo qua Zalo Bot bởi Nguyễn Việt Hưng\)/);
  assert.match(previewJob(draft, state), /Trưởng nhóm: Mai Thành Đạt/);
});

test('khách mới theo SĐT', () => {
  const { draft, errors } = parseJob('/taojob\nTên: Sửa wifi\nKhách: Chị Lan 0987 654 321\nĐịa chỉ: 1 Kim Mã', state, owner, NOW);
  assert.deepEqual(errors, []);
  assert.deepEqual(draft.customer.create, { name: 'Chị Lan', phone: '0987654321', address: '1 Kim Mã' });
  assert.equal(draft.quotePending, true); assert.equal(draft.type, 'Sửa tại chỗ'); assert.equal(draft.priority, 'Trung bình');
});

test('báo lỗi rõ ràng', () => {
  const { errors } = parseJob('/taojob\nKhách: Ai đó\nGiao: Tuấn\nHỗ trợ: Nghỉ Việc\nHẹn: lúc nào đó', state, owner, NOW);
  const e = errors.join('|');
  assert.match(e, /Thiếu Tên/); assert.match(e, /Không tìm thấy khách "Ai đó"/);
  assert.match(e, /Thiếu Địa chỉ/); assert.match(e, /"Tuấn" khớp nhiều người/);
  assert.match(e, /Không tìm thấy nhân viên "Nghỉ Việc"/); assert.match(e, /giờ hẹn/);
});

test('createJob tạo khách mới rồi tạo job, gửi revision và Origin', async () => {
  const calls = [];
  const fakeFetch = async (url, opt = {}) => {
    if (url.endsWith('/api/staff/login')) return new Response('{}', { headers: { 'Set-Cookie': 'sid=a; Path=/' } });
    if (url.endsWith('/api/state')) return Response.json({ state, actor: { id: 'BOT' }, revision: 41 });
    const body = JSON.parse(opt.body);
    calls.push(body);
    assert.equal(opt.headers.Origin, 'https://x.test');
    if (calls.length === 2 && body.revision === 41) return Response.json({ conflict: true, revision: 42, error: 'conflict' }, { status: 409 });
    return Response.json({ id: body.data.collection === 'customers' ? 'KH9999' : 'DV0100', revision: 43 });
  };
  const lthn = new LthnClient({ baseUrl: 'https://x.test', username: 'u', password: 'p', fetchImpl: fakeFetch, log: {} });
  const { draft } = parseJob('/taojob\nTên: Sửa wifi\nKhách: Chị Lan 0987654321\nĐịa chỉ: 1 Kim Mã\nGiao: NV0012', state, owner, NOW);
  const r = await createJob(lthn, draft);
  assert.equal(r.id, 'DV0100');
  assert.equal(calls[0].action, 'record'); assert.equal(calls[0].data.collection, 'customers'); assert.equal(calls[0].data.quickCustomer, true);
  const job = calls.at(-1);
  assert.equal(job.data.collection, 'jobs'); assert.equal(job.data.customer, 'KH9999'); assert.equal(job.revision, 42, 'thử lại với revision mới khi xung đột');
  assert.equal(calls[1].token, calls[2].token, 'giữ nguyên token khi thử lại');
  assert.equal(job.data.assignee, 'NV0012'); assert.equal(job.data.quotePending, true);
});

test('luồng chat: /taojob → OK → tạo; nhân viên kỹ thuật bị chặn', async () => {
  const sent = [];
  const created = [];
  const bot = { typing() {}, sendText: async (c, t) => sent.push(t) };
  const lthn = { getState: async () => ({ state }), action: async (a, d) => { created.push(d); return { id: 'DV0101' }; } };
  const { processUpdate } = createApp({ bot, lthn, secret: 'x'.repeat(10), users: parseUserMap('o:NV0002,k:NV0012'), log: {}, now: () => NOW });
  const msg = (from, text) => ({ message: { from: { id: from }, chat: { id: from }, text } });
  await processUpdate(msg('o', '/taojob\nTên: Lắp mạng\nKhách: 0912345678\nĐịa chỉ: 9 Huế'));
  assert.match(sent.at(-1), /Xác nhận tạo job/);
  await processUpdate(msg('o', 'OK'));
  assert.match(sent.at(-1), /Đã tạo job thi công DV0101/);
  assert.equal(created.length, 1);
  await processUpdate(msg('o', 'ok'));
  assert.equal(created.length, 1, 'không tạo lặp');
  await processUpdate(msg('k', '/taojob\nTên: a\nKhách: 0912345678\nĐịa chỉ: b'));
  assert.match(sent.at(-1), /chưa được phép/);
  await processUpdate(msg('o', '/taojob\nTên: X\nKhách: 0912345678\nĐịa chỉ: Y'));
  await processUpdate(msg('o', 'hủy'));
  assert.match(sent.at(-1), /Đã hủy/);
});

test('nhắn theo thứ tự, không tiêu đề, dấu - để bỏ qua', () => {
  const { draft, errors } = parseJob(`/taojob
Lắp camera 4 mắt
0987654321 Chị Lan
1 Kim Mã
Lắp đặt
-
mai 9h
Đạt
-
1.5tr
mang dây
gọi trước 30 phút`, state, owner, NOW);
  assert.deepEqual(errors, []);
  assert.equal(draft.name, 'Lắp camera 4 mắt');
  assert.equal(draft.customer.create.name, 'Chị Lan');
  assert.equal(draft.address, '1 Kim Mã');
  assert.equal(draft.type, 'Lắp đặt'); assert.equal(draft.priority, 'Trung bình');
  assert.equal(draft.due, '2026-12-10T09:00'); assert.equal(draft.assignee, 'NV0012');
  assert.deepEqual(draft.team, []); assert.equal(draft.quote, 1500000);
  assert.match(draft.note, /^mang dây\ngọi trước 30 phút\n/);
});

test('chỉ 3 dòng bắt buộc, tên job ngay sau /taojob', () => {
  const { draft, errors } = parseJob('/taojob Sửa wifi\n0912345678\n9 Huế', state, owner, NOW);
  assert.deepEqual(errors, []);
  assert.equal(draft.name, 'Sửa wifi'); assert.equal(draft.customer.id, 'KH0001'); assert.equal(draft.address, '9 Huế');
});

test('hỏi lần lượt từng thông tin', async () => {
  const sent = [];
  const created = [];
  const bot = { typing() {}, sendText: async (c, t) => sent.push(t) };
  const lthn = { getState: async () => ({ state }), action: async (a, d) => { created.push(d); return { id: 'DV0102' }; } };
  const { processUpdate } = createApp({ bot, lthn, secret: 'x'.repeat(10), users: parseUserMap('o:NV0002'), log: {}, now: () => NOW });
  const say = (text) => processUpdate({ message: { from: { id: 'o' }, chat: { id: 'o' }, text } });
  await say('/taojob'); assert.match(sent.at(-1), /1\/10\. Tên công việc/);
  await say('Lắp mạng LAN'); assert.match(sent.at(-1), /2\/10\. Khách hàng/);
  await say('xong'); assert.match(sent.at(-1), /Còn thiếu/);
  await say('-'); assert.match(sent.at(-1), /bắt buộc/);
  await say('0912345678'); assert.match(sent.at(-1), /3\/10\. Địa chỉ/);
  await say('9 Huế'); assert.match(sent.at(-1), /4\/10\. Loại việc.*XONG/);
  await say('-'); assert.match(sent.at(-1), /5\/10/);
  await say('cao'); assert.match(sent.at(-1), /6\/10/);
  await say('xong'); assert.match(sent.at(-1), /Xác nhận tạo job[\s\S]*Ưu tiên: Cao/);
  await say('ok'); assert.match(sent.at(-1), /Đã tạo job thi công DV0102/);
  assert.equal(created[0].name, 'Lắp mạng LAN'); assert.equal(created[0].priority, 'Cao'); assert.equal(created[0].type, 'Sửa tại chỗ');
  await say('/taojob'); await say('huỷ'); assert.match(sent.at(-1), /Đã hủy/);
});

test('trong nhóm: bỏ @tên bot, hỏi lại khi chưa hiểu', async () => {
  const sent = [];
  const created = [];
  const bot = { typing() {}, sendText: async (c, t) => sent.push(t) };
  const lthn = { getState: async () => ({ state }), action: async (a, d) => { created.push(d); return { id: 'DV0103' }; } };
  const { processUpdate } = createApp({ bot, lthn, secret: 'x'.repeat(10), users: parseUserMap('o:NV0002'), log: {}, now: () => NOW });
  const say = (text) => processUpdate({ message: { from: { id: 'o' }, chat: { id: 'grp', chat_type: 'GROUP' }, text: '@Bot Notification LaptopHN ' + text } });
  await say('/taojob');
  await say('Lắp mạng'); await say('0912345678'); await say('9 Huế');
  await say('-'); await say('-'); await say('-');
  await say('Lê Đình Lâm');
  assert.match(sent.at(-1), /Bot chưa hiểu: Không tìm thấy nhân viên "Lê Đình Lâm"[\s\S]*Nhập lại 7\/10\. Trưởng nhóm/);
  await say('Đạt'); assert.match(sent.at(-1), /8\/10/);
  await say('-');
  await say('hai trăm'); assert.match(sent.at(-1), /Bot chưa hiểu: Không hiểu báo giá "hai trăm"[\s\S]*9\/10/);
  await say('200000'); assert.match(sent.at(-1), /10\/10/);
  await say('xong');
  assert.match(sent.at(-1), /Xác nhận tạo job[\s\S]*Trưởng nhóm: Mai Thành Đạt[\s\S]*Báo giá: 200\.000đ/);
  await say('OK');
  assert.equal(created[0].assignee, 'NV0012'); assert.equal(created[0].quote, 200000);
});

test('một tin có lỗi: chỉ hỏi lại các dòng sai, giữ phần đúng', async () => {
  const sent = [];
  const created = [];
  const bot = { typing() {}, sendText: async (c, t) => sent.push(t) };
  const lthn = { getState: async () => ({ state }), action: async (a, d) => { created.push(d); return { id: 'DV0104' }; } };
  const { processUpdate } = createApp({ bot, lthn, secret: 'x'.repeat(10), users: parseUserMap('o:NV0002'), log: {}, now: () => NOW });
  const say = (text) => processUpdate({ message: { from: { id: 'o' }, chat: { id: 'o' }, text } });
  await say('/taojob\nLắp camera\n0912345678\n9 Huế\nlắp đặt\ngấp lắm\nmai 9h\nAi Đó\n-\n1tr\nghi chú');
  assert.match(sent.at(-1), /Bot chưa hiểu một số thông tin:\n• Ưu tiên "gấp lắm"[\s\S]*• Không tìm thấy nhân viên "Ai Đó"[\s\S]*Nhập lại 5\/10\. Ưu tiên/);
  await say('cao'); assert.match(sent.at(-1), /^7\/10\. Trưởng nhóm/);
  await say('Đạt'); assert.match(sent.at(-1), /Xác nhận tạo job[\s\S]*Loại: Lắp đặt · Ưu tiên: Cao[\s\S]*Báo giá: 1\.000\.000đ[\s\S]*Ghi chú: ghi chú/);
  await say('ok');
  assert.equal(created[0].due, '2026-12-10T09:00');
});

test('nhận lệnh taojob suachua / online, không nhầm tên job', async () => {
  const { splitCmd } = await import('../src/jobs.js');
  assert.deepEqual(splitCmd('/taojob suachua'), { kind: 'sc', body: '' });
  assert.deepEqual(splitCmd('taojob Sửa chữa\nDell'), { kind: 'sc', body: 'Dell' });
  assert.deepEqual(splitCmd('tạo job online'), { kind: 'ol', body: '' });
  assert.deepEqual(splitCmd('/taojob Sửa wifi\n0912'), { kind: 'tc', body: 'Sửa wifi\n0912' });
  assert.equal(splitCmd('tongquan'), null);
});

test('phiếu sửa chữa: hỏi lần lượt, xác nhận khách, tạo repairs', async () => {
  const sent = [];
  const created = [];
  const st = { ...state, repairs: [{ id: 'SC0030', device: 'HP 840', customer: 'KH0001', at: '2026-12-01T10:00', status: 'Đã trả máy' }] };
  const bot = { typing() {}, sendText: async (c, t) => sent.push(t) };
  const lthn = { getState: async () => ({ state: st }), action: async (a, d) => { created.push(d); return { id: 'SC0040' }; } };
  const { processUpdate } = createApp({ bot, lthn, secret: 'x'.repeat(10), users: parseUserMap('o:NV0002'), log: {}, now: () => NOW });
  const say = (text) => processUpdate({ message: { from: { id: 'o' }, chat: { id: 'o' }, text } });
  await say('taojob suachua'); assert.match(sent.at(-1), /phiếu sửa chữa[\s\S]*1\/10\. Thiết bị/);
  await say('Dell 5300'); assert.match(sent.at(-1), /2\/10\. Khách hàng/);
  await say('0987000111');
  assert.match(sent.at(-1), /🆕 Khách mới: Khách 0987000111[\s\S]*SAI để nhập lại[\s\S]*3\/10\. Lỗi/);
  await say('sai'); assert.match(sent.at(-1), /Nhập lại 2\/10\. Khách hàng/);
  await say('0912345678');
  assert.match(sent.at(-1), /👤 KH0001 Anh Nam · 0912345678\n📍 5 Láng Hạ\n🗂 1 phiếu trước, gần nhất SC0030 HP 840 \(01\/12\)[\s\S]*3\/10\. Lỗi/);
  await say('Không lên nguồn'); assert.match(sent.at(-1), /4\/10\. Loại phiếu/);
  await say('bảo hành'); assert.match(sent.at(-1), /tạo trên web/);
  await say('kiểm tra'); await say('Đạt');
  await say('xong');
  assert.match(sent.at(-1), /Xác nhận tạo phiếu sửa chữa[\s\S]*Thiết bị: Dell 5300[\s\S]*Lỗi khách báo: Không lên nguồn[\s\S]*👤 KH0001[\s\S]*Loại phiếu: Kiểm tra[\s\S]*Kỹ thuật viên: Mai Thành Đạt/);
  await say('ok');
  assert.match(sent.at(-1), /Đã tạo phiếu sửa chữa SC0040: Dell 5300/);
  assert.equal(created.length, 1);
  assert.equal(created[0].collection, 'repairs');
  assert.equal(created[0].customer, 'KH0001');
  assert.equal(created[0].type, 'Kiểm tra');
  assert.equal(created[0].issue, 'Không lên nguồn');
  assert.equal(created[0].assignee, 'NV0012');
});

test('việc online: một tin, không cần địa chỉ, workMode online', async () => {
  const sent = [];
  const created = [];
  const bot = { typing() {}, sendText: async (c, t) => sent.push(t) };
  const lthn = { getState: async () => ({ state }), action: async (a, d) => { created.push(d); return { id: 'OL0021' }; } };
  const { processUpdate } = createApp({ bot, lthn, secret: 'x'.repeat(10), users: parseUserMap('o:NV0002'), log: {}, now: () => NOW });
  const say = (text) => processUpdate({ message: { from: { id: 'o' }, chat: { id: 'o' }, text } });
  await say('/taojob online\nCài Office 2021\n0912345678\nUltraViewer\ncài phần mềm');
  assert.match(sent.at(-1), /Xác nhận tạo việc online[\s\S]*👤 KH0001 Anh Nam[\s\S]*Kênh hỗ trợ: UltraViewer[\s\S]*Loại: Cài phần mềm Online/);
  await say('OK');
  assert.match(sent.at(-1), /Đã tạo việc online OL0021/);
  assert.equal(created[0].workMode, 'online');
  assert.equal(created[0].remoteChannel, 'UltraViewer');
  assert.equal(created[0].address, undefined);
});

test('thi công: dấu - ở bước địa chỉ dùng địa chỉ khách', async () => {
  const sent = [];
  const bot = { typing() {}, sendText: async (c, t) => sent.push(t) };
  const lthn = { getState: async () => ({ state }), action: async () => ({ id: 'DV0200' }) };
  const { processUpdate } = createApp({ bot, lthn, secret: 'x'.repeat(10), users: parseUserMap('o:NV0002'), log: {}, now: () => NOW });
  const say = (text) => processUpdate({ message: { from: { id: 'o' }, chat: { id: 'o' }, text } });
  await say('/taojob'); await say('Lắp wifi'); await say('0912345678');
  assert.match(sent.at(-1), /nhắn - để dùng địa chỉ trên[\s\S]*3\/10\. Địa chỉ/);
  await say('-'); assert.match(sent.at(-1), /4\/10/);
  await say('xong'); assert.match(sent.at(-1), /Địa chỉ thi công: 5 Láng Hạ/);
});
