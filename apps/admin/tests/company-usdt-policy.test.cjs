const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const {maxCompanyUsdtTransfer,assertCompanyUsdtTransfer}=require('../src/lib/company-usdt-policy.ts');

test('exact 90% is allowed and the next smallest token unit is blocked',()=>{
  for (const scale of [BigInt(1000000),BigInt('1000000000000000000')]) {
    const balance=BigInt(1000)*scale;
    assert.equal(assertCompanyUsdtTransfer(BigInt(900)*scale,balance),BigInt(900)*scale);
    assert.throws(()=>assertCompanyUsdtTransfer(BigInt(900)*scale+BigInt(1),balance));
  }
});
test('fractional limits round down and cannot drain a dust balance',()=>{
  assert.equal(maxCompanyUsdtTransfer(BigInt(11)),BigInt(9));
  assert.equal(maxCompanyUsdtTransfer(BigInt(1)),BigInt(0));
  assert.throws(()=>assertCompanyUsdtTransfer(BigInt(1),BigInt(1)));
  assert.throws(()=>assertCompanyUsdtTransfer(BigInt(0),BigInt(100)));
  assert.throws(()=>maxCompanyUsdtTransfer(BigInt(-1)));
});
test('a lower fresh balance invalidates an amount previously allowed',()=>{
  assertCompanyUsdtTransfer(BigInt(90),BigInt(100));
  assert.throws(()=>assertCompanyUsdtTransfer(BigInt(90),BigInt(99)));
});
test('large balances retain full integer precision',()=>{
  const balance=BigInt('123456789012345678901234567890');
  assert.equal(maxCompanyUsdtTransfer(balance),BigInt('111111110111111111011111111101'));
});
