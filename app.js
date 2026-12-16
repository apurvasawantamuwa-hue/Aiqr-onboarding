// Flow: scene order, day bar, language, skip, forms, saving.
(function () {
  const L = AIQRLogic;
  const $ = (s) => document.querySelector(s);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stage = $('#stage'), fx = $('#fx'), line = $('#line'), controls = $('#controls');
  const skip = $('#skip'), langBtn = $('#lang'), daySpans = [...document.querySelectorAll('#daybar span')];

  const state = { scene: 1, step: 'name', lang: 'en', shop: '', category: '',
    walkIns: CONFIG.slider.start, choice: '', city: '', phone: '', coupon: '' };
  const t = (key) => COPY[state.lang][key];
  let token = 0; // cancels timers that belong to a scene we already left

  function el(tag, props, ...kids) {
    const e = Object.assign(document.createElement(tag), props || {});
    e.append(...kids);
    return e;
  }
  function after(ms, fn, keep) { // keep = a reading pause, not motion: never shortened
    const mine = token;
    setTimeout(() => { if (mine === token) fn(); }, reduce && !keep ? 0 : ms);
  }

  // The shop name is user input: textContent only, never innerHTML.
  function setShopName(node) {
    node.textContent = state.shop || CONFIG.sampleShop;
    if (!(node instanceof SVGTextElement)) return;
    const base = +node.dataset.size, max = +node.dataset.max;
    node.removeAttribute('textLength');
    node.setAttribute('font-size', base);
    const w = node.getComputedTextLength();
    if (w <= max) return;
    const size = Math.max(base * max / w, base * 0.45);
    node.setAttribute('font-size', size.toFixed(2));
    if (base * 0.45 > base * max / w) { // still too long at the smallest size: squeeze to the box
      node.setAttribute('textLength', max);
      node.setAttribute('lengthAdjust', 'spacingAndGlyphs');
    }
  }
  const paintShop = () => document.querySelectorAll('[data-shop]').forEach(setShopName);

  function say(text) {
    line.textContent = text;
    line.classList.remove('in');
    void line.offsetWidth;
    line.classList.add('in');
  }
  function cta(label, onClick, extra) {
    return el('button', { type: 'button', className: 'cta' + (extra ? ' ' + extra : ''), textContent: label, onclick: onClick });
  }
  function paintChrome() {
    document.documentElement.lang = state.lang === 'en' ? 'en' : 'hi-Latn';
    langBtn.textContent = state.lang === 'en' ? 'Hinglish' : 'English';
    const day = L.dayIndex(state.scene);
    daySpans.forEach((s, i) => { s.textContent = t('day')[i]; s.classList.toggle('on', i <= day); });
    skip.textContent = t('skip');
    skip.hidden = !(state.step === 'open' && state.scene < 7);
  }

  // ---------- saving ----------
  // shortcut: leads post to one address and fall back to this phone's storage; replace with the Amuwa CRM API when automations are built.
  async function send(record) {
    if (!CONFIG.saveUrl) return false;
    try {
      await fetch(CONFIG.saveUrl, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(record) });
      return true;
    } catch { return false; }
  }
  async function saveLead() { // never throws, never blocks the next screen
    const lead = L.buildLead(state);
    if (await send({ type: 'lead', ...lead })) return;
    try { L.queueLead(localStorage, lead); } catch { /* storage blocked: nothing more we can do on this phone */ }
  }
  const counted = new Set();
  function countScene(scene) { // anonymous: how many visitors reach each scene
    if (counted.has(scene)) return;
    counted.add(scene);
    send({ type: 'scene', scene, at: new Date().toISOString() });
  }
  async function resendPending() {
    let list;
    try { list = L.takePending(localStorage); } catch { return; }
    for (const lead of list) if (!(await send({ type: 'lead', ...lead }))) L.queueLead(localStorage, lead);
  }

  // ---------- scene 1: two questions, then the shutter goes up ----------
  function askName() {
    state.step = 'name';
    say(t('askShop'));
    const input = el('input', { type: 'text', id: 'shop', maxLength: 40, autocomplete: 'organization',
      placeholder: CONFIG.sampleShop, value: state.shop });
    input.setAttribute('aria-label', t('askShop'));
    const error = el('p', { className: 'error' });
    error.setAttribute('role', 'alert');
    const submit = () => {
      const name = L.cleanShopName(input.value);
      if (!name) { error.textContent = t('shopError'); input.focus(); return; }
      state.shop = name;
      L.safeSet(sessionStorage, 'aiqr_shop', name);
      paintShop();
      if (new URLSearchParams(location.search).get('industry') === 'jewellery') { state.category = 'jewellery'; openShop(); }
      else askCategory();
    };
    input.oninput = () => { error.textContent = ''; };
    input.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
    controls.replaceChildren(input, error, cta(t('next'), submit));
    paintChrome();
  }
  function askCategory() {
    state.step = 'cat';
    say(t('askCategory'));
    const tiles = el('div', { className: 'tiles' });
    for (const [id, key] of [['jewellery', 'catJewellery'], ['salon', 'catSalon'], ['clinic', 'catClinic'], ['restaurant', 'catRestaurant']]) {
      const live = id === 'jewellery';
      const tile = el('button', { type: 'button', className: 'tile', disabled: !live }, t(key));
      if (!live) tile.append(el('small', { textContent: t('comingSoon') }));
      else tile.onclick = () => { state.category = id; tile.classList.add('on'); openShop(); };
      tiles.append(tile);
    }
    controls.replaceChildren(tiles);
    paintChrome();
  }
  function openShop() {
    state.step = 'open';
    token++;
    document.body.dataset.step = 'open';
    document.body.classList.add('open');
    controls.replaceChildren();
    say(L.fill(t('s1'), { shop: state.shop }));
    paintChrome();
    countScene(1);
    after(900, () => controls.replaceChildren(cta(t('next'), () => go(2))));
  }

  // ---------- scenes 2 to 7 ----------
  const WAIT = { 2: 6200, 3: 2400, 4: 3500, 5: 500, 6: 4600, 7: 1000 };
  // Overlays that sit on the shop drawing. Built once; text refreshed on every scene.
  const bubble = el('div', { className: 'bubble' });
  const rewind = el('div', { className: 'rewind' }, el('i'), el('i'), el('i'));
  const notifText = el('span');
  const notif = el('button', { type: 'button', className: 'notif', disabled: true }, notifText);
  const wa = el('div', { className: 'wa' });
  const leadsCount = el('span'), leadsTitle = el('span'), leadsList = el('ul');
  const leads = el('div', { className: 'leads' }, el('b', null, leadsTitle, leadsCount), leadsList);
  const cal = el('div', { className: 'cal' });
  const prizeOffer = el('b'), prizeCode = el('code'), prizeValid = el('small');
  const scHead = el('div', { className: 'sc-head' });
  scHead.dataset.shop = '';
  const scCard = el('div', { className: 'sc-card' }, el('div', { className: 'prize' }, prizeOffer, prizeCode, prizeValid));
  const sc = el('div', { className: 'sc' }, scHead, scCard);
  const confetti = el('div', { className: 'confetti' });
  fx.append(bubble, rewind, cal, leads, wa, notif, sc, confetti);
  let scratchCard = null;

  function burst() {
    const colours = ['#c9a24a', '#f1dfae', '#a3243f', '#1f4f58', '#e7c55e'];
    confetti.replaceChildren(...Array.from({ length: 40 }, (_, i) => {
      const piece = el('i');
      piece.style.setProperty('--x', Math.round(Math.random() * 100) + '%');
      piece.style.setProperty('--d', (Math.random() * 0.4).toFixed(2) + 's');
      piece.style.setProperty('--c', colours[i % colours.length]);
      return piece;
    }));
    setTimeout(() => confetti.replaceChildren(), 2200);
  }

  function paintFx() {
    bubble.textContent = t('speech');
    notifText.replaceChildren(L.fill(t('newLead'), { name: CONFIG.customerName }), el('small', { textContent: CONFIG.samplePhone }));
    wa.textContent = L.fill(t('waMessage'), { shop: state.shop || CONFIG.sampleShop });
    leadsTitle.textContent = t('leadsTitle');
    cal.replaceChildren(...t('cal').slice().reverse().map((text) => el('i', { textContent: text })));
    prizeOffer.textContent = CONFIG.coupon.offer;
    prizeCode.textContent = state.coupon;
    prizeValid.textContent = L.fill(t('valid'), { days: CONFIG.coupon.validDays });
  }
  let leadsTotal = 0;
  function addLead(name) {
    leadsList.append(el('li', { textContent: name }));
    leadsTotal++;
    if (leadsList.children.length > 3) leadsList.firstChild.remove(); // newest three, so the list never covers her face
    leadsCount.textContent = leadsTotal;
  }

  const ready = { // what appears once a scene's motion has played
    4() { // the one tap is his own buzzing phone
      notif.disabled = false;
      notif.classList.add('ready');
      notif.onclick = () => { notif.disabled = true; notif.classList.remove('ready'); go(5); };
      controls.replaceChildren(el('p', { className: 'hint', textContent: t('tapPhone') }));
    },
    5() { // he looks at her screen: scratch with a finger, or press Reveal
      const revealed = () => {
        controls.replaceChildren();
        if (!reduce) burst();
        after(2800, () => { // time to read the coupon
          stage.classList.add('done'); // she leaves; her name stays
          say(t('s5'));
          addLead(CONFIG.customerName);
          after(2600, () => controls.replaceChildren(cta(t('next'), () => go(6))));
        }, true);
      };
      scratchCard = scratchCard || AIQRScratch.mount(scCard, { hint: t('scratchHint'), onReveal: revealed });
      controls.replaceChildren(cta(t('reveal'), () => scratchCard.reveal(), 'ghost'));
    },
    6() { // one slider: his walk-ins, his rupees
      const fmt = (n) => L.formatRupees(Math.round(n), t('lakh'));
      const value = el('b', { textContent: state.walkIns });
      const figure = el('div', { className: 'figure' });
      const range = el('input', { type: 'range', min: CONFIG.slider.min, max: CONFIG.slider.max, step: CONFIG.slider.step, value: state.walkIns });
      range.setAttribute('aria-label', t('walkIns'));
      let shown = 0, raf = 0;
      const paint = () => {
        value.textContent = state.walkIns;
        const target = L.extraSales(state.walkIns);
        cancelAnimationFrame(raf);
        if (reduce) { shown = target; figure.textContent = fmt(shown); return; }
        const from = shown, start = performance.now();
        const tick = (now) => {
          const k = Math.min(1, (now - start) / 600);
          shown = from + (target - from) * (1 - Math.pow(1 - k, 3));
          figure.textContent = fmt(shown);
          if (k < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      };
      range.oninput = () => { state.walkIns = +range.value; paint(); };
      controls.replaceChildren(
        el('div', { className: 'panel' },
          el('label', null, t('walkIns') + ': ', value), range,
          el('small', { textContent: t('extraSales') }), figure,
          el('small', { className: 'fine', textContent: t('assumption') })),
        cta(t('next'), () => go(7)));
      paint();
    },
    7() { stage.hidden = true; showOffer(); },
  };

  function showOffer() {
    say(t('s7'));
    const pick = (choice) => { state.choice = choice; askDetails(); };
    const plans = CONFIG.plans.map((p) => {
      const card = el('div', { className: 'plan' + (p.recommended ? ' rec' : '') });
      if (p.recommended) card.append(el('span', { className: 'tag', textContent: t('recommended') }));
      card.append(el('h3', { textContent: p.name }),
        el('p', { className: 'price' }, L.formatRupees(p.price), el('small', { textContent: ' ' + t('perYear') })));
      if (p.points.length) card.append(el('ul', null, ...p.points.map((x) => el('li', { textContent: x }))));
      if (p.video) card.append(el('a', { className: 'watch', href: p.video, target: '_blank', rel: 'noopener', textContent: t('watch') }));
      card.append(cta(t('choose') + ' ' + p.name, () => pick(p.id), 'ghost'));
      return card;
    });
    controls.replaceChildren(cta(t('trial'), () => pick('trial')), el('p', { className: 'hint', textContent: t('trialNote') }), ...plans);
  }
  function askDetails() { // the only form, asked last
    const field = (id, labelKey, props) => {
      const input = el('input', { id, ...props });
      const error = el('p', { className: 'error' });
      error.setAttribute('role', 'alert');
      input.oninput = () => { error.textContent = ''; };
      return { input, error, label: el('label', { htmlFor: id, textContent: t(labelKey) }) };
    };
    const city = field('city', 'askCity', { type: 'text', autocomplete: 'address-level2', maxLength: 60, value: state.city });
    const phone = field('phone', 'askPhone', { type: 'tel', inputMode: 'numeric', autocomplete: 'tel-national', placeholder: '98765 43210', value: state.phone });
    const submit = () => {
      const c = city.input.value.trim(), p = L.cleanPhone(phone.input.value);
      city.error.textContent = c ? '' : t('cityError');
      phone.error.textContent = p ? '' : t('phoneError');
      if (!c) { city.input.focus(); return; }
      if (!p) { phone.input.focus(); return; }
      state.city = c; state.phone = p;
      saveLead();
      showNext();
    };
    phone.input.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
    controls.replaceChildren(city.label, city.input, city.error, phone.label, phone.input, phone.error,
      cta(t('submit'), submit), el('p', { className: 'hint', textContent: t('consent') }));
  }
  function showNext() {
    say(t('nextTitle'));
    controls.replaceChildren(el('ol', { className: 'steps' }, ...['next1', 'next2', 'next3'].map((k) => el('li', { textContent: t(k) }))));
  }
  function go(scene) {
    token++;
    state.scene = scene;
    document.body.dataset.scene = scene;
    document.body.classList.toggle('open', scene < 7); // scene 7: the shutter comes down
    AIQRScenes.show(scene);
    if (scene === 6 && leadsTotal < 2) CONFIG.sampleLeads.forEach((name, i) => after(2400 + i * 500, () => addLead(name)));
    controls.replaceChildren();
    stage.classList.remove('done');
    stage.hidden = false;
    if (scene === 5 && !state.coupon) state.coupon = L.makeCouponCode(CONFIG.coupon.prefix);
    paintFx();
    // scene 2's line lands as she fades; scene 5's comes after the reveal
    if (scene === 2) { say(''); after(4800, () => say(t('s2'))); }
    else say(scene === 5 ? t('scratchHint') : L.fill(t('s' + scene), { shop: state.shop }));
    paintChrome();
    countScene(scene);
    after(WAIT[scene], ready[scene] || (() => controls.replaceChildren(cta(t('next'), () => go(scene + 1)))));
  }

  // ---------- start ----------
  AIQRScenes.mount(stage);
  state.shop = L.cleanShopName(L.safeGet(sessionStorage, 'aiqr_shop')) || '';
  paintShop();
  langBtn.onclick = () => {
    state.lang = state.lang === 'en' ? 'hi' : 'en';
    if (state.step === 'name') askName(); else if (state.step === 'cat') askCategory();
    else { say(L.fill(t('s1'), { shop: state.shop })); controls.replaceChildren(cta(t('next'), () => go(2))); paintChrome(); }
  };
  skip.onclick = (e) => { e.preventDefault(); go(7); };
  resendPending();
  askName();

  globalThis.AIQRApp = { state, go, t, setShopName, el, cta, after, say, fx, controls, stage, ready, reduce };
})();
