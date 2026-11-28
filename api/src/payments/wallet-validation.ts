import {BadRequestException} from '@nestjs/common';
export function paymentText(value:unknown,max:number,pattern?:RegExp){if(typeof value!=='string')throw new BadRequestException('Invalid payment field');const s=value.normalize('NFC').trim();if(!s||s.length>max||/[\u0000-\u001f]/.test(s)||pattern&&!pattern.test(s))throw new BadRequestException('Invalid payment field');return s;}
