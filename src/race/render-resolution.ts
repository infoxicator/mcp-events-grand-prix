export type GraphicsQuality='auto'|'high';
const storageKey='jev.graphics.quality.v1';

// A launch URL can pin a preset for a particular camera or event screen.
// Only an explicit choice in race setup changes the device preference.
export function graphicsQuality(params:URLSearchParams):GraphicsQuality{
 const override=params.get('quality');
 if(override==='auto'||override==='high')return override;
 try{return localStorage.getItem(storageKey)==='high'?'high':'auto';}
 catch{return 'auto';}
}

export function saveGraphicsQuality(quality:GraphicsQuality){
 try{localStorage.setItem(storageKey,quality);}
 catch{/* Keep the in-memory selection even in a private browsing context. */}
}

// Size by physical pixels. Giving every canvas a fixed fraction of CSS
// resolution penalises a single game window as much as a busy multi-seat rig.
export function racePixelRatio(width:number,height:number,dpr:number,tier:number,high:boolean,feed?:'standard'|'dense'){
 const pixels=Math.max(1,width*height);
 if(feed&&!high){
  // Retain the original simultaneous three-window pixel budget. Stay at
  // the sharper level in smaller venues unless the GPU is under load.
  const density=Math.min(1,Math.max(1,dpr)*.8);
  const ratio=density*(tier>=4||feed==='dense'?.83*.83:.83);
  return Math.min(ratio,Math.sqrt((tier>=4?921_600:1_440_000)/pixels));
 }
 // Supersample small and single-density views up to 1920 × 1080. Larger
 // screens already resolve fine detail and keep their physical pixel ratio.
 const oversample=Math.min(1.2,Math.sqrt(2_073_600/pixels));
 const ratio=high?Math.min(2,Math.max(1,oversample,dpr)):
  Math.min(Math.max(1,dpr),[1.5,1.25,1.08,1,1][tier])*[1,1,1,.82,.69][tier];
 const budget=high?8_294_400:[3_686_400,2_560_000,2_073_600,1_440_000,921_600][tier];
 return Math.min(ratio,Math.sqrt(budget/pixels));
}
