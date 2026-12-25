/* 1. Center court: the screen is a court seen from above, and the app wears the surface you play on. */
{
const X = [30, 71, 319, 360];
const lines = (t, b, sv) => { const m = (t + b) / 2; return `<svg class="lines" viewBox="0 0 390 844" aria-hidden="true"><rect class="in" x="30" y="${t}" width="330" height="${b - t}"/><g class="ln"><path d="M30 ${t}H360V${b}H30ZM71 ${t}V${b}M319 ${t}V${b}M71 ${m - sv}H319M71 ${m + sv}H319M195 ${m - sv}V${m + sv}"/><path d="M195 ${t}v9M195 ${b}v-9"/></g></svg>`; };
const net = (y) => `<div class="net" style="top:${y}px" aria-hidden="true"></div>`;
const SURF = [['hard', 'Hard'], ['clay', 'Clay'], ['grass', 'Grass']];
const paint = (s) => { $$('.court').forEach((e) => (e.dataset.s = s)); $$('.court [data-surf]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.surf === s)); };
DIRECTIONS.push({
  id: 'court', name: 'Center court', font: 'Archivo:wdth,wght@62..125,400..900', stage: ['#1b3a78', '#fff'],
  idea: 'The screen is a tennis court. Every section sits in a real part of it, and the whole app repaints to the surface you play on.',
  good: 'Nobody could mistake it for another app. Scoring is just tapping the side that won.', cost: 'A strong layout: new features have to earn a place on the court.',
  tip: 'Tap either half to score. Change the surface under the baseline.',
  css: `
.court{--in:#2f66c4;--out:#23509f;--deep:#17397a;background:var(--out);color:#fff;font-family:Archivo,sans-serif;font-stretch:80%;transition:background .7s}
.court[data-s=clay]{--in:#cf6034;--out:#b34b23;--deep:#7c2f12}.court[data-s=grass]{--in:#4d9040;--out:#3a7431;--deep:#20501a}
.court .lines{position:absolute;inset:0;width:390px;height:844px}.court .in{fill:var(--in);transition:fill .7s}.court .ln{stroke:#fff;stroke-width:4;fill:none}
.court .grain{z-index:3;position:absolute;inset:0;pointer-events:none;opacity:.5;mix-blend-mode:soft-light;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3'/%3E%3CfeColorMatrix values='0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 1.1 0'/%3E%3C/filter%3E%3Crect width='220' height='220' filter='url(%23n)'/%3E%3C/svg%3E")}
.court[data-s=grass] .stripes{opacity:.13}.court .stripes{position:absolute;inset:0;opacity:0;transition:opacity .7s;background:repeating-linear-gradient(#fff0 0 44px,#fff 44px 88px)}
.court .net{position:absolute;left:12px;right:12px;height:26px;margin-top:-6px;border-top:7px solid #fff;background:repeating-linear-gradient(45deg,#0b1220b0 0 1.5px,#0000 1.5px 5px),repeating-linear-gradient(-45deg,#0b1220b0 0 1.5px,#0000 1.5px 5px),#0b122033;box-shadow:0 14px 10px -6px #0004}
.court .net::before,.court .net::after{content:"";position:absolute;top:-11px;width:9px;height:36px;border-radius:4px;background:#101820}.court .net::before{left:-7px}.court .net::after{right:-7px}
.court button{color:inherit}.court .box{position:absolute;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;gap:2px;border-radius:0}
.court button.box:active,.court .half:active{background:#ffffff24}
.court .big{font-size:50px;font-weight:800;line-height:.95;letter-spacing:-.02em;font-stretch:72%}.court .lb{font-size:16px;font-weight:600}
.court .alley{position:absolute;width:39px;overflow:hidden}.court .alley i{position:absolute;left:0;right:0;bottom:0;background:#ffffff38}
.court .alley b{position:absolute;left:50%;top:77%;white-space:nowrap;font-size:14px;font-weight:650;transform:translate(-50%,-50%) rotate(-90deg)}
.court .go{position:absolute;left:71px;top:600px;width:248px;height:204px;display:flex;flex-direction:column;align-items:center;justify-content:space-between;font-size:33px;font-weight:800;font-stretch:72%;letter-spacing:-.01em;padding-top:26px}
.court .go .ball{width:92px;filter:drop-shadow(10px 14px 6px #0005);transition:transform .35s cubic-bezier(.2,1.6,.4,1)}.court .go:hover .ball{transform:translateY(-10px) rotate(24deg)}.court .go:active .ball{transform:scale(.9)}
.court .surf{position:absolute;bottom:0;height:62px;width:104px;display:flex;align-items:center;font-size:15px;font-weight:650}
.court .surfs{position:absolute;left:18px;bottom:16px;display:flex;gap:0}.court .surfs button{width:44px;height:44px;padding:8px}.court .surfs i{display:block;width:28px;height:28px;border-radius:50%;border:2.5px solid #fff8}
.court .surfs [aria-pressed=true] i{border-color:#fff;box-shadow:0 0 0 3px #fff5}
.court .half{position:absolute;left:0;right:0;height:422px;display:block;width:390px}
.court .num{position:absolute;left:0;right:0;text-align:center;font-size:212px;font-weight:850;line-height:1;letter-spacing:-.03em;font-stretch:68%;-webkit-text-stroke:22px var(--in);paint-order:stroke fill}
.court .who{position:absolute;left:84px;right:84px;display:flex;justify-content:space-between;align-items:baseline;font-size:25px;font-weight:750}.court .who span{letter-spacing:.22em;margin-right:-.22em;font-variant-numeric:tabular-nums}
.court .live-ball{position:absolute;left:0;top:0;width:38px;height:38px;pointer-events:none}.court .live-ball .ball{width:38px;filter:drop-shadow(5px 7px 3px #0006)}
.court .mark{position:absolute;width:26px;height:18px;margin:-9px -13px;border-radius:50%;background:#fff;opacity:0;pointer-events:none}
.court .plate{z-index:2;position:absolute;left:50%;top:434px;transform:translate(-50%,-50%);background:#101820;border-radius:6px;padding:7px 16px 8px;font-size:17px;font-weight:700;white-space:nowrap;pointer-events:none}
.court .bar{position:absolute;left:0;right:0;display:flex;justify-content:space-between;align-items:center;padding:0 8px;font-size:15px;font-weight:650}.court .bar{pointer-events:none}.court .bar button{pointer-events:auto}.court .bar button,.court .bar span{min-height:44px;padding:0 12px;display:flex;align-items:center;gap:8px}
.court .rec i{width:10px;height:10px;border-radius:50%;background:#ff4b3a;box-shadow:0 0 0 2px #fff}
.court .rep{position:relative;padding:64px 30px 60px}.court .rep h3{font-size:56px;line-height:.9;font-weight:850;font-stretch:68%;letter-spacing:-.02em;word-spacing:.1em;margin:0 0 14px}
.court .sc{display:grid;grid-template-columns:1fr repeat(3,44px);font-size:27px;font-weight:750;row-gap:2px;margin-bottom:24px;font-variant-numeric:tabular-nums}.court .sc span:not(.n){text-align:center}.court .sc .lo{opacity:.62;font-weight:500}
.court .map{position:relative;height:404px;margin:0 -30px;background:var(--in);border-block:4px solid #fff;overflow:hidden}.court .map svg{width:390px;height:404px;display:block}
.court .chips{display:flex;gap:4px;margin:14px -8px 6px}.court .chips button{min-height:44px;padding:0 13px;font-size:16px;font-weight:650;border-bottom:4px solid #0000}.court .chips [aria-pressed=true]{border-color:#fff}
.court .st{display:grid;grid-template-columns:64px 1fr 64px;align-items:end;padding:14px 0 10px;border-bottom:3px solid #fff}.court .st b{font-size:32px;font-weight:800;font-stretch:72%;line-height:1}.court .st b:last-child{text-align:right;opacity:.78}.court .st span{text-align:center;font-size:16px;font-weight:600}
.court .turn{margin:28px -30px 0;padding:24px 30px;background:var(--deep);transition:background .7s}.court .turn p{margin:4px 0 14px;font-size:17px;line-height:1.35;font-weight:500}.court .turn strong{font-size:29px;font-stretch:72%;font-weight:800;line-height:1.05}
.court .watch{width:100%;min-height:54px;border-radius:6px;background:#fff;color:var(--deep)!important;font-size:18px;font-weight:750}`,
  home(p, go) {
    p.innerHTML = `<div class="stripes"></div>${lines(112, 742, 170)}<div class="grain"></div>${net(427)}
      <div class="bar" style="top:56px;padding:0 18px"><span style="font-size:24px;font-weight:800">Sam’s court</span><button aria-label="Settings"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M3 7h10M19 7h2M3 17h2M11 17h10"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/></svg></button></div>
      <button class="box" data-go="match" style="left:73px;top:114px;width:244px;height:141px"><span class="lb">You beat Carlos yesterday</span><span class="big" style="font-size:46px;word-spacing:.08em">7–6 2–6 6–2</span></button>
      <div class="box" style="left:73px;top:259px;width:120px;height:160px"><span class="big">1,515</span><span class="lb">Rating</span></div>
      <div class="box" style="left:197px;top:259px;width:120px;height:160px"><span class="big">3–0</span><span class="lb">Record</span></div>
      <button class="box" style="left:73px;top:452px;width:120px;height:143px"><span class="big">12</span><span class="lb">Practice drills</span></button>
      <button class="box" data-go="match" style="left:197px;top:452px;width:120px;height:143px"><span class="big">3</span><span class="lb">Matches</span></button>
      <div class="alley" style="left:32px;top:114px;height:626px"><i style="height:49%"></i><b>88 of 180 minutes this week</b></div>
      <div class="alley" style="left:321px;top:114px;height:626px"><i style="height:60%"></i><b>60% first serves in</b></div>
      <button class="go" data-go="live">Start a match${ball()}</button>
      <div class="surfs" role="group" aria-label="Court surface">${SURF.map(([k, n], i) => `<button data-surf="${k}" aria-label="${n}" aria-pressed="${!i}"><i style="background:${['#2f66c4', '#cf6034', '#4d9040'][i]}"></i></button>`).join('')}</div>`;
    $$('.alley i', p).forEach((i) => { i.style.transformOrigin = 'bottom'; spring(i, [{ transform: 'scaleY(0)' }, { transform: 'none' }], { duration: 1100, easing: 'cubic-bezier(.2,.8,.2,1)' }); });
    const ln = $('.ln', p); $$('path', ln).forEach((x) => { const L = x.getTotalLength(); x.style.strokeDasharray = L; spring(x, [{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { duration: 1200, easing: 'cubic-bezier(.4,0,.1,1)' }); });
    $$('[data-surf]', p).forEach((b) => b.addEventListener('click', () => paint(b.dataset.surf)));
  },
  live(p, g) {
    p.innerHTML = `<div class="stripes"></div>${lines(78, 766, 186)}<div class="grain"></div>
      <button class="half" data-pt="1" style="top:0" aria-label="Point to Carlos"></button><button class="half" data-pt="0" style="top:422px" aria-label="Point to Sam"></button>
      <div style="pointer-events:none"><div class="who" style="top:92px">Carlos<span data-row="1"></span></div><div class="num" style="top:150px" data-n="1"></div>
      <div class="num" style="top:474px" data-n="0"></div><div class="who" style="top:720px">Sam<span data-row="0"></span></div></div>
      ${net(422)}<div class="plate" aria-live="polite"></div><div class="mark"></div><div class="live-ball">${ball()}</div>
      <div class="bar" style="top:22px"><span class="rec"><i></i>42:10</span><button data-end>End</button></div>
      <div class="bar" style="bottom:6px;justify-content:center"><button data-undo>Undo last point</button></div>`;
    const b = $('.live-ball', p), mark = $('.mark', p); let at = null;
    const spot = () => { const even = (g.pts[0] + g.pts[1]) % 2 === 0, me = g.server === 0; return [me === even ? 262 : 128, me ? 768 : 77]; };
    const place = ([x, y]) => `translate(${x - 19}px,${y - 19}px)`;
    wire(p, g, (e, w) => {
      [0, 1].forEach((i) => { roll($(`[data-n="${i}"]`, p), g.winner === null ? g.label(i) : g.setsWon(i), i ? -1 : 1); $(`[data-row="${i}"]`, p).textContent = g.row(i).join(''); });
      $('.plate', p).textContent = g.status();
      const to = spot();
      if (at && w !== null && !still) { // The winner's shot lands in the other half, then the ball goes to the next server.
        const land = [90 + Math.random() * 210, w === 0 ? 120 + Math.random() * 90 : 640 + Math.random() * 90], from = [195, w === 0 ? 700 : 150];
        b.getAnimations().forEach((a) => a.cancel());
        b.animate([{ transform: place(at) }, { transform: place(from), offset: 0.2 }, { transform: `${place([lerp(from[0], land[0], 0.5), lerp(from[1], land[1], 0.5)])} scale(1.8)`, offset: 0.42 }, { transform: place(land), offset: 0.62 }, { transform: `${place([lerp(land[0], to[0], 0.4), lerp(land[1], to[1], 0.4)])} scale(1.25)`, offset: 0.76 }, { transform: place(to) }], { duration: 1150, easing: 'ease-out' });
        mark.style.left = `${land[0]}px`; mark.style.top = `${land[1]}px`; mark.animate([{ opacity: 0, offset: 0.6 }, { opacity: 0.8, offset: 0.62 }, { opacity: 0 }], { duration: 1500 });
      }
      b.style.transform = place(to); at = to;
    });
  },
  match(p) {
    const dots = (set) => REPORT.points.map((q, i) => { if (set !== null && q.set !== set) return ''; const x = 78 + q.x * 234, y = q.w === 0 ? 18 + q.y * 158 : 228 + q.y * 158; return q.w === 0 ? `<circle cx="${x}" cy="${y}" r="6" fill="#E1F53E" ${i === REPORT.turn ? 'stroke="#fff" stroke-width="4"' : ''}/>` : `<circle cx="${x}" cy="${y}" r="4.5" fill="none" stroke="#fff" stroke-width="2.6"/>`; }).join('');
    p.innerHTML = `<div class="scroll"><div class="rep"><h3>You beat Carlos</h3>
      <div class="sc">${[0, 1].map((i) => `<span class="n ${i ? 'lo' : ''}">${NAMES[i]}</span>${REPORT.sets.map((s) => `<span class="${s[i] < s[1 - i] ? 'lo' : ''}">${s[i]}</span>`).join('')}`).join('')}</div>
      <div class="map"><svg viewBox="0 0 390 404" role="img" aria-label="Where each point ended"><g stroke="#fff" stroke-width="4" fill="none"><path d="M30 0V404M71 0V404M319 0V404M360 0V404M71 40H319M71 364H319M195 40V364"/></g><path d="M8 202H382" stroke="#101820" stroke-width="12" opacity=".5"/><path d="M8 197H382" stroke="#fff" stroke-width="6"/><g class="dots">${dots(null)}</g></svg></div>
      <div class="chips" role="group" aria-label="Show points from">${['All', 'Set 1', 'Set 2', 'Set 3'].map((t, i) => `<button data-set="${i - 1}" aria-pressed="${!i}">${t}</button>`).join('')}</div>
      <p style="margin:0 0 18px;font-size:16px;font-weight:500">Where points ended. Yellow is yours, white rings are Carlos’s.</p>
      ${REPORT.stats.map(([n, a, b, u = '']) => `<div class="st"><b>${a}${u}</b><span>${n}</span><b>${b}${u}</b></div>`).join('')}
      <div class="turn"><strong>The point that turned it</strong><p>${TURN_TEXT}. Your chance of winning jumped from ${Math.round(TURN.before * 100)}% to ${Math.round(TURN.after * 100)}%.</p><button class="watch">Watch the point</button></div></div></div>`;
    $$('[data-set]', p).forEach((b) => b.addEventListener('click', () => { const s = Number(b.dataset.set); $$('[data-set]', p).forEach((x) => x.setAttribute('aria-pressed', x === b)); $('.dots', p).innerHTML = dots(s < 0 ? null : s); $$('.dots circle', p).forEach((c, i) => { c.style.transformBox = 'fill-box'; c.style.transformOrigin = 'center'; spring(c, [{ transform: 'scale(.3)', opacity: 0 }, { transform: 'none', opacity: 1 }], { delay: i * 6, fill: 'backwards' }); }); }));
  },
});
}
