import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, parseUserMap } from '../src/server.js';
import { createLinking, renderPersist, findEmployee } from '../src/linking.js';

const state = {
  branches: [{ id: 'CN1' }], jobs: [], repairs: [], customers: [], products: [],
  employees: [
    { id: 'NV0002', name: 'Nguyễn Việt Hưng', role: 'Chủ tiệm', status: 'Đang hoạt động', profile: { phone: '0968000001' } },
    { id: 'NV0012', name: 'Mai Thành Đạt', role: 'Kỹ thuật viên', status: 'Đang hoạt động', email: 'thanhdt@x', profile: { phone: '0912000012' } },
    { id: 'NV0013', name: 'Lê Văn Tú', role: 'Kỹ thuật viên', status: 'Đang hoạt động', profile: { phone: '' } },
  ],
};

function setup(persistImpl) {
  const sent = [];
  const saved = [];
  const bot = { typing() {}, sendText: async (c, t) => sent.push({ c, t }) };
  const lthn = { getState: async () => ({ state }) };
  const users = parseUserMap('owner1234567890ab:NV0002,ktv0012abcdef12:NV0012');
  const persist = persistImpl || (async (v) => { saved.push(v); return true; });
  const linking = createLinking({ bot, users, persist, log: {} });
  const { processUpdate } = createApp({ bot, lthn, secret: 'x'.repeat(10), users, linking, log: {} });
  const say = (from, text, display_name = 'Tú Lê') => processUpdate({ message: { from: { id: from, display_name }, chat: { id: from }, text } });
  return { sent, saved, users, linking, say };
}

test('tìm nhân viên theo SĐT hồ sơ', () => {
  assert.equal(findEmployee(state, '0912.000.012')[0].id, 'NV0012');
  assert.equal(findEmployee(state, '+84912000012')[0].id, 'NV0012');
});

test('nhân viên lạ → quản lý nhận mã → /gan mã NV → liên kết và lưu', async () => {
  const { sent, saved, users, linking, say } = setup();
  await say('newbie0000000001', 'xin chào');
  const toNew = sent.find((x) => x.c === 'newbie0000000001').t;
  const code = toNew.match(/mã (\d{4})/)[1];
  const toOwner = sent.find((x) => x.c === 'owner1234567890ab');
  assert.match(toOwner.t, new RegExp(`/gan ${code} NV00xx`));
  assert.ok(!sent.some((x) => x.c === 'ktv0012abcdef12'), 'kỹ thuật viên không nhận yêu cầu');
  await say('ktv0012abcdef12', `/gan ${code} NV0013`);
  assert.match(sent.at(-1).t, /Chỉ quản lý/);
  await say('owner1234567890ab', `/gan ${code} tú`);
  assert.match(sent.find((x) => x.c === 'owner1234567890ab' && /Đã gán/.test(x.t)).t, /NV0013 Lê Văn Tú/);
  assert.match(sent.find((x) => x.c === 'newbie0000000001' && /✅/.test(x.t)).t, /NV0013/);
  assert.equal(users.get('newbie0000000001'), 'NV0013');
  assert.match(saved.at(-1), /newbie0000000001:NV0013/);
  assert.equal(linking.requests.size, 0);
  await say('newbie0000000001', '/viec');
  assert.match(sent.at(-1).t, /Việc của Lê Văn Tú/);
});

test('nhân viên nhắn SĐT → bot đoán sẵn, quản lý chỉ cần /gan mã', async () => {
  const { sent, users, say } = setup();
  await say('phone00000000001', 'hello');
  await say('phone00000000001', '0912 000 012');
  const toOwner = sent.filter((x) => x.c === 'owner1234567890ab').at(-1).t;
  assert.match(toOwner, /Có thể là: NV0012 Mai Thành Đạt/);
  const code = toOwner.match(/\/gan (\d{4})$/m)[1];
  await say('owner1234567890ab', `/gan ${code}`);
  assert.equal(users.get('phone00000000001'), 'NV0012');
  assert.ok(!users.has('ktv0012abcdef12'), 'Zalo cũ của NV0012 bị thay');
});

test('/lienket, /bogan, và báo khi chưa có RENDER_API_KEY', async () => {
  const { sent, users, say } = setup(async () => false);
  await say('owner1234567890ab', '/lienket');
  assert.match(sent.at(-1).t, /Đã liên kết \(2\)[\s\S]*NV0012 Mai Thành Đạt/);
  await say('owner1234567890ab', '/bogan NV0012');
  assert.match(sent.at(-1).t, /Đã bỏ liên kết NV0012[\s\S]*Chưa lưu vĩnh viễn[\s\S]*owner1234567890ab:NV0002$/);
  assert.equal(users.size, 1);
  await say('owner1234567890ab', '/bogan NV0002');
  assert.match(sent.at(-1).t, /chính mình/);
});

test('renderPersist gọi đúng Render API', async () => {
  let call;
  const p = renderPersist({ apiKey: 'k', serviceId: 'srv-1', fetchImpl: async (url, opt) => { call = { url, opt }; return new Response('{}'); } });
  assert.equal(await p('a:NV1'), true);
  assert.equal(call.url, 'https://api.render.com/v1/services/srv-1/env-vars/ZALO_USERS');
  assert.equal(call.opt.method, 'PUT'); assert.equal(call.opt.headers.Authorization, 'Bearer k');
  assert.deepEqual(JSON.parse(call.opt.body), { value: 'a:NV1' });
  assert.equal(await renderPersist({})('x'), false);
});
