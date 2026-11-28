'use strict';
// Read-only compatibility check; importing the contract does not boot the API.
const fs = require('node:fs'), path = require('node:path'), {pathToFileURL} = require('node:url');
async function checkBuild(dist, release) {
  const manifest = JSON.parse(fs.readFileSync(path.join(release, 'manifest.json'), 'utf8'));
  const {E1_MODEL: m} = await import(pathToFileURL(path.join(dist, 'reviews/absa/absa.contract.js')).href);
  const expected = {id: manifest.model, checkpoint: manifest.checkpoint_sha256, taxonomy: manifest.taxonomy_version, preprocessing: manifest.preprocessing_version};
  const actual = {id: m.id, checkpoint: m.checkpointSha256, taxonomy: m.taxonomyVersion, preprocessing: m.preprocessingVersion};
  return {compatible: Object.keys(expected).every(k => typeof expected[k] === 'string' && expected[k] === actual[k]), expected, actual};
}
module.exports = {checkBuild};
if (require.main === module) {
  const api = path.resolve(__dirname, '../..'), release = path.resolve(api, 'ml/glowme_ml/release/phobert-beauty-v2');
  checkBuild(path.resolve(process.argv[2] || path.join(api, 'dist')), release).then(result => {
    console.log(JSON.stringify(result)); if (!result.compatible) process.exitCode = 1;
  }).catch(() => { console.log(JSON.stringify({compatible: false, error: 'API_BUILD_OR_RELEASE_UNAVAILABLE'})); process.exitCode = 1; });
}
