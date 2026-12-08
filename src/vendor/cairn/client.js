// Adapted from Cairn src/lib/supabase.ts (MIT, Thomas Kleinert).
import {createClient} from '@supabase/supabase-js';
const url=import.meta.env.VITE_SUPABASE_URL;
const key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY||import.meta.env.VITE_SUPABASE_ANON_KEY;
// Never instantiate a browser client with an administrative key.
function publicKey(value){if(!value||value.startsWith('sb_secret_'))return false;if(value.startsWith('sb_publishable_'))return true;try{return JSON.parse(atob(value.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role==='anon';}catch{return false;}}
export const isConfigured=Boolean(url?.startsWith('https://')&&publicKey(key));
export const initialAuthUrl=location.href;
export const supabase=isConfigured?createClient(url,key):null;
let signupsPromise;
export function signupsEnabled(){
 if(!isConfigured)return Promise.resolve(false);
 return signupsPromise??=fetch(`${url}/auth/v1/settings`,{headers:{apikey:key}}).then(r=>r.ok?r.json():null).then(cfg=>cfg?!cfg.disable_signup:true).catch(()=>true);
}
