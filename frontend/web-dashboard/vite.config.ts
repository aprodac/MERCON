import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import https from 'https'
import dns from 'dns'

const devAgent = new https.Agent({
  lookup: (h, o, cb) => {
    if (typeof o === 'function') {
      cb = o;
      o = {};
    }
    if (h === 'dev.mercon.tech') {
      if (o && o.all) return cb(null, [{ address: '82.29.167.128', family: 4 }]);
      return cb(null, '82.29.167.128', 4);
    }
    return dns.lookup(h, o, cb);
  },
});

/**
 * Many pages use Mercon's orange as a fixed class (`text-[#FA634E]`). In the built CSS that orange becomes
 * `var(--company-accent, <the same orange>)`: Mercon never sets the variable, so nothing changes there;
 * another company's pages take its own colour (hooks/useBranding sets it).
 */
function companyAccent(): Plugin {
  const swap = (css: string, hex: string, name: string) => css.replace(
    // Not after a backslash: that is the class name itself (`.text-\\[\\#FA634E\\]`)
    new RegExp(`(?<!\\\\)#${hex}([0-9a-f]{2})?(?![0-9a-f])`, 'gi'),
    (all, alpha?: string) => {
      const color = `var(--${name}, ${all.slice(0, 7)})`;
      return alpha ? `color-mix(in srgb, ${color} ${+((parseInt(alpha, 16) / 255) * 100).toFixed(1)}%, transparent)` : color;
    },
  );
  return {
    name: 'company-accent',
    transform(code, id) {
      if (!/\.css(\?|$)/.test(id) || !/#(fa634e|e8450f|e0523d|e5533f|df4834|d24a2c)/i.test(code)) return;
      let css = code;
      for (const hex of ['fa634e', 'e8450f']) css = swap(css, hex, 'company-accent');
      for (const hex of ['e0523d', 'e5533f', 'df4834', 'd24a2c']) css = swap(css, hex, 'company-accent-dark');
      return { code: css, map: null };
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname, '');
  const proxyTarget = env.VITE_BACKEND_URL || (env.VITE_API_URL && env.VITE_API_URL.startsWith('http') ? env.VITE_API_URL.replace(/\/api\/?$/, '') : 'https://dev.mercon.tech');
  const isDevTarget = proxyTarget.includes('dev.mercon.tech');

  return {
    plugins: [
      react(),
      tailwindcss(),
      companyAccent(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
        '@mercon/shared-types': path.resolve(__dirname, '../../packages/shared-types/src'),
        'leaflet-geosearch/assets/css/leaflet.css': path.resolve(__dirname, '../../node_modules/leaflet/dist/leaflet.css'),
      },
    },
    server: {
      port: 5174,
      // Proxy /api -> dev.mercon.tech server by default, or VITE_BACKEND_URL/VITE_API_URL if specified
      proxy: {
        '/api': {
          target: proxyTarget,
          changeOrigin: true,
          secure: false,
          agent: isDevTarget ? devAgent : undefined,
          headers: isDevTarget ? { host: 'dev.mercon.tech' } : undefined,
        },
        '/uploads': {
          target: proxyTarget,
          changeOrigin: true,
          secure: false,
          agent: isDevTarget ? devAgent : undefined,
          headers: isDevTarget ? { host: 'dev.mercon.tech' } : undefined,
        },
        '/socket.io': {
          target: proxyTarget,
          changeOrigin: true,
          secure: false,
          ws: true,
          agent: isDevTarget ? devAgent : undefined,
          headers: isDevTarget ? { host: 'dev.mercon.tech' } : undefined,
        },
      },
    },
    // Pre-bundle all heavy deps up front so Vite's optimizer doesn't cause
    // repeated full-page reloads during the first cold start session.
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react-router-dom',
        '@tanstack/react-query',
        'axios',
        'lucide-react',
        'clsx',
        'tailwind-merge',
        'class-variance-authority',
        'sonner',
        'date-fns',
        'date-fns-tz',
        'framer-motion',
        'recharts',
        'leaflet',
        'react-leaflet',
        'exceljs',
        'cmdk',
        'react-day-picker',
        '@radix-ui/react-dialog',
        '@radix-ui/react-select',
        '@radix-ui/react-slot',
        '@radix-ui/react-checkbox',
        '@radix-ui/react-dropdown-menu',
        '@radix-ui/react-popover',
        '@radix-ui/react-tabs',
        '@base-ui/react/tooltip',
      ],
    },
  };
});

