const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const config = process.env.XAVUO_PRIVATE_MAINNET === '1' ? {
  cacheVersion: 'xavuo-private-mainnet-v1',
  resolver: {
    resolveRequest(context, name, platform) {
      return context.resolveRequest(context, name === './privateMode.ts' ? './privateMode.enabled.ts' : name, platform);
    },
  },
} : {};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
