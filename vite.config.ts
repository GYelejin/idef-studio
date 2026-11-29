import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Serve Pyodide intact because its loader resolves companion files by name.
const pyodideFiles = {
  'pyodide.mjs': 'text/javascript',
  'pyodide.asm.js': 'text/javascript',
  'pyodide.asm.wasm': 'application/wasm',
  'pyodide-lock.json': 'application/json',
  'python_stdlib.zip': 'application/zip',
} as const;

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'local-pyodide-assets',
      configureServer(server) {
        server.middlewares.use('/pyodide', (req, res, next) => {
          const file = req.url?.split('?')[0].slice(1);
          if (!file || !Object.hasOwn(pyodideFiles, file)) return next();
          res.setHeader('Content-Type', pyodideFiles[file as keyof typeof pyodideFiles]);
          res.end(readFileSync(new URL(`./node_modules/pyodide/${file}`, import.meta.url)));
        });
      },
      generateBundle() {
        for (const file of Object.keys(pyodideFiles)) {
          this.emitFile({
            type: 'asset',
            fileName: `pyodide/${file}`,
            source: readFileSync(new URL(`./node_modules/pyodide/${file}`, import.meta.url)),
          });
        }
      },
    },
  ],
  server: {
    port: 3000,
    host: '0.0.0.0',
    fs: {
      allow: ['.'],
    },
  },
  build: {
    outDir: 'dist',
  },
});
