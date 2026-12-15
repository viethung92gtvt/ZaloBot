// Máy chủ Webhook cho Zalo Bot trợ lý LTHNShop. Node.js >= 18, không cần thư viện ngoài.
import http from 'node:http';
import crypto from 'node:crypto';
import { ZaloBot } from './zalo.js';
import { LthnClient } from './lthn.js';
import { handle, todayVN, reminderFor, fold } from './commands.js';
import { staleReport } from './stale.js';
import { parseJob, previewJob, createJob, customerInfo, splitCmd, KINDS } from './jobs.js';
import { createLinking, renderPersist } from './linking.js';
import { checkTarget, brief, noteFor, saveProgress, parseUpdate, isUpdateCmd } from './progress.js';

// ZALO_USERS="zaloId1:NV0005,zaloId2:NV0012"
export function parseUserMap(s) {
  const m = new Map();
  for (const pair of String(s || '').split(/[,;\n]/)) {
    const [z, nv] = pair.split(':').map((x) => (x || '').trim());
    if (z && nv) m.set(z, nv.toUpperCase());
  }
  return m;
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Bỏ phần @nhắc tên bot (trong nhóm Zalo, mỗi tin gửi bot đều bắt đầu bằng "@Tên bot").
const BOT_NAMES = [process.env.BOT_DISPLAY_NAME, 'Bot Notification LaptopHN'].filter(Boolean);
export function cleanText(text, names = BOT_NAMES) {
  let t = String(text || '');
  for (const n of names) {
    const esc = n.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    t = t.replace(new RegExp(`@${esc}[\\s,:]*`, 'gi'), '');
  }
  t = t.trim();
  const slash = t.indexOf('/');
  if (t.startsWith('@') && slash > 0) return t.slice(slash);
  return t;
}

// Chỉ nhận lệnh gửi riêng do LTHNShop ký. Không dùng nhóm làm nơi nhận dự phòng.
const hrPublicKey = crypto.createPublicKey({key:Buffer.from('MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEU76OJS9rTmp9GJ/oQLOIDzme7YsFIuR63AF2hn/LAqAEYqfB2wrb2/7X0xxKp+fyVjfBanX/YMGS4iF0GxVE8A==','base64'),format:'der',type:'spki'});
const ctvCodes = new Map();
const hrNonces = new Map();
export async function deliverPrivateHR(raw, signature, bot, users, groupId, now=Date.now()) {
  if (!crypto.verify('sha256',Buffer.from(raw),{key:hrPublicKey,dsaEncoding:'ieee-p1363'},Buffer.from(signature||'','base64'))) throw Error('signature');
  const {issued,nonce,action,employees,document,job}=JSON.parse(raw);
  if (!Number.isSafeInteger(issued)||Math.abs(issued-now)>90000||!nonce||!['check','publish','test','assignment','ctv'].includes(action)||
      !Array.isArray(employees)||employees.length>500||hrNonces.has(nonce)) throw Error('invalid');
  if(action==='assignment' && (!['repairs','jobs','online-jobs'].includes(job?.module) ||
      !job.id || typeof job.summary!=='string' || !job.summary || job.summary.length>1500)) throw Error('invalid');
  for(const [key,until] of hrNonces) if(until<now) hrNonces.delete(key);
  hrNonces.set(nonce,issued+90000);
  if(action==='ctv'){
    const {code,messages=[],staff=[],text}=JSON.parse(raw);
    if(code){
      const saved=ctvCodes.get(code);
      ctvCodes.delete(code);
      return {nonce,chat:saved&&saved.until>now?saved.chat:null};
    }
    const notices=messages.slice(0,20).map(m=>({...m,path:'ctv'}));
    for(const id of new Set(staff)){
      const matches=[...users].filter(([chat,n])=>n===id&&String(chat)!==String(groupId||''));
      if(matches.length===1)notices.push({chat:matches[0][0],text,path:'ctv-admin'});
    }
    const result=[];
    for(const item of notices){
      if(!item.chat||String(item.chat)===String(groupId||''))continue;
      try{
        await bot.sendText(item.chat,'LaptopHN · Cộng tác viên\n'+item.text+'\nhttps://laptophn.vn/'+item.path);
        result.push(true);
      }catch{result.push(false)}
    }
    return {nonce,result};
  }
  const result=[],seen=new Set();
  for (const {id,name} of employees) {
    if(!id||seen.has(id))continue;
    seen.add(id);
    const matches=[...users].filter(([z,n])=>n===id&&z&&String(z)!==String(groupId||''));
    let status=matches.length>1?'ambiguous':matches.length?'linked':'unlinked';
    if(status==='linked'&&action!=='check'){
      const chat=matches[0][0];
      const text=action==='assignment'?
        '📌 LTHNShop · Việc mới được giao\nXin chào '+name+'!\n'+job.summary+
        '\nXem chi tiết: https://lthnshop.viethung92gtvt.chatgpt.site/#'+job.module+'='+encodeURIComponent(job.id):
        action==='test'?'Xin chào '+name+'! Đây là tin thử kết nối Zalo Bot cá nhân của LTHNShop.':
        '📄 LTHNShop · Văn bản nhân sự\nXin chào '+name+'!\nBạn có văn bản mới ('+document.id+').'+
        (document.title?'\n'+document.title:'')+'\nĐăng nhập để xem tại https://lthnshop.viethung92gtvt.chatgpt.site/#hr-documents';
      if (users.get(chat)!==id) status='unlinked';
      else try {await bot.sendText(chat,text);status='accepted';}catch{status='error';}
    }
    result.push({id,status});
  }
  return {nonce,result};
}

export function createApp({ bot, lthn, secret, users, reminder = null, linking = null, stale = null, log = console, now = () => new Date(),
  jobRoles = new Set(['Quản lý', 'Tổng quản', 'Chủ tiệm']) }) {
  // Tạo job: /taojob [suachua|online] → xem trước → OK để tạo. Bản nháp giữ 15 phút cho từng người.
  const pending = new Map();
  const fieldsOf = (kind) => KINDS[kind].fields;
  const ask = (kind, i, extra = '') => {
    const F = fieldsOf(kind);
    return `${extra}${i + 1}/${F.length}. ${F[i][1]}?${!F[i][2] ? ' (- để bỏ qua, XONG để tạo luôn)' : ''}`;
  };
  const textOf = (kind, values) => fieldsOf(kind).map((_, i) => values[i] ?? '-').join('\n');
  const parseOf = (kind, values, ctx) => parseJob(textOf(kind, values), ctx.state, ctx.me, ctx.now, { positional: true, kind });

  // Xem trước, hoặc chuyển sang hỏi lại đúng những thông tin bot chưa hiểu.
  function preview(key, ctx, kind, values) {
    const F = fieldsOf(kind);
    const { draft, errors, fieldErrors } = parseOf(kind, values, ctx);
    if (errors.length) {
      const queue = F.map(([f], i) => (fieldErrors[f] ? i : -1)).filter((i) => i >= 0);
      if (!queue.length) { pending.delete(key); return `Chưa tạo được ${KINDS[kind].title}:\n• ${errors.join('\n• ')}`; }
      queue.forEach((i) => { values[i] = undefined; });
      pending.set(key, { kind, values, queue, at: Date.now() });
      return ask(kind, queue[0], `Bot chưa hiểu một số thông tin:\n• ${queue.map((i) => fieldErrors[F[i][0]]).join('\n• ')}\n\nNhập lại `);
    }
    pending.set(key, { draft, kind, at: Date.now() });
    return previewJob(draft, ctx.state);
  }

  // Cập nhật tình hình: "capnhat SC0030 nội dung" lưu ngay; "capnhat SC0030" thì hỏi nội dung.
  async function updateFlow(text, ctx, chatId) {
    const key = `cn|${chatId}|${ctx.zaloId}`;
    const t = fold(text);
    if (isUpdateCmd(text)) {
      const { code, text: body } = parseUpdate(text);
      const hit = checkTarget(ctx.state, ctx.me, code);
      if (hit.error) return hit.error;
      if (!body) {
        pending.set(key, { ...hit, at: Date.now() });
        return `📝 ${brief(ctx.state, hit.record)}\nNhập nội dung cập nhật tình hình (HỦY để bỏ):`;
      }
      return save(hit, body, ctx);
    }
    const p = pending.get(key);
    if (!p || Date.now() - p.at > 15 * 60e3) { pending.delete(key); return null; }
    pending.delete(key);
    if (/^(huy|thoi|cancel)$/.test(t)) return 'Đã hủy cập nhật.';
    if (text.trim().startsWith('/')) return null; // gõ lệnh khác thì bỏ qua bước cập nhật
    return save(p, text, ctx);
  }
  async function save({ collection, record }, body, ctx) {
    await saveProgress(lthn, collection, record.id, noteFor(ctx.me, body));
    log.info?.(`[cập nhật] ${ctx.me.id} → ${record.id}`);
    return `✅ Đã cập nhật tình hình ${brief(ctx.state, record)}\n📝 ${body.trim().slice(0, 300)}`;
  }

  async function jobFlow(text, ctx, chatId) {
    const key = `${chatId}|${ctx.zaloId}`;
    const t = fold(text);
    const cmd = splitCmd(text);
    if (cmd) {
      const { kind, body } = cmd;
      if (!jobRoles.has(ctx.me.role)) return `Vai trò "${ctx.me.role}" chưa được phép tạo ${KINDS[kind].title} qua bot.`;
      if (!body) {
        // Hỏi lần lượt từng thông tin
        pending.set(key, { kind, values: [], queue: fieldsOf(kind).map((_, i) => i), seq: true, at: Date.now() });
        return ask(kind, 0, `Tạo ${KINDS[kind].title} mới (nhắn HỦY để dừng).\n`);
      }
      // Một tin nhiều dòng: đổi về danh sách giá trị theo thứ tự
      const { fields } = parseJob(text, ctx.state, ctx.me, ctx.now, { kind });
      const values = fieldsOf(kind).map(([f]) => fields[f]);
      return preview(key, ctx, kind, values);
    }
    const w = pending.get(key);
    if (w?.queue && Date.now() - w.at <= 15 * 60e3) {
      const { kind } = w;
      const F = fieldsOf(kind);
      if (/^(huy|thoi|cancel)$/.test(t)) { pending.delete(key); return `Đã hủy tạo ${KINDS[kind].title}.`; }
      w.at = Date.now();
      const ci = F.findIndex(([f]) => f === 'customer');
      if (/^sai( khach)?$/.test(t) && w.values[ci] !== undefined) {
        // Nhập lại khách hàng
        w.values[ci] = undefined;
        if (w.queue[0] !== ci) w.queue.unshift(ci);
        return ask(kind, ci, 'Nhập lại ');
      }
      const i = w.queue[0];
      const [field, label, required] = F[i];
      if (/^(xong|het|tao luon)$/.test(t)) {
        if (F.every(([, , req], j) => !req || w.values[j] !== undefined)) return preview(key, ctx, kind, w.values);
        return ask(kind, i, 'Còn thiếu thông tin bắt buộc.\n');
      }
      const value = field === 'note' ? text.trim() : text.replace(/\n+/g, ' ').trim();
      const skip = /^[-–—.]$/.test(value);
      if (!value) return ask(kind, i, `${label} là bắt buộc.\n`);
      w.values[i] = skip ? undefined : value;
      const { draft, fieldErrors } = parseOf(kind, w.values, ctx);
      if (required && skip && fieldErrors[field]) return ask(kind, i, `${label} là bắt buộc.\n`);
      if (fieldErrors[field]) { w.values[i] = undefined; return ask(kind, i, `Bot chưa hiểu: ${fieldErrors[field]}\nNhập lại `); }
      if (required && skip) w.values[i] = '-';
      w.queue.shift();
      let extra = '';
      if (field === 'customer' && draft.customer) {
        extra = `${customerInfo(draft.customer, ctx.state)}\n${kind === 'tc' && draft.customer.id && draft.address ? 'Ở bước địa chỉ, nhắn - để dùng địa chỉ trên. ' : ''}Sai khách thì nhắn SAI để nhập lại.\n\n`;
      }
      if (w.queue.length) return ask(kind, w.queue[0], extra);
      return extra + preview(key, ctx, kind, w.values);
    }
    const p = pending.get(key);
    if (!p || !p.draft || Date.now() - p.at > 15 * 60e3) { pending.delete(key); return null; }
    if (/^(ok|oke|okay|dong y|tao|xac nhan|co|yes|y)$/.test(t)) {
      pending.delete(key);
      const r = await createJob(lthn, p.draft);
      log.info?.(`[job] ${ctx.me.id} tạo ${r.id}`);
      return `✅ Đã tạo ${KINDS[p.kind || 'tc'].title} ${r.id}: ${p.draft.name || p.draft.device}\nXem chi tiết: /phieu ${r.id}`;
    }
    if (/^(huy|thoi|khong|no|cancel)$/.test(t)) { pending.delete(key); return 'Đã hủy bản nháp.'; }
    return null;
  }

  // nhomnhac: đặt nhóm này làm nơi bot nhắc việc chưa cập nhật; chuacapnhat: xem ngay danh sách.
  async function groupCmd(text, ctx, msg) {
    const t = fold(text);
    if (/^\/?((viec |cac viec )?(chua cap nhat|lau chua cap nhat)|chuacapnhat|ccn)$/.test(t.replace(/[?.!]+$/, ''))) {
      const h = stale?.staleHours ?? 8;
      return staleReport(ctx.state, ctx.now, h) || `👍 Mọi việc đều đã được cập nhật trong ${h} tiếng qua.`;
    }
    const m = t.match(/^\/?nhom ?nhac\b\s*(.*)$/);
    if (!m) return null;
    if (!stale) return 'Chức năng nhắc nhóm chưa bật.';
    if (!['Quản lý', 'Tổng quản', 'Chủ tiệm'].includes(ctx.me.role)) return 'Chỉ quản lý mới đặt được nhóm nhắc việc.';
    const arg = m[1].trim();
    if (/^(tat|off|huy|bo)$/.test(arg)) {
      stale.group.id = '';
      return 'Đã tắt nhắc việc chưa cập nhật trong nhóm.' + (await stale.save(''));
    }
    if (arg) {
      const g = stale.group.id;
      return g ? `Nhóm nhắc việc hiện tại: ${g}. Giờ kiểm tra: ${stale.hoursText()}.` : 'Chưa đặt nhóm nhắc việc. Vào nhóm và nhắn: @bot nhomnhac';
    }
    const chatId = msg.chat?.id;
    if (!chatId || chatId === msg.from?.id || msg.chat?.chat_type === 'PRIVATE') return 'Hãy gõ lệnh này trong nhóm Zalo cần nhận nhắc việc (nhắc tên bot: @bot nhomnhac).';
    stale.group.id = chatId;
    return `✅ Đã đặt nhóm này nhận nhắc các việc chưa cập nhật quá ${stale.staleHours} tiếng, lúc ${stale.hoursText()} hằng ngày.` +
      '\nXem ngay: chuacapnhat · Tắt: nhomnhac tat' + (await stale.save(chatId));
  }

  async function processUpdate(update) {
    const msg = update?.message || update?.result?.message;
    if (!msg || typeof msg.text !== 'string') return;
    const zaloId = msg.from?.id;
    const chatId = msg.chat?.id;
    if (!zaloId || !chatId || msg.from?.is_bot) return;
    if(/^\/?ctv$/i.test(msg.text.trim())){
      if(String(chatId)!==String(zaloId)&&msg.chat?.chat_type!=='PRIVATE')return;
      for(const [key,v] of ctvCodes)if(v.until<Date.now()||v.chat===chatId)ctvCodes.delete(key);
      const code=crypto.randomBytes(8).toString('hex');
      ctvCodes.set(code,{chat:chatId,until:Date.now()+600000});
      await bot.sendText(chatId,'Mã liên kết CTV (10 phút): '+code+'\nChỉ nhập tại LTHNShop → Cộng tác viên → Tài khoản. Không chia sẻ mã này.');
      return;
    }
    const nv = users.get(zaloId);
    let reply;
    try {
      let ctx = { zaloId, me: null, state: null, now: now() };
      if (!nv && linking) {
        const data = await lthn.getState();
        reply = await linking.onUnknown(msg, data.state);
      } else if (nv) {
        bot.typing(chatId);
        const data = await lthn.getState();
        const me = (data.state.employees || []).find((e) => e.id === nv);
        ctx = { ...ctx, state: data.state, me: me || null };
        if (!me) log.warn?.(`[bot] ${nv} được cấu hình nhưng không có trong LTHNShop`);
      }
      if (reply === undefined) {
        reply = ctx.me ? await groupCmd(cleanText(msg.text), ctx, msg) : null;
        if (reply === null && ctx.me && linking) reply = await linking.onAdmin(cleanText(msg.text), ctx.me, ctx.state);
        if (reply === null && ctx.me) reply = await updateFlow(cleanText(msg.text), ctx, chatId);
        if (reply === null && ctx.me) reply = await jobFlow(cleanText(msg.text), ctx, chatId);
        if (reply === null) reply = handle(cleanText(msg.text), ctx);
      }
    } catch (err) {
      log.error?.('[bot] lỗi xử lý:', err.message);
      reply = `Xin lỗi, chưa thực hiện được: ${err.message}. Vui lòng thử lại sau ít phút.`;
    }
    log.info?.(`[bot] ${nv || 'chưa liên kết'} (${zaloId}): ${msg.text.slice(0, 60)}`);
    await bot.sendText(chatId, reply);
  }

  const server = http.createServer((req, res) => {
    if(req.method==='POST'&&req.url==='/lthn/hr-private'){
      res.setHeader('Cache-Control','no-store');
      if(!req.headers['x-lthn-signature']){res.writeHead(403);return res.end();}
      let raw='';req.setEncoding('utf8');
      req.on('data',chunk=>{raw+=chunk;if(raw.length>100000)req.destroy();});
      req.on('end',async()=>{
        try{
          const out=await deliverPrivateHR(raw,req.headers['x-lthn-signature'],bot,users,stale?.group?.id);
          res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(out));
        }catch{res.writeHead(403);res.end();}
      });
      return;
    }
    if (req.method === 'GET' && (req.url === '/' || req.url === '/health')) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('LTHNShop Zalo Bot đang chạy');
    }
    if (req.url.split('?')[0] === '/cron/remind') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
      reminder?.tick().catch(() => {});
      stale?.tick().catch(() => {});
      return;
    }
    if (req.method !== 'POST' || req.url.split('?')[0] !== '/webhook') {
      res.writeHead(404); return res.end();
    }
    if (!safeEqual(req.headers['x-bot-api-secret-token'], secret)) {
      log.warn?.('[bot] từ chối request sai secret token');
      res.writeHead(401); return res.end();
    }
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on('end', () => {
      // Trả 200 ngay để Zalo không gửi lại, xử lý sau.
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
      let update = null;
      try { update = JSON.parse(body); } catch { return; }
      processUpdate(update).catch((e) => log.error?.('[bot] gửi trả lời lỗi:', e.message));
    });
  });

  return { server, processUpdate };
}

// ===== Nhắc việc tự động =====
// REMIND_HOURS="8,14,17" (giờ Việt Nam). Mỗi khung giờ chỉ gửi 1 lần.
// Render gói Free ngủ khi không có truy cập, nên ngoài bộ hẹn giờ nội bộ còn có
// endpoint /cron/remind để GitHub Actions gọi đánh thức đúng giờ.
// Gọi endpoint ngoài giờ hẹn hoặc gọi lại lần 2 sẽ không gửi gì (chống spam).
export function parseHours(s) {
  return [...new Set(String(s || '').split(/[,; ]+/).map(Number).filter((h) => Number.isInteger(h) && h >= 0 && h <= 23))].sort((a, b) => a - b);
}

// Khung giờ đang mở: giờ hẹn h gần nhất mà hiện tại nằm trong [h:00, h:00 + windowMinutes).
export function dueSlot(hours, now = new Date(), windowMinutes = 120) {
  const vn = new Date(now.getTime() + 7 * 3600e3);
  const mins = vn.getUTCHours() * 60 + vn.getUTCMinutes();
  const h = [...hours].reverse().find((x) => x * 60 <= mins && mins - x * 60 < windowMinutes);
  return h === undefined ? null : `${todayVN(now)}@${h}`;
}

export function createReminder({ bot, lthn, users, hours, staleHours = 8, log = console, now = () => new Date() }) {
  const sent = new Set();
  let running = false;
  async function sendAll() {
    const data = await lthn.getState({ fresh: true });
    let count = 0;
    for (const [zaloId, nv] of users) {
      const me = (data.state.employees || []).find((e) => e.id === nv);
      if (!me || (me.status && me.status !== 'Đang hoạt động')) continue;
      const text = reminderFor(data.state, me, now(), staleHours);
      if (!text) continue;
      try { await bot.sendText(zaloId, text); count++; } catch (e) { log.warn?.(`[nhắc việc] ${nv}: ${e.message}`); }
    }
    return count;
  }
  // Bộ hẹn giờ nội bộ chỉ gửi trong 15 phút đầu (để khởi động lại/deploy giữa giờ không gửi lặp);
  // lời gọi /cron/remind từ GitHub Actions được chấp nhận trong 2 tiếng vì lịch GitHub hay trễ.
  async function tick({ windowMinutes = 120 } = {}) {
    const slot = dueSlot(hours, now(), windowMinutes);
    if (!slot || sent.has(slot) || running) return { slot, sent: false };
    running = true;
    sent.add(slot);
    try {
      const n = await sendAll();
      log.info?.(`[nhắc việc] khung ${slot}: đã gửi ${n} tin`);
      return { slot, sent: true, count: n };
    } catch (e) {
      sent.delete(slot);
      log.error?.('[nhắc việc] lỗi:', e.message);
      return { slot, sent: false, error: e.message };
    } finally { running = false; }
  }
  // Khởi động lại giữa khung giờ (deploy) thì coi khung đó đã gửi, tránh gửi lặp cho mọi người.
  // Bot được cron-job.org gọi 10 phút/lần nên không ngủ; khởi động trong 15 phút đầu vẫn gửi bình thường.
  function skipStartedSlot() {
    const slot = dueSlot(hours, now(), 120);
    if (slot && !dueSlot(hours, now(), 15)) { sent.add(slot); return slot; }
    return null;
  }
  return { tick, sendAll, sent, skipStartedSlot };
}

// ===== Nhắc nhóm các việc chưa cập nhật =====
// STALE_HOURS=8 (số tiếng không cập nhật), STALE_CHECK_HOURS="9,17" (giờ VN gửi vào nhóm),
// REMIND_GROUP_ID = chat id của nhóm (đặt bằng lệnh "nhomnhac" trong nhóm).
export function createStaleNotifier({ bot, lthn, groupId = '', checkHours, staleHours = 8, persist = null, log = console, now = () => new Date() }) {
  const group = { id: groupId };
  const sent = new Set();
  let running = false;
  const hoursText = () => checkHours.map((h) => h + 'h').join(', ') || '(chưa đặt giờ)';
  async function save(value) {
    if (!persist) return '\n⚠️ Chưa có RENDER_API_KEY nên cài đặt này mất khi bot khởi động lại. Thêm biến REMIND_GROUP_ID trên Render để giữ lâu dài' + (value ? `: ${value}` : '.');
    try { await persist(value); return '\n(Đã lưu vào cấu hình Render.)'; } catch (e) { return `\n⚠️ Chưa lưu được vào Render: ${e.message}`; }
  }
  async function sendNow() {
    if (!group.id) return false;
    const data = await lthn.getState({ fresh: true });
    const text = staleReport(data.state, now(), staleHours);
    if (!text) return false;
    await bot.sendText(group.id, text);
    return true;
  }
  async function tick({ windowMinutes = 120 } = {}) {
    if (!group.id) return { sent: false };
    const slot = dueSlot(checkHours, now(), windowMinutes);
    if (!slot || sent.has(slot) || running) return { slot, sent: false };
    running = true;
    sent.add(slot);
    try {
      const ok = await sendNow();
      log.info?.(`[nhắc nhóm] khung ${slot}: ${ok ? 'đã gửi' : 'không có việc trễ cập nhật'}`);
      return { slot, sent: ok };
    } catch (e) {
      sent.delete(slot);
      log.error?.('[nhắc nhóm] lỗi:', e.message);
      return { slot, sent: false, error: e.message };
    } finally { running = false; }
  }
  function skipStartedSlot() {
    const slot = dueSlot(checkHours, now(), 120);
    if (slot && !dueSlot(checkHours, now(), 15)) { sent.add(slot); return slot; }
    return null;
  }
  return { group, tick, sendNow, save, staleHours, hoursText, sent, skipStartedSlot };
}

function env(name, required = true) {
  const v = process.env[name];
  if (required && !v) { console.error(`Thiếu biến môi trường ${name}`); process.exit(1); }
  return v;
}

async function main() {
  const bot = new ZaloBot({ token: env('ZALO_BOT_TOKEN') });
  const arg = process.argv[2];
  if (arg === 'set-webhook') {
    const url = process.argv[3] || env('PUBLIC_URL').replace(/\/+$/, '') + '/webhook';
    console.log(JSON.stringify(await bot.setWebhook(url, env('WEBHOOK_SECRET')), null, 2));
    return;
  }
  if (arg === 'webhook-info') { console.log(JSON.stringify(await bot.getWebhookInfo(), null, 2)); return; }
  if (arg === 'delete-webhook') { console.log(JSON.stringify(await bot.deleteWebhook(), null, 2)); return; }
  if (arg === 'me') { console.log(JSON.stringify(await bot.getMe(), null, 2)); return; }

  const secret = env('WEBHOOK_SECRET');
  if (secret.length < 8) { console.error('WEBHOOK_SECRET phải dài 8–256 ký tự'); process.exit(1); }
  const lthn = new LthnClient({
    baseUrl: process.env.LTHN_BASE_URL || 'https://lthnshop.viethung92gtvt.chatgpt.site',
    username: env('LTHN_USERNAME'),
    password: env('LTHN_PASSWORD'),
    ttlSeconds: Number(process.env.STATE_TTL_SECONDS || 60),
  });
  const users = parseUserMap(process.env.ZALO_USERS);
  const hours = parseHours(process.env.REMIND_HOURS ?? '8,14,17');
  const reminder = createReminder({ bot, lthn, users, hours, staleHours: Number(process.env.STALE_HOURS || 8) });
  const jobRoles = new Set((process.env.JOB_CREATOR_ROLES || 'Quản lý,Tổng quản,Chủ tiệm').split(',').map((x) => x.trim()).filter(Boolean));
  const persist = renderPersist({ apiKey: process.env.RENDER_API_KEY, serviceId: process.env.RENDER_SERVICE_ID });
  const linking = createLinking({ bot, users, persist });
  if (!process.env.RENDER_API_KEY) console.log('Chưa có RENDER_API_KEY: lệnh /gan chỉ có hiệu lực tới lần khởi động lại');
  const stale = createStaleNotifier({
    bot, lthn,
    groupId: process.env.REMIND_GROUP_ID || '',
    checkHours: parseHours(process.env.STALE_CHECK_HOURS ?? '9,17'),
    staleHours: Number(process.env.STALE_HOURS || 8),
    persist: process.env.RENDER_API_KEY
      ? renderPersist({ apiKey: process.env.RENDER_API_KEY, serviceId: process.env.RENDER_SERVICE_ID, key: 'REMIND_GROUP_ID' })
      : null,
  });
  console.log(stale.group.id ? `Nhắc nhóm việc chưa cập nhật lúc ${stale.hoursText()}` : 'Chưa đặt nhóm nhắc việc (gõ "nhomnhac" trong nhóm)');
  setInterval(() => stale.tick({ windowMinutes: 15 }), 60e3);
  for (const [name, r] of [['nhắc việc', reminder], ['nhắc nhóm', stale]]) {
    const slot = r.skipStartedSlot();
    if (slot) console.log(`[${name}] khởi động giữa khung ${slot}: coi như đã gửi, không gửi lặp`);
  }
  const { server } = createApp({ bot, lthn, secret, users, reminder, linking, stale, jobRoles });
  const port = Number(process.env.PORT || 3000);
  server.listen(port, () => console.log(`Zalo Bot LTHNShop lắng nghe cổng ${port}, ${users.size} người dùng đã liên kết`));
  if (hours.length) {
    console.log(`Nhắc việc lúc ${hours.map((h) => h + 'h').join(', ')} (giờ VN)`);
    setInterval(() => reminder.tick({ windowMinutes: 15 }), 60e3);
  }
  lthn.getState().then(() => console.log('Đã kết nối LTHNShop')).catch((e) => console.error(e.message));

  // Tự đăng ký Webhook khi khởi động (Render cấp sẵn RENDER_EXTERNAL_URL).
  const publicUrl = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;
  if (publicUrl && process.env.AUTO_SET_WEBHOOK !== 'false') {
    const url = publicUrl.replace(/\/+$/, '') + '/webhook';
    bot.getMe()
      .then((me) => console.log(`Token hợp lệ, bot: ${me?.account_name || me?.id}`))
      .catch((e) => console.error('Kiểm tra token (getMe) lỗi:', e.message))
      .then(() => bot.setWebhook(url, secret))
      .then((r) => console.log(`Đã đăng ký Webhook ${url}`, JSON.stringify(r?.verification || r || {})))
      .catch((e) => console.error('Đăng ký Webhook lỗi:', e.message));
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e.message); process.exit(1); });
