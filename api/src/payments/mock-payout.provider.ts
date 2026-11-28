import {Injectable} from '@nestjs/common';

export type PayoutResult = {success:true;reference:string}|{success:false;errorCode:string};
/** Internal-only adapter. No network call and no bank transaction reference. */
@Injectable()
export class MockPayoutProvider {
 async execute(input:{id:string;amountVnd:bigint;bankSnapshot:unknown}):Promise<PayoutResult>{
  return {success:true,reference:'MOCK-'+input.id};
 }
}
