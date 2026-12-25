/** Run `fn` every `ms` while the tab is visible, until `signal` aborts. A hidden tab polls nothing:
 *  the visibilitychange handler catches it up on return. */
export function whileVisible(ms: number, signal: AbortSignal, fn: () => void): void {
  const id = window.setInterval(() => { if (!document.hidden) fn(); }, ms);
  signal.addEventListener("abort", () => clearInterval(id));
}
