// Intercept the Playwright fixture's callback at the Node process boundary.
const fetchFromNetwork=globalThis.fetch;
globalThis.fetch=async (input,options)=>{
 if(input!=='https://connectors.api.openai.com/webhook/mcp-events/playwright-node'){
  return fetchFromNetwork(input,options);
 }
 const body=JSON.parse(options.body);
 return body.type==='verification'?Response.json({challenge:body.challenge}):new Response(null,{status:204});
};
