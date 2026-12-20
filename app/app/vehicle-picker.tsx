"use client";
import {useEffect,useRef,useState} from "react";
import {brand,key,fits,popular,type Vehicle,type catalog} from "../lib/vehicles";
import "./vehicle-picker.css";

type Props = {
  rows: ReturnType<typeof catalog>;
  value: Vehicle[];
  apply: (next:Vehicle[])=>void;
  single?: boolean;
  counts?: boolean;
  onDismiss?: ()=>void;
};

export function VehiclePicker({rows,value,apply,single,counts,onDismiss}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const [draft,setDraft]=useState<Vehicle[]>(onDismiss ? value : []);
  const [allMakes,setAllMakes]=useState(!!onDismiss);
  const standalone=!!onDismiss;
  useEffect(()=>{
    if(standalone && !dialog.current?.open) dialog.current?.showModal();
  },[standalone]);
  const [active,setActive]=useState("");
  const [query,setQuery]=useState("");
  const current=rows.find(row=>row.name===active);
  const q=key(query);
  const title=(v:Vehicle)=>[v.make,v.model].filter(Boolean).join(" ");
  function page(make:string,search=""){
    setActive(make);
    setQuery(search);
    list.current?.scrollTo(0,0);
  }
  function showMakes(all:boolean){
    setAllMakes(all);
    page("");
  }
  function open(){
    setAllMakes(false);
    setDraft(value);
    page("");
    dialog.current?.showModal();
  }
  function toggle(model:string){
    const choice={make:active,model};
    if(single){setDraft([choice]);return;}
    const exists=draft.some(v=>fits(choice,v)&&!!v.model===!!model);
    const rest=draft.filter(v=>brand(v.make)!==brand(active) || (model && v.model && !fits(choice,v)));
    setDraft(exists?rest:[...rest,choice]);
  }
  const visible=rows.filter(row=>key(row.name).includes(q)||brand(row.name)===brand(query)||
    row.models.some(m=>key(row.name+m.name).includes(q)));
  const models=current?.models.filter(m=>key(active+m.name).includes(q))??[];
  function makeRow(row:Props["rows"][number]){
    const chosen=draft.some(v=>brand(v.make)===brand(row.name));
    return <button type="button" className="vp-row" key={row.name}
      onClick={()=>page(row.name,key(row.name).includes(q)||brand(row.name)===brand(query)?"":query)}>
      <span className="vp-badge" aria-hidden>{row.name.slice(0,2).toUpperCase()}</span>
      {row.name}{chosen?" ✓":""}<small>{counts?row.count:""}</small>›
    </button>;
  }
  function modelRow(model:string,count:number){
    const checked=draft.some(v=>brand(v.make)===brand(active)&&key(v.model)===key(model));
    return <button type="button" className="vp-row" key={model} aria-pressed={checked} onClick={()=>toggle(model)}>
      <span aria-hidden>{checked?"☑":"☐"}</span>{model||"Всички модели"}<small>{counts?count:""}</small>
    </button>;
  }
  return <div className="vp">
    {!standalone && <button className="vp-open" type="button" aria-haspopup="dialog" onClick={open}>
      {single?"Избери марка и модел":value.map(title).join(", ")||"Марка и модел"} <span>›</span>
    </button>}
    <dialog onClose={onDismiss} ref={dialog} aria-label="Марка и модел" className="vp-modal">
      <div className="vp-shell">
        <div className="vp-head"><button type="button" aria-label="Назад" onClick={()=>active?page(""):allMakes?showMakes(false):dialog.current?.close()}>‹</button>{active||(allMakes?"Всички марки · A–Z":"Марка и модел")}</div>
        <input type="search" aria-label="Търсене в каталога" placeholder={active?"Търси модел":"Търси марка или модел"} value={query}
          onKeyDown={e=>{if(e.key==="Enter")e.preventDefault();}}
          onChange={e=>{setQuery(e.target.value);list.current?.scrollTo(0,0);}}/>
        <div ref={list} className="vp-list">
          {current ? <>
            {!single&&modelRow("",current.count)}
            {models.map(m=>modelRow(m.name,m.count))}
            {!models.length&&<p>Няма намерен модел.{single?" Въведи го ръчно във формуляра.":""}</p>}
            {single&&<button type="button" className="vp-row" onClick={()=>{apply([{make:active,model:""}]);dialog.current?.close();}}>Въведи друг модел ръчно ›</button>}
          </> : <>
            {!allMakes&&<button type="button" className="vp-row" onClick={()=>showMakes(true)}>Всички марки <small aria-hidden>›</small></button>}
            {!allMakes&&!q&&<><h3>Най-популярни</h3>{popular.map(name=>rows.find(r=>r.name===name)).filter(Boolean).map(makeRow)}<h3>Всички марки · A–Z</h3></>}
            {visible.map(makeRow)}
            {!visible.length&&<p>Няма намерена марка или модел.</p>}
          </>}
        </div>
        <div className="vp-actions">
          {draft.length>0&&<div>{!single&&<button type="button" onClick={()=>setDraft([])}>Изчисти избора</button>}{draft.map((v,i)=><button type="button" key={i} onClick={()=>setDraft(draft.filter((_,j)=>i!==j))}>{title(v)} ×</button>)}</div>}
          <button type="button" onClick={()=>dialog.current?.close()}>Отказ</button>
          <button type="button" disabled={single&&(!draft[0]?.model||!!active&&brand(active)!==brand(draft[0].make))} onClick={()=>{apply(draft);dialog.current?.close();}}>Потвърди</button>
        </div>
      </div>
    </dialog>
  </div>;
}
