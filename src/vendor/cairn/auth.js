// Full Cairn useAuth lifecycle adapted from React to Vue (MIT Thomas Kleinert).
import {emailConfirmationUrl} from '../../services/inviteUrls.js';
import {ref} from 'vue';import {supabase,isConfigured,initialAuthUrl} from './client.js';
const RECOVERY_KEY='pathly.passwordRecovery';
export const user=ref(null),loading=ref(isConfigured),passwordRecovery=ref(sessionStorage.getItem(RECOVERY_KEY)==='1');
let subscription;
const confirmationUrl=token=>emailConfirmationUrl(location.href,token);
const confirmationEmailKey='pathly.pendingConfirmationEmail';
export const pendingConfirmationEmail=()=>sessionStorage.getItem(confirmationEmailKey)||'';
export function rememberConfirmationEmail(email){sessionStorage.setItem(confirmationEmailKey,email);}

export async function finishEmailConfirmation(){
 const url=new URL(initialAuthUrl);
 if(url.searchParams.get('auth')!=='confirm-email')return null;
 const fragment=new URLSearchParams(url.hash.slice(1));
 const value=key=>url.searchParams.get(key)||fragment.get(key);
 const errorCode=value('error_code')||value('error');
 const tokenHash=value('token_hash');
 const accessToken=value('access_token');
 try{
  if(errorCode)return {status:'failed',code:errorCode};
  if(tokenHash){
   const {data,error}=await supabase.auth.verifyOtp({token_hash:tokenHash,type:'email'});
   if(error)return {status:'failed',code:error.code};
   if(data.user?.email_confirmed_at)return {status:data.session?'signedIn':'verified',email:data.user.email};
  }else if(accessToken){
   const {data}=await supabase.auth.getSession();
   if(data.session?.access_token===accessToken){
    const {data:verified,error}=await supabase.auth.getUser(accessToken);
    if(!error&&verified.user?.email_confirmed_at)return {status:'signedIn',email:verified.user.email};
   }
  }
  return {status:'failed'};
 }catch{
  return {status:'failed',code:'network'};
 }finally{
  for(const key of ['auth','invite','token_hash','type','code','error','error_code','error_description','access_token','refresh_token'])url.searchParams.delete(key);
  url.hash='trip-planner';
  history.replaceState(history.state,'',url);
 }
}
export async function startAuth(){
 if(!supabase)return;
 const result=supabase.auth.onAuthStateChange((event,session)=>{
  user.value=session?.user??null;loading.value=false;
  if(event==='PASSWORD_RECOVERY'){sessionStorage.setItem(RECOVERY_KEY,'1');passwordRecovery.value=true;}
  if(event==='SIGNED_OUT'){sessionStorage.removeItem(RECOVERY_KEY);passwordRecovery.value=false;}
 });subscription=result.data.subscription;
 const {data,error}=await supabase.auth.getSession();if(!error)user.value=data.session?.user??null;loading.value=false;
}
export function stopAuth(){subscription?.unsubscribe();}
export const signIn=(email,password)=>supabase.auth.signInWithPassword({email,password});
export const signUp=(email,password,token)=>supabase.auth.signUp({email,password,options:{emailRedirectTo:confirmationUrl(token)}});
export const resendConfirmation=(email,token)=>supabase.auth.resend({type:'signup',email,options:{emailRedirectTo:confirmationUrl(token)}});
export const signOut=()=>supabase.auth.signOut();
export const resetPassword=email=>supabase.auth.resetPasswordForEmail(email,{redirectTo:location.origin});
export async function updatePassword(password){const result=await supabase.auth.updateUser({password});if(!result.error){sessionStorage.removeItem(RECOVERY_KEY);passwordRecovery.value=false;await supabase.auth.signOut({scope:'others'}).catch(()=>{});}return result;}
