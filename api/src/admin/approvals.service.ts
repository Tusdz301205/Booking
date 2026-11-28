import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { lockMutationAuthority, mutationTransaction, requireMutationAuthority } from '../common/mutation-authority.js';

type Kind='BUSINESS'|'BRANCH';type Status='DRAFT'|'PENDING'|'APPROVED'|'REJECTED';
export interface ReviewDecision {decision:'APPROVE'|'REJECT';expectedUpdatedAt:string;note?:string}
@Injectable()
export class ApprovalsService {
 constructor(private readonly prisma:PrismaService){}
 async list(kind:Kind,status:Status,page:number,limit:number){
  return this.prisma.client.$transaction(async tx=>{
   if(kind==='BUSINESS'){
    const where={status,deletedAt:null},items=await tx.business.findMany({where,select:{id:true,name:true,status:true,createdAt:true,updatedAt:true},take:limit,skip:(page-1)*limit,orderBy:[{createdAt:'asc'},{id:'asc'}]});return {items,total:await tx.business.count({where}),page,limit};
   }
   const where={status,deletedAt:null,business:{deletedAt:null}},items=await tx.branch.findMany({where,select:{id:true,name:true,businessId:true,status:true,createdAt:true,updatedAt:true},take:limit,skip:(page-1)*limit,orderBy:[{createdAt:'asc'},{id:'asc'}]});return {items,total:await tx.branch.count({where}),page,limit};
  },{isolationLevel:'RepeatableRead'});
 }
 async detail(kind:Kind,id:string){
  const docSelect={id:true,documentType:true,status:true,mediaId:true,submittedAt:true,reviewedAt:true,reviewedById:true,reviewNote:true} as const;
  if(kind==='BUSINESS'){
   const business=await this.prisma.client.business.findFirst({where:{id,deletedAt:null}});if(!business)throw new NotFoundException('Business not found');
   const [documents,total]=await this.prisma.client.$transaction([this.prisma.client.businessDocument.findMany({where:{businessId:id},select:docSelect,take:100,orderBy:{documentType:'asc'}}),this.prisma.client.businessDocument.count({where:{businessId:id}})]);return {...business,documents,documentsTotal:total,documentsTruncated:total>documents.length};
  }
  const branch=await this.prisma.client.branch.findFirst({where:{id,deletedAt:null,business:{deletedAt:null}},include:{ward:{include:{province:true}},district:{include:{province:true}}}});if(!branch)throw new NotFoundException('Branch not found');
  const documentWhere={branchId:id,documentType:'BRANCH_REGISTRATION'} as const;
  const [documents,total]=await this.prisma.client.$transaction([this.prisma.client.branchDocument.findMany({where:documentWhere,select:docSelect,take:100,orderBy:{documentType:'asc'}}),this.prisma.client.branchDocument.count({where:documentWhere})]);return {...branch,documents,documentsTotal:total,documentsTruncated:total>documents.length};
 }
 async review(actor:Actor,kind:Kind,id:string,input:ReviewDecision){
  const note=input.note?.trim()||null;if(input.decision==='REJECT'&&!note)throw new BadRequestException('Rejection reason is required');
  const branchRef=kind==='BRANCH'?await this.prisma.client.branch.findUnique({where:{id},select:{businessId:true}}):null;
  if(kind==='BRANCH'&&!branchRef)throw new NotFoundException('Branch not found');
  return mutationTransaction(this.prisma.client,async tx=>{
   const businessId=kind==='BUSINESS'?id:branchRef!.businessId;
   // No Business key changes here; permit Branch-only audit FK KEY SHARE
   // while serializing reviewers before taking a possible child Branch lock.
   await tx.$queryRaw`SELECT id FROM businesses WHERE id=${businessId}::uuid FOR NO KEY UPDATE`;
   if(kind==='BRANCH')await tx.$queryRaw`SELECT id FROM branches WHERE id=${id}::uuid FOR UPDATE`;
   const business=await tx.business.findFirst({where:{id:businessId,deletedAt:null},include:{owner:{select:{userId:true}}}});
   const branch=kind==='BRANCH'?await tx.branch.findFirst({where:{id,deletedAt:null},include:{district:{include:{province:true}},ward:{include:{province:true}}}}):null;
   const target=kind==='BUSINESS'?business:branch;if(!business||!target)throw new NotFoundException('Review target not found');
   await lockMutationAuthority(tx,actor,'PLATFORM_ADMIN',null,[business.owner.userId]);
   const admin=await tx.userRole.findFirst({where:{userId:actor.userId,businessId:null,branchId:null,role:{code:'PLATFORM_ADMIN'},OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]}});
   if(!admin||business.owner.userId===actor.userId)throw new ForbiddenException('Reviewer cannot approve own business');
   if(target.status!=='PENDING'||+target.updatedAt!==+new Date(input.expectedUpdatedAt))throw new ConflictException('Review target changed; reload before reviewing');
   const approved=input.decision==='APPROVE',status=approved?'APPROVED':'REJECTED';
   if(approved&&branch&&(business.status!=='APPROVED'||(branch.district?.province.code!=='HCM'&&branch.ward?.province.code!=='HCM')))throw new ConflictException('Approved parent and HCMC location are required');
   let eligibleIds:string[]=[];
   if(approved){
    const docs=kind==='BUSINESS'
     ?await tx.$queryRaw<{id:string}[]>`SELECT d.id FROM business_documents d JOIN media_files m ON m.id=d.media_id WHERE d.business_id=${id}::uuid AND d.status IN ('SUBMITTED','APPROVED') AND m.business_id=${businessId}::uuid AND m.purpose='LEGAL_DOCUMENT' AND m.visibility='PRIVATE' AND m.deleted_at IS NULL FOR UPDATE OF d FOR SHARE OF m`
     :await tx.$queryRaw<{id:string}[]>`SELECT d.id FROM branch_documents d JOIN media_files m ON m.id=d.media_id WHERE d.branch_id=${id}::uuid AND d.document_type='BRANCH_REGISTRATION' AND d.status IN ('SUBMITTED','APPROVED') AND m.business_id=${businessId}::uuid AND m.branch_id=${id}::uuid AND m.purpose='LEGAL_DOCUMENT' AND m.visibility='PRIVATE' AND m.deleted_at IS NULL FOR UPDATE OF d FOR SHARE OF m`;
    if(!docs.length)throw new ConflictException('Live private legal evidence is required');
    eligibleIds=docs.map(d=>d.id);
   }
   const data={status,reviewedAt:new Date(),reviewedById:actor.userId,reviewNote:note} as const;
   const result=kind==='BUSINESS'?await tx.business.update({where:{id},data}):await tx.branch.update({where:{id},data});
   if(kind==='BUSINESS')await tx.businessDocument.updateMany({where:{businessId:id,status:'SUBMITTED',...(approved?{id:{in:eligibleIds}}:{})},data});
   else await tx.branchDocument.updateMany({where:{branchId:id,documentType:'BRANCH_REGISTRATION',status:'SUBMITTED',...(approved?{id:{in:eligibleIds}}:{})},data});
   await tx.auditLog.create({data:{actorId:actor.userId,businessId,...(kind==='BRANCH'?{branchId:id}:{}),action:kind+'_'+input.decision,entityType:kind==='BUSINESS'?'Business':'Branch',entityId:id,metadata:{fromStatus:'PENDING',toStatus:status}}});
   await tx.notificationOutbox.create({data:{eventType:kind+'_REVIEWED',aggregateId:id,userId:business.owner.userId,dedupeKey:'review:'+id+':'+randomUUID(),payload:{status,reviewNote:note,businessId,...(kind==='BRANCH'?{branchId:id}:{})}}});
   await requireMutationAuthority(tx,actor,'PLATFORM_ADMIN',null);
   return result;
  });
 }
}
