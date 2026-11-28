const {test}=require('node:test'),assert=require('node:assert/strict'),{load}=require('./source-harness.cjs');
test('original category illustration registry preserves Vietnamese matching precedence and unknown fallback',()=>{
 const files=['hair.webp','hair-men.jpg','hair-removal.jpg','nails.webp','gel-polish.jpg','skin.webp','spa.webp'],mocks=Object.fromEntries(files.map((file,n)=>['../../assets/illustrations/'+file,n+1])),{categoryArt}=load('src/components/categoryArt.ts',{mocks});for(const [name,index]of [['CẮT TÓC NAM',2],['Tóc nữ',1],['Gội dưỡng tóc',1],['Triệt lông',3],['Sơn gel',5],['Chăm sóc móng',4],['Facial skin',6],['Massage body',7]])assert.equal(categoryArt(name),index);assert.equal(categoryArt('TEST ONLY unknown 123'),null);assert.equal(categoryArt(''),null);
});
