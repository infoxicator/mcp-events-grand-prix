import {VEHICLE} from '../vehicle';
import {clamp, engineBands, engineBlend, gearboxPitch, type cameraProfile, type spatialMix} from './mix';
import type {Mastering} from './mastering';
import {gain, loopLayer, retireSource, sampleRateRatio, source, target, type SampleBank} from './samples';

export type Perspective = ReturnType<typeof cameraProfile>;
export type PositionMix = ReturnType<typeof spatialMix>;
export interface PowerSample {
 rpm: number;
 throttle: number;
 speed: number;
 gear: number;
 ersPower: number;
 onRevLimiter: boolean;
 pitLimit: boolean;
}

const revMatchRise = .035, revMatchRelease = .115;

export function createPowerUnit(context: AudioContext, bank: SampleBank, master: Mastering, fallback: AudioBuffer,
 seed: number, detailed: boolean) {
 const engineGain = gain(context, 1), shift = gain(context, 1), limiter = gain(context, 1);
 const engineFilter = context.createBiquadFilter();
 engineFilter.type = 'lowpass';
 engineFilter.Q.value = .45;
 const body = context.createBiquadFilter();
 body.type = 'lowshelf';
 body.frequency.value = 245;
 const pan = context.createStereoPanner();
 const cabin = gain(context), circuit = gain(context), street = gain(context);
 engineGain.connect(shift).connect(limiter).connect(engineFilter).connect(body).connect(pan);
 pan.connect(master.buses.engine);
 pan.connect(cabin).connect(master.reverbs.cockpit);
 pan.connect(circuit).connect(master.reverbs.circuit);
 pan.connect(street).connect(master.reverbs.street);

 const faders = engineBlend(4000, 0);
 const bands = engineBands.map((band, index) => loopLayer(context, bank, band.id, engineGain, seed + index));
 const chassis = detailed && loopLayer(context, bank, 'engine-body', engineGain, seed);
 const fallbackTone = context.createBiquadFilter();
 fallbackTone.type = 'lowpass';
 fallbackTone.Q.value = .45;
 fallbackTone.frequency.value = 520;
 fallbackTone.connect(engineGain);
 let pulse: {node: AudioBufferSourceNode; level: GainNode} | undefined;

 const mechanics = context.createStereoPanner();
 const mechanicalFilter = context.createBiquadFilter();
 mechanicalFilter.type = 'lowpass';
 mechanicalFilter.Q.value = .5;
 mechanicalFilter.connect(mechanics).connect(master.buses.drivetrain);
 const gearbox = detailed && loopLayer(context, bank, 'gearbox', mechanicalFilter, seed);
 const turbo = detailed && loopLayer(context, bank, 'turbo', mechanicalFilter, seed);
 const inverter = detailed && loopLayer(context, bank, 'inverter', mechanicalFilter, seed);

 let lastGear = 0, lastRpm = 0, boost = 0, lastCut = -1, limiterNext = 0, lastUpdate = 0;
 let lastShift = -1;
 let revMatch: {start: number; rpmRise: number} | undefined;
 function quiet() {
  const now = context.currentTime;
  for (const layer of bands) layer.stop();
  chassis && chassis.stop();
  if (pulse) {
   retireSource(pulse.node, pulse.level, now);
   pulse = undefined;
  }
  gearbox && gearbox.stop();
  turbo && turbo.stop();
  inverter && inverter.stop();
  if (lastGear) {
   shift.gain.cancelScheduledValues(now);
   shift.gain.setTargetAtTime(1, now, .012);
   lastCut = -1;
  }
  lastGear = 0;
  lastShift = -1;
  revMatch = undefined;
  boost = 0;
  lastUpdate = 0;
  if (limiterNext) {
   limiter.gain.cancelScheduledValues(now);
   limiter.gain.setTargetAtTime(1, now, .014);
   limiterNext = 0;
  }
 }

 return {
  quiet,
  update(sample: PowerSample, profile: Perspective, spatial: PositionMix, streetCircuit: boolean, weight = 1) {
   const now = context.currentTime, {rpm, throttle, gear, speed, ersPower} = sample;
   let change: 'shift-up' | 'shift-down' | undefined;
   if (lastGear && gear > 0 && lastGear !== gear) {
    // Only sound one mechanical engagement for a continuous gear change.
    // Large jumps are normally a camera cut, a seek or a lost snapshot.
    if (detailed && speed > 12 && !sample.pitLimit && now - lastUpdate < .24 && now - lastShift > .085
     && Math.abs(gear - lastGear) === 1 && (gear < lastGear || throttle > .12)) {
     change = gear > lastGear ? 'shift-up' : 'shift-down';
     lastShift = now;
    }
    revMatch = undefined;
    if (gear > lastGear && now - lastCut > .044) {
     shift.gain.cancelScheduledValues(now);
     shift.gain.setTargetAtTime(.55 - .32 * throttle, now, .006);
     shift.gain.setTargetAtTime(1, now + .038, .013);
     lastCut = now;
    } else if (gear < lastGear && !sample.pitLimit && speed > 12 && rpm > 4600) {
     revMatch = {start: now, rpmRise: clamp(rpm - lastRpm, 0, 2500)};
    }
   }
   lastGear = gear;
   lastRpm = rpm;

   let engineRpm = rpm, engineThrottle = throttle;
   if (revMatch) {
    const age = now - revMatch.start;
    if (age >= revMatchRise + revMatchRelease || sample.pitLimit || gear <= 0) {
     revMatch = undefined;
    } else {
     // Spin up to the lower gear, briefly overshoot, then settle back onto overrun.
     const rise = clamp(age / revMatchRise);
     const blip = rise * (1 - clamp((age - revMatchRise) / revMatchRelease)) ** 2;
     const overshoot = Math.min(rpm * .075, Math.max(0, 13000 - rpm));
     engineRpm += overshoot * blip - revMatch.rpmRise * (1 - rise);
     engineThrottle += (1 - throttle) * .69 * blip;
    }
   }

   const mix = engineBlend(engineRpm, engineThrottle, spatial.pitch, faders);
   const ratio = clamp(speed / 95);
   const load = (detailed ? .81 : .46) * profile.exhaust * spatial.gain * weight * (.53 + .47 * engineThrottle);
   // Let the new ratio settle during the ignition cut, before power returns.
   const changing = revMatch || now - lastCut < .082;
   const pitchSmooth = changing ? .009 : .026;
   let missingPower = 0;
   for (let i = 0; i < bands.length; i++) {
    if (!bands[i](mix[i].gain * load, mix[i].rate, changing ? .013 : .043, pitchSmooth)) missingPower += mix[i].gain ** 2;
   }
   if (missingPower > .001 && !pulse) {
    const level = gain(context);
    level.connect(fallbackTone);
    const node = source(context, fallback, level, true, now, sampleRateRatio(engineRpm, spatial.pitch));
    node.onended = () => { node.disconnect(); level.disconnect(); };
    pulse = {node, level};
   }
   if (pulse && missingPower <= .001) {
    retireSource(pulse.node, pulse.level, now, .045);
    pulse = undefined;
   } else if (pulse) {
    target(pulse.node.playbackRate, sampleRateRatio(engineRpm, spatial.pitch), now, revMatch ? .012 : .027);
    target(pulse.level.gain, .40 * load * Math.sqrt(missingPower), now, .06);
   }
   chassis && chassis(load * (.46 + .15 * engineThrottle), clamp(engineRpm / 9000 * spatial.pitch, .3, 2.2), .05, pitchSmooth);

   const cutoff = Math.min(profile.cutoff * (.78 + .22 * throttle), spatial.cutoff);
   target(engineFilter.frequency, cutoff, now, .050);
   target(body.gain, 12 * profile.cabin + .6 + .8 * throttle, now, .10);
   target(mechanicalFilter.frequency, Math.min(spatial.cutoff, cutoff * .90, 2800), now, .07);
   target(pan.pan, spatial.pan, now, .040);
   target(mechanics.pan, spatial.pan, now, .055);
   target(cabin.gain, profile.cabin, now, .16);
   target(circuit.gain, streetCircuit ? 0 : profile.world, now, .18);
   target(street.gain, streetCircuit ? profile.world * 1.26 : 0, now, .18);

   if (sample.onRevLimiter || sample.pitLimit) {
    const period = sample.pitLimit ? .065 : .043;
    if (limiterNext < now) limiterNext = now;
    while (limiterNext < now + .057) {
     limiter.gain.setTargetAtTime(sample.pitLimit ? .27 : .60, limiterNext, .0045);
     limiter.gain.setTargetAtTime(1, limiterNext + period * .39, .008);
     limiterNext += period;
    }
   } else if (limiterNext) {
    limiter.gain.cancelScheduledValues(now);
    limiter.gain.setTargetAtTime(1, now, .009);
    limiterNext = 0;
   }

   const mechanicalLevel = profile.drivetrain * spatial.gain * weight * .65;
   const elapsed = lastUpdate === 0 ? .016 : clamp(now - lastUpdate, 0, .1);
   lastUpdate = now;
   const spool = (.18 + throttle * .82) * clamp((rpm - 3700) / 8700);
   boost += (spool - boost) * (1 - Math.exp(-elapsed / (throttle < .1 ? .19 : .39)));
   // The straight-cut gears are still driven by the rear wheels on lift.
   // Spool decays more slowly than the throttle plate closes.
   const coast = (1 - throttle) * clamp((rpm - 5200) / 6200);
   gearbox && gearbox(mechanicalLevel * (throttle * .035 + coast * .032 + .016) * clamp(speed / 25),
    gearboxPitch(speed, gear) * spatial.pitch, .035, pitchSmooth);
   turbo && turbo(mechanicalLevel * (boost * .027 + Math.max(0, boost - spool) * .043),
    (.45 + boost * .82) * spatial.pitch);
   const electricalLoad = clamp(ersPower / (VEHICLE.ersPower / 1e3), -1, 1);
   const motorWhine = .027 * Math.max(0, electricalLoad) + .043 * Math.max(0, -electricalLoad);
   inverter && inverter(mechanicalLevel * motorWhine * clamp(speed / 22),
    (.63 + ratio * .63 + electricalLoad * .22) * spatial.pitch);
   return change;
  },
 };
}
