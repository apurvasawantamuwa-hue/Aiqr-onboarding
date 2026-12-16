// Pure functions, no DOM. Browser: globalThis.AIQRLogic. Node: module.exports.
(function () {
  const CFG = typeof module !== 'undefined' ? require('./config.js').CONFIG : CONFIG; // top-level const from config.js

  function extraSales(walkInsPerMonth, rates = CFG.rates) {
    return Math.round(walkInsPerMonth * 12 * rates.leaveNumber * rates.buyAgain * rates.averageBill);
  }

  function formatRupees(n, lakhWord = 'lakh') {
    if (n >= 100000) return '₹' + (n / 100000).toFixed(1) + ' ' + lakhWord;
    return '₹' + Math.round(n).toLocaleString('en-IN');
  }

  function cleanPhone(raw) {
    let d = String(raw).replace(/\D/g, '');
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    return /^[6-9]\d{9}$/.test(d) ? d : null;
  }

  function cleanShopName(raw) {
    const s = String(raw).trim().replace(/\s+/g, ' ').slice(0, 40).trim();
    return s || null;
  }

  const CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // no 0, O, 1, I
  function makeCouponCode(prefix, random = Math.random) {
    let code = '';
    for (let i = 0; i < 5; i++) code += CODE_CHARS[Math.floor(random() * CODE_CHARS.length)];
    return prefix + '-' + code;
  }

  function fill(template, values) {
    return template.replace(/\{(\w+)\}/g, (m, k) => (k in values ? values[k] : m));
  }

  function dayIndex(scene) {
    return scene <= 1 ? 0 : scene <= 5 ? 1 : scene === 6 ? 2 : 3;
  }

  function buildLead(s) {
    return { shop: s.shop, category: s.category, lang: s.lang, walkIns: s.walkIns,
      choice: s.choice, city: s.city, phone: s.phone, at: new Date().toISOString() };
  }

  // Share of sampled pixels whose alpha is 0. data = RGBA bytes; step = sample every Nth pixel.
  function erasedRatio(data, step = 8) {
    let total = 0, cleared = 0;
    for (let i = 3; i < data.length; i += 4 * step) { total++; if (data[i] === 0) cleared++; }
    return total ? cleared / total : 0;
  }

  const PENDING = 'aiqr_pending';
  function readPending(storage) {
    try { const list = JSON.parse(storage.getItem(PENDING)); return Array.isArray(list) ? list : []; }
    catch { return []; }
  }
  function queueLead(storage, lead) {
    storage.setItem(PENDING, JSON.stringify([...readPending(storage), lead]));
  }
  function takePending(storage) {
    const list = readPending(storage);
    storage.removeItem(PENDING);
    return list;
  }

  function safeGet(storage, key) { try { return storage.getItem(key) || ''; } catch { return ''; } }
  function safeSet(storage, key, value) { try { storage.setItem(key, value); } catch { /* storage blocked */ } }

  const api = { extraSales, formatRupees, cleanPhone, cleanShopName, makeCouponCode, fill, dayIndex, buildLead,
    erasedRatio, queueLead, takePending, safeGet, safeSet };
  if (typeof module !== 'undefined') module.exports = api;
  else globalThis.AIQRLogic = api;
})();
