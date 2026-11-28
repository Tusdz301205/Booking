// API media stays on its configured origin; local authored assets stay on Web.
export function uploadedMediaUrl(value,apiBase=import.meta.env?.VITE_API_BASE||'/api/v1',origin=globalThis.location?.origin){
  if(typeof value!=='string'||!value)return '';
  try{const api=new URL(apiBase,origin),url=new URL(value,api.origin);return ['http:','https:'].includes(url.protocol)?url.href:'';}catch{return '';}
}

export function publicImageSources(value,apiBase=import.meta.env?.VITE_API_BASE||'/api/v1',origin=globalThis.location?.origin){
  if(typeof value!=='string'||!/^\/api\/v1\/media\/public\/[0-9a-f-]{36}$/i.test(value))return null;
  const url=width=>uploadedMediaUrl(value+'/thumbnail?width='+width,apiBase,origin);
  return {src:url(640),srcSet:[320,640,960].map(width=>`${url(width)} ${width}w`).join(', '),sizes:'(max-width: 640px) 100vw, (max-width: 1100px) 50vw, 480px'};
}
