// Shared semantic validator. The CLI separately enforces frozen source/evidence hashes.
const check=(condition,message)=>{if(!condition)throw Error(message);};
export function verifyLinkedW01({read,verify,pin,hash,base='docs/beautybook-mvp48',requirement='HUIT-W01'}){
 const json=file=>JSON.parse(read(file)),r={id:requirement},additionalEvidence=[];

  const p=`${base}/evidence/huit-web-mobile.json`,linked=json(p);
  check(linked.status==='PASS'&&linked.task==='P08-T004'&&linked.requirement===r.id&&linked.observations.length===2,'Missing actual linked W01 proof');
  check(linked.webRequests.length===9&&linked.webRequests.every(x=>x.status>=200&&x.status<300),'Web mutation receipts invalid');
  const [before,after]=linked.observations;
  for(const o of linked.observations){
   check(o.resourceId===linked.serviceId&&o.actual.id===linked.serviceId&&o.actual.branchId===linked.branchId&&o.actual.name===o.expected.name&&o.actual.price===o.expected.price,'W01 resource/value mismatch');
   check(o.renderedName&&o.renderedDecimalPrice&&o.requests.length===6&&o.requests.every(x=>x.status===200),'W01 original Mobile display/HTTP proof invalid');
  }
  check(before.expected.name!==after.expected.name&&before.expected.price!==after.expected.price&&after.previousNameAbsent,'W01 must prove changed fields');
  check(Object.values(linked.cleanup).every(x=>x===true),'W01 cleanup missing');
  check(Object.keys(linked.sourceHashes).length===8,'Missing W01 executed source bindings');
  for(const [p,h] of Object.entries(linked.sourceHashes))verify(p,h);
  const auditPath=`${base}/evidence/huit-web-mobile-cleanup.log`,audit=jsonFromAudit(read(auditPath));
  check(audit.database==='mvp48_api_preview_20261016a'&&audit.role==='beautybook_mvp48','W01 audit identity differs');
  for(const key of ['sessionId','serviceId','categoryId'])check(audit[key]===linked[key],'W01 cleanup resource binding differs');
  for(const key of ['session_rows','session_revoked','service_rows','service_soft_removed','category_rows','category_soft_removed'])check(audit[key]===1,'W01 cleanup count differs');
  check(audit.booked_units===0,'W01 fresh fixture unexpectedly purchased');
  const run=JSON.parse(read(`${base}/evidence/huit-web-mobile.log`).trim());
  check(run.status==='PASS'&&run.requirement===r.id&&run.webRequests===9&&run.mobileObservations===2&&run.mobileRequests===12,'W01 runner summary differs');
  for(const file of [p,auditPath,`${base}/evidence/huit-web-mobile.log`]){verify(file,hash(file));additionalEvidence.push(pin(file));}
 return additionalEvidence;
}
function jsonFromAudit(text){const lines=text.trim().split(/\r?\n/);check(lines[0]==='BEGIN'&&lines.at(-1)==='ROLLBACK','Cleanup must be readonly transaction');return JSON.parse(lines.find(l=>l.startsWith('{')));}
