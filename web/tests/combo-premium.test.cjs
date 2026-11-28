const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),vm=require('node:vm'),{randomUUID}=require('node:crypto');
const {build}=require('esbuild'),React=require('react');
const find=(node,predicate)=>{if(!node||typeof node!=='object')return null;if(predicate(node))return node;for(const child of [node.props?.children,node.props?.footer].flat(Infinity)){const result=find(child,predicate);if(result)return result;}return null;};
test('Premium combo warns, requires a second save, rechecks changed prices, and omits savings',async()=>{
  const built=await build({entryPoints:[path.resolve(__dirname,'../src/components/catalog/ComboEditor.jsx')],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',jsx:'automatic',loader:{'.css':'empty'},define:{'import.meta.env':'{}'},plugins:[{name:'catalog-resource',setup(builder){builder.onResolve({filter:/\/useCatalogResource$/},()=>({path:'test-resource',external:true}));}}]});
  const state=[],resource={ready:true,canEdit:()=>true,value:{items:[],total:0,limit:20}},module={exports:{}};let cursor=0;
  const react={...React,useState(initial){const index=cursor++;if(!(index in state))state[index]=typeof initial==='function'?initial():initial;return[state[index],next=>{state[index]=typeof next==='function'?next(state[index]):next;}];}};
  vm.runInNewContext(built.outputFiles[0].text,{module,exports:module.exports,require:id=>id==='react'?react:id==='test-resource'?{useCatalogResource:()=>resource}:require(id),URL,URLSearchParams,console});
  const branchId=randomUUID(),service={id:randomUUID(),branchId,price:'100',durationMinutes:30},saved=[],props={branchId,canEdit:()=>true,busy:false,combo:{name:'Package',price:'120',members:[{serviceId:service.id,service,quantity:1}]},onSave:body=>saved.push(body)};
  const render=()=>{cursor=0;return module.exports.default(props);},submit=tree=>find(tree,node=>node.type==='form').props.onSubmit({preventDefault(){}});
  let tree=render();find(tree,node=>node.props?.member).props.onMetadata(service,null,true);tree=render();
  assert.ok(find(tree,node=>node.props?.role==='status'));assert.equal(find(tree,node=>node.props?.children==='Khách tiết kiệm'),null);
  submit(tree);assert.equal(saved.length,0);tree=render();assert.ok(find(tree,node=>node.props?.children==='Xác nhận lưu giá này'));
  // Changing price after the warning requires confirmation of the new amount.
  find(tree,node=>node.props?.label==='Giá combo').props.children.props.onChange({target:{value:'130'}});tree=render();submit(tree);assert.equal(saved.length,0);tree=render();submit(tree);assert.equal(saved.length,1);assert.equal(saved[0].price,'130');
  tree=render();find(tree,node=>node.props?.label==='Giá combo').props.children.props.onChange({target:{value:'90'}});tree=render();assert.equal(find(tree,node=>node.props?.role==='status'),null);assert.ok(find(tree,node=>node.props?.children==='Khách tiết kiệm'));submit(tree);assert.equal(saved.length,2);
});
