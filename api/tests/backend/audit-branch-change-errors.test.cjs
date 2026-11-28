const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const {ConflictException,BadRequestException,HttpException}=require('@nestjs/common');
const mod={exports:{}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../../src/common/api-error.filter.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2023,experimentalDecorators:true}}).outputText,{module:mod,exports:mod.exports,require});
const {ApiErrorFilter,validationException}=mod.exports,plain=value=>JSON.parse(JSON.stringify(value));
function response(error){const seen={};const res={getHeader:()=>null,setHeader:()=>{},status:value=>{seen.status=value;return{json:body=>seen.body=plain(body)};}};new ApiErrorFilter().catch(error,{switchToHttp:()=>({getResponse:()=>res})});return seen;}

test('branch-change conflicts retain only allowlisted codes and server-owned messages',()=>{
 for(const code of ['BRANCH_CHANGE_REVIEW_REQUIRED','BRANCH_CHANGE_PENDING','BRANCH_CHANGE_STALE_BASE','BRANCH_CHANGE_STALE_EVIDENCE','BRANCH_CHANGE_ACTIVE_BOOKINGS','BRANCH_CHANGE_LEGACY_SNAPSHOTS']){
  const seen=response(new ConflictException({code,message:'PRIVATE evidence/credential text',mediaId:'private',sql:'secret'}));
  assert.equal(seen.status,409);assert.equal(seen.body.code,code);assert.doesNotMatch(JSON.stringify(seen.body),/PRIVATE|credential|mediaId|sql|secret/);assert.match(seen.body.requestId,/^[a-f0-9-]{36}$/);
 }
});
test('impact errors expose bounded counts without booking identities or arbitrary nested data',()=>{
 const impact={changesLocation:true,activeBookings:2,legacyBookingsRequiringSnapshot:4,items:[{id:'private',address:'PRIVATE'}],secret:'PRIVATE'};
 const seen=response(new ConflictException({code:'BRANCH_CHANGE_ACTIVE_BOOKINGS',impact}));
 assert.deepEqual(seen.body.impact,{changesLocation:true,activeBookings:2,legacyBookingsRequiringSnapshot:4});assert.doesNotMatch(JSON.stringify(seen.body),/private|PRIVATE|items/);
 for(const invalid of [-1,1.5,Infinity,2147483648,'2'])assert.equal(response(new ConflictException({code:'BRANCH_CHANGE_ACTIVE_BOOKINGS',impact:{...impact,activeBookings:invalid}})).body.impact,undefined);
});
test('unrelated conflicts, errors, parser and validation behavior remain compatible and sanitized',()=>{
 assert.equal(response(new ConflictException({code:'NOT_ALLOWLISTED',message:'PRIVATE'})).body.code,'CONFLICT');
 assert.equal(response(new BadRequestException({code:'BRANCH_CHANGE_PENDING',message:'PRIVATE'})).body.code,'BAD_REQUEST');
 assert.equal(response(new HttpException({code:'BRANCH_CHANGE_PENDING'},500)).body.code,'INTERNAL_ERROR');
 assert.equal(response(Error('PRIVATE DATABASE_URL')).body.code,'INTERNAL_ERROR');
 assert.equal(response({type:'entity.parse.failed',message:'PRIVATE password'}).body.code,'BAD_REQUEST');
 const validation=response(validationException([{property:'address',constraints:{isString:'PRIVATE value'}}]));
 assert.equal(validation.body.code,'VALIDATION_ERROR');assert.deepEqual(validation.body.details,[{field:'address',rule:'isString'}]);assert.doesNotMatch(JSON.stringify(validation.body),/PRIVATE/);
});
