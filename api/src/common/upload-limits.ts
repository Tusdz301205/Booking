// Existing upload DTOs accept flat scalar fields only. Bound Multer's field
// parser before DTO validation; nested/array form keys are not part of the API.
export const flatUploadFields = Object.freeze({ fieldNestingDepth: 0, fieldArrayIndexLimit: 0 });
