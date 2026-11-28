const {createHash}=require('node:crypto');
const snapshots=require('./fixtures/current-runtime-snapshots.json');
const sha=value=>createHash('sha256').update(value).digest('hex');
// Only normalize text line endings. Binary assets must match their exact bytes.
exports.matches=(file,bytes)=>{
 const expected=snapshots[file];
 return Boolean(expected&&(sha(bytes)===expected.sha256||/\.(?:tsx?|json|md)$/.test(file)&&expected.canonicalSha256&&sha(bytes.toString('utf8').replace(/\r\n/g,'\n'))===expected.canonicalSha256));
};
