// Publish preparation only. Git commits/pushes remain explicit separate actions.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),{createHash}=require('node:crypto');
const root=path.resolve(__dirname,'../..'),base=path.join(root,'.local/publish-20261020'),sha=b=>createHash('sha256').update(b).digest('hex');
const components={api:'.',web:'../web',mobile:'../mobile'};
const sourceCommit=cp.execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
function write(file,value){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,value);}
function copy(from,to){write(to,fs.readFileSync(from));}
for(const [kind,prefix]of Object.entries(components)){
 const dest=path.join(base,kind);if(!fs.existsSync(path.join(dest,'.git')))throw Error('Expected existing dedicated publication checkout '+kind);
 const files=cp.execFileSync('git',['ls-files','-z','--',prefix],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean),pins=[];
 for(const file of files){const relative=prefix==='.'?file:file.slice(prefix.length+1);if(!relative||relative.split('/').includes('..')||/(^|\/)(node_modules|dist|\.local|\.expo)(\/|$)/.test(relative)||/(^|\/)\.env(?!\.example$)/.test(relative))throw Error('Unsafe source path');copy(path.join(root,file),path.join(dest,relative));pins.push({path:relative,sha256:sha(fs.readFileSync(path.join(root,file)))});}
 const docs=path.join(root,'docs/beautybook-mvp48');for(const name of ['UX_FIX_EXECUTION.md','FULL_UX_AUDIT.md','FULL_UX_AUDIT.txt','DATABASE_TESTING.md'])if(fs.existsSync(path.join(docs,name)))copy(path.join(docs,name),path.join(dest,'docs',name));
 if(kind==='api'){
  copy(path.join(root,'tools/portable-release/verify-portable.cjs'),path.join(dest,'scripts/verify-portable.cjs'));
  copy(path.join(root,'.env.example'),path.join(dest,'.env.example'));
 }else {write(path.join(dest,'.env'),kind==='web'?'# Vite proxy forwards to local API port3000\nVITE_API_BASE=/api/v1\n':'# Android emulator; physical device: replace host with computer LAN IP\nEXPO_PUBLIC_API_URL=http://10.0.2.2:3000/api/v1\n');copy(path.join(root,'tools/portable-release/install-client.ps1'),path.join(dest,'install.ps1'));}
 const ignorePath=path.join(dest,'.gitignore'),ignore=fs.existsSync(ignorePath)?fs.readFileSync(ignorePath,'utf8'):'';
 write(ignorePath,ignore+'\n# Keep local credentials out of published source.\n.env\n.portable-*\n');
 const attrs=fs.existsSync(path.join(dest,'.gitattributes'))?fs.readFileSync(path.join(dest,'.gitattributes'),'utf8'):'';
 write(path.join(dest,'.gitattributes'),'* -text\n'+attrs+'\n# Preserve migration/schema and exported asset bytes on every OS.\n*.prisma text eol=lf\nprisma/migrations/**/*.sql text eol=lf\ndatabase/beautybook-test.sql -text\ndatabase/media/* -text\nworkspace/*.zip -text\n');
 copy(path.join(root,'docs/CLONE_AND_RUN.md'),path.join(dest,'docs/CLONE_AND_RUN.md'));
 const guide=kind==='api'?'./docs/CLONE_AND_RUN.md':'https://github.com/thainguyen2406/beauty-booking-api/blob/main/docs/CLONE_AND_RUN.md';
 const quick=kind==='api'?'if (!(Test-Path .env)) { Copy-Item .env.example .env }\n# Configure PostgreSQL, JWT and R2 in .env\nnpm ci\nnpx prisma generate\nnpm run start:dev':kind==='web'?'pwsh -File ./install.ps1 -Start':'pwsh -File ./install.ps1\n# Start Expo yourself when ready: npm start';
 write(path.join(dest,'README.md'),[
  '# BeautyBook '+kind.toUpperCase()+' — MVP-48',
  '',
  'Source workspace commit `'+sourceCommit+'`. Exactly 48 Prisma models.',
  '',
  '[Hướng dẫn cài đặt và cấu hình]('+guide+').',
  '',
  '## Cài và chạy',
  '',
  'Cần Node.js theo package.json và npm. API cần PostgreSQL 16+ đang chạy và bucket Cloudflare R2 private; không tự tạo hoặc reset DB.',
  '',
  '```powershell',quick,'```',
  '',
  'API: http://127.0.0.1:3000/api/v1. Web: http://127.0.0.1:5173. Mobile Android emulator dùng 10.0.2.2; máy thật cần host phù hợp.',
  '',
  '## Dữ liệu thử nghiệm',
  '',
  'API repo có SQL snapshot và 16 ảnh mẫu; cần restore riêng vào DB mới và đưa ảnh mẫu lên R2 nếu muốn dùng. Không commit .env hoặc credential thật. Fixture password `BeautyBook@2026!` chỉ dùng trong môi trường cô lập.',
  '',
  '## Bằng chứng và giới hạn',
  '',
  'Xem [PUBLICATION_VALIDATION.json](docs/PUBLICATION_VALIDATION.json) cho phạm vi kiểm chứng lịch sử. Đây là gói development, không phải production deployment.',
  ''
 ].join('\n'));
 write(path.join(dest,'docs/SOURCE_SNAPSHOT.json'),JSON.stringify({sourceCommit,component:kind,sourcePrefix:prefix,files:pins.map(pin=>({...pin,sourceSha256:pin.sha256,sha256:sha(fs.readFileSync(path.join(dest,pin.path)))}))},null,2)+'\n');
 console.log(JSON.stringify({component:kind,files:pins.length,sourceCommit}));
}
