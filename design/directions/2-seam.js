/* 2. The seam: two colours, one per player, fighting over the screen. The line between them is the ball's seam. */
{
const ME = '#ff5a3c', OPP = '#33208a';
const seam = (y, k, W = 390) => `M0 ${y - k}C${W * 0.44} ${y - k * 2.1} ${W * 0.56} ${y + k * 2.1} ${W} ${y + k}`;
DIRECTIONS.push({
  id: 'seam', name: 'The seam', font: 'Sofia+Sans+Extra+Condensed:wght@500..900', stage: ['#1f1258', '#fff'],
  idea: 'You are coral, your rival is violet, and the ball’s seam runs between you. It moves with your real chance of winning after every point.',
  good: 'The most dramatic to play with, and it makes the name Seam mean something.', cost: 'Loud. Two colours do all the work, so screens without a rival are quieter.',
  tip: 'Tap a colour to give that player the point and watch the seam pull.',
  css: `
.seam{background:${ME};color:#240a05;font-family:"Sofia Sans Extra Condensed","Arial Narrow",sans-serif;font-weight:600}
.seam svg.f{position:absolute;inset:0;width:390px;height:844px;pointer-events:none}.seam .v{color:#fff}.seam button{color:inherit}
.seam .hd{position:absolute;left:24px;right:24px;display:flex;justify-content:space-between;font-size:23px;font-weight:700;line-height:44px}
.seam .huge{position:absolute;font-weight:900;line-height:.78;letter-spacing:-.035em}
.seam .cta{position:absolute;left:24px;right:24px;height:68px;border-radius:34px;background:#fff;color:#240a05!important;font-size:31px;font-weight:800;display:flex;align-items:center;justify-content:center;gap:12px;transition:transform .2s cubic-bezier(.2,1.4,.4,1)}.seam .cta .ball{width:34px}.seam .cta:active{transform:scale(.96)}
.seam .riv{display:grid;grid-template-columns:78px 1fr 40px;gap:12px;align-items:center;height:44px;font-size:25px;font-weight:700;width:100%;text-align:left}.seam .riv i{height:14px;border-radius:7px;background:#7d68dc;overflow:hidden;display:block}.seam .riv i b{display:block;height:100%;background:${ME};border-radius:7px 0 0 7px}.seam .riv em{font-style:normal;text-align:right}
.seam .half{position:absolute;left:0;width:390px}.seam .num{position:absolute;font-size:308px;font-weight:900;line-height:.74;letter-spacing:-.045em;pointer-events:none}
.seam .nm{position:absolute;font-size:33px;font-weight:800;line-height:1;pointer-events:none}.seam .rw{font-variant-numeric:tabular-nums;letter-spacing:.24em;font-weight:700}
.seam .st{position:absolute;left:0;top:0;padding:8px 18px 9px;border-radius:24px;background:#fff;color:#240a05;font-size:23px;font-weight:800;line-height:1;white-space:nowrap;pointer-events:none}
.seam .u{position:absolute;height:44px;padding:0 14px;font-size:20px;font-weight:700}
.seam .top{height:430px;position:relative}.seam .flow{position:relative;height:960px;background:${OPP}}.seam .flow svg{position:absolute;inset:0;width:390px;height:960px}
.seam .flow .t{position:absolute;font-size:23px;line-height:1.08;font-weight:700;max-width:140px}.seam .flow .t b{display:block;font-size:42px;font-weight:900;line-height:.95}
.seam .rows{background:#fff;color:#240a05;padding:26px 0 0}.seam .rows h4{margin:0 24px 12px;font-size:38px;font-weight:900;line-height:1}
.seam .r{display:flex;height:92px;margin-top:4px}.seam .r div{display:flex;flex-direction:column;justify-content:center;padding:0 20px;min-width:92px;font-size:46px;font-weight:900;line-height:.9}.seam .r div:first-child{background:${ME}}.seam .r div:last-child{background:${OPP};color:#fff;align-items:flex-end;flex:1}.seam .r small{font-size:20px;font-weight:700;white-space:nowrap}`,
  home(p, go) {
    p.innerHTML = `<svg class="f" viewBox="0 0 390 844"><path class="opp" fill="${OPP}"/><path class="ln" fill="none" stroke="#fff" stroke-width="13"/></svg>
      <div class="hd" style="top:56px"><span>Sam</span><button aria-label="You and settings">You</button></div>
      <button class="huge" data-go="match" style="left:18px;top:118px;font-size:300px;text-align:left" aria-label="Won 3, lost 0. Open your last match">3<span style="letter-spacing:-.1em">–</span>0</button>
      <div style="position:absolute;left:24px;top:362px;font-size:27px;line-height:1.08;font-weight:700;width:190px">Rated 1,515.<br>88 of 180 minutes played this week.</div>
      <div class="v" style="position:absolute;left:24px;right:24px;bottom:122px"><div style="font-size:55px;font-weight:900;line-height:.88;margin-bottom:12px;padding-left:120px;text-align:right">Who’s next?</div>
      ${[['Carlos', 100, '1–0'], ['Jannik', 100, '1–0'], ['Dad', 100, '1–0']].map(([n, w, r], i) => `<button class="riv" data-go="match"><span>${n}</span><i><b style="width:${[52, 55, 68][i]}%"></b></i><em>${r}</em></button>`).join('')}</div>
      <button class="cta" data-go="live" style="bottom:34px">${ball()}Play Carlos again</button>`;
    const draw = (y, k) => { $('.ln', p).setAttribute('d', seam(y, k)); $('.opp', p).setAttribute('d', `${seam(y, k)}V844H0Z`); };
    if (still) return draw(508, -46);
    const t0 = performance.now(); (function f(t) { if (!p.isConnected) return; const s = Math.min(1, (t - t0) / 1500), e = 1 - Math.exp(-6 * s) * Math.cos(9 * s); draw(lerp(844, 508, e), lerp(60, -46, e) + Math.sin(t / 1400) * 5 * s); if (!document.hidden || s < 1) requestAnimationFrame(f); })(t0);
  },
  live(p, g) {
    p.innerHTML = `<svg class="f" viewBox="0 0 390 844"><path class="opp" fill="${OPP}"/><path class="ln" fill="none" stroke="#fff" stroke-width="13"/></svg>
      <button class="half" data-pt="1" style="top:0;height:422px" aria-label="Point to Carlos"></button><button class="half" data-pt="0" style="top:422px;height:422px" aria-label="Point to Sam"></button>
      <div class="nm v" style="left:24px;top:66px">Carlos</div><div class="nm rw v" style="right:16px;top:66px" data-row="1"></div><div class="num v" style="left:16px;top:112px" data-n="1"></div>
      <div class="num" style="right:22px;bottom:104px" data-n="0"></div><div class="nm" style="left:24px;bottom:64px">Sam</div><div class="nm rw" style="right:16px;bottom:64px" data-row="0"></div>
      <div class="st" aria-live="polite"></div><button class="u v" data-end style="left:50%;transform:translateX(-50%);top:58px">End</button><button class="u" data-undo style="left:50%;transform:translateX(-50%);bottom:10px">Undo</button>`;
    const S = { y: 422, k: 44, vy: 0, vk: 0 }; let ty = 422, run = false, last = 0;
    const paint = () => { const d = seam(S.y, S.k); $('.ln', p).setAttribute('d', d); $('.opp', p).setAttribute('d', `${d}V0H0Z`); const st = $('.st', p); st.style.transform = `translate(${195 - st.offsetWidth / 2}px,${S.y - 20}px)`; $('[data-pt="1"]', p).style.height = `${S.y}px`; $('[data-pt="0"]', p).style.top = `${S.y}px`; $('[data-pt="0"]', p).style.height = `${844 - S.y}px`; };
    const step = (t) => { if (!p.isConnected) return (run = false); const n = 4, dt = Math.min(0.032, (t - last) / 1000 || 0.016) / n; last = t;
      for (let i = 0; i < n; i++) { S.vy += ((ty - S.y) * 150 - S.vy * 13) * dt; S.y += S.vy * dt; S.vk += ((44 - S.k) * 190 - S.vk * 8) * dt; S.k += S.vk * dt; }
      paint(); run = Math.abs(S.vy) + Math.abs(S.vk) + Math.abs(ty - S.y) > 0.4; if (run) requestAnimationFrame(step); };
    wire(p, g, (e, w) => {
      [0, 1].forEach((i) => { roll($(`[data-n="${i}"]`, p), g.winner === null ? g.label(i) : g.setsWon(i), i ? -1 : 1); $(`[data-row="${i}"]`, p).textContent = g.row(i).join(''); });
      $('.st', p).textContent = `${g.status()}${g.winner === null ? `, ${Math.min(99, Math.max(1, Math.round(g.chance() * 100)))}% to win` : ''}`;
      ty = lerp(498, 346, g.chance()); if (g.winner !== null) ty = g.winner === 0 ? 330 : 514;
      if (still) { S.y = ty; return paint(); }
      if (w !== null) { const f = e === 'point' ? 1 : 1.9; S.vy += (w === 0 ? -620 : 620) * f; S.vk += (w === 0 ? 900 : -900) * f; }
      if (!run) { run = true; last = performance.now(); requestAnimationFrame(step); }
    });
  },
  match(p) {
    const smooth = (i) => { const w = REPORT.points.slice(Math.max(0, i - 4), i + 5); return w.reduce((s, q) => s + q.after, 0) / w.length; }, H = 960, n = REPORT.points.length, xy = REPORT.points.map((q, i) => [lerp(-10, 400, smooth(i)), ((i + 1) / n) * H]), all = [[195, 0], ...xy];
    let d = `M${all[0][0]} 0`; for (let i = 1; i < all.length - 1; i++) d += `Q${all[i][0].toFixed(1)} ${all[i][1].toFixed(1)} ${((all[i][0] + all[i + 1][0]) / 2).toFixed(1)} ${((all[i][1] + all[i + 1][1]) / 2).toFixed(1)}`; d += `L${xy.at(-1)[0].toFixed(1)} ${H}`;
    const end = (s) => ((REPORT.points.findLastIndex((q) => q.set === s) + 1) / n) * H, ty = xy[REPORT.turn];
    p.innerHTML = `<div class="scroll"><div class="top"><div class="hd" style="top:56px"><span>Yesterday, clay</span><button>Share</button></div><div class="huge" style="left:20px;top:122px;font-size:122px;line-height:.82">Sam beat<br>Carlos</div><div style="position:absolute;left:24px;top:344px;font-size:0"></div>
      <div style="position:absolute;left:24px;right:24px;bottom:22px;font-size:24px;line-height:1.1;font-weight:700">Follow the seam. Wherever coral is wide, you were on top.</div></div>
      <div class="flow"><svg viewBox="0 0 390 ${H}" role="img" aria-label="Your chance of winning through the match"><path d="${d}H0V0Z" fill="${ME}"/><path class="s" d="${d}" fill="none" stroke="#fff" stroke-width="11" stroke-linejoin="round"/><circle cx="${ty[0]}" cy="${ty[1]}" r="17" fill="#E1F53E" stroke="#fff" stroke-width="5"/></svg>
      ${REPORT.sets.map((s, i) => { const y = (i ? end(i - 1) : 0) + 34, won = s[0] > s[1]; return `<div class="t ${won ? '' : 'v'}" style="top:${y}px;${won ? 'left:20px' : 'right:20px;text-align:right'}"><b>${s.join('–')}</b>Set ${i + 1}</div>`; }).join('')}
      <div class="t" style="top:${Math.min(ty[1] + 130, H - 110)}px;left:20px">The turning point: ${TURN.games.join('–')}, ${TURN.score}</div></div>
      <div class="rows"><h4>How you did it</h4>${REPORT.stats.map(([t, a, b, u = '']) => { const [x, y] = [share(a), share(b)]; return `<div class="r"><div style="width:${Math.round(lerp(30, 70, x / (x + y || 1)))}%">${a}${u}<small>${t}</small></div><div>${b}${u}</div></div>`; }).join('')}</div></div>`;
    const s = $('.s', p), L = s.getTotalLength(); s.style.strokeDasharray = L; spring(s, [{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { duration: 2200, easing: 'cubic-bezier(.4,0,.2,1)' });
  },
});
}
