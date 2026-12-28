# Drill SaaS — Implementation Status

Requirements: `docs/SAAS_ARCHITECTURE_PROPOSAL.md`. How the work is run: `docs/saas/WORKFLOW.md`.

## Current state

- **R-1 done** (owner, 2026-12-27: "go ahead and implement"): optional site photos, with captions, in the office dashboard's PDF; branch `feat/report-photos` from `main` (`c37151a`), pushed; its pull request awaits the owner. The staging office build is packaged for the owner to upload (field and console unchanged). Reviews SR50 and SR51, TEST_RESULTS 169 to 171. No database change. Next: the same option in the field app's next release. Open for the owner: RF-315.
- **Phase:** Phases 0 to 4 and the first half of Phase 5 are done on staging and **merged to `main` by the owner on 2026-11-29** (pull requests 3 to 9; `main` = `aabdb28`, identical to the Phase 5 branch). Nothing is on production: do not build from `main` for Hostinger, the APK or Netlify until production has the migrations. Phase 6 is **not approved**.
- **D-1 and D-2 done on staging** (2026-12-15; reviews SR44 to SR46, TEST_RESULTS 154 to 162), branch `feat/office-delete` from `main` (`9407cd9`). D-1: an Administrator whom the console has marked ("Super Administrator", to be renamed Records Manager in W-1) deletes and restores a pipe record or an event from the office, with a reason. D-2: a console administrator with the super level deletes and restores a whole company. Both migrations are applied to staging; nothing on production. Next: W-1 and W-2 (wording, currency), then the clean-up below. Open for the owner: RF-284 (a locked-out company's member list is still readable through the API).
- **Console accounts, owner's correction of 2026-12-15:** `superadmin@borerecord.com` and `admin@borerecord.com` are for the platform console, and office accounts are created from the console. On staging both are platform administrators with no membership; only the first holds the super level (`platform_admins.is_super`). This replaces the Founding-organization set-up described in the D-1 section.
- **W-1 and W-2 done on staging** (2026-12-17): plain wording in all three apps, "Records Manager", and the currency of a fuel cost; version 1.4.0 (versionCode 15), branch `ux/plain-wording` from `feat/office-delete`. Reviews SR47 and SR48 found no blocking finding left; RF-291 deferred. The owner asked on 2026-12-17 to "push the mode to main and have the zips ready for deployment": the Lead merges pull request 17 and this branch's, bottom-up, as on 2026-12-12 (a one-off exception, not a change to the rule), and packages the 1.4.0 staging builds.
- **Merged to `main` on 2026-12-17** (`0290fe5`): pull requests 17 (D-1, D-2) and 18 (W-1, W-2), bottom-up with merge commits, CI green on each; done by the Lead on the owner's explicit instruction. Nothing deploys from `main`; nothing is on production. The 1.4.0 staging builds (field, office, console, test APK and the apps page) are packaged for the owner to upload. **Staging cleared the same day** (TEST_RESULTS 168). Open for the owner: RF-284; before production, RF-306 and the phones still on 1.1.7.
- **Clean-up, Lead's correction of 2026-12-17:** `platform1@example.com` stays, because the outside tester signs in to the console with it (tester guide).
- **Done 2026-12-17. After D-1 and D-2 are finished, clear staging** (owner, 2026-12-15: "once you finish, go ahead and delete all the test companies, drills etc that we entered so we can start fresh"). This lifts the rule that the tester's organization is not to be touched, for this clean-up only and only once the last e2e run is over. Staging only. Goes: the organizations ABC, Michael, Raphael and Test Drilling Co 2 with everything in them; every borehole, pipe record, event, shift log and photo of the Founding organization, and the photos left by organizations already gone; `@example.com` accounts, except the five of `e2e/_target.py`. Stays: the Founding organization itself, those five, the console accounts on real addresses, and the sign-ins of real people. Take the inventory again and a backup outside the repository first.
- **F-2 done on staging** (owner, 2026-12-12; reviews SR39 to SR43, TEST_RESULTS 143 to 153): fixes from the outside tester's re-test of 1.3.2 (findings file `BoreRecord-retest-findings-v1.3.2.md`, RF-230 to RF-241), branch `fix/tester-retest` from `main` (`e053727`). Tester's data: organization "Test Drilling Co 2" `f3faa6f3-c278-4246-80fd-2848ba2b47b5`, borehole BH-RT-01; not to be touched. Test app 1.3.3 (versionCode 14) and the staging field and office builds are packaged for the owner to upload (console unchanged). Open for the owner: RF-266 (Medium, deferred: one stale parked upload on a device upgrading from 1.3.2), RF-239/RF-215 (a ticked pipe plus a Water Strike press right after it is one strike), RF-242 (Delete Current Project is device-only), RF-247, RF-250, RF-263 to RF-265 (accepted), criterion 5's e2e in `e2e/saas/subscriptions_e2e.py` written but not run (fixture secrets), no device run.
- **Merged to `main` on 2026-12-12** (`a9b084b`): pull requests 11 (B-1), 12 (C-1), 13 (A-1) and 14 (F-1), bottom-up with merge commits, each retargeted to `main` after the one below it, CI green on each. Done by the Lead on the owner's explicit instruction of 2026-12-12 ("I want you to do the merging in the recommended way"): a one-off exception to the rule that the Lead never merges, not a change to it. Nothing deploys from `main`; nothing is on production. The owner uploaded the 1.3.2 staging builds to field.borerecord.com, office.borerecord.com and borerecord.com/apps the same day (console unchanged since 2026-12-02). Staging was cleaned for the tester's second run on the owner's word: the tester's organization "Test Drilling Co" and its two accounts and four orphan `tiso-crew-*` accounts deleted, the 22 live suite boreholes of the Founding organization soft-deleted; two photo objects under `a91e1c59-…/` remain in storage.
- **F-1 done on staging** (owner, 2026-12-12; reviews SR37 and SR38, TEST_RESULTS 136 to 142): fixes from the outside tester's first end-to-end run (findings file `BoreRecord-test-findings-2026-12-12.md`, RF-201 to RF-212), branch `fix/tester-findings` from `apk/test-build`. Test app 1.3.2 (versionCode 13) and the staging field and office builds are packaged for the owner to upload. Open for the owner: RF-211 (Reactivate makes a trial active, as specified), RF-215 (a strike event right after a marked pipe counts once), RF-220 (no notes field on a strike), RF-221 (fuel cost optional), RF-226 to RF-228 (three Low findings deferred), the `e2e/saas` suites and a device run not done for F-1, and cleaning the test data off staging before the tester's second run.
- **A-1 done on staging** (owner, 2026-12-11): a separate "BoreRecord Test" Android app on staging plus the remaining fixes (RF-185, RF-188, RF-189, RF-192), branch `apk/test-build` from `cleanup/pre-tester`. Pull requests 11 (B-1), 12 (C-1) and 13 merged 2026-12-12. Test sites: field., office. and console.borerecord.com (staging builds).
- **T-1 done on staging** (fixes from the owner's staging test run of 2026-11-29), branch `saas/staging-test-fixes` from `main`, pull request awaiting the owner. Next: staging builds of the field app/dashboard and the console for an outside tester (console subdomain `drill-console-test.77builders.com`, created by the owner). Open: RF-176 (two stale old suites), RF-177 (owner's "1080 Ent" on staging). Test site: https://drill-test.77builders.com (a staging build, uploaded by hand to `public_html/drill-test`).
- **Branches:** pull requests 3 to 9 merged.
- **Phase 4 is done on staging** (TEST_RESULTS 103 to 116): `saas_platform` applied, `saas-members` deployed, the console at `platform.html`; reviews SR26 and SR27, no blocking finding left. Open for the owner: which account is the platform administrator on production (D4-2; remove its founding membership after creating it, RF-160) and where the console is hosted (not on the Hostinger field-app site, RF-162).
- **Phase 3 is done on staging** (TEST_RESULTS 92 to 102): tasks P3-1 to P3-4; both migrations applied to staging, `saas-members` and `admin-users` redeployed there; five reviews (SR21, SR23, SR24, SR25 and the session-loss rounds), no blocking finding left. Not run for Phase 3: the APK on a device or emulator. The field app's version is still 1.2.0.
- **Open for the owner from Phase 3:** RF-143 (phones on 1.1.7 can lose records captured during a lapse: update the phones or accept it before any organization gets an end date); RF-152 (held work that will never be renewed leaves no exit: export and discard, or keep blocking); the real plans and user limits (D3-6 seeds one plan of 100 users). The upgrade test on a real phone is last (owner, 2026-11-25).
- **Next step:** plan Phase 4 and run its tasks one after the other without asking (owner, 2026-11-25).
- **Manual testing on staging (owner, 2026-11-26):** done. Test Company B, its memberships, subscription and audit rows, `platform1@example.com` (and its `platform_admins` row), `adminb`, `drillerb` and `drillerab` were removed afterwards by the Lead; staging holds the founding organization and the five kept accounts again (TEST_RESULTS 118).
- **Phase 1** is done on staging; its production migration is **not approved**. **Do not check out `main` or any branch that predates the tooling until the pull requests are merged (RF-059).**
- `.claude/settings.json`: found on 2026-11-25 (14:44) with every line commented out again, which turns the four hooks off (the same edit as on 2026-11-17). Not made by the Lead or an agent as far as known; left as found and not committed. While it stands the Stop gate and the Bash guard do not run: the Lead runs `scripts/gate.sh` by hand.
- **Waiting on the owner:** the production decision for Phase 1; the action recorded for RF-050 (deferred by the owner; does not block development); approval to delete the `probe` function from production (RF-049); confirmation of the staging rule (RF-054); branch protection on `main`; merging the three pull requests (RF-059).

## Phases

| Phase | Branch | Status | Pull request |
|---|---|---|---|
| Workflow setup | `chore/agent-workflow` | Done; CI green; awaiting the owner's merge | https://github.com/michael-yilma-personal/water-well-manager/pull/3 |
| 0 Preparation | `saas/phase-0-preparation` | Done; CI green; awaiting the owner's merge (after pull request 3) | https://github.com/michael-yilma-personal/water-well-manager/pull/4 |
| 1 Tenancy in the database | `saas/phase-1-tenancy` | Done on staging; awaiting the owner's review. **Production migration not approved** | https://github.com/michael-yilma-personal/water-well-manager/pull/5 |
| 2 Organization-aware apps | `saas/phase-2-org-apps` | Approved 2026-11-23; in progress on staging | — |
| 3 Subscriptions and entitlements | `saas/phase-3-subscriptions` | Done on staging; awaiting the owner's review. **Nothing on production** | https://github.com/michael-yilma-personal/water-well-manager/pull/7 |
| 4 Platform console and audit | `saas/phase-4-platform` | Done on staging; awaiting the owner's review. **Nothing on production** | https://github.com/michael-yilma-personal/water-well-manager/pull/8 |
| 5 Onboarding polish and cleanup | `saas/phase-5-onboarding` | First half done on staging (https://github.com/michael-yilma-personal/water-well-manager/pull/9, CI green). Approved 2026-11-26 (staging only): change password, password reset. Email invitations wait for the owner's choice of sender; the cleanup (removing the compatibility code, which stops build 1.1.7) waits until the crews' phones run the new build | — |
| 6 Extract the foundation | — | Not approved | — |

## Tasks

### Workflow setup

| Id | Task | Status | Evidence |
|---|---|---|---|
| WF-1 | Agent definitions in `.claude/agents/` | Done | Files present |
| WF-2 | Gate scripts, hooks, CI workflow | Done | Hooks pipe-tested; see TEST_RESULTS |
| WF-3 | Workflow manual and progress files | Done | `docs/saas/` |
| DEMO-1 | Static migration check: every table created in `supabase/migrations/` has RLS enabled | Done: RF-001 to RF-006 fixed and verified by the second review | TEST_RESULTS 8, 11 |
| WF-4 | Harden the enforcement after the security review (RF-010 to RF-024) | Done; follow-ups in WF-5 | TEST_RESULTS 10 to 12 |
| WF-5 | Final fix round: validation failures and second-review findings (RF-025 to RF-037) | Done: verified by the third review | TEST_RESULTS 13, 14 |

### Site photos in the PDF report (owner, 2026-12-27; office dashboard only)

| Task | What | Status |
|---|---|---|
| R-1 | The office dashboard's PDF export offers to include the site photos, with captions | Done |

#### R-1 criteria (2026-12-27)

1. **The question.** Clicking PDF on a borehole that has at least one live (not deleted) event with a photo opens a dialog named "Export PDF" with a checkbox "Include site photos (N)", N being the number of those events, and the buttons "Cancel" and "Export". The box is ticked every time the dialog opens; the last choice is not remembered. Cancel, Escape and the scrim export nothing.
2. **No photos, no question.** With no such event the PDF is made at once, as before. Excel is unchanged and never asks.
3. **Unticked** gives the same report as before R-1: no photo section, no photo numbers, and no photo is requested from the server.
4. **The section.** Ticked, the report ends with "5. Site Photos", two photos across, in the order of the events table, each whole photo in its own proportions (not stretched or cropped), never overlapping another photo, a caption or the page footer, and running on to new pages as needed. A photo and its caption stay on the same page.
5. **The caption.** Under each photo: "Photo n", the event type and title, then the depth, the date and time of the event, and the operator. Long text wraps and is not cut off. A missing or blank title or operator prints no "undefined" or "null".
6. **The numbers.** The Events & Downtime table shows "Photo n" on the row of each event whose photo is in the section, matching the caption.
7. **A photo that cannot be had** (refused by the storage policy, not uploaded yet, network failure, not a readable image, or no answer in reasonable time) keeps its number and its caption, with "Photo not available" in the photo's place. One bad photo never stops the report or the other photos.
8. **Size.** Photos are reduced to at most 1000 px on the longest edge, as JPEG, before they go into the PDF; smaller ones are not enlarged.
9. **While it works**, the dialog shows progress and Export cannot be pressed twice. Cancelling or leaving the borehole while photos load saves no file.
10. **Access is unchanged.** Photos are asked for through the existing signed links, with the signed-in person's own rights, for the active company only. No policy, function or database change. A signed link is never printed in the PDF.
11. **The field app is unchanged**: its call without photos gives the same report as before.

Interface: in `src/utils/reports.ts`, `export interface ReportPhoto { eventId: string; image: { dataUrl: string; width: number; height: number } | null }` (`image` null: not available), and an optional fourth argument `photos?: ReportPhoto[]` on `generateBoreholePDF` and `generateShiftReportPDF`. In a new `src/admin/reportPhotos.ts`, `photoEvents(events: AdminEvent[]): AdminEvent[]` (live events with a photo, order kept) and `loadReportPhotos(orgId: string, events: AdminEvent[], options?: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void; loadImage?: (event: AdminEvent, signal?: AbortSignal) => Promise<ReportPhoto['image']>; timeoutMs?: number }): Promise<ReportPhoto[]>`: results in the order of `photoEvents(events)`; a loader that throws, or takes longer than `timeoutMs`, gives `image: null`; an aborted signal rejects with an `AbortError`; at most 4 photos load at once. `loadImage` is the real loader unless a test supplies one.

Clarified 2026-12-27 after the tests were written: (a) reasonable time is 20 seconds for one photo (`timeoutMs` default 20000), for the link, the download and the decoding together; (b) the dialog closes after a successful export and stays open, usable again, after a failed one; (c) photos follow the order of the events table whatever order they are passed in, and a photo whose event is not in the list is ignored; (d) the photo is the full stored one reduced, not the thumbnail, and keeps its upright orientation; (e) the PDF button is disabled until the borehole's records have loaded, so that a report never leaves photos out because of an early click; (f) "Photo n" goes in the event's Title cell, under the title.

Changed 2026-12-27 after the validation and review SR50 (RF-308 to RF-313): (g) replaces (a): a photo is given up after 20 seconds **without progress** (`timeoutMs`, default 20000), not 20 seconds in all, so a slow download that is still arriving is kept. `loadImage` gets a third argument, `onActivity?: () => void`; each call starts the 20 seconds again, and the real loader calls it when the link arrives and for every piece of the download. (h) When a report with photos was saved and some were not available, the export dialog closes and a notice says so: "The PDF was saved, but N of M photos were not available." followed by one sentence on the likely reasons. No notice when all are there. (i) "Photo n" stays on the same page as its row's title; the report without photos does not change. (j) In captions, a character the PDF's font does not have is replaced: the usual symbols by plain text (≥ by >=, ≤ by <=, → by ->, and the like), any other by "?", one for each character. (k) The checkbox does nothing while the dialog fades out.

### Deleting a company from the console (owner, 2026-12-15; staging only)

Owner, 2026-12-15, asked what the console's super admin may delete, chose the first option offered: "we can start with 1", that is whole companies: only `superadmin` gets a Delete company button; the company disappears and its people are locked out, its data is kept so a mistake can be undone; `admin` can do everything else in the console. Deleting pipe records and events stays in the office (D-1). The platform administrator still reads no drilling data. Branch `feat/office-delete`, with D-1.

| Id | Task | Status | Evidence |
|---|---|---|---|
| D-2 | A super level for platform administrators; delete and restore of an organization from the console | **Done on staging**; review SR46 | TEST_RESULTS 159 to 162 |

#### D-2 criteria (2026-12-15)

Interface. Migration `supabase/migrations/20261215000000_saas_platform_super.sql`, rollback of the same name under `supabase/rollback/`. Part of the reusable foundation: it names nothing of Drill's.

- Column `is_super boolean not null default false` on `public.platform_admins`; `public.is_platform_super_admin() returns boolean`.
- Table `public.organization_deletions (org_id uuid primary key, deleted_at timestamptz, deleted_by uuid, reason text)`; a row means the organization is deleted.
- `public.platform_delete_organization(p_org uuid, p_reason text) returns void`, `public.platform_restore_organization(p_org uuid) returns void`, `public.platform_deleted_organizations() returns table (org_id uuid, deleted_at timestamptz, deleted_by_email text, reason text)`.
- `src/platform/api.ts` gains `isPlatformSuperAdmin(): Promise<boolean>` (only `true` is a yes), `deleteOrganization(orgId, reason): Promise<void>`, `restoreOrganization(orgId): Promise<void>`, `listDeletedOrganizations(): Promise<{ orgId: string; deletedAt: string; deletedByEmail: string | null; reason: string }[]>`.

1. **The super level.** `is_platform_super_admin()` is true only for a signed-in platform administrator whose `is_super` is true. Every existing platform administrator starts without it. Nobody can give, take or change it through the API; it is set in the database by the owner.
2. **Delete.** A super platform administrator, with a reason of 1 to 500 characters after trimming, marks the organization deleted: who, when, why. No organization, membership, subscription, record, photo or account is changed or removed. Deleting one that is already deleted changes nothing and is not an error.
3. **Who is refused.** Everyone else, a platform administrator without the super level and the organization's own Administrators included, gets `42501` from delete and restore, before any other check; a signed-out client cannot call them. An organization that does not exist, or a blank or too long reason: `22023`. The founding organization cannot be deleted (`22023`): installed older builds and account creation depend on it. `platform_deleted_organizations()` answers any platform administrator and refuses everyone else (`42501`).
4. **Locked out.** While an organization is deleted `org_access()` is `none` whatever its subscription says, also after a subscription action. So its members read and write no record or photo, member management is refused, and a phone holds its unsent work (`SS002`) rather than losing it. A member of another organization keeps full use of that one. For an organization that is not deleted `org_access()` answers exactly as before.
5. **Restore.** A super platform administrator restores it: the access level is again what its subscription gives, and every member, record and grant is as it was. Restoring one that is not deleted changes nothing and is not an error.
6. **Audit and privacy.** Each delete and restore that changed something writes one `audit_log` row (`org.delete`, `org.restore`, the caller, the organization), without the reason, because an organization's administrators can read their audit rows; a call that changed nothing writes none. `organization_deletions` is not readable or writable through the API by anyone; the reason is shown in the console only.
7. **Console.** A deleted organization is not in the Organizations list; it is in a separate "Deleted organizations" list with when, by whom and why, shown only when there is one. A super platform administrator sees "Delete company" on an organization's page: a dialog (`role="dialog"`) naming it, with a textbox labelled "Reason", a textbox labelled "Company name" in which the exact name must be typed, "Cancel", and "Delete company", disabled until both are valid. They see "Restore" in the deleted list, behind the existing confirmation. A platform administrator without the super level sees the deleted list and neither button. No delete button for a refused case hides a failure: the server's message is shown.
8. **Hygiene and scope.** Re-runnable, with a rollback that puts `org_access()` back; no existing policy or grant widened; no change to the field app, the office dashboard, sync or Edge Functions. The console still opens if the migration is missing, without the new controls. Gates, the local database suite and a browser suite on staging are green.

On staging `superadmin@borerecord.com` gets the super level; `admin@borerecord.com` does not.
9. **Form wording (owner, 2026-12-15).** In the console's create form "Name" reads "Company name"; the administrator's fields, there and where a missing administrator is added, read "Administrator's email" and "Name", without "First". `e2e/saas/platform_e2e.py` follows the new labels.

Clarified 2026-12-15 after the tests were written: (a) `is_founding` is the one Drill name the migration may use, and it must also apply where that column is absent; (b) "by anyone" in criterion 6 means signed-in and signed-out clients, the service role keeps the rights every public table gives it; (c) the rollback refuses, with a clear message and changing nothing, while any organization is deleted, because undoing the migration would silently give a deleted company its access back: restore them first; (d) accepting an invitation to a deleted organization may succeed or be refused, but gives no access until it is restored; (e) "read no photo" is about what the server gives out: a copy a person had already downloaded, or a link already issued, is out of reach until it expires (RF-288, RF-290).

### Plain wording in all three apps (owner, 2026-12-15; staging only)

Owner, 2026-12-15: "do one more review for all the apps to make sure wordings/terminalogies/labels are clear and easy to understand for someone logging in for first time." The Lead read every on-screen text of the field app, the office dashboard and the console. Starts when D-2 is implemented, because it changes the same files.

| Id | Task | Status | Evidence |
|---|---|---|---|
| W-1 | One word per thing, plain labels, wrong descriptions corrected | **Done on staging** (2026-12-17) | TEST_RESULTS 163 to 167; reviews SR47, SR48 (RF-291 to RF-305) |
| W-2 | The currency of a fuel cost is recorded and shown | **Done on staging** (2026-12-17) | as W-1 |

#### W-1 criteria (2026-12-15)

1. **Text only.** No change to behaviour, to stored values (event types, roles, formations, bit types, pause reasons), to the database, to sync or to the column headings of the Excel export. Buttons keep their place and their accessible names follow the visible text. Messages raised by applied migrations stay as they are. The wording already settled for D-1 and D-2 changes only where this list says so.
2. **One word per thing**, in text a person reads, in all three apps:

| Use | Instead of |
|---|---|
| company | organization (the owner's own word; code, tables and API names keep `organization`) |
| borehole | well, site, "current project" where the borehole is meant ("Project name" stays: it is a field of a borehole) |
| formation | strata, geological strata, lithology, horizons |
| drilling rate | ROP, rate of penetration, penetration rate, avg speed |
| downtime | NPT |
| drilling time | productive hours, prod. time |
| uploaded, waiting to upload, not uploaded | synced, cloud synced, pending, not sent, given up on |
| sign in, sign out | link, unlink this device |
| office dashboard | the dashboard, when the field app speaks of it |
| deactivate, reactivate, remove (a person) | disable, restore, delete |
| tap (field app), click (office, console) | a mix |

3. **Wrong today, corrected.** Crew, Supervisor: the help says "Currently identical to Driller", but a Supervisor reads every crew's records, may correct pipe details and can log field data: say that. Settings, "Delete Current Project" deletes the borehole: "Delete this borehole", and the question says borehole. The office sign-in says "Administrator sign-in", but Supervisors use it: "Office sign-in". "This build has no Supabase project configured" and its variants: "This copy of the app is not connected to a server", plus what that means for the reader; no product or code name is shown to a user.
4. **Field app.** Sign-in: "Sign in once on this phone. After that the app works without signal."; buttons "Sign in" and "Continue without signing in". New borehole: title "New borehole", button "Create borehole", no "Initialize Rig & Lithology Logging Site". Rig control: START PIPE shows "Ready" or "Drilling…" below it; "Generate Shift Report (PDF)" keeps its name only if the file is a shift report, otherwise it is named after the file. End pipe: "Check the details, then save". Settings: "Sounds", "Vibrate on button press", "Danger zone" for the destructive part; no "Industrial", "Haptic", "RIG-CONFIG", "telemetry". Analytics: "Charts", with plain headings. Abbreviations spelled out where they fit (Compressor, Operator, Rod connection).
5. **Console.** "Audit history" becomes "Activity history", "Actor" "Done by"; actions are shown in words ("Company created", "Subscription suspended") and details as "name: value", not as JSON; an unknown action is shown as it is. Words for an application's own actions come from its configuration, so `src/platform` still names nothing of Drill's. Subscription: "Grace days" "Extra days after the end date", "User limit override" "Custom user limit", "Override the user limit" "Set a custom user limit", "Cancel" "Cancel subscription"; the Access column explains itself ("Full", "View only", "No access").
6. **First visit.** Every input has a label a screen reader can read, the console's sign-in included (today it has none). An empty list says what to do next: no company yet, no crew yet, no borehole yet.
7. **Checks.** The unit, browser and isolation suites follow the new labels without losing a check; every changed screen is rendered at phone and desktop width and nothing is cut off; gates green. The field app changes, so its version is raised and the tester guide follows the new words.

8. **Records Manager (owner, 2026-12-15: "Records manaer is fine").** The office right of D-1 is called "Records Manager" wherever a person reads it. The migration is applied to staging, so its messages stay; the office shows its own sentence, "Only a Records Manager can delete or restore a record.", when the server refuses with `42501`. It stays a right on top of the Administrator role, not a role of its own, and the screens that give it say so. Names in code, tables, functions and audit actions (`super_admins`, `super_admin.grant`) stay. "Super Administrator" in the D-1 and D-2 criteria means this right.

Clarified 2026-12-15 after the tests were written: the PDF report follows the new words, its title included; the titles suggested for a new event do too, saved ones are never changed; "Site photo" stays; START PIPE, END PIPE, SAVE PIPE RECORD, SAVE FIELD EVENT and Rig Settings stay, because crews know them; messages of the Edge Functions stay for now (deferred, RF-291). The console's words for its history live in `src/platform/describe.ts`: `describeAction(action, labels?)` and `describeDetails(details)`.

The question before "Delete this borehole" (a delete on this phone only, as before) reads: `Delete the borehole “<name>” and all of its records from this phone?`, then the sentence about what has not been uploaded, if any, then `Records already uploaded stay in the office. This cannot be undone.`

#### W-2: the currency of a fuel cost (owner, 2026-12-15)

Owner, on the field that says "KES/USD": "i will take your suggesion.. keep in mind this is used in Africa.. they use USD or other local currency etc." The Lead's design: the person logging the cost picks its currency, and the phone remembers the pick.

1. Beside "Total cost" in the refueling form is "Currency": USD and EUR first, then the currencies in use in African countries by ISO 4217 code and name, alphabetically. The first time on a phone nothing is picked; afterwards the last currency saved on that phone is. It is a convenience of the phone, not a record.
2. The cost stays optional. A cost without a currency is refused with a plain message; a currency without a cost stores neither.
3. Stored in the event's `details` as `fuelCurrency` (the code) beside `fuelCost`. `details` is already free-form JSON: no migration, nothing changes for older versions of the app, and nothing in sync.
4. The cost was stored but shown nowhere. The office event list and the field app's event list show it with its currency ("32,000 KES"), and the Excel events sheet gains two columns at the end, "Fuel Cost" and "Currency". A cost saved before this change is shown as the amount with "currency not recorded"; none is guessed.
5. A cost of 0 needs a currency too. In the Excel sheet an old cost has "not recorded" under Currency; a row without a cost has both cells empty.
6. Amounts are never converted, and amounts of different currencies are never added together.

### Office deletion of records (owner, 2026-12-13; staging only)

Owner, 2026-12-13, after asking whether records can be deleted from the console and being told no: "go ahead and add that support", for the form the Lead recommended: a soft delete with a required reason, reversible, pipe records and events (not boreholes), nothing in a read-only organization. **Changed by the owner the same day, before any code: the right belongs to a "super" admin only, not to every Administrator** ("maybe we will give that access only for super admin ... go ahead and implement as you see it fit"). This changes one business rule on the owner's word: migration `20260928000000` kept deletion with the author alone. Everything else in that rule stands. Branch `feat/office-delete`, based on `main`.

The Lead's design for "super admin" (D-1a): not a new role and not the platform administrator. It is a grant on top of the Administrator role, per organization: a **Super Administrator** is an active Administrator of an organization whom the platform administrator has marked so. A new role would mean rewriting every policy that lists roles; the platform administrator has no membership and must not read or change a customer's records. An organization's Administrators cannot give the grant to themselves or to each other, or the restriction would mean nothing.

Test accounts asked for by the owner (staging, Founding organization, both Administrators, a temporary password the owner chose, kept out of this public repository): `superadmin@borerecord.com` (Super Administrator) and `admin@borerecord.com` (not). The owner wrote the first as `superadmin@borerecords.com`; the Lead used the owner's own domain for both, because password reset is by email and a mailbox on a domain someone else owns could take the account over.

| Id | Task | Status | Evidence |
|---|---|---|---|
| D-1 | Super Administrator grant; office delete and restore of pipe records and events: migration, dashboard, console, tests | **Done on staging**; reviews SR44, SR45 | TEST_RESULTS 154 to 162 |

#### D-1 criteria (2026-12-13, second version: Super Administrator)

Interface. Migration `supabase/migrations/20261213000000_drill_office_delete.sql` with a rollback of the same name under `supabase/rollback/`.

- Table `public.super_admins (org_id uuid, user_id uuid, granted_by uuid, granted_at timestamptz)`, primary key `(org_id, user_id)`, row level security on.
- `public.is_org_super_admin(org uuid) returns boolean`, for signed-in users: true only when the caller is an active Administrator of `org` and holds the grant.
- `public.platform_set_super_admin(p_org uuid, p_user uuid, p_super boolean) returns void` and `public.platform_super_admins(p_org uuid) returns setof uuid` (the user ids holding the grant in that organization).
- `public.office_delete_record(p_kind text, p_id uuid, p_reason text) returns void` and `public.office_restore_record(p_kind text, p_id uuid) returns void`, where `p_kind` is `'pipe_record'` or `'drilling_event'`.
- Two new columns on `pipe_records` and on `drilling_events`: `deleted_by uuid` and `delete_reason text`, both null on every existing row.
- Dashboard: `src/services/officeDelete.ts` exports the pure helpers `deleteReasonError(reason: string): string | null` (null when the trimmed reason has 1 to 500 characters, otherwise the message to show), `canOfficeDelete(superAdmin: boolean, readOnly: boolean, record: { deletedAt: string | null }): boolean` and `canOfficeRestore(superAdmin: boolean, readOnly: boolean, record: { deletedAt: string | null; deleteReason: string | null }): boolean`. `src/admin/adminApi.ts` exports `fetchIsSuperAdmin(orgId: string): Promise<boolean>`, `deleteRecordFromOffice(kind: 'pipe_record' | 'drilling_event', id: string, reason: string): Promise<void>` and `restoreRecordFromOffice(kind, id): Promise<void>`; `AdminPipeRecord` and `AdminEvent` gain `deletedBy: string | null` and `deleteReason: string | null`.
- Console: the platform API (`src/platform/api.ts`) gains `superAdmins(orgId): Promise<string[]>` and `setSuperAdmin(orgId, userId, value: boolean): Promise<void>`.

The grant

1. **Who gives it.** `platform_set_super_admin` is for platform administrators only: anyone else, an organization's Administrators and Super Administrators included, is refused with SQLSTATE `42501`, and a signed-out client cannot call it. With `p_super` true the target must be an active Administrator of `p_org`, otherwise SQLSTATE `22023` and nothing changes. Giving a grant that exists, or taking one that does not, changes nothing and is not an error. `platform_super_admins` is for platform administrators only (`42501` otherwise).
2. **Nobody else writes it.** Through the API no role can insert, update or delete a row of `super_admins`. A member may read their own row; an Administrator of the organization may read that organization's rows; nobody reads another organization's.
3. **It ends with the role.** When the member stops being an active Administrator of the organization (role changed, deactivated, removed, account deleted), the grant is gone, and making them an Administrator again does not bring it back. `is_org_super_admin` is false for anyone who is not, right now, an active Administrator holding the grant.
4. **Audit.** Each grant given or taken, by the platform administrator or because the role ended, writes one `audit_log` row: `org_id`, `action` `super_admin.grant` or `super_admin.revoke`, `target` the user id, `actor_id` whoever caused it (null when there is no signed-in caller).

Delete and restore

5. **Delete.** Called by a Super Administrator of the record's organization, while that organization's access is `full`, with a valid kind and a reason of 1 to 500 characters after trimming, `office_delete_record` sets the record's `deleted_at` to now, `deleted_by` to the caller and `delete_reason` to the trimmed reason. `modified_at` moves. No other column changes (`edited_by` and `edited_at` included). The row is never removed. A record that is already deleted is left exactly as it is, without an error.
6. **Who is refused.** Anyone who is not a Super Administrator of the record's organization (an Administrator without the grant, a Supervisor, Driller or Data Logger, the record's own author, a deactivated Administrator who held the grant, a Super Administrator of another organization, a platform administrator) is refused with SQLSTATE `42501` and nothing changes. An id that names no record gets the same `42501`, so the answer does not reveal whether a record exists. A signed-out client cannot call either function. This check comes before every other.
7. **Other refusals.** Access `read_only` or `none`: SQLSTATE `SS002`, as for any record write. An unknown kind, or a reason that is blank or longer than 500 characters after trimming: SQLSTATE `22023`. Nothing changes in any of these.
8. **Restore.** Called by a Super Administrator of the record's organization with access `full`, `office_restore_record` clears `deleted_at`, `deleted_by` and `delete_reason` of a record that was deleted from the office (`delete_reason` is not null); `modified_at` moves; nothing else changes. A record deleted by its author at the rig (deleted, no `delete_reason`) is refused with SQLSTATE `OD001` and stays deleted: the office does not overrule the crew's own deletion. A live record is left as it is, without an error. The refusals of criteria 6 and 7 apply (there is no reason to validate). For both functions the grant and the access level are those at the moment the record is changed, not only when the call began (RF-274).
9. **Audit.** Every delete and restore that changed a record writes one `audit_log` row: `actor_id` the caller, `org_id` the record's organization, `action` `record.office_delete` or `record.office_restore`, `target` `<kind>:<id>`, `details` with `borehole_id` and the reason (for a restore: the reason, `deleted_by` and `deleted_at` being undone). A refused call and a call that changed nothing write none. So a restore does not erase the fact of the deletion.
10. **The two columns are written by these functions only.** Through the API no role, the author and Super Administrators included, can set or change `deleted_by` or `delete_reason` with an insert or an update: the stored values stay as they were (refused or ignored, the Developer chooses, provided the field app's existing upsert and soft delete, which name neither column, work exactly as today).
11. **An office deletion holds.** For a record deleted from the office, a write through the API by its author (a replayed upsert, the phone's own soft delete, an update that sets `deleted_at` to null) leaves `deleted_at`, `deleted_by` and `delete_reason` as they were and is not refused on that account; the rest of the write is applied as today. Only `office_restore_record` brings it back. And a record's `id` cannot be changed through the API on these two tables: a write that names another id leaves the id as it was (added 2026-12-13 for RF-268, since the audit rows and the restore are keyed on it).
12. **Nothing else loosens.** No DELETE grant or policy appears on the record tables. No existing policy is widened. A direct update of `deleted_at` on someone else's pipe record is still refused as today, for Administrators and Super Administrators too. The reviewer's correction rule, the subscription guard, the organization guards and tenant isolation behave as before; the existing database suite passes unchanged in meaning.
13. **Migration hygiene.** Re-runnable; the rollback removes what it added and follows the existing rollback conventions; `node scripts/check-migrations.mjs`, the schema check and `supabase/tests/local.sh` are green with new checks for criteria 1 to 12.

The apps

14. **Dashboard, Super Administrator, access full.** Every live pipe row and every live event row offers Delete. It opens a dialog that names the record (pipe number and depths, or event type and time), requires a reason (`deleteReasonError`), and offers Cancel and Delete. On success the lists are read again and the row is shown struck through. A row deleted from the office shows, in the row and not only in a tooltip, who deleted it, when and why, and offers Restore behind a confirmation. A failure shows the server's message and changes nothing on screen.
15. **Dashboard, everyone else.** An Administrator without the grant, a Supervisor, a crew role, and anyone while the organization is read-only see neither Delete nor Restore; they still see the struck-through row with who, when and why. (Clarified 2026-12-13 after the Developer's report: "who" is the deleter's name for those who may already read profiles of the organization, Supervisors and Administrators; a crew role, which may read only its own profile, sees "a Super Administrator" instead. No profile read is widened for this.) A row deleted by its author offers no Restore. The existing Edit rules are unchanged. The Crew view marks a member who is a Super Administrator, and offers no way to change that.
16. **Console.** In an organization's member list the platform administrator sees which members are Super Administrators and can make an active Administrator one, or take it away, each behind a confirmation. No such control is offered for a member who is not an active Administrator.
17. **Totals follow.** Depth, pipe count, downtime, water strikes and the PDF and Excel exports leave out a record deleted from the office, as they do any deleted record, and include it again after a restore.
18. **Field app.** At its next download the author's device drops a record deleted from the office and gets it back after a restore; an edit of that record still queued on the device is neither parked nor does it undo the deletion. No field-app code change is expected: if a test shows one is needed, the Developer reports to the Lead before making it.
19. **Scope and gates.** No change to sync, the outbox, Edge Functions, boreholes or shift logs, or to any existing function of the earlier migrations, except in `pipe_records_guard_update()`: one condition so that the office functions pass it, and the `edited_by` and `edited_at` stamping bound to writes through the API, so that deleting an account clears `edited_by` as its foreign key says and is not refused (RF-278); every refusal it makes through the API stays; no version change unless field-app code changes. `scripts/gate.sh full` green; the database suite green locally; a new `e2e/office_delete_e2e.py` and the affected existing suites pass on staging and remove what they create (grants included); nothing touches the tester's organization `f3faa6f3-…` or its accounts; nothing touches production.

The Lead's choices inside the owner's approval, for the owner to overturn: the grant is given by the platform administrator only; restore is limited to office deletions (criterion 8); a deletion made at the rig is not stamped with `deleted_by` (null there means "the author"); deleting the deepest pipe lowers the depth the dashboard measures but not the depth the phone continues from.

### Test APK and remaining fixes (owner, 2026-12-11; staging only)

Owner: regenerate the APK as a separate test app ("BoreRecord Test") pointed at staging, to be downloaded from borerecord.com/apps, and fix the remaining known issues first. Branch `apk/test-build`, based on `cleanup/pre-tester` (pull request 12).

| Id | Task | Status | Evidence |
|---|---|---|---|
| A-1 | Test app flavour, launcher icon and splash, RF-185, RF-188, RF-189, RF-192, version 1.3.0, signed test APK | **Done on staging**: reviews SR36 and re-review, RF-193 to RF-200 fixed | TEST_RESULTS 133 to 135 |

#### A-1 criteria (2026-12-11)

1. One codebase builds two Android apps. The production app is unchanged: appId `com.jaguarsllc.drillpro`, name "BoreRecord Field". A test app has appId `com.jaguarsllc.drillpro.staging` and launcher name "BoreRecord Test", so it installs beside the production app and never replaces it. The web bundle packed into the test app is built with the staging Supabase URL and key, passed explicitly (never from `.env.local`), and contains no production ref.
2. The launcher icon (adaptive and legacy, every density) and the splash screen show the BoreRecord mark on the brand colours (B-1 leftover).
3. RF-188: the sound setting (header toggle and Rig Settings) and the vibration setting are obeyed: with sound off no field beep plays; with vibration off the device does not vibrate; with them on, behaviour is as today.
4. RF-189: "Today's progress" counts the pipes of the device's local calendar day, not the UTC day.
5. RF-185: on the first start of this version, a device that stored the dark look before the light default switches to light once; after that the person's choice is kept.
6. RF-192: `newcrew_e2e.py` and `operator_identity_e2e.py` remove the boreholes and rows they create, so a second run passes without manual cleanup.
7. Version 1.3.0 (`package.json`, Android `versionName`; `versionCode` 11).
8. No change to sync, the outbox, RLS, functions or migrations; `scripts/gate.sh full` green; the affected e2e suites pass on staging; a signed release APK of the test app is built and installs.

### Fixes from the outside tester's re-test of 1.3.2 (owner, 2026-12-12; staging only)

Owner: verify each item of the re-test findings, fix, report per id. Branch `fix/tester-retest`, based on `main`. The Lead's triage is in REVIEW_FINDINGS RF-230 to RF-241.

| Id | Task | Status | Evidence |
|---|---|---|---|
| F-2 | RF-230 to RF-238 in the field app and the dashboard, and RF-243 to RF-262 from five reviews (the outbox: discard during a round, an edit while on the wire, one upsert per record, stored queues from earlier builds); version 1.3.3; staging web build and test APK | **Done on staging**: SR39 (BLOCK), SR40 (PASS), SR41 (PASS), SR42 (BLOCK), SR43 (not BLOCK; RF-266 deferred) | TEST_RESULTS 143 to 153 |

#### F-2 criteria (2026-12-12)

1. **RF-234 (tester NEW-6).** A download never puts an older copy over newer work on the device. A record this device changed after the download's request was sent, whether that change is still queued or was uploaded while the download was in flight, keeps the device's copy; the server's newer copy arrives with a later download (the watermark is held back when a withheld row's work was already uploaded; rows withheld because they are still queued or parked come back when their own upload moves `modified_at`). And the depth the field app shows and starts the next pipe from is never less than the deepest end depth of the borehole's saved (not deleted) pipes. Interface: `src/services/depth.ts` exports `effectiveDepth(borehole: Pick<Borehole, 'id' | 'currentDepth'>, pipes: PipeRecord[]): number` (pure: the larger of `currentDepth` and the largest `endDepth` among that borehole's pipes; pipes of other boreholes ignored; never NaN).
2. **RF-230 (NEW-1, NEW-4).** The field app notices that its account no longer has an active membership in the device's organization (removed, deactivated, or the organization is gone): at start, on each sync, and on each access re-check. From then on it shows a blocking notice naming the reason and how many records on the phone cannot be uploaded, accepts no new record, and the sync badge does not say "Cloud Synced". No server change: the device learns this from what it can already read.
3. **RF-231 (NEW-2; decides RF-152 for this case only).** When records cannot be uploaded because the account has lost its membership (criterion 2), or are parked ("Not Sent"), Sign out is offered: a confirmation states how many records will be discarded from this phone and offers the Excel export first; on confirm the records are discarded and the account signed out. Records merely waiting on a connection, or held by an inactive subscription, still block sign-out as today.
4. **RF-232 (NEW-3).** After Delete Current Project, the outbox holds no operation that would create or update that project or its pipes, events or photos; the badge count reflects that at once. A project that never reached the server leaves no upload queued. (Corrected 2026-12-12 after the Developer read the code: Delete Current Project is a device-only delete today and queues nothing for the server; a project that already reached the server stays there. That is kept, RF-242. A deletion already queued for one of its pipes or events is kept too, since that record may be on the server.)
5. **RF-233 (NEW-5).** While the subscription is not active, the field app reads it again when the sync badge is pressed, when the device comes online, when the app returns to the foreground, and at least every 60 seconds while open. When it is active again the notice clears and the held records upload, with no reload.
6. **RF-235 (NEW-7).** A borehole created with no client is saved with an empty client; the field app, the dashboard and the reports show "—" (or nothing) there, never a made-up name.
7. **RF-236 (NEW-8).** "Reset Demo Data" is not offered in a built app (web build or APK); it remains in the development server only.
8. **RF-237 (NEW-9).** When finding the position times out or fails while the location permission is still unanswered or denied, the message is the permission one. Interface: `geoErrorMessage(code: number | undefined, permission?: 'granted' | 'prompt' | 'denied'): string` in `src/utils/geolocation.ts`: with `permission` `'prompt'` or `'denied'` and code 2 or 3, the result is the permission message; otherwise as today.
9. **RF-238 (BUG-4).** The dashboard's borehole list reads again when the tab regains focus or becomes visible and at least every 60 seconds while visible, so "Last received", depth and status do not go stale in an open tab.
10. Version 1.3.3 (`package.json`, lockfile, Android `versionName`; `versionCode` 14).
11. No change to RLS, functions or migrations. Changes to the outbox, the pull and sign-out are limited to criteria 1 to 5 and each has a unit test. `scripts/gate.sh full` green; the affected e2e suites pass on staging and remove what they create; nothing touches the tester's organization `f3faa6f3-…` or its accounts.

Not changed: **RF-239 (BUG-2)** intended, the counts agree (see the finding). **RF-240** a distinct server error for "organization not found" would need a migration; the device does not need it for criterion 2. **RF-241** NEW-1 was produced by the Lead deleting the tester's first organization by SQL while a browser was still linked to it; the product has no such action.

### Fixes from the outside tester's first run (owner, 2026-12-12; staging only)

Owner: verify each item of the tester's findings (2026-12-12, test organization "Test Drilling Co" `a91e1c59-1685-4aa2-9abb-c1b80de786be`, borehole BH-TEST-01 on staging), decide defect or intended, and fix. Branch `fix/tester-findings`, based on `apk/test-build`. The Lead's triage is in REVIEW_FINDINGS RF-201 to RF-212.

| Id | Task | Status | Evidence |
|---|---|---|---|
| F-1 | RF-201 to RF-210 fixed in the field app and the dashboard, and RF-213 to RF-222 from the review; version 1.3.2; staging web build and test APK | **Done on staging**: reviews SR37 (BLOCK) and SR38 (PASS) | TEST_RESULTS 136 to 142 |

#### F-1 criteria (2026-12-12)

1. **RF-201 (tester BUG-1).** The end of a pipe is the moment End Pipe is pressed. The time the End Pipe dialog stays open is not drilling time: the saved `endTime`, `durationSeconds`, `pausedSeconds` and `penetrationRate` are those of the moment the dialog opened, they equal what the dialog shows, and what the dialog shows does not change while it is open. Ending while paused still closes the open pause at that moment. Interface: `src/services/pipeEnd.ts` exports `pipeEndMetrics(timer: Pick<ActivePipeTimer, 'startTime' | 'pauses'>, pipeLength: number, endIso: string): { endTime: string; pauses: PipePause[]; pausedSeconds: number; durationSeconds: number; penetrationRate: number }` (pure; `durationSeconds` at least 1; rate in m/hr rounded to 2 decimals), and the dialog calls it with an `endIso` fixed when it opens.
2. **RF-202 (BUG-2).** One definition of a water strike, used everywhere. A strike is a pipe saved with `waterStrike`, or a `Water Strike` event. An event belongs to the pipe whose start-to-end time contains the event's timestamp, otherwise to the last pipe that ended before it (none if there is no such pipe). An event whose pipe is itself marked `waterStrike` is the same strike, counted once, and the pipe's details win. Deleted pipes and events passed in are the caller's business (callers already filter them). Interface: `src/utils/waterStrikes.ts` exports `listWaterStrikes(pipes: PipeRecord[], events: DrillingEvent[]): WaterStrike[]`, shallowest first, each `{ depth: number; flowRateLpm?: number; staticWaterLevel?: number; timestamp: string; pipeId?: string; source: 'pipe' | 'event' }`, and `strikePipeIds(strikes: WaterStrike[]): Set<string>`. Used by: the Pipe Log count, filter and row badge; the Downtime "Water strikes logged" count; the Analytics rows; the dashboard banner (shallowest strike, and how many when more than one) and its pipe table; the PDF and Excel reports. The same borehole shows the same number of strikes on every one of them. The Pipe Log no longer prints a made-up `120 L/m` when a strike has no flow.
3. **RF-203 (BUG-3).** The Downtime tab shows event times in the device's local time zone. Interface: `src/utils/localDate.ts` exports `localDateTime(iso: string): string`, `YYYY-MM-DD HH:mm` in local time.
4. **RF-204 (BUG-4).** The dashboard's "Last received" column shows the last time the server took a change to that borehole (`modified_at`, falling back to `received_at`), and the list is ordered by it, newest first. No migration.
5. **RF-205 (BUG-6).** Auto-Detect GPS never fails silently: while it runs the button says so; on success the fields are filled; on failure a visible message gives the reason (permission denied, position unavailable, timed out, or not supported on this device) and the fields are left as the person had them. Interface: `src/utils/geolocation.ts` exports `geoErrorMessage(code: number | undefined): string` (codes 1, 2, 3 of `GeolocationPositionError`; anything else is the "not supported / unknown" message).
6. **RF-206 (BUG-7).** No form offers a made-up measurement as a real value. New Borehole: rig name, target depth, pipe length, bit diameter, latitude, longitude, elevation, rig engine hours and compressor hours start empty with an example as placeholder; all but elevation are required (typed, or filled by Auto-Detect GPS). End Pipe: air and compressor pressure start from the values of this borehole's previous pipe, or empty on the first pipe, and are required; the water-strike flow starts empty and is required when the toggle is on; static water level and notes start empty and are optional. Event dialog: water-strike flow empty and required, static water level empty and optional; fuel litres and cost and a downtime duration start empty (required where the event type records them today). Values carried from real records (current engine hours, the borehole's bit) stay. No change to the stored types or the database.
7. **RF-207 (UI-1).** The Analytics "Meters drilled by geological formation" chart labels every bar, however long the name.
8. **RF-208 (UI-2).** The header sync badge says "N Pending" while changes wait on a working connection and "N Offline" only when the device is offline.
9. **RF-209.** The Production Dashboard card on Rig Control follows the theme (light card in the light look), as built into 1.3.1.
10. **RF-210.** The seconds the event dialogs and the pause sheet stay open do not change a saved time either, if the same pattern exists there (the Developer checks and reports; fix only where a saved time is taken at save instead of at the press).
11. Version 1.3.2 (`package.json`, Android `versionName`; `versionCode` 13).
12. No change to sync, the outbox, RLS, functions or migrations. `scripts/gate.sh full` green; the affected e2e suites pass on staging and remove what they create; nothing touches the tester's organization `a91e1c59-…` or its rows.

Not changed, for the owner: **RF-211 (BUG-5)** Reactivate sets a suspended trial to `active`, which is what the proposal specifies ("Reactivate: back to `active`", section 9); restoring the earlier status would be a change to the specification and a migration. **RF-212 (UI-3)** the dashboard's Edit buttons are intended (Supervisors and Administrators may correct End Pipe fields, migration `20260928000000`); the tester guide's wording is corrected instead.

### Cleanup before the outside tester (owner, 2026-12-02; staging only)

Owner: one more end-to-end run; simplify and optimise the code; remove duplicate tests and add few; apply style fixes found on the way; go without asking. Branch `cleanup/pre-tester`, based on `brand/borerecord` (pull request 11).

| Id | Task | Status | Evidence |
|---|---|---|---|
| C-1 | Simplification, duplicate tests, style, full e2e run | **Done on staging**: reviews SR34, SR35; RF-176 closed, RF-186 to RF-192 fixed or recorded (RF-188, RF-189, RF-192 open) | TEST_RESULTS 131, 132 |

#### C-1 criteria (2026-12-02)

1. No change to behaviour, data, sync, the outbox, RLS, functions or migrations; storage keys and e2e-visible labels unchanged.
2. Duplicate or redundant tests are removed or merged without losing any distinct assertion; no new suites.
3. Dead code, duplicated logic and needless complexity found in `src/` are simplified; style inconsistencies left by B-1 are fixed.
4. `scripts/gate.sh full` green and every maintained e2e suite passes on staging.

### BoreRecord rebrand (owner, 2026-11-29; staging only)

Owner: rename the product to **BoreRecord**; this app is **BoreRecord Field** (a second product, BoreRecord Pump Test, comes later). Polish the theme: same layouts and wording, logo palette (navy and teal), field colours kept recognisable. Owner's choices: polish with the same layout; light look by default (dark one tap away); phone app named "BoreRecord Field". Branch `brand/borerecord`, based on `saas/staging-test-fixes` (pull request 10).

| Id | Task | Status | Evidence |
|---|---|---|---|
| B-1 | Rebrand and theme polish | Done on staging (TEST_RESULTS 128 to 130; RF-181 to RF-185). Left: Android launcher icons and splash at the next APK build | — |

#### B-1 criteria (2026-11-29)

1. Every user-visible old name (PERIPLUS DRILL, DRILL-PRO, Drill, Drilling Records as a product name, Water Well Manager) becomes BoreRecord: the field app "BoreRecord Field", the dashboard "BoreRecord Field · Office", the console "BoreRecord Console"; page titles, sign-in screens, headers, Android app name (`strings.xml`, `capacitor.config.ts` appName) "BoreRecord Field". The Android/Capacitor **appId stays `com.jaguarsllc.drillpro`** so installed phones update in place and keep unsent work. Storage keys, database names and e2e-visible functional labels (START PIPE, END PIPE, tab names, button texts) do not change.
2. The logo (navy bars, teal stem with a dot, "BoreRecord" wordmark) is an SVG in the repo, used in the sign-in screens and headers of all three apps, and as the favicon (mark only).
3. A light, polished look is the default for a new device (navy #0B1F33-like text, teal #0E8A86-like primary, white/very light surfaces, soft borders and shadows, one consistent type scale and radius); the existing dark look remains available through the same toggle and is tidied to the same palette. A device that already chose a mode keeps it. Field status colours (go/stop/warning, breakdown, synced/not sent) stay clearly distinct and high-contrast; touch targets stay at least 44 px.
4. No change to behaviour, data, sync or the outbox; all suites keep passing.

### Staging test fixes (owner, 2026-11-29; staging only)

From the owner's (Cowork) test run on the staging test site, 36 tests: 31 pass. The Lead's triage: C4, the C8 plan step and B4 were the test plan's mistakes, not defects. Staging cleaned up before starting: Test Company B, its rows, and tester1, drillerb, adminb, adminc, platform1 removed; driller1 back to one membership. "1080 Ent" and the owner's own account were left alone.

| Id | Task | Status | Evidence |
|---|---|---|---|
| T-1 | The six fixes below | **Done on staging**: reviews SR30 to SR32, RF-171 to RF-180 fixed or decided; `saas-members` redeployed to staging | TEST_RESULTS 124 to 127 |

#### T-1 criteria (2026-11-29)

1. Field app, the screen shown when the device has no borehole ("Create a borehole"): it shows who is signed in and the organization, and offers Sign Out with the same rules as Rig Settings (asks before discarding unsent work, refuses over another account's work as today).
2. The current organization's name is shown in the field app (header or equivalent always-visible place) and in the dashboard's header.
3. Dashboard crew list: after a change (add, role, deactivate, reactivate, remove) the list visibly shows that it is updating until the new list arrives; `saas-members` counts the members' records without one sequential round trip per member.
4. Console: each organization shows its effective access (`org_access()`: full, read-only, no access) next to its subscription status, so an organization past its end date does not read only "active".
5. Dashboard: the temporary password field is masked, as in the console.
6. Field app: an account whose role cannot log field data (as the database decides today) cannot start creating a borehole or a field entry: the action is disabled or refused with a plain sentence, instead of being queued and later "given up on". And every `window.confirm` / `window.alert` in the field app, dashboard and console is replaced by one small in-page confirmation dialog (reusable, no Drill names), with the same texts and outcomes.

Lean (owner, 2026-11-24): minimal test code; unit tests only where there is logic to pin; the screens are checked by a rendered drive on staging.

### Phase 5 — Onboarding polish (first half approved 2026-11-26; staging only)

Requirement: proposal section 7 (onboarding) and the Phase 5 entry of section 12. Acceptance for this half, from the proposal: a user can change their own password; and a user who forgot it can set a new one without their Administrator.

Not in this half: email invitations (waiting for the owner's choice of sender); removing the compatibility triggers, `profiles.role`, `profiles.badge_number` and `admin-users` (stops build 1.1.7: only after every crew phone runs the new build); the README.

| Id | Task | Status | Evidence |
|---|---|---|---|
| P5-1 | Change your own password: in the field app (Rig Settings), the dashboard and the console | **Done**: reviewed (SR29), RF-166 to RF-169 fixed or decided; on staging | TEST_RESULTS 120 to 122 |
| P5-2 | Password reset: "Forgot password?" on the sign-in screens; the emailed link opens a page that sets a new password | **Done**: reviewed (SR29), RF-166 to RF-169 fixed or decided; on staging | TEST_RESULTS 120 to 122 |
| P5-3 | Phase suite on staging; the existing suites still pass; CI | **Done on staging**: password suite 41 of 41; existing suites green | TEST_RESULTS 122 |

Criteria are written when each task starts.

#### Decisions taken by the Lead for Phase 5 where the proposal left it open (2026-11-26; each can be changed)

| Id | Decision |
|---|---|
| D5-1 | Changing a password asks for the current one, checked by signing in with it, and the new one twice. The person stays signed in on that device. **Changed 2026-11-26 after review SR29:** Supabase ends the account's other sessions when the password changes, and that is the safer behaviour, so it is kept: the form says that other devices will ask to sign in again. A phone's queued work is kept and uploads after it signs in. The server also requires a recent sign-in to change a password ("secure password change", on for staging; production checklist). |
| D5-2 | The reset link from any app opens one page on the dashboard's site, which sets the new password; the person then signs in again in the app they use (the APK cannot receive the link itself). The sign-in screens never say whether an address has an account. |
| D5-3 | On staging, reset emails are not sent to real inboxes: the suites take the link from the Auth admin API. Production needs the dashboard's address in the Auth redirect list and a working sender (production checklist). |

#### P5-1 and P5-2 criteria (2026-11-26)

1. Changing a password asks for the current one and the new one twice; refused without a server call when the two do not match, when it is shorter than 8 characters, or when it equals the current one; a wrong current password gives one plain sentence and changes nothing; the person stays signed in on that device, and the form says other devices will ask to sign in again (D5-1 as changed). Available in the field app (Rig Settings), the dashboard and the console.
2. "Forgot password?" on each sign-in screen sends a reset email and then shows the same sentence whatever the server answered, rate limiting included (a different sentence would tell a known address from an unknown one); an empty address is refused without a server call.
3. The link opens one page on the dashboard's site which, on a password-recovery session, asks for the new password twice (same rules, no current one), sets it, and tells the person to sign in again in the app they use.
4. The password logic is in the reusable `src/saas/password.ts`, without Drill names.

### Phase 4 — Platform console and audit (approved 2026-11-25; staging only)

Requirement: proposal sections 4, 6, 7, 8 ("Platform administrator actions"), 10 and the Phase 4 entry of section 12. Phase acceptance, from the proposal: a new company can be onboarded end to end from the console with no SQL; every administrative action appears in the audit log with actor, time and details; non-platform accounts cannot open or call any of it.

Not in this phase: email invitations, password change and reset, removing the compatibility triggers (Phase 5); payments (never). A platform administrator is still added by SQL only (proposal 10).

| Id | Task | Status | Evidence |
|---|---|---|---|
| P4-1 | Reusable migration `saas_platform`: the platform administrator's SQL functions (create an organization with its subscription; change a subscription: start trial, activate, extend, change plan, override the user limit, suspend, reactivate, cancel), each checking `is_platform_admin()` and writing its audit row in the same transaction; the read paths the console needs (organizations with subscription and member counts, members of an organization, audit history) | **Done**: reviewed (SR26), RF-157 and RF-158 fixed and tested; **applied to staging** | TEST_RESULTS 103, 106, 109, 111 |
| P4-2 | Creating an organization's first Administrator through the Edge Function (the one step that needs the service role), for platform administrators only, audited | **Done**: reviewed (SR26), first Administrator only (D4-6); **deployed to staging** | TEST_RESULTS 104, 105, 110, 111 |
| P4-3 | The console: `platform.html` (third Vite entry) and `src/platform/`: sign-in, organizations list, create organization and first Administrator, members and dates, subscription actions, audit history | **Done**: `platform.html`, `src/platformMain.tsx`, `src/platform/api.ts`, `PlatformApp.tsx`; reviewed (SR27), RF-162 to RF-164 fixed; driven on staging by the suite | TEST_RESULTS 108, 112 |
| P4-4 | Phase suite on staging: onboarding end to end from the console, the audit trail, non-platform accounts shut out; the existing suites still pass; CI | **Done on staging**: new suite 33 of 33; existing suites green apart from tenant isolation, held while the owner's test company exists | TEST_RESULTS 114, 115, 116 |
| P4-5 | Leftovers: the field app offers a waiting invitation to someone who already works for a company (RF-161); the console's audit list shows emails, not ids | **Done**: reviewed (SR28), no blocking finding; `saas_platform_audit` **applied to staging** | TEST_RESULTS 119 |

Criteria are written when each task starts.

#### Decisions taken by the Lead for Phase 4 where the proposal left it open (2026-11-25; each can be changed)

| Id | Decision |
|---|---|
| D4-1 | Platform administrators see organizations, members (name, email, role, status) and subscriptions, never Drill records (proposal 6): nothing in Phase 4 adds a read path to a Drill table. |
| D4-2 | On staging the platform administrator is a test account the fixture adds to `platform_admins` through the database and removes afterwards. Which real account becomes the platform administrator on production is the owner's decision (proposal 14, item 8). |
| D4-3 | The console is plain and small: one page, the existing dashboard's styles, no new dependency. |
| D4-4 | No transition between subscription states is forbidden, and changing to a smaller plan is allowed (the user limit then only stops new members). `start_trial` takes an optional end date. The service role cannot call the platform functions: only a signed-in platform administrator can. |
| D4-5 | The audit rows of subscription changes carry the subscription before and after without `notes`: an organization's Administrators can read their own audit rows, and a note is for the platform administrator only. A change of note alone is therefore not in the history. |
| D4-6 | Through `saas-members` a platform administrator can add an organization's first Administrator only: refused once the organization has an active Administrator, and refused for the platform administrator's own email. Support access to an existing organization stays a deliberate act in SQL (proposal 6). |

#### P4-1 criteria (2026-11-25)

1. `platform_create_organization(name, plan, status, ends_at)` creates the organization and its subscription (trial or active) in one transaction with an `org.create` audit row; an unknown plan or another status is refused.
2. `platform_update_subscription(org, action, args)` with the actions start_trial, activate, extend, change_plan, override, suspend, reactivate, cancel, and optional notes; one audit row `subscription.<action>` with the values before and after; an unknown action, a missing argument or an organization without a subscription is refused.
3. Reads for the console: `platform_organizations()`, `platform_members(org)`, and the audit log through its existing policy.
4. Every function refuses a caller who is not a platform administrator with 42501; `anon` has no execute; `platform_admins` has no insert path through the API.
5. A platform administrator who is not a member reads no Drill record and cannot change an audit row.
6. An organization created by the function behaves like any other (access from its subscription, user limit).
7. The existing database suite stays green; the rollback restores the catalog exactly; the reusable boundary holds.

#### P4-2 criteria (2026-11-25)

1. A platform administrator who is not a member may add a member with the organization's administrator role through `saas-members`: a new email gets an account with the temporary password and an active membership; the actor recorded is the platform administrator.
2. An email that already has an account gets a membership only (`invited`, as when an organization's Administrator adds an existing account); the account is never touched.
3. Nothing else is open to a platform administrator there without a membership: any other role, listing, role change, deactivating, re-activating, removing are 403.
4. The organization's subscription and user limit still apply (402, 409); an unknown organization is refused.
5. Anyone who is neither a platform administrator nor an active Administrator of the organization still gets 403; an organization's Administrator is unaffected.

#### P4-3 criteria (2026-11-25)

1. `platform.html` is a third entry of the build. After sign-in an account that is not a platform administrator sees one sentence saying so and a way to sign out, and no data; an error answering "is this a platform administrator" is never taken as yes.
2. The organizations list shows each organization's name, plan, status, end date, access level and member count.
3. Creating an organization (name, plan, trial or active, optional end date) and its first Administrator (email, name, temporary password) is one flow with no SQL; a refusal shows the server's sentence.
4. An organization's page shows its members (name, email, role, status) and its subscription, with the actions start trial, activate, extend, change plan, override the user limit, suspend, reactivate and cancel, and a note; suspend and cancel ask for confirmation.
5. The audit history, for one organization and overall: time, actor, action, details.
6. `src/platform` is reusable: no Drill name in it; the administrator role's name comes from outside the folder. No new dependency.

### Phase 3 — Subscriptions and entitlements (approved 2026-11-25; staging only; starts after the Phase 2 gaps)

Requirement: proposal sections 5.1, 5.2, 8 and the Phase 3 entry of section 12. Phase acceptance, from the proposal: each state in the section 8 table behaves as listed, verified by tests that set dates and statuses; records captured offline during a lapse upload after renewal with nothing lost; the user limit cannot be exceeded.

Not in this phase: the platform console and the audited platform functions that change a subscription (Phase 4, where they are first used); payments (never). On staging a subscription is set by the test fixture.

| Id | Task | Status | Evidence |
|---|---|---|---|
| P3-1 | Reusable migration `saas_subscriptions`: `plans`, `subscriptions` (RLS on), `org_access(org)`, the user-limit trigger on `memberships`, `my_organizations()` returning access level and end date; a subscription row for every existing organization | **Done**: reviewed (SR21), findings fixed and tested; **applied to staging** | TEST_RESULTS 92, 94, 95, 98 |
| P3-2 | Drill migration `drill_subscriptions`: `org_access()` in the Drill policies and the photo bucket; a distinct error code for a write refused by the subscription; `saas-members` follows the "Manage members" column | **Done**: reviewed (SR23), RF-144 to RF-146 fixed and tested; **applied to staging**, `saas-members` and `admin-users` redeployed there. Open from the review: RF-143 (build 1.1.7, production only) | TEST_RESULTS 95, 97, 98 |
| P3-3 | Apps: notices in both (grace, expired, suspended, canceled); the field app holds subscription-refused work in the queue and uploads it after renewal; the dashboard is read-only when expired | **Done**: two review rounds (SR24, SR25), no blocking finding left; RF-149 to RF-154 fixed or decided; open for the owner: RF-152 | TEST_RESULTS 99, 101 |
| P3-4 | Phase suite on staging: the three phase acceptance points with real sign-ins; the existing suites still pass; CI | **Done on staging**: the nine existing suites unchanged and green; the new suite 53 of 53 | TEST_RESULTS 100 to 102 |

Criteria are written when each task starts.

#### Decisions taken by the Lead for Phase 3 where the proposal left it open (2026-11-25; each can be changed)

| Id | Decision |
|---|---|
| D3-1 | An organization without a subscription row has access `none` (fail closed). The migration gives every existing organization a row: plan `standard`, status `active`, no end date, so nothing changes for the founding organization. |
| D3-2 | The user limit counts `active` and `invited` memberships; `deactivated` ones do not count. Re-activating a member is checked like adding one. |
| D3-3 | The functions a platform administrator uses to change a subscription are written in Phase 4 with the console. In Phase 3 the tests set dates and statuses through the fixture. |
| D3-4 | Feature flags (`plans.features`) are stored but nothing is gated by them in Phase 3: no plan differs in features yet. |
| D3-5 | An organization without a subscription row has no user limit (its access is `none` anyway). |
| D3-6 | One plan is seeded, `standard`, with `max_users` 100. The real plans and limits are the owner's to set. |
| D3-7 | `plans` is on the allowlist of `schema_check.sql` (tables without `org_id`): it is a catalog shared by all organizations and holds no tenant data. |
| D3-8 | Clients do not read `subscriptions` directly (it holds `notes` and overrides meant for the platform administrator). The apps get `access` and `ends_at` from `my_organizations()`, for active memberships only. This replaces the first half of P3-1 criterion 1. |
| D3-9 | With an expired subscription an Administrator may list and deactivate members, nothing else (no removal, no badge change). A refusal for the subscription is HTTP 402; "not an Administrator" stays 403; the user limit is 409. |
| D3-10 | The apps show one notice for suspended and canceled ("this organization's subscription is not active"): `my_organizations()` gives the access level, not the stored status. |

#### P3-1 criteria (2026-11-25)

1. `plans` and `subscriptions` as in proposal 5.1, RLS on; an active member reads their own organization's subscription and the plans; no write through the API; no read of another organization's subscription.
2. `org_access(org)` returns `full`, `read_only` or `none` per section 8, and `none` without a row.
3. The user-limit trigger refuses with SQLSTATE `SS001`; deactivated memberships do not count; two concurrent inserts cannot both take the last seat.
4. `my_organizations()` also returns `access` and `ends_at`; existing callers unchanged.
5. Every existing organization gets a `standard`, `active` subscription without end date.
6. The existing database suite stays green; nothing is wired into a policy yet.
7. A rollback restores the previous state exactly.

#### P3-2 criteria (2026-11-25)

1. Inserting or updating Drill records succeeds only when the organization's access is `full`; trial, active and within grace behave as today.
2. A write refused by the subscription fails with SQLSTATE `SS002`, visible to the client as the error code; an ordinary permission refusal is still 42501.
3. With `full` or `read_only` everything readable today stays readable; with `none` a member reads no Drill records of that organization.
4. Photos: upload needs `full`; reading needs not `none`.
5. Signing in always works: `my_organizations()` lists the organization with its access in every state, and the caller's own profile is readable.
6. Managing members through `saas-members`: `full` as today; `read_only` only listing and deactivating; `none` nothing. The refusal is HTTP 402 with one sentence; "not an Administrator" stays 403.
7. The user-limit refusal (`SS001`) reaches the dashboard as HTTP 409 saying the plan's user limit is reached.
8. Records refused during a lapse are accepted unchanged after renewal.
9. One organization's subscription state never affects another's members or records.
10. The founding organization and every existing suite behave as before; the rollback restores the previous policies exactly; the reusable files stay free of Drill names.

#### P3-3 criteria (2026-11-25)

1. Both apps show a notice from the active organization's `access` and `ends_at`: past the end date but still `full` (grace) a renewal notice; `read_only` an expired notice; `none` a "subscription not active" screen with no data and a way to sign out or change organization. No notice for an organization in good standing.
2. Field app: a write refused with `SS002` is held: it stays queued, is not parked and uses no attempt; capture keeps working during the lapse; the held work uploads after renewal with nothing lost.
3. Field app: a photo refused while the organization's access is not `full` is held the same way, not parked.
4. Field app: a soft delete made while the organization's access is `none` is not taken as sent; it applies after reactivation (RF-142).
5. Dashboard, expired: reading and exporting work; editing records and adding, inviting, re-activating or changing members are not offered or show the server's sentence; deactivating a member works.
6. Dashboard: the user-limit refusal shows the server's sentence.
7. A device or browser that has no access level cached yet behaves as `full` until it has read one. The founding organization sees no change.
8. Field app: work held for the subscription blocks Sign Out and an organization switch as pending work does, and is never discarded (RF-143).

### Phase 2 — Organization-aware apps (approved 2026-11-23; staging only)

Requirement: proposal sections 4, 6, 7, 11 and the Phase 2 entry of section 12. Phase acceptance, from the proposal: an Administrator sees and manages only their organization's members; a user in two organizations can switch and data never crosses; deactivating a member in one organization leaves their other membership working; offline capture → sync still passes on a device (`test:apk`).

Not in this phase: plans, user limits and subscription state (Phase 3); the platform console and creating organizations from an app (Phase 4); email invitations (Phase 5). On staging a second organization is still created by the test fixture.

| Id | Task | Status | Evidence |
|---|---|---|---|
| P2-1 | Database support for member management: reusable migration `saas_members` and Drill migration `drill_members` | **Done**: every criterion has a passing check; the re-review (SR15) has no blocking finding; RF-105 deferred with the reviewer's agreement; **applied to staging** | TEST_RESULTS 66 to 77 |
| P2-2 | Edge Function `saas-members` with `_shared/saas`; handler tests in the gate; deployed to staging; authorization suite on staging | In progress: implemented (`handler.ts` 189 lines, `index.ts` 130), RF-110 to RF-112 fixed and tested; **deployed to staging** and answering correctly in a first live check; the staging suite (criterion 9) is being written | TEST_RESULTS 73 to 77 |
| P2-3 | Client foundation `src/saas` (`api.ts`, `orgContext.ts`) and the boundary test | Implemented (110 lines), unit tests and gate green; read by the Lead. Not yet used by an app: its validation and review happen with P2-4, its first use | TEST_RESULTS 71 |
| P2-4 | Dashboard: organization switcher, records and photos of the active organization, Crew view on `saas-members`, accepting an invitation | Implemented; full gate green (type check and build); not yet run in a browser: the staging suites are being written | TEST_RESULTS 77 |
| P2-5 | Field app: active organization, `org_id` on boreholes and queued work, new photo path, switching rules, role from the membership | Implemented; RF-114 to RF-116 verified fixed by the re-review; RF-119 fixed and tested; no open High or Medium. **Not yet run in a browser or on a device**: the staging suites (P2-6) and the device suite (P2-7) are what prove the screens | TEST_RESULTS 78 to 83 |
| P2-6 | Phase suites on staging: the four phase acceptance points with real sign-ins; the existing suites; a legacy-client suite standing in for build 1.1.7 | **Done on staging**: criteria 1 to 7 met, no product defect | TEST_RESULTS 86 |
| P2-7 | Version 1.2.0, a staging build of the APK, `test:apk` on a device or emulator | **Done on the emulator** (fresh install). Not shown: an upgrade from 1.1.7 with queued work on a real device | TEST_RESULTS 87, 88 |

Criteria for P2-2 to P2-7 are written when each starts.

#### Decisions taken by the Lead for Phase 2 where the proposal left it open (2026-11-23; each can be changed)

- **D2-1 (proposal Decision 9, changed from its recommendation).** Adding a person who already has an account creates an `invited` membership, which gives nothing until that person accepts it themselves after signing in. Reason: a second active membership makes an installed 1.1.7 build's new boreholes fail (it sends no `org_id`, and with two active memberships the database refuses to guess, Phase 1 criterion 8). If an Administrator of any organization could activate a membership for somebody else's account, they could stop another company's crew from working. A brand-new account created by the Administrator is `active` at once, as the proposal says.
- **D2-2.** Member changes are audited now (`audit_log`), not from Phase 4: the table exists and each write is one transaction with its audit row.
- **D2-3.** For the founding organization only, a membership's role and badge are copied back to `profiles`, so installed 1.1.7 builds (which read `profiles.role`) keep showing the right role once the dashboard manages memberships.
- **D2-4.** `admin-users` stays deployed and unchanged until Phase 5; the dashboard stops calling it.
- **D2-5.** Deactivating through `saas-members` never bans the account, in the founding organization too. An account-wide ban remains possible only through `admin-users`.

#### P2-1 acceptance criteria — database support for member management

Two new migrations, later than `20261116010000`, each safe to apply twice, each with a rollback script under `supabase/rollback/`, both covered by `supabase/tests/` (run by `supabase/tests/run.sh`, so by CI). The static migration check, the schema check and the existing database tests stay green and unchanged.

**A. `saas_members` (reusable; names no Drill table, column, role or bucket)**

1. `saas_roles()` returns the role names a membership may carry. The foundation's default is `array['admin','member']`, created only when absent so that an application's replacement survives a re-application. `stable`, `security definer`, `set search_path = public`; executable by `authenticated` and `service_role`, not by `anon`.
2. `saas_member_record_count(org uuid, member uuid) returns bigint`: how many records the member authored in that organization. The foundation's default returns 0, created only when absent. Executable by `service_role` only.
3. Member management functions, executable by `service_role` only (the Edge Function is their one caller; `anon` and `authenticated` cannot execute them). Each takes the acting user's id, does its checks and its write and inserts one `audit_log` row (`actor_id`, `org_id`, `action`, `target` = the member's user id, `details`) in the same transaction, and raises an exception with a distinguishable error code or message for each refusal, changing nothing:
   - `saas_add_member(org, member, role, badge, status, actor)`: inserts a membership with status `active` or `invited`. Refused when the organization does not exist, the role is not in `saas_roles()`, or a membership of that user in that organization already exists (whatever its status).
   - `saas_set_member_role(org, member, role, actor)`: refused for an unknown role, for a member with no membership in `org`, when `member = actor`, and when it would leave the organization without an **active** member holding one of `saas_admin_roles()`.
   - `saas_set_member_badge(org, member, badge, actor)`.
   - `saas_set_member_status(org, member, status, actor)` with `active` or `deactivated`: refused when `member = actor`, when the membership is `invited` (an invitation is accepted or removed, not activated by someone else), and when it would leave the organization without an active administrator.
   - `saas_remove_member(org, member, actor)`: refused when `member = actor` or when it would leave no active administrator. When `saas_member_record_count(org, member)` is 0 the membership row is deleted and the function returns `'removed'`; otherwise the membership becomes `deactivated` and it returns `'deactivated'`. The auth account is never touched.
4. The last-administrator rule holds under concurrency: two requests that each remove, deactivate or demote a different one of an organization's two active administrators cannot both succeed.
5. Invitations, callable by `authenticated` (not `anon`), acting only on the caller's **own** membership: `accept_membership(org uuid)` turns the caller's `invited` membership in `org` into `active`; `decline_membership(org uuid)` deletes it. With no `invited` membership of the caller in `org` each raises `42501` and changes nothing: it cannot activate a `deactivated` membership or touch anyone else's. Each writes an audit row with the caller as actor.
6. None of the functions in 3 trusts the actor argument for authorization (that is the Edge Function's job, P2-2); they only record it and apply the self rules. They do not check that the actor is an administrator.

**B. `drill_members` (Drill)**

7. `saas_roles()` returns the four Drill roles. `saas_member_record_count` counts the member's rows (`created_by`) in the four record tables **of that organization only**, soft-deleted rows included.
8. An account created for an organization other than the founding one never has a founding membership: when the auth account is created with `app_metadata` (a field only the service role can set) naming the organization it is created for, the legacy enrolment of Phase 1 (criterion 27) does not enrol its profile in the founding organization, at no committed moment. An account created without that marker (the legacy path, `admin-users`) is enrolled in the founding organization exactly as before. `user_metadata`, which a user can edit, has no influence on this.
9. Copy-back for the founding organization only (D2-3): a change of role or badge on a **founding** membership is copied to that user's `profiles.role` / `badge_number`; a change on a membership in any other organization never touches `profiles`. The Phase 1 mirror (profile → founding membership) keeps working, and the two do not loop or fight: after any single change on either side, both sides hold the new value, and a badge change never writes a role nor a role change a badge (criterion 26 still holds).
10. A membership's status changed by the functions in 3 clears the ban mark as Phase 1 criterion 40 says; nothing in this migration bans or unbans an account.
11. Privileges stay as Phase 1 criterion 25 states them: no new table privilege for `anon` or `authenticated`; clients still cannot insert, update or delete in `memberships`, `organizations` or `audit_log` directly.
12. Isolation: none of this lets a member of one organization read or change another organization's memberships, and an organization administrator still reads only their own organization's `audit_log` rows.
13. Rollback scripts: `drill_members` first, then `saas_members`; after both, the schema and behaviour are those of Phase 1 (its database tests pass). Tested on a local database only.

**C. Settled after the tests were written (2026-11-24)**

14. The marker of criterion 8 is the key `saas_org` in `app_metadata`. An account that carries the key at all, whatever its value (the founding organization's id, an unknown id, text that is no id), is never enrolled by the legacy path; its memberships come only from `saas_add_member`. A re-application or reconciliation of `drill_tenancy` (Phase 1 criteria 39, 45, 49) does not enrol a marked account either; this is the one change allowed to the Phase 1 migration file.
15. Copy-back (criterion 9) applies to changes made through the member functions, `saas_add_member` into the founding organization included. A direct write to `memberships` is not copied (the existing test `25_mirroring.sql` requires that). `saas_members` still names nothing of Drill's, so Drill attaches its copy-back through a hook the foundation leaves open.
16. Rollback order is members first, then tenancy. The existing Phase 1 rollback tests run unchanged with the member migrations applied, so `drill_members` adds no trigger that survives the tenancy rollback.
17. For a user with no membership in the organization, every function of criterion 3 except `saas_add_member` raises and changes nothing. An `invited` membership cannot be deactivated through `saas_set_member_status`; it can be removed. `saas_set_member_badge` on oneself is allowed. `saas_add_member` takes only `active` or `invited`.
18. The last-administrator rule refuses only a change that takes an organization from one or more active administrators to none. Changes to other members of an organization that already has none are allowed.

19. When an Administrator deactivates or removes, through the member functions, a founding membership that a ban had already deactivated, the ban mark is cleared: lifting the ban later does not bring that member back.
20. Nothing is copied to `profiles` for a membership that is `invited`, whichever change it is (add, role or badge), and nothing is copied when it is accepted: the invited account may belong to another company.
21. Accepted as they are, and to be listed in the production checklist: the member functions rely on the default isolation level (READ COMMITTED), which is what the API uses; the rollback scripts assume the documented order (members before tenancy); re-applying the `drill_tenancy` file on its own after `drill_members` puts the Phase 1 enrolment function back, so `drill_members` must be applied again after it (RF-101).

22. (Replaces the last sentence of criterion 8; RF-102.) The auth server creates an account in two steps inside one transaction: the row is inserted with the request's `user_metadata` and without its `app_metadata`, which is added by an update afterwards. So the enrolment, which runs at the insert, must see the marker there: an account created with `saas_org` in its `user_metadata` **or** its `app_metadata` at the insert is not enrolled in the founding organization. This is safe in the direction that matters: at that moment the key can only withhold a membership, never grant one, and after the insert `user_metadata` has no influence on anything. A reconciliation (criterion 14) still looks at `app_metadata` only, which a user cannot edit. `saas-members` sets the key in both. Proved with the real auth server on staging (P2-2 criterion 9).

**D. After the fourteenth review (2026-11-24)**

23. An `invited` membership of the target gives the inviting organization nothing: `shares_org_as` does not count it, so a profile is readable by another organization's Supervisor or Administrator only once its owner is, or has been, a member (active or deactivated) (RF-103).
24. `drill_members` states the privileges of every function it creates or replaces in the same statement, so they are right whatever was there before (RF-104).
25. (Deferred, RF-105.) The tenancy rollback would give access back to members removed or deactivated through the member functions, because the pre-tenancy rules read only the account ban. A refusal in the rollback script was written and withdrawn: three existing Phase 1 rollback tests run it on fixtures it would refuse, and those tests are not to be changed for this. Instead it is a step of the rollback procedure (see "Needs the owner"): before the tenancy rollback, ban every account that is not banned and has no active founding membership.
26. `accept_membership` and `decline_membership` take the same organization lock as the member functions (RF-107).

#### P2-2 acceptance criteria — Edge Function `saas-members` (drafted 2026-11-23; final when P2-1 is done). Owner's instruction applies: the smallest function and the smallest set of tests that cover each criterion once

`supabase/functions/saas-members/` (`handler.ts`, `index.ts`). Reusable: it names no Drill table, column, role or bucket (`profiles` and the record tables included); a test checks it. `admin-users` is not changed.

1. A request needs a valid session (otherwise 401) and names one organization: `org_id` as a query parameter on GET, as a body field otherwise; missing or not a uuid is 400. The caller needs an **active** membership in that organization with a role in `saas_admin_roles()`; otherwise 403, the same answer whether the organization exists or not. Being a platform administrator gives nothing here. `profiles.role` is not consulted.
2. GET answers `{ members: [...] }`: every membership of that organization, whatever its status, and nobody else. Each: `id`, `email`, `name`, `role`, `badgeNumber`, `status`, `createdAt`, `lastSignInAt`, `records` (from `saas_member_record_count`), `isSelf`. Name and email come from the auth account; for an `invited` membership `name` is empty and `lastSignInAt` is null until the person accepts (RF-110). The list is complete however many accounts the project holds.
3. POST `{ org_id, email, name, role, badgeNumber, password }` adds a person. A role outside `saas_roles()` is 400 before anything is created.
   - No account has that email: `password` is required, under the same rule `admin-users` applies; the account is created confirmed, carrying the `app_metadata` marker of P2-1 criterion 8, and gets an `active` membership. 201 `{ id, outcome: 'created' }`. If the membership cannot be created the new account is deleted again; nothing is left behind.
   - An account has that email and that email was confirmed (RF-111) (compared without regard to case, found reliably however many accounts exist): an `invited` membership and nothing else. That account's password, metadata and ban state are not touched and the request's `password` is ignored. 201 `{ id, outcome: 'invited' }` (D2-1).
   - Already a member of this organization, whatever the status: 409, nothing changed.
4. (A member may change their own badge; the self rule covers role, status and removal.) PATCH `{ org_id, id, action }` with `setRole` (`role`), `setBadge` (`badgeNumber`), `deactivate`, `reactivate`. DELETE `{ org_id, id }` answers `{ action: 'removed' | 'deactivated', records }`. The target must have a membership in **that** organization: any other id, existing or not, a member elsewhere or not, gets 404 "No such member", indistinguishable, and nothing is changed. Acting on oneself is 400; leaving the organization without an active administrator is 409; reactivating an `invited` membership is 409.
5. A target who also belongs to other organizations is managed normally: only the membership in the named organization changes. No request ever bans, unbans, deletes or changes the password of an existing account (D2-5).
6. Every membership write goes through the functions of P2-1 criterion 3, so each has its audit row; the function never writes `memberships` directly.
7. Shape, chosen to keep the code and its tests small (2026-11-24): the whole request logic, authorization included, is `handle(req, ports)` in `handler.ts`, which imports nothing from a URL and uses no Deno global, so the gate's unit tests import it directly. Everything it needs from outside comes through `ports` (who the caller is, memberships, role lists, accounts, the P2-1 functions). `index.ts` only builds the ports with the service-role client and serves `handle`; it has no decisions of its own and is proved on staging (criterion 9). No `policy.ts` and no `_shared/saas` until a second function needs one. The unit tests cover, once each: 401, 400, 403; the list; the three POST outcomes and the clean-up when the membership cannot be created; the 404 for a target outside the organization with nothing written; the mapping of criterion 10; 500 on a failed read with nothing written; ids compared after normalising case.
8. A failed read ends the request with 500 and one fixed message before anything is written; the cause goes to the log only. Unknown methods are 405; CORS as `admin-users`.
10. The refusals of the P2-1 functions are mapped by their code, never by matching message text: `SM002` and `SM008` → 400; `SM003`, `SM006`, `SM007` → 409; `SM004` → 404 "No such member"; `SM005` → 400; anything else → 500 with the fixed message.
9. Deployed to staging after the P2-1 migrations. A suite `e2e/saas/members_e2e.py` proves on staging, with real sign-ins and two organizations: every verb by each Administrator against the other organization is refused and changes nothing; Driller, Data Logger, Supervisor, a deactivated Administrator and an invited Administrator are refused; an account created for the second organization has no founding membership; adding an existing account gives `invited`, which reads nothing until `accept_membership`; deactivating a member of both organizations in one leaves the other working.

#### P2-3 acceptance criteria — client foundation `src/saas` (drafted 2026-11-24)

Reusable: files under `src/saas/` import nothing from the rest of `src/` and name no Drill table, role or bucket. A test in the gate checks both. Everything is unit-tested in the gate with injected dependencies (the Supabase client, `fetch`, storage); no network.

1. `api.ts`: `fetchMyOrganizations()` returns the caller's memberships from `my_organizations()` as `{ orgId, name, role, status }[]`; `acceptMembership(orgId)` and `declineMembership(orgId)` call the functions of P2-1 criterion 5; `listMembers(orgId)`, `addMember(orgId, input)`, `setMemberRole`, `setMemberBadge`, `deactivateMember`, `reactivateMember`, `removeMember` call `saas-members` with the session's token and always send the organization they were given. A non-2xx answer becomes an `Error` carrying the function's message and its status.
2. `orgContext.ts`, pure: given the memberships and the remembered choice it returns the active organization or why there is none. Only an `active` membership can be the active organization. The remembered one is kept while it is still active; with exactly one active membership that one is chosen without asking; with several and nothing valid remembered the answer is "must choose"; with none it says which of `no-membership`, `invited-only`, `deactivated` applies. The choice is remembered per signed-in user, so a second person signing in on the same browser never inherits the first one's organization.
3. Switching: `mayActivate(orgId, memberships)` is true only for an `active` membership of the caller; the client can never make an organization active that `my_organizations()` did not return as `active`.

#### P2-4 acceptance criteria — dashboard (2026-11-24)

Smallest change to `src/admin/` that meets these; it uses `src/saas` and adds no second copy of its logic. Tests: the `.tsx` changes are proved by the build and by the dashboard suites on staging (P2-6), which need `saas-members` deployed, so for this task the suites are written while the backend is deployed, not before the code.

1. After sign-in the dashboard reads `my_organizations()` and settles the active organization with `resolveActiveOrg`, remembering the choice per user. One active membership: no switcher. Several: a switcher in the header; choosing reloads everything shown. Nothing remembered and several active: the user picks first. No active membership: a screen that says why (no organization, deactivated, or an invitation waiting) with Sign out, and no records.
2. An `invited` membership is shown as a notice naming the organization, with Accept and Decline (`accept_membership`, `decline_membership`); after accepting, that organization can be made active.
3. The signed-in person's role is the role of the **active membership**, not `profiles.role`: the Crew button (Administrator) and the correction rights (Supervisor, Administrator) follow it.
4. Lists show the active organization only: boreholes and ongoing pauses are filtered by its `org_id` (pipe records and events come by borehole). A person in two organizations never sees a row of the other one while one is active. The database still enforces isolation; this is about not mixing two of one's own organizations.
5. Photos: a signed URL is asked for the new path `<org_id>/<author>/<file>` and, when that object does not exist, for the legacy path `<author>/<file>`.
6. The Crew view manages memberships of the active organization through `src/saas` (`saas-members`); nothing in the dashboard calls `admin-users` any more and `crewApi.ts` goes. It shows each member's status (active, invited, deactivated); adding a person who already has an account says they were invited and must accept; removing says what happened (removed, or deactivated because they have records) and no longer claims the person cannot sign in; role change, deactivate and reactivate as today. A member can edit nobody's password.
7. Sign-out and sign-in as another person on the same browser never carries the first person's organization over.

#### P2-5 acceptance criteria — field app (2026-11-25)

Smallest change that meets these. A device works for one organization at a time (proposal section 6). Nothing here changes what an installed 1.1.7 build sends or needs.

1. **Active organization.** When signed in and online the app reads `my_organizations()` and settles the active organization with `resolveActiveOrg` (`src/saas`), remembered per user. One active membership: silently. Several and none remembered: the person chooses before the main screen. None: a screen that says why (as the dashboard's), showing any invitation with Accept and Decline, and Sign out. The active organization's id and the role in it are cached on the device (`getCachedOrgId()` in `src/services/auth.ts`, next to the cached user id), so the app works offline exactly as today; nothing on the write path calls the network.
2. **Role.** The person's role in the app is the role of the active membership, not `profiles.role`; name and badge still come from the profile.
3. **Queued work carries its organization.** `OutboxItem` gains `orgId?: string`, stamped at enqueue from the cached active organization and never changed afterwards. The record transport sends a borehole with `org_id` equal to the item's `orgId`; children are sent as today (the database takes their organization from the borehole). An item with no `orgId` (queued before the update) is sent exactly as today, with no `org_id`. Nothing is ever sent under an organization other than the one it was captured in.
4. **Photos.** An item with an `orgId` uploads to `<org_id>/<user_id>/<file>`; one without uploads to the legacy path as today.
5. **Pull.** The pull asks for the caller's own rows **of the active organization** (`org_id` filter added to the existing `created_by` filter), so a device never holds another organization's records, not even the same person's.
6. **Switching.** Offered only with more than one active membership. Refused while unsent work is queued, by the same rule as signing out; it clears the local records exactly as signing out does (`clearForAccountSwitch`), then pulls the new organization's.
7. **Losing access.** When a refresh finds no active membership, the screen of criterion 1 is shown; queued work is not destroyed. Uploads the database refuses are parked as today.
8. Unit tests, in the existing test files, once each: the borehole row carries the item's `org_id`, and none when the item has none; the photo path for both cases; the pull filter; enqueue stamps the cached organization. The screens are proved by the build, the existing offline-sync suite on staging and the device suite (P2-7).

9. (After the sixteenth review.) The app never changes the active organization by itself: when the cached one is no longer an active membership the organization screen is shown, whatever other memberships exist. Local records and parked work are cleared only from sign-out or from a choice the person made, and with parked work only after the existing confirmation (RF-114). No pull runs while no organization is settled; the first settlement on a device that holds anything, for an account with several active memberships, clears it under the same rules (RF-115). Decisions taken: an empty device with a remembered choice activates silently; a sign-in whose organizations cannot be read fails on the sign-in form and is retried there; against a backend without `my_organizations()` (`PGRST202`) the build behaves as before the change.

### Phase 1 — Tenancy in the database (approved to start 2026-11-15; production migration NOT approved)

Requirement: proposal sections 5, 6, 9, 10 and 12. Everything is built and tested on staging. Applying it to production is a separate step that needs the owner's explicit approval of that migration.

Defaults taken where the proposal left a decision open (each can be changed before production): the four roles stay, per organization (Decision 5); the founding organization is created with the name "Founding organization" and renamed by the owner at production time (Decision 8); photo viewing stays as it is today, Administrators only.

| Id | Task | Status | Evidence |
|---|---|---|---|
| P1-1 | Reusable foundation migration `saas_core`: organizations, memberships, platform administrators, audit log, helper functions | Implemented; green locally and in CI; **Done**: passed the thirteenth review; applied to staging | TEST_RESULTS 40 to 61 |
| P1-2 | Drill migration `drill_tenancy`: founding organization, memberships from profiles, `org_id` on the four record tables, compatibility triggers for installed builds, organization-scoped policies for tables and photos | Implemented; green locally and in CI; **Done**: passed the thirteenth review; applied to staging | TEST_RESULTS 40 to 62 |
| P1-3 | Tenant-isolation suite `e2e/saas/tenant_isolation_e2e.py` and a fixture that creates a second organization on staging | **Done**: 1,273 of 1,273 on staging, three runs. Not in CI: it needs two more secrets (the owner's) | TEST_RESULTS 64 |
| P1-4 | Schema check: every table in `public` has RLS and is organization-scoped or allowlisted; run in CI's database job | Done; runs in CI | TEST_RESULTS 44 |
| P1-5 | Compatibility proof: the 21 existing suites, unchanged, pass against the migrated staging database (the current app sends no `org_id`, so it stands in for the installed 1.1.7 build) | **Done**: 21 of 21 on migrated staging | TEST_RESULTS 62 |
| P1-6 | Migration rehearsal on staging data: row counts before and after match; every row carries the founding `org_id`; a written rollback script | Done on staging for the forward migration (counts, digests, founding `org_id`); rollback script written and tested locally (criterion 14); **not run on staging** (needs the owner) | TEST_RESULTS 61 |
| P1-7 | `admin-users` authorises on membership, not on the global `profiles.role`: the caller needs an active Administrator membership in the founding organization, and may list, create, re-role, ban, unban and delete only accounts that are members of it (criterion 27, RF-072) | Implemented; handler-tested (108 tests); **Done**: deployed to staging; crew suites and the refusals with a second organization pass | TEST_RESULTS 49 to 64 |

#### Phase 1 acceptance criteria

**A. `saas_core` (new migration; must not mention any Drill table, role name or column)**

1. Tables, all with RLS enabled and no INSERT, UPDATE or DELETE granted to `anon` or `authenticated`:
   - `organizations (id uuid pk default gen_random_uuid(), name text not null, created_at timestamptz not null default now())`
   - `memberships (org_id uuid not null → organizations, user_id uuid not null → auth.users, role text not null, status text not null default 'active' check in ('invited','active','deactivated'), badge_number text, created_at, primary key (org_id, user_id))`, with an index on `user_id`
   - `platform_admins (user_id uuid pk → auth.users)`
   - `audit_log (id bigint identity pk, at timestamptz default now(), actor_id uuid, org_id uuid, action text not null, target text, details jsonb)`
2. Functions, all `stable`, `security definer`, `set search_path = public`:
   - `is_org_member(org uuid)`: the caller has an **active** membership in `org`
   - `has_org_role(org uuid, variadic roles text[])`: active membership with one of the roles
   - `saas_admin_roles()`: the role names that administer an organization; the foundation's default is `array['admin']` and an application replaces it
   - `is_org_admin(org uuid)`: `has_org_role` with `saas_admin_roles()`
   - `is_platform_admin()`
   - `my_organizations()`: for the caller, one row per membership: `org_id, name, role, status`
3. Read policies: a member reads their own organizations' rows; a member reads their own membership rows, and an organization admin reads every membership of that organization; platform administrators read organizations and memberships; `platform_admins` and `audit_log` are readable by platform administrators only (an organization admin reads the audit rows of their own organization).
4. Applied to an empty database (CI) it succeeds; applied twice it is harmless.

**B. `drill_tenancy` (new migration)**

5. `saas_admin_roles()` returns `array['Administrator']`; `memberships.role` is constrained to Driller, Data Logger, Supervisor, Administrator.
6. Exactly one organization exists after the migration on a database that had none ("Founding organization"), including an empty database. Every existing profile gets a membership there with its role and badge; a banned account's membership is `deactivated`.
7. `boreholes`, `pipe_records`, `drilling_events`, `shift_logs` gain `org_id uuid not null → organizations`, indexed. Every existing row is assigned the founding organization. The migration fails rather than leave a null.
8. Insert rules, enforced by triggers so the client cannot choose wrongly:
   - A child row (`pipe_records`, `drilling_events`, `shift_logs`) always takes `org_id` from its borehole, whatever the client sent.
   - A borehole sent without `org_id` takes it from the author's membership when the author has exactly one active membership; with none or several it is rejected with error code `42501`.
   - `org_id` cannot be changed by an update on any of the four tables (`42501`).
9. Keeping today's behaviour for the current app and installed builds: a profile created or changed (the existing `admin-users` function still writes `profiles.role` and `badge_number`) is mirrored into that user's membership; while exactly one organization exists, a new profile gets a membership in it. A ban or unban is mirrored into the membership status.
10. Policies. Records: SELECT needs an active membership in the row's organization and (author, or Supervisor/Administrator of that organization). INSERT needs `created_by = auth.uid()` and the role Driller, Data Logger or Supervisor in that organization. UPDATE keeps today's rules (author who is not an Administrator; or a Supervisor/Administrator correcting a pipe record under the existing column guard), each scoped to the row's organization. No DELETE. Profiles: own row, or a profile of someone who shares an organization in which the caller is Supervisor or Administrator. `profiles.role` stays not self-editable.
11. Photos. New path `<org_id>/<user_id>/<file>`: upload needs an active membership in that organization and the caller's own user id as the second segment; read needs the author, or an Administrator of that organization. Legacy path `<user_id>/<file>` keeps working for installed builds: upload to one's own folder; read by the owner, or by an Administrator who shares an organization with the owner. A path whose first segment is neither is denied, without an error.
12. Nothing that a member of one organization does can read, create, change or soft-delete a row, a membership, a profile or a photo of another organization: by listing, by direct id, by sending the other organization's `org_id`, by attaching a child to the other organization's borehole, or by path.
13. The 21 existing suites pass unchanged against the migrated staging database.
14. A rollback script restores the previous policies and drops what the migration added, and is tested on a local or scratch database, not on staging data that matters.

**C. Tests**

15. `e2e/saas/tenant_isolation_e2e.py` proves criterion 12 with real sign-ins against staging: two organizations with a Driller, Supervisor and Administrator each, one user who belongs to both, one deactivated member. For every one of the four tables and every verb; plus profiles, memberships, organizations and photos. It also proves the positive cases (each role still does what it could). It takes its target from `e2e/_target.py`.
16. A schema check fails if any table in `public` lacks RLS, or has neither an `org_id` column nor an entry on a short allowlist (`profiles`, `organizations`, `memberships`, `platform_admins`, `audit_log`). It runs in CI against the database built from migrations.
17. The static migration check, the catalog RLS check and the migration count check in CI stay green.

**D. Decisions taken by the Lead where the criteria were silent (2026-11-16; each can be changed before production)**

18. A deactivated member reads nothing through the policies: no records, no photos (their own included), no organization or membership rows. `my_organizations()` still returns their row with its status, so an app can say why.
19. A Supervisor or Administrator reads the profile of a deactivated member of their organization, so names on old records still resolve.
20. Any active member, Administrators included, may upload under `<org_id>/<own user id>/`. An Administrator of an organization reads every path under `<org_id>/`.
21. The backfill does not change `modified_at` on any row; otherwise every device would download everything again.
22. `TRUNCATE` is revoked from `anon` and `authenticated` on every table in `public`.
23. `memberships.user_id` is `on delete cascade`, so an account with no records can still be deleted as today.
24. An expired ban counts as active. A forged `org_id` on a borehole is rejected (`42501`), not replaced. The child-row and immutability triggers apply to the service role too. Re-sending the same `org_id` in an update is not a change. Migration and rollback files contain no transaction statements. Mirroring from a profile is defined only for users with at most one membership.

25. Privileges are explicit after the tenancy migrations, and the same whether the database started with a hosted project's default grants or with none (TEST_RESULTS 42): `service_role` holds everything on every table in `public`; `authenticated` holds SELECT, INSERT and UPDATE on the four record tables, SELECT and UPDATE of `name` and `badge_number` on `profiles`, and SELECT on the four foundation tables; `anon` holds nothing. This removes privileges the API roles hold today only by default and never needed (for example REFERENCES and TRIGGER, and everything for `anon`); row level security already denied their use.

26. The profile mirror copies only the column that changed: a badge edit never writes a membership role, and a role change never writes a badge (RF-071).

27. Everything mirrored from the legacy tables targets the founding organization only: a new profile is enrolled there (also when other organizations exist), and profile role, badge, ban and unban reach the founding membership and no other (RF-072, RF-076). `admin-users` is to require an active Administrator membership and a target in the caller's organization.

28. Unban reactivates only a membership that a ban deactivated. One deactivated directly stays deactivated (RF-072).

29. The Drill migration leaves no point at which an installed build's insert without `org_id` fails, even if the file is not applied as one transaction (RF-073).

30. Legacy photos (`<user_id>/<file>`) belong to the founding organization only, as the proposal (5.3) says; this replaces the wider reading in criterion 11. Uploading to the legacy path needs an active membership (RF-074, RF-077).

31. Re-applying the Drill migration does not re-enrol a removed member. The rollback refuses to run when more than one organization holds records. `anon` may execute none of the helper functions. Accepted without change: a member can learn whether a user id is in their own organization; a ban that expires is not mirrored; `23503` versus `42501` reveals whether a borehole id exists (RF-077).

**E. Decisions after the tenth review and the validation (2026-11-17; numbers 32 to 38 are P1-7's, below)**

39. The membership in the founding organization always follows the legacy tables once the Drill migration is through, whatever happened while it ran or while it was rolled back. The mirror triggers are created before the enrolment, so an account created, re-roled or banned at any point of the migration is not missed. Whenever the migration marks the founding organization (a first application, or a re-application after the Drill rollback alone), every existing founding membership is brought into line with its profile (role, badge) and with the account's ban. A member removed while the migration was in force is still not re-enrolled by a plain re-application (criterion 31) (RF-079, RF-082).
40. Any direct change of a membership's status clears the mark that a ban deactivated it; an unban then leaves it as it is (RF-086).
41. The Drill rollback also refuses when an organization other than the founding one has a membership (RF-081).
42. `saas_core` leaves no point, applied one statement at a time on a database with a hosted project's default grants, at which `anon` or `authenticated` can insert, update or delete in a foundation table (RF-083).
43. The legacy photo path needs an **active membership in the founding organization**: to upload, and to read one's own. This tightens criterion 30 (RF-087).
44. Confirmed as specified: a ban leaves an `invited` membership alone; the founding Administrator reads no legacy photo whose owner is not a founding member. The message for an undecidable founding organization says how to add and set the flag by hand (RF-084).

45. A founding organization that has no membership at all is a first application, however its flag came to be set: the migration enrols every profile then. So the procedure the error message gives (add the flag column by hand, set it on one organization, apply again) ends with every legacy account enrolled.
46. After the Drill rollback alone the legacy model is in force again, where a ban is the only deactivation. A re-application therefore sets each founding membership's status from the ban alone: banned is deactivated (marked as by the ban), not banned is active; an `invited` membership is left as it is. Criterion 42 is judged by behaviour: a refusal by row level security counts.

**F. Decisions after the eleventh review (2026-11-17)**

47. The Drill rollback is safe applied one statement at a time, like the migration: after every statement no signed-in user can change their own `profiles.role`, and an installed build's inserts, upserts, reads and photo uploads behave as they did before the statement or as they will after the rollback, never worse (RF-088).
48. The Drill rollback refuses, and changes nothing, when any row of the four record tables belongs to an organization other than the founding one, or any stored photo sits under the folder of another organization, whether or not that organization still has members (RF-091).
49. A first application or a reconciliation enrols only profiles that have **no membership in any organization**; an account that belongs to another organization is never added to the founding one by the migration. (New accounts created through the legacy path are still enrolled in the founding organization, criterion 27.) Replaces the wider reading of criteria 39 and 45 (RF-093).
50. `admin-users` lists every member of the founding organization however many accounts the project holds, and the record count it shows for a member counts records of the founding organization only. The decision between deleting and deactivating still looks at the account's records everywhere. An id is compared after normalising its case, so the rules against changing or removing oneself hold for any spelling of one's own id (RF-089). Every failed lookup (the founding organization, memberships, the account listing, profiles, record counts, also on delete) answers 500 with a fixed message, not the database's, and nothing is written (RF-094, RF-095).
51. A ban or unban whose transaction is open while any statement of the migration runs is not missed, also when the file is applied statement by statement (RF-090). Accepted and recorded, not changed: RF-096.

**G. Decisions after the twelfth review (2026-11-17)**

52. Criterion 51 also holds for a ban or unban that **starts** while a statement of the migration is running, not only for one already open before it (RF-097).
53. The Drill rollback also refuses when a stored photo has the shape of the new path (`<uuid>/<uuid>/…`) and its first segment is not the founding organization's id, whether or not an organization with that id still exists. A legacy path (`<user id>/<file>`) never stops it (RF-098).

#### P1-7 acceptance criteria — `admin-users` authorises on membership (criterion 27, RF-072)

`admin-users` stays the legacy crew function of the founding organization until `saas-members` replaces it in Phase 2. Its request and response shapes do not change, so the current dashboard and the existing crew suites work unchanged.

32. The caller needs a valid session (otherwise 401) and an **active** membership with the role Administrator in the founding organization (otherwise 403). `profiles.role` is not consulted. With no founding organization the answer is 403.
33. The list (GET) holds only accounts that have a membership in the founding organization, whatever its status; role and badge come from that membership.
34. Changing a role, deactivating, deleting and reactivating need a target that has a membership in the founding organization. Any other id, existing or not, gets 404 "No such account" and nothing is changed; the two cases are indistinguishable.
35. A target that also has a membership in another organization is refused with 409 and nothing is changed: a ban or a deletion acts on the whole account, and this function may not reach into another organization. (Managing such accounts belongs to `saas-members`.)
36. Creating an account is unchanged; the new account ends with an active founding membership carrying the requested role and badge. The rules against changing or removing oneself stay.
37. The decisions in 32, 34 and 35 are made by pure functions in `supabase/functions/admin-users/policy.ts` (no imports, no Deno or network use), so they are unit-tested in the gate: `callerMayAdminister(foundingOrgId, callerMemberships)` returns a boolean; `targetDecision(foundingOrgId, targetMemberships)` returns `'ok'`, `'not-found'` or `'other-organization'`; a membership is `{ orgId, role, status }`. `index.ts` uses them and nothing else to decide. The function as deployed is proved on staging with real sign-ins and a second organization, in the tenant-isolation suite (P1-3).
38. The function needs the tenancy migrations: it is deployed after them, never before. On production both are the owner's step.

### Phase 0 — Preparation (approved 2026-11-15)

Acceptance criteria from the proposal: the existing unit and e2e suites pass against staging; production holds no test accounts. Added by the owner: all integration and RLS tests run against staging, never production; no production data is modified.

| Id | Task | Status | Evidence |
|---|---|---|---|
| P0-1 | Commit the owner's pending working-tree changes (unsupported-browser gate, version bump) as their own commit, unchanged | Done | Commit `58dba82`; quick gate green after it. `.agents/`, `.claude/skills/` and `skills-lock.json` are the owner's tool installs and were left untracked. |
| P0-6 | Guard and scope follow-ups from the reviews: RF-038, RF-041 to RF-046, RF-048 | Implemented; follow-ups in P0-9 | TEST_RESULTS 18, 20. Fourth review found RF-052 to RF-056 in the new staging allowances. |
| P0-2 | Create the staging Supabase project at no cost (separate free organization), apply the six migrations, deploy `admin-users`, create the test accounts there, set `STAGING_REF` | Done | Free organization `wbxjlzwsbkvatrwgjcze` (plan confirmed `free`); project `drill-staging`, ref `miskkzttkoqlmncqlzrl`, us-west-2. Six migrations applied with `supabase db push --db-url`. Auth settings set to match production (signup disabled, auto-confirm on). `admin-users` deployed. Database password is in the macOS keychain (`drill-staging-db`); target settings are in the git-ignored `.env.e2e`. Test accounts created on staging: driller1, driller2, admin1, supervisor1 (`@example.com`), with the roles and names the suites expect. |
| P0-3 | e2e suites and management scripts take their target from the environment, contain no hard-coded project URL or key, and refuse to run against the production ref | Implemented; follow-ups in P0-9 | All 21 suites pass on staging (TEST_RESULTS 23). Fourth review: the refusals held in every form tried; no assertion weakened. |
| P0-4 | Unlink the working copy from production; stop tracking `supabase/.temp/` | Done (uncommitted) | `supabase/.temp/` removed from git and ignored; the working copy is linked to staging; `STAGING_REF` set in `guard.conf`. |
| P0-5 | Read-only checks on production: the live schema matches the migrations; backups exist; no test accounts remain | Done | TEST_RESULTS 24: no difference in 19 catalog areas between production and a database built from the migrations; no `@example.com` accounts in production; daily backups present. One open question for the owner: the `probe` function (RF-049). |
| P0-9 | Fix the fourth review's findings (RF-052 to RF-057) | Done; remainder in P0-10 | TEST_RESULTS 25, 27. Commit `48cdc35`. |
| P0-10 | Fix the fifth review's findings (RF-059, RF-061) | Done; remainder in P0-11 | TEST_RESULTS 29, 31 |
| P0-11 | Fix the sixth review's findings (RF-063 to RF-065) | Done; remainder in P0-12 | TEST_RESULTS 32, 33 |
| P0-12 | Fix the seventh review's findings (RF-066 to RF-068) | Done; verified by the eighth review | TEST_RESULTS 34 to 36 |
| P0-14 | Pin the staging e2e job to a versioned runner image | Done | TEST_RESULTS 38, 39 |
| P0-13 | Eighth review: `gh pr close` leaves the known-safe list (RF-069); rebuild the commits before pushing (RF-070) | Done | TEST_RESULTS 37 |
| P0-7 | Real JSX type checking: `@types/react` and `@types/react-dom`, plus a test that a wrong prop fails | Done | TEST_RESULTS 26, 29 |
| P0-8 | Run the RLS, Data Logger and offline-sync suites against staging from CI | Done; green in CI | TEST_RESULTS 29 |

#### P0-3 acceptance criteria — tests and scripts target staging and refuse production

1. One module, `e2e/_target.py`, is the only place a suite learns where to connect. It reads `DRILL_E2E_SUPABASE_URL`, `DRILL_E2E_PUBLISHABLE_KEY` and `DRILL_E2E_PASSWORD` from the environment, falling back to a git-ignored `.env.e2e` file at the repository root with the same names. It exposes the URL, key, project ref, test password and the test account emails.
2. It **refuses**, with exit code 2 and a one-line message, when any value is missing, when the URL's project ref equals `PROD_REF` in `scripts/hooks/guard.conf`, or when `PROD_REF` cannot be read. There is no flag or variable that overrides the refusal.
3. No file under `e2e/` contains a Supabase project URL, project ref, publishable key or password literal. Every suite gets them from `_target`.
4. Suites that drive the web app do not rely on whatever server happens to be running. The harness starts its own Vite server on a dedicated port with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` set from `_target`, so the app under test talks to the same project as the suite, and stops the server afterwards. The repository's `.env.local` (production) is never what the tested app uses.
5. Device suites (`apk*.py`) install a build made for the tested project; until such a build exists they refuse with a clear message. They are not run in Phase 0.
6. A self-test, `e2e/target_selftest.py`, needs no network: it checks the refusals in criterion 2 and that criterion 3 holds for every file under `e2e/`. The gate runs it.
7. The management scripts (`scripts/create-user.sh`, `delete-test-data.sh`, `check-attribution.sh`) have no default project. They require `SUPABASE_PROJECT_REF`. If it equals `PROD_REF` they stop unless called with `--production` as the first argument. `delete-test-data.sh` deletes only accounts whose email ends in `@example.com`, on any project.
8. `package.json` scripts keep their names. README's test section says how to point the suites at staging.

#### P0-6 acceptance criteria — guard and scope follow-ups

- **RF-038:** a change under `docs/saas/` is a violation for every role unless the Lead passes `--allow 'docs/saas/*'`.
- **RF-041:** the Stop-gate cache key includes the path of every untracked file.
- **RF-042:** the gate is red when a file named like a test (`*.test.*`, `*.spec.*`, or under `__tests__/`), tracked or untracked and not ignored, would be run by none of the gate's test commands. Python files under `e2e/` are exempt: they are run by their own commands.
- **RF-043:** with staging configured: a non-local `supabase db reset` asks; a request to the management API for the staging project is allowed except `DELETE` on the project itself, which asks; `supabase/.temp/**` is a protected path.
- **RF-044:** a missing `tsx` makes the gate red; there is no fallback to `npm test`. The gate's own tests use an explicit switch instead.
- **RF-045:** `python -m unittest` (and `-m pytest`) with any argument whose first dotted part is `e2e` is treated as an e2e run.
- **RF-046:** under `.claude/` and `.github/` a `__tests__/` folder is not a test path; `.git/info/exclude` and `.gitattributes` changes are violations; the Stop-gate key file is in the snapshot.
- **RF-048:** rule 9 changes. Once `STAGING_REF` is set, running a Python file under `e2e/` or a `test:*` package script is allowed, because the suites refuse production themselves (P0-3). While `STAGING_REF` is empty they still ask. A management script asks when `--production` appears in the call or `SUPABASE_PROJECT_REF` is not a literal equal to the staging ref on the same line; otherwise it is allowed.
- The gate runs `python3 e2e/target_selftest.py` as a gate named "e2e targets staging only" (P0-3 criterion 6); the guard allows that one file even while `STAGING_REF` is empty.

#### P0-12 acceptance criteria — seventh review fixes

- **RF-066, guard:** every `gh` invocation counts as tree-changing unless its subcommand is on a short list of ones that cannot change the working tree (`gh pr view|list|checks|create|status|diff|comment|edit|ready|review|reopen` (`close` was removed in P0-13: with `--delete-branch` it can switch branches), `gh issue` except `develop`, `gh run`, `gh workflow`, `gh api`, `gh auth`, `gh secret`, `gh variable`, `gh search`, `gh status`, `gh browse`, `gh label`, `gh release`, `gh cache`, `gh repo view|list`). Aliases and extensions therefore count. Alone they are allowed.
- **RF-066, management scripts:** after any tree-changing command on the same line, `create-user.sh`, `delete-test-data.sh` and `check-attribution.sh` ask even with the staging prefix.
- **RF-068, guard:** `git read-tree`, `git checkout-index` and `git sparse-checkout` count as tree-changing; a word with `supabase/` followed by a brace or glob character counts as naming the link directory. A directory option (`tar -C`, `env -C`) and a path assembled in inline code are listed as known limits.
- **RF-068, gate:** the production-link gate trims every kind of whitespace and a leading byte-order mark before comparing.

#### P0-11 acceptance criteria — sixth review fixes

- **RF-063, guard:** `gh pr checkout`, `gh repo clone`, `gh repo sync`, `gh repo fork --clone` and `hub` with a tree-changing subcommand count as tree-changing, exactly like their git equivalents: a Supabase call that rests on the staging link, an e2e run and a `test:*` script later on the same line ask. Alone they are allowed. `gh pr view`, `gh pr checks`, `gh pr create`, `gh run watch` do not count.
- **RF-064, Stop hook:** the "unchanged since the last green run" key includes the content of `supabase/.temp/project-ref` (or the fact that it is absent). Changing only that file re-runs the gate.
- **RF-065, gate:** the production-link gate compares each non-empty line of the link file, trimmed, case-insensitively: if any line equals `PROD_REF` the gate is red.
- **RF-065, guard:** when any word on the line names a path under `supabase/.temp` (a write, copy, move, link, redirect target or `git show … >` into it), a Supabase call that rests on the link later on the same line asks.
- **RF-065, CI:** the staging e2e job is preceded by a small job that reports whether the secrets are available; the e2e job has a job-level `if` on that output, so without secrets GitHub shows it as skipped, not as passed. The message that the suites were not run stays.
- **Self-test:** `e2e/target_selftest.py` holds no literal that it forbids; it compares SHA-256 digests.

#### P0-10 acceptance criteria — fifth review fixes

- **RF-059, guard:** when a git command that can change the working tree or create a checkout (`checkout`, `switch`, `pull`, `merge`, `rebase`, `reset`, `stash`, `restore`, `revert`, `cherry-pick`, `am`, `apply`, `bisect`, `worktree add`, `clone`, `submodule`) appears earlier on the same line, the link and the tree are unknown: a Supabase CLI call that would otherwise count as linked to staging, an e2e run and a `test:*` script all ask. `git checkout -b <new>` and `git switch -c <new>` do not change the tree and do not count. The same git commands on their own line stay allowed.
- **RF-059, gate:** a gate named "working copy is not linked to production" fails when `supabase/.temp/project-ref` exists and equals `PROD_REF` from `scripts/hooks/guard.conf`; it passes when the file is absent or holds any other ref; it fails if `guard.conf` cannot be read.
- **RF-061:** `builtin cd`, `command cd` and `chdir` change the effective directory like `cd`; `npx`/`bunx` `--prefix`/`--cwd`, `sudo -D` and `find -execdir` make it unknown; a `cd` to a directory that does not exist when the hook runs makes it unknown; a hook `cwd` that is missing, empty or not absolute is unknown (existing tests that send no `cwd` are updated to send the project root); Python given a relative script while the directory is unknown asks; a dotted module name with an `e2e` part anywhere asks under the e2e rule; `npm_config_*` in front of a `test:*` run asks; `supabase link` and `unlink` always ask. A literal `cd "$CLAUDE_PROJECT_DIR"` counts as the project root.

#### P0-7 acceptance criteria — JSX is really type-checked

- `@types/react` and `@types/react-dom` (major version matching the installed React) are dev dependencies, with the lockfile updated; `npm run lint` passes with zero errors.
- A script test proves the check is real: a fixture component used with a wrong prop makes the same `tsc` configuration fail with a type error, and the fixture with the right prop passes. If the React types go missing again, that test fails.

#### P0-8 acceptance criteria — suites run against staging in CI

- A CI job runs `e2e/rls_e2e.py`, `e2e/data_logger_e2e.py` and `e2e/offline_sync_e2e.py` against staging, taking `DRILL_E2E_SUPABASE_URL`, `DRILL_E2E_PUBLISHABLE_KEY` and `DRILL_E2E_PASSWORD` from repository secrets. It installs what the browser suite needs (Python Playwright and Chromium).
- When the secrets are not available (a pull request from a fork), the job is skipped with a message that says so; it never reports success for tests it did not run. Pushes to this repository's branches have the secrets, so the job runs for them.
- The job has no production credentials and the suites' own refusal still applies.
- Actions stay pinned to commit SHAs.

#### P0-9 acceptance criteria — fourth review fixes

- **RF-052:** a Supabase CLI call is "linked to staging" only when the command's effective directory is the project root, or a directory below it with no `supabase/` folder of its own between it and the root. Anywhere else (a worktree, a nested checkout, a directory outside the project) it asks.
- **RF-053:** with a staging ref set, an e2e run is allowed only when the file resolves to `<project root>/e2e/…` and the effective directory is inside this project and not inside a nested checkout (a directory with its own `.git`); a `test:*` package script only when the effective directory is the project root. Python reading its program from stdin, or given a dynamic script argument, asks again.
- **RF-054:** on staging these ask: `supabase migration down`, a non-local `db reset`, deleting or pausing the staging project by any route the guard recognises. Deleting staging test data (`delete-test-data.sh`, REST deletes, SQL) is allowed. WORKFLOW.md says so and says that SQL sent to staging is not inspected.
- **RF-055:** when `GATE_UNIT_TEST_CMD` is used the final line reads `GATE GREEN (quick; unit tests REPLACED by GATE_UNIT_TEST_CMD - not a real run)` (or the `full` equivalent), never the plain green line; the guard asks when the variable appears on a command line.
- **RF-056:** only `--help` / `-h` excuse a destructive Supabase call; a management-API path with a `.` or `..` segment is treated as the project itself; `curl -K` / `--config` to a Supabase host asks; a later `+n` or `+o noexec` cancels `bash -n`; a dynamic word between `env` and a management script asks.
- **RF-057:** README names `DRILL_E2E_APK_TARGET_REF` and shows `--production` in the examples meant for the live project.
- **Management scripts have tests:** `scripts/management-scripts.test.mjs` exercises the three scripts in dry mode (`DRILL_SCRIPT_DRY_RUN=1`, a fake `guard.conf`, stub `curl` and `security` that fail the test if called): no ref, the production ref with and without `--production`, `--production` not first, unreadable `guard.conf`, non-`@example.com` addresses to the delete script, and quote, backslash and control characters to the create script.

#### DEMO-1 acceptance criteria

A script, `scripts/check-migrations.mjs`, with no dependencies beyond Node:

1. Exports `findTablesWithoutRls(files)`, where `files` is an array of `{ name, sql }`. Returns the sorted, de-duplicated list of `public` tables that are created in any file but never have row level security enabled in any file.
2. Recognises `create table`, with or without `if not exists`, with or without the `public.` prefix, in any letter case, with or without double quotes around names. Tables in other schemas (for example `storage.`, `auth.`) are ignored.
3. Recognises `alter table [if exists] [only] [public.]<name> enable row level security`, in any letter case and across line breaks.
4. Recognises the dynamic pattern this repository uses: an `execute format('alter table public.%I enable row level security', t)` inside a `foreach t in array array['a', 'b']` loop counts for every table in the array.
5. Text inside SQL comments (`-- …` and `/* … */`) is ignored, so a commented-out `enable row level security` does not count and a commented-out `create table` is not reported.
6. A table that is created and later dropped (`drop table`) is not reported.
7. Run as a command (`node scripts/check-migrations.mjs [dir]`, default `supabase/migrations`), it prints one line per offending table and exits 1; with none it prints a confirmation and exits 0. A missing or empty directory exits 2 with a message, so a wrong path can never look like a pass.
8. Against the six migrations in this repository it reports nothing and exits 0.

#### WF-4 acceptance criteria

Harden the enforcement after the security review (RF-010 to RF-024).

**Guard hook** (`scripts/hooks/guard-bash.sh`; may delegate to Python 3 or Node, standard library only). Reads the hook JSON on stdin. Configuration comes from `scripts/hooks/guard.conf` (`PROD_REF=…`, `STAGING_REF=…`, the latter empty until a staging project exists) and the link state from `supabase/.temp/project-ref`, both resolved under `$CLAUDE_PROJECT_DIR` (falling back to the repository the script lives in), so tests can point it at a temporary directory. It analyses each simple command of the line (split on `;`, `&&`, `||`, `|`, newlines and subshells) by its argument words after shell-style unquoting, and looks inside `bash -c`, `sh -c`, `zsh -c` and `eval` strings. First matching rule wins:

1. **Fail closed.** Interpreter or `jq` missing, stdin not JSON, or no non-empty string command: exit 2 with a message on stderr.
2. **Deny** `git push` (including `git -C dir push`) when any destination is `main` or `master` in any refspec form (`main`, `src:main`, `refs/heads/main`, `:main`, `+…`), or with `--all` or `--mirror`, or forced (`--force`, `--force-with-lease`, any short-flag group containing `f`, or a `+` refspec).
3. **Deny** merging a pull request or changing branch protection: the GitHub CLI's pull-request merge subcommand with flags anywhere, `gh api` on a path ending `/merge` or containing `/protection` with a mutating method, or a GraphQL `mergePullRequest`.
4. Words inside the arguments of a non-executing command are not commands: a commit message or a `grep` pattern that mentions a push to main or a merge is allowed.
5. **Ask** when the production ref appears anywhere in the line, quoted or not.
6. **Ask** for any `supabase` CLI call except: `--version` and `--help`; a call carrying `--local` as a real argument; `start`, `stop`, `status`, `init`, `migration new`, `projects list`, `orgs list`; and a call that is provably aimed at staging, meaning `STAGING_REF` is set and either the call names it (`--project-ref <staging>`) or the link file contains exactly the staging ref. A `--local` inside a comment does not count. `projects create` and `orgs create` always ask.
7. **Ask** for `psql`, `pg_dump`, `pg_restore` unless the connection target is a literal `localhost` or `127.0.0.1`, or a literal containing the staging ref. A target held in a variable asks.
8. **Ask** for `curl` or `wget` to a `supabase.co` or `api.supabase.com` host, or to a URL built from a variable whose name contains `SUPABASE`, unless the literal URL contains the staging ref.
9. **Ask** for the management scripts by basename (`create-user.sh`, `delete-test-data.sh`, `check-attribution.sh`), however they are reached; for any Python file under `e2e/` (including after `cd e2e`, or `python -m e2e.…`); and for any `test:*` package script with any runner (`npm run`, `npm run-script`, `yarn`, `pnpm`, `bun run`). Plain `npm test` is allowed. There is no environment-variable escape hatch.
10. Otherwise allow: exit 0 with no output.

**Scope check** (`scripts/check-scope.sh`): the snapshot also records `HEAD` and a hash of `node_modules/.package-lock.json`. For every role, a changed `HEAD` or a change under a protected path is a violation unless the Lead passes `--allow <glob>` (repeatable). Protected: `.claude/**`, `.github/**`, `scripts/hooks/**`, `scripts/gate.sh`, `scripts/check-*.sh`, `scripts/check-*.mjs` (not their tests), `package.json`, `package-lock.json`, `CLAUDE.md`, `.gitignore`, `node_modules/.package-lock.json`. Test paths also include `*.test.js`, `*.test.cjs`, `*.spec.*` and `__tests__/`. Changes under `docs/saas/` are listed as a note for the Lead to confirm, not as a violation. `CHECK_SCOPE_ROOT` may point the script at another repository, for tests.

**Secret scan** (`scripts/check-secrets.sh`): additionally catches, case-insensitively, a service-role key assigned in any common form; a bare JWT of three base64url segments at least 100 characters long; a Postgres URL with an inline password; `sbp_…` tokens; GitHub tokens (`ghp_`, `gho_`, `ghs_`, `github_pat_`); Gradle `storePassword` and `keyPassword` in `=`, quoted and space-separated forms. Prints file and line number only, never the matched text. A failure of the scan itself exits non-zero. Still allows `sb_publishable_…`. `CHECK_SECRETS_ROOT` may point it at another repository, for tests. Test fixtures build secret-shaped strings at run time so the test file itself is clean.

**Gate** (`scripts/gate.sh`): script tests run `scripts/**/*.test.mjs`; a run that finds zero script tests fails.

**Stop hook**: applies on every branch except `main` and `master`, including a detached `HEAD`.

**Session-start hook**: injects at most 40 lines, labelled as a record of state rather than instructions.

**CI**: actions pinned to commit SHAs and the Supabase CLI to a version; the database job fails if the number of applied migrations differs from the number of migration files, and fails if any table in `public` has row level security disabled (catalog query).

## Decisions

| Date | Decision | By |
|---|---|---|
| 2026-11-26 | **Phase 4 leftovers, then Phase 5** ("go ahead and do whatever you have left for 4 and proceed to 5"), after the Lead recommended doing only the first half of Phase 5 now. Recorded as: RF-161 and the audit list's emails on the Phase 4 branch; Phase 5 change password and password reset on staging; email invitations when the owner names a sender; the cleanup only after every crew phone runs the new build (it stops 1.1.7). | Owner |
| 2026-11-25 | **No push to `main` after Phase 3** ("i will take your recommendation"): Phase 3 gets its own branch and pull request, Phase 4 continues from it, and `main` is updated together with the production migration, in the order database, functions, dashboard. | Owner |
| 2026-11-25 | **Phase 4 approved, to start when Phase 3 is done** ("once you are done with phase 3, you can push it to main and continue on phase 4"). The Lead goes from task to task without asking. The push to `main` is not done by the Lead until the owner has answered the risk raised the same day: `main` would receive pull requests 3 to 6 unmerged-so-far in one step, and if Netlify builds from `main` the new dashboard would go live against a production database that has none of the migrations. | Owner |
| 2026-11-25 | **Phase 3 approved, after the Phase 2 gaps** (answer "Both, gaps first" to the Lead's question). Staging only; production still needs the owner's approval of each specific action. The upgrade test on a real phone is done last. | Owner |
| 2026-11-24 | **Keep test code minimal and do not bloat the code base.** From here each brief asks for the smallest set of tests that covers every criterion once, and the smallest implementation that meets it. Existing tests are not removed or weakened. | Owner |
| 2026-11-23 | **Phase 2 approved** ("proceed with phase 2"). Staging only; production migrations, deployments and data changes still need the owner's approval of that specific action. | Owner |
| 2026-11-15 | Workflow tooling goes on its own branch and pull request, separate from the SaaS phases. | Lead |
| 2026-11-15 | The existing e2e suites are treated as production-targeting and are gated behind owner approval until Phase 0 repoints them. | Lead |
| 2026-11-15 | Dependency audit runs in CI as informational, not blocking, until the owner decides how to handle existing advisories. | Lead |
| 2026-11-15 | Security review accepted: the guard hook is a tripwire; the real controls are capability removal, server-side branch protection and a catalog RLS check. RF-007 deferred, RF-009 rejected (reasons in REVIEW_FINDINGS). | Lead |
| 2026-11-15 | Detail of Critical and High findings about the **live product** stays out of the public repository until verified fixed; it is kept in the git-ignored `docs/saas/private/`. Findings about this tooling are published. | Lead |
| 2026-11-15 | The Supabase organization is on the Pro plan, where an extra project is billed. Staging will be created in a separate free organization so it costs nothing. | Lead |
| 2026-11-15 | Staging created as project `drill-staging` in a new free organization, so it adds no cost. Free projects pause after about a week idle; a paused staging project only delays tests and is restored from the dashboard. | Lead |
| 2026-11-15 | RF-050: detail withheld; one owner action is pending and has been deferred. The finding stays open and does not block other work. | Owner, Lead |
| 2026-11-15 | **Phase 1 may begin once Phase 0 is complete**, and the Lead may commit as it sees fit. Production migrations and production data changes still need the owner's explicit approval of that specific action. | Owner |
| 2026-11-15 | **Phase 0 approved.** Finish workflow setup (DEMO-1, validation, review, pull request), then run Phase 0 autonomously. | Owner |
| 2026-11-15 | **Staging project approved**: a separate free-tier Supabase project, only if it costs nothing. All integration and RLS tests run against staging, never production. | Owner |
| 2026-11-15 | **Phase 1 not approved.** No production data changes or production migrations. Stop after Phase 0 passes its acceptance criteria and summarise for review. | Owner |

## Blockers

| Id | Blocker | Attempts | Status |
|---|---|---|---|
| — | None | — | — |

## Needs the owner

- **Phase 1, before production** (nothing below has been done; each is the owner's decision):
  - Approve, or not, applying the two migrations to production and deploying `admin-users` after them. Order: `saas_core`, `drill_tenancy`, then the function. Apply in a quiet window, each file as one transaction; on `deadlock detected`, apply again. Create, ban or re-role no account while it runs. Afterwards run the consistency queries in the description of pull request 5; they must return nothing.
  - First check on production: accounts with no profile and accounts banned today (they end with no active membership); objects in `drilling-photos` shaped `<uuid>/<uuid>/…` (any would make a rollback refuse); that public signup is disabled (every new account becomes an active Driller of the founding organization).
  - **Before any tenancy rollback once Phase 2 is applied (RF-105):** ban every account that is not banned and has no active membership in the founding organization (`select u.id, u.email from auth.users u where not coalesce(u.banned_until > now(), false) and not exists (select 1 from memberships m where m.org_id = founding_org_id() and m.user_id = u.id and m.status = 'active')`); otherwise people removed or deactivated in the dashboard get their access back. Roll back in the order `drill_members`, `saas_members`, `drill_tenancy`, `saas_core`, with `saas-members` undeployed first (RF-109). After any re-application of `drill_tenancy`, apply `drill_members` again (RF-101). Only `saas-members` may create accounts for another organization (RF-106).
  - Rollback: both scripts together; it needs the migration history repaired by hand and the previous `admin-users` redeployed. It has been proved on local databases only. Running it once on staging needs the owner's go-ahead.
  - **Before a second organization exists on production (RF-111):** email changes must require confirmation (needs a mail sender, Phase 5) or be closed to users. Today a user can change their own email unconfirmed, and an invitation goes to whoever holds the address.
  - Rename "Founding organization" (Decision 8). Create no second organization before Phase 2's member management.
  - To run the tenant-isolation suite in CI: two more repository secrets for staging (a database URL and the service-role key), and a `test:tenant-isolation` line in `package.json`.
  - The decisions the Lead took where the criteria were silent (18 to 53) can each be changed before production.
- `.claude/settings.json`: found on 2026-11-25 (14:44) with every line commented out again, which turns the four hooks off (the same edit as on 2026-11-17). Not made by the Lead or an agent as far as known; left as found and not committed. While it stands the Stop gate and the Bash guard do not run: the Lead runs `scripts/gate.sh` by hand.
- **Branch protection on `main`** (require a pull request and passing CI; no force-push; no deletion). `main` is unprotected today. This is the only real control behind "agents never push to or merge into main". It also changes how the owner pushes, so it is the owner's call.
- **The repository is public.** Consider making it private before Phase 1: it will hold the source of a commercial product and a record of its security findings.
- Decisions 1–12 in section 14 of the proposal; Decisions 2, 3, 4 and 8 are needed before Phase 1 can finish.

### P2-6 criteria (written 2026-11-25)

All on staging, with real sign-ins; smallest test code, one check per rule, in the fewest files.

1. The 21 suites of `npm run test:e2e` pass with the Phase 2 clients (the field app and dashboard of this branch). A suite is changed only where a recorded decision changed the behaviour it asserts, and the change is listed.
2. `e2e/saas/members_e2e.py`, `dashboard_orgs_e2e.py` and `tenant_isolation_e2e.py` pass again after the redeploy of `saas-members`.
3. Field app, a person with one membership: nothing new is asked; work entered offline uploads with the organization on the borehole and the photo under `<org>/<user>/`.
4. Field app, a person active in two organizations: they must choose; they then see and upload only that organization's work; a switch is refused while work is unsent, and after a switch nothing of the first organization is on the device.
5. A stand-in for build 1.1.7 (requests shaped as that build sends them: no `org_id`, the old photo path): a person with one membership keeps working unchanged; with two active memberships a new borehole is refused and nothing lands in the wrong organization.
6. RF-118 live: an add for an address held by an unconfirmed account answers 409 and creates nothing.
7. Staging ends as it was found.

### P2-7 criteria (written 2026-11-25)

1. The app is version 1.2.0: `package.json` 1.2.0, Android `versionName` 1.2.0 and `versionCode` 10, and wherever the app shows its own version. Nothing else in those files changes.
2. A debug APK built from this branch with the staging project's address and publishable key installs on the emulator (`Medium_Phone`). No production address or key is in it.
3. `npm run test:apk` and `npm run test:apk-photos` pass on the emulator against staging (the photo captured on the device lands under `<org>/<user>/`).
4. Nothing is published: no store upload, no release signing, no web deploy.

