const fs=require('node:fs');const crypto=require('node:crypto');const path=require('node:path');
async function request(url,options={}){const r=await fetch(url,{...options,signal:AbortSignal.timeout(1800000)});const text=await r.text();if(!r.ok)throw Error(`Google HTTP ${r.status}: ${text}`);return text?JSON.parse(text):{};}
async function token(){
 if(process.env.GOOGLE_ACCESS_TOKEN)return process.env.GOOGLE_ACCESS_TOKEN;
 if(process.env.GOOGLE_SERVICE_ACCOUNT){const k=JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT);const now=Math.floor(Date.now()/1000);const b=x=>Buffer.from(JSON.stringify(x)).toString('base64url');const data=b({alg:'RS256',typ:'JWT'})+'.'+b({iss:k.client_email,scope:'https://www.googleapis.com/auth/androidpublisher',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});const assertion=data+'.'+crypto.sign('RSA-SHA256',Buffer.from(data),k.private_key).toString('base64url');return (await request('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})})).access_token;}
 return (await request('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({grant_type:'refresh_token',client_id:process.env.GOOGLE_OAUTH_CLIENT_ID,client_secret:process.env.GOOGLE_OAUTH_CLIENT_SECRET,refresh_token:process.env.GOOGLE_OAUTH_REFRESH_TOKEN})})).access_token;
}
(async()=>{
 const mode=process.argv[2];const t=await token();const headers={authorization:'Bearer '+t,'Content-Type':'application/json'};
 if(mode==='admob-report'){const value=process.env.REPORT_DATE==='yesterday'?new Date(Date.now()-86400000).toISOString().slice(0,10):process.env.REPORT_DATE;if(!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error('REPORT_DATE: YYYY-MM-DD or yesterday (UTC)');const [year,month,day]=value.split('-').map(Number);const date={year,month,day};console.log(JSON.stringify(await request(`https://admob.googleapis.com/v1/accounts/${encodeURIComponent(process.env.ADMOB_ACCOUNT)}/networkReport:generate`,{method:'POST',headers,body:JSON.stringify({reportSpec:{dateRange:{startDate:date,endDate:date},dimensions:['DATE','APP'],metrics:['ESTIMATED_EARNINGS','IMPRESSIONS','IMPRESSION_RPM']}})}),null,2));return;}
 const pkg=encodeURIComponent(process.env.PACKAGE_NAME);const base=`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${pkg}/edits`;
 const api=(url,method='GET',body)=>request(url,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
 const state=path.resolve('.supercha','google-play-release.json');fs.mkdirSync(path.dirname(state),{recursive:true});
 const edit=await api(base,'POST',{});const e=base+'/'+encodeURIComponent(edit.id);
 try{
 if(mode==='play-prepare'){
 const file=path.resolve(process.env.AAB_PATH);const sha=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file))sha.update(chunk);const digest=sha.digest('hex');
 const bundle=await request(`https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${pkg}/edits/${edit.id}/bundles?uploadType=media`,{method:'POST',headers:{authorization:'Bearer '+t,'Content-Type':'application/octet-stream'},body:fs.createReadStream(file),duplex:'half'});
 await api(e+'/tracks/internal','PUT',{track:'internal',releases:[{status:'draft',versionCodes:[String(bundle.versionCode)]}]});await api(e+':validate','POST');await api(e+':commit','POST');
 fs.writeFileSync(state,JSON.stringify({packageName:process.env.PACKAGE_NAME,versionCode:String(bundle.versionCode),file,sha256:digest},null,2));console.log('Uploaded internal DRAFT. '+fs.readFileSync(state,'utf8'));
 }else if(mode==='play-publish'){
 const s=JSON.parse(fs.readFileSync(state,'utf8'));if(s.packageName!==process.env.PACKAGE_NAME)throw Error('Package mismatch');const fraction=Number(process.env.ROLLOUT||'1');if(!(fraction>0&&fraction<=1))throw Error('Rollout must be 0..1');
 const release={status:fraction<1?'inProgress':'completed',versionCodes:[s.versionCode]};if(fraction<1)release.userFraction=fraction;
 const track=process.env.TRACK||'production';await api(e+'/tracks/'+encodeURIComponent(track),'PUT',{track,releases:[release]});await api(e+':validate','POST');await api(e+':commit','POST');console.log('Submitted to Google Play. Review/managed publishing may still be required.');
 }else throw Error('Unknown integration');
 }catch(err){await api(e,'DELETE').catch(()=>{});throw err;}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
