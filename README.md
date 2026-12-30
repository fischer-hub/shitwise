<p align="center">
  <img src="https://github.com/fischer-hub/Shitwise/blob/main/res/img/status_bar_title.png?raw=true" />
</p>

# About Shitwise
Welcome to the official Shitwise github repository!

Shitwise solves the incredibly common problem of toilet time slot shortages when sharing a bathroom, e.g. when on vacation with your friends!
Create a group(shit) and reserve time slots for your shared bathroom in advance. This way your friends and you can manage your Shittapointments and don't have to fight for restroom-time (many friendships have suffered from this problem before I swear)!

Additionally, Shitwise lets you rate and share your toilet experience with your group(shit) and automatically calculates stats and metrics regarding your shit behaviour. Prepare for shit-achievements (shachievements) and shit-score boards!

Brace yourself, let the shitting begin! :shit:

# Getting Started

>**Note**: Make sure you have completed the [React Native - Environment Setup](https://reactnative.dev/docs/environment-setup) instructions till "Creating a new application" step, before proceeding.

## Step 1: Start the Metro Server

First, you will need to start **Metro**, the JavaScript _bundler_ that ships _with_ React Native.

To start Metro, run the following command from the _root_ of your React Native project:

```bash
# using npm
npm start

# OR using Yarn
yarn start
```

## Step 2: Start your Application

Let Metro Bundler run in its _own_ terminal. Open a _new_ terminal from the _root_ of your React Native project. Run the following command to start your _Android_ or _iOS_ app:

### For Android

```bash
# using npm
npm run android

# OR using Yarn
yarn android
```

### For iOS

```bash
# using npm
npm run ios

# OR using Yarn
yarn ios
```

If everything is set up _correctly_, you should see your new app running in your _Android Emulator_ or _iOS Simulator_ shortly provided you have set up your emulator/simulator correctly.

This is one way to run your app — you can also run it directly from within Android Studio and Xcode respectively.

## Step 3: Modifying your App

Now that you have successfully run the app, let's modify it.

1. Open `App.tsx` in your text editor of choice and edit some lines.
2. For **Android**: Press the <kbd>R</kbd> key twice or select **"Reload"** from the **Developer Menu** (<kbd>Ctrl</kbd> + <kbd>M</kbd> (on Window and Linux) or <kbd>Cmd ⌘</kbd> + <kbd>M</kbd> (on macOS)) to see your changes!

   For **iOS**: Hit <kbd>Cmd ⌘</kbd> + <kbd>R</kbd> in your iOS Simulator to reload the app and see your changes!

## Congratulations! :tada:

You've successfully run and modified your React Native App. :partying_face:

### Now what?

- If you want to add this new React Native code to an existing application, check out the [Integration guide](https://reactnative.dev/docs/integration-with-existing-apps).
- If you're curious to learn more about React Native, check out the [Introduction to React Native](https://reactnative.dev/docs/getting-started).

# Troubleshooting

If you can't get this to work, see the [Troubleshooting](https://reactnative.dev/docs/troubleshooting) page.

# Learn More

To learn more about React Native, take a look at the following resources:

- [React Native Website](https://reactnative.dev) - learn more about React Native.
- [Getting Started](https://reactnative.dev/docs/environment-setup) - an **overview** of React Native and how setup your environment.
- [Learn the Basics](https://reactnative.dev/docs/getting-started) - a **guided tour** of the React Native **basics**.
- [Blog](https://reactnative.dev/blog) - read the latest official React Native **Blog** posts.
- [`@facebook/react-native`](https://github.com/facebook/react-native) - the Open Source; GitHub **repository** for React Native.

# Progressive Web App (PWA)

Shitwise is also available as a Progressive Web App. It can be built and served as a PWA that can be installed from the browser to the home screen of your device. It follows the system light/dark setting.

## Development

```bash
# start the Vite dev server (with PWA plugin / service worker enabled in dev)
npm run web

# build the production PWA into dist/
npm run build:web

# preview the production build locally
npm run preview:web
```

## Installability

The app is installable as a PWA once built and served over HTTPS. The following pieces are in place:

- index.html contains the PWA meta tags. The production build injects the manifest link and service worker registration.
- vite.config.ts configures vite-plugin-pwa with a web app manifest (name, short_name, description, start_url, display: standalone, background_color, theme_color, icons including a maskable icon) and generates a service worker via Workbox.
- public/ contains the icons (favicon.svg, icon-192.png, icon-512.png, maskable-icon-512.png, apple-touch-icon.png).

## Installing on your device

- **Android (Chrome):** open the deployed app URL, tap "Add to Home screen" / the install icon in the browser menu, confirm. The app opens standalone (no browser chrome).
- **iOS (Safari):** open the deployed app URL in Safari, tap the Share button, then "Add to Home screen". The app opens standalone.

The service worker enables offline caching of the app shell (via Workbox precache).

## Supabase setup

1. Open a Supabase project with the Data API enabled. Run the [trip migration](supabase/migrations/20261209010000_create_trip_booking.sql) in the SQL Editor. Enable **Allow anonymous sign-ins** in Authentication settings. The trip tables use row-level security so only members can read their trip and bookings. The earlier `shittapointments` migration is for the native prototype.
2. Copy `.env.example` to `.env.local`. Set `VITE_SUPABASE_URL` to the project URL and `VITE_SUPABASE_PUBLISHABLE_KEY` to its publishable key or legacy `anon` key. Vite embeds both values in the browser bundle, so use the public client key.
3. On a fresh checkout, install dependencies with `npm ci --legacy-peer-deps`. Run `npm run web` and open the localhost URL Vite prints.

Apply the [ratings migration](supabase/migrations/20261209020000_create_ratings.sql) after the trip migration and before deploying a build that includes ratings.

Before deploying a build that requires an organizer password, apply the [trip creation password migration](supabase/migrations/20261209030000_require_trip_creation_password.sql) and set a private password of at least 12 characters in the Supabase SQL Editor:

```sql
select trip_private.set_trip_creation_password('replace-with-a-private-passphrase');
```

Share the password with organizers. Invite links continue to work for guests without the password. Use the same SQL function to rotate it. Keep the password out of the repository, `VITE_` environment variables, and GitHub Pages settings.


## Test a trip on localhost

1. Create a trip for tomorrow with two bathroom names on separate lines, such as Upstairs and Downstairs.
2. Choose **Invite friends** and copy the link. Open it in a private window or another browser profile and join under a different name. The browser stores each guest session. Clearing its site data discards that identity.
3. Open Upstairs in both windows before either person books. Book the same future slot in both. The first booking succeeds, and the second shows a conflict. Switch to Downstairs and book the same time there. Reload both windows to verify that both bookings persisted.
4. Cancel a booking as its owner and verify that the other guest can now book the slot.

The [database regression test](supabase/tests/trip_booking.sql) uses two authenticated users to check collision handling and cancellation. It also checks that a third user cannot read booking details. Run it against a local Supabase test database with `psql -v ON_ERROR_STOP=1 -f supabase/tests/trip_booking.sql`. It rolls back the test data.

## GitHub Pages

Pushes to `pwa` build and deploy through the [Pages workflow](.github/workflows/pages.yml). The repository's Pages source is GitHub Actions. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` as repository Actions variables before deploying. The workflow tests the app and publishes `dist/`. The asset URLs, manifest, and service worker are relative to the repository path.

On iPhone, the site shows Home Screen instructions on the first visit in a browser tab. Guests opening an invite can continue directly to the join form.

## Web Push reminders

The installed app offers **Reminders** the first time a guest opens an active or upcoming trip on a device that hasn’t been offered reminders yet. Guests can choose either reminder, tap **Enable reminders**, and approve the device permission. Choosing **Not now** leaves the settings available under **Reminders**. Shittapointment reminders are due five minutes before the booking. Evening reminders are due at 8 pm in the trip’s time zone when the next day is part of the trip, the guest has no booking between 6 am and noon, and at least one bathroom has a free slot in that window. On iPhone, open Shitwise from the Home Screen to enable reminders.

### Configure a Supabase environment

1. Apply the [reminders migration](supabase/migrations/20261209040000_create_push_reminders.sql). Generate a VAPID key pair with `npx web-push generate-vapid-keys` and a separate cron secret with `openssl rand -hex 32`.
2. Set `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, `WEB_PUSH_CONTACT` (a `mailto:` contact), and `PUSH_CRON_SECRET` as Edge Function secrets. In a linked Supabase project, deploy the sender with `supabase functions deploy send-trip-reminders --no-verify-jwt`. The sender authenticates requests using the cron secret.
3. Enable Supabase Cron and `pg_net`. Create Vault secrets named `push_project_url` and `push_cron_secret` with the project URL and the same cron secret. Schedule the sender in the SQL Editor.

```sql
select cron.schedule('send-trip-reminders', '* * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'push_project_url')
      || '/functions/v1/send-trip-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-push-cron-secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')
    ),
    body := '{}'::jsonb
  );
$$);
```

4. Put the **public** VAPID key in `VITE_WEB_PUSH_PUBLIC_KEY` in `.env.local` for local builds and in the GitHub Actions variable of the same name when deploying Pages. Keep the private key and cron secret in Supabase secrets. Use separate VAPID keys for separate environments and keep each environment’s pair stable so subscriptions keep working.

### Check delivery locally

Run [the reminder regression test](supabase/tests/push_reminders.sql) against a local Supabase test database after applying the migrations. It checks reminder timing, cancellation, duplicate prevention, opt-outs, full bathrooms, and access controls.

For a device smoke test, point a local build at a test Supabase backend with the sender configured. Run `npm run build:web` and `npm run preview:web`. Open the preview in a Web Push browser, enable reminders, and book the next quarter-hour slot with at least five minutes to go. Close the app and check that the notification arrives and opens the right trip and date. To exercise the evening path, use a test trip whose local clock will reach 8 pm soon, includes tomorrow, and has an open morning slot. Test iPhone delivery from an installed Home Screen web app served over HTTPS.

# Split bills

Every trip has a **Bills** tab for splitting shared costs (toilet paper, air freshener, plunger rental…) Splitwise-style between the trip's guests.

| Mode | You enter per person | Example (30 € bill) |
| --- | --- | --- |
| `=` equally | nothing | 15 / 15 |
| `1.23` exact amounts | the amount (must add up to the total) | 10 / 20 |
| `%` percentages | a percentage (must add up to 100%) | 25% / 75% → 7.50 / 22.50 |
| shares | a number of shares | 1 / 2 → 10 / 20 |
| `+/-` adjustment | an extra amount on top of an equal split | +6 / 0 → 18 / 12 |

Amounts are calculated in cents and leftover cents are distributed, so a split always adds up to the exact total (`src/bills/split.ts`). The tab shows everyone's balance, a simplified **Settle up** list (who pays whom) with **Record payment**, and a history where bills can be edited and bills and payments deleted. A bill can carry a receipt (photo or PDF, up to 10 MB; photos are shrunk in the browser before upload).

# Storage backends (web app)

The web app runs on **one** of two backends, chosen at build time with `VITE_BACKEND`:

| `VITE_BACKEND` | Data lives in | Needs |
| --- | --- | --- |
| `supabase` | your Supabase project | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, the migrations in `supabase/migrations` |
| `sqlite` | a SQLite file managed by the Shitwise server (`server/`) | Node ≥ 22.18 |
| *(unset)* | Supabase if it is configured, otherwise the SQLite server | |

Both backends implement the same features (trips, invites, timetable, ratings, reminders, bills) with the same rules. They are independent; there is no syncing between them. A missing Supabase configuration never breaks the app: it falls back to the SQLite server.

## Running with SQLite

```bash
cp .env.example .env            # set VITE_BACKEND=sqlite
npm ci --legacy-peer-deps

# development: `nix run .` starts the server (:8787) and Vite (:5173, proxies /api)
# and prints a trip creation password unless SHITWISE_TRIP_CREATION_PASSWORD is set.
nix run .

# or without Nix, in two terminals
SHITWISE_TRIP_CREATION_PASSWORD='a-long-private-passphrase' npm run server
npm run web

# production: one process serves the API and the built PWA
npm run build:web
SHITWISE_TRIP_CREATION_PASSWORD='…' PORT=8787 npm run server
```

The server creates and manages the database itself (`SHITWISE_DB`, default `data/shitwise.db`, WAL mode); back it up by copying the file while the server is stopped, or with `sqlite3 data/shitwise.db ".backup backup.db"`, together with the `receipts/` folder next to it. Server settings:

| Variable | Purpose |
| --- | --- |
| `PORT`, `HOST` | listen address (default `0.0.0.0:8787`) |
| `SHITWISE_DB` | database file |
| `SHITWISE_STATIC_DIR` | built web app to serve (default `dist`) |
| `SHITWISE_RECEIPTS_DIR` | receipt photos/PDFs (default `receipts/` next to the database) |
| `SHITWISE_TRIP_CREATION_PASSWORD` | organizer password; trip creation is disabled without it |
| `SHITWISE_CORS_ORIGIN` | only if the web app is served from a different origin (then also set `VITE_API_URL`) |
| `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, `WEB_PUSH_CONTACT` | enable reminders; the server sends them every minute, no cron needed. The public key also goes into `VITE_WEB_PUSH_PUBLIC_KEY` |

`npm run server` also reads `.env`, so server settings can live there.

Guests get an anonymous session token from the server (stored in the browser), just like Supabase anonymous sign-ins. Serve the app over HTTPS (e.g. behind Caddy or nginx) for installability and push.

Tests: `npm run test:server` (API rules, bills, reminders) and `npm test` (app).

## Deploying

### NixOS

The flake exports `nixosModules.default` (`services.shitwise`) and `packages.<system>.shitwise` (the PWA built for the SQLite backend plus the server):

```nix
# flake.nix of your system
inputs.shitwise.url = "github:fischer-hub/shitwise/split-bills";

nixosConfigurations.myhost = nixpkgs.lib.nixosSystem {
  modules = [
    inputs.shitwise.nixosModules.default
    ({ config, ... }: {
      services.shitwise = {
        enable = true;                       # listens on 127.0.0.1:8787
        environmentFile = config.sops.secrets."shitwise.env".path;
        # optional reminders (private key goes into the environment file):
        # webPush.publicKey = "B...";
        # webPush.contact = "mailto:admin@example.com";
      };

      # secrets/shitwise.env (sops-encrypted):
      #   SHITWISE_TRIP_CREATION_PASSWORD=a-long-private-passphrase
      #   WEB_PUSH_PRIVATE_KEY=...
      sops.secrets."shitwise.env" = {
        sopsFile = ./secrets/shitwise.env;
        format = "dotenv";
      };

      services.caddy = {
        enable = true;
        virtualHosts."shitwise.example.com".extraConfig = "reverse_proxy 127.0.0.1:8787";
      };
      networking.firewall.allowedTCPPorts = [ 80 443 ];
    })
  ];
};
```

The service runs as a hardened `DynamicUser` and keeps its database and receipts in `/var/lib/shitwise/` (back up the whole directory; for a consistent database copy while it runs, `sqlite3 /var/lib/shitwise/shitwise.db ".backup /root/shitwise.db"`). Other options: `host`, `port`, `openFirewall`, `corsOrigin`, `extraEnvironment`. Build the package alone with `nix build .#shitwise`.

### Other Linux distributions

[`deploy/shitwise.service`](deploy/shitwise.service) is a hardened systemd unit for a checkout in `/opt/shitwise`; the install steps and the `/etc/shitwise/shitwise.env` format are at the top of the file. It needs Node ≥ 22.18 at `/usr/bin/node`.

## Running with Supabase

Follow **Supabase setup** above and additionally apply the [bills migration](supabase/migrations/20261230010000_create_trip_bills.sql), which adds the per-trip bill tables with member-only access and a private `receipts` Storage bucket readable by trip members only.

## Secrets with SOPS

Keep the server secrets encrypted in the repository with [SOPS](https://github.com/getsops/sops) and age:

```bash
age-keygen -o ~/.config/sops/age/keys.txt         # once per machine; put the public key in .sops.yaml
sops secrets/server.env                            # edit; stored encrypted
sops exec-env secrets/server.env 'npm run server'  # run with the decrypted values
```

On NixOS, `sops-nix` can decrypt the same file into the service's environment. Only real secrets belong there (`SHITWISE_TRIP_CREATION_PASSWORD`, `WEB_PUSH_PRIVATE_KEY`, the Supabase service-role key and `PUSH_CRON_SECRET`): `VITE_*` values are compiled into the public bundle and are not secret.

# React Native app

The native prototype (`App.tsx`) stores bookings and bills through `src/storage`, configured in `src/storage/config.ts`: `auto` (default) uses Supabase when it is configured and an on-device SQLite database (`react-native-sqlite-storage`) otherwise. For iOS run `cd ios && pod install` after installing.
