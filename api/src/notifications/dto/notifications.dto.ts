import { IsIn, IsOptional } from 'class-validator';
import { GalleryQuery } from '../../media/dto/gallery.dto.js';
export class NotificationsQuery extends GalleryQuery {
  @IsOptional() @IsIn(['all', 'unread', 'read']) state: 'all' | 'unread' | 'read' = 'all';
  @IsOptional() @IsIn(['true', 'false']) unreadOnly?: 'true' | 'false';
}
