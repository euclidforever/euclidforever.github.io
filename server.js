'use strict';
// Optional shared leaderboard. Node.js 20+, no dependencies.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const ROOT=__dirname, HOST=process.env.HOST||'127.0.0.1', PORT=Number(process.env.PORT||8080), CODE=process.env.EUCLID_GROUP_CODE||'';
const DATA=path.resolve(process.env.EUCLID_DATA_FILE||path.join(ROOT,'.ranking-data','scores.json'));
const enabled=CODE.length>=12;const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const eq=(a,b)=>crypto.timingSafeEqual(Buffer.from(hash(a)),Buffer.from(hash(b)));
let entries={};if(fs.existsSync(DATA)){try{const raw=JSON.parse(fs.readFileSync(DATA,'utf8'));if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid database');entries=raw;}catch(e){console.error('Cannot read scores file:',e.message);process.exit(1);}}
const json=(res,n,v)=>{res.writeHead(n,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(v));};
function save(next){fs.mkdirSync(path.dirname(DATA),{recursive:true,mode:0o700});const tmp=DATA+'.tmp';fs.writeFileSync(tmp,JSON.stringify(next),{mode:0o600});fs.renameSync(tmp,DATA);entries=next;}
function readBody(req){return new Promise((resolve,reject)=>{let size=0,parts=[];req.on('data',c=>{size+=c.length;if(size<=8192)parts.push(c);});req.on('end',()=>{if(size>8192)return reject(Error('Сұраныс тым үлкен.'));try{resolve(JSON.parse(Buffer.concat(parts).toString('utf8')));}catch{reject(Error('Қате сұраныс.'));}});req.on('error',reject);});}
const isInt=(x,min,max)=>Number.isInteger(x)&&x>=min&&x<=max;
const rate=new Map();function limited(ip){const now=Date.now();if(rate.size>5000)for(const [k,v] of rate)if(now-v.start>=60000)rate.delete(k);const v=rate.get(ip);if(!v||now-v.start>=60000){rate.set(ip,{start:now,n:1});return false;}return ++v.n>120;}
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.woff2':'font/woff2','.ico':'image/x-icon'};
const server=http.createServer(async(req,res)=>{let url;try{url=new URL(req.url,'http://localhost');}catch{return json(res,400,{error:'Қате сұраныс.'});}const p=url.pathname;
if(p==='/api/ranking/status')return json(res,200,{service:'euclid-ranking',enabled});
if(p==='/api/ranking'){
 if(!enabled)return json(res,503,{error:'Ортақ рейтинг бапталмаған.'});
 if(limited(req.socket.remoteAddress||''))return json(res,429,{error:'Сұраныс тым көп. Кейін қайта көр.'});
 if(typeof req.headers['x-euclid-group']!=='string'||!eq(req.headers['x-euclid-group'],CODE))return json(res,403,{error:'Топ коды қате.'});
 if(req.headers.origin){try{if(new URL(req.headers.origin).host!==req.headers.host)return json(res,403,{error:'Рұқсат жоқ.'});}catch{return json(res,403,{error:'Рұқсат жоқ.'});}}
 if(req.method==='GET')return json(res,200,{rows:Object.entries(entries).map(([id,r])=>({id,alias:r.alias,correct:r.correct,done:r.done,learned:r.learned,updated:r.updated}))});
 if(!['POST','DELETE'].includes(req.method))return json(res,405,{error:'Әдіске рұқсат жоқ.'});
 let data;try{data=await readBody(req);}catch(e){return json(res,400,{error:e.message});}
 if(!data||typeof data.token!=='string'||!/^[a-f0-9]{64}$/.test(data.token))return json(res,400,{error:'Жарамсыз профиль кілті.'});
 const id=hash(data.token);try{
 if(req.method==='DELETE'){const next={...entries};delete next[id];save(next);return json(res,200,{ok:true});}
 const alias=typeof data.alias==='string'?data.alias.trim().replace(/\s+/g,' '):'';
 if(!/^[\p{L}\p{N} _-]{2,24}$/u.test(alias)||!isInt(data.done,0,2000)||!isInt(data.correct,0,data.done)||!isInt(data.learned,0,35))return json(res,400,{error:'Лақап ат немесе нәтиже жарамсыз.'});
 if(!entries[id]&&Object.keys(entries).length>=500)return json(res,409,{error:'Рейтинг толы.'});
 save({...entries,[id]:{alias,correct:data.correct,done:data.done,learned:data.learned,updated:new Date().toISOString()}});return json(res,200,{id,ok:true});
 }catch(e){console.error('Write error:',e.message);return json(res,500,{error:'Нәтижені сақтау мүмкін емес.'});}
}
if(!['GET','HEAD'].includes(req.method))return json(res,405,{error:'Әдіске рұқсат жоқ.'});
let rel;try{rel=decodeURIComponent(p).replace(/^\/+/, '')||'index.html';}catch{return json(res,400,{error:'Қате жол.'});}
// Explicit allowlist; never expose private/ photos, source tests, credentials or database.
if(!/^(?:index\.html|[a-z-]+\.css|(?:js|assets)\/[A-Za-z0-9._/-]+)$/.test(rel)||rel.split('/').some(x=>x==='..'||x.startsWith('.')))return json(res,404,{error:'Файл табылмады.'});
const f=path.resolve(ROOT,rel),type=mime[path.extname(f).toLowerCase()];if(!f.startsWith(ROOT+path.sep)||!type||!fs.existsSync(f)||!fs.statSync(f).isFile())return json(res,404,{error:'Файл табылмады.'});
res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});if(req.method==='HEAD')return res.end();fs.createReadStream(f).pipe(res);
});server.listen(PORT,HOST,()=>{console.log(`EUCLID: http://${HOST}:${PORT}`);console.log(enabled?'Shared ranking enabled.':'Shared ranking disabled: set EUCLID_GROUP_CODE (12+ characters).');});
