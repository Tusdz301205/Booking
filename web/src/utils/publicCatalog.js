const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,MONEY=/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/;
export function publicTarget(id) {if(typeof id!=='string'||!UUID.test(id))throw new Error('Mã nội dung công khai không hợp lệ.');return id;}
export function publicPage(page=1,limit=20) {
  const valid=value=>Number.isInteger(value)||typeof value==='string'&&/^[1-9]\d*$/.test(value);
  if(!valid(page)||!valid(limit)||Number(page)<1||Number(page)>100000||Number(limit)<1||Number(limit)>100)throw new Error('Phân trang nội dung không hợp lệ.');return {page:Number(page),limit:Number(limit)};
}
export function publicPrice(value) {if(typeof value!=='string'||!MONEY.test(value))throw new Error('Giá phải là số không âm, tối đa hai chữ số thập phân.');return value;}
const cents=value=>{const [whole,fraction='']=value.split('.');return BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));};
export function publicExploreQuery(search) {
  const params=new URLSearchParams(search),keys=['serviceQuery','categoryId','districtId','wardId','minPrice','maxPrice','sort','page'];
  for(const key of params.keys())if(!keys.includes(key)||params.getAll(key).length!==1)throw new Error('Bộ lọc khám phá trên đường dẫn không hợp lệ.');
  const query={...publicPage(params.get('page')??1),sort:params.get('sort')||'name'},text=(params.get('serviceQuery')??'').trim();
  if(text.length>160)throw new Error('Từ khóa tìm kiếm tối đa 160 ký tự.');if(text)query.search=text;
  for(const key of ['categoryId','districtId','wardId'])if(params.has(key))query[key]=publicTarget(params.get(key));
  for(const key of ['minPrice','maxPrice'])if(params.has(key)&&params.get(key)!=='')query[key]=publicPrice(params.get(key));
  if(query.minPrice!==undefined&&query.maxPrice!==undefined&&cents(query.minPrice)>cents(query.maxPrice))throw new Error('Giá tối thiểu không được lớn hơn giá tối đa.');
  if(!['name','price-asc','price-desc'].includes(query.sort))throw new Error('Cách sắp xếp không được hỗ trợ.');return query;
}
export function publicExploreSearch(query) {const params=new URLSearchParams();for(const key of ['search','categoryId','districtId','wardId','minPrice','maxPrice','sort','page'])if(query[key]!=null&&query[key]!=='')params.set(key==='search'?'serviceQuery':key,String(query[key]));return params;}
export function publicItem(value,id) {if(!value||value.id!==publicTarget(id))throw new Error('Nội dung trả về không khớp mục đang xem.');return value;}
export function publicPageEnvelope(value,query={page:1,limit:20}) {
  const {page,limit}=publicPage(query.page,query.limit);
  if(!value||!Array.isArray(value.items)||!Number.isSafeInteger(value.total)||value.total<value.items.length||value.page!==page||value.limit!==limit||value.items.length>limit)throw new Error('Phân trang nội dung trả về không hợp lệ.');return value;
}
