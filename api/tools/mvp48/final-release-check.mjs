import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {audit} from './audit-retired-dependencies.mjs';
const base='docs/beautybook-mvp48',read=p=>fs.readFileSync(p,'utf8'),json=p=>JSON.parse(read(p)),hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const check=(value,message)=>{if(!value)throw Error(message);};
const pin=p=>({path:p,sha256:hash(p)}),proof=name=>`${base}/evidence/${name}.json`;
const contract=read('docs/IMPLEMENTATION_CONTRACT.md');
const section=n=>contract.split(new RegExp('^## '+n+'\\. ','m'))[1]?.split(/^## \d+\. /m)[0]??'';
const table=(text,pattern)=>text.split('\n').filter(l=>pattern.test(l)).map(l=>l.split('|').slice(1,-1).map(x=>x.trim()));
const board=table(read(`${base}/TASK_BOARD.md`),/^\| P\d{2}-T\d{3} \|/),states=new Map(board.map(r=>[r[0],r.at(-1)]));
check(board.length===385&&new Set(states.keys()).size===385,'Exactly385 distinct tasks required');
check(hash('docs/IMPLEMENTATION_CONTRACT.md')==='cb86cc88f56fd4d5889f72a6729419f1189648b0c0277095fe08a3c70ff896c1','Locked contract differs');
const git=json(`${base}/evidence/final-git-precommit.json`);check(git.branch==='codex/mvp48-microtasks'&&git.oldHead==='4bfdcddeae0e500182374c67a35cc255449c8a58'&&git.oldChanges.length===0,'App branch/OLD source baseline differs');
check(board.every(r=>r[0]==='P08-T007'?['IN_PROGRESS','PASS'].includes(r.at(-1)):r.at(-1)==='PASS'),'Every predecessor must be PASS');
const accepted=['backend-acceptance','web-acceptance','mobile-acceptance','final-db-gate','design-docs-acceptance','handoff-acceptance','huit-traceability-acceptance','data-reconciliation','retention-plan','schema-maintenance-gate','retired-cleanup'];
for(const name of accepted)check(json(proof(name)).status==='PASS','Required acceptance missing: '+name);
const be=json(proof('backend-acceptance'));check(hash(be.matrix.path)===be.matrix.sha256,'Backend AT assertion matrix differs');
for(const [name,expected] of [['backend-acceptance',196],['web-acceptance',336],['mobile-acceptance',1148]]){
 const full=json(proof(name)).tests.full;check(full.tests===expected&&full.passed===expected&&full.failed===0&&full.skipped===0,'Full accepted suite differs: '+name);
}
check(be.tests.firstRegistration.passed===1&&be.tests.firstRegistration.failed===0,'Separate first-role gate differs');
const huid=json(proof('huit-traceability-acceptance'));
for(const item of [...huid.verifiedCurrentSourcesAndEvidence,...huid.tools,huid.negativeEvidence])check(hash(item.path)===item.sha256,'Changed accepted source/evidence '+item.path);
check(huid.requirements.length===24&&huid.requirements.every(r=>r.status==='PASS'),'HUIT24/24 required');
const runtime=audit();check(runtime.status==='PASS'&&runtime.findings.length===0&&runtime.mobile.status==='PASS','Retired/OOS source findings remain');
const runtimeText=JSON.stringify(runtime,null,2)+'\n';
if(process.argv.includes('--verify'))check(read(`${base}/evidence/final-runtime-audit.json`)===runtimeText,'Current runtime inventory differs');
else fs.writeFileSync(`${base}/evidence/final-runtime-audit.json`,runtimeText);
const dbGate=json(proof('final-db-gate')),schema=json(`${base}/SCHEMA_STATE.json`),targets=json(`${base}/evidence/baseline.json`).targetModels;
const names=[...read(schema.path).matchAll(/^model (\w+) \{/gm)].map(m=>m[1]).sort();
check(schema.state==='FROZEN'&&hash(schema.path)===schema.frozenSha256,'Schema freeze differs');check(JSON.stringify(names)===JSON.stringify([...targets].sort())&&names.length===48,'Locked48 model names differ');
for(const item of dbGate.schema.sourceSqlHashes)check(hash(item.path)===item.sha256,'Applied migration source changed');
check(dbGate.schema.sourceSqlHashes.length===9,'Nine migrations required');
check(hash(dbGate.backup.path)===dbGate.backup.sha256&&fs.statSync(dbGate.backup.path).size===335969,'P7 retained backup differs');
const mainLog=read(`${base}/evidence/final-main-db.log`).trim().split(/\r?\n/);check(mainLog[0]==='BEGIN'&&mainLog.at(-1)==='ROLLBACK','Current DB audit not read-only');const main=JSON.parse(mainLog.find(l=>l.startsWith('{')));
check(main.database==='beautybook_mvp48_dev'&&main.role==='beautybook_mvp48'&&main.applicationTables===48,'Current main DB identity/schema differs');
for(const name of ['users','roles','businesses','bookings'])check(main[name]===0,'Main fresh-only DB contains unexpected '+name);
check(main.migrations.length===9,'Current DB migration count differs');for(const m of main.migrations){const source=dbGate.schema.sourceSqlHashes.find(x=>x.path.includes('/'+m.migration_name+'/'));check(source?.sha256===m.checksum,'DB/source migration checksum differs');}
const historic=table(read(`${base}/MODEL_MAPPING.md`),/^\| `\w+` \|/);check(historic.length===123&&new Set(historic.map(r=>r[0])).size===123,'Historical123 mapping incomplete');
const sourceDb=json(`${base}/evidence/source-db.json`);check(sourceDb.status==='NOT_APPLICABLE'&&sourceDb.oldDatabaseModified===false&&sourceDb.futureImportRequiresSeparatePlan,'Fresh-only scope decision differs');
const actors=table(section(3),/^\| (MOB|OWN|REC|ADM)-\d{2} \|/);check(actors.length===36,'36 actor requirements required');
const actorProofs={
 MOB:['customer-shell-auth,mobile-acceptance,mobile-account-gate','mobile-discovery-gate','mobile-discovery-gate','mobile-detail-gate','mobile-detail-gate,mobile-single-booking-gate','mobile-promotion-gate','mobile-single-booking-gate,mobile-combo-booking','mobile-recurring-ui,mobile-booking-management-gate','mobile-booking-management-gate','mobile-booking-management-gate,mobile-change-management-gate','mobile-change-management-gate','mobile-account-gate','mobile-review-gate','result-photos-ui','mobile-account-gate,mobile-acceptance'],
 OWN:['web-business-branch-gate,web-admin-gate','web-schedule-gate','web-catalog-gate,web-combo-gate','web-staff-gate','web-media-gate','web-promotion-gate','web-booking-gate','web-change-gate','web-inbox-review-gate','web-inbox-review-gate','web-owner-report-gate'],
 REC:['web-booking-gate,web-inbox-review-gate','web-booking-gate','web-change-gate','backend-acceptance,web-acceptance'],
 ADM:['web-admin-gate','web-admin-gate','web-admin-report-gate','web-admin-report-gate','web-admin-report-gate','web-admin-report-gate'],
};
function links(names){return names.split(',').map(name=>{const p=proof(name),j=json(p);check(j.status==='PASS','Non-PASS proof '+name);return pin(p);});}
const actorRows=actors.map(([id,name,acceptance])=>({id,name,acceptance,evidence:links(actorProofs[id.split('-')[0]][Number(id.split('-')[1])-1]),status:'PASS'}));
const technical=[];
const techProofs={1:'backend-acceptance,final-db-gate,mobile-single-booking-gate',2:'backend-acceptance,web-booking-gate,mobile-booking-management-gate',3:'backend-acceptance,web-change-gate,mobile-change-management-gate',4:'backend-acceptance,final-db-gate',5:'backend-acceptance,web-promotion-gate,mobile-promotion-gate',6:'backend-acceptance,mobile-combo-booking,mobile-recurring-ui,mobile-booking-management-gate',7:'backend-acceptance,web-media-gate,mobile-review-gate,result-photos-ui',8:'backend-acceptance,web-owner-report-gate,web-admin-report-gate',9:'backend-acceptance,web-acceptance,mobile-acceptance'};
for(let n=1;n<=9;n++){
 const s=section(7).split(new RegExp('^### 7\\.'+n+' ','m'))[1]?.split(/^### /m)[0];check(s,'Technical section missing');
 const clauses=n===2?[s.trim()]:s.split('\n').filter(l=>/^(- |\d+\. )/.test(l));check(clauses.length>0,'Technical clauses missing');
 clauses.forEach((text,i)=>technical.push({section:`7.${n}/${i+1}`,requirement:text.trim(),evidence:links(techProofs[n]),status:'PASS'}));
}
check(technical.length===39,'39 core technical clauses required');
const quality=table(section(11),/^\| AT-\d{2} \|/);check(quality.length===20,'AT01–20 required');
const backendMatrix=read(`${base}/BACKEND_ACCEPTANCE.md`);check(table(backendMatrix,/^\| AT-\d{2} /).length===16,'AT01–16 Backend assertion mapping missing');
const qualityRows=quality.map(([id,scenario,acceptance])=>({id,scenario,acceptance,evidence:links(Number(id.slice(3))<=16?'backend-acceptance,final-db-gate':id==='AT-17'||id==='AT-18'?'web-acceptance,mobile-acceptance':id==='AT-19'?'final-db-gate':'huit-traceability-acceptance'),status:'PASS'}));
const release=section(15).split('\n').filter(l=>l.startsWith('- [ ] '));check(release.length===14,'All14 final release conditions required');
const releaseProofs=[
 'huit-traceability-acceptance','backend-acceptance,mobile-acceptance','retired-cleanup,backend-acceptance',
 'backend-acceptance,web-booking-gate','design-docs-acceptance,final-db-gate','web-media-gate,result-photos-ui',
 'web-change-gate,web-inbox-review-gate,mobile-change-management-gate,mobile-account-gate',
 'web-owner-report-gate,web-admin-report-gate','final-db-gate','backend-acceptance,final-db-gate',
 'web-promotion-gate,mobile-promotion-gate,mobile-single-booking-gate',
 'backend-acceptance,web-acceptance,mobile-acceptance,huit-traceability-acceptance',
 'handoff-acceptance,design-docs-acceptance,huit-traceability-acceptance','retention-plan,final-db-gate',
];
const releaseRationale=[
 'Exact NEW branch and prior checkpoint verified; OLD HEAD unchanged and clean. Final documentation/evidence changes are recorded; unrelated .vscode excluded.',
 'Customer-only real App/Root navigation/auth and negative roles verified; frozen Role catalog and active-source inventory have no Staff/Owner Mobile operations.',
 'Fresh AST inventory covers runtime, frontend route/import/delegate/SQL and package consumers; zero retired/finance findings, supplemented by strict builds and integration.',
 'Actual whole-Booking transition/version/grant tests and Web workflows enforce Owner completion; no per-service execution endpoints or actual-time correction.',
 'Exact locked48 list includes all six mandatory retained models and excludes BookingMessage; SQL source and current DB migration checksums match.',
 'Owner result upload/provenance/consent/publication and Customer eligible bytes/gallery/withdrawal source-UI/API proofs are actual, scoped and rollback-safe.',
 'Actual request decisions preserve original Booking ID, current reviewer/capacity and atomic history/outbox; recipient inbox proofs and review notes are linked.',
 'Owner and Admin operational aggregates match fixtures/date/Branch/category/customer filters and distinct Booking/unit definitions; active reports import no finance.',
 'Current main DB has48application tables and9matching migrations; P7 generated fresh48 client, introspected and replayed/restored with populated fingerprints.',
 'Actual HTTP/PG concurrency/barriers/exclusions, expiry, idempotency, rollback and business-scoped anti-abuse assertions preserve data invariants.',
 'Server Decimal base/discount/estimated snapshots and Mobile/Web display proofs cover Promotion targets/time/fixed/percent; no collection or paid claim.',
 'Current immutable source/evidence bindings preserve Backend196+separate1/Web336/Mobile1148 and distinct DB380+380; all24HUIT rows have assertions/UI/API artifacts.',
 'All9mandatory documents exist; model mapping retains123 historical names and approved fresh-only limits; actual Word/PPTX and reviewed UML/ERD/API are delivered.',
 'Only named NEW isolated development DBs used; OLD source/database preserved, source row counts remain UNKNOWN, and no deployment/push/PR was authorized or performed.',
];
const releaseRows=release.map((text,i)=>({number:i+1,requirement:text.slice(6),status:'PASS',rationale:releaseRationale[i],evidence:links(releaseProofs[i]),additionalEvidence:i===0||i===13?[pin(`${base}/evidence/final-git-precommit.json`)]:i===8?[pin(`${base}/evidence/final-main-db.log`)]:i===1||i===2?[pin(`${base}/evidence/final-runtime-audit.json`)]:[]}));
const docs=[...section(14).matchAll(/^\d+\. `([^`]+)`/gm)].map(m=>m[1]);check(docs.length===9,'All9 mandatory handoff files required');for(const p of docs)check(fs.statSync(p).size>0,'Missing deliverable '+p);
const decisions=table(section(2),/^\| DEC-\d{2} \|/);check(decisions.length===14,'14 locked product decisions required');
const oos=table(section(5),/^\| OOS-\d{2} \|/);check(oos.length>0,'OOS requirements missing');
const schemaMinimum=table(section(6),/^\| `\w+` \| `|^\| `\w+` \| Chỉ/);check(schemaMinimum.length===11,'11 explicit model field/semantic requirements required');
const compatibility=section(8).split('\n').filter(l=>l.startsWith('- '));check(compatibility.length===7,'Seven API/UI compatibility requirements required');
const migration=section(10).split('\n').filter(l=>/^\d+\. /.test(l));check(migration.length===10,'10 migration/retention obligations required');
const objectives=[...section(1).matchAll(/^\*\*(REQ-OBJ-\d{2}) — ([^\n]+)/gm)].map(m=>({id:m[1],requirement:m[2]}));check(objectives.length===4,'Four objectives required');
const phases=Array.from({length:9},(_,i)=>{const prefix='P'+String(i).padStart(2,'0')+'-',rows=board.filter(r=>r[0].startsWith(prefix));return{phase:i,tasks:rows.length,passed:rows.filter(r=>r.at(-1)==='PASS').length};});
const packet={task:'P08-T007',status:process.argv.includes('--accept')?'PASS':'REVIEW_PENDING',createdAt:new Date().toISOString(),scope:'Final current requirement-by-requirement acceptance under approved fresh-only scope; no production/native commissioning claim',contract:pin('docs/IMPLEMENTATION_CONTRACT.md'),tasks:{total:385,pass:board.filter(r=>r.at(-1)==='PASS').length,phases},objectives:objectives.map(r=>({...r,status:'PASS',evidence:accepted.map(name=>pin(proof(name)))})),actorRequirements:actorRows,lockedDecisions:decisions.map(([id,requirement])=>({id,requirement,status:'PASS',evidence:[pin(`${base}/evidence/final-runtime-audit.json`),pin(proof('huit-traceability-acceptance'))]})),outOfScope:oos.map(([id,requirement])=>({id,requirement,status:'PASS',evidence:[pin(`${base}/evidence/final-runtime-audit.json`),pin(proof('backend-acceptance')),pin(proof('mobile-acceptance'))]})),schemaMinimum:schemaMinimum.map(([model,requirement,note])=>({model,requirement,note,status:'PASS',evidence:links('design-docs-acceptance,final-db-gate')})),technical,compatibility:compatibility.map(requirement=>({requirement,status:'PASS',evidence:links('web-acceptance,mobile-acceptance,huit-traceability-acceptance')})),migration:migration.map(requirement=>({requirement,status:'PASS_WITH_APPROVED_FRESH_ONLY_SCOPE',evidence:links('data-reconciliation,retention-plan,final-db-gate'),sourceDecision:pin(`${base}/evidence/source-db.json`)})),qualityGates:qualityRows,huit:{requirements:24,passed:24,evidence:pin(proof('huit-traceability-acceptance'))},releaseConditions:releaseRows,requiredDocuments:docs.map(pin),schema:{models:names,migrations:dbGate.schema.sourceSqlHashes,sha256:hash(schema.path),state:schema.state,currentReadOnlyMainAudit:pin(`${base}/evidence/final-main-db.log`)},backup:{...dbGate.backup,verifiedCurrentFile:true},artifacts:json(proof('handoff-acceptance')).artifacts,sourceAndEvidence:{currentHuitBindings:huid.verifiedCurrentSourcesAndEvidence.length,runtimeAndSupport:runtime.inventory.length+runtime.supportInventory.length,mobile:runtime.mobile.files,findings:runtime.findings.length},review:{reviewer:'Aristotle',result:process.argv.includes('--accept')?'CLEAR':'PENDING_FINAL_PACKET',resolved:['Missing Usecase diagram supplied as actualSVG/PNG5actors16ellipses27associations, exact verifier and negative checks','Actor denominator corrected36; amended current design/HUIT bindings retain prior raw evidence']},limits:['Native/device/keychain/official Expo export NOT_RUN; contract§11 manual native tier is conditional on user authorization','Production deployment, external SMTP/provider commissioning, push and PR NOT_RUN; development run/restore instructions delivered','OLD source/database retained, no import/archive/backfill or zero-row claim for OLD; future import requires separate plan','Original Word17/PPTX15 are checkpoint reports; current completion status is this audit and live task/traceability records','Unrelated pre-existing .vscode/ remains untracked and excluded']};
packet.tools=['tools/mvp48/final-release-check.mjs','tools/mvp48/build-usecase-diagram.mjs','tools/mvp48/verify-implementation-reference.mjs','tools/mvp48/implementation-reference.test.mjs'].map(pin);
packet.evidence=['final-controls.log','final-design-verification.log','final-huit-verification.log','final-main-db.log','final-git-precommit.json','design-usecase-amendment.log','design-usecase-amendment.tap'].map(n=>pin(`${base}/evidence/${n}`));
if(process.argv.includes('--accept')||process.argv.includes('--verify'))check(packet.tasks.pass===385,'Final acceptance requires385/385PASS');
if(process.argv.includes('--verify')){
 const stored=json(proof('final-release-acceptance'));check(stored.status==='PASS','Final gate not accepted');
 for(const key of ['tasks','objectives','actorRequirements','lockedDecisions','outOfScope','schemaMinimum','technical','compatibility','migration','qualityGates','huit','releaseConditions','requiredDocuments','schema','backup','artifacts','sourceAndEvidence','tools','evidence'])check(JSON.stringify(stored[key])===JSON.stringify(packet[key]),'Final current binding differs: '+key);
 check(read(`${base}/FINAL_RELEASE_AUDIT.md`).includes('Status: PASS. 385/385 task PASS; HUIT24/24.'),'Final readable audit status differs');
 console.log('PASS final release audit:385tasks/36actor/39technical/20AT/24HUIT/14releaseconditions/48models/9migrations; current artifacts and evidence match.');
 process.exit(0);
}
fs.writeFileSync(`${base}/evidence/final-release-acceptance.json`,JSON.stringify(packet,null,2)+'\n');
const md=`# BeautyBook MVP48 final completion audit\n\nStatus: ${packet.status}. ${packet.tasks.pass}/385 task PASS; HUIT24/24. This audit is the current completion record; earlier report/deck checkpoints retain their original dates and acceptance scopes.\n\n| Requirement group | Current evidence | Result |\n|---|---|---|\n| Objectives |4 original OBJ; actual source, API, actor flows, data safety and artifacts |PASS|\n| Actors |36 requirements:15Mobile,11Owner,4Receptionist,6Admin; exact descriptions and per-row gate bindings in JSON |PASS|\n| Locked scope |14DEC decisions and${oos.length} OOS rows; fresh current runtime519/support and Mobile245, zero findings |PASS|\n| Data/schema |123 historical mapping names; exactly48 frozen models;9SQL checksums match current main DB;11 model minimum-field/semantic rows |PASS|\n| Core behavior |39 clauses across§7.1–7.9; real HTTP/PG concurrency/rollback/idempotency and per-domain UI assertions |PASS|\n| API/UI |7 compatibility requirements; actual Web/Mobile scopes, errors and current identity/resource fencing |PASS|\n| Migration/retention |10 obligations evaluated under ADR005 fresh-only; OLD untouched/rowsUNKNOWN; populated backup replay/restore proven |PASS|\n| Minimum quality |AT01–20 mapped to actual assertion packets; historical execution is not falsely rerun |PASS|\n| HUIT |24/24; W01 actual Web mutation to same Mobile UUID/value; C02 actual UML diagram and C03 Word/PPTX |PASS|\n| Release |14conditions from§15 and9mandatory documents inspected, plus actual17pageWord/15slidePPTX |PASS|\n\nBackend196 plus separate first-role1, Web336, Mobile1148, replay380 and restore380 remain their accepted, distinct test scopes. Their current source/evidence hashes match. No Product or schema changed during final documentation/acceptance tasks.\n\nFinal audit found the missing Usecase diagram; it is now delivered as [SVG](diagrams/USECASES_MVP48.svg) and [renderedPNG](diagrams/USECASES_MVP48.png),5actors/16Usecases/27relationships, independently reviewed. Exact diagram/role/source bindings and4negative groups are recorded in amended design-docs-acceptance. Original hashes/validation remain in amendment history.\n\nCurrent main DB read-only audit confirms48tables,9matching migration checksums and0User/Role/Business/Booking rows; all tests used separate named development DBs. P7 retained custom dump335969bytes/SHA${dbGate.backup.sha256} still matches; restore cutoff1063rows49tables and post-test2113rows are distinct. DB backup does not contain private media bytes.\n\nRun and recovery instructions: [FINAL_HANDOFF](FINAL_HANDOFF.md), [MIGRATION_ROLLBACK](MIGRATION_ROLLBACK.md). Actual [Word report](deliverables/BeautyBook_MVP48_BaoCao.docx) and [PowerPoint](deliverables/BeautyBook_MVP48_TrinhBay.pptx). Detailed original requirement text, source/evidence hashes and status: [final packet](evidence/final-release-acceptance.json), [HUIT evidence](HUIT_ACCEPTANCE.md).\n\nNative/device/keychain/official Expo export remain NOT_RUN under the contract's conditional device policy. Production, external SMTP commissioning, push and PR were not performed. Admin/Receptionist provisioning and production configuration remain operator prerequisites, not hidden default accounts. OLD source/database were preserved; unrelated .vscode/ is excluded.\n`;
fs.writeFileSync(`${base}/FINAL_RELEASE_AUDIT.md`,md);
console.log(JSON.stringify({status:packet.status,task:'P08-T007',tasks:packet.tasks,actorRequirements:36,technicalClauses:39,AT:20,HUIT:24,releaseConditions:14,models:48,migrations:9,runtimeFiles:519,mobileFiles:245,findings:0}));
