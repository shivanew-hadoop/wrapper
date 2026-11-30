'use strict';
const plans=Object.freeze([
 Object.freeze({id:'starter',name:'Starter',hours:1,discount:0,INR:29900,USD:299}),
 Object.freeze({id:'professional',name:'Professional',hours:3,discount:10,INR:80730,USD:807}),
 Object.freeze({id:'power',name:'Power',hours:10,discount:15,INR:254150,USD:2542})
]);
function quote(id,currency){const p=plans.find(p=>p.id===id);if(!p||!['INR','USD'].includes(currency))return null;return {amount:p[currency],seconds:p.hours*3600};}
module.exports={plans,quote};
