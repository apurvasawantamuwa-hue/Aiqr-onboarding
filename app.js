// The 11-screen journey: one customer, Priya, from walking out to walking back in; then his numbers, plans and details.
(function () {
  const L = AIQRLogic;
  const $ = (s) => document.querySelector(s);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stage = $('#stage'), fx = $('#fx'), kicker = $('#kicker'), line = $('#line'), sub = $('#sub');
  const controls = $('#controls'), skip = $('#skip'), bar = $('#progress i');
  const frames = [...document.querySelectorAll('.frame')];
  const LAST = 11;
  // f = which painted frame, h = how many pixel rows of it to show (everything below is its painted panel)
  const SCENES = { 1: [1, 1150], 2: [2, 1200], 3: [3, 1245], 4: [4, 1260], 5: [5, 1330], 6: [2, 1200], 7: [3, 1245], 8: [6, 1040], 9: [7, 690], 10: [1, 1150], 11: [1, 1150] };

  const state = { scene: 1, lang: 'en', shop: '', choice: '', city: '', phone: '', roi: null,
    A: CONFIG.roi.walkIns, B: CONFIG.roi.bill, scanRate: CONFIG.roi.scanRate, buyAgain: CONFIG.roi.buyAgain, margin: CONFIG.roi.margin };
  let token = 0;

  // ---------- helpers ----------
  const C = () => COPY[state.lang];
  const shopName = () => state.shop || CONFIG.bakedShop;
  const fill = (s, v = {}) => L.fill(s, { SHOP: shopName(), ...v });
  const T = (key, v) => { const x = C()['s' + state.scene][key]; return typeof x === 'string' ? fill(x, v) : x; };
  const money = (n) => L.formatRupees(Math.round(n), state.lang === 'hi' ? 'lakh' : 'lakh');
  function el(tag, props, ...kids) { const e = Object.assign(document.createElement(tag), props || {}); e.append(...kids.filter((k) => k != null)); return e; }
  function after(ms, fn, keep) { const mine = token; setTimeout(() => { if (mine === token) fn(); }, reduce && !keep ? 0 : ms); }
  function cta(label, onClick, ghost) { return el('button', { type: 'button', className: 'cta' + (ghost ? ' ghost' : ''), textContent: label, onclick: onClick }); }
  function say(k, h, b) {
    [[kicker, k], [line, h], [sub, b]].forEach(([n, text]) => { n.textContent = text || ''; n.hidden = !text; n.classList.remove('in'); void n.offsetWidth; n.classList.add('in'); });
  }
  const setControls = (...kids) => controls.replaceChildren(...kids.filter(Boolean));
  const nextBtn = (to, label) => setControls(cta(label || C().next, () => go(to)));

  // ---------- persistent overlays ----------
  const signText = el('span'), sign = el('div', { className: 'sign' }, signText);
  const dim = el('div', { className: 'dim' });
  const chipEl = el('div', { className: 'chip', role: 'status' });
  const badge = el('div', { className: 'badge' });
  const layer = el('div', { className: 'layer' });
  const confetti = el('div', { className: 'confetti' });
  fx.append(sign, dim, layer, chipEl, badge, confetti);

  function paintSign(name) {
    const shop = L.cleanShopName(name) || '';
    signText.textContent = shop; // user input: textContent only
    sign.style.fontSize = Math.max(2.6, Math.min(7.4, 118 / Math.max(shop.length, 1))) + 'cqw';
    sign.classList.toggle('on', !!shop && shop.toLowerCase() !== CONFIG.bakedShop.toLowerCase() && state.scene !== 5);
  }
  function chip(parts, red) {
    const old = [...chipEl.querySelectorAll('b')].map((b) => b.textContent);
    chipEl.replaceChildren(...parts.map(([label, value], i) => {
      const b = el('b', { textContent: value });
      if (old[i] !== undefined && old[i] !== String(value)) b.classList.add('bump');
      return el('span', null, label + ' ', b);
    }));
    chipEl.classList.toggle('red', !!red);
    chipEl.classList.add('on');
  }
  function setBadge(text) { badge.textContent = text; badge.classList.add('on'); badge.classList.remove('flip'); void badge.offsetWidth; badge.classList.add('flip'); }
  function phone(cls) {
    const scr = el('div', { className: 'scr' });
    const p = el('div', { className: 'phone ' + (cls || '') }, scr);
    layer.append(p);
    requestAnimationFrame(() => requestAnimationFrame(() => p.classList.add('on')));
    return { p, scr };
  }
  const statusBar = () => el('div', { className: 'bar' }, el('span', { textContent: '9:41' }), el('span', { textContent: '●●● ▮' }));
  function burst() {
    if (reduce) return;
    const colours = ['#e2b857', '#f6dc8f', '#e0457b', '#3fb7a5', '#ffffff'];
    confetti.replaceChildren(...Array.from({ length: 24 }, (_, i) => {
      const p = el('i'), a = Math.random() * Math.PI * 2, far = 20 + Math.random() * 34;
      p.style.setProperty('--x', (Math.cos(a) * far).toFixed(1) + 'cqw');
      p.style.setProperty('--y', (Math.sin(a) * far + 10).toFixed(1) + 'cqw');
      p.style.setProperty('--d', (Math.random() * 0.2).toFixed(2) + 's');
      p.style.setProperty('--c', colours[i % colours.length]);
      return p;
    }));
    setTimeout(() => confetti.replaceChildren(), 1600);
  }
  function countUp(node, to, fmt, ms = 1000) {
    if (reduce) { node.textContent = fmt(to); return; }
    const start = performance.now(), from = 0;
    const tick = (now) => { const k = Math.min(1, (now - start) / ms); node.textContent = fmt(from + (to - from) * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }
  const WALKER = '<svg viewBox="0 0 40 100" aria-hidden="true"><path d="M20 4a9 9 0 1 1 0 18a9 9 0 1 1 0-18zM8 98 10 42Q20 28 30 42l2 56z" fill="rgba(246,220,143,.12)" stroke="#f6dc8f" stroke-width="2" stroke-dasharray="4 3"/></svg>';

  // ---------- saving ----------
  const SOURCE = L.readSource(location.search);
  function pixel(event) { if (window.fbq) window.fbq('track', event); }
  if (CONFIG.metaPixelId) { // Meta Pixel for retargeting, only when an ID is set
    /* eslint-disable */ !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
    window.fbq('init', CONFIG.metaPixelId); window.fbq('track', 'PageView');
  }
  // shortcut: leads post to one address and fall back to this phone's storage; replace with the Amuwa CRM API when automations are built.
  async function send(record) {
    if (!CONFIG.saveUrl) return false;
    try { // sent only when the intake endpoint confirms the save
      const res = await fetch(CONFIG.saveUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ src: SOURCE, ...record }) });
      if (!res.ok) return false;
      const r = await res.json();
      return r.ok === true ? r : false;
    } catch { return false; }
  }
  // Basic only: logo and banner go up after the order exists, using the token intake returned.
  async function uploadFile(token, kind, file) {
    try {
      const res = await fetch(CONFIG.uploadUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, kind, filename: file.name, size: file.size }) });
      const r = await res.json();
      if (!r.ok) return false;
      return (await fetch(r.uploadUrl, { method: 'PUT', headers: { 'content-type': r.contentType }, body: file })).ok;
    } catch { return false; }
  }
  async function saveLead(files) { // { sent, uploaded }: sent only if the intake endpoint confirmed the save
    const lead = { ...L.buildLead({ ...state, category: 'jewellery', walkIns: state.A, plan: (state.roi && state.roi.plan) || 'startup', src: SOURCE }), bill: state.B, saved: state.roi && state.roi.saved, multiple: state.roi && state.roi.multiple,
      ...(state.choice === 'basic' ? { setup: state.setup } : {}) };
    const r = await send({ type: 'lead', ...lead });
    if (r) {
      pixel('Lead');
      let uploaded = true;
      if (r.uploadToken && files) for (const [kind, f] of Object.entries(files)) if (f && !(await uploadFile(r.uploadToken, kind, f))) uploaded = false;
      return { sent: true, uploaded };
    }
    try { L.queueLead(localStorage, lead); } catch { /* storage blocked */ }
    return { sent: false, uploaded: false };
  }
  async function resendPending() {
    let list; try { list = L.takePending(localStorage); } catch { return; }
    for (const lead of list) if (!(await send({ type: 'lead', ...lead }))) L.queueLead(localStorage, lead); // files can't be queued; the team asks for them
  }
  const counted = new Set();
  function countScene(n) { if (!counted.has(n)) { counted.add(n); send({ type: 'scene', screen: n }); } }

  // ---------- navigation ----------
  function go(n, push = true) {
    token++;
    state.scene = n;
    document.body.dataset.scene = n;
    const [f, h] = SCENES[n];
    stage.style.setProperty('--h', h);
    frames.forEach((im) => im.classList.toggle('on', +im.dataset.f === f));
    document.body.classList.toggle('still', n === 5 || n === 8);
    layer.replaceChildren(); confetti.replaceChildren();
    dim.classList.remove('on'); badge.classList.remove('on'); chipEl.classList.remove('on'); stage.classList.remove('shake');
    paintSign(state.shop);
    controls.replaceChildren();
    bar.style.width = n / LAST * 100 + '%';
    skip.textContent = C().skip;
    skip.hidden = n < 2 || n > 8;
    document.documentElement.lang = state.lang === 'en' ? 'en' : 'hi-Latn';
    document.querySelectorAll('#lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === state.lang)));
    if (push) history.pushState({ s: n }, ''); else history.replaceState({ s: n }, '');
    countScene(n);
    SCREENS[n]();
    if (n > 1) window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  }

  // ---------- the screens ----------
  const SCREENS = {
    1() { // hook in his customer's words, then his shop name
      const words = T('o1').split(' ');
      const o1 = el('p', { className: 'o1' }, ...words.flatMap((w, i) => { const s = el('span', { className: 'w', textContent: w + ' ' }); s.style.animationDelay = reduce ? '0s' : 0.6 + i * 0.12 + 's'; return [s]; }));
      layer.append(el('div', { className: 'hook' }, o1, el('p', { className: 'o2 w', textContent: T('o2'), style: 'animation-delay:' + (reduce ? 0 : 1.9) + 's' })));
      say(T('k'), T('h'), '');
      const input = el('input', { type: 'text', id: 'shop', maxLength: 32, autocomplete: 'organization', placeholder: T('place'), value: state.shop });
      input.setAttribute('aria-label', T('place'));
      const error = el('p', { className: 'error', role: 'alert' });
      const submit = () => {
        const name = L.cleanShopName(input.value);
        if (!name || name.length < 2) { error.textContent = T('err'); input.focus(); return; }
        state.shop = name; L.safeSet(localStorage, 'aiqr_shop', name);
        go(2);
      };
      input.oninput = () => { error.textContent = ''; paintSign(input.value); };
      input.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
      const chips = el('div', { className: 'chips' }, ...T('cats').map((c, i) => i === 0
        ? el('button', { type: 'button', className: 'pill on', textContent: c, onclick: submit })
        : el('button', { type: 'button', className: 'pill', disabled: true }, c, el('small', { textContent: T('soon') }))));
      setControls(input, error, chips, el('p', { className: 'hint', textContent: T('hint') }));
    },

    2() { // his day: they walk out, and he has no number
      const ch = T('chip');
      const walkers = el('div', { className: 'walkers' });
      layer.append(walkers);
      chip([[ch[0], 0], [ch[1], 0], [ch[2], 0]], true);
      say(T('k'), T('h'), '');
      const beats = [['11:00', 3, 0], ['1:30', 5, 1], ['4:00', 8, 1], ['7:30', 10, 2]];
      const leaver = el('button', { type: 'button', className: 'leaver', innerHTML: WALKER });
      leaver.setAttribute('aria-label', T('b'));
      leaver.onclick = () => tapLeaver();
      layer.append(leaver);
      beats.forEach(([clock, came, bought], i) => after(400 + i * 1100, () => {
        setBadge(clock);
        const w = el('div', { className: 'walker go', innerHTML: WALKER }); walkers.append(w);
        chip([[ch[0], came], [ch[1], bought], [ch[2], 0]], true);
      }));
      after(400 + beats.length * 1100, () => {
        leaver.classList.add('on');
        setControls(cta(T('b'), tapLeaver, true));
      });
      function tapLeaver() {
        leaver.classList.remove('on'); leaver.disabled = true;
        const { scr } = phone();
        const q = el('div', { className: 'q', textContent: '🔍 ' });
        scr.append(statusBar(), el('div', { className: 'contacts' }, el('b', { textContent: T('search') }), q));
        const name = CONFIG.customer.name; let i = 0;
        const type = () => { q.textContent = '🔍 ' + name.slice(0, ++i); if (i < name.length) after(140, type); else after(400, () => {
          q.parentNode.append(el('div', { className: 'none', textContent: T('none') }));
          say(T('k'), T('h'), T('after'));
          setControls(cta(T('btn'), () => go(3)));
        }); };
        after(500, type);
      }
    },

    3() { // rewind: the same sale, with a stand on the counter
      chip([[C().s2.chip[2], 0]]);
      layer.append(el('div', { className: 'standee on', textContent: shopName() }));
      const streak = el('div', { className: 'streak' }, el('i'), el('i'), el('i')); layer.append(streak);
      if (!reduce) { stage.classList.add('shake'); streak.classList.add('go'); after(900, () => { stage.classList.remove('shake'); streak.classList.remove('go'); }); }
      setBadge('1:30');
      say(T('k'), T('h'), T('b'));
      after(1400, () => {
        const { scr } = phone();
        const join = el('button', { type: 'button', className: 'join', textContent: T('join') });
        const fields = [[T('fName'), CONFIG.customer.name], [T('fPhone'), CONFIG.customer.phone], [T('fBill'), money(CONFIG.customer.bill)]].map(([lbl, v]) => [el('label', null, lbl, el('div', { className: 'f' })), v]);
        const ok = el('div', { className: 'ok' });
        scr.append(statusBar(), el('div', { className: 'store' }, el('h3', { textContent: shopName() }), el('span', { textContent: T('welcome') }), join, ...fields.map((x) => x[0]), ok));
        const doJoin = () => {
          join.disabled = true;
          fields.forEach(([lab, v], i) => after(250 * (i + 1), () => { lab.lastChild.textContent = v; }));
          after(1100, () => { ok.textContent = '✓ ' + T('submit'); say(T('k'), T('h'), T('done')); nextBtn(4); });
        };
        join.onclick = doJoin;
        setControls(cta(T('join'), doJoin, true));
      });
    },

    4() { // her phone buzzes: a WhatsApp from his shop, and the AI answers
      dim.classList.add('on');
      chip([[C().s2.chip[2], 0]]);
      say(T('k'), T('h'), T('b'));
      const { p, scr } = phone();
      const notif = el('button', { type: 'button', className: 'notif' }, el('small', { textContent: 'WhatsApp' }), el('b', { textContent: shopName() }), el('span', { textContent: T('notif') }));
      scr.append(statusBar(), notif);
      after(700, () => { p.classList.add('shake'); if (!reduce && navigator.vibrate) try { navigator.vibrate(30); } catch { /* not allowed */ } });
      const open = () => {
        const chat = T('chat');
        const thread = el('div', { className: 'thread' });
        scr.replaceChildren(el('div', { className: 'wa' }, el('div', { className: 'head' }, el('i'), el('span', { textContent: shopName() })), thread));
        chip([[C().s2.chip[2], 1]]);
        const msgs = [['in', fill(chat[0]), null, '🔗 catalogue'], ['out', chat[1]], ['in', chat[2], T('ai'), '📄 Jhumka-22K.pdf'], ['out', chat[3]]];
        msgs.forEach(([side, text, label, att], i) => {
          after(300 + i * 1000, () => thread.append(el('div', { className: 'typing', textContent: '•••' })));
          after(600 + i * 1000, () => {
            thread.querySelector('.typing') && thread.querySelector('.typing').remove();
            thread.append(el('div', { className: 'm ' + side }, label ? el('small', { textContent: label }) : null, text, att ? el('div', { className: 'pdf', textContent: att }) : null));
          });
        });
        after(600 + msgs.length * 1000, () => { say(T('k'), T('h2'), T('b2')); nextBtn(5); });
        setControls();
      };
      notif.onclick = open;
      setControls(cta(T('open'), open, true));
    },

    5() { // she scratches; you set the slabs
      dim.classList.add('on');
      say(T('k'), T('h'), '');
      const { scr } = phone('s5');
      const card = el('div', { className: 'card' }, el('div', { className: 'prize' }, el('b', { textContent: T('offer') }), el('code', { textContent: CONFIG.coupon }), el('small', { textContent: T('min') }), el('small', { textContent: T('valid') })));
      scr.append(el('div', { className: 'gift' }, el('h4', { textContent: shopName() + ' · ' + T('gift') }), card));
      let sc = null;
      const revealed = () => {
        burst();
        say(T('k'), T('h2'), '');
        after(900, () => setControls(
          el('div', { className: 'slabs' }, el('b', { textContent: T('slabs') }), ...T('slabRows').map((r) => el('span', { textContent: r })), el('small', { textContent: T('slabNote') })),
          cta(C().next, () => go(6))), true);
      };
      after(450, () => { sc = AIQRScratch.mount(card, { hint: T('scratch'), onReveal: revealed }); }, true);
      setControls(cta(T('reveal'), () => sc && sc.reveal(), true));
    },

    6() { // day 7: they are all in his phone, and he knows which spot works
      dim.classList.add('on');
      setBadge(state.lang === 'en' ? 'Day 7' : 'Din 7');
      chip([[T('chip'), 1]]);
      say(T('k'), T('h'), T('b'));
      const { scr } = phone('wide');
      const tabs = el('div', { className: 'tabs' }, el('b', { className: 'on', textContent: T('leads') }), el('b', { textContent: T('spots') }));
      const c = CONFIG.customer;
      const priya = el('button', { type: 'button', className: 'row' }, el('b', { textContent: c.name + ' · ' + c.phone }), el('small', { textContent: T('rowBill') + ' ' + money(c.bill) + ' · ' + T('rowReward') }),
        el('span', { className: 'more', textContent: T('rowMin') + ' · ' + T('rowExp') + ' · ' + CONFIG.coupon }));
      const body = el('div', { className: 'app' }, el('div', { className: 'top' }, el('span', { textContent: shopName() + ' · ' + T('leads') }), el('span', { textContent: T('week') + ' 21' })), tabs, priya);
      scr.append(body);
      ['Anjali', 'Kiran', 'Meera', 'Ritu'].forEach((n, i) => after(200 + i * 120, () => body.append(el('div', { className: 'row' }, el('b', { textContent: n }), el('small', { textContent: '98••• ••' + (300 + i * 37) })))));
      after(800, () => { body.append(el('div', { className: 'sheet', textContent: '✓ ' + T('sheet') })); chip([[T('chip'), 21]]); });
      priya.onclick = () => {
        priya.classList.add('open'); priya.disabled = true;
        say(T('k'), T('h'), T('b2'));
        after(1300, () => {
          tabs.children[0].classList.remove('on'); tabs.children[1].classList.add('on');
          const counts = [14, 5, 2];
          body.replaceChildren(body.firstChild, tabs, el('div', { className: 'bars' }, ...T('spotNames').map((nm, i) => {
            const i2 = el('i'); i2.style.width = counts[i] / 14 * 100 + '%'; i2.style.animationDelay = i * 0.15 + 's';
            return el('div', null, el('span', { textContent: nm }), el('b', { textContent: counts[i] }), i2);
          })));
          say(T('k'), T('h'), T('b3'));
          nextBtn(7);
        });
      };
      setControls(cta(T('b'), () => priya.click(), true));
    },

    7() { // day 12: one offer to every saved customer; she forwards it herself
      const fest = el('div', { className: 'festive on', innerHTML: '<svg viewBox="0 0 100 14" aria-hidden="true"><path d="M0 2Q25 14 50 4T100 2" fill="none" stroke="#e6a018" stroke-width="2.4" stroke-dasharray="1 2.2" stroke-linecap="round"/></svg>' });
      fest.append(el('span', { className: 'diya' }));
      layer.append(fest);
      setBadge(state.lang === 'en' ? 'Day 12' : 'Din 12');
      chip([[C().s6.chip, 36]]);
      say(T('k'), T('h'), '');
      const { scr } = phone('right');
      const ticks = el('div', { className: 'ticks', textContent: '✓✓' });
      const compose = el('div', { className: 'compose' }, el('div', { className: 'to', textContent: T('to') + ' (36)' }), T('msg'), ticks);
      const body = el('div', { className: 'app' }, compose, el('div', { className: 'note', textContent: CONFIG.offersNeedAddon ? T('addon') : T('fromPlan') }));
      scr.append(statusBar(), body);
      const inset = el('div', { className: 'inset' }, el('div', { textContent: '↪ ' + T('forward') }));
      layer.append(inset);
      const sendIt = () => {
        setControls();
        after(300, () => { ticks.textContent = T('sent') + ' ✓✓'; ticks.classList.add('blue'); });
        after(900, () => body.append(el('div', { className: 'row' }, el('b', { textContent: CONFIG.customer.name }), el('small', { textContent: T('reply1') }))));
        after(1500, () => body.append(el('div', { className: 'row' }, el('b', { textContent: 'Kiran' }), el('small', { textContent: '👍' }))));
        after(2200, () => { inset.classList.add('on'); say(T('k'), T('h'), T('b2')); nextBtn(8); });
      };
      setControls(cta(T('btn'), sendIt));
    },

    8() { // day 18: she is back with a friend; the coupon is checked at his counter
      setBadge(state.lang === 'en' ? 'Day 18' : 'Din 18');
      chip([[C().s6.chip, 36]]);
      say(T('k'), T('h'), T('b'));
      const { scr } = phone('left');
      const body = el('div', { className: 'app' }, el('div', { className: 'top' }, el('span', { textContent: shopName() + ' · Leads' }), el('span', { textContent: '🔍' })),
        el('div', { className: 'row' }, el('b', { textContent: CONFIG.coupon }), el('small', { textContent: CONFIG.customer.name + ' · ' + C().s5.offer })));
      scr.append(body);
      const check = () => {
        setControls();
        const checks = el('div', { className: 'checks' }); body.append(checks);
        T('checks').forEach((c, i) => after(400 + i * 200, () => checks.append(el('span', { textContent: '✓ ' + c }))));
        after(1300, () => body.append(el('div', { className: 'stamp', textContent: T('applied') })));
        after(1700, () => {
          const amt = el('b'); body.append(el('div', { className: 'row' }, el('small', { textContent: T('billLine') + ' · ' + T('item') }), amt));
          countUp(amt, CONFIG.customer.returnBill, money, 900);
        });
        after(2700, () => {
          body.append(el('div', { className: 'row' }, el('b', { textContent: '+ ' + CONFIG.customer.friend }), el('small', { textContent: T('newRow') })));
          const ch = T('chip'); chip([[ch[0], money(CONFIG.customer.returnBill)], [ch[1], 1]]);
          nextBtn(9, T('end'));
        });
      };
      setControls(cta(T('btn'), check));
    },

    9() { // his numbers: two taps, the chain, profit against the plan
      say(T('k'), T('h'), '');
      const aNum = el('b');
      const minus = el('button', { type: 'button', textContent: '−', ariaLabel: '−' });
      const plus = el('button', { type: 'button', textContent: '+', ariaLabel: '+' });
      const stepA = (d) => { const s = state.A > 40 || (state.A === 40 && d > 0) ? 5 : 1; state.A = Math.max(2, Math.min(150, state.A + d * s)); paint(); };
      minus.onclick = () => stepA(-1); plus.onclick = () => stepA(1);
      const aChips = el('div', { className: 'chips' });
      const bChips = el('div', { className: 'chips' });
      const chain = el('div', { className: 'chain' });
      const heroB = el('b');
      const out = el('div', { style: 'display:grid;gap:8px' });
      const slider = (label, key, min, max, scale) => {
        const v = el('b'); const r = el('input', { type: 'range', min, max, step: 1, value: Math.round(state[key] * scale) });
        r.setAttribute('aria-label', label);
        r.oninput = () => { state[key] = +r.value / scale; paint(); };
        return [el('label', { className: 'slider' }, el('span', null, label + ': ', v), r), () => { v.textContent = Math.round(state[key] * scale); }];
      };
      const sl = [slider(T('scan'), 'scanRate', 10, 60, 100), slider(T('again'), 'buyAgain', 1, 10, 100), slider(T('margin'), 'margin', 5, 25, 100)];
      const drawer = el('details', null, el('summary', { textContent: T('drawer') }), ...sl.map((s) => s[0]), el('p', { className: 'hint', textContent: T('days'), style: 'text-align:left' }));
      let first = true;
      function paint() {
        aNum.textContent = state.A;
        aChips.replaceChildren(...CONFIG.roi.walkInChips.map((n) => el('button', { type: 'button', className: 'pill' + (n === state.A ? ' on' : ''), textContent: n, onclick: () => { state.A = n; paint(); } })));
        bChips.replaceChildren(...CONFIG.roi.billChips.map((n) => el('button', { type: 'button', className: 'pill' + (n === state.B ? ' on' : ''), textContent: money(n) + (n >= 100000 ? '+' : ''), onclick: () => { state.B = n; paint(); } })));
        sl.forEach((s) => s[1]());
        const r = state.roi = L.roi(state.A, state.B, { scanRate: state.scanRate, buyAgain: state.buyAgain, margin: state.margin });
        const ch = T('chain');
        chain.replaceChildren(...[r.yearWalkIns.toLocaleString('en-IN'), r.saved.toLocaleString('en-IN'), r.returning, money(r.extraSales)].map((v, i) => el('div', null, el('b', { textContent: v }), el('small', { textContent: ch[i] }))));
        if (first) { countUp(heroB, r.extraSales, money, 1200); first = false; } else heroB.textContent = money(r.extraSales);
        const plan = CONFIG.plans.find((p) => p.id === r.plan).name;
        const lines = [];
        if (r.returning > 0 && r.multiple >= 1) {
          lines.push(el('p', { className: 'money' }, el('strong', { textContent: T('profit', { margin: Math.round(state.margin * 100), profit: money(r.extraProfit) }) }), ' ', T('multiple', { x: r.multiple, plan })));
          lines.push(el('p', { className: 'money', textContent: T('payback', { n: r.payback }) }));
          if (r.multiple >= 5) lines.push(el('div', { className: 'seal' }, '5X+', el('small', { textContent: T('sealNote') })));
          else lines.push(el('p', { className: 'money', textContent: T('pays', { x: r.multiple }) }));
        } else lines.push(el('p', { className: 'warn', textContent: T('small') }));
        out.replaceChildren(...lines);
      }
      setControls(
        el('label', { className: 'lbl', textContent: T('walkIns') }), el('div', { className: 'stepper' }, minus, aNum, plus), aChips,
        el('label', { className: 'lbl', textContent: T('bill') }), bChips,
        chain, el('p', { className: 'hero' }, T('hero'), heroB), out, drawer,
        cta(T('btn'), () => go(10)));
      paint();
    },

    10() { // plans and the free trial
      say('', '', '');
      kicker.hidden = line.hidden = sub.hidden = true;
      const rec = state.roi ? state.roi.plan : 'startup';
      const smallStart = state.roi && (state.roi.returning === 0 || state.roi.multiple < 1);
      const pick = (choice) => { state.choice = choice; go(11); };
      const trial = el('div', { className: 'trialcard' }, el('h2', { textContent: T('h') }), el('p', { textContent: T('sub') }), cta(T('trial'), () => pick('trial')));
      const get = el('ul', { className: 'get' }, ...T('get').map((g) => el('li', { textContent: g })));
      const order = CONFIG.plans.slice().sort((a, b) => (b.id === rec) - (a.id === rec));
      const posters = { basic: 'assets/scenes/s4.jpg', startup: 'assets/scenes/s6.jpg', enterprise: 'assets/scenes/s1.jpg' };
      const caps = [];
      const cards = order.map((p) => {
        const ribbon = p.id === rec ? el('span', { className: 'ribbon', textContent: T('best') })
          : el('span', { className: 'ribbon soft', textContent: p.id === 'enterprise' ? T('site') : T('small') });
        const cap = el('div', { className: 'cap' });
        caps.push([cap, T('captions')[p.id]]);
        const media = p.video ? el('video', { src: p.video, muted: true, loop: true, playsInline: true, autoplay: !reduce, poster: posters[p.id] }) : el('div', { className: 'poster' });
        const vid = el('div', { className: 'vid' }, media, cap, p.video ? null : el('span', { className: 'soon', textContent: T('videoSoon') }));
        return el('div', { className: 'plan' + (p.id === rec ? ' rec' : '') }, ribbon, vid, el('h3', { textContent: p.name }),
          el('p', { className: 'price' }, L.formatRupees(p.price), el('small', { textContent: ' ' + T('perYear') })),
          el('ul', null, ...T('points')[p.id].map((x) => el('li', { textContent: x }))),
          cta(T('choose', { plan: p.name }), () => pick(p.id), true));
      });
      let i = 0;
      const cycle = () => { caps.forEach(([cap, list]) => { cap.textContent = list[i % list.length]; cap.classList.remove('in'); void cap.offsetWidth; cap.classList.add('in'); }); i++; if (!reduce) after(2200, cycle); };
      cycle();
      const parts = [trial, el('p', { className: 'gettitle', textContent: T('getTitle') }), get, el('button', { type: 'button', className: 'linkbtn', textContent: '▶ ' + T('story'), onclick: () => go(2) }), el('div', { className: 'plans' }, ...cards)];
      if (smallStart) parts.unshift(el('p', { className: 'warn', textContent: C().s9.small }));
      setControls(...parts);
    },

    11() { // the only form, asked last
      const plan = CONFIG.plans.find((p) => p.id === state.choice);
      say('', '', '');
      kicker.hidden = line.hidden = sub.hidden = true;
      const summary = el('div', { className: 'summary' }, el('b', { textContent: shopName() + ' · Jewellery · ' + (plan ? plan.name + ' ' + L.formatRupees(plan.price) : T('trial')) }),
        el('button', { type: 'button', className: 'linkbtn', textContent: T('change'), onclick: () => go(10) }));
      const field = (id, label, props) => {
        const input = el('input', { id, ...props }); const error = el('p', { className: 'error', role: 'alert' });
        input.oninput = () => { error.textContent = ''; };
        return { input, error, label: el('label', { className: 'lbl', htmlFor: id, textContent: label }) };
      };
      const city = field('city', T('city'), { type: 'text', autocomplete: 'address-level2', maxLength: 40, value: state.city });
      city.input.setAttribute('list', 'cities');
      const cities = el('datalist', { id: 'cities' }, ...['Mumbai', 'Pune', 'Delhi', 'Jaipur', 'Surat', 'Ahmedabad', 'Lucknow', 'Indore', 'Nagpur', 'Kolkata'].map((c) => el('option', { value: c })));
      const ph = field('phone', T('phone'), { type: 'tel', inputMode: 'numeric', autocomplete: 'tel-national', placeholder: '98765 43210', value: state.phone });
      const btn = cta(plan ? T('goPay') : T('goTrial'), submit);
      // Basic goes straight to our deployment team, so it asks for what the stand needs. Other plans: our team calls.
      const basic = state.choice === 'basic';
      const st = state.setup || {};
      const owner = field('owner', T('name'), { type: 'text', autocomplete: 'name', maxLength: 80, value: st.name || '' });
      const loc = field('loc', T('location'), { type: 'url', inputMode: 'url', placeholder: 'https://maps.app.goo.gl/…', maxLength: 300, value: st.location || '' });
      const addr = field('addr', T('address'), { type: 'text', autocomplete: 'street-address', maxLength: 300, value: st.address || '' });
      const pin = field('pin', T('pincode'), { type: 'text', inputMode: 'numeric', autocomplete: 'postal-code', maxLength: 6, value: st.pincode || '' });
      const insta = field('insta', T('instagram'), { type: 'url', inputMode: 'url', placeholder: 'instagram.com/yourshop', maxLength: 300, value: st.instagram || '' });
      const web = field('web', T('website'), { type: 'url', inputMode: 'url', placeholder: 'yourshop.in', maxLength: 300, value: st.website || '' });
      const logo = field('logo', T('logo'), { type: 'file', accept: 'image/png,image/jpeg,image/webp,application/pdf' });
      const banner = field('banner', T('banner'), { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
      const isLink = (v) => !v || /^(https?:\/\/)?[^\s.]+\.[^\s]{2,}$/i.test(v);
      const okFile = (f) => !f || (f.size <= 10 * 1024 * 1024 && /^(image\/(png|jpeg|webp)|application\/pdf)$/.test(f.type));
      function checkSetup() { // returns the first bad field, or null
        const checks = [
          [owner, owner.input.value.trim().length >= 2, 'nameErr'],
          [loc, /^(https?:\/\/)?\S+\.\S+/.test(loc.input.value.trim()), 'locationErr'],
          [addr, addr.input.value.trim().length >= 10, 'addressErr'],
          [pin, /^[1-9]\d{5}$/.test(pin.input.value.trim()), 'pincodeErr'],
          [insta, isLink(insta.input.value.trim()), 'linkErr'],
          [web, isLink(web.input.value.trim()), 'linkErr'],
          [logo, !!logo.input.files[0] && okFile(logo.input.files[0]), logo.input.files[0] ? 'fileErr' : 'logoErr'],
          [banner, okFile(banner.input.files[0]), 'fileErr'],
        ];
        let bad = null;
        for (const [f, ok, err] of checks) { f.error.textContent = ok ? '' : T(err); if (!ok && !bad) bad = f; }
        return bad;
      }
      async function submit() {
        const c = city.input.value.trim(), p = L.cleanPhone(ph.input.value);
        city.error.textContent = c.length >= 2 ? '' : T('cityErr');
        ph.error.textContent = p ? '' : T('phoneErr');
        const badSetup = basic ? checkSetup() : null;
        if (c.length < 2) return city.input.focus();
        if (!p) return ph.input.focus();
        if (badSetup) return badSetup.input.focus();
        state.city = c; state.phone = p;
        if (basic) state.setup = { name: owner.input.value.trim(), location: loc.input.value.trim(), address: addr.input.value.trim(), pincode: pin.input.value.trim(),
          instagram: insta.input.value.trim(), website: web.input.value.trim() };
        btn.disabled = true; btn.textContent = T('sending');
        const r = await saveLead(basic ? { logo: logo.input.files[0], banner: banner.input.files[0] } : null);
        done(r.sent, plan, basic && r.sent && !r.uploaded);
      }
      for (const f of [city, ph]) f.input.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
      const extra = basic ? [el('h3', { className: 'setuph', textContent: T('setupH') }), el('p', { className: 'hint', textContent: T('setupSub') }),
        owner.label, owner.input, owner.error, loc.label, loc.input, el('p', { className: 'hint', textContent: T('locationHint') }), loc.error,
        addr.label, addr.input, addr.error, pin.label, pin.input, pin.error, insta.label, insta.input, insta.error, web.label, web.input, web.error,
        logo.label, logo.input, logo.error, banner.label, banner.input, banner.error] : [];
      setControls(summary, city.label, city.input, cities, city.error, ph.label, el('div', { className: 'phonefield' }, el('span', { textContent: '+91' }), ph.input), ph.error,
        ...extra, btn, el('p', { className: 'hint', textContent: T('consent') }));
    },
  };

  function done(sent, plan, uploadFailed) {
    burst();
    say('', fill(C().s11.doneH), '');
    const t = C().s11;
    const parts = [el('ol', { className: 'steps' }, ...t.steps.map((s, i) => { const li = el('li', { textContent: s }); li.style.animationDelay = i * 0.2 + 's'; return li; }))];
    if (plan) {
      if (CONFIG.paymentUrl) parts.push(el('a', { className: 'cta', href: CONFIG.paymentUrl + (CONFIG.paymentUrl.includes('?') ? '&' : '?') + 'plan=' + plan.id, textContent: t.goPay }));
      else parts.push(el('p', { className: 'hint', textContent: t.payLater }));
    }
    if (uploadFailed) parts.push(el('p', { className: 'warn', textContent: t.uploadFail }));
    if (!sent) { // honest: the lead is only on this phone
      parts.push(el('p', { className: 'warn', textContent: t.notSent }));
      parts.push(el('a', { className: 'cta ghost', href: 'https://wa.me/' + CONFIG.helpWhatsApp + '?text=' + encodeURIComponent(t.waText), target: '_blank', rel: 'noopener', textContent: t.wa }));
    }
    if (navigator.share) parts.push(el('button', { type: 'button', className: 'linkbtn', textContent: t.share, onclick: () => navigator.share({ url: location.href.split('?')[0] }).catch(() => {}) }));
    setControls(...parts);
  }

  // ---------- start ----------
  state.lang = L.safeGet(localStorage, 'aiqr_lang') || ((navigator.language || '').toLowerCase().startsWith('hi') ? 'hi' : 'en');
  state.shop = L.cleanShopName(L.safeGet(localStorage, 'aiqr_shop')) || '';
  document.querySelectorAll('#lang button').forEach((b) => { b.onclick = () => { state.lang = b.dataset.lang; L.safeSet(localStorage, 'aiqr_lang', state.lang); go(state.scene, false); }; });
  skip.onclick = (e) => { e.preventDefault(); go(9); };
  window.addEventListener('popstate', (e) => go((e.state && e.state.s) || 1, false));
  resendPending();
  go(1, false);
  globalThis.AIQRApp = { state, go };
})();
