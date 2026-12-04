export const privateHeaders = {'Cache-Control':'no-store','Referrer-Policy':'no-referrer'};
export const json = (value: unknown, status = 200) => Response.json(value,{status,headers:privateHeaders});

export async function readSmallBody(message: Request|Response, limit=4096) {
 if(Number(message.headers.get('Content-Length'))>limit){
  void message.body?.cancel().catch(()=>{});
  return null;
 }
 const stream=message.body?.getReader();
 if(!stream)return '';
 const decoder=new TextDecoder();
 let length=0,body='';
 try{
  while(true){
   const {value,done}=await stream.read();
   if(done)return body+decoder.decode();
   length+=value.byteLength;
   if(length>limit){
    void stream.cancel().catch(()=>{});
    return null;
   }
   body+=decoder.decode(value,{stream:true});
  }
 }finally{
  stream.releaseLock();
 }
}
