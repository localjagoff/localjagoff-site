// Alternate bounded verifier. No application/config edits, auth, uploads or deployments.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{spawn}=require('node:child_process');
const root=process.cwd(),GiB=1024**3,results={passed:false,phases:[],sourceUnchanged:true,productionWrites:false};
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function available(){
 let bytes=Number(fs.readFileSync('/proc/meminfo','utf8').match(/^MemAvailable:\s+(\d+)/m)[1])*1024;
 const rel=fs.readFileSync('/proc/self/cgroup','utf8').match(/^0::(.*)$/m)?.[1];
 for(const dir of new Set(['/sys/fs/cgroup',rel?path.join('/sys/fs/cgroup',rel):'/sys/fs/cgroup']))try{
  const max=fs.readFileSync(path.join(dir,'memory.max'),'utf8').trim();if(/^\d+$/.test(max))bytes=Math.min(bytes,Math.max(0,Number(max)-Number(fs.readFileSync(path.join(dir,'memory.current'),'utf8'))));
 }catch{}
 return bytes;
}
function groupStats(pgid){let rss=0,pids=[];for(const n of fs.readdirSync('/proc')){if(!/^\d+$/.test(n))continue;try{const stat=fs.readFileSync('/proc/'+n+'/stat','utf8'),f=stat.slice(stat.lastIndexOf(')')+2).split(' ');if(Number(f[2])!==pgid)continue;const st=fs.readFileSync('/proc/'+n+'/status','utf8');rss+=Number(st.match(/^VmRSS:\s+(\d+)/m)?.[1]||0)*1024;pids.push(Number(n));}catch{}}return {rss,pids};}
function signalGroup(pgid,signal){if(groupStats(pgid).pids.length)try{process.kill(-pgid,signal);}catch(e){if(e.code!=='ESRCH')throw e;}}
let ownedGroup=null;
async function run(label,bin,args,env){
 const start=Date.now(),row={label,peakGroupRssBytes:0,minimumAvailableBytes:available()},child=spawn(bin,args,{cwd:root,env,detached:true,stdio:['ignore','pipe','pipe']});
 if(!child.pid)throw Error('Failed to spawn '+label);ownedGroup=child.pid;row.processGroup=child.pid;results.phases.push(row);
 let out='',violation=null,killTimer;
 child.stdout.on('data',b=>{process.stdout.write(b);if(label==='tests')out+=b;});child.stderr.on('data',b=>process.stderr.write(b));
 const monitor=setInterval(()=>{const s=groupStats(child.pid),a=available();row.peakGroupRssBytes=Math.max(row.peakGroupRssBytes,s.rss);row.minimumAvailableBytes=Math.min(row.minimumAvailableBytes,a);
 if(!violation&&(s.rss>2.75*GiB||a<GiB)){violation='Memory safety budget exceeded';signalGroup(child.pid,'SIGTERM');killTimer=setTimeout(()=>signalGroup(child.pid,'SIGKILL'),3000);}},200);
 try{await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>{row.exitCode=code;row.signal=signal;if(code===0&&!violation)resolve();else reject(Error(label+': '+(violation||'exit '+code+' signal '+signal)));});});}
 finally{clearInterval(monitor);if(killTimer)clearTimeout(killTimer);signalGroup(child.pid,'SIGTERM');if(groupStats(child.pid).pids.length){await new Promise(r=>setTimeout(r,300));signalGroup(child.pid,'SIGKILL');}ownedGroup=null;row.seconds=(Date.now()-start)/1000;}
 if(label==='tests'){if(!/# skipped 0\b/.test(out)||!/# fail 0\b/.test(out)||/# (?:skipped|cancelled) [1-9]/.test(out))throw Error('Tests failed, skipped, or cancelled');results.testSummary=out.split('\n').filter(x=>/^# (tests|pass|fail|skipped|cancelled)/.test(x));}
}
(async()=>{
 if(process.platform!=='linux'||process.arch!=='x64'||process.versions.node!=='24.12.0')throw Error('Existing Linux x64 Node 24.12.0 required');
 results.node=process.versions.node;results.initialAvailableBytes=available();if(results.initialAvailableBytes<4.25*GiB)throw Error('Need >=4.25 GiB MemAvailable for this bounded strategy');
 for(const n of fs.readdirSync(root))if(/^\.env(?:\.|$)|^\.dev\.vars|^\.git$/.test(n))throw Error('Credential/repository path present');
 const m=JSON.parse(fs.readFileSync('CANDIDATE-MANIFEST.json'));
 function verify(){for(const[n,h]of Object.entries(m.files)){const p=path.resolve(root,n);if(!p.startsWith(root+path.sep)||hash(fs.readFileSync(p))!==h)throw Error('Source hash mismatch: '+n);}}
 verify();results.activeBase=m.activeBase;results.manifestSHA256=hash(fs.readFileSync('CANDIDATE-MANIFEST.json'));
 for(const n of ['EMPTY-USER-NPMRC','EMPTY-GLOBAL-NPMRC'])fs.writeFileSync(n,'');
 const env={PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.TMPDIR||'/tmp',LANG:'C.UTF-8',CI:'true',COMMERCE_ENV:'production',SITE_URL:'http://localhost:3058',NEXT_PUBLIC_HOST_PLATFORM:'cloudflare',CHECKOUT_PAUSED:'true',STRIPE_NORMAL_CHECKOUT_ENABLED:'false',STRIPE_EMBEDDED_CHECKOUT_ENABLED:'false',STRIPE_HOSTED_CHECKOUT_ENABLED:'false',STRIPE_SIGNED_EMBEDDED_CHECKOUT_ENABLED:'false',PA_TAX_ENABLED:'true',WANTED_ENABLED:'false',COMMUNICATIONS_ENABLED:'false',CUSTOMER_EMAIL_ENABLED:'false',NEXT_TELEMETRY_DISABLED:'1',WRANGLER_SEND_METRICS:'false',NODE_OPTIONS:'--max-old-space-size=1024',UV_THREADPOOL_SIZE:'2'};
 const tests=['supported-dependency-contract','cloudflare-prewarm','cloudflare-product','cloudflare-api-adapter','cloudflare-static','normal-hosted-checkout','retired-custom-order','wanted-retirement-fallback','commerce','commerce-executor','shipping-policy','tax-store','pa-simplification','storefront-design','apparel-collections','discovery'].map(n=>'tests/'+n+'.test.cjs');
 for(const n of tests)if(!fs.existsSync(path.join(root,n)))throw Error('Required regression test missing: '+n);
 await run('offline-dependencies','npm',['ci','--offline','--ignore-scripts','--no-audit','--no-fund','--userconfig',path.join(root,'EMPTY-USER-NPMRC'),'--globalconfig',path.join(root,'EMPTY-GLOBAL-NPMRC')],env);
 await run('opennext-build',process.execPath,['scripts/cloudflare-build.cjs'],env);
 for(const n of ['.open-next/server-functions/default/handler.mjs','.open-next/prewarm-worker.js','.open-next/product-render.mjs'])if(!fs.existsSync(n))throw Error('Generated prerequisite missing: '+n);
 await run('tests',process.execPath,['--test','--test-concurrency=1','--test-reporter=tap',...tests],env);
 verify();results.passed=true;results.buildId=fs.readFileSync('.next/BUILD_ID','utf8').trim();results.hashes={};
 for(const n of ['package-lock.json','.open-next/server-functions/default/handler.mjs','.open-next/prewarm-worker.js'])results.hashes[n]=hash(fs.readFileSync(n));
 const outputs={};function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())walk(p);else if(e.isFile())outputs[p.split(path.sep).join('/')]=hash(fs.readFileSync(p));else throw Error('Unexpected symlink/output: '+p);}}walk('.open-next');fs.writeFileSync('COPY-OUTPUT-MANIFEST.json',JSON.stringify(outputs,null,2));
})().catch(e=>{results.error=e.message;process.exitCode=1;}).finally(()=>{if(ownedGroup)signalGroup(ownedGroup,'SIGTERM');fs.writeFileSync('COPY-LINUX-RESULT.json',JSON.stringify(results,null,2));});
