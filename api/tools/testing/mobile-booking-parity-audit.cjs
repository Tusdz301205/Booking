// Read-only audit of the actual mobile source. No database or app writes.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {load,mobileRoot,mobileRequire}=require('../../tests/mobile/source-harness.cjs');
const {setup,all}=require('../../tests/mobile/booking-ui-harness.cjs');
const {randomUUID}=require('node:crypto');
async function main(){
  const result={mobileRoot,checks:[]};
  const pricing=load('src/utils/pricePreviewContract.ts'),recipe={branchId:randomUUID(),selections:[{serviceId:randomUUID(),quantity:1}]};
  pricing.pricePreviewInput(recipe);
  assert.equal(pricing.pricePreviewInput({...recipe,promotionCode:'glow20'}).promotionCode,'GLOW20');
  result.checks.push({finding:'Manual promotionCode is normalized and accepted by mobile preview',confirmed:true});
  const booking=load('src/utils/bookingCreateContract.ts'),body={...recipe,startAt:'2026-11-01T09:00:00+07:00',contact:{name:'Test Customer',phone:'0901234567'}};
  booking.bookingCreateInput(body);assert.equal(booking.bookingCreateInput({...body,promotionCode:'GLOW20'}).promotionCode,'GLOW20');
  result.checks.push({finding:'Manual promotionCode is retained by mobile booking create contract',confirmed:true});
  const h=setup({mode:'booking'});
  try{
    const tree=await h.paint(),inputs=all(tree,'TextInput').map(row=>({label:row.props.accessibilityLabel,placeholder:row.props.placeholder})),labels=all(tree,'TouchableOpacity').map(row=>row.props.accessibilityLabel).filter(Boolean);
    assert.ok(inputs.some(row=>row.label==='Họ tên liên hệ'));assert.ok(inputs.some(row=>row.label==='Số điện thoại liên hệ'));
    assert.ok(inputs.some(row=>row.label==='Mã ưu đãi'));assert.ok(inputs.some(row=>row.label==='Email liên hệ'));
    const checkboxes=all(tree,'TouchableOpacity',p=>p.accessibilityRole==='checkbox').map(row=>row.props.accessibilityLabel||'');
    result.checks.push({finding:'Actual booking component tree includes email, promotion code and explicit consent',inputs,checkboxes,hasRecurring:labels.includes('Đặt lịch định kỳ')});
  }finally{h.dispose();}
  let intercept=false,release,arrived;const gate=new Promise(resolve=>release=resolve),seen=new Promise(resolve=>arrived=resolve);
  const flowHarness=setup({handle:async route=>{if(intercept&&route==='/bookings/preview-price'){arrived();await gate;}}});
  try{
    let flow=await flowHarness.paint();assert.ok(flow.quote);intercept=true;flow.refreshPrice();await seen;flow=await flowHarness.paint();assert.ok(flow.quote);assert.equal(flow.billUpdating,true);assert.equal(flow.ready,false);
    result.checks.push({finding:'During price refresh mobile retains the bill and keeps stale confirmation blocked',confirmed:true});
  }finally{release();flowHarness.dispose();}
  const ts=mobileRequire('typescript'),configFile=path.join(mobileRoot,'tsconfig.json'),raw=ts.readConfigFile(configFile,ts.sys.readFile),parsed=ts.parseJsonConfigFileContent(raw.config,ts.sys,mobileRoot),rootNames=parsed.fileNames.filter(file=>!path.relative(mobileRoot,file).replaceAll('\\','/').startsWith('skills/'));
  const program=ts.createProgram({rootNames,options:{...parsed.options,noEmit:true,incremental:false}}),diagnostics=ts.getPreEmitDiagnostics(program);
  result.applicationTypecheck={files:rootNames.length,errors:diagnostics.length,diagnostics:diagnostics.map(d=>({file:d.file?path.relative(mobileRoot,d.file.fileName):undefined,line:d.file&&d.start!==undefined?d.file.getLineAndCharacterOfPosition(d.start).line+1:undefined,message:ts.flattenDiagnosticMessageText(d.messageText,' ')}))};
  console.log(JSON.stringify(result,null,2));if(diagnostics.length)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
