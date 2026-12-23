// Keep Metro away from the Python vision worker (its virtualenv has thousands of files).
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const visionDir = new RegExp(`^${__dirname.replace(/[/\\]/g, '[/\\\\]')}[/\\\\]vision[/\\\\].*`);
config.resolver.blockList = [...[].concat(config.resolver.blockList ?? []), visionDir];
config.watchFolders = (config.watchFolders ?? []).filter((f) => !f.includes('/vision'));

module.exports = config;
