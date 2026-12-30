import {defineConfig, loadEnv} from 'vite';
import react from '@vitejs/plugin-react';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd());

  return {
    base: './',
    define: {
      'process.env.VITE_SUPABASE_URL': JSON.stringify(
        env.VITE_SUPABASE_URL ?? '',
      ),
      'process.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(
        env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '',
      ),
      'process.env.VITE_WEB_PUSH_PUBLIC_KEY': JSON.stringify(
        env.VITE_WEB_PUSH_PUBLIC_KEY ?? '',
      ),
      'process.env.VITE_BACKEND': JSON.stringify(env.VITE_BACKEND ?? ''),
      'process.env.VITE_API_URL': JSON.stringify(env.VITE_API_URL ?? ''),
    },
    server: {
      // `npm run web` talks to a local `npm run server` for the SQLite backend.
      proxy: {
        '/api': process.env.SHITWISE_DEV_API ?? 'http://localhost:8787',
      },
    },
    plugins: [
      react(),
      {
        name: 'shitwise-web-date-picker-shim',
        enforce: 'pre',
        resolveId(source) {
          if (source === 'react-native-date-picker') {
            return process.cwd() + '/src/components/DateTimeInputShim.tsx';
          }
          return null;
        },
      },
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.svg',
          'icon-192.png',
          'icon-512.png',
          'maskable-icon-512.png',
          'apple-touch-icon.png',
        ],
        manifest: {
          name: 'Shitwise',
          short_name: 'Shitwise',
          description:
            'Book bathroom shittapointments with your friends on holiday.',
          start_url: './',
          scope: './',
          display: 'standalone',
          background_color: '#f4edf7',
          theme_color: '#f4edf7',
          icons: [
            {src: 'icon-192.png', sizes: '192x192', type: 'image/png'},
            {src: 'icon-512.png', sizes: '512x512', type: 'image/png'},
            {
              src: 'maskable-icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          importScripts: ['push-notifications.js'],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          navigateFallback: 'index.html',
          cleanupOutdatedCaches: true,
        },
        devOptions: {enabled: true},
      }),
    ],
    resolve: {
      alias: [
        {find: /^react-native$/, replacement: 'react-native-web'},
        {find: /^react-native\/(.+)$/, replacement: 'react-native-web/$1'},
      ],
    },
  };
});
