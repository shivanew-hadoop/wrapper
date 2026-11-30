const assert=require('node:assert/strict');
const {quote,plans}=require('../pricing-plans');
for(const [id,inr,usd,seconds] of [['starter',29900,299,3600],['professional',80730,807,10800],['power',254150,2542,36000]]){assert.deepEqual(quote(id,'INR'),{amount:inr,seconds});assert.deepEqual(quote(id,'USD'),{amount:usd,seconds});}
for(const id of ['unknown','__proto__',null,{},1])assert.equal(quote(id,'INR'),null);
assert.equal(quote('starter','EUR'),null);assert.equal(plans.length,3);console.log('All six pricing quotes and invalid-plan checks passed');
