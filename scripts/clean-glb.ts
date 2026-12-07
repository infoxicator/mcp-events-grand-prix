import {cleanModel} from '../src/race/clean-model';

type Document=Parameters<typeof cleanModel>[0]&{
 bufferViews:{byteOffset?:number;byteLength:number}[];
};

// Zero the old image bytes as well as replacing the referenced image. Keeping
// geometry offsets stable preserves quantization, animations and inspection poses.
export function stripModelArtwork(doc:Document,binary:Buffer){
 const views=doc.images?.map(image=>image.bufferView)??[];
 cleanModel(doc);
 for(const [index,image] of (doc.images??[]).entries()){
  if(!image.uri||views[index]===undefined)continue;
  const view=doc.bufferViews[views[index]!],start=view.byteOffset??0;
  const pixel=Buffer.from(image.uri.split(',')[1],'base64');
  if(pixel.length>view.byteLength)throw new Error('Clean image exceeds its source buffer view');
  binary.fill(0,start,start+view.byteLength);pixel.copy(binary,start);
  view.byteLength=pixel.length;image.bufferView=views[index];delete image.uri;
 }
}
