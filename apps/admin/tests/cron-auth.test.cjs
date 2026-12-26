const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const {createCronUrl,isCronRequest}=require('../src/lib/cron-auth.ts');
const {adminApi}=require('../src/lib/admin-path.ts');
process.env.CRON_SECRET='isolated-test-secret';

test('admin draw transport keeps basePath and authenticates after Next strips it',()=>{
  const transport=createCronUrl(new URL(adminApi('/api/game-rounds/draw'),'https://admin.example.invalid/api/cron/auto-draw'));
  assert.equal(transport.pathname,'/admin/api/game-rounds/draw');
  const handler=new URL(transport);handler.pathname='/api/game-rounds/draw';
  assert.equal(isCronRequest(new Request(handler)),true);
  handler.pathname='/api/cron/auto-draw';
  assert.equal(isCronRequest(new Request(handler)),false);
});
test('canonical paths work and stale/tampered signatures are rejected',()=>{
  const url=createCronUrl(new URL('https://admin.example.invalid/api/cron/auto-draw'));
  assert.equal(isCronRequest(new Request(url)),true);
  const tampered=new URL(url);tampered.searchParams.set('cron_sig','0'.repeat(64));
  assert.equal(isCronRequest(new Request(tampered)),false);
  url.searchParams.set('cron_ts',String(Date.now()-240000));
  assert.equal(isCronRequest(new Request(url)),false);
  assert.equal(isCronRequest(new Request('https://admin.example.invalid/api/cron/auto-draw')),false);
});
