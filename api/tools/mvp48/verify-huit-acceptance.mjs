import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {requirements} from './huit-requirements.mjs';
import {verifyLinkedW01} from './huit-linked-proof.mjs';
import layout from '../layout.cjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const base='docs/beautybook-mvp48';
const read=p=>fs.readFileSync(layout.workspacePath(root,p),'utf8');
const json=p=>JSON.parse(read(p));
const check=(v,m)=>{if(!v)throw Error(m);};
const hash=p=>createHash('sha256').update(fs.readFileSync(layout.workspacePath(root,p))).digest('hex');
const pin=p=>({path:p,sha256:hash(p)});
const pins=new Map();
function verify(p,h){check(hash(p)===h,`Current evidence/source differs: ${p}`);pins.set(p,h);}
const contract=read('docs/IMPLEMENTATION_CONTRACT.md');
const original=[...contract.matchAll(/^\| (HUIT-[WAMC]\d{2}) \| (.*?) \| (.*?) \| (.*?) \|\s*$/gm)].map(m=>({id:m[1],name:m[2],actor:m[3],acceptance:m[4]}));
check(original.length===24&&new Set(original.map(r=>r.id)).size===24,'Contract must contain exactly24 distinct HUIT rows');
check(requirements.length===24&&new Set(requirements.map(r=>r.id)).size===24,'Coverage must contain exactly24 distinct HUIT rows');
check(original.every(o=>requirements.some(r=>r.id===o.id)),'Coverage IDs differ from contract');
const board=new Map(read(`${base}/TASK_BOARD.md`).split('\n').filter(l=>/^\| P\d{2}-T\d{3} \|/.test(l)).map(l=>{const f=l.split('|').slice(1,-1).map(s=>s.trim());return[f[0],f[8]];}));
const manifest=json(`${base}/evidence/implementation-reference.json`);
check(Array.isArray(manifest.sources)&&manifest.sources.length===125,'Missing implementation source bindings');
for(const item of manifest.sources)verify(item.path,item.sha256);
const scopes={};
for(const name of ['backend-acceptance','web-acceptance','mobile-acceptance','final-db-gate','design-docs-acceptance','handoff-acceptance']){
 const file=`${base}/evidence/${name}.json`,j=json(file);
 check(j.status==='PASS'&&board.get(j.task)==='PASS',`Acceptance dependency not green: ${name}`);
 verify(file,hash(file));
 for(const key of ['sourceHashes','currentProductHashes'])for(const [p,h] of Object.entries(j[key]??{}))verify(p,h);
 for(const a of [j.copies,j.documents,j.tools,j.artifacts,j.domainEvidence?.closure,j.historicalDomainEvidence?.transitiveEvidence,j.schema?.sourceSqlHashes])for(const item of a??[])verify(item.path,item.sha256);
 if(j.manifest?.path)verify(j.manifest.path,j.manifest.sha256);
 for(const item of j.historicalDomainEvidence?.primaryChildren??[])verify(item.manifest,item.sha256);
 if(j.productPins?.authority){verify(j.productPins.authority,j.productPins.sha256);
  const current=json(j.productPins.authority);
  for(const a of [current.inventory,current.supportInventory,current.mobile?.inventory])for(const item of a??[])verify(item.path,item.sha256);
 }
 scopes[name]={task:j.task,status:j.status,scope:j.scope,sha256:hash(file)};
}
const packetRows=requirements.map(r=>{
 const requirement=original.find(o=>o.id===r.id);
 check(r.ui.length&&r.tests.length&&r.gates.length&&r.assertions.length>=2,`Incomplete API/UI/assertion proof: ${r.id}`);
 const routes=r.controllers.flatMap(c=>{
  const found=manifest.routes.filter(route=>route.file.endsWith(`/${c}.controller.ts`));
  check(found.length>0,`Missing actual controller ${c} for ${r.id}`);return found;
 });
 check(routes.length>0||/^HUIT-C0[23]$/.test(r.id),`Missing API for ${r.id}`);
 const sourcePaths=[...new Set([...r.ui,...r.tests,...routes.map(x=>x.file)])];
 const sources=sourcePaths.map(p=>{verify(p,hash(p));return pin(p);});
 const gates=r.gates.map(name=>{
  const file=`${base}/evidence/${name}.json`,j=json(file);check(j.status==='PASS',`Non-PASS gate ${name} for ${r.id}`);
  check(board.get(j.task)==='PASS',`Non-PASS task ${j.task}`);verify(file,hash(file));
  return {path:file,sha256:hash(file),task:j.task,scope:j.scope??'See explicit packet scope and limits'};
 });
 const additionalEvidence=[];
 if(r.id==='HUIT-W01')additionalEvidence.push(...verifyLinkedW01({read,verify,pin,hash,base,requirement:r.id}));
 return {...requirement,assertions:r.assertions,api:routes.map(({method,path,file,handler})=>({method,path,file,handler})),ui:r.ui,tests:r.tests,sources,gates,additionalEvidence,status:process.argv.includes('--accept')?'PASS':'REVIEW_PENDING'};
});
const schema=json(`${base}/SCHEMA_STATE.json`);verify(schema.path,schema.frozenSha256);check(schema.state==='FROZEN','Schema not frozen');
check(hash('docs/IMPLEMENTATION_CONTRACT.md')===hash(`${base}/IMPLEMENTATION_CONTRACT.md`),'Contract mirror differs');
const packet={task:'P08-T004',status:process.argv.includes('--accept')?'PASS':'REVIEW_PENDING',createdAt:new Date().toISOString(),scope:'24 contract HUIT rows with actual API/source/UI/assertion/domain evidence and current acceptance hashes; historical domain runs retain their original layer/time',requirements:packetRows,acceptanceScopes:scopes,verifiedCurrentSourcesAndEvidence:[...pins].map(([path,sha256])=>({path,sha256})),tools:['tools/mvp48/huit-requirements.mjs','tools/mvp48/huit-linked-proof.mjs','tools/mvp48/verify-huit-acceptance.mjs','tools/mvp48/huit-acceptance.test.mjs'].map(pin),negativeEvidence:pin(`${base}/evidence/huit-negative-probes.log`),review:{reviewer:'James',scope:'Independent 24-row semantic review, W01 linked proof and final binding review',result:process.argv.includes('--accept')?'CLEAR':'PENDING',resolved:['W01 missing Web mutation to Mobile observation sequence','W01 raw execution evidence omitted from first verifier revision']},limits:['No single combined cross-app Chrome run is claimed; Web browser, Mobile source-host/HTTP and mountedRoot/Auth evidence are distinguished','Native/keychain/official Expo export and production deployment NOT_RUN under current authorization','Historical scope paragraphs remain historical; current P8 gates establish preserved Product/source identity and integration, not fictional reruns']};
if(process.argv.includes('--verify')){
 const stored=json(`${base}/evidence/huit-traceability-acceptance.json`);check(stored.status==='PASS'&&stored.requirements.length===24,'HUIT acceptance not final');
 for(const item of [...stored.tools,stored.negativeEvidence])verify(item.path,item.sha256);
 check(JSON.stringify(stored.verifiedCurrentSourcesAndEvidence)===JSON.stringify(packet.verifiedCurrentSourcesAndEvidence),'Recorded HUIT sources/evidence differ from current bindings');
 const canonical=rows=>rows.map(({status,...r})=>r);
 check(JSON.stringify(canonical(stored.requirements))===JSON.stringify(canonical(packetRows)),'Recorded HUIT row/source/API/assertions differ');
 const trace=read(`${base}/TRACEABILITY.md`).split('\n').filter(l=>/^\| HUIT-/.test(l));check(trace.length===24&&trace.every(l=>/\| PASS \|\s*$/.test(l)),'Traceability rows not all PASS');
 check(read(`${base}/HUIT_ACCEPTANCE.md`).includes('Status: PASS.'),'Readable HUIT acceptance not final');
}
if(process.argv.includes('--record')||process.argv.includes('--accept')){
 fs.writeFileSync(path.join(root,base,'evidence/huit-traceability-acceptance.json'),JSON.stringify(packet,null,2)+'\n');
 const old=read(`${base}/TRACEABILITY.md`),lines=old.split('\n'),prior=new Map(lines.filter(l=>/^\| HUIT-/.test(l)).map(l=>{const f=l.split('|').slice(1,-1).map(s=>s.trim());return[f[0],f];}));
 const updated=lines.map(line=>{
  if(!/^\| HUIT-/.test(line))return line;
  const id=line.split('|')[1].trim(),r=packetRows.find(x=>x.id===id),f=prior.get(id);check(r,`Unexpected trace row ${id}`);
  const api=r.api.length?[...new Set(r.api.map(a=>a.file.split('/').at(-1).replace('.controller.ts','')))].join(', ')+' controllers; exact method/path/source in HUIT_ACCEPTANCE.md and packet':'Implementation-derived design / runbook and actual artifacts';
  return `| ${id} | ${r.name} | ${r.actor} | ${api} | ${r.ui.map(p=>p.split('/').at(-1)).join(', ')} | ${[...new Set([...f[5].split(','),...r.gates.map(g=>g.task)])].join(',')} | ${[...r.gates,...r.additionalEvidence].map(g=>g.path.replace(base+'/','')).join('; ')}. ${r.assertions.join(' ')} | ${r.status==='PASS'?'PASS':'TODO'} |`;
 });
 updated[2]='Bảng hiện hành đối chiếu đúng 24 yêu cầu nguyên hợp đồng với API, source màn hình và assertions thực. Phạm vi Web browser, Mobile source/UI/API, mounted Root/Auth và native được ghi riêng; các ghi chú bên dưới là lịch sử theo checkpoint, không thay trạng thái bảng hiện hành. Chi tiết tại [HUIT_ACCEPTANCE.md](HUIT_ACCEPTANCE.md) và [packet](evidence/huit-traceability-acceptance.json).';
 fs.writeFileSync(path.join(root,base,'TRACEABILITY.md'),updated.join('\n'));
 const sections=packetRows.map(r=>`## ${r.id} — ${r.name}\n\nYêu cầu: ${r.acceptance}\n\n${r.assertions.join('\n\n')}\n\nUI/source: ${r.ui.map(p=>'`'+p+'`').join(', ')}.\n\nKiểm thử: ${r.tests.map(p=>'`'+p+'`').join(', ')}.\n\nGate: ${r.gates.map(g=>'['+g.task+']('+g.path.replace(base+'/','')+')').join(', ')}.\n\n${r.additionalEvidence.length?'Bằng chứng liên thông: '+r.additionalEvidence.map(g=>'['+path.basename(g.path)+']('+g.path.replace(base+'/','')+')').join(', ')+'.\n\n':''}API: ${r.api.length?r.api.map(a=>'`'+a.method+' '+a.path+'`').join(', '):'Tài liệu thiết kế/bàn giao, đối chiếu API_REFERENCE_MVP48.md và artifacts thực.'}\n`);
 fs.writeFileSync(path.join(root,base,'HUIT_ACCEPTANCE.md'),'# Nghiệm thu 24 yêu cầu HUIT\n\nStatus: '+packet.status+'. Phạm vi từng tầng giữ nguyên trong gate tương ứng; không nhận mọi mutation được rerun qua Chrome, native hoặc production. Các đường dẫn source tính từ NEW_ROOT. Hash/source bindings chính xác ở evidence/huit-traceability-acceptance.json.\n\n'+sections.join('\n'));
}
console.log(JSON.stringify({status:'PASS',requirements:packetRows.length,currentSourceAndEvidencePins:pins.size,gateStatus:process.argv.includes('--verify')?'PASS':packet.status,sourceRoutes:manifest.routes.length}));
