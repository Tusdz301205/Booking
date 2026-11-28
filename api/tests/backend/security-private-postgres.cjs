// Creates a fresh cluster per run; does not read .env or accept a user database.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),net=require('node:net'),{randomBytes}=require('node:crypto'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),area=path.join(root,'.local/security-fixes-20261112'),runDir=path.join(area,'pg-'+Date.now()),data=path.join(runDir,'data'),bin='C:/Program Files/PostgreSQL/18/bin',port=55471;
const run=(file,args,env=process.env)=>new Promise((resolve,reject)=>{const daemon=path.basename(file)==='pg_ctl.exe',p=spawn(file,args,{cwd:root,env,windowsHide:true,stdio:daemon?'ignore':['ignore','pipe','pipe']});let output='';p.stdout?.on('data',d=>output+=d);p.stderr?.on('data',d=>output+=d);p.once('error',reject);p.once('close',code=>resolve({code,output}));});
(async()=>{
 const free=net.createServer();await new Promise((resolve,reject)=>{free.once('error',reject);free.listen(port,'127.0.0.1',resolve);});await new Promise(r=>free.close(r));
 assert(data.startsWith(area+path.sep));assert.equal(fs.existsSync(data),false);fs.mkdirSync(runDir,{recursive:true});
 const password=randomBytes(32).toString('hex'),pw=path.join(runDir,'password');fs.writeFileSync(pw,password,{mode:0o600});
 const url='postgresql://glowme_security_test:'+password+'@127.0.0.1:'+port+'/postgres',env={...process.env,GLOWME_SECURITY_TEST_DB_URL:url,GLOWME_SECURITY_BUILD_DIR:path.join(area,'dist')};let started=false;
 try{
  const build=await run(process.execPath,['node_modules/typescript/bin/tsc','-p','tsconfig.json','--outDir',path.join(area,'dist')]);fs.writeFileSync(path.join(area,'api-build.log'),build.output);assert.equal(build.code,0,'Security test build failed');
  let r=await run(path.join(bin,'initdb.exe'),['-D',data,'-U','glowme_security_test','--pwfile='+pw,'--auth=scram-sha-256','--encoding=UTF8','--locale=C','--no-instructions']);fs.writeFileSync(path.join(runDir,'init.log'),r.output);assert.equal(r.code,0,'Private initdb failed');
  r=await run(path.join(bin,'pg_ctl.exe'),['-D',data,'-l',path.join(runDir,'postgres.log'),'-o','-h 127.0.0.1 -p '+port+' -c timezone=UTC','-w','-t','30','start']);fs.writeFileSync(path.join(runDir,'start.log'),r.output);assert.equal(r.code,0,'Private PostgreSQL start failed (see local start.log)');started=true;
  const config=path.join(area,'integration.prisma.config.ts');fs.writeFileSync(config,"import {defineConfig} from 'prisma/config';\nexport default defineConfig({schema:'../../prisma/schema.prisma',migrations:{path:'../../prisma/migrations'},datasource:{url:process.env.GLOWME_SECURITY_TEST_DB_URL!}});\n");
  r=await run(process.execPath,['node_modules/prisma/build/index.js','migrate','deploy','--config',config],env);fs.writeFileSync(path.join(runDir,'migration.log'),r.output);assert.equal(r.code,0,'Private migrations failed (see local log)');console.log('All migrations applied to the new private test cluster.');
  r=await run(process.execPath,['--test','tests/backend/security-registration.integration.cjs'],env);fs.writeFileSync(path.join(area,'integration-results.txt'),r.output);process.stdout.write(r.output);process.exitCode=r.code;
 }finally{if(started){const r=await run(path.join(bin,'pg_ctl.exe'),['-D',data,'-w','-t','30','-m','fast','stop']);assert.equal(r.code,0,'Private PostgreSQL stop failed');console.log('Private test PostgreSQL stopped.');}}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
