import { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";

type Item = { id:string; title?:string; name?:string; platform_id?:string; batch_id?:string; subject_id?:string; chapter_id?:string; topic_id?:string; class_id?:string; is_active?:boolean; [key:string]:any };
type Kind = "subject"|"chapter"|"topic"|"class"|"pdf"|"quiz";
const labels:Record<Kind,string>={subject:"Subject",chapter:"Chapter",topic:"Topic",class:"Class",pdf:"PDF note",quiz:"Quiz"};
export default function ContentManager(){
 const [platforms,setPlatforms]=useState<Item[]>([]),[batches,setBatches]=useState<Item[]>([]),[subjects,setSubjects]=useState<Item[]>([]),[chapters,setChapters]=useState<Item[]>([]),[topics,setTopics]=useState<Item[]>([]),[classes,setClasses]=useState<Item[]>([]),[pdfs,setPdfs]=useState<Item[]>([]),[quizzes,setQuizzes]=useState<Item[]>([]);
 const [platform,setPlatform]=useState(""),[batch,setBatch]=useState(""),[subject,setSubject]=useState(""),[chapter,setChapter]=useState(""),[topic,setTopic]=useState(""),[classId,setClassId]=useState("");
 const [kind,setKind]=useState<Kind>("subject"),[quizMode,setQuizMode]=useState("link"),[title,setTitle]=useState(""),[url,setUrl]=useState(""),[html,setHtml]=useState(""),[file,setFile]=useState<File|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
 async function load(){
  if(!supabase)return;setBusy(true);setError("");
  const names=["platforms","batches","subjects","chapters","topics","classes","class_pdfs","class_quizzes"];
  const results=await Promise.all(names.map(n=>supabase!.from(n).select("*").is("deleted_at",null).order("created_at",{ascending:false}).limit(500)));
  const bad=results.find(r=>r.error);if(bad?.error)setError(bad.error.message);
  const setters=[setPlatforms,setBatches,setSubjects,setChapters,setTopics,setClasses,setPdfs,setQuizzes];
  results.forEach((r,i)=>setters[i]((r.data??[]) as Item[]));setBusy(false);
 }
 useEffect(()=>{load();},[]);
 const filteredBatches=useMemo(()=>batches.filter(x=>x.platform_id===platform),[batches,platform]);
 const filteredSubjects=useMemo(()=>subjects.filter(x=>x.batch_id===batch),[subjects,batch]);
 const filteredChapters=useMemo(()=>chapters.filter(x=>x.subject_id===subject),[chapters,subject]);
 const filteredTopics=useMemo(()=>topics.filter(x=>x.chapter_id===chapter),[topics,chapter]);
 const filteredClasses=useMemo(()=>classes.filter(x=>x.topic_id===topic),[classes,topic]);
 function resetBelow(level:Kind){if(level==="subject"){setSubject("");setChapter("");setTopic("");setClassId("");}if(level==="chapter"){setChapter("");setTopic("");setClassId("");}if(level==="topic"){setTopic("");setClassId("");}}
 async function save(e:React.FormEvent){
  e.preventDefault();if(!supabase)return;setBusy(true);setError("");setMessage("");
  try{
   const base={platform_id:platform};
   let table="",payload:any={};
   if(kind==="subject"){table="subjects";payload={...base,batch_id:batch,title};}
   if(kind==="chapter"){table="chapters";payload={...base,subject_id:subject,title};}
   if(kind==="topic"){table="topics";payload={...base,chapter_id:chapter,title};}
   if(kind==="class"){table="classes";payload={...base,topic_id:topic,title,video_url:url.trim()||null,series_no:0};}
   if(kind==="pdf"||kind==="quiz"){
    if(kind==="pdf")table="class_pdfs";else table="class_quizzes";
    payload={...base,class_id:classId,title};
    if(file){
     const path=`content/${platform}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g,"_")}`;
     const {error:uploadError}=await supabase.storage.from("master-protected").upload(path,file,{upsert:false,contentType:file.type||"application/octet-stream"});
     if(uploadError)throw uploadError;payload.storage_path=path;
    }
    if(kind==="pdf"){if(!file&&!url.trim())throw new Error("Add a PDF URL or upload a PDF.");payload.url=url.trim()||null;}
    if(kind==="quiz"){
     if(quizMode==="html"){if(!html.trim())throw new Error("Paste the quiz HTML.");payload.quiz_type="html";payload.quiz_html=html;}
     else if(quizMode==="file"){if(!file)throw new Error("Choose a quiz file.");payload.quiz_type="file";}
     else{if(!file&&!url.trim())throw new Error("Enter a quiz URL or upload a file.");payload.quiz_type="link";payload.quiz_url=url.trim()||null;}
    }
   }
   if(!title.trim())throw new Error("Please enter a title.");
   const {error:insertError}=await supabase.from(table).insert(payload);if(insertError)throw insertError;
   setMessage(labels[kind]+" added successfully.");setTitle("");setUrl("");setHtml("");setFile(null);await load();
  }catch(err:any){setError(err.message||"Could not save this record.");}finally{setBusy(false);}
 }
 async function toggle(table:string,item:Item){if(!supabase)return;const {error:e}=await supabase.from(table).update({is_active:!item.is_active}).eq("id",item.id);if(e)setError(e.message);else await load();}
 const needsPlatform=true;
 return <section className="panel content-manager">
  <div className="panel-head"><div><h3>Learning content</h3><p>Build the complete Batch → Subject → Chapter → Topic → Class structure and attach notes or quizzes.</p></div><button className="outline" onClick={load} disabled={busy}>↻ Refresh</button></div>
  {error&&<div className="alert">{error}</div>}{message&&<div className="success">{message}</div>}
  <div className="content-path">
   <label>Platform<select value={platform} onChange={e=>{setPlatform(e.target.value);setBatch("");resetBelow("subject");}}><option value="">Choose platform</option>{platforms.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
   <label>Batch<select value={batch} onChange={e=>{setBatch(e.target.value);resetBelow("subject");}} disabled={!platform}><option value="">Choose batch</option>{filteredBatches.map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
   <label>Subject<select value={subject} onChange={e=>{setSubject(e.target.value);resetBelow("chapter");}} disabled={!batch}><option value="">Choose subject</option>{filteredSubjects.map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
   <label>Chapter<select value={chapter} onChange={e=>{setChapter(e.target.value);resetBelow("topic");}} disabled={!subject}><option value="">Choose chapter</option>{filteredChapters.map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
   <label>Topic<select value={topic} onChange={e=>{setTopic(e.target.value);setClassId("");}} disabled={!chapter}><option value="">Choose topic</option>{filteredTopics.map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
   <label>Class<select value={classId} onChange={e=>setClassId(e.target.value)} disabled={!topic}><option value="">Choose class</option>{filteredClasses.map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
  </div>
  <form className="create-form" onSubmit={save}>
   <label>What do you want to add?<select value={kind} onChange={e=>{setKind(e.target.value as Kind);setTitle("");setUrl("");setHtml("");setFile(null);}}>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
   <label>{labels[kind]} title<input required value={title} onChange={e=>setTitle(e.target.value)} placeholder={`Enter ${labels[kind].toLowerCase()} title`}/></label>
   {(kind==="subject"||kind==="chapter"||kind==="topic"||kind==="class")&&<p className="hint">Parent selection is taken from the hierarchy above. Choose the matching parent before saving.</p>}
   {kind==="class"&&<label>Video URL (optional)<input type="url" value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://…"/></label>}
   {(kind==="pdf"||kind==="quiz")&&<><label>Class<select required value={classId} onChange={e=>setClassId(e.target.value)} disabled={!topic}><option value="">Select class</option>{filteredClasses.map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
    {kind==="quiz"&&<label>Quiz format<select value={quizMode} onChange={e=>{setQuizMode(e.target.value);setFile(null);setUrl("");setHtml("");}}><option value="link">External link</option><option value="html">HTML quiz content</option><option value="file">Upload quiz file</option></select></label>}
    {kind==="quiz"&&quizMode==="html"&&<label>Quiz HTML<textarea rows={7} value={html} onChange={e=>setHtml(e.target.value)} placeholder="Paste complete quiz HTML"/></label>}
    {kind==="pdf"&&<label>PDF URL (optional if uploading)<input type="url" value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://…"/></label>}
    {kind==="quiz"&&quizMode==="link"&&<label>Quiz URL (optional if uploading)<input type="url" value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://…"/></label>}
    {(kind==="pdf"||(kind==="quiz"&&quizMode==="file"))&&<label>Upload file (private storage)<input type="file" accept={kind==="pdf"?".pdf,application/pdf":".html,.htm,application/pdf"} onChange={e=>setFile(e.target.files?.[0]??null)}/></label>}
    <p className="hint">Uploaded files go to the private master-protected bucket. Student access is delivered through short-lived signed links.</p>
   </>}
   <div className="form-actions"><button className="primary" disabled={busy||!platform||((kind==="subject"&&!batch)||(kind==="chapter"&&!subject)||(kind==="topic"&&!chapter)||(kind==="class"&&!topic)||((kind==="pdf"||kind==="quiz")&&!classId))}>{busy?"Saving…":`＋ Add ${labels[kind]}`}</button></div>
  </form>
  <div className="content-summary"><h3>Current hierarchy</h3><div className="table-wrap"><table><thead><tr><th>Level</th><th>Records</th><th>Selected parent</th></tr></thead><tbody>
   <tr><td>Subjects</td><td>{filteredSubjects.length}</td><td>{filteredBatches.find(x=>x.id===batch)?.title||"—"}</td></tr>
   <tr><td>Chapters</td><td>{filteredChapters.length}</td><td>{filteredSubjects.find(x=>x.id===subject)?.title||"—"}</td></tr>
   <tr><td>Topics</td><td>{filteredTopics.length}</td><td>{filteredChapters.find(x=>x.id===chapter)?.title||"—"}</td></tr>
   <tr><td>Classes</td><td>{filteredClasses.length}</td><td>{filteredTopics.find(x=>x.id===topic)?.title||"—"}</td></tr>
   <tr><td>PDF notes / Quizzes</td><td>{pdfs.filter(x=>x.class_id===classId).length} / {quizzes.filter(x=>x.class_id===classId).length}</td><td>{filteredClasses.find(x=>x.id===classId)?.title||"—"}</td></tr>
  </tbody></table></div></div>
 </section>;
}
