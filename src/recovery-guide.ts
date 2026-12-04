import type { Adapter } from './model.ts';

export type Link = 'up' | 'down' | 'unknown';
export type GuidePhase = 'idle' | 'wait-off' | 'wait-on' | 'buffer' | 'countdown' | 'done' | 'timeout';
export type Guide = { phase: GuidePhase; since: number; stableSince: number | null; remaining: number };
export const BUFFER_MS = 1_000;
export const HOLD_MS = 10_000;
export const WAIT_MS = 60_000;
export const idleGuide = (): Guide => ({phase:'idle',since:0,stableSince:null,remaining:10});
export const startGuide = (now:number):Guide => ({...idleGuide(),phase:'wait-off',since:now});
export const manualGuide = (now:number):Guide => ({...idleGuide(),phase:'buffer',since:now});
export const watching = (g:Guide):boolean => g.phase==='wait-off'||g.phase==='wait-on';

// Never mistake a removed/replaced adapter or failed query for router power-off.
export function selectedLink(selected:Adapter, all:Adapter[]):Link {
  const a=all.find(a=>a.index===selected.index && a.guid.toLowerCase()===selected.guid.toLowerCase() && a.mac.toLowerCase()===selected.mac.toLowerCase());
  if(!a)return 'unknown';
  switch(a.status.toLowerCase()){
    case 'up':return 'up';
    case 'down':case 'disconnected':return 'down';
    default:return 'unknown';
  }
}

export function tickGuide(g:Guide,now:number):Guide {
  if(watching(g)&&now-g.since>=WAIT_MS)return {...g,phase:'timeout',stableSince:null};
  // Start the full visible countdown on the first tick after the safety buffer.
  // A delayed WebView timer must not consume any of the ten-second countdown.
  if(g.phase==='buffer')return now-g.since>=BUFFER_MS?{...g,phase:'countdown',since:now}:g;
  if(g.phase!=='countdown')return g;
  const remaining=Math.max(0,Math.ceil((HOLD_MS-(now-g.since))/1000));
  return remaining===0?{...g,remaining,phase:'done'}:remaining===g.remaining?g:{...g,remaining};
}

// A stable DOWN must precede a stable UP. Neither edge proves bootloader mode.
export function observeLink(g:Guide,link:Link,now:number):Guide {
  g=tickGuide(g,now);
  if(!watching(g))return g;
  const expected=g.phase==='wait-off'?'down':'up';
  if(link!==expected)return g.stableSince===null?g:{...g,stableSince:null};
  if(g.stableSince===null)return {...g,stableSince:now};
  if(now-g.stableSince<(expected==='down'?1000:500))return g;
  return expected==='down'?{...g,phase:'wait-on',since:now,stableSince:null}:manualGuide(now);
}
