'use strict';
// Run from a clean release tree. Only SHA-256 digests are taken from earlier builds.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {files,hash,verify,unpack}=require('../desktop-update.cjs');
const [output,...prior]=process.argv.slice(2);
if(!output||!prior.length)throw Error('Supply output directory and previous official build directories');
const root=path.resolve(__dirname,'..'),get=(d,f)=>fs.readFileSync(path.join(d,f));
const previous={launcher:hash(get(root,'start.ps1')),files:{}};
// Carry forward only hashes verified by the same release key.
const inherited=prior.filter(d=>fs.existsSync(path.join(d,'desktop-update.json'))).map(d=>{
  const m=verify(get(d,'desktop-update.json'));
  return unpack(m,get(d,'desktop-files.json'));
});
const content={};
for(const file of files){
  content[file]=get(root,file).toString('base64');
  previous.files[file]=[...new Set([...prior.filter(d=>fs.existsSync(path.join(d,file))).map(d=>hash(get(d,file))),
    ...inherited.flatMap(x=>[hash(x.data[file]),...x.previous.files[file]])])];
}
const pack=Buffer.from(JSON.stringify({content,previous}));
const version=require('../package.json').version;
const body=Buffer.from(JSON.stringify({app:'training-journal-win-v1',version,tag:'v'+version.replace(/\.0$/,''),sha256:hash(pack),size:pack.length}));
const privateKey=crypto.createPrivateKey({key:Buffer.from(fs.readFileSync(0,'utf8').trim(),'base64'),format:'der',type:'pkcs8'});
const signature=crypto.sign(null,body,privateKey).toString('base64');
const signed=JSON.stringify({body:body.toString('base64'),signature});
unpack(verify(signed),pack);
fs.mkdirSync(output,{recursive:true});
fs.writeFileSync(path.join(output,'desktop-files.json'),pack);
fs.writeFileSync(path.join(output,'desktop-update.json'),signed);
console.log('Signed desktop software '+version+' ('+files.length+' files)');
