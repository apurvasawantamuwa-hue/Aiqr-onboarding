// Gives an owner a short-lived upload link for one file on his own order, after checking his setup token.
import { createClient } from 'npm:@supabase/supabase-js@2';

const ORIGINS = ['https://apurvasawantamuwa-hue.github.io', 'http://localhost:4173'];
const KINDS = ['logo', 'banner', 'catalogue', 'menu'];
const EXT = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', pdf: 'application/pdf' } as Record<string, string>;
const MAX = 10 * 1024 * 1024;
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false }, db: { schema: 'aiqr' } });

const cors = (req: Request) => {
  const o = req.headers.get('origin') ?? '';
  return { 'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0], 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type', 'Vary': 'Origin' };
};
const reply = (req: Request, status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== 'POST') return reply(req, 405, { ok: false, error: 'POST only' });
  let b: any; try { b = await req.json(); } catch { return reply(req, 400, { ok: false, error: 'bad json' }); }
  const ext = String(b?.filename ?? '').split('.').pop()?.toLowerCase() ?? '';
  if (!KINDS.includes(b?.kind) || !EXT[ext] || !(Number(b?.size) > 0 && Number(b.size) <= MAX)) {
    return reply(req, 400, { ok: false, error: 'Use a PNG, JPG, WebP or PDF under 10 MB.' });
  }
  const token = String(b?.token ?? '');
  const { data: order } = await db.from('orders').select('id, step').eq('setup_token', token).maybeSingle();
  if (!order || token.length !== 43 || ['lead', 'live', 'closed', 'cancelled'].includes(order.step)) {
    return reply(req, 403, { ok: false, error: 'link expired' });
  }
  const path = `${order.id}/${b.kind}-${Date.now()}.${ext}`;
  const { data, error } = await db.storage.from('aiqr-order-files').createSignedUploadUrl(path);
  if (error) return reply(req, 500, { ok: false, error: 'could not prepare upload' });
  // recorded now; the page uploads straight after. A failed upload leaves a path that boards show as a broken link.
  await db.from('order_files').insert({ order_id: order.id, kind: b.kind, path, uploaded_by: 'owner' });
  const { data: s } = await db.from('order_setup').select('data').eq('order_id', order.id).maybeSingle();
  await db.from('order_setup').upsert({ order_id: order.id, data: { ...(s?.data ?? {}), [b.kind]: path } });
  return reply(req, 200, { ok: true, uploadUrl: data.signedUrl, token: data.token, path, contentType: EXT[ext] });
});
