// The operator is handling the router and may not be looking at the screen, so the level is
// close to full scale. The notes of one sound never overlap, which keeps the sum below clipping.
type Notes=readonly (readonly [number,number])[];
export const NOTE_LEVEL=0.85,NOTE_LENGTH=0.28;
// Two notes after the full ten seconds of RESET, one note when WPS must be pressed.
export const DONE_NOTES:Notes=[[0,660],[0.3,880]],PRESS_NOTES:Notes=[[0,880]];
export const playCountdownDone=(ctx:BaseAudioContext)=>play(ctx,DONE_NOTES);
export const playPressCue=(ctx:BaseAudioContext)=>play(ctx,PRESS_NOTES);
function play(ctx:BaseAudioContext,notes:Notes){
 for(const [offset,frequency] of notes){
  const tone=ctx.createOscillator(),gain=ctx.createGain(),at=ctx.currentTime+offset;
  tone.frequency.value=frequency;tone.connect(gain);gain.connect(ctx.destination);
  gain.gain.setValueAtTime(0.001,at);gain.gain.exponentialRampToValueAtTime(NOTE_LEVEL,at+0.02);
  gain.gain.setValueAtTime(NOTE_LEVEL,at+NOTE_LENGTH-0.06);
  gain.gain.exponentialRampToValueAtTime(0.001,at+NOTE_LENGTH-0.01);
  tone.onended=()=>{tone.disconnect();gain.disconnect();};tone.start(at);tone.stop(at+NOTE_LENGTH);
 }
}
