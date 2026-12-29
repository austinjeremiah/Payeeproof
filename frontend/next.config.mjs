/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  devIndicators: false,
  webpack(config, { isServer }) {
    // msw/browser has no server build. It is only ever imported in the browser.
    if (isServer) config.resolve.alias['msw/browser'] = false;
    // Optional adapter of smart-account-kit for non-passkey wallets, which this app does not offer.
    config.resolve.alias['@creit-tech/stellar-wallets-kit'] = false;
    config.resolve.alias['@creit-tech/stellar-wallets-kit/modules/utils'] = false;
    return config;
  },
};
