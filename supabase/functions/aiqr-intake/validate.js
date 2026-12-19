// Pure validation for the intake endpoint. Plain JS so Node tests it and Deno imports it.
const SRC = /^(amuwa|partner-[a-z0-9-]{1,30}|printshop-[0-9]{1,8}|sales-[0-9]{3,6})$/;
const CHOICES = ['trial', 'basic', 'startup', 'enterprise'];
const PLANS = ['basic', 'startup', 'enterprise'];
const ADDONS = ['webtara', 'appointo', 'crocodial'];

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

// Accepts a link with or without https://; only http(s) so nothing else ends up on a QR page.
export function cleanUrl(raw) {
  let v = String(raw ?? '').trim();
  if (!v) return '';
  if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
  try {
    const u = new URL(v);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.') || v.length > 300) return null;
    return u.href.replace(/\/$/, '');
  } catch { return null; }
}

// Basic goes straight to Deployment, so the website collects what the stand needs.
function validateSetup(s, phone) {
  if (!s || typeof s !== 'object') return { error: 'setup details are required for Basic' };
  const name = text(s.name, 80), address = text(s.address, 300), pincode = String(s.pincode ?? '').trim();
  if (name.length < 2) return { error: 'owner name is required' };
  if (address.length < 10) return { error: 'delivery address is required' };
  if (!/^[1-9]\d{5}$/.test(pincode)) return { error: 'pincode must be 6 digits' };
  const location = cleanUrl(s.location);
  if (!location) return { error: 'shop location must be a Google Maps link' };
  const instagram = cleanUrl(s.instagram), website = cleanUrl(s.website);
  if (instagram === null || website === null) return { error: 'links must be web addresses' };
  const whatsapp = String(s.whatsapp ?? '').trim() ? cleanPhone(s.whatsapp) : phone;
  if (!whatsapp) return { error: 'WhatsApp must be a 10-digit Indian mobile' };
  return { setup: { name, address, pincode, location, instagram, website, whatsapp } };
}

export function validateLead(body) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'bad body' };
  const shop = text(body.shop, 100);
  if (shop.length < 2 || shop.length > 32) return { ok: false, error: 'shop name must be 2-32 characters' };
  const phone = cleanPhone(body.phone);
  if (!phone) return { ok: false, error: 'phone must be a 10-digit Indian mobile' };
  if (!CHOICES.includes(body.choice)) return { ok: false, error: 'unknown plan choice' };
  // Basic must send its details; a trial may (then it can start straight away), else it waits as a lead.
  const needsSetup = body.choice === 'basic' || (body.choice === 'trial' && body.setup != null);
  const sv = needsSetup ? validateSetup(body.setup, phone) : {};
  if (sv.error) return { ok: false, error: sv.error };
  const plan = PLANS.includes(body.plan) ? body.plan : 'basic';
  const pkg = body.choice === 'trial' ? plan : body.choice;
  // WebTara is part of Enterprise, so it is never sold on top of it.
  const addons = ADDONS.filter((a) => Array.isArray(body.addons) && body.addons.includes(a) && !(a === 'webtara' && pkg === 'enterprise'));
  return {
    ok: true,
    lead: {
      shop, phone,
      city: text(body.city, 60),
      lang: body.lang === 'hi' ? 'hi' : 'en',
      choice: body.choice,
      plan, addons,
      source: toSource(body.src),
      setup: sv.setup,
      roi: { walkIns: num(body.walkIns), bill: num(body.bill), saved: num(body.saved), multiple: num(body.multiple), plan },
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
