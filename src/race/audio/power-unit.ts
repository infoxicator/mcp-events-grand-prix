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

export function createPowerUnit(context: AudioContext, bank: SampleBank, master: Mastering, fallback: AudioBuffer,
 seed: number, detailed: boolean) {
 const engineGain = gain(context), shift = gain(context, 1), limiter = gain(context, 1);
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

 const bands = engineBands.map((band, index) => loopLayer(context, bank, band.id, engineGain, seed + index));
 let pulse: {node: AudioBufferSourceNode; level: GainNode} | undefined;

 const mechanics = context.createStereoPanner();
 const mechanicalFilter = context.createBiquadFilter();
 mechanicalFilter.type = 'lowpass';
 mechanicalFilter.Q.value = .5;
 mechanicalFilter.connect(mechanics).connect(master.buses.drivetrain);
 const gearbox = detailed && loopLayer(context, bank, 'gearbox', mechanicalFilter, seed);
 const turbo = detailed && loopLayer(context, bank, 'turbo', mechanicalFilter, seed);
 const inverter = detailed && loopLayer(context, bank, 'inverter', mechanicalFilter, seed);

 let lastGear = 0, boost = 0, lastCut = -1, limiterNext = 0, lastUpdate = 0;
 function quiet() {
  const now = context.currentTime;
  for (const layer of bands) layer.stop();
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
   const mix = engineBlend(rpm, throttle, spatial.pitch);
   const ratio = clamp(speed / 95);
   const load = (detailed ? .81 : .46) * profile.exhaust * spatial.gain * weight * (.53 + .47 * throttle);
   let missingPower = 0;
   for (let i = 0; i < bands.length; i++) {
    if (!bands[i](mix[i].gain * load, mix[i].rate)) missingPower += mix[i].gain ** 2;
   }
   if (missingPower > .001 && !pulse) {
    const level = gain(context);
    level.connect(engineGain);
    const node = source(context, fallback, level, true, now, sampleRateRatio(rpm, spatial.pitch));
    node.onended = () => { node.disconnect(); level.disconnect(); };
    pulse = {node, level};
   }
   if (pulse) {
    target(pulse.node.playbackRate, sampleRateRatio(rpm, spatial.pitch), now, .027);
    target(pulse.level.gain, .69 * load * Math.sqrt(missingPower), now, .06);
   }

   const cutoff = Math.min(profile.cutoff * (.78 + .22 * throttle), spatial.cutoff);
   target(engineFilter.frequency, cutoff, now, .074);
   target(body.gain, 12 * profile.cabin + .6 + .8 * throttle, now, .10);
   target(mechanicalFilter.frequency, Math.min(spatial.cutoff, cutoff * .90, 2800), now, .07);
   target(pan.pan, spatial.pan, now, .040);
   target(mechanics.pan, spatial.pan, now, .055);
   target(cabin.gain, profile.cabin, now, .16);
   target(circuit.gain, streetCircuit ? 0 : profile.world, now, .18);
   target(street.gain, streetCircuit ? profile.world * 1.26 : 0, now, .18);

   if (lastGear && gear > 0 && lastGear !== gear && now - lastCut > .044) {
    const upshift = gear > lastGear;
    shift.gain.cancelScheduledValues(now);
    shift.gain.setTargetAtTime(upshift ? .47 : .74, now, .008);
    shift.gain.setTargetAtTime(1, now + (upshift ? .032 : .025), .016);
    lastCut = now;
   }
   lastGear = gear;
   if (sample.onRevLimiter || sample.pitLimit) {
    const period = sample.pitLimit ? .065 : .043;
    if (limiterNext < now) limiterNext = now;
    while (limiterNext < now + .057) {
     limiter.gain.setTargetAtTime(sample.pitLimit ? .27 : .42, limiterNext, .0028);
     limiter.gain.setTargetAtTime(1, limiterNext + period * .39, .005);
     limiterNext += period;
    }
   } else if (limiterNext) {
    limiter.gain.cancelScheduledValues(now);
    limiter.gain.setTargetAtTime(1, now, .009);
    limiterNext = 0;
   }

   const mechanicalLevel = profile.drivetrain * spatial.gain * weight;
   const elapsed = lastUpdate === 0 ? .016 : clamp(now - lastUpdate, 0, .1);
   lastUpdate = now;
   const spool = (.18 + throttle * .82) * clamp((rpm - 3700) / 8700);
   boost += (spool - boost) * (1 - Math.exp(-elapsed / (throttle < .1 ? .19 : .39)));
   gearbox && gearbox(mechanicalLevel * (throttle * .037 + .012) * clamp(speed / 25), gearboxPitch(speed, gear) * spatial.pitch);
   turbo && turbo(mechanicalLevel * boost * .025, (.45 + boost * .82) * spatial.pitch);
   const electricalLoad = clamp(ersPower / (VEHICLE.ersPower / 1e3), -1, 1);
   const motorWhine = .027 * Math.max(0, electricalLoad) + .043 * Math.max(0, -electricalLoad);
   inverter && inverter(mechanicalLevel * motorWhine * clamp(speed / 22),
    (.63 + ratio * .63 + electricalLoad * .22) * spatial.pitch);
  },
 };
}
