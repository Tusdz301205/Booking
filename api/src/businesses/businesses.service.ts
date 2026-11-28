import { lockAccountAuthority, lockMutationAuthority, mutationTransaction, requireAccountAuthority, requireMutationAuthority } from '../common/mutation-authority.js';
import { addressKit, type AddressFields, addressFields } from '../locations/addresskit.js';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { lockMediaUpload, requireMediaOwner } from '../media/media-access.js';
import { canStartOwnerOnboarding } from '../auth/owner-onboarding.js';

export interface BusinessInput extends AddressFields {name?:string;slug?:string;description?:string;contactEmail?:string|null;contactPhone?:string|null;serviceFocus?:string|null;legalEntityType?:'ENTERPRISE'|'HOUSEHOLD_BUSINESS'|null;legalName?:string|null;registrationNumber?:string|null;registeredAddress?:string|null}
@Injectable()
export class BusinessesService {
  constructor(private readonly prisma:PrismaService) {}
  async submit(actor:Actor,id:string){
    return mutationTransaction(this.prisma.client,async tx=>{
      await tx.$queryRaw`SELECT id FROM businesses WHERE id=${id}::uuid FOR UPDATE`;
      await lockMutationAuthority(tx,actor,'BUSINESS_OWNER',id);
      const business=await tx.business.findFirst({where:{id,deletedAt:null,owner:{userId:actor.userId}}});
      const grant=await tx.userRole.findFirst({where:{userId:actor.userId,businessId:id,role:{code:'BUSINESS_OWNER'},OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]}});
      if(!business||!grant)throw new NotFoundException('Business not found');
      if(business.status==='PENDING')return business;
      if(!['DRAFT','REJECTED'].includes(business.status))throw new ConflictException('Business cannot be submitted in current state');
      if(!business.legalEntityType||!business.legalName?.trim()||!business.registrationNumber?.trim()||!business.registeredAddress?.trim())throw new ConflictException('Complete legal business information before submission');
      const document=await tx.businessDocument.findFirst({where:{businessId:id,documentType:'BUSINESS_LICENSE',status:{in:['SUBMITTED','APPROVED']},media:{purpose:'LEGAL_DOCUMENT',mimeType:'application/pdf',visibility:'PRIVATE',deletedAt:null,businessId:id}}});
      if(!document)throw new ConflictException('Business registration certificate PDF is required');
      const result=await tx.business.update({where:{id},data:{status:'PENDING',reviewedAt:null,reviewedById:null,reviewNote:null}});
      await tx.auditLog.create({data:{actorId:actor.userId,businessId:id,action:'BUSINESS_SUBMIT',entityType:'Business',entityId:id,metadata:{fromStatus:business.status}}});await requireMutationAuthority(tx,actor,'BUSINESS_OWNER',id);return result;
    });
  }
  async create(actor:Actor,input:BusinessInput & {name:string;address?:string}) {
    if(addressFields.some(k=>input[k]!==undefined)) input={...input,...await addressKit.resolve(input),registeredAddress:await addressKit.format(input)};
    if(!actor.ownerId)throw new ForbiddenException('Owner profile required');
    try{return await mutationTransaction(this.prisma.client,async tx=>{
      await tx.$queryRaw`SELECT id FROM business_owner_profiles WHERE id=${actor.ownerId}::uuid AND user_id=${actor.userId}::uuid FOR UPDATE`;
      await lockAccountAuthority(tx,actor);
      const owner=await tx.businessOwnerProfile.findFirst({where:{id:actor.ownerId!,userId:actor.userId,deletedAt:null},select:{id:true}});
      if(!owner)throw new ForbiddenException('Owner access denied');
      if(!await canStartOwnerOnboarding(tx,actor.userId,owner.id) && !await tx.userRole.findFirst({where:{userId:actor.userId,role:{code:'BUSINESS_OWNER'},business:{ownerId:owner.id,deletedAt:null},OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]}}))throw new ForbiddenException('Owner access denied');
      const {address,...businessInput}=input;
      const business=await tx.business.create({data:{...businessInput,name:input.name,slug:input.slug??'salon-'+randomUUID(),ownerId:actor.ownerId!}});
      await tx.role.createMany({data:[{code:'BUSINESS_OWNER',name:'Business Owner'}],skipDuplicates:true});
      const role=await tx.role.findUniqueOrThrow({where:{code:'BUSINESS_OWNER'}});
      await tx.userRole.create({data:{userId:actor.userId,roleId:role.id,businessId:business.id}});
      await tx.auditLog.create({data:{actorId:actor.userId,businessId:business.id,action:'BUSINESS_CREATE',entityType:'Business',entityId:business.id}});
      if(address){
        const branch=await tx.branch.create({data:{businessId:business.id,name:business.name,address}});
        await tx.auditLog.create({data:{actorId:actor.userId,businessId:business.id,branchId:branch.id,action:'BRANCH_CREATE',entityType:'Branch',entityId:branch.id}});
      }
      await requireAccountAuthority(tx,actor);
      return business;
    });}catch(error){if(error&&typeof error==='object'&&'code'in error&&error.code==='P2002')throw new ConflictException('Business slug already exists');throw error;}
  }

  async list(actor:Actor,page:number,limit:number){
    const ids=actor.grants.filter(g=>g.role==='BUSINESS_OWNER'&&g.businessId).map(g=>g.businessId!);
    const where={id:{in:ids},deletedAt:null};
    const [items,total]=await this.prisma.client.$transaction([this.prisma.client.business.findMany({where,skip:(page-1)*limit,take:limit,orderBy:[{createdAt:'desc'},{id:'asc'}]}),this.prisma.client.business.count({where})]);
    return {items,total,page,limit};
  }

  async get(actor:Actor,id:string){
    const business=await this.prisma.client.business.findFirst({where:{id,deletedAt:null,owner:{userId:actor.userId}}});
    if(!business)throw new NotFoundException('Business not found');return business;
  }

  async update(actor:Actor,id:string,input:BusinessInput,remove=false){
    if(addressFields.some(k=>input[k]!==undefined)) input={...input,...await addressKit.resolve(input),registeredAddress:await addressKit.format(input)};
    try{return await mutationTransaction(this.prisma.client,async tx=>{
      await tx.$queryRaw`SELECT id FROM businesses WHERE id=${id}::uuid FOR UPDATE`;
      await lockMutationAuthority(tx,actor,'BUSINESS_OWNER',id);
      const grant=await tx.userRole.findFirst({where:{userId:actor.userId,businessId:id,role:{code:'BUSINESS_OWNER'},OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]}});
      const current=await tx.business.findFirst({where:{id,deletedAt:null,owner:{userId:actor.userId}}});
      if(!grant||!current)throw new NotFoundException('Business not found');
      if(current.provinceCode&&!input.provinceCode&&input.registeredAddress!==undefined&&input.registeredAddress!==current.registeredAddress)throw new BadRequestException('Use the administrative address selector to change this address');
      if(!remove&&!['DRAFT','REJECTED'].includes(current.status)&&(['legalEntityType','legalName','registrationNumber','registeredAddress','provinceCode','provinceName','wardCode','wardName','addressDetail'] as const).some(field=>input[field]!==undefined&&input[field]!==current[field]))throw new ConflictException('Legal information cannot change during or after review');
      if(remove&&await tx.booking.count({where:{branch:{businessId:id},status:{in:['PENDING','CONFIRMED','CHECKED_IN']}}}))throw new ConflictException('Resolve active bookings before removing business');
      const business=await tx.business.update({where:{id},data:remove?{deletedAt:new Date()}:input});
      await tx.auditLog.create({data:{actorId:actor.userId,businessId:id,action:remove?'BUSINESS_DELETE':'BUSINESS_UPDATE',entityType:'Business',entityId:id}});
      await requireMutationAuthority(tx,actor,'BUSINESS_OWNER',id);
      return business;
    });}catch(error){if(error&&typeof error==='object'&&'code'in error&&error.code==='P2002')throw new ConflictException('Business slug already exists');throw error;}
  }
  async updateLogo(actor:Actor,id:string,mediaId:string|null){
    return mutationTransaction(this.prisma.client,async tx=>{
      await lockMediaUpload(tx,actor,'PROMOTIONAL',id,null);
      const business=await tx.business.findFirst({where:{id,deletedAt:null,owner:{userId:actor.userId}}});
      if(!business)throw new NotFoundException('Business not found');
      if(mediaId){
        await tx.$queryRaw`SELECT id FROM media_files WHERE id=${mediaId}::uuid FOR UPDATE`;
        const media=await tx.mediaFile.findFirst({where:{id:mediaId,businessId:id,branchId:null,purpose:'PROMOTIONAL',deletedAt:null}});
        if(!media||!['image/jpeg','image/png','image/webp'].includes(media.mimeType))throw new BadRequestException('Valid business image is required');
        await tx.business.update({where:{id},data:{logoMediaId:mediaId}});
        await tx.mediaFile.update({where:{id:mediaId},data:{visibility:'PUBLIC'}});
      }else await tx.business.update({where:{id},data:{logoMediaId:null}});
      await tx.auditLog.create({data:{actorId:actor.userId,businessId:id,action:'BUSINESS_LOGO_UPDATE',entityType:'Business',entityId:id,metadata:{mediaId}}});
      await requireMediaOwner(tx,actor,id,null);
      return tx.business.findUniqueOrThrow({where:{id}});
    });
  }
}
