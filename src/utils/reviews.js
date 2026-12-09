const listings=[
 {names:['景山公园','Jingshan Park'],cities:['北京','北京市','Beijing'],url:'https://you.ctrip.com/sight/beijing1/5170.html#commentModule'},
 {names:['北海公园','Beihai Park'],cities:['北京','北京市','Beijing'],url:'https://you.ctrip.com/sight/beijing1/232.html#commentModule'},
 {names:['天安门','天安门城楼'],cities:['北京','北京市','Beijing'],url:'https://you.ctrip.com/sight/beijing1/52666.html'},
 {names:['南池子美术馆'],cities:['北京','北京市','Beijing'],url:'https://you.ctrip.com/sight/beijing1/5713921.html#commentModule'},
 {names:['故宫博物院','故宫','Forbidden City','The Palace Museum'],cities:['北京','北京市','Beijing'],url:'https://you.ctrip.com/sight/beijing1/229.html'},
 {names:['东京塔','東京タワー','Tokyo Tower'],cities:['东京','東京','Tokyo'],url:'https://you.ctrip.com/destinationsite/sight/tokyo294/13230-sight.html'},
];
const key=value=>String(value||'').trim().normalize('NFKC').toLowerCase();
export function verifiedCtripUrl(value){
 try{
  const url=new URL(value);
  return url.origin==='https://you.ctrip.com'&&!url.username&&!url.password&&!url.search&&
   /^\/(?:destinationsite\/)?sight\/[a-z0-9]+\/\d+(?:-sight)?\.html$/i.test(url.pathname)&&
   (!url.hash||url.hash==='#commentModule');
 }catch{return false;}
}
export function touristReviewLink(place,destination={}){
 if(verifiedCtripUrl(place.reviewUrl))return {url:place.reviewUrl};
 const city=destination.displayName||destination.canonicalName||destination.city||place.city;
 const cities=[city,destination.canonicalName,destination.city,place.city].map(key);
 const names=[place.name,place.nameZh,place.nameZhHans,place.nameLocal,place.nameEnglish].map(key);
 const direct=listings.find(entry=>entry.names.some(name=>names.includes(key(name)))&&entry.cities.some(name=>cities.includes(key(name))));
 return direct ? {url:direct.url} : null;
}
