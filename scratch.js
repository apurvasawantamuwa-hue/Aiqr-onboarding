// The golden scratch card: a gold layer on a canvas that a finger or mouse rubs away.
(function () {
  function mount(container, { hint, onReveal }) {
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true'); // the Reveal button is the accessible route
    container.append(canvas);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let revealed = false, drawing = false, last = null, checked = 0;

    function paint() {
      const r = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      const g = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      g.addColorStop(0, '#e7c55e'); g.addColorStop(0.5, '#f6e7a8'); g.addColorStop(1, '#c9a24a');
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#6b4f12';
      ctx.font = `700 ${Math.round(canvas.height * 0.12)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const words = hint.split(' '), mid = Math.ceil(words.length / 2);
      ctx.fillText(words.slice(0, mid).join(' '), canvas.width / 2, canvas.height * 0.42, canvas.width * 0.9);
      ctx.fillText(words.slice(mid).join(' '), canvas.width / 2, canvas.height * 0.58, canvas.width * 0.9);
    }

    function point(e) {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) * canvas.width / r.width, y: (e.clientY - r.top) * canvas.height / r.height };
    }
    function rub(e) {
      const p = point(e);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineWidth = canvas.width * 0.16;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo((last || p).x, (last || p).y);
      ctx.lineTo(p.x + 0.01, p.y);
      ctx.stroke();
      last = p;
    }
    function check() {
      if (revealed) return;
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      if (AIQRLogic.erasedRatio(data, 16) >= 0.5) reveal();
    }
    function reveal() {
      if (revealed) return; // one card, one reveal
      revealed = true;
      canvas.classList.add('gone');
      onReveal();
    }

    canvas.addEventListener('pointerdown', (e) => { if (revealed) return; drawing = true; last = null; try { canvas.setPointerCapture(e.pointerId); } catch { /* capture is a nicety */ } rub(e); });
    canvas.addEventListener('pointermove', (e) => {
      if (!drawing || revealed) return;
      rub(e);
      if (Date.now() - checked > 200) { checked = Date.now(); check(); } // clears itself mid-drag, like the real card
    });
    const stop = () => { if (drawing) { drawing = false; check(); } };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);

    paint();
    return { reveal };
  }

  globalThis.AIQRScratch = { mount };
})();
