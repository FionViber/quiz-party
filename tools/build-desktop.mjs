import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildOfflinePage } from './offline-page.mjs';

const source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const privateRoot=path.join(source,'private');
const output=path.join(privateRoot,'desktop-web');
const stage=path.join(privateRoot,'desktop-package');
const marker='.desktop-build-owned';
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
function cleanOwned(target){
  const relative=path.relative(privateRoot,path.resolve(target));
  if(!relative||relative.startsWith('..')||path.isAbsolute(relative))throw new Error('Unsafe build output');
  if(fs.existsSync(target)){
    if(fs.lstatSync(target).isSymbolicLink()||!fs.existsSync(path.join(target,marker)))throw new Error('Refusing to clean unowned output');
    fs.rmSync(target,{recursive:true,force:true});
  }
  fs.mkdirSync(target,{recursive:true});fs.writeFileSync(path.join(target,marker),'Quiz Party desktop build\n');
}
function copy(from,to){fs.mkdirSync(path.dirname(to),{recursive:true});fs.cpSync(from,to,{recursive:true});}
function files(root,relative=''){
  return fs.readdirSync(path.join(root,relative),{withFileTypes:true}).flatMap(entry=>{
    if(entry.isSymbolicLink())throw new Error('Unexpected build symlink');
    const rel=path.posix.join(relative,entry.name);
    if(entry.isDirectory())return files(root,rel);
    if(entry.name===marker||rel==='runtime.json')return [];
    const bytes=fs.readFileSync(path.join(root,rel));return [{path:rel,bytes:bytes.length,sha256:hash(bytes)}];
  }).sort((a,b)=>a.path.localeCompare(b.path));
}
const pkg=JSON.parse(fs.readFileSync(path.join(source,'package.json'),'utf8'));
const bankBytes=fs.readFileSync(path.join(source,'data/packs/builtin-bank.json'));
const bank=JSON.parse(bankBytes);
const nonce=crypto.randomBytes(24).toString('base64url');
cleanOwned(output);
const offlineHtml=buildOfflinePage(source,{nonce,aboutDestination:path.join(output,'README.html')}).replace(
  '</head>',
  '<script nonce="'+nonce+'" src="desktop.js"></script></head>'
);
copy(path.join(source,'desktop/icon.ico'),path.join(output,'favicon.ico'));
copy(path.join(source,'assets/icons/quiz-party.svg'),path.join(output,'assets/icons/quiz-party.svg'));
for(const [from,to] of [['desktop/bootstrap.js','desktop.js'],['assets/fonts','assets/fonts'],['assets/audio','assets/audio'],['src/vendor/html2canvas.LICENSE','assets/vendor/html2canvas.LICENSE'],['docs/题库来源与许可.txt','docs/题库来源与许可.txt']])copy(path.join(source,from),path.join(output,to));
fs.writeFileSync(path.join(output,'index.html'),offlineHtml);
const runtime={version:pkg.version,scriptNonce:nonce,defaultQuestionCount:bank.questions.length,defaultBankBytes:bankBytes.length,files:files(output)};
fs.writeFileSync(path.join(output,'runtime.json'),JSON.stringify(runtime,null,2)+'\n');
cleanOwned(stage);
for(const name of ['main.cjs','preload.cjs','bank-registry.cjs','security.cjs'])copy(path.join(source,'desktop',name),path.join(stage,name));
copy(path.join(source,'src/core.js'),path.join(stage,'src/core.js'));
copy(output,path.join(stage,'app'));
// Ownership markers belong to build directories, not the shipped application.
fs.unlinkSync(path.join(stage,'app',marker));
fs.writeFileSync(path.join(stage,'package.json'),JSON.stringify({name:'quiz-party-desktop',productName:'Quiz Party',version:pkg.version,description:'An offline quiz game for friends',author:'FionViber',main:'main.cjs',private:true},null,2)+'\n');
const config={appId:'com.fionviber.quizparty',productName:'Quiz Party',electronVersion:pkg.devDependencies.electron,electronDist:path.join(source,'node_modules/electron/dist'),directories:{app:stage,output:path.join(privateRoot,'desktop-build')},files:['**/*','!'+marker],asar:true,npmRebuild:false,win:{target:[{target:'dir',arch:['x64']}],icon:path.join(source,'desktop/icon.ico'),signExecutable:false,signAndEditExecutable:true},electronLanguages:['en-US','zh-CN','zh-TW']};
fs.writeFileSync(path.join(privateRoot,'electron-builder.json'),JSON.stringify(config,null,2)+'\n');
console.log(JSON.stringify({version:pkg.version,questions:bank.questions.length,output,stage,assets:runtime.files.length,pageBytes:Buffer.byteLength(offlineHtml)}));
