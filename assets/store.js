// Talks to the family database. The key below is the public browser key: on its own it opens nothing, every call also needs the family code.
export const PREVIEW = false;
const URL_ = 'https://c--98128903-1da0-43db-9592-a2fa08841163-prod.lovable.cloud', KEY = 'sb_publishable_NBUbIwjzsYq83cotOFx-Yw_fK2F2K0p';
async function rpc(fn, body) {
  let r; try { r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', keepalive: true, headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw new Error('No connection. Check your signal and try again.'); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.code === 'P0001' ? j.message : 'That did not go through. Try again in a minute.');
  if (j?.error) throw new Error(j.error);
  return j;
}
export const call = (code, action, p) => rpc('family_api', { code, action, p });
export const askCode = (name, email) => rpc('family_request_code', { name, email }).then(flush);
// The mail, text and card payment service. It only sends what the database has already queued.
const SERVER = 'https://brow-family-event-hub.lovable.app';
let t; export function flush() { if (!SERVER) return; clearTimeout(t); t = setTimeout(() => fetch(`${SERVER}/api/public/send`, { method: 'POST' }).catch(() => {}), 2500); }
export async function pay(p) {
  let r; try { r = await fetch(`${SERVER}/api/public/pay`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) }); } catch { throw new Error('No connection. Check your signal and try again.'); }
  const j = await r.json().catch(() => null); if (!j?.url || !/^https:\/\/checkout\.stripe\.com\//.test(j.url)) throw new Error(j?.error || 'Card payments are not available right now. Pledge and pay later.');
  return j.url;
}
