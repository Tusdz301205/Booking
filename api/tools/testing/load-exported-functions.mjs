import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {fileURLToPath} from 'node:url';
// Unit-test the actual exported verifier bodies without executing the release CLI
// and its unrelated frozen source-hash acceptance gate during module import.
export async function loadVerifierFunctions(relative){
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),file=path.resolve(root,relative);
 if(file!==path.join(root,'tools/mvp48/verify-implementation-reference.mjs'))throw Error('Unsupported verifier');
 const source=fs.readFileSync(file,'utf8'),ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 const functions=ast.statements.filter(node=>ts.isFunctionDeclaration(node)&&node.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword)).map(node=>node.getText(ast));
 const esc=ast.statements.filter(ts.isVariableStatement).flatMap(node=>[...node.declarationList.declarations]).find(node=>node.name.getText(ast)==='esc');
 if(functions.length!==4||!esc)throw Error('Verifier exports changed; review the unit harness');
 return import('data:text/javascript,'+encodeURIComponent("import assert from 'node:assert/strict';const esc="+esc.initializer.getText(ast)+';\n'+functions.join('\n')));
}
