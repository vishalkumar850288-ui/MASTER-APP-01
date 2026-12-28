import { createClient } from "npm:@supabase/supabase-js@2";
const corsHeaders = { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods":"POST, OPTIONS", "Content-Type":"application/json" };
function reply(body:unknown,status=200){return new Response(JSON.stringify(body),{status,headers:corsHeaders});}
function validUuid(v:unknown):v is string{return typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);}
function validToken(v:unknown):v is string{return typeof v==="string"&&/^[0-9a-f]{64}$/i.test(v);}
async function sha256Hex(v:string){const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v.toLowerCase()));return Array.from(new Uint8Array(d),b=>b.toString(16).padStart(2,"0")).join("");}
async function signPrivatePath(admin:any,path:string|null){if(!path)return null;const safe=path.replace(/^\/+/,"");if(!safe||safe.split("/").some((p:string)=>p===".."))throw new Error("invalid_storage_path");const {data,error}=await admin.storage.from("master-protected").createSignedUrl(safe,900);if(error||!data?.signedUrl)throw new Error("media_signing_failed");return data.signedUrl;}
async function validBatch(admin:any,batchId:string){const {data,error}=await admin.from("batches").select("id").eq("id",batchId).eq("is_active",true).is("deleted_at",null).or("publish_at.is.null,publish_at.lte."+new Date().toISOString()).maybeSingle();return !error&&!!data;}
async function parentBelongsToBatch(admin:any,batchId:string,parentType:string,parentId:string,depth=0):Promise<boolean>{
 if(depth>20)return false;
 if(parentType==="batch")return parentId===batchId&&await validBatch(admin,batchId);
 // New hierarchical batches store subject/chapter/topic rows in content_nodes.
 // Check this unified tree first, then fall back to legacy tables for older batches.
 if(["subject","chapter","topic","folder","video"].includes(parentType)){
  const {data:node}=await admin.from("content_nodes").select("id,batch_id,parent_type,parent_id,node_type").eq("id",parentId).eq("batch_id",batchId).eq("node_type",parentType).eq("is_active",true).is("deleted_at",null).maybeSingle();
  if(node)return parentBelongsToBatch(admin,batchId,node.parent_type,node.parent_id,depth+1);
  if(parentType==="subject"){const {data}=await admin.from("subjects").select("id").eq("id",parentId).eq("batch_id",batchId).eq("is_active",true).is("deleted_at",null).maybeSingle();return !!data;}
  if(parentType==="chapter"){const {data}=await admin.from("chapters").select("subject_id").eq("id",parentId).eq("is_active",true).is("deleted_at",null).maybeSingle();if(!data)return false;return parentBelongsToBatch(admin,batchId,"subject",data.subject_id,depth+1);}
  if(parentType==="topic"){const {data}=await admin.from("topics").select("chapter_id").eq("id",parentId).eq("is_active",true).is("deleted_at",null).maybeSingle();if(!data)return false;return parentBelongsToBatch(admin,batchId,"chapter",data.chapter_id,depth+1);}
  return false;
 }
 if(parentType==="folder"||parentType==="video"){
  const {data}=await admin.from("content_nodes").select("id,batch_id,parent_type,parent_id,node_type").eq("id",parentId).eq("batch_id",batchId).eq("is_active",true).is("deleted_at",null).maybeSingle();
  if(!data||data.node_type!==(parentType==="folder"?"folder":"video"))return false;
  return parentBelongsToBatch(admin,batchId,data.parent_type,data.parent_id,depth+1);
 }
 return false;
}
async function signedNode(admin:any,row:any){
 const node={...row};
 if(row.node_type==="video"){node.media_type="video";}
 if(row.node_type==="pdf"){node.media_type="pdf";}
 if(row.node_type==="quiz"){node.media_type="quiz";}
 delete node.video_storage_path;delete node.storage_path;delete node.video_url;delete node.resource_url;delete node.quiz_url;delete node.quiz_html;
 return node;
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
 if(req.method!=="POST")return reply({ok:false,error:"method_not_allowed"},405);
 try{
  const raw=await req.text();if(raw.length>12000)return reply({ok:false,error:"request_too_large"},413);
  const body=JSON.parse(raw);const {action,install_id:installId,install_token:installToken,batch_id:batchId}=body??{};
  if(!validUuid(installId)||!validToken(installToken)||!validUuid(batchId))return reply({ok:false,error:"invalid_installation_or_batch"},400);
  const url=Deno.env.get("SUPABASE_URL");const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??(Deno.env.get("SUPABASE_SECRET_KEYS")?JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")!)["default"]:undefined);
  if(!url||!serviceKey)return reply({ok:false,error:"server_configuration_error"},500);
  const admin=createClient(url,serviceKey,{auth:{autoRefreshToken:false,persistSession:false}});
  const tokenHash=await sha256Hex(installToken);
  const {data:access,error:accessError}=await admin.rpc("master_has_batch_access",{p_install_id:installId,p_token_hash:tokenHash,p_batch:batchId});
  if(accessError)return reply({ok:false,error:"access_check_failed"},500);
  if(!access?.ok)return reply({ok:false,error:"installation_not_authorized"},401);
  if(!access?.has_access){const reason=access?.reason==="device_verification_required"?"device_verification_required":"access_expired";return reply({ok:false,error:reason},403);}
  if(action==="children"){
   const parentType=String(body?.parent_type??"");const parentId=body?.parent_id;
   if(!validUuid(parentId)||!await parentBelongsToBatch(admin,batchId,parentType,parentId))return reply({ok:false,error:"content_unavailable"},404);
   let legacy:any[]=[];
   if(parentType==="batch"){const {data,error}=await admin.from("subjects").select("id,title,sort_order").eq("batch_id",batchId).eq("is_active",true).is("deleted_at",null).order("sort_order");if(error)return reply({ok:false,error:"content_query_failed"},500);legacy=(data??[]).map((x:any)=>({...x,node_type:"subject"}));}
   if(parentType==="subject"){const {data,error}=await admin.from("chapters").select("id,title,sort_order").eq("subject_id",parentId).eq("is_active",true).is("deleted_at",null).order("sort_order");if(error)return reply({ok:false,error:"content_query_failed"},500);legacy=(data??[]).map((x:any)=>({...x,node_type:"chapter"}));}
   if(parentType==="chapter"){const {data,error}=await admin.from("topics").select("id,title,sort_order").eq("chapter_id",parentId).eq("is_active",true).is("deleted_at",null).order("sort_order");if(error)return reply({ok:false,error:"content_query_failed"},500);legacy=(data??[]).map((x:any)=>({...x,node_type:"topic"}));}
   const {data:nodes,error:nodesError}=await admin.from("content_nodes").select("id,title,node_type,sort_order,parent_type,parent_id,quiz_type,created_at").eq("batch_id",batchId).eq("parent_type",parentType).eq("parent_id",parentId).eq("is_active",true).is("deleted_at",null).order("sort_order").order("created_at");
   if(nodesError)return reply({ok:false,error:"content_query_failed"},500);
   const items=[...legacy,...(nodes??[])].sort((a:any,b:any)=>Number(a.sort_order??0)-Number(b.sort_order??0)||String(a.created_at??"").localeCompare(String(b.created_at??"")));
   return reply({ok:true,items,access});
  }
  if(action==="refresh_media"&&validUuid(body?.node_id)){
   const {data:node,error}=await admin.from("content_nodes").select("*").eq("id",body.node_id).eq("batch_id",batchId).eq("is_active",true).is("deleted_at",null).maybeSingle();
   if(error||!node||!await parentBelongsToBatch(admin,batchId,node.parent_type,node.parent_id))return reply({ok:false,error:"content_unavailable"},404);
   const mediaType=body?.media_type;
   if(mediaType!==node.node_type||!["video","pdf","quiz"].includes(mediaType))return reply({ok:false,error:"invalid_media_request"},400);
   let mediaUrl:string|null=null;
   if(mediaType==="video")mediaUrl=await signPrivatePath(admin,node.video_storage_path)??node.video_url;
   if(mediaType==="pdf")mediaUrl=await signPrivatePath(admin,node.storage_path)??node.resource_url;
   if(mediaType==="quiz")mediaUrl=await signPrivatePath(admin,node.storage_path)??node.quiz_url;
   return reply({ok:true,url:mediaUrl,quiz_type:node.quiz_type??null,quiz_html:node.quiz_html??null,expires_in:900,access});
  }
  if(action==="refresh_media"){
   const mediaType=body?.media_type;const id=mediaType==="video"?body?.class_id:body?.resource_id;
   if(!validUuid(id))return reply({ok:false,error:"invalid_media_request"},400);
   const table=mediaType==="video"?"classes":mediaType==="pdf"?"class_pdfs":mediaType==="quiz"?"class_quizzes":null;
   if(!table)return reply({ok:false,error:"invalid_media_request"},400);
   let row:any=null;
   if(mediaType==="video"){const {data}=await admin.from(table).select("*").eq("id",id).eq("is_active",true).is("deleted_at",null).maybeSingle();row=data;if(row){const {data:topic}=await admin.from("topics").select("chapter_id").eq("id",row.topic_id).maybeSingle();const {data:chapter}=topic?await admin.from("chapters").select("subject_id").eq("id",topic.chapter_id).maybeSingle():{data:null};const {data:subject}=chapter?await admin.from("subjects").select("batch_id").eq("id",chapter.subject_id).maybeSingle():{data:null};if(subject?.batch_id!==batchId)row=null;}}
   else {const {data}=await admin.from(table).select("*").eq("id",id).eq("is_active",true).is("deleted_at",null).maybeSingle();row=data;if(row){const {data:cls}=await admin.from("classes").select("topic_id").eq("id",row.class_id).maybeSingle();const {data:topic}=cls?await admin.from("topics").select("chapter_id").eq("id",cls.topic_id).maybeSingle():{data:null};const {data:chapter}=topic?await admin.from("chapters").select("subject_id").eq("id",topic.chapter_id).maybeSingle():{data:null};const {data:subject}=chapter?await admin.from("subjects").select("batch_id").eq("id",chapter.subject_id).maybeSingle():{data:null};if(subject?.batch_id!==batchId)row=null;}}
   if(!row)return reply({ok:false,error:"content_unavailable"},404);
   const path=mediaType==="video"?row.video_storage_path:row.storage_path;
   const signed=await signPrivatePath(admin,path);
   const mediaUrl=signed??(mediaType==="video"?row.video_url:mediaType==="pdf"?row.url:row.quiz_url);
   return reply({ok:true,url:mediaUrl,quiz_type:row.quiz_type??null,quiz_html:row.quiz_html??null,is_private:Boolean(path),expires_in:900,access});
  }
  return reply({ok:false,error:"invalid_content_request"},400);
 }catch(error){return reply({ok:false,error:error instanceof Error&&error.message==="media_signing_failed"?"media_unavailable":"invalid_request"},400);}
});