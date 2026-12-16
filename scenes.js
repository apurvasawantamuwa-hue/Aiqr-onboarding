// The shop, seen from behind the owner's counter. All motion is CSS keyed on #stage[data-scene].
(function () {
  // Decorative QR: looks like one, scans to nothing.
  function qr(x, y, size) {
    const n = 11, c = size / n;
    let seed = 7, out = '';
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) {
      const fr = r < 3 ? r : r > n - 4 ? r - (n - 3) : -1;
      const fk = k < 3 ? k : k > n - 4 ? k - (n - 3) : -1;
      const finder = fr >= 0 && fk >= 0 && !(r > n - 4 && k > n - 4);
      const on = finder ? !(fr === 1 && fk === 1) : rnd() > 0.52;
      if (on) out += `<rect x="${(x + k * c).toFixed(2)}" y="${(y + r * c).toFixed(2)}" width="${c.toFixed(2)}" height="${c.toFixed(2)}"/>`;
    }
    return out;
  }

  function person(id, sari, drape) {
    return `<g id="${id}" class="person">
      <path class="sh" d="M-34 150 Q-38 74 0 64 Q38 74 34 150 Z" fill="${sari}"/>
      <path class="sh soft" d="M-8 66 Q8 100 30 150 L12 150 Q2 104 -16 72 Z" fill="${drape}"/>
      <circle class="sh" cx="0" cy="38" r="19" fill="#e2b48c"/>
      <path class="sh soft" d="M-20 38 Q-21 14 0 14 Q21 14 20 38 Q11 25 0 25 Q-11 25 -20 38Z" fill="#2b1d16"/>
      <path class="soft" d="M-7 45 Q0 51 7 45" fill="none" stroke="#7a3b2e" stroke-width="1.6" stroke-linecap="round"/>
      <circle class="soft" cx="0" cy="31" r="1.5" fill="#a3243f"/>
      ${id === 'priya' ? '<rect id="herPhone" x="24" y="96" width="13" height="22" rx="2.5" fill="#16323a"/>' : ''}
    </g>`;
  }

  function bust(x, y) {
    return `<path d="M${x} ${y} h30 l-5 30 h-20z" fill="#3a2a22"/>
      <path d="M${x + 5} ${y + 3} q10 18 20 0" fill="none" stroke="#c9a24a" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="${x + 15}" cy="${y + 14}" r="2.4" fill="#f1dfae"/>`;
  }

  const SVG = `<svg viewBox="0 0 360 380" role="img" aria-label="Your jewellery shop, seen from behind the counter">
    <rect width="360" height="262" fill="#f1e7d0"/>
    <rect y="262" width="360" height="118" fill="#e3d5b8"/>
    <rect x="70" y="14" width="220" height="44" rx="7" fill="#1f4f58"/>
    <rect x="74" y="18" width="212" height="36" rx="5" fill="none" stroke="#c9a24a" stroke-width="1"/>
    <text data-shop data-size="20" data-max="196" x="180" y="43" text-anchor="middle" font-size="20" font-weight="700" fill="#f1dfae"></text>
    <rect x="18" y="124" width="140" height="6" rx="2" fill="#c8b58d"/>
    <rect x="18" y="190" width="140" height="6" rx="2" fill="#c8b58d"/>
    ${bust(28, 94)}${bust(72, 94)}${bust(116, 94)}${bust(50, 160)}${bust(96, 160)}
    <rect x="262" y="84" width="82" height="178" rx="3" fill="#8a6a3f"/>
    <rect x="268" y="90" width="70" height="172" fill="#d6ebee"/>
    <rect x="268" y="200" width="70" height="62" fill="#c3dfe3"/>
    <g id="door"><rect x="268" y="90" width="70" height="172" fill="#6f4a25"/>
      <rect x="276" y="100" width="54" height="70" rx="2" fill="#86602f"/>
      <circle cx="328" cy="180" r="3.2" fill="#c9a24a"/></g>
    ${person('sister', '#3c7a6b', '#e0c36a')}
    ${person('priya', '#a3243f', '#e0c36a')}
    <rect y="288" width="360" height="92" fill="#17414a"/>
    <rect y="288" width="360" height="5" fill="#c9a24a"/>
    <rect y="296" width="360" height="2" fill="#2a5f69"/>
    <g id="tray"><rect x="124" y="302" width="68" height="26" rx="5" fill="#7a1f2b"/>
      <path d="M138 308 q20 22 40 0" fill="none" stroke="#e7c55e" stroke-width="3" stroke-linecap="round"/>
      <circle cx="158" cy="321" r="3" fill="#f6e7a8"/></g>
    <g id="stand">
      <rect x="-5" y="64" width="66" height="6" rx="2" fill="#123239"/>
      <rect width="56" height="66" rx="4" fill="#1f4f58"/>
      <rect x="4" y="4" width="48" height="58" rx="2" fill="#fff"/>
      <text x="28" y="13.5" text-anchor="middle" font-size="8" font-weight="800" fill="#1f4f58">AIQR</text>
      <text data-shop data-size="4.6" data-max="42" x="28" y="20.5" text-anchor="middle" font-size="4.6" font-weight="600" fill="#16323a"></text>
      <g fill="#16323a">${qr(11, 24, 34)}</g>
      <rect id="scanline" x="9" y="24" width="38" height="2" rx="1" fill="#c9a24a"/>
    </g>
    <g id="ownerPhone"><rect width="92" height="54" rx="7" fill="#0f1d21"/>
      <rect id="ownerScreen" x="4" y="4" width="84" height="46" rx="4" fill="#244a52"/>
      <text x="46" y="31" text-anchor="middle" font-size="9" font-weight="800" fill="#5d8f98">AIQR</text></g>
  </svg>`;

  let stage;
  function mount(el) {
    stage = el;
    el.insertAdjacentHTML('afterbegin', SVG); // static markup only; shop name goes in via textContent
    // --u = one drawing unit in pixels, so the HTML overlays scale with the drawing
    new ResizeObserver(() => el.style.setProperty('--u', el.clientWidth / 360 + 'px')).observe(el);
  }
  function show(scene) { stage.dataset.scene = scene; }

  globalThis.AIQRScenes = { mount, show };
})();
