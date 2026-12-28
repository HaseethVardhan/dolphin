/** Any other address, such as `javascript:`, is shown as words. */
const SAFE = /^(?:https?:\/\/|mailto:|tel:)/i;
/** Words that say themselves where they lead: a host, with or without what goes around it. */
const HOST = /^(?:https?:\/\/)?([\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+)(?=[/:?#]|$)/iu;
const MAIL = /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/;
/** They only look like a host. */
const FILE = /\.(?:pdf|docx?|xlsx?|pptx?|csv|txt|md|json|[jt]sx?|py|png|jpe?g|gif|html?|xml|ya?ml)$/i;

interface SafeLink {
  href: string;
  /** Where it really leads, when its words say something else. A phone never shows that before it opens. */
  leadsTo: string | null;
  /** The name of the site, for a link whose words are its whole address. That is long, and hard to read. */
  site: string | null;
}

/** Null when it is not safe to open. Mails and pages of strangers can have a model write any link. */
export function safeLink(address: string, words: string): SafeLink | null {
  if (!SAFE.test(address)) return null;
  // The app only knows them in small letters.
  const href = address.replace(/^[a-z]+:/i, (scheme) => scheme.toLowerCase());
  const target = targetOf(href);
  const leadsTo = target && isOther(words.trim(), href, target) ? target : null;
  const isWholeAddress = /^https?:\/\/\S+$/i.test(words.trim()) && href.startsWith('http');
  return { href, leadsTo, site: target && !leadsTo && isWholeAddress ? target.replace(/^www\./, '') : null };
}

/** The host of a page, or who a mail goes to. Null for a number, which is dialled only after the user has seen it. */
function targetOf(href: string): string | null {
  if (href.startsWith('tel:')) return null;
  if (href.startsWith('mailto:')) return href.slice('mailto:'.length).split('?')[0];
  return URL.canParse(href) ? new URL(href).hostname : null;
}

function isOther(words: string, href: string, target: string): boolean {
  const isPage = href.startsWith('http');
  // `https://bank.com@example.com` leads to example.com.
  if (isPage && new URL(href).username !== '') return true;
  if (MAIL.test(words)) return words.toLowerCase() !== target.toLowerCase();
  const shown = HOST.exec(words)?.[1].toLowerCase();
  if (!shown || FILE.test(shown)) return false;
  const host = shown.replace(/^www\./, '');
  return !isPage || (target !== host && !target.endsWith(`.${host}`));
}
