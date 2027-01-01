import type {ReplayDriver,ReplayPoint,ReplayTiming} from './replay';
import type {ReplayMotion} from './replay-motion';

export type ReplayCamera='overview'|'follow'|'chase';
export interface ReplayMap {
 setCamera?(next:ReplayCamera):void;
 draw(time:number,selected:number):void;
 dispose():void;
}

export function replayBounds(track:ReplayPoint[]){
 if(track.length<2)return null;
 const bounds={left:Infinity,right:-Infinity,bottom:Infinity,top:-Infinity,base:Infinity};
 for(const [x,y,z] of track){
  if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z))return null;
  bounds.left=Math.min(bounds.left,x);bounds.right=Math.max(bounds.right,x);
  bounds.bottom=Math.min(bounds.bottom,y);bounds.top=Math.max(bounds.top,y);bounds.base=Math.min(bounds.base,z);
 }
 return bounds.left===bounds.right&&bounds.bottom===bounds.top?null:bounds;
}

export function visitReplayCars(race:ReplayTiming,positions:ReplayMotion,time:number,selected:number,
 visit:(driver:ReplayDriver,point:ReplayPoint,focus:boolean)=>void){
 let focused:ReplayDriver|undefined,focusPoint:ReplayPoint|undefined;
 for(const driver of race.drivers){
  if(time>driver.end+(driver.out?2000:18_000))continue;
  const point=positions.point(driver.number,time);
  if(!point||!Number.isFinite(point[0])||!Number.isFinite(point[1])||!Number.isFinite(point[2]))continue;
  if(driver.number===selected){focused=driver;focusPoint=point;}
  else visit(driver,point,false);
 }
 if(focused&&focusPoint)visit(focused,focusPoint,true);
}

export function createReplayMap(canvas:HTMLCanvasElement,race:ReplayTiming,positions:ReplayMotion):ReplayMap{
 const context=canvas.getContext('2d'),bounds=replayBounds(positions.track);
 if(!context||!bounds)return {draw(){},dispose(){}};
 const {left,right,bottom,top}=bounds;
 const centreX=(left+right)/2,centreY=(bottom+top)/2;
 const trackWidth=right-left,trackHeight=top-bottom;
 let disposed=false,w=0,h=0,rotate=false,scale=1,route:Path2D;
 let startX=0,startY=0,startAngle=0;
 const screenX=(x:number,y:number)=>w/2+(rotate?y-centreY:x-centreX)*scale;
 const screenY=(x:number,y:number)=>h/2+(rotate?x-centreX:centreY-y)*scale;

 function resize(width:number,height:number){
  w=width;h=height;
  const margin=Math.min(55,w*.12,h*.14);
  rotate=(w>=h)!==(trackWidth>=trackHeight);
  scale=Math.min((w-margin*2)/(rotate?trackHeight:trackWidth),(h-margin*2)/(rotate?trackWidth:trackHeight));
  route=new Path2D();
  const [[x,y]]=positions.track;
  startX=screenX(x,y);startY=screenY(x,y);route.moveTo(startX,startY);
  let tangentSet=false;
  for(let i=1;i<positions.track.length;i++){
   const [px,py]=positions.track[i],sx=screenX(px,py),sy=screenY(px,py);
   route.lineTo(sx,sy);
   if(!tangentSet&&(sx!==startX||sy!==startY)){startAngle=Math.atan2(sy-startY,sx-startX);tangentSet=true;}
  }
  route.closePath();
 }

 const car=(driver:ReplayDriver,[x,y]:ReplayPoint,focus:boolean)=>{
  const atX=screenX(x,y),atY=screenY(x,y);
  context.beginPath();context.arc(atX,atY,focus?7:4.5,0,Math.PI*2);
  context.fillStyle=driver.color;context.fill();
  context.strokeStyle=focus?'#fff':'#131a20';context.lineWidth=focus?2:1;context.stroke();
  // Label the selected car only. On the grid, several markers can share a few pixels.
  if(!focus)return;
  const labelWidth=32;
  const placeLeft=atX+9+labelWidth>w-4;
  const labelX=placeLeft?atX-9:atX+9;
  const labelY=atY<23?atY+20:atY-8;
  context.textAlign=placeLeft?'right':'left';
  context.font='700 12px system-ui';
  context.strokeStyle='#11171c';context.lineWidth=3;
  context.strokeText(driver.code,labelX,labelY,labelWidth);
  context.fillStyle='#f3fafa';context.fillText(driver.code,labelX,labelY,labelWidth);
 };
 const strokes=[['#4b5c62',15],['#292f35',12],['#81969a',1]] as const;
 return {draw(time,selected){
  if(disposed||!canvas.clientWidth||!canvas.clientHeight)return;
  if(w!==canvas.clientWidth||h!==canvas.clientHeight)resize(canvas.clientWidth,canvas.clientHeight);
  const ratio=Math.min(2,globalThis.devicePixelRatio||1),width=Math.round(w*ratio),height=Math.round(h*ratio);
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
  context.setTransform(ratio,0,0,ratio,0,0);
  context.clearRect(0,0,w,h);
  context.lineCap=context.lineJoin='round';
  for(const [color,width] of strokes){context.strokeStyle=color;context.lineWidth=width;context.stroke(route);}
  context.save();
  context.translate(startX,startY);
  context.rotate(startAngle);
  context.fillStyle='#f1f7f8';context.fillRect(-2,-7,4,14);
  context.restore();
  visitReplayCars(race,positions,time,selected,car);
 },dispose(){
  if(disposed)return;
  disposed=true;
  context.resetTransform();
  context.clearRect(0,0,canvas.width,canvas.height);
 }};
}
