/**
 * How each kind of page change looks (`data-move` is set by pageMotion.web.ts). Only transform and
 * opacity move. The curves are the opening's: quick off the mark, long and soft to a stop.
 */
const move = (name: string, coming: string, leaving: string, more = ''): string => `
html[data-move="${name}"]::view-transition-new(root){animation:${coming} both}
html[data-move="${name}"]::view-transition-old(root){animation:${leaving} both}${more}`;
/** Going back, the page you leave is the one on top. */
const leavingOnTop = (name: string): string => `
html[data-move="${name}"]::view-transition-old(root){z-index:1}`;

export const PAGE_MOTION_CSS = `
:root{--glide:cubic-bezier(.32,.72,0,1);--fly:cubic-bezier(.3,.1,.1,1);--across:100%;--behind:-28%;--thin:1}
@media (min-width:900px){:root{--across:72px;--behind:-40px;--thin:0}}
::view-transition{background:inherit}
::view-transition-old(root),::view-transition-new(root){mix-blend-mode:normal;animation:none}
@keyframes seam-in{from{transform:translateX(var(--across));opacity:var(--thin)}}
@keyframes seam-out{to{transform:translateX(var(--across));opacity:var(--thin)}}
@keyframes seam-under{to{transform:translateX(var(--behind));opacity:.35}}
@keyframes seam-over{from{transform:translateX(var(--behind));opacity:.35}}
@keyframes seam-rise{from{transform:translateY(100%)}}
@keyframes seam-drop{to{transform:translateY(100%)}}
@keyframes seam-recede{to{transform:scale(.93);opacity:.4}}
@keyframes seam-return{from{transform:scale(.93);opacity:.4}}
@keyframes seam-near{from{transform:scale(1.08);opacity:0}}
@keyframes seam-far{from{transform:scale(.92);opacity:0}}
@keyframes seam-shift-in{from{transform:translateX(var(--shift));opacity:0}}
@keyframes seam-shift-out{to{transform:translateX(calc(var(--shift) * -.6));opacity:0}}
@keyframes seam-show{from{opacity:0}}
@keyframes seam-hide{to{opacity:0}}
@keyframes seam-bar-out{to{transform:translateY(120%);opacity:0}}
@keyframes seam-bar-in{from{transform:translateY(160%)}}
html[data-move="tab-right"]{--shift:56px}
html[data-move="tab-left"]{--shift:-56px}
${move('push', 'seam-in 440ms var(--glide)', 'seam-under 440ms var(--glide)')}
${move('back', 'seam-over 400ms var(--glide)', 'seam-out 400ms var(--glide)', leavingOnTop('back'))}
${move('sheet-up', 'seam-rise 500ms var(--glide)', 'seam-recede 500ms var(--glide)')}
${move('sheet-down', 'seam-return 400ms var(--glide)', 'seam-drop 400ms var(--glide)', leavingOnTop('sheet-down'))}
${move('tab-right', 'seam-shift-in 340ms var(--glide)', 'seam-shift-out 160ms ease-out')}
${move('tab-left', 'seam-shift-in 340ms var(--glide)', 'seam-shift-out 160ms ease-out')}
${move('enter-court', 'seam-far 460ms var(--glide)', 'seam-hide 200ms ease-out')}
${move('leave-court', 'seam-near 420ms var(--glide)', 'seam-hide 200ms ease-out')}
${move('poster', 'seam-show 340ms ease-out', 'seam-hide 220ms ease-out')}
${move('fade', 'seam-show 160ms ease-out', 'seam-hide 160ms ease-out')}
/* The edge of the page on top. A soft shadow here cost Firefox two frames in three. */
html[data-move="push"]::view-transition-new(root),html[data-move="back"]::view-transition-old(root),
html[data-move="sheet-up"]::view-transition-new(root),html[data-move="sheet-down"]::view-transition-old(root){outline:1px solid rgba(0,0,0,.28)}
/* The poster you tapped is the same sheet of paper on both pages: it flies, everything else fades. */
::view-transition-group(seam-poster){animation-duration:520ms;animation-timing-function:var(--fly);z-index:2}
::view-transition-old(seam-poster),::view-transition-new(seam-poster){mix-blend-mode:normal;animation:none;width:100%;height:100%}
::view-transition-old(seam-poster):only-child{animation:seam-hide 160ms ease-out both}
/* The tab bar stays put between tabs, and ducks out of the way of everything else. */
::view-transition-group(seam-tabs){z-index:3}
::view-transition-old(seam-tabs),::view-transition-new(seam-tabs){animation-duration:200ms}
::view-transition-old(seam-tabs):only-child{animation:seam-bar-out 240ms var(--glide) both}
::view-transition-new(seam-tabs):only-child{animation:seam-bar-in 460ms var(--glide) both}
html[data-move="fade"]::view-transition-old(seam-tabs):only-child{animation:seam-hide 160ms both}
html[data-move="fade"]::view-transition-new(seam-tabs):only-child{animation:seam-show 160ms both}
`;
