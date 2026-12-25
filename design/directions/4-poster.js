/* 4. The poster: every match prints its own tournament poster, made of its own points. */
{
const C = { red: '#ee4b2b', blue: '#2343c9', sky: '#a5d4f2', pink: '#f7b7cb', sun: '#ffcf33', green: '#1f7a4d', ink: '#141414', white: '#fff' };
/** A racket drawn from true proportions; strings clipped to the head. */
const racket = (x, y, r, s, frame, string, id) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})"><clipPath id="${id}"><ellipse rx="62" ry="80"/></clipPath><g clip-path="url(#${id})" stroke="${string}" stroke-width="2.6">${Array.from({ length: 13 }, (_, i) => `<path d="M${-60 + i * 10} -84V84M-66 ${-72 + i * 12}H66"/>`).join('')}</g><ellipse rx="66" ry="84" fill="none" stroke="${frame}" stroke-width="13"/><path d="M-36 72L-9 132H9L36 72" fill="none" stroke="${frame}" stroke-width="12" stroke-linejoin="round"/><rect x="-11" y="128" width="22" height="104" rx="7" fill="${frame}"/><path d="M-11 150h22M-11 168h22M-11 186h22M-11 204h22" stroke="${string}" stroke-width="3.4"/></g>`;
const dimple = (x, y, r, fill, seam) => `<g transform="translate(${x} ${y}) scale(${r / 46})"><clipPath id="pb${Math.round(x * 7 + y + r)}"><circle r="46"/></clipPath><circle r="46" fill="${fill}"/><path clip-path="url(#pb${Math.round(x * 7 + y + r)})" d="M-30 -52C14 -26 -14 26 30 52" fill="none" stroke="${seam}" stroke-width="7"/></g>`;
const ART = [
  (t) => `<rect width="320" height="452" fill="${C.red}"/><path d="M0 452L112 176H320V452Z" fill="#cf3a1c"/><path d="M34 452L128 214M128 214H320M96 296H320" stroke="#fff" stroke-width="7" fill="none"/><ellipse cx="236" cy="372" rx="58" ry="15" fill="#8f2410"/>${racket(104, 222, -28, 1.18, C.blue, C.white, `r${t}0`)}${dimple(236, 262, 60, C.sun, C.white)}`,
  (t) => `<rect width="320" height="452" fill="${C.sky}"/><path d="M0 250H320V452H0Z" fill="${C.blue}"/><path d="M160 250V452M0 330H320" stroke="#fff" stroke-width="7"/><circle cx="258" cy="96" r="58" fill="${C.pink}"/><path d="M34 330L160 118L286 330" fill="none" stroke="${C.ink}" stroke-width="0"/>${racket(190, 236, 24, 1.12, C.red, C.white, `r${t}1`)}${dimple(74, 196, 44, C.sun, C.white)}`,
  (t) => `<rect width="320" height="452" fill="${C.pink}"/>${Array.from({ length: 6 }, (_, i) => `<path d="M${i * 54} 452L${70 + i * 32} 230H${86 + i * 32}L${27 + i * 54} 452Z" fill="${i % 2 ? '#2b8a5a' : C.green}"/>`).join('')}<path d="M0 452L70 230H262L324 452Z" fill="${C.green}"/><path d="M120 452L140 230M204 452L188 230M36 340H292" stroke="#fff" stroke-width="6"/>${dimple(160, 226, 104, C.sun, C.white)}`,
];
const WALL = [['Carlos', '7–6 2–6 6–2', 'Clay, yesterday', 0, '#fff'], ['Jannik', '4–6 6–3 7–5', 'Hard, Sunday', 1, '#fff'], ['Dad', '6–1 6–1', 'Grass, 15 December', 2, '#fff']];
const poster = (w, tag) => `<svg class="art" viewBox="0 0 320 452" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${ART[w[3]](tag)}</svg>`;
DIRECTIONS.push({
  id: 'poster', name: 'The poster', font: 'Anybody:wdth,wght@50..150,400..900&family=Instrument+Sans:wght@500;600;700', stage: ['#ffcf33', '#141414'],
  idea: 'Every match prints its own tournament poster. It builds up point by point while you play, then goes on your wall.',
  good: 'You’d share these, and a wall that fills up is a real reason to play again.', cost: 'Needs new artwork for each surface and occasion, and stats sit second.',
  tip: 'Swipe the wall. While scoring, watch your shapes fill the poster.',
  css: `
.poster{background:#fff;color:#141414;font-family:"Instrument Sans",Helvetica,sans-serif;font-weight:550}.poster button{color:inherit}
.poster .dis,.poster h3{font-family:Anybody,Impact,sans-serif;font-weight:900;font-stretch:112%;letter-spacing:-.045em;line-height:.86;margin:0}
.poster .wall{position:absolute;left:0;right:0;top:168px;height:446px;display:flex;gap:16px;overflow-x:auto;scroll-snap-type:x mandatory;padding:0 32px;scrollbar-width:none}
.poster .ps{position:relative;flex:none;width:310px;height:426px;scroll-snap-align:center;overflow:hidden;box-shadow:0 14px 22px -6px #0005;text-align:left;border-radius:3px;padding:0}.poster .art{position:absolute;inset:0;width:100%;height:100%}
.poster .cap{position:absolute;left:18px;right:18px;color:#fff}.poster .band{left:0;right:0;bottom:0;padding:15px 18px 14px;background:#fff;color:#141414}.poster .ps .dis{font-size:46px}.poster .ps .sc{font-size:30px;font-stretch:80%;letter-spacing:-.02em}
.poster .foot{position:absolute;left:0;right:0;bottom:0;height:212px;background:${C.blue};color:#fff;padding:22px 24px}
.poster .cta{display:flex;align-items:center;justify-content:space-between;width:100%;height:76px;background:${C.sun};color:#141414!important;padding:0 22px;font-family:Anybody,sans-serif;font-weight:850;font-size:23px;white-space:nowrap;letter-spacing:-.04em;border-radius:4px;transition:transform .2s cubic-bezier(.2,1.5,.4,1)}.poster .cta:active{transform:scale(.97) rotate(-1deg)}.poster .cta .ball{width:46px;margin-right:-4px}
.poster .fx{display:grid;grid-template-columns:repeat(3,1fr);margin-top:18px;font-size:15px}.poster .fx b{display:block;font-family:Anybody,sans-serif;font-weight:850;font-size:27px;letter-spacing:-.04em;line-height:1.1}
.poster .grid{position:absolute;left:0;top:0;width:390px;height:604px;display:block}
.poster .side{position:absolute;bottom:0;width:195px;height:206px;text-align:left;padding:18px 20px;display:flex;flex-direction:column;justify-content:space-between;align-items:flex-start;transition:padding .12s}.poster .side:active{padding-top:28px}.poster .side svg{width:50px;height:50px;overflow:visible}
.poster .nn{position:absolute;color:#fff;font-size:158px;font-stretch:74%;font-family:Anybody,sans-serif;font-weight:900;letter-spacing:-.07em;line-height:.8;pointer-events:none}
.poster .pill{background:#fff;color:#141414;min-height:44px;padding:0 18px;font-size:16px;font-weight:700;border-radius:3px;display:flex;align-items:center}
.poster .st{padding:18px 0 16px;border-bottom:4px solid #141414}.poster .st div{display:flex;justify-content:space-between;align-items:baseline}.poster .st b{font-family:Anybody,sans-serif;font-weight:900;font-size:36px;letter-spacing:-.05em;line-height:1}.poster .st i{display:flex;height:22px;margin-top:9px;gap:5px}.poster .st i u{background:${C.red};border-radius:11px}.poster .st i s{background:${C.sky};flex:1}`,
  home(p, go) {
    p.innerHTML = `<div style="position:absolute;left:24px;right:24px;top:62px;display:flex;justify-content:space-between;align-items:flex-start"><h3 style="font-size:51px">Sam’s<br>wall</h3><button class="pill" style="background:#141414;color:#fff">3 played</button></div>
      <div class="wall" tabindex="0" aria-label="Your match posters">${WALL.map((w, i) => `<button class="ps" data-go="match" aria-label="Beat ${w[0]} ${w[1]}">${poster(w, 'h')}<div class="cap dis" style="top:20px;${i === 1 ? 'color:#141414' : i === 2 ? 'color:#141414' : ''}">Sam v<br>${w[0]}</div><div class="cap band"><div class="dis sc">${w[1]}</div><div style="font-size:16px;margin-top:6px;font-weight:650">${w[2]}</div></div></button>`).join('')}</div>
      <div class="foot"><button class="cta" data-go="live">Make the next one${ball()}</button><div class="fx"><div><b>1,515</b>Rating</div><div><b>3–0</b>Record</div><div><b>88 min</b>This week</div></div></div>`;
    $$('.ps', p).forEach((x, i) => spring(x, [{ transform: `translateY(60px) rotate(${[-5, 4, -3][i]}deg)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 750, delay: 80 + i * 90, fill: 'backwards' }));
  },
  live(p, g) {
    const cols = 8, cell = 390 / cols, rows = 13; // One cell per point: circles are Sam's, squares are Carlos's.
    const seedLog = 'MOMMOMMOMMOOMMOMOMMMOOMOMMOMMOMOMMOOMMOMMOMMOOMOMMMOM'.split('').map((c) => (c === 'M' ? 0 : 1));
    const shape = (w, i, cls = '') => { const x = (i % cols) * cell, y = 604 - (Math.floor(i / cols) + 1) * cell, c = cell / 2, k = i % 5; return w === 0 ? `<g class="${cls}"><circle cx="${x + c}" cy="${y + c}" r="${c}" fill="${k === 3 ? C.white : C.sun}"/>${k === 1 ? `<path d="M${x + c - 9} ${y + 2}C${x + c + 14} ${y + 15} ${x + c - 14} ${y + 33} ${x + c + 9} ${y + cell - 2}" fill="none" stroke="${C.red}" stroke-width="5"/>` : ''}</g>` : `<g class="${cls}">${k === 2 ? `<path d="M${x} ${y + cell}V${y}A${cell} ${cell} 0 0 1 ${x + cell} ${y + cell}Z" fill="${C.sky}"/>` : `<rect x="${x}" y="${y}" width="${cell + 0.5}" height="${cell + 0.5}" fill="${k === 4 ? C.pink : C.sky}"/>`}</g>`; };
    p.innerHTML = `<div style="position:absolute;inset:0 0 206px;background:${C.blue};overflow:hidden"><svg class="grid" viewBox="0 0 390 604" aria-hidden="true"></svg>
      <div style="position:absolute;left:0;right:0;top:0;height:304px;background:${C.blue}"></div>
      <div style="position:absolute;left:14px;right:14px;top:22px;display:flex;justify-content:space-between"><button class="pill" data-undo style="background:none;color:#fff">Undo</button><button class="pill" data-end>End</button></div>
      <div class="nn" style="left:18px;top:116px" data-n="0"></div><div class="nn" style="right:26px;top:116px;color:${C.sky}" data-n="1"></div>
      <div style="position:absolute;left:24px;right:24px;top:262px;color:#fff;font-size:18px;font-weight:700;display:flex;justify-content:space-between"><span class="ss"></span><span class="msg" aria-live="polite"></span></div></div>
      <button class="side" data-pt="0" style="left:0;background:${C.sun}" aria-label="Point to Sam"><svg viewBox="0 0 50 50"><circle cx="25" cy="25" r="25" fill="${C.red}"/></svg><span class="dis" style="font-size:36px">My<br>point</span></button>
      <button class="side" data-pt="1" style="right:0;background:${C.sky}" aria-label="Point to Carlos"><svg viewBox="0 0 50 50"><rect width="50" height="50" fill="${C.blue}"/></svg><span class="dis" style="font-size:36px;font-stretch:88%">Carlos’s<br>point</span></button>`;
    const grid = $('.grid', p); let shown = [];
    wire(p, g, (e, w) => {
      [0, 1].forEach((i) => roll($(`[data-n="${i}"]`, p), g.winner === null ? g.label(i) : g.setsWon(i), 1));
      $('.ss', p).textContent = g.row(0).map((x, i) => `${x}–${g.row(1)[i]}`).join('  '); $('.msg', p).textContent = g.status();
      const log = [...seedLog, ...g.log], cap = cols * 6, off = Math.max(0, Math.ceil((log.length - cap) / cols) * cols); shown = log.slice(off);
      grid.innerHTML = shown.map((x, i) => shape(x, i + off - off, w !== null && i === shown.length - 1 ? 'new' : '')).join('');
      const n = $('.new', grid); if (n) { n.style.transformBox = 'fill-box'; n.style.transformOrigin = 'center'; spring(n, [{ transform: 'translateY(-330px) scale(2.6)' }, { transform: 'translateY(0) scale(1.12,.84)', offset: 0.6 }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.5,0,.3,1)' }); }
    });
  },
  match(p) {
    const w = WALL[0], cols = 20, c = 390 / cols;
    p.innerHTML = `<div class="scroll"><div style="position:relative;height:592px;overflow:hidden">${poster(w, 'm')}<div class="cap dis" style="top:60px;left:24px;font-size:62px">Sam v<br>Carlos</div><div class="cap band" style="padding:20px 24px"><div class="dis" style="font-size:43px;font-stretch:78%;letter-spacing:-.025em">7–6 2–6 6–2</div><div style="font-size:18px;font-weight:650;margin-top:8px">Club courts, clay. 1 hour 17.</div></div></div>
      <svg viewBox="0 0 390 ${Math.ceil(REPORT.n / cols) * c}" style="display:block;width:390px;background:${C.blue}" role="img" aria-label="All ${REPORT.n} points in order"><g class="pts">${REPORT.points.map((q, i) => { const x = (i % cols) * c, y = Math.floor(i / cols) * c; return q.w === 0 ? `<circle cx="${x + c / 2}" cy="${y + c / 2}" r="${c / 2}" fill="${i === REPORT.turn ? '#fff' : C.sun}"/>` : `<rect x="${x}" y="${y}" width="${c + 0.4}" height="${c + 0.4}" fill="${C.sky}"/>`; }).join('')}</g></svg>
      <div style="padding:24px 24px 48px"><p style="margin:0 0 22px;font-size:18px;line-height:1.4">All ${REPORT.n} points, in order. Yellow circles are yours, blue squares are Carlos’s. The white one, at ${TURN.games.join('–')} in the third, turned the match.</p>
      <button class="cta" style="background:#141414;color:#fff!important;margin-bottom:12px">Watch the points</button><button class="cta">Share the poster</button>
      <div style="margin-top:20px">${REPORT.stats.map(([n, a, b, u = '']) => { const [x, y] = [share(a), share(b)]; return `<div class="st"><div><b>${a}${u}</b><span style="font-size:17px;font-weight:650">${n}</span><b>${b}${u}</b></div><i><u style="width:${Math.round((100 * x) / (x + y || 1))}%"></u><s></s></i></div>`; }).join('')}</div></div></div>`;
    $$('.pts > *', p).forEach((x, i) => { if (!still) x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: 300 + i * 6, fill: 'backwards' }); });
  },
});
}
