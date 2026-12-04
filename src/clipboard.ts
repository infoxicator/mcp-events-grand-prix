/** Called directly from a click: legacy copy works in sandbox hosts that deny Async Clipboard. */
export async function copyInvitation(input:HTMLInputElement|HTMLTextAreaElement):Promise<boolean>{
 const value=input.value;
 input.focus({preventScroll:true});
 input.select();
 try{if(document.execCommand('copy'))return true;}catch{}
 return copyText(value);
}

export async function copyText(value:string):Promise<boolean>{
 try{await navigator.clipboard.writeText(value);return true;}catch{return false;}
}

/** Leave the field selected on failure and ignore a completion for an older invitation. */
export async function copyField(button:HTMLButtonElement,input:HTMLInputElement,success:string,failure:string,isCurrent=()=>true){
 if(button.disabled||!input.value)return;
 const value=input.value;
 button.disabled=true;
 button.setAttribute('aria-busy','true');
 try{
  const copied=await copyInvitation(input);
  if(!button.isConnected||!isCurrent()||input.value!==value)return;
  button.textContent=copied?success:failure;
  if(!copied&&document.activeElement===input)input.select();
  return copied;
 }finally{
  button.disabled=false;
  button.removeAttribute('aria-busy');
 }
}
