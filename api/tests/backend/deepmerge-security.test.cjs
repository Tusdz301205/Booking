const {test}=require('node:test'),assert=require('node:assert/strict'),{createRequire}=require('node:module');
// Resolve the copy actually used by the CLI plugin, including after npm ci.
const pluginRequire=createRequire(require.resolve('fork-ts-checker-webpack-plugin/package.json'));
const merge=pluginRequire('deepmerge');
test('deepmerge preserves safe prototypes with poisoned target and source, including null-prototype inputs',()=>{
 for(const side of ['target','source']){
  const payload=JSON.parse('{"__proto__":{"isAdmin":true},"safe":1}');
  const other=Object.create(null);other.normal=2;
  const result=side==='target'?merge(payload,other):merge(other,payload);
  assert.equal(Object.getPrototypeOf(result),Object.prototype);
  assert.equal(result.isAdmin,undefined);assert.equal({}.isAdmin,undefined);
  assert.equal(result.safe,1);assert.equal(result.normal,2);
 }
 const nested=merge({nested:JSON.parse('{"__proto__":{"isAdmin":true}}')},{nested:{safe:true}});
 assert.equal(Object.getPrototypeOf(nested.nested),Object.prototype);assert.equal(nested.nested.isAdmin,undefined);
});
test('deepmerge retains arrays, symbols, cloning and custom merge behavior required by build tools',()=>{
 const symbol=Symbol('safe'),a={list:[{value:1}],nested:{a:1},[symbol]:1},b={list:[2],nested:{b:2},[symbol]:2};
 const result=merge(a,b);assert.deepEqual(result.list,[{value:1},2]);assert.deepEqual(result.nested,{a:1,b:2});assert.equal(result[symbol],2);assert.notEqual(result.list[0],a.list[0]);
 assert.deepEqual(merge(a,b,{arrayMerge:(_target,source)=>source}).list,[2]);
 assert.deepEqual(merge({nested:{a:1}},{nested:{b:2}},{customMerge:key=>key==='nested'?()=>({custom:true}):undefined}),{nested:{custom:true}});
 assert.deepEqual(merge.all([{a:1},{b:2}]),{a:1,b:2});
});
