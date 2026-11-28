const {test} = require('node:test'), assert = require('node:assert/strict');
const {EventEmitter} = require('node:events'), {spawn} = require('node:child_process');
const {configuration, runTogether, stopTree} = require('../../tools/absa/start-together.cjs');
const env = {ABSA_SERVICE_TOKEN:'TEST_ONLY_TOKEN_123456789012345', ABSA_WORKER_ENABLED:'true', ABSA_SERVICE_URL:'http://127.0.0.1:8765'};
const tick = () => new Promise(resolve => setImmediate(resolve));
async function until(condition) { for (let n=0;n<100;n++) { if(condition()) return; await tick(); } throw Error('Expected supervisor event missing'); }
function fixture(patch={}) {
  const signals=new EventEmitter(), children=[], killed=[], logs=[], errors=[];
  const options={env, config:{root:process.cwd(),python:process.execPath,cli:'TEST_ONLY_CLI',apiPort:3000,aiPort:8765,expected:{}},signals,
    spawn:(command,args,settings)=>{const c=new EventEmitter();Object.assign(c,{pid:10000+children.length,exitCode:null,signalCode:null});children.push({command,args,settings,child:c});return c;},
    health:async()=>({status:'ready'}),portBusy:async()=>false,delay:async()=>tick(),stopTree:async child=>{killed.push(child);},log:s=>logs.push(s),error:s=>errors.push(s),...patch};
  return {options,signals,children,killed,logs,errors};
}

test('combined startup restricts local endpoints and keeps credentials out of command configuration',()=>{
  const config=configuration(env);assert.equal(config.aiPort,8765);assert.ok(config.cli.endsWith('nest.js'));
  for(const patch of [{ABSA_SERVICE_TOKEN:''},{ABSA_WORKER_ENABLED:'false'},{ABSA_SERVICE_URL:'http://example.invalid:8765'},
    {ABSA_SERVICE_URL:'http://user:password@127.0.0.1:8765'},{ABSA_SERVICE_PORT:'8766'},{PORT:'8765'}]) assert.throws(()=>configuration({...env,...patch}));
});

test('cold startup gates backend on compatible health, forwards secrets only via env and Ctrl+C stops both owned children',async()=>{
  let ready=false;const f=fixture({health:async()=>({status:ready?'ready':'unreachable'})}), done=runTogether(f.options);
  await until(()=>f.children.length===1);assert.ok(f.children[0].args.includes('glowme_ml.service.absa_service'));assert.equal(f.children.length,1);
  ready=true;await until(()=>f.children.length===2);assert.deepEqual(f.children[1].args,['TEST_ONLY_CLI','start','--watch','--preserveWatchOutput','--env-file','.env','--no-shell']);
  for(const c of f.children){assert.equal(c.settings.detached,process.platform!=='win32');assert.equal(c.settings.windowsHide,true);assert.deepEqual(c.settings.stdio,['ignore','pipe','pipe']);assert.equal(c.settings.env.ABSA_SERVICE_TOKEN,env.ABSA_SERVICE_TOKEN);assert.equal(c.args.join(' ').includes(env.ABSA_SERVICE_TOKEN),false);}
  f.signals.emit('SIGINT');assert.equal(await done,0);assert.deepEqual(f.killed,f.children.map(x=>x.child));assert.equal(f.signals.listenerCount('SIGINT'),0);
});

test('reusing a ready model owns/stops only backend; an occupied API port spawns nothing',async()=>{
  const f=fixture(),done=runTogether(f.options);await until(()=>f.children.length===1);assert.equal(f.children[0].command,process.execPath);
  assert.ok(f.logs.some(s=>s.includes('already running')));f.signals.emit('SIGTERM');assert.equal(await done,0);assert.equal(f.killed.length,1);
  const blocked=fixture({portBusy:async port=>port===3000});assert.equal(await runTogether(blocked.options),1);assert.equal(blocked.children.length,0);
});

test('timeout, wrong model, occupied AI port and child startup errors never start backend',async()=>{
  let time=0;const timeout=fixture({health:async()=>({status:'unreachable'}),now:()=>time,delay:async()=>{time+=10;},timeoutMs:20});
  assert.equal(await runTogether(timeout.options),1);assert.equal(timeout.children.length,1);assert.equal(timeout.killed.length,1);
  for(const status of ['incompatible','unauthorized']){const f=fixture({health:async()=>({status})});assert.equal(await runTogether(f.options),1);assert.equal(f.children.length,0);}
  const occupied=fixture({health:async()=>({status:'unreachable'}),portBusy:async port=>port===8765});assert.equal(await runTogether(occupied.options),1);assert.equal(occupied.children.length,0);
  const failed=fixture({health:async()=>({status:'unreachable'})}),done=runTogether(failed.options);await until(()=>failed.children.length===1);failed.children[0].child.emit('error',Error('TEST_ONLY spawn failed'));assert.equal(await done,1);assert.equal(failed.children.length,1);
});

test('unexpected owned child exit stops its sibling, and interrupt during model loading prevents any API launch',async()=>{
  for(const index of [0,1]){let calls=0;const f=fixture({health:async()=>({status:++calls===1?'unreachable':'ready'})}),done=runTogether(f.options);
    await until(()=>f.children.length===2);f.children[index].child.exitCode=1;f.children[index].child.emit('exit',1);await tick();assert.equal(f.errors.length,0,'wait for stderr to drain before reporting exit');f.children[index].child.emit('close',1,null);assert.equal(await done,1);assert.equal(f.killed.length,2);assert.match(f.errors[0],/exit code: 1, signal: none/);}
  const loading=fixture({health:async()=>({status:'unreachable'})}),pending=runTogether(loading.options);await until(()=>loading.children.length===1);loading.signals.emit('SIGINT');assert.equal(await pending,0);assert.equal(loading.children.length,1);
});

test('real process-tree shutdown removes only the spawned parent and its Node grandchild',{timeout:15000},async t=>{
  // Self-expire even if a restricted test environment refuses tree termination.
  const code="const {spawn}=require('child_process');const c=spawn(process.execPath,['-e','setTimeout(()=>process.exit(0),10000)'],{windowsHide:true,stdio:'ignore'});console.log(c.pid);setTimeout(()=>process.exit(0),10000);";
  const parent=spawn(process.execPath,['-e',code],{detached:true,windowsHide:true,stdio:['ignore','pipe','pipe']});
  t.after(()=>stopTree(parent));let output='';const grandchild=await new Promise((resolve,reject)=>{parent.once('error',reject);parent.stdout.on('data',d=>{output+=d;if(output.includes('\n'))resolve(Number(output.trim()));});});assert.ok(Number.isInteger(grandchild)&&grandchild>0);
  await stopTree(parent);for(let n=0;n<100;n++){let live=false;for(const pid of [parent.pid,grandchild])try{process.kill(pid,0);live=true;}catch(e){assert.equal(e.code,'ESRCH');}if(!live)return;await new Promise(r=>setTimeout(r,20));}assert.fail('Owned process tree still running');
});

test('real Nest watcher reaches a synthetic entrypoint and keeps stderr visible without starting API, AI or DB',{timeout:30000},async()=>{
  const fs=require('node:fs'),path=require('node:path');
  const area=path.resolve(__dirname,'../../.local');fs.mkdirSync(area,{recursive:true});
  const directory=fs.mkdtempSync(path.join(area,'absa-watch-test-'));fs.mkdirSync(path.join(directory,'src'));
  fs.writeFileSync(path.join(directory,'nest-cli.json'),JSON.stringify({sourceRoot:'src',compilerOptions:{deleteOutDir:true}}));
  fs.writeFileSync(path.join(directory,'tsconfig.json'),JSON.stringify({compilerOptions:{module:'commonjs',target:'es2022',rootDir:'src',outDir:'dist',skipLibCheck:true,types:['node']},include:['src/**/*.ts']}));
  fs.writeFileSync(path.join(directory,'.env'),'SYNTHETIC_TEST_ONLY=true\n');
  fs.writeFileSync(path.join(directory,'src/main.ts'),"console.error('SYNTHETIC_STDERR_VISIBLE');console.log('SYNTHETIC_WATCHER_READY');setInterval(()=>{},1000);\n");
  let output='',stderr='',resolveReady,rejectReady;
  const ready=new Promise((resolve,reject)=>{resolveReady=resolve;rejectReady=reject;});
  const timeout=setTimeout(()=>rejectReady(Error('Synthetic watcher did not become ready')),20000);
  const f=fixture({config:{root:directory,cli:require.resolve('@nestjs/cli/bin/nest.js'),expected:{},apiPort:3000},spawn:(...args)=>{
    const child=spawn(...args);child.stdout.on('data',data=>{output+=data;if(output.includes('SYNTHETIC_WATCHER_READY'))resolveReady();});child.stderr.on('data',data=>stderr+=data);
    child.on('error',rejectReady);child.on('close',()=>{if(!output.includes('SYNTHETIC_WATCHER_READY'))rejectReady(Error('Watcher exited before entrypoint'));});return child;
  },stopTree});
  const done=runTogether(f.options);
  try{await ready;assert.match(stderr,/SYNTHETIC_STDERR_VISIBLE/);f.signals.emit('SIGINT');assert.equal(await done,0);assert.equal(f.errors.length,0);}
  finally{clearTimeout(timeout);f.signals.emit('SIGINT');await done;}
});
