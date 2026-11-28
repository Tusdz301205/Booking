import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import layout from '../layout.cjs';
const resolve=p=>layout.workspacePath(process.cwd(),p);
const base='docs/beautybook-mvp48/',read=p=>JSON.parse(fs.readFileSync(resolve(p))),hash=p=>createHash('sha256').update(fs.readFileSync(resolve(p))).digest('hex'),r=read(base+'evidence/implementation-reference.json'),state=read(base+'SCHEMA_STATE.json'),target=read(base+'evidence/baseline.json').targetModels;
assert.equal(hash(state.path),state.frozenSha256);assert.deepEqual(r.models.map(m=>m.name).sort(),[...target].sort());assert.equal(r.models.length,48);assert.equal(r.foreignKeys.length,115);assert.equal(r.routes.length,191);assert.equal(new Set(r.routes.map(x=>x.method+' '+x.path)).size,191);
for(const p of r.sources)assert.equal(hash(p.path),p.sha256,p.path);
const api=fs.readFileSync(base+'API_REFERENCE_MVP48.md','utf8'),erd=fs.readFileSync(base+'ERD_MVP48.md','utf8'),esc=s=>String(s).replaceAll('|','\\|');
export function verifyRouteRows(text,routes){for(const route of routes){const rows=text.split('\n').filter(l=>l.startsWith('| '+route.method+' | `'+route.path+'` |'));assert.equal(rows.length,1,route.path);assert.ok(rows[0].includes(route.file+':'+route.line),route.path+' source');assert.ok(rows[0].includes(route.controller+'.'+route.handler),route.path+' handler');for(const p of route.parameters)assert.ok(rows[0].includes(esc(p.name+': '+p.type)),route.path+' parameter');}}
export function verifyModelBlocks(text,models){for(const m of models){const section=text.split('\n## '+m.name+'\n')[1]?.split('\n## ')[0];assert.ok(section,m.name);const block=section.match(/```prisma\n([\s\S]*?)\n```/)?.[1];const expected='model '+m.name+' {\n'+m.fields.map(f=>'  '+f.definition).join('\n')+'\n'+m.constraints.map(x=>'  '+x).join('\n')+'\n}';assert.equal(block,expected,m.name+' exact fields/constraints');}}
export function verifyEdges(text,foreignKeys,models){const names=new Map(models.map(m=>[m.table,m.name]));const expected=foreignKeys.map(f=>names.get(f.table)+' -->|"'+f.columns.replaceAll('"','')+'"| '+names.get(f.parent)).sort(),actual=text.split('\n').filter(l=>l.includes(' -->|')).map(l=>l.trim()).sort();assert.deepEqual(actual,expected,'Complete physical FK edge multiset');assert.ok(!text.includes('||--o{'));}
verifyRouteRows(api,r.routes);verifyModelBlocks(erd,r.models);verifyEdges(erd,r.foreignKeys,r.models);
const frozenSql=fs.readFileSync('prisma/migrations/202610160001_initial48/migration.sql','utf8'),expectedFks=[...frozenSql.matchAll(/ALTER TABLE "([a-z_]+)" ADD CONSTRAINT "([a-z_]+)" FOREIGN KEY \(([^)]+)\) REFERENCES "([a-z_]+)"\(([^)]+)\)/g)].map(m=>({table:m[1],name:m[2],columns:m[3],parent:m[4],parentColumns:m[5]}));assert.deepEqual(r.foreignKeys,expectedFks);
for(const name of ['SubmitBody','EmptyBody']){assert.ok(r.classes.some(c=>c.name===name&&!c.fields.length));assert.ok(api.includes('### '+name+'\n'));}for(const c of r.classes.filter(c=>r.routes.some(r=>r.parameters.some(p=>p.type===c.name))||c.file.includes('/dto/')||c.fields.some(f=>f.decorators.some(d=>/^(Is|Min|Max|Validate|Array|Type|Transform)/.test(d)))))for(const f of c.fields.filter(f=>f.initializer!==null))assert.ok(api.includes('`'+esc(f.initializer)+'`'),c.name+'.'+f.name);
for(const name of ['USECASES_MVP48.md','CLASS_DESIGN_MVP48.md','API_SCOPE.md']){const doc=fs.readFileSync(base+name,'utf8');for(const match of doc.matchAll(/\b([\w-]+\.json)\b/g)){const file=base+(match[1]==='USECASE_RELATIONS.json'?'diagrams/':'evidence/')+match[1];if(!['package.json'].includes(match[1]))assert.ok(fs.existsSync(file),name+' missing evidence '+file);}}
export function verifyUsecases(doc,svg,relations){
 const ids=Array.from({length:16},(_,i)=>'UC'+String(i+1).padStart(2,'0'));
 assert.deepEqual([...doc.matchAll(/^\| (UC\d{2}) /gm)].map(m=>m[1]),ids,'16 current Usecase flow rows');
 assert.ok(doc.includes('](diagrams/USECASES_MVP48.png)')&&doc.includes('(diagrams/USECASES_MVP48.svg)'),'Usecase diagram must be delivered and linked');
 assert.ok(svg.includes('id="system-boundary"'),'Actual UML system boundary missing');
 assert.deepEqual([...svg.matchAll(/<g id="(UC\d{2})" data-usecase="\1"><ellipse /g)].map(m=>m[1]),ids,'16 actual Usecase ellipses');
 const expected={Customer:['UC01','UC04','UC05','UC06','UC07','UC09','UC10','UC11','UC13','UC16'],Owner:['UC01','UC02','UC03','UC08','UC10','UC12','UC13','UC14'],Receptionist:['UC01','UC08','UC10','UC13'],Admin:['UC01','UC02','UC13','UC15'],Guest:['UC04']};
 const actors=Object.keys(expected).sort();
 assert.deepEqual([...svg.matchAll(/<g id="actor-([A-Za-z]+)" data-actor="\1"/g)].map(m=>m[1]).sort(),actors,'Only five concrete actors, no Staff account');
 const edges=[...svg.matchAll(/<path id="([A-Za-z]+-UC\d{2})" data-actor="([A-Za-z]+)" data-usecase="(UC\d{2})"/g)].map(m=>{assert.equal(m[1],m[2]+'-'+m[3]);return m[1];}).sort();
 assert.deepEqual(edges,Object.entries(expected).flatMap(([a,list])=>list.map(id=>a+'-'+id)).sort(),'Exact primary actor relationships');
 assert.equal(relations.associations,27);assert.deepEqual([...relations.actors].sort(),actors);
 assert.deepEqual(relations.usecases.map(u=>u.id),ids);
 assert.deepEqual(relations.usecases.flatMap(u=>u.actors.map(a=>a+'-'+u.id)).sort(),edges);
 assert.ok(svg.includes('Only Owner completes Booking')&&svg.includes('Owner submits / Admin reviews')&&svg.includes('Customer requests / salon reviews'),'Grouped command-role restrictions must remain explicit');
}
verifyUsecases(fs.readFileSync(base+'USECASES_MVP48.md','utf8'),fs.readFileSync(base+'diagrams/USECASES_MVP48.svg','utf8'),read(base+'diagrams/USECASE_RELATIONS.json'));
assert.ok(fs.readFileSync('docs/IMPLEMENTATION_CONTRACT.md').equals(fs.readFileSync(base+'IMPLEMENTATION_CONTRACT.md')));
console.log('PASS implementation reference:48models/115FKneutraledges/191expandedroutes/125sourcehashes/emptyDTOs/defaults/fielddefinitions/Usecase5actors16ellipses27associations/currentevidencelinks/frozencontract.');
