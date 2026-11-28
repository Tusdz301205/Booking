// Compatibility launcher for the old container-only regression command.
// Compilation is separate (npm run typecheck/build); DB tests require a manifest.
const assert=require('node:assert/strict'),path=require('node:path'),{spawnSync}=require('node:child_process');
const args=process.argv.slice(2),at=args.indexOf('--manifest'),manifest=at<0?undefined:args[at+1];
assert.ok(manifest,'Required: --manifest <isolated manifest>; compilation and CI are documented in docs/regression-testing.md');
assert.ok(!args.includes('--first-registration')&&!args.includes('--clean-install'),'Historical registration/clean-install modes are archived; use the isolated CI workflow');
const selected=args.find(value=>value.startsWith('--test-file='))?.slice('--test-file='.length);
if(selected)assert.match(selected,/^[a-z0-9-]+\.test\.cjs$/);
const root=path.resolve(__dirname,'../..'),result=spawnSync(process.execPath,[path.join(root,'tools/testing/run.cjs'),'--suite','backend','--manifest',manifest,...(selected?['--file',selected]:[])],{cwd:root,env:process.env,stdio:'inherit',windowsHide:true});
if(result.error)throw result.error;process.exitCode=result.status??1;
