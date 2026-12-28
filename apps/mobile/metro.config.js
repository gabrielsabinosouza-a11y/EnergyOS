
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

config.watchFolders = [
  ...config.watchFolders,
  path.resolve(__dirname, '../../src/shared'),
];

const defaultResolve = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = defaultResolve ?? context.resolveRequest;
  if (moduleName === 'tslib') {
    return resolve(context, require.resolve('tslib/tslib.es6.js'), platform);
  }
  return resolve(context, moduleName, platform);
};

module.exports = config;