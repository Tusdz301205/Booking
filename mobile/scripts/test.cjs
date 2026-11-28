const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const candidates=[process.env.GLOWME_API_ROOT,path.resolve(__dirname,'../../api'),path.resolve(__dirname,'../../../Backend/beauty-booking-api')].filter(Boolean);
const api=candidates.find(root=>fs.existsSync(path.join(root,'tools/testing/run.cjs')));if(!api)throw Error('Set GLOWME_API_ROOT to the API repository');
const result=spawnSync(process.execPath,[path.join(api,'tools/testing/run.cjs'),...process.argv.slice(2)],{cwd:api,env:process.env,stdio:'inherit',windowsHide:true});if(result.error)throw result.error;process.exitCode=result.status??1;
