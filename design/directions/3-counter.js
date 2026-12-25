/* 3. The counter: a real object. Moulded shell, liquid crystal display, two big keys, a dial, printed scorecard. */
{
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', A: 'abcefg', d: 'bcdeg', '-': 'g', ' ': '' };
const SHAPE = { a: '10,2 46,2 38,11 18,11', b: '48,4 48,46 39,41 39,13', c: '48,50 48,92 39,83 39,55', d: '10,94 46,94 38,85 18,85', e: '8,50 8,92 17,83 17,55', f: '8,4 8,46 17,41 17,13', g: '11,48 17,43.5 39,43.5 45,48 39,52.5 17,52.5' };
const digit = (c) => `<svg viewBox="0 0 56 96" aria-hidden="true"><g transform="skewX(-5) translate(5 0)">${Object.entries(SHAPE).map(([k, pts]) => `<polygon class="${(SEG[c] ?? '').includes(k) ? 'on' : ''}" points="${pts}"/>`).join('')}</g></svg>`;
const digits = (s, n = 2) => String(s).padStart(n, ' ').split('').map(digit).join('');
const screws = '<i class="sw" style="left:16px;top:58px"></i><i class="sw" style="right:16px;top:58px"></i><i class="sw" style="left:16px;bottom:18px"></i><i class="sw" style="right:16px;bottom:18px"></i>';
const MODES = [['Match', 'Score a match', 'Best of 3, against Carlos', 'live'], ['Practice', '12 drills', 'First serves, 65% target', null], ['Review', '7-6 2-6 6-2', 'Beat Carlos yesterday', 'match'], ['Import', 'From video', 'Score a match you filmed', null]];
DIRECTIONS.push({
  id: 'counter', name: 'The counter', font: 'Instrument+Sans:wdth,wght@75..100,400..700', stage: ['#c9cbc6', '#16181a'],
  idea: 'A beautiful object you’d want in your tennis bag: a moulded shell, a liquid crystal score, two keys with real travel, and a card that prints when you finish.',
  good: 'Everything you touch feels physical, and the score is readable across a court in full sun.', cost: 'Charming but nostalgic. Dense stats have to fit on the printed card.',
  tip: 'Turn the dial, press the keys, then open the report to print it.',
  css: `
.counter{background:linear-gradient(168deg,#e9eae6,#d3d5cf 55%,#c2c4be);color:#1b1d1f;font-family:"Instrument Sans",Helvetica,sans-serif;font-weight:550}
.counter button{color:inherit}.counter .sw{position:absolute;width:12px;height:12px;border-radius:50%;background:linear-gradient(140deg,#8f928c,#dcded8);box-shadow:inset 0 1px 1px #0006,0 1px 0 #fff}.counter .sw::after{content:"";position:absolute;left:2px;right:2px;top:5px;height:2px;background:#5a5d58;transform:rotate(32deg)}
.counter .brand{position:absolute;left:0;right:0;top:51px;text-align:center;font-size:17px;font-weight:650}
.counter .lcd{position:absolute;left:24px;right:24px;border-radius:20px;background:#24272a;padding:13px;box-shadow:inset 0 2px 5px #000b,0 1px 0 #fffc,0 -1px 0 #0002}
.counter .gl{position:relative;border-radius:9px;background:linear-gradient(165deg,#c3cdb2,#aab69a);box-shadow:inset 0 5px 12px #38412e80,inset 0 0 0 1px #59634b;color:#1c2318;padding:14px 16px;overflow:hidden;height:100%}
.counter .gl::after{content:"";position:absolute;inset:0;background:linear-gradient(112deg,#ffffff24 0 30%,#fff0 30.3%);pointer-events:none}
.counter polygon{fill:#1c2318;opacity:.055;transition:opacity .09s}.counter polygon.on{opacity:.94}
.counter .dg{display:inline-flex;gap:2px;filter:drop-shadow(2px 3px 0 #1c231826)}.counter .dg svg{height:1em;width:.583em;display:block}
.counter .key{position:relative;display:block;border-radius:26px;background:#0b0c0d;padding:0;box-shadow:0 1px 0 #fff,inset 0 2px 4px #000}
.counter .key span{position:absolute;inset:4px 4px 12px;border-radius:22px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-size:24px;font-weight:650;transition:transform .07s,box-shadow .07s;box-shadow:inset 0 2px 1px #fff6,inset 0 -10px 18px #0002,0 8px 0 var(--lip),0 12px 14px #0005;background:var(--cap);color:var(--tx)}
.counter .key:active span{transform:translateY(7px);box-shadow:inset 0 2px 1px #fff3,inset 0 10px 18px #0003,0 1px 0 var(--lip)}
.counter .key::after{content:""}.counter .yel{--cap:radial-gradient(120% 90% at 50% 10%,#ecfa5e,#d5e534 70%,#c6d626);--lip:#8f9c14;--tx:#1b1d1f}.counter .blk{--cap:radial-gradient(120% 90% at 50% 10%,#4b4f53,#303336 70%,#26292b);--lip:#0e0f10;--tx:#fff}.counter .wht{--cap:radial-gradient(120% 90% at 50% 10%,#fff,#eeefeb 70%,#e1e3dd);--lip:#a2a59e;--tx:#1b1d1f}
.counter .small span{font-size:17px}.counter .dial{position:absolute;left:95px;top:402px;width:200px;height:200px}.counter .ring{position:absolute;inset:0;border-radius:50%;background:linear-gradient(150deg,#b1b4ad,#f3f4f0);box-shadow:inset 0 3px 8px #0005,0 1px 0 #fff}
.counter .knob{position:absolute;inset:16px;border-radius:50%;background:repeating-conic-gradient(#3b3e41 0 3deg,#17191b 3deg 6deg);box-shadow:0 18px 22px -4px #0008,0 4px 6px #0006;transition:transform .5s cubic-bezier(.2,1.5,.35,1)}
.counter .knob::before{content:"";position:absolute;inset:14px;border-radius:50%;background:conic-gradient(from 20deg,#46494d,#25282a,#54585c,#26292b,#4a4e51,#232628,#46494d);box-shadow:inset 0 1px 1px #fff5,0 1px 3px #000}.counter .knob::after{content:"";position:absolute;left:50%;top:20px;width:7px;height:34px;margin-left:-3.5px;border-radius:4px;background:#e1f53e;box-shadow:0 0 0 1px #0006}
.counter .md{position:absolute;min-height:44px;min-width:76px;font-size:18px;font-weight:600;opacity:.62}.counter .md[aria-pressed=true]{opacity:1;font-weight:700}
.counter .led{width:10px;height:10px;border-radius:50%;background:#ff3b28;box-shadow:0 0 9px #ff3b28,inset 0 1px 1px #fff9}
.counter .gr{display:grid;grid-template-columns:1fr auto;align-items:center}.counter .slot{position:absolute;left:18px;right:18px;top:236px;height:18px;border-radius:9px;background:#0c0d0e;box-shadow:inset 0 3px 6px #000,0 1px 0 #fff}
.counter .out{position:absolute;left:0;right:0;top:246px;bottom:0;overflow:hidden}.counter .roll{height:100%;overflow-y:auto;scrollbar-width:none;padding:0 32px 40px}
.counter .paper{background:linear-gradient(#0003,#fff0 16px),#fbfbf8;padding:30px 22px 34px;box-shadow:0 14px 26px #0004;font-size:16px;font-stretch:88%;clip-path:polygon(0 0,100% 0,100% calc(100% - 9px),${Array.from({ length: 33 }, (_, i) => `${100 - (i + 1) * 3.03}% calc(100% - ${i % 2 ? 9 : 0}px)`).join(',')},0 100%)}
.counter .paper h3{margin:0 0 2px;font-size:29px;font-weight:700;letter-spacing:-.02em;line-height:1.05}.counter .paper table{width:100%;border-collapse:collapse;font-size:18px;font-variant-numeric:tabular-nums}.counter .paper td{padding:8px 0;border-bottom:1.5px dashed #b5b7b0}.counter .paper td:not(:first-child){text-align:right;font-weight:700;width:58px}
.counter .bars{display:block;width:100%;margin:20px 0 6px}`,
  home(p, go) {
    p.innerHTML = `${screws}<div class="brand">Seam</div>
      <div class="lcd" style="top:92px;height:262px"><div class="gl"><div style="display:flex;justify-content:space-between;font-size:16px"><span>Sam</span><span>Rating</span></div>
      <div class="dg" style="font-size:88px;margin:10px 0 14px;justify-content:flex-end;width:100%">${digits('1515', 4)}</div>
      <div style="border-top:2px solid #1c2318;padding-top:11px" aria-live="polite"><div class="m1" style="font-size:25px;font-weight:700;line-height:1.1"></div><div class="m2" style="font-size:16px;margin-top:3px"></div></div></div></div>
      <div class="dial"><div class="ring"></div><div class="knob"></div></div>
      ${MODES.map(([n], i) => `<button class="md" data-m="${i}" style="${['left:157px;top:362px', 'left:300px;top:480px', 'left:157px;top:600px', 'left:12px;top:480px'][i]}">${n}</button>`).join('')}
      <button class="key yel" data-start style="position:absolute;left:24px;right:24px;bottom:52px;height:118px"><span style="font-size:28px">Start</span></button>`;
    let turn = 0, mode = 0; const knob = $('.knob', p);
    const set = (m) => { turn += ((m - mode + 6) % 4) - 2; mode = m; knob.style.transform = `rotate(${turn * 90}deg)`; $('.m1', p).textContent = MODES[m][1]; $('.m2', p).textContent = MODES[m][2]; $('.key span', p).textContent = MODES[m][3] === 'match' ? 'Open' : 'Start'; $$('.md', p).forEach((b, i) => b.setAttribute('aria-pressed', i === m)); };
    set(0); $$('.md', p).forEach((b) => b.addEventListener('click', () => set(Number(b.dataset.m)))); $('.dial', p).addEventListener('click', () => set((mode + 1) % 4));
    $('[data-start]', p).addEventListener('click', () => MODES[mode][3] && go(MODES[mode][3]));
    if (!still) { const all = $$('.gl polygon.on', p); all.forEach((x, i) => x.animate([{ opacity: 0.05 }, { opacity: 0.94 }], { duration: 60, delay: 150 + i * 28, fill: 'backwards' })); }
  },
  live(p, g) {
    p.innerHTML = `${screws}<div class="brand" style="display:flex;justify-content:center;gap:9px;align-items:center"><i class="led"></i>42:10</div>
      <div class="lcd" style="top:92px;height:396px"><div class="gl" style="padding:12px 14px">${[1, 0].map((i) => `<div style="height:158px"><div style="display:flex;justify-content:space-between;align-items:center;font-size:21px;font-weight:700;height:30px"><span style="display:flex;gap:9px;align-items:center">${NAMES[i]}<i data-srv="${i}" style="width:13px;height:13px;border-radius:50%;background:#1c2318"></i></span></div>
      <div style="display:flex;justify-content:space-between;align-items:flex-end"><span class="dg" style="font-size:54px;gap:9px" data-row="${i}"></span><span class="dg" style="font-size:122px" data-n="${i}"></span></div></div>`).join(`<div style="border-top:2px solid #1c2318;margin:2px 0 8px"></div>`)}<div class="msg" aria-live="polite" style="position:absolute;left:14px;bottom:9px;font-size:17px;font-weight:700"></div></div></div>
      <button class="key blk" data-pt="1" style="position:absolute;left:24px;top:512px;width:342px;height:92px" aria-label="Point to Carlos"><span>Carlos</span></button>
      <button class="key yel" data-pt="0" style="position:absolute;left:24px;top:616px;width:342px;height:126px" aria-label="Point to Sam"><span style="font-size:32px">My point</span></button>
      <button class="key wht small" data-undo style="position:absolute;left:48px;top:756px;width:140px;height:62px"><span>Undo</span></button><button class="key wht small" data-end style="position:absolute;right:48px;top:756px;width:140px;height:62px"><span>End</span></button>`;
    wire(p, g, (e, w) => {
      [0, 1].forEach((i) => { const n = $(`[data-n="${i}"]`, p), t = g.winner === null ? g.label(i) : String(g.setsWon(i)); if (n.dataset.v !== t) { n.dataset.v = t; n.innerHTML = digits(t === 'Ad' ? 'Ad' : t); n.setAttribute('role', 'img'); n.setAttribute('aria-label', t); } const row = $(`[data-row="${i}"]`, p); row.innerHTML = g.row(i).map((x) => digit(String(x))).join(''); $(`[data-srv="${i}"]`, p).style.opacity = g.server === i && g.winner === null ? 0.94 : 0.07; });
      $('.msg', p).textContent = g.status();
      if (w !== null && e !== 'point' && !still) $$('.dg', p).forEach((d) => d.animate([{ opacity: 1 }, { opacity: 0.05 }, { opacity: 1 }, { opacity: 0.05 }, { opacity: 1 }], { duration: 620, easing: 'steps(5)' }));
    });
  },
  match(p) {
    const W = 282, bw = W / REPORT.n; let run = 0; const bars = REPORT.points.map((q, i) => { run += q.w === 0 ? 1 : -1; return [i * bw, run]; }), mx = Math.max(...bars.map((b) => Math.abs(b[1])));
    p.innerHTML = `<i class="sw" style="left:16px;top:58px"></i><i class="sw" style="right:16px;top:58px"></i><div class="brand">Seam</div>
      <div class="lcd" style="top:92px;height:126px"><div class="gl" style="display:flex;align-items:center;justify-content:space-between;padding:0 14px">${REPORT.sets.map((s) => `<span class="dg" role="img" aria-label="${s.join(' to ')}" style="font-size:43px;gap:0">${digit(String(s[0]))}${digit('-').replace('viewBox="0 0 56 96"', 'viewBox="8 0 40 96"')}${digit(String(s[1]))}</span>`).join('')}</div></div>
      <div class="slot"></div><div class="out"><div class="roll"><div class="paper"><h3>Sam beat Carlos</h3><div style="margin-bottom:14px">Club courts, clay. 1 hour 17.</div>
      <table><tr><td></td><td>Sam</td><td>Carlos</td></tr>${REPORT.stats.map(([n, a, b, u = '']) => `<tr><td>${n}</td><td>${a}${u}</td><td>${b}${u}</td></tr>`).join('')}</table>
      <svg class="bars" viewBox="0 0 ${W} 96" role="img" aria-label="Your lead in points through the match">${bars.map(([x, v]) => `<rect x="${x.toFixed(1)}" y="${(v > 0 ? 48 - (v / mx) * 46 : 48).toFixed(1)}" width="${(bw * 0.72).toFixed(2)}" height="${Math.max(1, (Math.abs(v) / mx) * 46).toFixed(1)}" fill="${v > 0 ? '#1b1d1f' : '#9a9d95'}"/>`).join('')}</svg>
      <div style="margin-bottom:22px">Points ahead (black) or behind (grey), start to finish.</div>
      <div style="border:2.5px solid #1b1d1f;border-radius:12px;padding:14px 16px"><b style="font-size:20px">Turning point</b><br>${TURN_TEXT}<br>Chance of winning ${Math.round(TURN.before * 100)}% to ${Math.round(TURN.after * 100)}%.</div>
      <button class="key yel" style="width:100%;height:78px;margin-top:22px"><span style="font-size:20px">Watch the point</span></button></div></div></div>`;
    const steps = 16; spring($('.paper', p), Array.from({ length: steps + 1 }, (_, i) => ({ transform: `translateY(${-100 + (100 * i) / steps}%)` })), { duration: 1700, easing: `steps(${steps * 3})` });
  },
});
}
