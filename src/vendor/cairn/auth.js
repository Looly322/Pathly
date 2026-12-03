// Full Cairn useAuth lifecycle adapted from React to Vue (MIT Thomas Kleinert).
import {ref} from 'vue';import {supabase,isConfigured} from './client.js';
const RECOVERY_KEY='pathly.passwordRecovery';
export const user=ref(null),loading=ref(isConfigured),passwordRecovery=ref(sessionStorage.getItem(RECOVERY_KEY)==='1');
let subscription;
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
export const signUp=(email,password)=>supabase.auth.signUp({email,password,options:{emailRedirectTo:location.origin}});
export const signOut=()=>supabase.auth.signOut();
export const resetPassword=email=>supabase.auth.resetPasswordForEmail(email,{redirectTo:location.origin});
export async function updatePassword(password){const result=await supabase.auth.updateUser({password});if(!result.error){sessionStorage.removeItem(RECOVERY_KEY);passwordRecovery.value=false;await supabase.auth.signOut({scope:'others'}).catch(()=>{});}return result;}
