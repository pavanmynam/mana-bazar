/* global process */
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Each build gets an id; /version.json tells installed apps a new version is out.
const BUILD_ID = process.env.VERCEL_GIT_COMMIT_SHA || String(Date.now())

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'mb-version',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: BUILD_ID }) })
      },
    },
  ],
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
})
