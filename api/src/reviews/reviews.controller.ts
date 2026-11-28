import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Post, Query, Req,UploadedFile,UseInterceptors,UseGuards } from '@nestjs/common';
import {FileInterceptor} from '@nestjs/platform-express';
import { flatUploadFields } from '../common/upload-limits.js';
import {Throttle,ThrottlerGuard} from '@nestjs/throttler';
import {ReviewPhotosService} from './review-photos.service.js';
import {MEDIA_STORAGE,R2MediaStorage} from '../media/media-storage.js';
import type {UploadFile} from '../media/media.service.js';
import { Actor } from '../common/tenant-scope.js';
import { Public, RequirePermission } from '../common/permissions.js';
import { BookingReaderService } from '../bookings/booking-reader.service.js';
import { CreateReview } from './dto/reviews.dto.js';
import { ReviewsService } from './reviews.service.js';
import { ReviewReaderService } from './review-reader.service.js';
import { ManageReviewQuery, ReviewPageQuery } from './dto/review-read.dto.js';
import { AbsaModule } from './absa/absa.module.js';
@Controller('reviews')
@RequirePermission('customer.review')
class ReviewsController {
  constructor(private readonly reviews: ReviewsService, private readonly reader: ReviewReaderService,private readonly photos:ReviewPhotosService) {}
  @Post('booking/:bookingId/photos')
  @UseGuards(ThrottlerGuard) @Throttle({default:{ttl:60000,limit:30}})
  @UseInterceptors(FileInterceptor('file',{limits:{...flatUploadFields,fileSize:8*1024*1024,files:1,fields:0,parts:2}}))
  uploadPhoto(@Req() req:{actor:Actor},@Param('bookingId',ParseUUIDPipe) bookingId:string,@UploadedFile() file:UploadFile|undefined){return this.photos.upload(req.actor,bookingId,file);}
  @Get('business/:id') @Public() business(@Param('id', ParseUUIDPipe) id: string, @Query() query: ReviewPageQuery) { return this.reader.publicList('BUSINESS', id, query); }
  @Get('service/:id') @Public() service(@Param('id', ParseUUIDPipe) id: string, @Query() query: ReviewPageQuery) { return this.reader.publicList('SERVICE', id, query); }
  @Get(['staff/:id', 'public/staff/:id']) @Public() staff(@Param('id', ParseUUIDPipe) id: string, @Query() query: ReviewPageQuery) { return this.reader.publicList('STAFF', id, query); }
  @Get('manage') @RequirePermission('account.self') manage(@Req() req: { actor: Actor }, @Query() query: ManageReviewQuery) { return this.reader.manage(req.actor, query); }
  @Post() create(@Req() req: { actor: Actor }, @Body() body: CreateReview) { return this.reviews.create(req.actor, body); }
  @Get('booking/:bookingId') own(@Req() req: { actor: Actor }, @Param('bookingId', ParseUUIDPipe) bookingId: string) { return this.reviews.ownBooking(req.actor, bookingId); }
}
@Module({ imports: [AbsaModule], controllers: [ReviewsController], providers: [ReviewsService, BookingReaderService, ReviewReaderService,ReviewPhotosService,{provide:MEDIA_STORAGE,useFactory:()=>new R2MediaStorage()}] })
export class ReviewsModule {}
