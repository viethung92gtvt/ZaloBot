import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUpdate, checkTarget } from '../src/progress.js';
import { createApp, parseUserMap } from '../src/server.js';

const state = {
  employees: [
    { id: 'NV0002', name: 'Nguyễn Việt Hưng', role: 'Chủ tiệm', status: 'Đang hoạt động' },
    { id: 'NV0012', name: 'Mai Thành Đạt', role: 'Kỹ thuật viên', status: 'Đang hoạt động' },
    { id: 'NV0013', name: 'Lê Văn Tú', role: 'Kỹ thuật viên', status: 'Đang hoạt động' },
  ],
  customers: [{ id: 'KH1', name: 'Anh Nam', phone: '0912345678' }],
  repairs: [
    { id: 'SC0030', device: 'Dell 7490', status: 'Đang sửa', assignee: 'NV0012', customer: 'KH1' },
    { id: 'SC0001', device: 'HP', status: 'Đã trả máy', assignee: 'NV0012' },
  ],
  jobs: [{ id: 'DV0071', name: 'Lắp mạng', status: 'Đang làm', assignee: 'NV0013', team: ['NV0012'] }],
};

test('đọc lệnh cập nhật', () => {
  assert.deepEqual(parseUpdate('capnhat SC0030 Đã thay màn hình'), { code: 'SC0030', text: 'Đã thay màn hình' });
  assert.deepEqual(parseUpdate('Cập nhật sc0030: chờ linh kiện\ndòng 2'), { code: 'SC0030', text: 'chờ linh kiện\ndòng 2' });
  assert.deepEqual(parseUpdate('/capnhat'), { code: '', text: '' });
  assert.equal(parseUpdate('tongquan'), null);
});

test('quyền và trạng thái', () => {
  const [boss, dat, tu] = state.employees;
  assert.equal(checkTarget(state, dat, 'SC0030').record.id, 'SC0030');
  assert.equal(checkTarget(state, dat, 'DV0071').collection, 'jobs', 'người hỗ trợ được cập nhật');
  assert.match(checkTarget(state, tu, 'SC0030').error, /không phụ trách/);
  assert.equal(checkTarget(state, boss, 'SC0030').record.id, 'SC0030');
  assert.match(checkTarget(state, boss, 'SC0001').error, /Đã trả máy/);
  assert.match(checkTarget(state, boss, 'SC9999').error, /Không tìm thấy/);
});

test('luồng chat: một tin và hỏi nội dung', async () => {
  const sent = [];
  const actions = [];
  const bot = { typing() {}, sendText: async (c, t) => sent.push(t) };
  const lthn = { getState: async () => ({ state }), action: async (a, d) => { actions.push([a, d]); return { revision: 2 }; } };
  const { processUpdate } = createApp({ bot, lthn, secret: 'x'.repeat(10), users: parseUserMap('d:NV0012'), log: {} });
  const say = (text) => processUpdate({ message: { from: { id: 'd' }, chat: { id: 'g' }, text: '@Bot Notification LaptopHN ' + text } });
  await say('capnhat SC0030 Đã thay xong màn hình, chờ test');
  assert.deepEqual(actions[0], ['service-progress', { collection: 'repairs', id: 'SC0030', note: 'Mai Thành Đạt (Zalo): Đã thay xong màn hình, chờ test' }]);
  assert.match(sent.at(-1), /✅ Đã cập nhật tình hình SC0030[\s\S]*🔧 [\s\S]*👤 [\s\S]*📝 Đã thay xong màn hình/);
  await say('cập nhật DV0071');
  assert.match(sent.at(-1), /DV0071 · Đang làm\n🔧 Lắp mạng[\s\S]*Nhập nội dung/);
  await say('Đã kéo xong dây tầng 2');
  assert.deepEqual(actions[1][1], { collection: 'jobs', id: 'DV0071', note: 'Mai Thành Đạt (Zalo): Đã kéo xong dây tầng 2' });
  await say('capnhat SC0030');
  await say('/viec');
  assert.equal(actions.length, 2, 'gõ lệnh khác thì không lưu');
  assert.match(sent.at(-1), /Việc của Mai Thành Đạt/);
});
