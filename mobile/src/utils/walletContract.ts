export type WalletDepositQuote=Readonly<{fundingSource:'SIMULATED_WALLET';quote:string;totalVnd:string;depositVnd:string;remainingVnd:string;rateBps:3000;cancellationHours:number}>;
export function parseWalletDeposit(value:unknown):WalletDepositQuote|undefined {
 if(value===undefined)return undefined;
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Điều kiện cọc ví không hợp lệ.');const r=value as Record<string,unknown>;
 const amount=(key:string)=>{const v=r[key];if(typeof v!=='string'||!/^(0|[1-9][0-9]{0,12})$/.test(v))throw Error('Số tiền cọc không hợp lệ.');return v;};
 const totalVnd=amount('totalVnd'),depositVnd=amount('depositVnd'),remainingVnd=amount('remainingVnd');
 if(r.fundingSource!=='SIMULATED_WALLET'||typeof r.quote!=='string'||!/^[a-f0-9]{64}$/.test(r.quote)||r.rateBps!==3000||!Number.isSafeInteger(r.cancellationHours)||Number(r.cancellationHours)<0||BigInt(totalVnd)>1000000000000n||BigInt(totalVnd)!==BigInt(depositVnd)+BigInt(remainingVnd)||BigInt(depositVnd)!==(BigInt(totalVnd)*3n+9n)/10n)throw Error('Điều kiện cọc ví chưa khớp.');
 return Object.freeze({fundingSource:'SIMULATED_WALLET',quote:r.quote,totalVnd,depositVnd,remainingVnd,rateBps:3000,cancellationHours:Number(r.cancellationHours)});
}
