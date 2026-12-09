// Nhắc trong nhóm Zalo các việc chưa được cập nhật trong N tiếng (mặc định 8).
// Thời gian trên LTHNShop lưu theo giờ Việt Nam, không kèm múi giờ ("2026-12-09T18:28").
import { lastUpdate, openJobs, openRepairs, index, shortName, cut, fmtTime } from './commands.js';

export function vnTime(s) {
  const t = String(s || '');
  if (!/^\d{4}-\d{2}-\d{2}/.test(t)) return NaN;
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(t)) return Date.parse(t);
  return Date.parse((t.length === 10 ? t + 'T00:00' : t) + '+07:00');
}

const isOnline = (j) => j.workMode === 'online' || /^OL/i.test(String(j.id));

export function staleItems(state, now = new Date(), hours = 8) {
  const limit = now.getTime() - hours * 3600e3;
  const pick = (arr, kind) => arr
    .map((x) => ({ x, kind, u: lastUpdate(x), t: vnTime(lastUpdate(x).at) }))
    .filter((e) => Number.isFinite(e.t) && e.t < limit)
    .sort((a, b) => a.t - b.t);
  const jobs = pick(openJobs(state), 'j');
  return {
    tc: jobs.filter((e) => !isOnline(e.x)),
    ol: jobs.filter((e) => isOnline(e.x)),
    sc: pick(openRepairs(state), 'r'),
  };
}

function ago(ms) {
  const h = Math.floor(ms / 3600e3);
  return h >= 48 ? `${Math.floor(h / 24)} ngày` : `${h} tiếng`;
}

export function staleReport(state, now = new Date(), hours = 8) {
  const ix = index(state);
  const g = staleItems(state, now, hours);
  const total = g.tc.length + g.ol.length + g.sc.length;
  if (!total) return null;
  const out = [`⏰ ${total} việc chưa cập nhật tình hình quá ${hours} tiếng. Nhờ người phụ trách cập nhật: capnhat <mã> <nội dung>`];
  const sections = [['🛠 Thi công', g.tc], ['🌐 Online', g.ol], ['💻 Sửa chữa', g.sc]];
  for (const [title, list] of sections) {
    if (!list.length) continue;
    out.push(`\n${title} (${list.length}):`);
    for (const { x, kind, u, t } of list) {
      const what = kind === 'r' ? (x.device || x.issue || '') : (x.name || x.type || '');
      const c = ix.cust.get(x.customer);
      const who = x.assignee ? shortName(ix, x.assignee) : 'chưa giao';
      out.push(`\n• ${x.id} ${cut(what, 32)} · ${x.status} · ${who}` +
        (c ? `\n  👤 ${cut([c.name, c.phone].filter(Boolean).join(' · '), 50)}` : '') +
        `\n  ↳ ${ago(now.getTime() - t)} chưa cập nhật (lần cuối ${fmtTime(u.at)}${u.note ? ': ' + cut(u.note, 40) : ''})`);
    }
  }
  return out.join('\n');
}
