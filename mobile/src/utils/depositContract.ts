export type DepositQuote = Readonly<{quote:string;connectionId:string;environment:'test'|'live';bankCode:string;accountName:string;totalVnd:string;depositVnd:string;remainingVnd:string;rateBps:3000;cancellationHours:number}>;
export function parseDepositQuote(raw:unknown):DepositQuote|undefined {
  if(raw===undefined)return undefined;
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Thông tin cọc chưa hợp lệ.');
  const r=raw as Record<string,unknown>;
  const text=(key:string,max:number)=>{const s=r[key];if(typeof s!=='string'||!s||s.length>max||/[\u0000-\u001f]/.test(s))throw new Error('Thông tin cọc chưa hợp lệ.');return s;};
  const quote=text('quote',64),connectionId=text('connectionId',36),environment=r.environment;
  if(!/^[a-f0-9]{64}$/.test(quote)||!/^[a-f0-9-]{36}$/i.test(connectionId)||environment!=='test'&&environment!=='live'||r.rateBps!==3000||!Number.isSafeInteger(r.cancellationHours)||Number(r.cancellationHours)<0)throw new Error('Điều kiện cọc chưa hợp lệ.');
  const amount=(key:string)=>{const s=text(key,13);if(!/^(0|[1-9][0-9]*)$/.test(s))throw new Error('Số tiền cọc chưa hợp lệ.');return s;};
  const totalVnd=amount('totalVnd'),depositVnd=amount('depositVnd'),remainingVnd=amount('remainingVnd');
  if(BigInt(totalVnd)>1000000000000n||BigInt(depositVnd)<=0n||BigInt(totalVnd)!==BigInt(depositVnd)+BigInt(remainingVnd)||BigInt(depositVnd)!==(BigInt(totalVnd)*3n+9n)/10n)throw new Error('Tổng tiền cọc chưa khớp.');
  return Object.freeze({quote,connectionId,environment,bankCode:text('bankCode',32),accountName:text('accountName',120),totalVnd,depositVnd,remainingVnd,rateBps:3000,cancellationHours:Number(r.cancellationHours)});
}
