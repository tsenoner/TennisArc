// Sharing what is on screen: the system's share sheet where there is one, otherwise the link goes on the
// clipboard and the card says so for a moment.
const NOTE_MS = 2500;

export interface SharedLink { title: string; url: string; }

/** Returns the Share action: `button` is the one pressed, whose note (render/share.ts) takes the outcome. */
export function createShare(signal: AbortSignal): (button: HTMLElement, link: SharedLink) => void {
  let timer = 0;
  signal.addEventListener("abort", () => clearTimeout(timer));

  const say = (button: HTMLElement, text: string): void => {
    const note = button.parentElement?.querySelector<HTMLElement>(".share-note");
    if (!note || signal.aborted) return;
    note.textContent = text;
    clearTimeout(timer);
    timer = window.setTimeout(() => { note.textContent = ""; }, NOTE_MS);
  };

  const copy = async (button: HTMLElement, url: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(url);
      say(button, "Link copied");
    } catch { // no clipboard here (an insecure page, a refused permission): the address bar holds the same link
      say(button, "Couldn’t copy the link. It is in the address bar.");
    }
  };

  return (button, link) => {
    if (typeof navigator.share !== "function") { void copy(button, link.url); return; }
    // Called within the press itself: a browser only opens its sheet from a user's gesture. Closing the
    // sheet without sharing is not a failure; anything else falls back to copying.
    navigator.share(link).catch((e: unknown) => {
      if ((e as { name?: string } | null)?.name !== "AbortError") void copy(button, link.url);
    });
  };
}
