import {expect,it,vi} from 'vitest';
import {createDriveAudio} from '../src/race/drive-audio';
import {createRace} from '../src/race/physics';
import {getTrack} from '../src/race/track';

it('starts muted and only opens the device for playback after sound is enabled',()=>{
 const open=vi.fn();
 class Device{
  constructor(){open();throw Error('No playback device in this test');}
 }
 vi.stubGlobal('window',{AudioContext:Device});
 try{
  const audio=createDriveAudio();
  expect(audio.isEnabled()).toBe(false);
  audio.unlock();
  audio.setVisible(false);
  audio.setVisible(true);
  const race=createRace();
  const track=getTrack('monza');
  const frame={camera:'cockpit',visible:true,connected:true,replay:false};
  race.phase='lights';
  audio.update(race,'a',track,frame);
  audio.playStartBeep(false);
  race.phase='racing';
  audio.update(race,'a',track,frame);
  audio.playStartBeep(true);
  audio.playImpact(.8);
  expect(open).not.toHaveBeenCalled();

  audio.setEnabled(true);
  expect(audio.isEnabled()).toBe(true);
  expect(open).not.toHaveBeenCalled();
  audio.playStartBeep(false);
  expect(open).toHaveBeenCalledOnce();

  audio.setEnabled(false);
  audio.unlock();
  audio.playStartBeep(true);
  expect(open).toHaveBeenCalledOnce();
  audio.dispose();
 }finally{vi.unstubAllGlobals();}
});
