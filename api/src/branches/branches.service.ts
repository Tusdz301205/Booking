import { lockMutationAuthority, mutationTransaction, requireMutationAuthority } from '../common/mutation-authority.js';
import { addressKit, type AddressFields, addressFields, bindAddressWard } from '../locations/addresskit.js';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { Actor } from '../common/tenant-scope.js';

export interface BranchInput extends AddressFields {name?:string;address?:string;contactPhone?:string;description?:string;wardId?:string;registrationType?:'BUSINESS_LOCATION'|'ENTERPRISE_BRANCH'|'EXISTING_REGISTERED_ADDRESS';districtId?:string|null;districtName?:string}
@Injectable()
export class BranchesService {
  constructor(private readonly prisma:PrismaService){}
  async submit(actor:Actor,id:string,confirmed?:boolean){
    return mutationTransaction(this.prisma.client,async tx=>{
      await tx.$queryRaw`SELECT id FROM branches WHERE id=${id}::uuid FOR UPDATE`;
      const branch=await tx.branch.findFirst({where:{id,deletedAt:null,business:{deletedAt:null,owner:{userId:actor.userId}}},include:{business:true,district:{include:{province:true}},ward:{include:{province:true}}}});
      if(branch)await lockMutationAuthority(tx,actor,'BUSINESS_OWNER',branch.businessId);
      if(!branch||!await tx.userRole.findFirst({where:{userId:actor.userId,businessId:branch.businessId,role:{code:'BUSINESS_OWNER'},OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]}}))throw new NotFoundException('Branch not found');
      if(branch.status==='PENDING'){const {business:_business,district:_district,ward:_ward,...result}=branch;return result;}
      if(!['DRAFT','REJECTED'].includes(branch.status))throw new ConflictException('Branch cannot be submitted in current state');
      if(confirmed!==true)throw new BadRequestException('Confirmation is required');
      if(branch.business.status!=='APPROVED'||(branch.ward?.province.code!=='HCM'&&branch.district?.province.code!=='HCM'))throw new ConflictException('Approved business and HCMC location are required');
      if(!branch.contactPhone?.trim()||!branch.registrationType)throw new ConflictException('Branch registration details are required');
      const document=await tx.branchDocument.findFirst({where:{branchId:id,documentType:'BRANCH_REGISTRATION',status:{in:['SUBMITTED','APPROVED']},media:{purpose:'LEGAL_DOCUMENT',mimeType:'application/pdf',visibility:'PRIVATE',deletedAt:null,businessId:branch.businessId,branchId:id}}});
      if(!document)throw new ConflictException('Private legal evidence is required');
      const result=await tx.branch.update({where:{id},data:{status:'PENDING',reviewedAt:null,reviewedById:null,reviewNote:null}});
      await tx.auditLog.create({data:{actorId:actor.userId,businessId:branch.businessId,branchId:id,action:'BRANCH_SUBMIT',entityType:'Branch',entityId:id,metadata:{fromStatus:branch.status}}});await requireMutationAuthority(tx,actor,'BUSINESS_OWNER',branch.businessId);return result;
    });
  }
  private async location(districtId?:string|null){
    if(districtId){const district=await this.prisma.client.district.findUnique({where:{id:districtId},include:{province:true}});if(district?.province.code!=='HCM')throw new BadRequestException('District must belong to Ho Chi Minh City');}
  }
  private async wardLocation(wardId?:string){
    if(wardId){const ward=await this.prisma.client.ward.findUnique({where:{id:wardId},include:{province:true}});if(ward?.province.code!=='HCM')throw new BadRequestException('Ward must belong to Ho Chi Minh City');}
  }
  private async locationName(tx:Prisma.TransactionClient,name:string){
    const normalized=name.trim().replace(/\s+/g,' ').normalize('NFC');
    if(normalized.length<2||normalized.length>120)throw new BadRequestException('Invalid location name');
    const province=await tx.province.findUnique({where:{code:'HCM'},select:{id:true}});
    if(!province)throw new ConflictException('Ho Chi Minh City location catalog is unavailable');
    const existing=await tx.district.findFirst({where:{provinceId:province.id,name:{equals:normalized,mode:'insensitive'}},select:{id:true}});
    if(existing)return existing.id;
    // Keep one catalog row for each manually entered area, even across concurrent submissions.
    const code='manual-'+createHash('sha256').update(normalized.toLocaleLowerCase('vi')).digest('hex').slice(0,24);
    const district=await tx.district.upsert({where:{provinceId_code:{provinceId:province.id,code}},create:{provinceId:province.id,code,name:normalized},update:{},select:{id:true}});
    return district.id;
  }
  async create(actor:Actor,businessId:string,input:BranchInput & {name:string;address:string}){
    if(addressFields.some(k=>input[k]!==undefined)){const a=await addressKit.resolve(input); input={...input,...a,address:await addressKit.format(a),wardId:undefined,districtId:null};}
    if(input.districtName&&input.districtId)throw new BadRequestException('Choose either districtId or districtName');
    await this.location(input.districtId);
    await this.wardLocation(input.wardId);
    return mutationTransaction(this.prisma.client,async tx=>{
      await tx.$queryRaw`SELECT id FROM businesses WHERE id=${businessId}::uuid FOR UPDATE`;
      await lockMutationAuthority(tx,actor,'BUSINESS_OWNER',businessId);
      const business=await tx.business.findFirst({where:{id:businessId,deletedAt:null,owner:{userId:actor.userId}}});
      const grant=await tx.userRole.findFirst({where:{userId:actor.userId,businessId,role:{code:'BUSINESS_OWNER'},OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]}});
      if(!business||!grant)throw new NotFoundException('Business not found');
      if(business.status!=='APPROVED')throw new ConflictException('Business must be approved before creating branches');
      if(addressFields.some(k=>input[k]!==undefined)) input={...input,wardId:await bindAddressWard(tx,input)};
      const {districtName,...fields}=input;
      const districtId=districtName?await this.locationName(tx,districtName):input.districtId;
      const branch=await tx.branch.create({data:{...fields,name:input.name,address:input.address,businessId,districtId},include:{district:{select:{name:true}},ward:{include:{province:true}}}});
      await tx.auditLog.create({data:{actorId:actor.userId,businessId,branchId:branch.id,action:'BRANCH_CREATE',entityType:'Branch',entityId:branch.id}});await requireMutationAuthority(tx,actor,'BUSINESS_OWNER',businessId);return branch;
    });
  }
  async listPrivate(businessId:string,page:number,limit:number){const where={businessId,deletedAt:null};const [items,total]=await this.prisma.client.$transaction([this.prisma.client.branch.findMany({where,take:limit,skip:(page-1)*limit,orderBy:[{createdAt:'desc'},{id:'asc'}],include:{district:{select:{name:true}},ward:{include:{province:true}}}}),this.prisma.client.branch.count({where})]);return {items,total,page,limit};}
  async getPrivate(id:string){const branch=await this.prisma.client.branch.findFirst({where:{id,deletedAt:null,business:{deletedAt:null}},include:{district:{select:{name:true}},ward:{include:{province:true}}}});if(!branch)throw new NotFoundException('Branch not found');return branch;}
  async update(actor:Actor,id:string,input:BranchInput,remove=false){
    if(addressFields.some(k=>input[k]!==undefined)){const a=await addressKit.resolve(input);input={...input,...a,address:await addressKit.format(a),wardId:undefined,districtId:null};}
    if(input.districtName&&input.districtId)throw new BadRequestException('Choose either districtId or districtName');
    await this.location(input.districtId);
    await this.wardLocation(input.wardId);
    return mutationTransaction(this.prisma.client,async tx=>{
      await tx.$queryRaw`SELECT id FROM branches WHERE id=${id}::uuid FOR UPDATE`;
      const branch=await tx.branch.findFirst({where:{id,deletedAt:null,business:{deletedAt:null,owner:{userId:actor.userId}}}});
      if(branch)await lockMutationAuthority(tx,actor,'BUSINESS_OWNER',branch.businessId);
      if(!branch||!await tx.userRole.findFirst({where:{userId:actor.userId,businessId:branch.businessId,role:{code:'BUSINESS_OWNER'},OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]}}))throw new NotFoundException('Branch not found');
      if(remove&&await tx.booking.count({where:{branchId:id,status:{in:['PENDING','CONFIRMED','CHECKED_IN']}}}))throw new ConflictException('Resolve active bookings before removing branch');
      if(input.provinceCode) input={...input,wardId:await bindAddressWard(tx,input)};
      if(branch.provinceCode&&!input.provinceCode&&(input.address!==undefined&&input.address!==branch.address||input.wardId!==undefined&&input.wardId!==branch.wardId))throw new BadRequestException('Use the administrative address selector to change this address');
      const {districtName,...fields}=input;
      const districtId=districtName?await this.locationName(tx,districtName):input.districtId;
      if(!remove&&branch.status==='APPROVED'&&(addressFields.some(k=>input[k]!==undefined&&input[k]!==branch[k])||input.address!==undefined&&input.address!==branch.address||input.wardId!==undefined&&(input.wardId?.toLowerCase()??null)!==(branch.wardId?.toLowerCase()??null)||districtId!==undefined&&(districtId?.toLowerCase()??null)!==(branch.districtId?.toLowerCase()??null)||input.registrationType!==undefined&&input.registrationType!==branch.registrationType))throw new ConflictException({code:'BRANCH_CHANGE_REVIEW_REQUIRED',message:'Approved branch address and registration changes require a separate change request'});
      const result=await tx.branch.update({where:{id},data:remove?{deletedAt:new Date()}:{...fields,...(districtId!==undefined?{districtId}:{})},include:{district:{select:{name:true}},ward:{include:{province:true}}}});
      await tx.auditLog.create({data:{actorId:actor.userId,businessId:branch.businessId,branchId:id,action:remove?'BRANCH_DELETE':'BRANCH_UPDATE',entityType:'Branch',entityId:id}});await requireMutationAuthority(tx,actor,'BUSINESS_OWNER',branch.businessId);return result;
    });
  }
  async publicSearch(query:{page:number;limit:number;search?:string;districtId?:string;wardId?:string;categoryId?:string}){
    const where:Prisma.BranchWhereInput={status:'APPROVED',deletedAt:null,business:{status:'APPROVED',deletedAt:null},
      AND:[{OR:[{district:{province:{code:'HCM'}}},{ward:{province:{code:'HCM'}}}]},
        ...(query.search?[{OR:[{name:{contains:query.search,mode:'insensitive' as const}},{business:{name:{contains:query.search,mode:'insensitive' as const}}}]}]:[])],
      ...(query.districtId?{districtId:query.districtId}:{}),...(query.wardId?{wardId:query.wardId}:{}),
      ...(query.categoryId?{service_branch:{some:{categoryId:query.categoryId,status:'ACTIVE',isBookable:true,deletedAt:null,category:{deletedAt:null}}}}:{})};
    const select={id:true,name:true,address:true,timezone:true,businessId:true,district:{select:{id:true,name:true,code:true}},ward:{select:{id:true,name:true,code:true}},
      business:{select:{id:true,name:true,slug:true,description:true,contactEmail:true,contactPhone:true}}} as const;
    const [items,total]=await this.prisma.client.$transaction([
      this.prisma.client.branch.findMany({where,select,skip:(query.page-1)*query.limit,take:query.limit,orderBy:[{name:'asc'},{id:'asc'}]}),
      this.prisma.client.branch.count({where}),
    ],{isolationLevel:'RepeatableRead'});
    return {items,total,page:query.page,limit:query.limit};
  }
  async publicList(businessId:string,page:number,limit:number){
    const where={businessId,status:'APPROVED' as const,deletedAt:null,business:{status:'APPROVED' as const,deletedAt:null},OR:[{district:{province:{code:'HCM'}}},{ward:{province:{code:'HCM'}}}]};
    const [items,total]=await this.prisma.client.$transaction([this.prisma.client.branch.findMany({where,select:{id:true,name:true,address:true,timezone:true,businessId:true,district:{select:{id:true,name:true,code:true}},ward:{select:{id:true,name:true,code:true}},branch_image_branch:{where:{active:true,media:{deletedAt:null,purpose:'PROMOTIONAL',visibility:'PUBLIC',mimeType:{in:['image/png','image/jpeg','image/webp']}}},orderBy:[{sortOrder:'asc'},{id:'asc'}],take:1,select:{mediaId:true}}},take:limit,skip:(page-1)*limit,orderBy:{id:'asc'}}),this.prisma.client.branch.count({where})],{isolationLevel:'RepeatableRead'});return {items:items.map(({branch_image_branch:images,...item})=>({...item,coverUrl:images[0]?`/api/v1/media/public/${images[0].mediaId}`:null})),total,page,limit};
  }
  async publicGet(id:string){
    const branch=await this.prisma.client.branch.findFirst({where:{id,status:'APPROVED',deletedAt:null,business:{status:'APPROVED',deletedAt:null},OR:[{district:{province:{code:'HCM'}}},{ward:{province:{code:'HCM'}}}]},select:{id:true,name:true,address:true,timezone:true,businessId:true,district:{select:{id:true,name:true,code:true}},ward:{select:{id:true,name:true,code:true,province:{select:{name:true}}}}}});
    if(!branch)throw new NotFoundException('Branch not found');return branch;
  }
}
