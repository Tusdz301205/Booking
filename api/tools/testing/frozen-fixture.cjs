const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto');
// Unit fixtures for historical 48-model verifiers. This never updates the real
// frozen schema/state/evidence and does not assert current 55-model acceptance.
exports.frozenFixture=()=>{
 const api=path.resolve(__dirname,'../..'),root=fs.mkdtempSync(path.join(os.tmpdir(),'glowme-frozen-unit-')),docs='docs/beautybook-mvp48',evidence=JSON.parse(fs.readFileSync(path.join(api,docs,'evidence/implementation-reference.json'),'utf8'));
 const schema=evidence.models.map(m=>'model '+m.name+' {\n'+m.fields.map(f=>'  '+f.definition).join('\n')+'\n'+m.constraints.map(c=>'  '+c).join('\n')+'\n}').join('\n\n')+'\n';
 for(const file of ['evidence/source-models.json','evidence/baseline.json','evidence/source-db.json']){fs.mkdirSync(path.dirname(path.join(root,docs,file)),{recursive:true});fs.copyFileSync(path.join(api,docs,file),path.join(root,docs,file));}
 const state=JSON.parse(fs.readFileSync(path.join(api,docs,'SCHEMA_STATE.json'),'utf8'));state.frozenSha256=createHash('sha256').update(schema).digest('hex');state.path='prisma/schema.prisma';
 fs.mkdirSync(path.join(root,'prisma'),{recursive:true});fs.writeFileSync(path.join(root,'prisma/schema.prisma'),schema);fs.writeFileSync(path.join(root,docs,'SCHEMA_STATE.json'),JSON.stringify(state));
 for(const name of fs.readdirSync(path.join(api,'prisma/migrations')).filter(name=>/^20261016/.test(name))){fs.mkdirSync(path.join(root,'prisma/migrations',name),{recursive:true});fs.copyFileSync(path.join(api,'prisma/migrations',name,'migration.sql'),path.join(root,'prisma/migrations',name,'migration.sql'));}
 return{root,schema,cleanup(){if(!root.startsWith(path.join(os.tmpdir(),'glowme-frozen-unit-')))throw Error('Invalid fixture path');fs.rmSync(root,{recursive:true,force:true});}};
};
