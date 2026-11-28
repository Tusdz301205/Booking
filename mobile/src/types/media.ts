export type GalleryKind = 'business' | 'branch' | 'service' | 'combo' | 'staff';
export type PublicGalleryImage = Readonly<{
  id: string; mediaId: string; sortOrder: number; active: true; imageType: 'PROMOTIONAL';
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; sizeBytes: number; contentUrl: string;
}>;
export type PublicResultPhoto = Readonly<{
  id: string; serviceId: string; mediaId: string; sortOrder: number;
  publishedAt: string; imageType: 'RESULT'; contentUrl: string;
}>;
