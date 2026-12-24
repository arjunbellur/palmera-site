const createNextIntlPlugin = require('next-intl/plugin')
const withNextIntl = createNextIntlPlugin('./i18n.ts')

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Pin the workspace root. A stray package-lock.json higher up (e.g. in the
  // home directory) otherwise makes Turbopack treat that directory as the
  // project root: it then watches and indexes everything under it, the dev
  // server pegs the CPU, and client components fail with "Could not find the
  // module … in the React Client Manifest".
  turbopack: { root: __dirname },
  // The old logo files are gone; anything still pointing at them gets the official one.
  async redirects() {
    return [
      { source: '/favicon.ico', destination: '/images/brand/palmera-palm-32.png', permanent: false },
      { source: '/images/favicon.png', destination: '/images/brand/palmera-palm-32.png', permanent: false },
      { source: '/images/:old(PALMERA_cracked.*\\.png)', destination: '/images/brand/palmera-palm-512.png', permanent: false },
    ]
  },
}

module.exports = withNextIntl(nextConfig)
