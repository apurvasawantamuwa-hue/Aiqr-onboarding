// Flow: eight scenes on illustrated frames, language, skip, forms, saving.
(function () {
  const L = AIQRLogic;
  const $ = (s) => document.querySelector(s);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stage = $('#stage'), fx = $('#fx'), panel = $('#panel'), kicker = $('#kicker'), line = $('#line'), sub = $('#sub');
  const controls = $('#controls'), skip = $('#skip'), langBtn = $('#lang'), bar = $('#progress i');
  const frames = [...document.querySelectorAll('.frame')];

  const state = { scene: 1, lang: 'en', shop: '', category: '', walkIns: CONFIG.slider.start, choice: '', city: '', phone: '' };
  const t = (key) => COPY[state.lang][key];
  let token = 0; // cancels timers that belong to a scene we already left

  // frame = which picture; top = where the panel starts, as a share of the picture's height (it must hide the panel painted into the picture)
  const SCENES = {
    1: { frame: 1, top: 0.70 }, 2: { frame: 2, top: 0.735 }, 3: { frame: 3, top: 0.765 }, 4: { frame: 4, top: 0.775 },
    5: { frame: 5, top: 0.825 }, 6: { frame: 6, top: 0.745 }, 7: { frame: 3, top: 0.30 }, 8: { frame: 7, top: 0.40 },
  };
  const LAST = 8;

  function el(tag, props, ...kids) {
    const e = Object.assign(document.createElement(tag), props || {});
    e.append(...kids);
    return e;
  }
  function after(ms, fn) {
    const mine = token;
    setTimeout(() => { if (mine === token) fn(); }, reduce ? 0 : ms);
  }
  function cta(label, onClick, extra) {
    return el('button', { type: 'button', className: 'cta' + (extra ? ' ' + extra : ''), textContent: label, onclick: onClick });
  }
  function say(k, head, body) {
    for (const [node, text] of [[kicker, k], [line, head], [sub, body]]) {
      node.textContent = text || '';
      node.hidden = !text;
      node.classList.remove('in');
      void node.offsetWidth;
      node.classList.add('in');
    }
  }
  const fmt = (n) => L.formatRupees(Math.round(n), t('lakh'));

  // ---------- overlays on the picture ----------
  // The pictures have "Shree Jewellers" painted in. When he types another name, these cover the painted one.
  // The shop name is user input: textContent only, never innerHTML.
  const signText = el('span');
  const sign = el('div', { className: 'sign' }, signText);
  const pWa = el('div', { className: 'patch p-wa' }), pHead = el('div', { className: 'patch p-head' }), pBrand = el('div', { className: 'patch p-brand' });
  const streaks = el('div', { className: 'streaks' }, el('i'), el('i'), el('i'));
  const hot = el('button', { type: 'button', className: 'hot' });
  const wave = el('div', { className: 'wave' });
  const scratchBox = el('div', { className: 'scratch' });
  const confetti = el('div', { className: 'confetti' });
  const salesLabel = el('small'), salesFigure = el('b');
  const sales = el('div', { className: 'sales' }, salesLabel, salesFigure);
  const dust = el('div', { className: 'dust' }, ...Array.from({ length: 10 }, (_, i) => {
    const p = el('i');
    p.style.setProperty('--x', 22 + i * 6 + '%');
    p.style.setProperty('--t', 6 + (i % 4) * 1.5 + 's');
    p.style.setProperty('--d', i * 0.9 + 's');
    return p;
  }));
  fx.append(dust, sign, pWa, pHead, pBrand, streaks, wave, hot, scratchBox, sales, confetti);
  let scratchCard = null;

  function paintShop(name) {
    const shop = L.cleanShopName(name) || '';
    const custom = !!shop && shop.toLowerCase() !== CONFIG.bakedShop.toLowerCase();
    signText.textContent = shop;
    sign.style.fontSize = Math.max(2.6, Math.min(7.4, 118 / Math.max(shop.length, 1))) + 'cqw';
    pWa.textContent = L.fill(t('waMessage'), { shop });
    pHead.textContent = L.fill(t('gift'), { shop });
    pBrand.textContent = shop;
    for (const node of [sign, pWa, pHead, pBrand]) node.classList.toggle('on', custom);
  }
  function burst() {
    const colours = ['#e2b857', '#f6dc8f', '#e0457b', '#3fb7a5', '#ffffff'];
    confetti.replaceChildren(...Array.from({ length: 44 }, (_, i) => {
      const piece = el('i'), angle = Math.random() * Math.PI * 2, far = 20 + Math.random() * 38;
      piece.style.setProperty('--x', (Math.cos(angle) * far).toFixed(1) + 'cqw');
      piece.style.setProperty('--y', (Math.sin(angle) * far + 14).toFixed(1) + 'cqw');
      piece.style.setProperty('--d', (Math.random() * 0.25).toFixed(2) + 's');
      piece.style.setProperty('--c', colours[i % colours.length]);
      return piece;
    }));
    setTimeout(() => confetti.replaceChildren(), 2000);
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

  // ---------- scenes ----------
  function show(scene) {
    const spec = SCENES[scene];
    frames.forEach((f) => f.classList.toggle('on', +f.dataset.f === spec.frame));
    panel.style.setProperty('--top', spec.top);
  }
  function go(scene) {
    token++;
    state.scene = scene;
    document.body.dataset.scene = scene;
    controls.replaceChildren();
    hot.classList.remove('ready');
    bar.style.width = scene / LAST * 100 + '%';
    skip.textContent = t('skip');
    skip.hidden = scene === 1 || scene >= 7;
    countScene(scene);
    if (scene === 3 && !reduce) { // the picture shudders and runs back before the stand appears
      say(t('k3'), '', '');
      stage.classList.add('rw');
      after(800, () => { stage.classList.remove('rw'); show(3); say(t('k3'), t('s3'), t('b3')); after(900, ready[3]); });
      return;
    }
    show(scene);
    say(t('k' + scene), t('s' + scene), t('b' + scene));
    after(scene === 1 ? 0 : 900, ready[scene]);
  }
  const nextButton = (scene) => () => controls.replaceChildren(cta(t('next'), () => go(scene + 1)));

  const ready = {
    1() { // one field and one tap: his name goes up on the signboard as he types
      const input = el('input', { type: 'text', id: 'shop', maxLength: 40, autocomplete: 'organization', placeholder: CONFIG.bakedShop, value: state.shop });
      input.setAttribute('aria-label', t('s1'));
      const error = el('p', { className: 'error' });
      error.setAttribute('role', 'alert');
      const submit = () => {
        const name = L.cleanShopName(input.value);
        if (!name) { error.textContent = t('shopError'); input.focus(); return; }
        state.shop = name;
        state.category = 'jewellery';
        L.safeSet(sessionStorage, 'aiqr_shop', name);
        paintShop(name);
        go(2);
      };
      input.oninput = () => { error.textContent = ''; paintShop(input.value); };
      input.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
      const chips = el('div', { className: 'chips' });
      for (const [id, key] of [['jewellery', 'catJewellery'], ['salon', 'catSalon'], ['clinic', 'catClinic'], ['restaurant', 'catRestaurant']]) {
        const live = id === 'jewellery';
        const chip = el('button', { type: 'button', className: 'chip' + (live ? ' live' : ''), disabled: !live }, t(key));
        if (live) chip.onclick = submit; else chip.append(el('small', { textContent: t('comingSoon') }));
        chips.append(chip);
      }
      controls.replaceChildren(input, error, chips, el('p', { className: 'hint', textContent: t('pickHint') }));
    },
    2: nextButton(2),
    3: nextButton(3),
    4() {
      hot.setAttribute('aria-label', t('tapPhone'));
      hot.classList.add('ready');
      hot.onclick = () => go(5);
      controls.replaceChildren(cta(t('tapPhone'), () => go(5), 'ghost'));
    },
    5() { // the coupon is in the picture; a gold layer on top is what he scratches away
      const revealed = () => {
        if (!reduce) burst();
        say(t('k5'), t('s5done'), t('b5done'));
        controls.replaceChildren();
        after(1200, nextButton(5));
      };
      scratchBox.replaceChildren();
      scratchCard = AIQRScratch.mount(scratchBox, { hint: t('scratchHint'), onReveal: revealed });
      controls.replaceChildren(cta(t('reveal'), () => scratchCard.reveal(), 'ghost'));
    },
    6() { // one slider: his walk-ins, his rupees
      const value = el('b', { textContent: state.walkIns });
      const range = el('input', { type: 'range', min: CONFIG.slider.min, max: CONFIG.slider.max, step: CONFIG.slider.step, value: state.walkIns });
      range.setAttribute('aria-label', t('walkIns'));
      salesLabel.textContent = t('extraSales');
      let shown = 0, raf = 0;
      const paint = () => {
        value.textContent = state.walkIns;
        const target = L.extraSales(state.walkIns);
        cancelAnimationFrame(raf);
        if (reduce) { shown = target; salesFigure.textContent = fmt(shown); return; }
        const from = shown, start = performance.now();
        const tick = (now) => {
          const k = Math.min(1, (now - start) / 600);
          shown = from + (target - from) * (1 - Math.pow(1 - k, 3));
          salesFigure.textContent = fmt(shown);
          if (k < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      };
      range.oninput = () => { state.walkIns = +range.value; paint(); };
      controls.replaceChildren(
        el('div', { className: 'range' }, el('label', null, t('walkIns') + ': ', value), range),
        el('p', { className: 'fine', textContent: t('assumption') }),
        cta(t('next'), () => go(7)));
      paint();
    },
    7() { // the lesson: what he just watched, in four steps, and why it beats a normal QR
      const steps = el('ol', { className: 'steps' }, ...t('steps').map(([head, body]) => el('li', null, el('b', { textContent: head }), el('span', { textContent: body }))));
      const vs = el('div', { className: 'vs' }, el('div', { className: 'h old', textContent: t('vsTitle') }), el('div', { className: 'h new', textContent: t('vsOurs') }));
      for (const [old, ours] of t('vs')) vs.append(el('div', { className: 'old', textContent: old }), el('div', { className: 'new', textContent: ours }));
      controls.replaceChildren(steps, vs, cta(t('seePlans'), () => go(8)));
    },
    8() {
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
      controls.replaceChildren(cta(t('trial'), () => pick('trial')), ...plans);
    },
  };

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
      say(t('k8'), t('nextTitle'), '');
      controls.replaceChildren(el('ol', { className: 'steps plain' }, ...['next1', 'next2', 'next3'].map((k) => el('li', null, el('b', { textContent: t(k) })))));
    };
    for (const f of [city, phone]) f.input.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
    controls.replaceChildren(city.label, city.input, city.error, phone.label, phone.input, phone.error,
      cta(t('submit'), submit), el('p', { className: 'hint', textContent: t('consent') }),
      cta('‹ ' + t('seePlans'), () => go(8), 'ghost'));
  }

  // ---------- start ----------
  state.shop = L.cleanShopName(L.safeGet(sessionStorage, 'aiqr_shop')) || '';
  paintShop(state.shop);
  langBtn.onclick = () => {
    const typed = $('#shop') ? $('#shop').value : state.shop;
    state.lang = state.lang === 'en' ? 'hi' : 'en';
    document.documentElement.lang = state.lang === 'en' ? 'en' : 'hi-Latn';
    langBtn.textContent = state.lang === 'en' ? 'Hinglish' : 'English';
    state.shop = typed; // keep what he was typing
    go(1);
    paintShop(typed);
  };
  skip.onclick = (e) => { e.preventDefault(); go(LAST); };
  resendPending();
  go(1);

  globalThis.AIQRApp = { state, go };
})();
