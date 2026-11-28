// Runner-only failure handling. No Product behavior is changed here.
exports.cleanupAll=async steps=>{
 const failures=[];
 for(const step of steps)try{await step();}catch(error){failures.push(error);}
 if(failures.length)throw new AggregateError(failures,'Customer Web test cleanup failed');
};
exports.bounded=async(promise,label,ms=10000)=>{
 let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(label+' timed out')),ms);})]);}finally{clearTimeout(timer);}
};
// A committed write can lose its response; arm restoration before dispatch.
exports.restorableSetting=(original,write)=>{
 let pending=false;
 return {
  get pending(){return pending;},
  async apply(value){pending=true;return write(value);},
  async restore(){if(!pending)return;const result=await write(original);pending=false;return result;}
 };
};
