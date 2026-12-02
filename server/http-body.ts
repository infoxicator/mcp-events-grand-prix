import type {IncomingMessage} from 'node:http';

export class BodyTooLarge extends Error {}

export async function readNodeJson(req:IncomingMessage,limit:number):Promise<unknown>{
 if(Number(req.headers['content-length'])>limit){
  req.resume();
  throw new BodyTooLarge();
 }
 const chunks:Buffer[]=[];
 let size=0;
 // Leaving the iterator early must not destroy the socket before the 413 can be sent.
 for await(const part of req.iterator({destroyOnReturn:false})){
  const bytes=Buffer.isBuffer(part)?part:Buffer.from(part);
  size+=bytes.length;
  if(size>limit){
   req.resume();
   throw new BodyTooLarge();
  }
  chunks.push(bytes);
 }
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
