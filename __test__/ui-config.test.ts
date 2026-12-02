import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {normalizeStrategyFilter} from '../src/race/strategy-filter';

describe('widget event filters',()=>{
 const room='5e3724cc-fafe-4fa8-83a8-f6e2526c6031';
 const key='1'.repeat(64);

 it('uses the subscription key for legacy events and the team for SEP events',()=>{
  expect(normalizeStrategyFilter({room,subscription_key:key})).toEqual({room,subscription_key:key});
  expect(normalizeStrategyFilter({room,subscriptionKey:key})).toEqual({room,subscription_key:key});
  expect(normalizeStrategyFilter({room,team:'b',subscription_key:key})).toEqual({room,team:'b'});
  expect(normalizeStrategyFilter({room,team:'spectator'})).toBeUndefined();
  expect(normalizeStrategyFilter({room:'bad-room',team:'a'})).toBeUndefined();
 });
});

it('keeps test and production Worker asset and runtime settings aligned',()=>{
 const config=(name:string)=>JSON.parse(readFileSync(new URL('../'+name,import.meta.url),'utf8'));
 const prod=config('wrangler.jsonc'),test=config('wrangler.test.jsonc');
 for(const field of ['compatibility_date','compatibility_flags','assets','durable_objects','migrations','observability']){
  expect(test[field],field).toEqual(prod[field]);
 }
 const rateBindings=(settings:typeof prod)=>settings.ratelimits.map(({name,namespace_id,simple:{period}}:{name:string;namespace_id:string;simple:{period:number}})=>({name,namespace_id,period}));
 expect(rateBindings(test)).toEqual(rateBindings(prod));
});
