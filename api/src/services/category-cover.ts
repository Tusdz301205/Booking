import type { Prisma } from '../generated/prisma/client.js';

const publicBranch: Prisma.BranchWhereInput = {
  deletedAt: null, status: 'APPROVED', business: { deletedAt: null, status: 'APPROVED' },
  OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }],
};

export const PUBLIC_CATEGORY: Prisma.ServiceCategoryWhereInput = {
  deletedAt: null, business: { deletedAt: null, status: 'APPROVED' },
  service_category: { some: { deletedAt: null, status: 'ACTIVE', isBookable: true, branch: publicBranch } },
};

export const PUBLIC_CATEGORY_COVER: Prisma.MediaFileWhereInput = {
  deletedAt: null, purpose: 'PROMOTIONAL', visibility: 'PUBLIC',
  mimeType: { in: ['image/png', 'image/jpeg', 'image/webp'] },
  OR: [{ branchId: null }, { branch: publicBranch }],
  service_category_coverMedia: { some: PUBLIC_CATEGORY },
};
