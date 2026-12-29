// Retain the existing image policy for the rest of the storefront.
module.exports = {
  images: { loader: 'custom', deviceSizes: [480, 800], imageSizes: [256] },
  async headers() {
    return process.env.COMMERCE_ENV === 'preview' ? [{
      source: '/:path*',
      headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }],
    }] : [];
  },
};
