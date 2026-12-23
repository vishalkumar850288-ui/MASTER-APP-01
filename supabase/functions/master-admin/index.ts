import { createClient } from "npm:@supabase/supabase-js@2";
const cors={ "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS", "Content-Type":"application/json" };
function reply(body:unknown,status=200){return new Response(JSON.stringify(body),{status,headers:cors});}
function validUuid(v:unknown):v is string{return typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);}
async function listAllUsers(admin:any){const users:any[]=[];for(let page=1;page<=10;page++){const {data,error}=await admin.auth.admin.listUsers({page,perPage:200});if(error)throw error;users.push(...(data?.users??[]));if((data?.users??[]).length<200)break;}return users;}
async function audit(admin:any,actor:any,action:string,details:Record<string,unknown>){const {error}=await admin.from("activity_log").insert({admin_user_id:actor.id,admin_email:actor.email??null,action,details});return !error;}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({ok:false,error:"method_not_allowed"},405);
 try{
  const authHeader=req.headers.get("Authorization");if(!authHeader?.startsWith("Bearer "))return reply({ok:false,error:"unauthorized"},401);
  const body=await req.json();const url=Deno.env.get("SUPABASE_URL");
  const anonKey=Deno.env.get("SUPABASE_ANON_KEY")??Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??(Deno.env.get("SUPABASE_SECRET_KEYS")?JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")!)["default"]:undefined);
  if(!url||!anonKey||!serviceKey)return reply({ok:false,error:"server_configuration_error"},500);
  const callerClient=createClient(url,anonKey,{global:{headers:{Authorization:authHeader}},auth:{autoRefreshToken:false,persistSession:false}});
  const {data:{user:caller},error:authError}=await callerClient.auth.getUser();
  if(authError||!caller)return reply({ok:false,error:"unauthorized"},401);
  const role=caller.app_metadata?.role;
  if(!["admin","super_admin"].includes(role))return reply({ok:false,error:"admin_required"},403);
  const admin=createClient(url,serviceKey,{auth:{autoRefreshToken:false,persistSession:false}});
  const action=body?.action;
  const contentColumns:Record<string,string[]> = {
   platforms:["name","is_active","platform_type","web_url","is_free","banner_url","sort_order","deleted_at","created_at","updated_at"],
   batches:["platform_id","category_id","title","banner_url","description","subject_names","is_featured","is_active","sort_order","publish_at","html_enabled","html_storage_path","deleted_at","created_at","updated_at"],
   subjects:["platform_id","batch_id","title","is_active","sort_order","deleted_at","updated_at"],
   chapters:["platform_id","subject_id","title","is_active","sort_order","deleted_at","updated_at"],
   topics:["platform_id","chapter_id","title","is_active","sort_order","deleted_at","updated_at"],
   classes:["platform_id","topic_id","title","video_url","video_storage_path","series_no","is_active","deleted_at","updated_at"],
   class_pdfs:["platform_id","class_id","title","url","storage_path","is_active","sort_order","deleted_at","updated_at"],
   class_quizzes:["platform_id","class_id","title","quiz_type","quiz_url","quiz_html","storage_path","is_active","sort_order","deleted_at","updated_at"],
   content_nodes:["id","batch_id","parent_type","parent_id","node_type","title","sort_order","is_active","deleted_at","video_url","video_storage_path","resource_url","storage_path","quiz_type","quiz_url","quiz_html","created_at","updated_at"]
  };
  const appColumns:Record<string,string[]> = {
   app_buttons:["text","url","placement","icon","sort_order","is_active","updated_at"],
   app_pages:["slug","title","body","is_active","updated_at"],
   app_updates:["title","body","link_url","is_active","published_at","updated_at"]
  };
  if(action==="content_list"||action==="app_content_list"){
   const allowed=action==="content_list"?contentColumns:appColumns;
   const output:Record<string,unknown[]>={};
   for(const table of Object.keys(allowed)){
    let q=admin.from(table).select("*");
    if(action==="content_list")q=q.is("deleted_at",null);
    const order=table==="app_buttons"?"sort_order":table==="app_pages"?"title":table==="app_updates"?"published_at":"created_at";
    const {data,error}=await q.order(order,{ascending:table==="app_buttons"||table==="app_pages"}).limit(1000);
    if(error)return reply({ok:false,error:error.message},400);
    output[table]=data??[];
   }
   return reply({ok:true,items:output});
  }
  if(action==="content_mutate"||action==="app_content_mutate"){
   const isContent=action==="content_mutate";const allowed=isContent?contentColumns:appColumns;
   const table=body?.table;const operation=body?.operation;const columns=allowed[table];
   if(!columns||!["insert","update","delete"].includes(operation))return reply({ok:false,error:"invalid_mutation"},400);
   if(operation!=="insert"&&!validUuid(body?.id))return reply({ok:false,error:"invalid_record_id"},400);
   const incoming=body?.payload&&typeof body.payload==="object"&&!Array.isArray(body.payload)?body.payload:{};
   const payload:Record<string,unknown>={};
   for(const key of columns)if(Object.prototype.hasOwnProperty.call(incoming,key))payload[key]=incoming[key];
   if(operation==="delete"){
    const {error}=await admin.from(table).delete().eq("id",body.id);
    if(error)return reply({ok:false,error:error.message},400);
    await audit(admin,caller,"admin_app_record_deleted",{table,id:body.id});
    return reply({ok:true});
   }
   if(Object.keys(payload).length===0)return reply({ok:false,error:"empty_payload"},400);
   const query=operation==="insert"?admin.from(table).insert(payload).select("id").single():admin.from(table).update(payload).eq("id",body.id).select("id").maybeSingle();
   const {data,error}=await query;
   if(error)return reply({ok:false,error:error.message},400);
   if(operation==="update"&&!data)return reply({ok:false,error:"record_not_found"},404);
   await audit(admin,caller,"admin_app_record_"+operation,{table,id:data?.id??body.id??null,fields:Object.keys(payload)});
   return reply({ok:true,id:data?.id??body.id});
  }
  if(role!=="super_admin")return reply({ok:false,error:"super_admin_required"},403);
  if(action==="list"){
    const users=await listAllUsers(admin);
    const admins=users.filter((u:any)=>["admin","super_admin"].includes(u.app_metadata?.role)||(u.app_metadata?.role==="disabled"&&u.app_metadata?.admin_managed===true)).map((u:any)=>({id:u.id,email:u.email??"",role:u.app_metadata?.role,created_at:u.created_at,last_sign_in_at:u.last_sign_in_at??null,email_confirmed_at:u.email_confirmed_at??null}));
    return reply({ok:true,users:admins});
  }
  if(action==="invite"){
    const email=typeof body?.email==="string"?body.email.trim().toLowerCase():"";
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return reply({ok:false,error:"invalid_email"},400);
    const {data,error}=await admin.auth.admin.inviteUserByEmail(email);
    if(error||!data?.user)return reply({ok:false,error:error?.message??"invite_failed"},400);
    const {error:updateError}=await admin.auth.admin.updateUserById(data.user.id,{app_metadata:{...(data.user.app_metadata??{}),role:"admin",admin_managed:true}});
    if(updateError){await admin.auth.admin.deleteUser(data.user.id);return reply({ok:false,error:updateError.message},400);}
    const auditLogged=await audit(admin,caller,"admin_user_invited",{target_user_id:data.user.id,email,role:"admin"});
    return reply({ok:true,audit_logged:auditLogged,user:{id:data.user.id,email,role:"admin"}});
  }
  if(action==="set_role"){
    const userId=body?.user_id;const role=body?.role;
    if(!validUuid(userId)||!["admin","super_admin","disabled"].includes(role))return reply({ok:false,error:"invalid_role_request"},400);
    const users=await listAllUsers(admin);const target=users.find((u:any)=>u.id===userId);
    if(!target)return reply({ok:false,error:"user_not_found"},404);
    const superAdmins=users.filter((u:any)=>u.app_metadata?.role==="super_admin");
    if(target.app_metadata?.role==="super_admin"&&role!=="super_admin"&&superAdmins.length<=1)return reply({ok:false,error:"cannot_remove_last_super_admin"},409);
    const {data,error}=await admin.auth.admin.updateUserById(userId,{app_metadata:{...(target.app_metadata??{}),role,admin_managed:true}});
    if(error||!data?.user)return reply({ok:false,error:error?.message??"role_update_failed"},400);
    const {error:revokeError}=await admin.auth.admin.signOut(userId,"global");
    const auditLogged=await audit(admin,caller,"admin_user_role_changed",{target_user_id:userId,email:target.email??null,previous_role:target.app_metadata?.role??null,new_role:role});
    return reply({ok:true,audit_logged:auditLogged,sessions_revoked:!revokeError,user:{id:userId,email:data.user.email??"",role}});
  }
  return reply({ok:false,error:"invalid_action"},400);
 }catch(error){return reply({ok:false,error:error instanceof Error?error.message:"request_failed"},500);}
});