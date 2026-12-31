import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {playCountdownDone,playPressCue,NOTE_LEVEL,NOTE_LENGTH,DONE_NOTES,PRESS_NOTES} from '../src/sound.ts';
for(const [name,play,expected] of [['countdown',playCountdownDone,DONE_NOTES],['WPS',playPressCue,PRESS_NOTES]])test(`the ${name} sound is loud, plays its notes once and never overlaps them`,()=>{
 const notes=[],levels=[];
 const node=()=>({connect(){},disconnect(){}});
 const ctx={currentTime:5,destination:{},
  createOscillator:()=>{const n={...node(),frequency:{value:0},start(at){n.from=at;},stop(at){n.to=at;}};notes.push(n);return n;},
  createGain:()=>({...node(),gain:{setValueAtTime(v){levels.push(v);},exponentialRampToValueAtTime(v){levels.push(v);}}})};
 play(ctx);
 assert.equal(notes.length,expected.length);
 for(let i=0;i<notes.length;i++){assert.ok(notes[i].from>=5&&notes[i].to>notes[i].from);if(i)assert.ok(notes[i-1].to<=notes[i].from);}
 assert.equal(Math.max(...levels),NOTE_LEVEL);assert.ok(NOTE_LEVEL>=0.8&&NOTE_LEVEL<1&&NOTE_LENGTH>=0.25);
});
test('the countdown sound is still played only once, after the countdown is done',()=>{
 const guide=readFileSync(new URL('../src/RecoveryGuide.tsx',import.meta.url),'utf8');
 assert.equal(guide.split('playCountdownDone(').length-1,1);
 assert.match(guide,/if\(guide\.phase!=='done'\|\|played\.current\)return;\s*played\.current=true;/);
});
test('the WPS sound plays only when the router window was found',()=>{
 const guide=readFileSync(new URL('../src/FailsafeGuide.tsx',import.meta.url),'utf8');
 assert.equal(guide.split('playPressCue(').length-1,1);
 assert.match(guide,/if\(found\)cue\(\);/);
});
