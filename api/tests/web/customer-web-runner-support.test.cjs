const {test}=require('node:test'),assert=require('node:assert/strict'),{cleanupAll,bounded,restorableSetting}=require('./customer-web-runner-support.cjs');
test('cleanup attempts every booking/promotion/session/browser operation despite any earlier rejection and suppresses successful completion',async()=>{
 for(let failing=0;failing<6;failing++){const calls=[];let published=false;await assert.rejects((async()=>{await cleanupAll(Array.from({length:6},(_,i)=>async()=>{calls.push(i);if(i===failing)throw Error('fixture failure '+i);}));published=true;})(),AggregateError);assert.deepEqual(calls,[0,1,2,3,4,5]);assert.equal(published,false);}
});
test('held response waits reject on failure or timeout and always reach cleanup',async()=>{
 let cleaned=false;try{await bounded(Promise.reject(Error('HTTP500 before arrival')),'arrival',20);}catch(e){assert.match(e.message,/HTTP500/);}finally{cleaned=true;}assert.equal(cleaned,true);await assert.rejects(bounded(new Promise(()=>{}),'arrival',10),/arrival timed out/);await assert.rejects(bounded(new Promise(()=>{}),'delivery',10),/delivery timed out/);
});
test('committed policy write with a lost response still restores the original and closes every resource',async()=>{
 const original={rescheduleHours:0,cancellationHours:0};let server={...original},loseAck=true,published=false;const closed=[];
 const setting=restorableSetting(original,async value=>{server={...value};if(loseAck){loseAck=false;throw Error('committed PUT response lost');}return server;});
 await assert.rejects((async()=>{try{await setting.apply({rescheduleHours:24,cancellationHours:24});published=true;}finally{await cleanupAll([()=>setting.restore(),async()=>closed.push('sessions'),async()=>closed.push('browser')]);}})(),/committed PUT/);
 assert.deepEqual(server,original);assert.equal(setting.pending,false);assert.equal(published,false);assert.deepEqual(closed,['sessions','browser']);
});
test('failed restoration remains armed, attempts other cleanup and prevents PASS publication',async()=>{
 let fail=false,published=false;const closed=[];const setting=restorableSetting({hours:0},async value=>{if(fail)throw Error('restore rejected');return value;});await setting.apply({hours:24});fail=true;
 await assert.rejects((async()=>{await cleanupAll([()=>setting.restore(),async()=>closed.push('session'),async()=>closed.push('browser')]);published=true;})(),AggregateError);
 assert.equal(setting.pending,true);assert.equal(published,false);assert.deepEqual(closed,['session','browser']);fail=false;await setting.restore();assert.equal(setting.pending,false);
});
