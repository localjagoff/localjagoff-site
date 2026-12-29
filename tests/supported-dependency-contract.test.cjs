const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..'),prewarm=require('../scripts/cloudflare-prewarm.cjs');
test('exact installed same-major pair and peer toolchain match the candidate lockfile',()=>{
 const lock=require('../package-lock.json');
 for(const[name,version]of Object.entries({...prewarm.VERSIONS,wrangler:'4.148.0'})){
  assert.equal(lock.packages['node_modules/'+name].version,version);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,'node_modules',name,'package.json'),'utf8')).version,version);
 }
 assert.equal(require('../package.json').dependencies.next,'15.5.29');
 assert.equal(require('../package.json').dependencies.react,'18.2.0');
 const adapter=JSON.parse(fs.readFileSync(path.join(root,'node_modules/@opennextjs/cloudflare/package.json'),'utf8'));
 assert.equal(adapter.peerDependenciesMeta['rclone.js'].optional,true);
 assert.equal(require('../package.json').devDependencies['rclone.js'],undefined);
});
test('published AWS helper supports Next 15 through its real LTS policy without a bypass',async()=>{
 const helper=await import(pathToFileURL(path.join(root,'node_modules/@opennextjs/aws/dist/build/helper.js')).href);
 assert.equal(helper.isNextVersionSupported('15.5.29'),true);
});
test('upstream optional-dependency shim throws MODULE_NOT_FOUND without a local code patch',async()=>{
 const plugin=await import(pathToFileURL(path.join(root,'node_modules/@opennextjs/cloudflare/dist/cli/build/patches/plugins/optional-deps.js')).href);
 let load;await plugin.handleOptionalDependencies(['react-dom/server.edge']).setup({onResolve(){},onLoad(_,fn){load=fn;}});
 const result=load({pluginData:{name:'react-dom/server.edge'}});
 assert.throws(()=>vm.runInNewContext(result.contents),error=>error.code==='MODULE_NOT_FOUND');
});
test('published Worker template and compiled Next preload loops match strict prewarm guards',()=>{
 const worker=fs.readFileSync(path.join(root,'node_modules/@opennextjs/cloudflare/dist/cli/templates/worker.js'),'utf8');
 const patched=prewarm.patchWorker(worker);assert.equal(prewarm.patchWorker(patched),patched);
 assert.ok(patched.includes('await middlewareHandler(request, env, ctx)'));
 const next=fs.readFileSync(path.join(root,'node_modules/next/dist/server/next-server.js'),'utf8');
 const compiled=require('esbuild').transformSync(next,{minifyIdentifiers:false,minifySyntax:true,minifyWhitespace:true,format:'cjs',target:'es2022'}).code;
 assert.ok(compiled.includes(prewarm.PAGE_PRELOAD));assert.ok(compiled.includes(prewarm.APP_PRELOAD));
});
