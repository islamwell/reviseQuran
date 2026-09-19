import test from 'node:test';
import assert from 'node:assert/strict';
import { combinedStrength, trackStrength, surahRollup, strengthToRating } from '../lib/strength.js';
import { validateProgress, escapeHTML } from '../lib/progress-data.js';
const now=1700000000000, stat={lvl:3,iv:14,last:now};
test('14-day regression: verse and surah both show 37%, Weak',()=>{
 const tracks={a:stat,m:stat},time=now+14*86400000;
 const rollup=surahRollup({n:114,ayahs:[{},{}]},{'114:0':tracks,'114:1':tracks},true,time);
 assert.equal(combinedStrength(tracks,time),37);assert.equal(rollup.avgStr,37);
 assert.equal(rollup.weakCount,2);assert.equal(rollup.strongCount,0);assert.equal(strengthToRating(37,3),1);
});
test('Arabic and meaning use the same calculation with independent ratings',()=>{
 assert.equal(combinedStrength({a:stat,m:{...stat,lvl:1}},now),55);
 assert.equal(combinedStrength({m:stat},now),100);
 assert.equal(trackStrength({...stat,last:now+86400000},now),100);
});
test('unrated known verses are not claimed as mastered',()=>{
 const rollup=surahRollup({n:114,ayahs:[{},{}]}, {},true,now);
 assert.equal(rollup.strongCount,0);assert.equal(rollup.unratedCount,2);assert.equal(combinedStrength({}),null);
});
test('ratings share consistent 50% and 80% thresholds',()=>{
 assert.deepEqual([49,50,79,80,100].map(strengthToRating),[1,2,2,3,3]);
});
test('imports discard identity fields and reject malformed data',()=>{
 const data={memorized:{},stats:{},logs:[],user:{id:'victim'},token:'fake'};
 assert.equal(validateProgress(data).user,undefined);
 assert.throws(()=>validateProgress({...data,logs:[{who:'test',notes:'note',id:"x');alert(1)//"}]}));
 assert.throws(()=>validateProgress({...data,stats:{'114:0':{a:{lvl:99,iv:14,last:now}}}}));
});
test('log text escaping handles executable HTML and quotes',()=>{
 assert.equal(escapeHTML('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
 assert.equal(escapeHTML("O'Brien & Co"),'O&#39;Brien &amp; Co');
});
