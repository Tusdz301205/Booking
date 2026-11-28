const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),vm=require('node:vm'),{build}=require('esbuild');
const find=(node,predicate)=>{if(!node||typeof node!=='object')return null;if(predicate(node))return node;for(const child of [node.props?.children].flat(Infinity)){const result=find(child,predicate);if(result)return result;}return null;};
async function load(file){const result=await build({entryPoints:[path.resolve(__dirname,'../src/components/promotions/'+file)],bundle:true,write:false,platform:'node',format:'cjs',packages:'external',jsx:'automatic',loader:{'.css':'empty'}}),module={exports:{}};vm.runInNewContext(result.outputFiles[0].text,{module,exports:module.exports,require,console});return module.exports;}
test('Promotion picker shows only date and hour/minute, preserves existing precision unless time is changed',async()=>{
  const {default:Field}=await load('PromotionDateTimeField.jsx');let value='2026-10-27T08:15:12.345';
  const render=(disabled=false)=>Field({label:'Bắt đầu',value,disabled,onChange:event=>{value=event.target.value;}});
  let tree=render(),date=find(tree,node=>node.props?.type==='date'),time=find(tree,node=>node.props?.type==='time');
  assert.equal(time.props.step,'60');assert.equal(time.props.value,'08:15');assert.equal(date.props.value,'2026-10-27');assert.equal(value,'2026-10-27T08:15:12.345');
  date.props.onChange({target:{value:'2026-10-28'}});assert.equal(value,'2026-10-28T08:15:12.345');tree=render();find(tree,node=>node.props?.type==='time').props.onChange({target:{value:'09:30'}});assert.equal(value,'2026-10-28T09:30');
  tree=render(true);assert.equal(find(tree,node=>node.props?.type==='date').props.disabled,true);assert.equal(find(tree,node=>node.props?.type==='time').props.disabled,true);
  value='';tree=render();find(tree,node=>node.props?.type==='time').props.onChange({target:{value:'10:00'}});tree=render();find(tree,node=>node.props?.type==='date').props.onChange({target:{value:'2026-11-01'}});assert.equal(value,'2026-11-01T10:00');
});
test('Promotion minute selection maps to Vietnam timezone and rejects reversed intervals',async()=>{
  const {promotionMetadata}=await load('promotionPayload.js');const form={name:'Promotion',type:'PERCENT',value:'20',startsAt:'2026-11-01T08:00',endsAt:'2026-11-01T10:30',active:true,autoApply:true};
  const body=promotionMetadata(form);assert.equal(body.startsAt,'2026-11-01T08:00:00.000+07:00');assert.equal(body.endsAt,'2026-11-01T10:30:00.000+07:00');assert.throws(()=>promotionMetadata({...form,endsAt:'2026-11-01T07:00'}));
});
