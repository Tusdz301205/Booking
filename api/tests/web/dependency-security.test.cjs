const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {webPath,webRequire,apiRoot}=require('../workspace.cjs');
test('Web installed security patches agree with the committed lockfile after the reviewed Vite/Router migration',()=>{
 const lock=JSON.parse(fs.readFileSync(webPath('package-lock.json'),'utf8')),semver=require('semver');
 for(const [name,floor]of Object.entries({'react-router-dom':'7.18.5','postcss':'8.5.23','socket.io-parser':'4.2.7','postcss-selector-parser':'6.1.5','source-map-js':'1.2.2','nanoid':'3.3.18','browserslist':'4.28.7','baseline-browser-mapping':'2.11.0'})){
  const installed=JSON.parse(fs.readFileSync(webPath('node_modules',name,'package.json'),'utf8')).version;
  assert.equal(installed,lock.packages['node_modules/'+name].version,name+' installed/lock mismatch');assert.ok(semver.gte(installed,floor),name);
 }
 assert.ok(semver.gte(lock.packages['node_modules/vite'].version,'7.3.7'));assert.equal(semver.major(lock.packages['node_modules/react-router-dom'].version),7);
});
test('PostCSS refuses untrusted previous-map file reads without a CSS origin or outside its directory, while retaining local maps',t=>{
 const dir=fs.mkdtempSync(path.join(apiRoot,'.local/postcss-security-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const postcss=webRequire('postcss'),map=path.join(dir,'fixture.map');fs.writeFileSync(map,JSON.stringify({version:3,sources:['source.css'],sourcesContent:['a{color:red}'],names:[],mappings:'AAAA'}));fs.mkdirSync(path.join(dir,'css'));
 const css='a{color:red}/*# sourceMappingURL='+map.replaceAll('\\','/')+' */';
 assert.equal(postcss.parse(css,{from:undefined}).source.input.map,undefined);
 assert.equal(postcss.parse('a{color:red}/*# sourceMappingURL=../fixture.map */',{from:path.join(dir,'css/style.css')}).source.input.map,undefined);
 assert.ok(postcss.parse('a{color:red}/*# sourceMappingURL=fixture.map */',{from:path.join(dir,'style.css')}).source.input.map);
});
test('source-map-js rejects negative indexed section offsets instead of accepting unsafe mapping metadata',()=>{
 const {SourceMapConsumer}=webRequire('source-map-js');assert.throws(()=>new SourceMapConsumer({version:3,sections:[{offset:{line:-1,column:0},map:{version:3,sources:[],names:[],mappings:''}}]}));
});
