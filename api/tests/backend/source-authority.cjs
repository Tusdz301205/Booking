// Real authority helper, with SQL constructors but no generated ESM client or connection.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const runtime=require('@prisma/client/runtime/client');
exports.Prisma={sql:runtime.sqltag,join:runtime.join};
const filename=path.resolve(__dirname,'../../src/common/mutation-authority.ts');
const compiled=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2023}}).outputText;
const mod={exports:{}};
vm.runInThisContext('(function(require,module,exports){'+compiled+'\n})',{filename})(id=>id.includes('generated/prisma/client')?{Prisma:exports.Prisma}:require(id),mod,mod.exports);
Object.assign(exports,mod.exports);
