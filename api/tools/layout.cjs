const path=require('node:path');
// Resolve historical evidence without rewriting its recorded paths or hashes.
function workspacePath(apiRoot,relative){
 if(relative.startsWith('beauty-booking-api-main/'))return path.join(apiRoot,relative.slice('beauty-booking-api-main/'.length));
 if(relative.startsWith('beauty-booking-web-main/beauty-booking-web-main/'))return require('../tests/workspace.cjs').webPath(relative.slice('beauty-booking-web-main/beauty-booking-web-main/'.length));
 if(relative.startsWith('mobile/'))return require('../tests/workspace.cjs').mobilePath(relative.slice('mobile/'.length));
 return path.join(apiRoot,relative);
}
module.exports={workspacePath};
