// Seed-only annotations stay in stored data; genuine review feedback remains visible.
export function visibleReviewNote(value){
 if(typeof value!=='string')return '';
 return value.split(/\r?\n/).filter(line=>!/(?:\bfictional\b|\bdevelopment\b|\bshowcase\b|hư cấu|môi trường phát triển)/iu.test(line)).join('\n').trim();
}
