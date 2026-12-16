// Pure validation for the intake endpoint. Plain JS so Node tests it and Deno imports it.
const SRC = /^(amuwa|partner-[a-z0-9-]{1,30}|printshop-[0-9]{1,8}|sales-[0-9]{3,6})$/;
const CHOICES = ['trial', 'basic', 'startup', 'enterprise'];
const PLANS = ['basic', 'startup', 'enterprise'];

export function cleanPhone(raw) {
  let d = String(raw ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

export function toSource(src) {
  const s = String(src ?? '').toLowerCase();
  if (!SRC.test(s) || s === 'amuwa') return 'amuwa';
  const i = s.indexOf('-');
  return s.slice(0, i) + ':' + s.slice(i + 1);
}

const text = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

export function validateLead(body) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'bad body' };
  const shop = text(body.shop, 100);
  if (shop.length < 2 || shop.length > 32) return { ok: false, error: 'shop name must be 2-32 characters' };
  const phone = cleanPhone(body.phone);
  if (!phone) return { ok: false, error: 'phone must be a 10-digit Indian mobile' };
  if (!CHOICES.includes(body.choice)) return { ok: false, error: 'unknown plan choice' };
  return {
    ok: true,
    lead: {
      shop, phone,
      city: text(body.city, 60),
      lang: body.lang === 'hi' ? 'hi' : 'en',
      choice: body.choice,
      plan: PLANS.includes(body.plan) ? body.plan : 'basic',
      source: toSource(body.src),
      roi: { walkIns: num(body.walkIns), bill: num(body.bill), saved: num(body.saved), multiple: num(body.multiple), plan: PLANS.includes(body.plan) ? body.plan : 'basic' },
    },
  };
}

export function validateEvent(body) {
  const screen = body && body.screen;
  if (!Number.isInteger(screen) || screen < 1 || screen > 11) return { ok: false, error: 'screen must be 1-11' };
  return { ok: true, screen, source: toSource(body.src) };
}

// What a repeat signup within 30 days does to the owner's latest order.
export function repeatAction(step) {
  if (step === 'lead') return 'update';
  if (!step || step === 'cancelled' || step === 'closed') return 'insert';
  return 'note';
}
