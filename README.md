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

Shitwise is also available as a Progressive Web App. It can be built and served as a PWA that can be installed from the browser to the home screen of your device.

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
