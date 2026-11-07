# Hostinger deployment

This portal is a separate Hostinger Web App. Do not edit the main website, its files, DNS, WordPress, domain bindings, or configuration. Initial deployment uses the dedicated temporary domain assigned during Hostinger onboarding. Upload the standalone ZIP; no GitHub deployment connection is required.

## Runtime

Express server, MySQL persistence and the same tested per-client authorization/reporting core. `server.mjs` bridges Node requests to the existing core and serves only approved static assets. `mysql.mjs` translates the fixed SQL vocabulary to MySQL, using transactions and row locks for OAuth state consumption, first-login identity binding and rate counters. It does not execute arbitrary user-supplied SQL.

## Packaging

From repository root, run `node portal-backend/package-hostinger.mjs`. Zip the contents of `portal-backend/hostinger-release/`, not its enclosing folder. The bundle includes the secure frontend, server modules, locked npm dependencies and MySQL schema. It excludes secrets, local admin provisioning, tests, Git metadata and the main website source. Hostinger settings: Express; Node 22 or 24; package manager npm; build `npm run build`; start `npm start`; entrypoint `app.mjs`; root `./`.

## Private environment configuration

- `PORTAL_ORIGIN`: exact temporary HTTPS origin, with no trailing slash.
- `DB_HOST=127.0.0.1`, `DB_PORT=3306`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`: a new portal-only database and restricted database user. Never reuse the WordPress database.
- `AUTO_MIGRATE=true`: initializes missing portal tables on start. No main website tables are accessed. DDL is idempotent; if no administrator exists, `INITIAL_ADMIN_EMAIL` is provisioned for first login.
- `INITIAL_ADMIN_EMAIL`: the administrator's Google account email, configured privately. Remove after initial provisioning. The application does not re-enable existing administrators on each restart.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`: credentials for this portal's Google Web OAuth client.
- `TOKEN_ENCRYPTION_KEY`: 32 random bytes encoded as base64, private to this portal.
- `META_VNW_PAGE_TOKEN` and `META_GRAPH_VERSION`: optional, private VNW Media Facebook Page reporting configuration. Use a Page token authorized for the VNW Media app and its own Facebook Page and linked professional Instagram account. Enter the token only in the separate app’s private settings. The report reads followers and recent post engagement; it validates both asset identities and sends no publishing or account changes.

The application starts in a setup-required state when these are incomplete. It does not allow login, data access, auto-register users or display fake reports. Never publish the database password, secret key or refresh tokens. Credential creation and Google consent must be completed through the user's authorized private setup steps.

## Google setup

Register the exact callback `PORTAL_ORIGIN/auth/google/callback` for a dedicated portal OAuth client; enable Analytics Data API. Do not alter credentials or redirect URLs used by other applications. Consent screen branding and external verification must meet Google's requirements. Authorize the agency Google account separately within each workspace, then validate and save that client's numeric GA4 property ID.

## Operations

The server performs opportunistic hourly cleanup on incoming requests; no always-running background worker is required. Before trusted-proxy configuration is established, anonymous OAuth requests share a rate-limit bucket instead of trusting spoofable forwarded IP headers. Invited users have separate authenticated rate buckets. Consider per-IP proxy-aware limiting once Hostinger proxy trust is documented. Configure account/database backups and verify restore before onboarding real clients. Runtime logs deliberately omit request URLs and secrets.

## Verification status

22 local tests cover existing tenant boundaries, identity/token handling, MySQL adapter transaction behavior and the Node HTTP bridge. Google responses are simulated; adapter tests use a fake MySQL connection. A real Hostinger MySQL round trip and real Google authorization must still be verified after private environment setup. Deploying the login shell alone does not activate secure client access or real reports.

## Deployment checkpoint — November 6, 2026

Uploaded directly as a separate Web App at `https://aquamarine-sardine-230177.hostingersite.com/client-login/`. Express with Node 22 and entry `app.mjs`. The temporary domain and portal origin are the only host settings configured so far. The first deployment exposed Hostinger's import-based entrypoint requirement; the corrected entrypoint starts unconditionally. The corrected page and `/api/config` both return HTTP 200; config reports `configured:false` as intended. No database or Google credential is configured yet. No live client access exists. Main website files, DNS, domain bindings, WordPress settings and existing databases have not been changed. Source checkpoint remains on a separate local branch to avoid changing the main website deployment.

## Activation preparation — November 6, 2026

The new portal-only MySQL database and user are `u517074611_vnw_portal`, assigned to the temporary portal app. Non-secret database configuration, migration switch and intended initial administrator email were saved in this app's private environment. A separate Google Cloud project named VNW Media Client Portal (project ID `sacred-mantis-514002-d9`) was created; its Analytics Data API is enabled. The user approved Google's User Data Policy and API Terms and personally created the portal Web OAuth client. Its exact callback targets the temporary portal origin's `/auth/google/callback`. OAuth client credentials and token encryption key are stored only in Hostinger's private environment, never in this repository. The consent configuration requests only OpenID identity, email and Analytics read access. The administrator and agency authorization account are listed as pilot test users; the Google app remains in Testing.

Read-only review of Google Analytics confirmed that the first requested business, vnwmedia.com, corresponds to VNW Media – GA4, numeric property `322539912`, whose web stream URL is `https://www.vnwmedia.com`. No GA tracking, streams, tags or website configuration was modified.

At this checkpoint the database password still needs to be entered directly into Hostinger by the user. Until that is saved and the portal schema initializes successfully, sign-in remains disabled. Administrator sign-in and the actual Analytics authorization/report fetch have not yet been verified. Do not describe them as active based on this preparation alone.

## Database activation checkpoint

The user entered the database password directly into Hostinger; it was not shared in chat or added to source files. After applying the private environment settings, the standalone portal's `/api/config` returned `{"mode":"secure","configured":true}`. The server sets its database binding only after the configured MySQL migration succeeds, so the schema initialization path completed. The live portal now offers Google sign-in instead of setup-required mode. Testing reached Google's account chooser and password screen for the requested administrator, who was signed out in Safari. User authentication and the subsequent authorized GA4 report fetch remain pending; the signed-in agency account was not substituted as administrator. Temporary secret import files were removed after the Hostinger settings were saved.


### Live pilot activated — November 6, 2026

Administrator Google sign-in succeeded. Created the separate `vnwmedia.com` workspace, completed read-only Analytics authorization using `vnwmedia.seo@gmail.com`, and validated/assigned GA4 property `322539912`. Live dashboard visibly returned 948 sessions, 731 active users, 36.5% engagement, and 0 key events for October 7–November 5, 2026. Daily traffic, channel donut/table, and hourly heatmap rendered from GA4. Google app remains in Testing; broader client rollout and production verification remain pending. Search Console, Ads, and Business Profile are not connected. No main website, DNS, tracking, or WordPress settings changed.


### Harlem agency-account connection — November 6, 2026

Created separate Harlem East Life Plan workspace. User requires all reporting integrations to use `vnwmedia.seo@gmail.com`. Initial agency property validation correctly denied access. A temporary connection through the administrator account was removed upon user correction. With explicit approval, added the agency account as Viewer to GA4 property `362637665` only, without notification email. Reauthorized the Harlem workspace through `vnwmedia.seo@gmail.com`, validated the property successfully, and loaded a real report (8 sessions, 8 active users, 0 key events in the last 30 complete days). VNW Media workspace remains on the agency account.

Do not treat Harlem's Analytics source as reconciled: November SEO workbook reports roughly 1.1K active users for October, significantly different from this live property's current report. Verify the intended production property/stream and report period before client rollout; do not change tracking or the main website to resolve this without authorization. Ads, Search Console, and GBP integrations remain unimplemented/unconnected. Source reports confirmed website `www.harlemeastlifeplan.com`, campaigns `HELP_Ads_May_25` and `HELP_Website_Traffic`, and 50 SEO terms (original 40 plus 10 newer terms). No client membership has been granted.


### Harlem corrected production source and live SEO — November 6, 2026

Using the agency Google account's universal picker found the actual production property: Harlem East Life Plan, account `281036673`, property `401851199`, web stream `5981587508`, URL `https://www.harlemeastlifeplan.com`. Replaced the portal's old property assignment `362637665` with `401851199`; kept authorization under `vnwmedia.seo@gmail.com`. Live 30-day report returned 1,446 sessions, 1,100 active users and 53.3% engagement. This resolves the order-of-magnitude discrepancy; workbook October and rolling 30-day totals are different date ranges. Google stream screen warned no data received in past 48 hours; tracking was not modified. Agency Viewer permission added to the old property remains; no permissions were silently removed.

Implemented and deployed Search Console on this separate Hostinger app only. New encrypted per-workspace search_connections table, single-use session-bound OAuth, agency account enforcement, verified-site assignment, tenant-scoped report endpoints, 30/90-day final Web Search reports ending three days ago, daily clicks chart, query/page tables, CSV. Frontend extension is injected by portal-backend/build.mjs; main website JS/HTML/CSS were not edited. User approved read-only Search Console access. Assigned `https://www.harlemeastlifeplan.com/`; live data returned 164 clicks, 4,779 impressions, 3.4% CTR and 15.6 average position for Oct 5–Nov 3. This is Search Console average position, not the historical fixed keyword rank report. 24 tests passed, including new tenant, credential privacy, fixed-resource and readonly OAuth checks. Google Search Console API enabled in dedicated portal project.

Verified agency account can access Harlem Ads account `363-625-3565` and its verified GBP. Enabled Google Ads API in portal project and, with approval, applied for Explorer production access through Cloud Console; last observed under review. As of current Google docs (Sept 2026 transition), production API access is managed by Cloud project; do not request legacy developer tokens.

With explicit terms approval enabled Business Profile Performance API; observed quota 0 QPM (approval required). Started current GBP allowlisting workflow at support.google.com/business/workflow/16726127, using agency account, selected Harlem at 2369 2nd Avenue, project number `249859853501`, company website https://www.vnwmedia.com, and reporting-only application description. User confirmed verified for 60+ days and authorized submission. Workflow now asks whether organization already has an active allowlisted GBP Cloud project; awaiting user answer before proceeding. Application has not been submitted yet. Ads and GBP report connectors are not implemented or active yet.


### Provider approval applications submitted — November 6, 2026

User confirmed this is the organization's first GBP API application. Selected No for existing allowlisted project in Google's workflow. Submission completed: Google opened support case `2-7551000041326`, with displayed review estimate 7–10 business days. Do not submit duplicate requests. Contact/application account remains `vnwmedia.seo@gmail.com`; portal project number `249859853501`. Last refreshed Google Ads Explorer access application still says under review; current access Test. Live Ads and GBP connector implementation/authorization remain pending; do not present them as connected.


### Ads connector deployment — November 6, 2026

Google Cloud Ads API Overview now shows Explorer access approved (2,880 production operations/day). Implemented encrypted per-workspace Ads connections, separate agency-only OAuth, validated production client-account assignment, fixed Google Ads v26 search-only endpoints, server-assigned customer IDs, account-timezone 30/90 complete-day ranges, cost micros conversion, fractional conversions, daily traffic, campaign spend/comparison tables and CSV. No Ads mutation routes or requests are implemented. Google OAuth's adwords scope itself is broader than read-only, so final consent must explain that accurately and require action-time confirmation. Tests (26) passed, including new tenant boundaries, admin-only assignment, account mismatch denial, search-only requests, currency conversion and separate Ads OAuth scope.

Connector deployed only to the temporary Hostinger app; no main website sources or configurations changed. Authorization reached Google verification for `vnwmedia.seo@gmail.com`; native Touch ID/passkey prompt requires user completion. Customer assignment and actual live Ads report remain pending. Intended Harlem account `3636253565`. A local metric-grid styling correction is prepared and still needs inclusion in the next portal upload.


### Live Ads report verified — November 6, 2026

User completed Google passkey verification and explicitly approved Google's broad Ads OAuth permission after being informed it includes see/edit/create/delete access. Portal implementation still uses only googleAds:search; no mutation routes exist. Authorized agency account `vnwmedia.seo@gmail.com`; validated and assigned Harlem production customer `3636253565`. Live report for Oct 7–Nov 5 returned $3,719.89 spend, 850 clicks, 15,906 impressions, 76 conversions, 5.34% CTR and $48.95 cost/conversion. Campaigns include HELP_Ads_May_25 ($2,856.77) and HELP_Website_Traffic ($863.12), plus paused zero-activity campaigns. The 90-day view also succeeded (Aug 8–Nov 5, $11,452.41 spend). These periods differ from October-only Drive reports.

Final layout package uses existing responsive metrics grid and cache-versioned portal script. No main website source changes, tracking edits, DNS edits, or campaign/budget/bid edits were made. GBP approval remains pending case 2-7551000041326.

## November 6: automatic SEO report import and monthly Ads call reports

Portal-only release adds a per-workspace Drive read-only connection, restricted in code to
vnwmedia.seo@gmail.com. Admin assigns the reports parent folder and exact client filename
prefix. Discovery follows SEO year folders, Archive, and monthly folders, downloading only
matching monthly SEO Report.xlsx files, never invoices. New year folders under the same
parent are discovered automatically. The dashboard retains its rolling 12-month display.
Files are imported idempotently by Drive ID and modification time; unrecognized formats,
duplicate monthly reports and date mismatches produce a visible failure rather than guessed
ranks. Source file metadata accompanies imported snapshots. Refresh tokens stay encrypted
in the portal database. A database lease bounds concurrent imports and failed jobs retry
later. The server checks due work each minute while running.

A separate Hostinger cron job for aquamarine-sardine-230177.hostingersite.com wakes
/api/scheduled/drive daily (0 0 * * *). The endpoint returns only a generic success;
it accepts no workspace, folder, token or other parameters and runs only due, configured
imports. It cannot disclose reports. The Google Drive API is enabled in the dedicated
portal Google Cloud project. Drive OAuth authorization and source assignment still require
live verification before considering automatic imports activated.

PPC uses Google Ads exclusively, with optional validated calendar month selection in the
account time zone, current month capped at yesterday, and call_view details retrieved from
the server-assigned customer. A separate call report failure does not hide campaign data.
Google Ads API v26 call_view does not expose full caller numbers or campaign attribution;
the UI states this limitation and never infers those fields. No PPC spreadsheet data is
imported. No campaigns, budgets, website files or main-site configuration were changed.

Validation: 37 automated checks passed, including calendar month boundaries, call query
customer/date constraints, Drive tenant/admin controls, workbook position parsing and
invoice exclusions. Actual November Harlem workbook parsed as 50 keywords, 34 recorded
positions. Private client workbooks and credentials are excluded from the release and Git.

Live verification: November 6 deployment completed and /api/config remained configured.
Hostinger confirmed the daily cron job was created. Harlem October 1–31 Google Ads report
returned $3,817.75 spend, 122 call records, 38 calls lasting at least 60 seconds, and
6,356 total call seconds directly from customer 3636253565. These match the provided
workbook's spend and call count, while campaign names in the workbook differ from the
actual HELP_Ads_May_25 and HELP_Website_Traffic names shown by the API. The workbook
was inspected only as a reference and is not a PPC data source for the portal.

## YouTube reporting

The VNW Media workspace has a read-only connector for the signed-in channel `@vnwmedia_llc`. It is only available to the agency reporting administrator. Create a dedicated Google Cloud project and enable YouTube Data API v3 and YouTube Analytics API. Use this project's Web OAuth client exclusively for the YouTube connector so revoking YouTube access does not invalidate the portal's other Google grants. Register the exact callback `PORTAL_ORIGIN/auth/google/callback`, add `vnwinecoor@vnwmedia.com` to the consent screen's test users if applicable, and set `YOUTUBE_GOOGLE_CLIENT_ID` and `YOUTUBE_GOOGLE_CLIENT_SECRET` privately on the portal app. Then open Social media and approve the two read-only YouTube permissions. A connection is only saved after it can read the assigned channel and report.
