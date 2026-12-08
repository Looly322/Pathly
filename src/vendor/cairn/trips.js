// Cairn useTrips/useCollaborators query and RPC flows, adapted to Vue/plain JS.
// MIT Thomas Kleinert. Pathly adds versioned documents; no React/Mapbox theme.
import {supabase} from './client.js';
export const TRIP_COLUMNS='id,name,description,start_date,end_date,cover_image_url,owner_id,created_at,updated_at';
export async function unwrap(request){const {data,error}=await request;if(error)throw error;return data;}
export async function loadTrips(){return (await unwrap(supabase.from('trips').select(`${TRIP_COLUMNS},trip_members(count)`))).sort((a,b)=>(b.start_date||b.created_at).localeCompare(a.start_date||a.created_at));}
export const deleteOwnedTrip=id=>unwrap(supabase.rpc('pathly_delete_trip',{p_trip_id:id}));
export const loadMembers=id=>unwrap(supabase.rpc('get_trip_members',{p_trip_id:id}));
export const loadInvites=id=>unwrap(supabase.from('trip_invites').select('id,trip_id,email,role,token,created_at,expires_at').eq('trip_id',id).is('accepted_at',null).order('created_at',{ascending:true}));
// Use Cairn's complete SQL invite flow directly; self-service signup means no
// admin account provisioning or service_role Edge Function is needed.
export const createInvite=(id,email,role)=>unwrap(supabase.rpc('create_trip_invite',{p_trip_id:id,p_email:email,p_role:role}));
export const revokeInvite=token=>unwrap(supabase.rpc('revoke_trip_invite',{p_token:token}));
export const acceptInvite=token=>unwrap(supabase.rpc('accept_trip_invite',{p_token:token}));
export const getInvite=token=>unwrap(supabase.rpc('get_trip_invite',{p_token:token}));
export const removeCollaborator=(id,userId)=>unwrap(supabase.rpc('remove_collaborator',{p_trip_id:id,p_user_id:userId}));
export const changeRole=(id,userId,role)=>unwrap(supabase.rpc('pathly_member_role',{p_trip_id:id,p_user_id:userId,p_role:role}));
