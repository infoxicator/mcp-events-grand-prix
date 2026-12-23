/** Runs the race for ChatGPT Voice on this computer: `npm run chatgpt`. You drive in a window next to ChatGPT. */
import {spawn} from 'node:child_process';

const port=Number(process.env.PORT??5290),local=`http://localhost:${port}`;
if(await fetch(local+'/health').then(()=>true,()=>false)){
 console.error(`Port ${port} is in use. Stop that server, or set another PORT.`);
 process.exit(1);
}
const server=spawn(process.execPath,['--import','tsx','server/index.ts','--production'],{
 stdio:['ignore','ignore','inherit'],env:{...process.env,PORT:String(port),JEV_MOCK:process.env.JEV_MOCK??'1'},
});
for(const signal of ['SIGINT','SIGTERM'] as const)process.on(signal,()=>{server.kill('SIGTERM');process.exit(0);});
server.on('exit',code=>process.exit(code??1));

console.log(`
Race engineer for ChatGPT Voice in Chrome.

  1. Load the MCP Channels extension in chrome://extensions, and refresh chatgpt.com.
     It is extensions/chatgpt-channels-polyfill in github.com/infoxicator/mcp-ext-realtime.
  2. Drive: open  ${local}/?drive&online&laps=5  in a second window, next to ChatGPT.
  3. In ChatGPT, open "MCP Channels" at the bottom right, and attach  ${local}/mcp/realtime
  4. Start Voice, and say: "You are my race engineer. My view and live telemetry are in my video.
     Keep it short, like team radio."

Ctrl+C stops the server.
`);
