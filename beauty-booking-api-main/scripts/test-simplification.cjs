const {spawnSync}=require('node:child_process'),fs=require('node:fs');
process.loadEnvFile('.env');
const m=JSON.parse(fs.readFileSync('../report-output/database-simplification/rehearsal.json','utf8'));
const u=new URL(process.env.DATABASE_URL);u.pathname='/'+m.database;
const r=spawnSync(process.execPath,['node_modules/jest/bin/jest.js','--runInBand','src/prisma/database-simplification.integration.spec.ts'],{env:{...process.env,DATABASE_URL:u.toString(),BEAUTYBOOK_SIMPLIFICATION_TEST:'1'},encoding:'utf8',windowsHide:true});
fs.writeFileSync('../report-output/database-simplification/integration.log',(r.stdout||'')+(r.stderr||''));
console.log((r.stdout||'')+(r.stderr||''));if(r.error)console.log(r.error.code);process.exitCode=r.status??1;
