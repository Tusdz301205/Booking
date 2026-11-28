import {BadRequestException,ConflictException,Inject,Injectable,NotFoundException} from '@nestjs/common';
import {PrismaService} from '../prisma/prisma.service.js';
import {Actor} from '../common/tenant-scope.js';
import {lockCustomer} from '../customers/customer-access.js';
import {Prisma} from '../generated/prisma/client.js';
import {MEDIA_STORAGE,R2MediaStorage} from '../media/media-storage.js';
import {inspectMediaContent} from '../media/media-content.js';
import type {UploadFile} from '../media/media.service.js';

@Injectable()
export class ReviewPhotosService {
 constructor(private readonly prisma:PrismaService,@Inject(MEDIA_STORAGE) private readonly storage:R2MediaStorage){}
 private async scope(tx:Prisma.TransactionClient,actor:Actor,bookingId:string){
  const customerId=await lockCustomer(tx,actor);
  await tx.$queryRaw`SELECT id FROM bookings WHERE id=${bookingId}::uuid FOR UPDATE`;
  const booking=await tx.booking.findFirst({where:{id:bookingId,customerId},select:{id:true,status:true,branchId:true,branch:{select:{businessId:true}}}});
  if(!booking)throw new NotFoundException('Booking not found');
  if(booking.status!=='COMPLETED'||await tx.review.findUnique({where:{bookingId},select:{id:true}}))throw new ConflictException('Only an unreviewed completed booking accepts photos');
  if(await tx.reviewPhoto.count({where:{bookingId,reviewId:null}})>=20)throw new BadRequestException('Photo upload limit reached for this booking');
  return booking;
 }
 async upload(actor:Actor,bookingId:string,file:UploadFile|undefined){
  if(!file||!Buffer.isBuffer(file.buffer)||file.size!==file.buffer.length)throw new BadRequestException('One valid image is required');
  const info=inspectMediaContent(file.buffer,file.mimetype,'REVIEW_PHOTO');
  await this.prisma.client.$transaction(tx=>this.scope(tx,actor,bookingId),{isolationLevel:'Serializable',timeout:15000});
  const storageKey=await this.storage.put(file.buffer,info.mimeType);let callbackCompleted=false;
  const project=(photo:{id:string;mediaId:string})=>({...photo,mimeType:info.mimeType,sizeBytes:info.sizeBytes});
  try{return await this.prisma.client.$transaction(async tx=>{
   const booking=await this.scope(tx,actor,bookingId);
   const media=await tx.mediaFile.create({data:{purpose:'REVIEW_PHOTO',businessId:booking.branch.businessId,branchId:booking.branchId,uploaderId:actor.userId,storageKey,mimeType:info.mimeType,sizeBytes:info.sizeBytes,sha256:info.sha256,visibility:'PRIVATE'}});
   const photo=await tx.reviewPhoto.create({data:{bookingId,mediaId:media.id}});
   await tx.auditLog.create({data:{actorId:actor.userId,businessId:booking.branch.businessId,branchId:booking.branchId,action:'REVIEW_PHOTO_UPLOAD',entityType:'ReviewPhoto',entityId:photo.id,metadata:{bookingId,sizeBytes:info.sizeBytes,mimeType:info.mimeType}}});
   await lockCustomer(tx,actor);callbackCompleted=true;return project(photo);
  },{isolationLevel:'Serializable',timeout:15000});}
  catch(error){
   // Preserve bytes if COMMIT outcome is uncertain. A successful read resolves it.
   let existing;try{existing=await this.prisma.client.reviewPhoto.findFirst({where:{media:{storageKey}},select:{id:true,mediaId:true}});}catch{throw error;}
   if(existing)return project(existing);
   if(!callbackCompleted)await this.storage.discardUncommitted(storageKey,info.mimeType);
   throw error;
  }
 }
}
