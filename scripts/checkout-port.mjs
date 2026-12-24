/**
 * A stable local port for this checkout (4200-4999), from its path. Several git worktrees run
 * the web build at once; a shared port would let one worktree's tests hit another's build.
 */
export function checkoutPort(dir) {
  let h = 0;
  for (const ch of dir) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return 4200 + (h % 800);
}
