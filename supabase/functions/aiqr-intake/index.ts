// Public endpoint for the onboarding page: leads and anonymous screen events.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { validateLead, validateEvent, repeatAction } from './validate.js';

const ORIGINS = ['https://apurvasawantamuwa-hue.github.io', 'http://localhost:4173'];
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false }, db: { schema: 'aiqr' } });

function cors(req: Request) {
  const origin = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    'Vary': 'Origin',
  };
}
const reply = (req: Request, status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== 'POST') return reply(req, 405, { ok: false, error: 'POST only' });
  let body: any;
  try { body = await req.json(); } catch { return reply(req, 400, { ok: false, error: 'bad json' }); }

  // per-address limit (stored as a hash): 20 leads and 300 screen events an hour, enough for a busy shop's shared wifi
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  const ipHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('aiqr:' + ip))),
    (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
  const hourAgo = new Date(Date.now() - 3600e3).toISOString();
  const isLead = body?.type === 'lead';
  const ipQuery = db.from('intake_log').select('at', { count: 'exact', head: true }).eq('ip_hash', ipHash).gte('at', hourAgo);
  const { count: ipCount } = await (isLead ? ipQuery.not('phone', 'is', null) : ipQuery.is('phone', null));
  if ((ipCount ?? 0) >= (isLead ? 20 : 300)) return reply(req, 429, { ok: false, error: 'too many submissions' });

  if (body?.type === 'scene') {
    const v = validateEvent(body);
    if (!v.ok) return reply(req, 400, v);
    await db.from('intake_log').insert({ ip_hash: ipHash });
    const { error } = await db.from('page_events').insert({ screen: v.screen, source: v.source });
    return error ? reply(req, 500, { ok: false, error: 'save failed' }) : reply(req, 200, { ok: true });
  }

  if (body?.type !== 'lead') return reply(req, 400, { ok: false, error: 'unknown type' });
  const v = validateLead(body);
  if (!v.ok) return reply(req, 400, v);
  const l = v.lead;

  // rate limit: 5 submissions per phone per hour
  const { count } = await db.from('intake_log').select('phone', { count: 'exact', head: true }).eq('phone', l.phone).gte('at', hourAgo);
  if ((count ?? 0) >= 5) return reply(req, 429, { ok: false, error: 'too many submissions' });
  await db.from('intake_log').insert({ phone: l.phone, ip_hash: ipHash });

  // partner link: refuse when that partner's site is not live, its trial is off, or the package is not on sale there
  if (l.source.startsWith('partner:')) {
    if (l.addons.length) return reply(req, 409, { ok: false, error: 'addons_not_sold' }); // partners sell packages only
    const { data: refusal, error: e0 } = await db.rpc('partner_signup_check', { p_source: l.source, p_choice: l.choice });
    if (e0) return reply(req, 500, { ok: false, error: 'save failed' });
    if (refusal) return reply(req, 409, { ok: false, error: refusal });
  }

  // one free trial per phone number, ever
  if (l.choice === 'trial') {
    const { data: used } = await db.from('orders').select('id').eq('phone', l.phone).eq('trial_used', true).limit(1).maybeSingle();
    if (used) return reply(req, 409, { ok: false, error: 'trial_used' });
  }

  // repeat signup within 30 days: update while still a lead, note it while in progress, new order after cancel/close
  const monthAgo = new Date(Date.now() - 30 * 86400e3).toISOString();
  const { data: existing } = await db.from('orders').select('id, step').eq('phone', l.phone).gte('created_at', monthAgo)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();

  const fields = { shop: l.shop, city: l.city, lang: l.lang, plan_choice: l.choice, roi: l.roi, addons: l.addons };
  let error, orderId: string | undefined;
  const action = repeatAction(existing?.step);
  if (action === 'update') {
    ({ error } = await db.from('orders').update(fields).eq('id', existing.id));
    orderId = existing.id;
  } else if (action === 'note') {
    ({ error } = await db.from('order_history').insert({ order_id: existing.id, from_step: existing.step, to_step: existing.step, note: 'repeat signup' }));
  } else {
    let row;
    ({ data: row, error } = await db.from('orders').insert({ ...fields, phone: l.phone, source: l.source }).select('id').single());
    orderId = row?.id;
  }
  if (error) return reply(req, 500, { ok: false, error: 'save failed' });

  // Basic, and a free trial when trials are switched on: the website collected everything,
  // so the order goes straight to Deployment. The token lets the page upload the logo and banner for this order only.
  const trial = l.choice === 'trial';
  if ((l.choice === 'basic' || trial) && l.setup && orderId) {
    const s = l.setup;
    const social = [s.instagram && 'Instagram: ' + s.instagram, 'WhatsApp: ' + s.whatsapp].filter(Boolean).join(' · ');
    const setup = { name: s.name, location: s.location, delivery_address: s.address, pincode: s.pincode, social_links: social, ...(s.website ? { website: s.website } : {}) };
    if (trial) {
      const { data: st } = await db.from('settings').select('trial_production').eq('id', 1).single();
      if (!st?.trial_production) {
        // trials are off: it waits as a lead for Production, with the details kept
        await db.from('order_setup').upsert({ order_id: orderId, data: { ...setup, business_name: l.shop } });
        return reply(req, 200, { ok: true });
      }
    }
    const { data: token, error: e2 } = await db.rpc('start_basic', { p_order: orderId, p_setup: setup, p_trial: trial });
    if (e2?.message?.includes('trial already used')) return reply(req, 409, { ok: false, error: 'trial_used' }); // a racing second signup
    if (e2) return reply(req, 500, { ok: false, error: 'save failed' });
    return reply(req, 200, { ok: true, uploadToken: token });
  }
  return reply(req, 200, { ok: true });
});
