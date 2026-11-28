// Compatibility entrypoint. Historical SQL assertions now run behind the same
// manifest/nonce guard as Backend integration tests; no legacy DB fallback.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),{spawnSync}=require('node:child_process');
const args=process.argv.slice(2),option=key=>{const i=args.indexOf(key);return i<0?undefined:args[i+1];},mode=option('--mode')||'test',suite=option('--suite')||'baseline',manifest=option('--manifest');
assert.equal(mode,'test','Use the explicit isolated preparation tool for migrations; this entrypoint only runs SQL tests');
assert.match(suite,/^[a-z-]+$/);assert.ok(manifest,'Required: --manifest <isolated manifest>; legacy --database defaults are disabled');
assert.ok(fs.existsSync(path.join(__dirname,'../../tests/db',suite+'.test.cjs')));
const result=spawnSync(process.execPath,[path.join(__dirname,'../testing/run.cjs'),'--suite','db','--file',suite+'.test.cjs','--manifest',manifest,...(option('--output')?['--output',option('--output')]:[])],{cwd:path.join(__dirname,'../..'),env:process.env,stdio:'inherit',windowsHide:true});if(result.error)throw result.error;process.exitCode=result.status??1;
