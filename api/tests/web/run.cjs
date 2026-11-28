const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process'),root=path.resolve(__dirname,'../..'),web=require('../workspace.cjs').webPath();
const files=fs.readdirSync(__dirname).filter(file=>file.endsWith('.test.cjs')).sort().map(file=>path.join(__dirname,file));files.push(path.join(web,'src/utils/authScope.test.js'),path.join(web,'src/utils/sessionGeneration.test.js'));
const result=spawnSync(process.execPath,['--test',...files],{cwd:root,stdio:'inherit'});if(result.error)throw result.error;process.exitCode=result.status??1;
