# BoreRecord Field

Field data-capture for water well drilling crews. Pipe-by-pipe logging, downtime
and event tracking, lithology analytics and PDF/Excel reporting, built to work
with no connectivity and sync when signal returns.

Two front-ends share one codebase:

- **Field app** (`index.html`) — the phone at the rig. Offline-first; ships to
  Android via Capacitor.
- **Administrator dashboard** (`admin.html`) — a laptop view of every borehole
  reported from the field.

## Stack

React 19 · TypeScript · Vite · Tailwind 4 · Recharts · jsPDF · SheetJS ·
Capacitor 8 · Supabase (Postgres, Auth, Storage)

## Run locally

```bash
npm install
cp .env.example .env.local     # fill in your Supabase URL and publishable key
npm run dev                    # field app  http://localhost:3000
                               # dashboard  http://localhost:3000/admin.html
```

## How syncing works

Writes never touch the network on the UI path. Saving a record writes it to
`localStorage` and appends an operation to an **outbox**; a worker drains that
queue when connectivity allows. This matters at a rig: a driller must never wait
on, or be blocked by, a radio.

- **Record ids are UUIDs.** The server upserts on primary key, so a
  device-local counter would let two rigs collide and silently overwrite each
  other. Use `createRecordId()` — the outbox refuses to queue anything else.
- **Parents are queued before children.** The queue drains oldest-first, so a
  pipe record sent before its borehole is rejected by the foreign key.
- **Each item retries on its own schedule.** A 300 KB photo failing on a weak
  link must not hold up the 2 KB pipe records behind it.
- **Nothing is discarded.** An operation that exhausts its retries is *parked*
  with its payload intact, not dropped.
- **Deletes are soft.** This is an audit log; rows are marked, never removed.
- **Drains trigger** on enqueue (debounced), network-regained, app-resume, and
  the manual sync button.

Nothing syncs while the app is closed — Capacitor has no background sync without
extra plugins. A phone in a pocket catches up when it is next opened.

## Security model

RLS is enabled on every table and is load-bearing, not defensive: the
publishable key ships inside the APK, so the policies are the only thing between
that key and the data.

- Crews read and write **only their own rows**. Driller, Data Logger and
  Supervisor are all crew roles; they differ only in the label on the account.
- Administrators read **everything** and can write **nothing** — this log backs
  client billing, so entries must come from the rig.
- Roles are assigned out of band. Signup cannot set one, and `profiles.role` is
  not self-editable (the table UPDATE grant is revoked; only `name` and
  `badge_number` are re-granted).
- Photos live under `<uid>/` in a private bucket; the folder prefix is the
  authorisation check.
- Account management runs in the `admin-users` Edge Function. Creating accounts
  needs the service-role key, which would give anyone who opened DevTools
  unrestricted access if it shipped in the bundle, so it stays server-side and
  the function re-checks the caller's role on every request.

Verify it at any time:

```bash
npm run test:rls
```

## Photos

Compressed to 1600px on capture, written to the filesystem (never
`localStorage`, whose ~5 MB quota one raw photo would exhaust), and uploaded as
their own queued operation. A 320px thumbnail is generated at the same time and
uploads first.

The database stores only the filename; the bytes live in Supabase Storage. A
2.4 MB source becomes roughly 570 KB plus a 15 KB thumbnail. The dashboard lists
thumbnails and fetches the full image only when one is opened, which is what
keeps egress inside the free tier.

## Android

```bash
npm run build
npx cap sync android          # required after adding any Capacitor plugin
cd android && ./gradlew assembleProdDebug
```

Debug and release are signed with different keys, so a device holding one must
**uninstall before installing the other** — `adb install -r` fails with
`INSTALL_FAILED_UPDATE_INCOMPATIBLE`.

Release builds need `android/keystore.properties` (git-ignored):

```properties
storeFile=<path/to/your.jks>
storePassword=<...>
keyAlias=<...>
keyPassword=<...>
```

Then `./gradlew assembleProdRelease` (APK) or `bundleProdRelease` (AAB for Play).
Plain `assembleDebug`/`assembleRelease` always fails now: it builds both
flavours, and Gradle refuses whichever one the synced web assets were not built
for. Use the `Prod` tasks, or `scripts/build-test-apk.sh` for the test app.

The test app ("BoreRecord Test", `com.jaguarsllc.drillpro.staging`) installs
beside the production app and is built against staging only:

```bash
VITE_SUPABASE_URL=https://<staging-ref>.supabase.co \
VITE_SUPABASE_PUBLISHABLE_KEY=<staging key> scripts/build-test-apk.sh
```

Bump `versionCode` in `android/app/build.gradle` for every update or installs
are rejected as downgrades.

## Tests

```bash
npm run lint            # tsc --noEmit
npm test                # unit tests
npm run test:e2e        # rls, new-crew, offline sync, photos, dashboard
npm run test:unsupported # old-browser message on the built output
npm run test:apk        # offline capture -> sync on a connected device
npm run test:apk-photos # photo pipeline on a connected device
```

The e2e suites never use `.env.local`. They read their target from
`DRILL_E2E_SUPABASE_URL`, `DRILL_E2E_PUBLISHABLE_KEY` and `DRILL_E2E_PASSWORD`,
taken from the environment or from a git-ignored `.env.e2e` at the repository
root, and they refuse to run against the production project (`PROD_REF` in
`scripts/hooks/guard.conf`). Point them at a staging project that has the test
accounts. Suites that drive the web app start their own app server against that
same project.

The device suites (`test:apk*`) need an emulator or device, `adb` on PATH, and
a build made for the tested project. An APK has its project compiled in, so the
suite cannot choose it: build it with `VITE_SUPABASE_URL` and
`VITE_SUPABASE_PUBLISHABLE_KEY` set to the tested project, install it, and set
`DRILL_E2E_APK_TARGET_REF` to the project ref that build was made for. The
device suites refuse to run when it is not set or does not match the project
in `DRILL_E2E_SUPABASE_URL`:

```bash
DRILL_E2E_APK_TARGET_REF=<staging project ref> npm run test:apk
```

## Before real use

- [ ] **Provision real accounts.** Signup is disabled on purpose. Add people
      from the dashboard: **Crew → Add crew member**. Roles are set server-side,
      never at signup, because an account choosing its own could read every
      crew's data.

      The first administrator has to come from the command line, since there is
      nobody to sign in as yet:

      ```bash
      SUPABASE_PROJECT_REF=<live project ref> scripts/create-user.sh --production boss@company.com 'strong-password' Administrator "David Mutua" ADM-001
      ```

      The management scripts (`create-user.sh`, `delete-test-data.sh`,
      `check-attribution.sh`) have no default project: `SUPABASE_PROJECT_REF`
      is required, and they refuse the live project unless `--production` is
      the first argument.

- [ ] **Delete the test accounts and their data**, once you no longer need the
      e2e suites:

      ```bash
      SUPABASE_PROJECT_REF=<live project ref> scripts/delete-test-data.sh --production          # dry run, shows the counts
      SUPABASE_PROJECT_REF=<live project ref> scripts/delete-test-data.sh --production --yes    # actually delete
      ```

      These are written for the live project, so `--production` comes first;
      on a staging project leave it out. It only ever deletes accounts whose
      email ends in `@example.com`.

      Order matters and the script handles it: `created_by` references
      `auth.users` with NO ACTION, so deleting a driller who still has drilling
      records fails outright. That constraint is deliberate — you should not be
      able to delete a driller and orphan the record of who drilled.
- [ ] **Back up `android/app/drillpro-release.jks`.** Lose it and you cannot
      ship updates to anyone who installed the release build.
- [ ] **Check backup retention** on your Supabase plan. This log backs client
      billing; free-tier retention may not be what you want.
- [ ] Free projects **pause after ~1 week of inactivity**, after which sync
      fails until the project is restored from the dashboard.
      `.github/workflows/keep-supabase-awake.yml` pings it every three days —
      add `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` as repo secrets to
      enable it. It doubles as a health check: a red run means sync is already
      broken. Note GitHub disables scheduled workflows after 60 days of repo
      inactivity, and that this works around a limit meant to reclaim idle
      resources — a paid plan is the honest fix if the project matters
      commercially.

## Managing the crew

**Crew** in the dashboard lists every account with its role, badge, how many
records it has authored, and when it last signed in.

Removing someone depends on whether they have logged work:

- **No records** — the account is deleted outright.
- **Has records** — the account is *disabled*, not deleted. Their pipe records
  carry `created_by`, so erasing the account would destroy the record of who
  drilled. They can no longer sign in; their name still resolves in reports.
  Reversible with **Restore**.

## Supported browsers

The bundle is built for Safari 14+ syntax and Tailwind 4 styling, and the app
itself needs `crypto.randomUUID` and `structuredClone`. In practice that means
**iPadOS/iOS 15.4 or newer, Chrome 111 or newer** (including Android System
WebView), and current Firefox. Tell people iOS 16; the 15.x devices that pass
the check are the ones that cannot go any higher.

Anything older gets a plain "software is too old" page instead of a blank one,
from the small inline script at the top of `index.html` and `admin.html`. It is
deliberately ES5 and self-contained, because on a browser like iOS 12 Safari
the bundle fails to parse and that script is the only code that runs. Keep the
two copies identical; `src/utils/supportGate.test.ts` checks that.

## Known gaps

- A saved photo is not viewable in the field app after the event is closed; the
  dashboard is where photos are reviewed.
- `admin.html` (~15 KB) is bundled into the APK. Harmless and RLS-protected,
  but it does not need to be there.
- **Supervisor is a review role, not a crew lead.** Since migration
  `20260928000000` a Supervisor reads every crew's records and may correct the
  End Pipe fields of any pipe record, as an Administrator can. There is still
  no crew/rig assignment, so that access cannot be limited to one crew.
- There is no way to change your own password in the app; use Supabase →
  Authentication.
