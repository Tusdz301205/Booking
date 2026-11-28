const fs = require('node:fs');
const path = require('node:path');

module.exports = ({ config }) => {
  const candidate = process.env.GOOGLE_SERVICES_JSON || './google-services.json';
  const configured = fs.existsSync(path.resolve(__dirname, candidate));
  return {
    ...config,
    android: { ...config.android, ...(configured ? { googleServicesFile: candidate } : {}) },
    extra: { ...config.extra, pushEnabled: configured && process.env.EXPO_PUBLIC_PUSH_ENABLED === 'true' },
  };
};
