// Admin-only: invite a team member by email and give them a role (a partner login also names its partner).
import { createClient } from 'npm:@supabase/supabase-js@2';

const ORIGINS = ['https://apurvasawantamuwa-hue.github.io', 'http://localhost:4173'];
const ROLES = ['production', 'deployment', 'dispatch', 'onboarding', 'admin', 'partner'];
const url = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false }, db: { schema: 'aiqr' } });

const cors = (req: Request) => {
  const o = req.headers.get('origin') ?? '';
  return { 'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0], 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type, authorization', 'Vary': 'Origin' };
};
const reply = (req: Request, status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer /, '');
  const { data: { user } } = await admin.auth.getUser(jwt);
  if (!user) return reply(req, 401, { ok: false, error: 'sign in again' });
  const { data: me } = await admin.from('staff').select('role, active').eq('user_id', user.id).maybeSingle();
  if (!me || !me.active || me.role !== 'admin') return reply(req, 403, { ok: false, error: 'admins only' });

  let b: any; try { b = await req.json(); } catch { return reply(req, 400, { ok: false, error: 'bad json' }); }
  const email = String(b?.email ?? '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !ROLES.includes(b?.role)) return reply(req, 400, { ok: false, error: 'Enter an email and pick a role.' });

  let partnerId: number | null = null;
  if (b.role === 'partner') {
    const { data: p } = await admin.from('partners').select('id').eq('id', Number(b?.partner_id)).eq('kind', 'partner').maybeSingle();
    if (!p) return reply(req, 400, { ok: false, error: 'Pick the partner for this login.' });
    partnerId = p.id;
  }

  const redirectTo = 'https://apurvasawantamuwa-hue.github.io/Aiqr-onboarding/ops/index.html';
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo });
  if (error) return reply(req, 400, { ok: false, error: error.message });
  const { error: e2 } = await admin.from('staff').upsert({ user_id: data.user.id, name: String(b?.name ?? '').trim() || email, role: b.role, active: true, ...(partnerId ? { partner_id: partnerId } : {}) });
  return e2 ? reply(req, 500, { ok: false, error: e2.message }) : reply(req, 200, { ok: true });
});
