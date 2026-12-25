/* Shows one direction at a time: three working phones. */
{
const main = $('main'), nav = $('nav'), games = {}, SCREENS = [['home', 'Home'], ['live', 'On court'], ['match', 'After the match']];
const style = document.createElement('style'); style.textContent = DIRECTIONS.map((d) => d.css).join('\n'); document.head.append(style);
nav.innerHTML = DIRECTIONS.map((d, i) => `<button data-id="${d.id}">${i + 1}. ${d.name}</button>`).join('');
const fit = () => { const narrow = innerWidth <= 760, z = narrow ? Math.min(1, (innerWidth - 44) / 390) : Math.max(0.72, Math.min(1, (innerWidth - 150) / 1250, (innerHeight - 110) / 844)); document.documentElement.style.setProperty('--z', z.toFixed(3)); };
const go = (k) => { const f = $(`#p-${k}`).closest('figure'); main.scrollTo({ left: f.offsetLeft - main.offsetLeft - (main.clientWidth - f.offsetWidth) / 2, behavior: still ? 'auto' : 'smooth' }); f.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' }); if (!still) $('.shell', f).animate([{ transform: 'none' }, { transform: 'scale(1.025)' }, { transform: 'none' }], { duration: 480, easing: 'ease-out', delay: 180 }); };
const draw = (d, k) => { const p = $(`#p-${k}`), fresh = p.cloneNode(false); p.replaceWith(fresh); d[k](fresh, k === 'live' ? (games[d.id] ??= newLive()) : go); $$('[data-go]', fresh).forEach((b) => b.addEventListener('click', () => { if (b.dataset.go === 'match') draw(d, 'match'); go(b.dataset.go); })); $$('[data-end]', fresh).forEach((b) => b.addEventListener('click', () => { draw(d, 'match'); go('match'); })); };
const show = (id) => {
  const d = DIRECTIONS.find((x) => x.id === id) ?? DIRECTIONS[0]; document.body.style.setProperty('--st', d.stage[0]); document.body.style.setProperty('--sx', d.stage[1]);
  $$('button', nav).forEach((b) => { const on = b.dataset.id === d.id; b.setAttribute('aria-pressed', on); if (on) nav.scrollTo({ left: b.offsetLeft - 60, behavior: 'smooth' }); });
  $('h1').textContent = d.name; ['idea', 'good', 'cost', 'tip'].forEach((k) => ($(`.${k}`).textContent = d[k]));
  main.innerHTML = SCREENS.map(([k, n]) => `<figure><div class="shell"><div class="scr ${d.id}" id="p-${k}"></div></div><figcaption><span>${n}</span>${k === 'live' ? '<button data-reset>Restart</button>' : ''}</figcaption></figure>`).join('');
  main.scrollLeft = 0; SCREENS.forEach(([k]) => draw(d, k));
  $('[data-reset]').addEventListener('click', () => { delete games[d.id]; draw(d, 'live'); });
};
nav.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (location.hash === `#${b.dataset.id}`) show(b.dataset.id); else location.hash = b.dataset.id; });
addEventListener('hashchange', () => show(location.hash.slice(1))); addEventListener('resize', fit); fit(); show(location.hash.slice(1));
}
