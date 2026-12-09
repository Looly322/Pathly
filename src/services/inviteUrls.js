export function validInviteToken(value){
 return typeof value==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}
export function publicPathlyUrl(config=import.meta.env?.VITE_PATHLY_PUBLIC_URL){
 try{
  const url=new URL(config);
  if(url.protocol==='https:'&&!url.username&&!url.password&&!url.search&&!url.hash&&
     !/^(localhost|127\.|\[::1\])/.test(url.hostname))return url;
 }catch{}
 return null;
}
export function invitationUrl(token,base=publicPathlyUrl()){
 if(!base||!validInviteToken(token))throw Error('INVITE_PUBLIC_URL_REQUIRED');
 const url=new URL(base);
 url.hash='invite='+token;
 return url.href;
}
export function emailConfirmationUrl(current,token,base=publicPathlyUrl()){
 if(token&&(!validInviteToken(token)||!base))throw Error('INVITE_PUBLIC_URL_REQUIRED');
 const url=token?new URL(base):new URL(current);
 url.search='?auth=confirm-email';
 url.hash='';
 if(token)url.searchParams.set('invite',token);
 return url.href;
}
