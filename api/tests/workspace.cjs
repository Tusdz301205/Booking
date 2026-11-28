const fs = require('node:fs'), path = require('node:path'), { createRequire } = require('node:module');
const apiRoot = path.resolve(__dirname, '..');
function repository(name, env, candidates) {
  const root = process.env[env] ? path.resolve(process.env[env]) : candidates.find(root => fs.existsSync(path.join(root, 'package.json')));
  if (!root || !fs.existsSync(path.join(root, 'package.json'))) throw Error('Missing ' + name + ' repository. Set ' + env + ' to its root.');
  return fs.realpathSync(root);
}
const webRoot = repository('Web', 'GLOWME_WEB_ROOT', [path.resolve(apiRoot, '../web'), path.resolve(apiRoot, '../../Web/beauty-booking-web')]);
const mobileRoot = repository('Mobile', 'GLOWME_MOBILE_ROOT', [path.resolve(apiRoot, '../mobile'), path.resolve(apiRoot, '../../Mobile/beauty-booking-mobile')]);
module.exports = { apiRoot, webRoot, mobileRoot, webPath: (...parts) => path.join(webRoot, ...parts), mobilePath: (...parts) => path.join(mobileRoot, ...parts), webRequire: createRequire(path.join(webRoot, 'package.json')), mobileRequire: createRequire(path.join(mobileRoot, 'package.json')) };
