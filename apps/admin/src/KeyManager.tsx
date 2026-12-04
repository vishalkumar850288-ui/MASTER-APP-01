import { useEffect, useState } from "react";
import { supabase } from "./lib/supabase";
type KeyRow={id:string;key_type:string;label:string|null;status:string;validity_minutes:number|null;device_limit:number|null;created_at:string;deleted_at:string|null};
type Generated={out_key_id:string;out_key_text:string};
export default function KeyManager(){
 const [rows,setRows]=useState<KeyRow[]>([]),[quantity,setQuantity]=useState("1"),[validity,setValidity]=useState("1440"),[customMinutes,setCustomMinutes]=useState("60"),[devices,setDevices]=useState("1"),[label,setLabel]=useState(""),[custom,setCustom]=useState("");
 const [generated,setGenerated]=useState<Generated[]>([]),[revealed,setRevealed]=useState<Record<string,string>>({}),[redeemed,setRedeemed]=useState<Record<string,number>>({});
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[filter,setFilter]=useState("all");
 async function load(){
  if(!supabase)return;setBusy(true);setError("");
  const [keys,redemptions]=await Promise.all([
   supabase.from("access_keys").select("id,key_type,label,status,validity_minutes,device_limit,created_at,deleted_at").order("created_at",{ascending:false}).limit(500),
   supabase.from("key_redemptions").select("key_id")
  ]);
  if(keys.error)setError(keys.error.message);else setRows((keys.data??[]) as KeyRow[]);
  if(redemptions.error)setError(redemptions.error.message);else{const counts:Record<string,number>={};(redemptions.data??[]).forEach((r:any)=>counts[r.key_id]=(counts[r.key_id]??0)+1);setRedeemed(counts);}
  setBusy(false);
 }
 useEffect(()=>{load();},[]);
 async function generate(e:React.FormEvent){
  e.preventDefault();if(!supabase)return;setBusy(true);setError("");setNotice("");setGenerated([]);
  const q=Number(quantity);if(!Number.isInteger(q)||q<1||q>1000){setError("Quantity must be 1–1000.");setBusy(false);return;}
  if(custom.trim()&&q!==1){setError("Custom key can only be generated one at a time.");setBusy(false);return;}
  const minutes=validity==="lifetime"?null:validity==="custom"?Number(customMinutes):Number(validity);if(minutes!==null&&(!Number.isInteger(minutes)||minutes<1||minutes>5256000)){setError("Custom validity must be 1 to 5,255,200 minutes.");setBusy(false);return;}\n  const {data,error}=await supabase.rpc("generate_keys",{p_quantity:q,p_validity_minutes:minutes,p_device_limit:devices==="unlimited"?null:Number(devices),p_label:label.trim()||null,p_custom_key:custom.trim()||null});
  if(error)setError(error.message);else{setGenerated((data??[]) as Generated[]);setCustom("");setNotice(`${(data??[]).length} key(s) generated. Copy and store them safely; plaintext is shown only here.`);await load();}
  setBusy(false);
 }
 async function action(row:KeyRow,act:string){
  if(!supabase)return;
  const dangerous=["disable","suspend","reset_devices","delete"].includes(act);
  if(dangerous&&!window.confirm(`Confirm ${act.replace("_"," ")} for this key? This may affect current access or device associations.`))return;
  let minutes:number|undefined;
  if(act==="extend"){const raw=window.prompt("How many minutes should be added?", "1440");if(raw===null)return;minutes=Number(raw);if(!Number.isInteger(minutes)||minutes<1||minutes>5256000){setError("Enter 1 to 5,255,200 minutes.");return;}}
  setBusy(true);setError("");setNotice("");
  const {error}=await supabase.rpc("admin_key_action",{p_key_id:row.id,p_action:act,p_minutes:minutes??null});
  if(error)setError(error.message);else{setNotice(`Key action completed: ${act}.`);if(act==="delete")setRevealed(v=>{const n={...v};delete n[row.id];return n;});await load();}
  setBusy(false);
 }
 async function reveal(id:string){
  if(!supabase)return;setBusy(true);setError("");
  const {data,error}=await supabase.rpc("reveal_key",{p_id:id});
  if(error)setError(error.message);else if(data)setRevealed(v=>({...v,[id]:data as string}));else setError("The original key text is unavailable.");
  setBusy(false);
 }
 const visible=rows.filter(r=>filter==="all"?(r.deleted_at===null):filter==="deleted"?r.deleted_at!==null:r.deleted_at===null&&r.status===filter);
 return <section className="panel key-manager">
  <div className="panel-head"><div><h3>Access keys</h3><p>Generate, reveal and manage access keys. Keys are stored hashed and encrypted in Supabase.</p></div><button className="outline" onClick={load} disabled={busy}>↻ Refresh</button></div>
  {error&&<div className="alert">{error}</div>}{notice&&<div className="success">{notice}</div>}
  <form className="create-form key-form" onSubmit={generate}>
   <h3>Generate new keys</h3>
   <div className="key-fields">
    <label>Quantity (1–1000)<input type="number" min="1" max="1000" value={quantity} onChange={e=>setQuantity(e.target.value)} required/></label>
    <label>Validity<select value={validity} onChange={e=>setValidity(e.target.value)}><option value="1440">24 hours</option><option value="10080">7 days</option><option value="43200">30 days</option><option value="129600">90 days</option><option value="525600">365 days</option><option value="custom">Custom minutes</option><option value="lifetime">Lifetime / unlimited time</option></select></label>{validity==="custom"&&<label>Custom validity (minutes)<input type="number" min="1" max="5256000" value={customMinutes} onChange={e=>setCustomMinutes(e.target.value)} required/></label>}
    <label>Device limit<select value={devices} onChange={e=>setDevices(e.target.value)}><option value="1">1 device</option><option value="2">2 devices</option><option value="3">3 devices</option><option value="5">5 devices</option><option value="10">10 devices</option><option value="unlimited">Unlimited devices</option></select></label>
    <label>Batch label (optional)<input value={label} onChange={e=>setLabel(e.target.value)} maxLength={120} placeholder="e.g. December campaign"/></label>
    <label className="wide">Custom key (optional)<input value={custom} onChange={e=>setCustom(e.target.value)} placeholder="Leave blank for secure random keys"/></label>
   </div>
   <div className="form-actions"><button className="primary" disabled={busy}>{busy?"Working…":"＋ Generate keys"}</button></div>
  </form>
  {generated.length>0&&<div className="generated-box"><div className="panel-head"><div><h3>Newly generated keys</h3><p>Copy these now and keep them private.</p></div><button className="outline" onClick={()=>navigator.clipboard?.writeText(generated.map(x=>x.out_key_text).join("\n"))}>Copy all</button></div>{generated.map(k=><div className="generated-key" key={k.out_key_id}><code>{k.out_key_text}</code><button className="text-button" onClick={()=>navigator.clipboard?.writeText(k.out_key_text)}>Copy</button></div>)}</div>}
  <div className="panel-head key-list-head"><div><h3>Key inventory</h3><p>{rows.filter(r=>!r.deleted_at).length} active inventory records</p></div><select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All keys</option><option value="active">Active</option><option value="disabled">Disabled</option><option value="suspended">Suspended</option><option value="deleted">Deleted</option></select></div>
  <div className="table-wrap"><table><thead><tr><th>Key / Label</th><th>Validity</th><th>Devices</th><th>Redeemed</th><th>Status</th><th>Actions</th></tr></thead><tbody>
   {visible.map(row=><tr key={row.id}><td><b>{row.label||"Unlabelled key"}</b><small>{row.key_type} · {row.id.slice(0,8)}…</small>{revealed[row.id]?<code className="revealed-key">{revealed[row.id]}</code>:<button className="text-button" onClick={()=>reveal(row.id)} disabled={busy||!!row.deleted_at}>Reveal key</button>}</td>
    <td>{row.validity_minutes===null?"Lifetime":`${row.validity_minutes} min`}</td><td>{row.device_limit===null?"Unlimited":row.device_limit}</td><td>{redeemed[row.id]??0}</td>
    <td><span className={row.deleted_at?"status off":row.status==="active"?"status on":"status off"}>{row.deleted_at?"Deleted":row.status}</span></td>
    <td><div className="key-actions">{!row.deleted_at&&<>{row.status==="suspended"?<button className="text-button" onClick={()=>action(row,"resume")} disabled={busy}>Resume</button>:<><button className="text-button" onClick={()=>action(row,row.status==="active"?"disable":"enable")} disabled={busy}>{row.status==="active"?"Disable":"Enable"}</button><button className="text-button" onClick={()=>action(row,"suspend")} disabled={busy}>Suspend</button></>}<button className="text-button" onClick={()=>action(row,"extend")} disabled={busy}>Extend</button><button className="text-button" onClick={()=>action(row,"reset_devices")} disabled={busy}>Reset devices</button><button className="text-button danger" onClick={()=>action(row,"delete")} disabled={busy}>Delete</button></>}</div></td>
   </tr>)}
  </tbody></table>{!busy&&visible.length===0&&<div className="empty">No keys found.</div>}</div>
 </section>;
}
