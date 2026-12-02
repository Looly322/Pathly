// Local PostgreSQL/RLS contract test, NOT Supabase or real-account acceptance.
// PGlite is an isolated test dependency, not shipped in the website.
import fs from 'node:fs';import assert from 'node:assert/strict';
const {PGlite}=await import(process.env.PATHLY_PGLITE_MODULE||'@electric-sql/pglite');
const db=new PGlite();let checks=0;
try{
 await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema public,auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;create publication supabase_realtime;`);
 for(const f of ['001_cairn_collaboration.sql','002_pathly_documents.sql'])await db.exec(fs.readFileSync(new URL('../supabase/migrations/'+f,import.meta.url),'utf8'));
 const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',C='33333333-3333-4333-8333-333333333333';
 for(const id of [A,B,C])await db.query('insert into auth.users values($1,$2)',[id,id+'@sql-test.invalid']);
 async function as(id){await db.exec('reset role;set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);}
 async function rejects(sql,args,code){await assert.rejects(db.query(sql,args),e=>e.code===code);checks++;}
 // Deliberately minimal SQL contract input, not a synthetic website/demo trip.
 const snapshot={plan:{days:[{}]},settings:{date:'2026-12-02'},destination:{},places:[]};
 await as(A);let doc=(await db.query('select * from public.pathly_create_trip($1,$2)',['SQL contract only',snapshot])).rows[0];
 const id=doc.trip_id;assert.equal(doc.revision,1);checks++;
 await as(B);assert.equal((await db.query('select * from public.trip_documents')).rows.length,0);checks++;
 await rejects('select public.pathly_save_trip($1,1,$2)',[id,snapshot],'42501');
 await as(A);let invite=(await db.query('select public.create_trip_invite($1,$2,$3) as v',[id,'sql-test-b','viewer'])).rows[0].v;
 await as(B);await db.query('select public.accept_trip_invite($1)',[invite.token]);
 assert.equal((await db.query('select * from public.trip_documents')).rows.length,1);checks++;
 await rejects('select public.pathly_save_trip($1,1,$2)',[id,snapshot],'42501');
 await rejects('update public.trip_documents set revision=99 where trip_id=$1',[id],'42501');
 await as(A);await db.query('select public.pathly_member_role($1,$2,$3)',[id,B,'editor']);
 await as(B);doc=(await db.query('select * from public.pathly_save_trip($1,1,$2)',[id,snapshot])).rows[0];assert.equal(doc.revision,2);checks++;
 await rejects('update public.trips set owner_id=$1 where id=$2',[B,id],'42501');
 await as(A);await rejects('select public.pathly_save_trip($1,1,$2)',[id,snapshot],'40001');
 invite=(await db.query('select public.create_trip_invite($1,$2,$3) as v',[id,'sql-test-c','editor'])).rows[0].v;
 await db.query('select public.revoke_trip_invite($1)',[invite.token]);
 await as(C);await rejects('select public.accept_trip_invite($1)',[invite.token],'P0001');
 await as(A);await db.query('select public.remove_collaborator($1,$2)',[id,B]);
 await as(B);assert.equal((await db.query('select * from public.trip_documents')).rows.length,0);checks++;
 await rejects('select public.pathly_save_trip($1,2,$2)',[id,snapshot],'42501');
 await db.exec('reset role;set role anon');await rejects('select * from public.trip_documents',[],'42501');
 console.log(`${checks} local SQL assertions passed; real Supabase two-account acceptance NOT performed.`);
}finally{await db.close();}
