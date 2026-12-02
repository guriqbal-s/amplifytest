/** @type {import('next').NextConfig} */
const nextConfig = {
  // Docker uses the standalone server. Netlify's runtime builds its own bundle,
  // so standalone is switched off there (NETLIFY=true is set by Netlify builds).
  output: process.env.NETLIFY ? undefined : 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  images: {
    remotePatterns: [{ protocol: 'https', hostname: 'res.cloudinary.com' }],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'geolocation=(self), camera=(self)' },
        ],
      },
    ];
  },
};

export default nextConfig;
