import {fail} from './security.mjs';

// Reporting grants and portal administrator sign-in are separate identities.
export const reportingEmail='vnwmedia.seo@gmail.com';
export const reportingAdministratorEmail='vnwinecoor@vnwmedia.com';

export function requireOngoingGoogleAccess(tokens) {
 // Access tokens normally expire and are renewed. Reject an explicitly expiring
 // refresh grant before replacing any saved connection or client assignment.
 if(tokens.refresh_token_expires_in!=null)fail(409,'time_limited_google_access');
}
