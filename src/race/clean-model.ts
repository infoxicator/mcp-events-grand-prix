// Only surface photographs, geometric masks and race-distance markers are
// carried through. New Blender image atlases default to a plain finish.
const surfaceImage = /^(?:asphalt-color|grass-color|formed-concrete|gravel(?:-margin)?|rubber|fence|brake-(?:50|80|100|150|200|300)|grid-numbers|pit-hatch|leaves-(?:oak|pine|poplar)|bracken|hornbeam|downland|park-horizon|union-jack|pub-(?:render|slate)|Boot contact|Service sole occlusion|supporter-(?:normal|orm)|service-orm)$/;

interface ModelDocument {
 images?:{name?:string;uri?:string;bufferView?:number;mimeType?:string}[];
 nodes?:{name?:string;mesh?:number}[];
}

// Opaque 1px neutral finish. Keep a map bound because several material
// shaders use its UVs for moving lights, pit staff and wet-road effects.
export const neutralImage='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNonzIbAANcAbf93GFzAAAAAElFTkSuQmCC';
export const rubberImage='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOQkVUAAACyAFqUEW8wAAAAAElFTkSuQmCC';

export function cleanModel(doc:ModelDocument){
 for(const image of doc.images??[]){
  if(surfaceImage.test(image.name??''))continue;
  image.uri=image.name==='slick-print'?rubberImage:neutralImage;
  delete image.bufferView;
  image.mimeType='image/png';
 }
 for(const node of doc.nodes??[]){
  // Remove the mesh binding before loading, batching, shadow generation or
  // inspection. A later visibility/LOD update cannot resurrect a transfer.
  // The safety GT's bonnet emblem shares its static machined trim mesh.
  if(/^(?:ConformalDecals(?:_|$)|Number[AB]_MarkWhite$|DRS_(?:BrandBlue|MarkWhite)$|Chassis_(?:MarkWhite|HaloInk)$|Steering_VisorInk$|Helmet_MarkWhite$|Machined alloy$)/.test(node.name??''))delete node.mesh;
 }
}
