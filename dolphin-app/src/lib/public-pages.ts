import { Platform } from 'react-native';

/** To read, on the website without an account and in the apps from Settings. */
const DOCUMENTS = ['/privacy', '/terms', '/delete-account'];

export function isDocument(pathname: string): boolean {
  return DOCUMENTS.includes(pathname);
}

/**
 * Whoever comes from a link, a store or a search has no account, so these never wait for a session. The apps have no landing
 * page, and come to the others only from inside.
 */
export function isPublicPage(pathname: string): boolean {
  return Platform.OS === 'web' && (pathname === '/' || isDocument(pathname));
}
