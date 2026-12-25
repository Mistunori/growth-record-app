const fs=require('fs'), crypto=require('crypto'), assert=require('assert');
const ROOT=require('path').join(__dirname,'..');
const src=fs.readFileSync(ROOT+'/main-code','utf8')+'\n'+fs.readFileSync(ROOT+'/add-column-code','utf8');
function makeEnv({email, props, master, log}){
  const alerts=[]; const writes=[];
  const sheetFrom=(name,grid)=>({
    getName:()=>name,
    getLastRow:()=>grid.length, getLastColumn:()=>Math.max(0,...grid.map(r=>r.length)),
    getDataRange(){return this.getRange(1,1,grid.length,this.getLastColumn());},
    getRange(r,c,nr=1,nc=1){return {
      getValues:()=>{const o=[];for(let i=0;i<nr;i++){const row=[];for(let j=0;j<nc;j++)row.push((grid[r-1+i]||[])[c-1+j]??'');o.push(row);}return o;},
      setValues:(v)=>{v.forEach((row,i)=>row.forEach((x,j)=>{grid[r-1+i]=grid[r-1+i]||[];grid[r-1+i][c-1+j]=x;writes.push([name,r+i,c+j,x]);}));},
      setValue:(x)=>{grid[r-1]=grid[r-1]||[];grid[r-1][c-1]=x;writes.push([name,r,c,x]);},
      setNumberFormat(){}, clearContent:()=>{for(let i=0;i<nr;i++)for(let j=0;j<nc;j++){if(grid[r-1+i])grid[r-1+i][c-1+j]='';}},
    };},
  });
  const sheets={'園児マスター':sheetFrom('園児マスター',master),'ログ_縦持ち':sheetFrom('ログ_縦持ち',log||[])};
  const ctx={
    Session:{getActiveUser:()=>({getEmail:()=>email})},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]??null,setProperty:(k,v)=>props[k]=v})},
    SpreadsheetApp:{getUi:()=>({alert:(...a)=>alerts.push(a.join('|')),ButtonSet:{}}),flush(){},
      getActiveSpreadsheet:()=>({getSheetByName:n=>sheets[n]||null,getSheets:()=>Object.values(sheets),getOwner:()=>({getEmail:()=>'owner@example.com'}),insertSheet:n=>sheets[n]=sheetFrom(n,[])})},
    LockService:{getDocumentLock:()=>({tryLock:()=>true,releaseLock(){}})},
    Utilities:{formatDate:d=>d.toISOString().slice(0,10),getUuid:()=>crypto.randomUUID()},
    console, HtmlService:{}, ScriptApp:{},
  };
  const f=new Function(...Object.keys(ctx), src+'\nreturn {requireAdmin_,ensureTokensAndUrls,rebuildLogFromInput,toNumberOrBlank_,toNumberOrNull_,generateToken_,getDataForFy,addSheet:(n,g)=>{}};');
  const api=f(...Object.values(ctx));
  api.alerts=alerts; api.writes=writes; api.sheets=sheets; api.addSheet=(n,g)=>{sheets[n]=sheetFrom(n,g)}; return api;
}
const U='https://script.google.com/macros/s/AKfyc_abc-123/exec';
const H=['child_id','name','token','parent_url','QRコードURL','在園／卒園','QRコード'];
// number parsing
let e=makeEnv({email:'',props:{},master:[H]});
assert.strictEqual(e.toNumberOrBlank_(''),''); assert.strictEqual(e.toNumberOrBlank_('  '),''); assert.strictEqual(e.toNumberOrNull_(''),null);
assert.strictEqual(e.toNumberOrNull_(null),null); assert.strictEqual(e.toNumberOrBlank_(0),0); assert.strictEqual(e.toNumberOrBlank_('85.3'),85.3);
// admin: empty email rejected
assert.throws(()=>e.requireAdmin_(),/取得できません/);
assert.throws(()=>e.ensureTokensAndUrls(),/取得できません/);
assert.throws(()=>e.rebuildLogFromInput(),/取得できません/);
// non-admin rejected, owner fallback, property list
e=makeEnv({email:'x@example.com',props:{},master:[H]}); assert.throws(()=>e.requireAdmin_(),/管理者のみ/);
e=makeEnv({email:'Owner@example.com',props:{},master:[H]}); e.requireAdmin_();
e=makeEnv({email:'shiinomi@example.com',props:{ADMIN_EMAILS:'a@x.com, Shiinomi@example.com'},master:[H]}); e.requireAdmin_();
// ensureTokens aborts when WEBAPP_URL missing / bad
e=makeEnv({email:'owner@example.com',props:{},master:[H,['1','A','','','','','']]}); e.ensureTokensAndUrls(); assert.strictEqual(e.writes.length,0); assert.match(e.alerts[0],/未設定/);
e=makeEnv({email:'owner@example.com',props:{WEBAPP_URL:'https://script.google.com/macros/s/x/dev'},master:[H,['1','A','','','','','']]}); e.ensureTokensAndUrls(); assert.strictEqual(e.writes.length,0); assert.match(e.alerts[0],/形式/);
// no overwrite
const master=[H,
 ['1','A','tokA','https://old/exec?t=tokA','','',  '=IMAGE()'], // has token+url, QR empty -> only QR filled
 ['2','B','','','','',''],        // new -> all filled
 ['3','C','','','','卒園',''],     // graduate w/o token -> skip
 ['4','D','','https://x','','',''], // inconsistent -> skip
 ['5','E','tokE','','','',''],    // url missing -> url from tokE
];
e=makeEnv({email:'owner@example.com',props:{WEBAPP_URL:U},master}); e.ensureTokensAndUrls();
assert.strictEqual(master[1][2],'tokA'); assert.strictEqual(master[1][3],'https://old/exec?t=tokA'); assert.match(master[1][4],/old%2Fexec/); assert.strictEqual(master[1][6],'=IMAGE()');
assert.match(master[2][2],/^[0-9a-f]{40}$/); assert.strictEqual(master[2][3],U+'?t='+master[2][2]);
assert.strictEqual(master[3][2],''); assert.strictEqual(master[4][2],''); assert.strictEqual(master[4][3],'https://x');
assert.strictEqual(master[5][3],U+'?t=tokE');
assert(e.writes.every(w=>w[2]!==7)); assert.match(e.alerts[0],/3 名/); assert.match(e.alerts[0],/5 行目/);
// rebuild: graduates kept, half-blank not 0, no clear of whole sheet; shrink clears tail
const m2=[H,['1','A','t1','','','卒園',''],['2','B','t2','','','',''],['3','C','t3','','','','']];
const log=[['child_id','ym','height','weight'],['x','x','x','x'],['x','x','x','x'],['x','x','x','x'],['x','x','x','x'],['x','x','x','x']];
e=makeEnv({email:'owner@example.com',props:{},master:m2,log});
e.addSheet('入力_月次_テスト',[['title'],['child_id','name','class','2026-04_h','2026-04_w','2026-05_h','2026-05_w'],
 ['1','A','c',90,13,'',''],['2','B','c',' ',12.5,95,''],['3','C','c','','','',''],['99','Z','c',1,1,'','']]);
e.rebuildLogFromInput();
const L=e.sheets['ログ_縦持ち'];
const rows=L.getRange(1,1,L.getLastRow(),4).getValues().filter(r=>r[0]!=='');
assert.deepStrictEqual(rows,[['child_id','ym','height','weight'],['1','2026-04',90,13],['2','2026-04','',12.5],['2','2026-05',95,'']]);

// protectMasterSheet: 新しい保護の設定に失敗したら古い保護を残す／空メールの編集者は外さない
function protectEnv(failAdd){
  const log=[]; const old={remove:()=>log.push('old.remove')};
  let removed=[];
  const prot={setDescription(){return prot;},addEditors(){if(failAdd)throw new Error('boom');log.push('add');},canDomainEdit:()=>false,
    getEditors:()=>[{getEmail:()=>''},{getEmail:()=>'owner@example.com'},{getEmail:()=>'bot@example.com'},{getEmail:()=>'staff@example.com'}],
    removeEditors(es){removed=es.map(e=>e.getEmail());log.push('removeEditors');},remove:()=>log.push('new.remove')};
  const sh={getProtections:()=>[old],protect:()=>{log.push('protect');return prot;}};
  const alerts=[];
  const ctx={Session:{getActiveUser:()=>({getEmail:()=>'owner@example.com'})},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='PROTECT_KEEP_EDITORS'?'bot@example.com':null})},
    SpreadsheetApp:{ProtectionType:{SHEET:'s'},getUi:()=>({alert:a=>alerts.push(a)}),getActiveSpreadsheet:()=>({getSheetByName:()=>sh,getOwner:()=>({getEmail:()=>'owner@example.com'})})},
    LockService:{getDocumentLock:()=>({tryLock:()=>true,releaseLock(){}})},Utilities:{formatDate:d=>d.toISOString().slice(0,10),},console,HtmlService:{},ScriptApp:{}};
  const api=new Function(...Object.keys(ctx),src+'\nreturn {protectMasterSheet};')(...Object.values(ctx));
  return {api,log,get removed(){return removed;},alerts};
}
let pe=protectEnv(false); pe.api.protectMasterSheet();
assert.deepStrictEqual(pe.log,['protect','add','removeEditors','old.remove']); assert.deepStrictEqual(pe.removed,['staff@example.com']);
pe=protectEnv(true); assert.throws(()=>pe.api.protectMasterSheet(),/元の保護を残したまま/);
assert(!pe.log.includes('old.remove')); assert(pe.log.includes('new.remove'));
console.log('all tests passed');
