import {supabase} from '../vendor/cairn/client.js';
import {unwrap} from '../vendor/cairn/trips.js';

export const friendAction=(action,args={})=>unwrap(supabase.rpc('pathly_friends',{p_action:action,...args}));
export const friendError=error=>({
 FRIEND_CODE_NOT_FOUND:'找不到这个好友码。',
 FRIENDSHIP_CHANGED:'申请状态已变化，请刷新。',
 FRIEND_REQUIRED:'只有已添加的好友可以接收站内邀请。',
 TRIP_OWNER_REQUIRED:'只有旅行创建者可以发送邀请。',
 ALREADY_MEMBER:'这位好友已经是旅行成员。',
 INVITATION_UNAVAILABLE:'邀请已失效，请刷新。',
})[error.message]|| (error.code==='PGRST202'?'好友服务尚未部署。':'暂时无法同步，请重试。');
