const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {mobilePath,mobileRequire,apiRoot}=require('../workspace.cjs');
test('Mobile security patches match the lockfile and retain Expo SDK 57 / React Native 0.86.3',()=>{
 const lock=JSON.parse(fs.readFileSync(mobilePath('package-lock.json'),'utf8')),semver=require('semver');
 for(const [name,floor]of Object.entries({'shell-quote':'1.11.0','node-forge':'1.4.1','compression':'1.8.2','js-yaml':'4.3.2','brace-expansion':'5.0.12','source-map-js':'1.2.2','@react-navigation/core':'7.22.1','@expo/config-plugins':'57.0.11'})){
  const installed=JSON.parse(fs.readFileSync(mobilePath('node_modules',name,'package.json'),'utf8')).version;assert.equal(installed,lock.packages['node_modules/'+name].version,name);assert.ok(semver.gte(installed,floor),name);
 }
 assert.equal(lock.packages['node_modules/expo'].version,'57.0.32');assert.equal(lock.packages['node_modules/react-native'].version,'0.86.3');
 for(const name of ['decode-uri-component','query-string','uuid'])assert.equal(Boolean(lock.packages['node_modules/'+name]),false,name);
});
test('shell-quote rejects command text following a comment with any line terminator without executing a shell',()=>{
 const {quote}=mobileRequire('shell-quote');for(const separator of ['\n','\r','\u2028','\u2029'])assert.throws(()=>quote(['echo','ok',{comment:'test'},'safe'+separator+'untrusted']),TypeError);
 assert.equal(quote(['hello world']),'\'hello world\'');
});
test('patched React Navigation preserves Vietnamese, repeated params and nested deep links with bounded malformed decoding',async()=>{
 const dir=mobilePath('node_modules/@react-navigation/core/lib/module'),query=await import(pathToFileURL(path.join(dir,'queryString.js')).href),{getStateFromPath}=await import(pathToFileURL(path.join(dir,'getStateFromPath.js')).href),{getPathFromState}=await import(pathToFileURL(path.join(dir,'getPathFromState.js')).href);
 const value=query.parse('name=Ng%E1%BB%8Dc+An&tag=a&tag=b&__proto__=fixture');assert.equal(value.name,'Ngọc An');assert.deepEqual(value.tag,['a','b']);assert.equal(Object.getPrototypeOf(value),null);assert.equal(value.__proto__,'fixture');
 const hostile='%E0%A4%'.repeat(3000),parsed=query.parse('token='+hostile);assert.equal(typeof parsed.token,'string');assert.ok(parsed.token.length>0);
 const config={screens:{Account:{screens:{ResetPassword:'reset-password'}}}},state=getStateFromPath('/reset-password?token=test-only&name=Ng%E1%BB%8Dc%20An',config),route=state.routes[0].state.routes[0];assert.equal(route.name,'ResetPassword');assert.equal(route.params.token,'test-only');assert.equal(route.params.name,'Ngọc An');assert.match(getPathFromState(state,config),/^\/reset-password\?/);
});
test('Expo vendor config-plugin patch can still parse/write a synthetic Xcode project and generate 24-character identifiers',t=>{
 const dir=fs.mkdtempSync(path.join(apiRoot,'.local/xcode-security-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const file=path.join(dir,'project.pbxproj'),xcode=mobileRequire('xcode');
 fs.writeFileSync(file,'// !$*UTF8*$!\n{archiveVersion = 1; classes = {}; objectVersion = 56; objects = {}; rootObject = AAAAAAAAAAAAAAAAAAAAAAAA;}\n');const project=xcode.project(file);project.parseSync();const id=project.generateUuid();assert.match(id,/^[A-F0-9]{24}$/);fs.writeFileSync(file,project.writeSync());const reread=xcode.project(file);reread.parseSync();assert.equal(reread.hash.project.rootObject,'AAAAAAAAAAAAAAAAAAAAAAAA');
});
