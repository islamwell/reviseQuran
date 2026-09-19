import test from 'node:test';
import assert from 'node:assert/strict';
import { updateStreak, localDateKey } from '../lib/streak.js';
const day=(d)=>new Date(2026,8,d,12);
test('opening app does not earn a streak',()=>{
 const s={streak:0,lastDay:null,today:{day:'',done:0}};updateStreak(s,false,day(19));assert.equal(s.streak,0);assert.equal(s.lastDay,null);
 updateStreak(s,true,day(19));assert.equal(s.streak,1);assert.equal(s.today.done,1);
 updateStreak(s,false,day(20));assert.equal(s.streak,1);assert.equal(s.today.done,0);
 updateStreak(s,true,day(20));assert.equal(s.streak,2);assert.equal(s.today.done,1);
 updateStreak(s,true,day(20));assert.equal(s.streak,2);assert.equal(s.today.done,2);
});
test('missed days reset the streak and date keys follow local calendar',()=>{
 const s={streak:5,lastDay:localDateKey(day(17)),today:{day:localDateKey(day(17)),done:10}};
 updateStreak(s,false,day(19));assert.equal(s.streak,0);assert.equal(s.today.done,0);
 updateStreak(s,true,day(19));assert.equal(s.streak,1);assert.equal(s.lastDay,'2026-09-19');
});
