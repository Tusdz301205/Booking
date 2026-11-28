import { apiRequest, assertApiSessionCurrent, captureApiSession, getApiSession, withQuery } from './client';
import {customerCan} from '../utils/customerSession';
import {ApiError} from '../utils/requestError';
import {withRequestDeadline} from '../utils/requestDeadline';
import { catalogId, record, requiredText, integer, invalidCatalog } from '../utils/catalogContract';
import { reviewPhotoFile, type ReviewPhotoFile } from './reviewPhotos';
export type ChatMessage = Readonly<{ id: string; conversationId: string; sequence: number; fromBranch: boolean; body: string | null; sender: { fullName: string }; createdAt: string; attachment: { id: string; mimeType: string; sizeBytes: number } | null; booking: { id: string; bookingCode: string; startAt: string; status: string } | null }>;
export type ChatConversation = Readonly<{ id: string; title: string; branchName: string; unreadCount: number; lastMessageAt: string | null; lastMessage: ChatMessage | null }>;
export type ChatThread = Readonly<{ id: string; title: string; canSend: boolean; peerReadSequence: number; lastSequence: number; items: ChatMessage[]; hasMore: boolean }>;
export type ChatSend = { clientMessageId: string; body?: string; attachmentId?: string; bookingId?: string };
const base='/chat/customer/conversations';
const permitted=()=>{if(!customerCan(getApiSession(),'customer.booking'))throw new ApiError('Quyền trò chuyện đã thay đổi. Vui lòng đăng nhập lại.',403);};
async function chatRequest<T>(path:string,init:RequestInit={},responseType:'json'|'blob'='json'):Promise<T>{const lease=captureApiSession();permitted();const result=await withRequestDeadline(signal=>apiRequest<T>(path,{...init,signal},'customer.booking',responseType),init.signal);assertApiSessionCurrent(lease);permitted();return result;}

const instant=(v:unknown)=>{if(typeof v!=='string'||!Number.isFinite(Date.parse(v)))invalidCatalog();return v as string;};
function message(value:unknown):ChatMessage {
 const r=record(value);if(typeof r.fromBranch!=='boolean'||r.body!==null&&typeof r.body!=='string')invalidCatalog();
 const sender=record(r.sender),a=r.attachment==null?null:record(r.attachment),b=r.booking==null?null:record(r.booking);
 if(a&&!['image/jpeg','image/png','image/webp'].includes(String(a.mimeType)))invalidCatalog();
 return {id:catalogId(r.id),conversationId:catalogId(r.conversationId),sequence:integer(r.sequence,1,2147483647),fromBranch:r.fromBranch as boolean,body:r.body as string|null,sender:{fullName:requiredText(sender.fullName,500)},createdAt:instant(r.createdAt),attachment:a?{id:catalogId(a.id),mimeType:a.mimeType as string,sizeBytes:integer(a.sizeBytes,1,8*1024*1024)}:null,booking:b?{id:catalogId(b.id),bookingCode:requiredText(b.bookingCode,200),startAt:instant(b.startAt),status:requiredText(b.status,50)}:null};
}
export const chatApi={
 open:async(bookingId:string)=>{const r=record(await chatRequest(base,{method:'POST',body:JSON.stringify({bookingId:catalogId(bookingId,400)})}));return catalogId(r.id);},
 list:async(page=1,signal?:AbortSignal)=>{const r=record(await chatRequest(withQuery(base,{page,limit:20}),{signal}));if(!Array.isArray(r.items))invalidCatalog();return {total:integer(r.total,0,2147483647),items:(r.items as unknown[]).map(value=>{const c=record(value);return {id:catalogId(c.id),title:requiredText(c.title,500),branchName:requiredText(c.branchName,500),unreadCount:integer(c.unreadCount,0,2147483647),lastMessageAt:c.lastMessageAt==null?null:instant(c.lastMessageAt),lastMessage:c.lastMessage?message(c.lastMessage):null} as ChatConversation;})};},
 messages:async(id:string,query:{before?:number;after?:number}={},signal?:AbortSignal):Promise<ChatThread>=>{const r=record(await chatRequest(withQuery(`${base}/${catalogId(id,400)}/messages`,query),{signal}));if(r.id!==id||!Array.isArray(r.items)||typeof r.hasMore!=='boolean'||typeof r.canSend!=='boolean')invalidCatalog();const items=(r.items as unknown[]).map(message);if(items.length>50||items.some((m,i)=>m.conversationId!==id||i>0&&m.sequence<=items[i-1].sequence))invalidCatalog();return {id,title:requiredText(r.title,500),canSend:r.canSend as boolean,peerReadSequence:integer(r.peerReadSequence,0,2147483647),lastSequence:integer(r.lastSequence,0,2147483647),items,hasMore:r.hasMore as boolean};},
 send:async(id:string,body:ChatSend)=>{const raw=await chatRequest(`${base}/${catalogId(id,400)}/messages`,{method:'POST',body:JSON.stringify(body)}),row=record(raw),m=message(raw);if(m.conversationId!==id||m.fromBranch||row.clientMessageId!==body.clientMessageId||m.body!==(body.body?.trim()||null)||m.attachment?.id!==body.attachmentId||m.booking?.id!==body.bookingId)invalidCatalog();return m;},
 read:(id:string,sequence:number)=>chatRequest(`${base}/${catalogId(id,400)}/read`,{method:'POST',body:JSON.stringify({sequence})}),
 upload:async(id:string,file:ReviewPhotoFile)=>{const checked=reviewPhotoFile(file),form=new FormData();form.append('file',{uri:checked.uri,name:checked.name,type:checked.mimeType} as unknown as Blob);const r=record(await chatRequest(`${base}/${catalogId(id,400)}/images`,{method:'POST',body:form}));return catalogId(r.id);},
 image:async(id:string,imageId:string)=>{const lease=captureApiSession(),blob=await chatRequest<Blob>(`${base}/${catalogId(id,400)}/images/${catalogId(imageId,400)}`,{},'blob');assertApiSessionCurrent(lease);if(blob.size>8*1024*1024)invalidCatalog();return new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(Error('Chưa đọc được ảnh.'));reader.onloadend=()=>{try{assertApiSessionCurrent(lease);permitted();if(typeof reader.result!=='string'||!reader.result.startsWith('data:image/'))invalidCatalog();resolve(reader.result as string);}catch(e){reject(e);}};reader.readAsDataURL(blob);});},
};
