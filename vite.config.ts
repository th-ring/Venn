import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    base: process.env.VITE_BASE_PATH ?? '/Venn/',
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    worker: {
      format: 'es',
    },
    server: {
      proxy: {
        '/api/google-isochrone': {
          target: 'https://isochrones.googleapis.com',
          changeOrigin: true,
          rewrite: (p) => p.replace(/^\/api\/google-isochrone/, '/v1/isochrones:generate'),
          secure: true,
        },
      },
    },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 40,
              },
              {
                name: 'vendor-leaflet',
                test: /[\\/]node_modules[\\/]leaflet[\\/]/,
                priority: 35,
              },
              {
                name: 'vendor-googlemaps',
                test: /[\\/]node_modules[\\/](@googlemaps[\\/]js-api-loader|leaflet\.gridlayer\.googlemutant)[\\/]/,
                priority: 30,
              },
              {
                name: 'vendor-turf',
                test: /[\\/]node_modules[\\/]@turf[\\/]/,
                priority: 20,
              },
              {
                name: 'vendor-icons',
                test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
                priority: 10,
              },
            ],
          },
        },
      },
    },
  };
});
