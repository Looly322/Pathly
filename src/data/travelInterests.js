import {normalizePace} from './travelPace.js';
export const DEFAULT_INTERESTS = ['CULTURE', 'FOOD'];
export const TRAVEL_INTERESTS = {
 CULTURE:['历史文化','History & culture'], FOOD:['美食','Food'], NATURE:['自然','Nature'],
 SHOPPING:['购物','Shopping'], ART:['艺术','Art'], CITY_WALK:['城市漫步','City walks'],
 ENTERTAINMENT:['娱乐','Entertainment'], NIGHTLIFE:['夜间活动','Nightlife'], FAMILY:['亲子','Family'],
};
export function interestLabels(language){
 return Object.fromEntries(Object.entries(TRAVEL_INTERESTS).map(([id, names])=>[id,names[language==='zh'?0:1]]));
}
export function normalizeInterests(values=DEFAULT_INTERESTS){
 return Array.isArray(values)?[...new Set(values.filter(id=>Object.hasOwn(TRAVEL_INTERESTS,id)))]:[...DEFAULT_INTERESTS];
}
export function normalizePreferences(value={}){
 const {pace,walking='medium',transport='transit'}=value;
 return {pace:normalizePace(pace),walking,transport,interests:normalizeInterests(value.interests)};
}
