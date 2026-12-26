// The Share control of a card. controllers/share.ts does the sharing and writes the note.

/** On the icons' 16-unit grid, in currentColor (see html.ts): an arrow leaving a tray. */
const ARROW = `<svg class="icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 10V2.5M5 5l3-3 3 3M3.5 8.5v5h9v-5"></path></svg>`;

/** Sends the link to what is on the card. */
export const SHARE_BUTTON = `<button class="btn" data-action="share">${ARROW}Share</button>`;

/** Where "Link copied" is said, beside the button. Always in the page, and empty until there is something
 *  to say, so a screen reader announces it. */
export const SHARE_NOTE = `<span class="share-note" role="status"></span>`;
