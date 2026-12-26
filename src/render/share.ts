// The Share control of a card. controllers/share.ts does the sharing and writes the note.
import { icon } from "./html";

/** Sends the link to what is on the card. */
export const SHARE_BUTTON = `<button class="btn" data-action="share">${icon("share")}Share</button>`;

/** Where "Link copied" is said, beside the button. Always in the page, and empty until there is something
 *  to say, so a screen reader announces it. */
export const SHARE_NOTE = `<span class="share-note" role="status"></span>`;
