import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const skill='C:/Users/Admin/.codex/plugins/cache/openai-primary-runtime/presentations/26.1015.12040/skills/presentations';
const runtime='C:/Users/Admin/.cache/codex-runtimes/codex-primary-runtime/dependencies';
const {finalizePresentation}=await import(pathToFileURL(path.join(skill,'container_tools/artifact_tool_utils.mjs')).href);
const candidatePath=path.join(root,'docs/beautybook-mvp48/deliverables/BeautyBook_MVP48_TrinhBay.pptx');
const stagingDir=path.join(root,'.local/mvp48/slides-finalize-086');
await fs.mkdir(stagingDir,{recursive:true});
// PptxGenJS emits one content-type override per slide for absent masters.
// Remove only absent, unreferenced master declarations; retain every payload part.
const req=createRequire(path.join(runtime,'node/node_modules/pptxgenjs/package.json'));
const zip=await req('jszip').loadAsync(await fs.readFile(candidatePath));
let types=await zip.file('[Content_Types].xml').async('string');
const rels=await Promise.all(Object.keys(zip.files).filter(n=>n.endsWith('.rels')).map(n=>zip.file(n).async('string')));
const removed=[];
types=types.replace(/<Override\b[^>]*PartName="([^"]+)"[^>]*\/>/g,(entry,part)=>{
 const name=part.replace(/^\//,'');
 if(zip.file(name))return entry;
 if(!/^ppt\/slideMasters\/slideMaster\d+\.xml$/.test(name)||rels.some(r=>r.includes(path.posix.basename(name))))throw Error('Unexpected missing package part '+name);
 removed.push(name);return '';
});
if(removed.length){zip.file('[Content_Types].xml',types);await fs.writeFile(candidatePath,await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));}
await fs.writeFile(path.join(stagingDir,'package-normalization.json'),JSON.stringify({removed,payloadPartsChanged:removed.length?['[Content_Types].xml']:[]},null,2));
await fs.mkdir(path.join(stagingDir,'output'),{recursive:true});
const finalPath=path.join(stagingDir,'output',`BeautyBook_MVP48_validated_${Date.now()}.pptx`);
const result=await finalizePresentation({workspaceDir:root,candidatePath,finalPath,
 pythonExecutable:path.join(runtime,'python/python.exe'),
 integrityValidatorPath:path.join(skill,'container_tools/inspect_presentation_package_integrity.py'),
 layoutValidatorPath:path.join(skill,'container_tools/inspect_presentation_layout_geometry.py'),
 layoutArgs:['--expected-slide-size-emu','12192000,6858000','--validate-bullet-geometry','--validate-heading-fit',
 '--require-native-table-slide','3','--require-native-table-slide','12'],
 requiredNativeTableOwnerSlides:[3,12],fontPolicy:{basis:'design',families:['Arial']},
 verifyArtifactToolImport:true,receiptPath:path.join(stagingDir,'validation.json')});
console.log(JSON.stringify(result));
