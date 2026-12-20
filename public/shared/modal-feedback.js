(function(){
 "use strict";
 const messages=new WeakMap(),fades=new WeakMap(),STYLE_ID="tc-modal-feedback-style";
 const FOOTERS=".modal-actions,.confirm-buttons,.confirm-actions,.chat-confirm-actions,.completed-confirm-actions,.senha-buttons,.modal-confirm-buttons,.modal-confirm-buttons-center,.modal-edicao-footer,.modal-transferir-footer,.modal-edicao-buttons,.modal-transferir-buttons";
 const CARDS=".modal-content,.modal-edicao-content,.modal-transferir-content,.confirm-content,.senha-content,.radar-modal,.modal-card,.chat-confirm-card,.admin-tools-card,.completed-modal-card,.completed-confirm-card";
 function rootOf(target){return !target?null:typeof target==="string"?document.getElementById(target):target;}
 function cardOf(root){return root.querySelector(CARDS)||root.firstElementChild||root;}
 function styles(){
  if(document.getElementById(STYLE_ID))return;
  const style=document.createElement("style");style.id=STYLE_ID;
  style.textContent=[
   ".tc-modal-feedback{display:block;width:100%;box-sizing:border-box;margin:14px 0 4px;padding:11px 13px;border:1px solid;border-radius:10px;font:600 13px/1.45 Inter,system-ui,-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;opacity:1;transform:translateY(0);transition:opacity .2s ease,transform .2s ease}",
   ".tc-modal-feedback-success{color:#176b38;background:#eaf8ef;border-color:#b7e4c7}",
   ".tc-modal-feedback-error{color:#a52222;background:#fff0f0;border-color:#f0b8b8}",
   ".tc-modal-feedback-info{color:#174c86;background:#eef6ff;border-color:#c5dcf7}",
   ".tc-modal-feedback.tc-modal-feedback-hidden{opacity:0;transform:translateY(-4px)}",
   ".tc-modal-fade-out{opacity:0!important;pointer-events:none!important;transition:opacity .26s ease!important}",
   ".tc-modal-fade-out .tc-modal-fade-card{opacity:0!important;transform:translateY(7px) scale(.99)!important;transition:opacity .26s ease,transform .26s ease!important}",
   "@media(prefers-reduced-motion:reduce){.tc-modal-feedback,.tc-modal-fade-out,.tc-modal-fade-out .tc-modal-fade-card{transition:none!important}}"
  ].join("\n");
  document.head.appendChild(style);
 }
 function clear(target){
  const root=rootOf(target);if(!root)return;
  const timer=messages.get(root);if(timer){clearTimeout(timer.dismiss);clearTimeout(timer.remove);messages.delete(root);}
  const fade=fades.get(root);if(fade){clearTimeout(fade);fades.delete(root);}
  root.classList.remove("tc-modal-fade-out");
  const card=root.querySelector(".tc-modal-fade-card");if(card)card.classList.remove("tc-modal-fade-card");
  const box=root.querySelector("[data-tc-modal-feedback]");if(box)box.remove();
 }
 function fadeOut(target,onClose){
  const root=rootOf(target);if(!root){if(typeof onClose==="function")onClose();return;}
  const previous=fades.get(root);if(previous)clearTimeout(previous);
  const card=cardOf(root);card.classList.add("tc-modal-fade-card");root.classList.add("tc-modal-fade-out");
  const timer=setTimeout(()=>{
   fades.delete(root);
   try{if(typeof onClose==="function")onClose();}
   finally{root.classList.remove("tc-modal-fade-out");card.classList.remove("tc-modal-fade-card");}
  },260);
  fades.set(root,timer);
 }
 function show(target,message,type,options){
  const root=rootOf(target);if(!root)return null;options=options||{};styles();clear(root);
  const card=cardOf(root),box=document.createElement("div");
  type=["success","error","info"].includes(type)?type:"info";
  box.className="tc-modal-feedback tc-modal-feedback-"+type;box.dataset.tcModalFeedback="true";
  box.setAttribute("role",type==="error"?"alert":"status");box.setAttribute("aria-live",type==="error"?"assertive":"polite");
  box.textContent=String(message||"");
  const after=options.afterId?document.getElementById(options.afterId):null,footer=card.querySelector(FOOTERS);
  if(after&&root.contains(after))after.insertAdjacentElement("afterend",box);
  else if(footer&&footer.parentNode)footer.parentNode.insertBefore(box,footer);
  else card.appendChild(box);
  if(options.duration>0){
   const dismiss=setTimeout(()=>fadeOut(root,()=>{clear(root);if(typeof options.onClose==="function")options.onClose();}),options.duration);
   messages.set(root,{dismiss,remove:null});
  }else if(options.clearAfter>0){
   const dismiss=setTimeout(()=>{
    box.classList.add("tc-modal-feedback-hidden");
    const remove=setTimeout(()=>{if(box.parentNode)box.remove();messages.delete(root);},210);
    messages.set(root,{dismiss:null,remove});
   },options.clearAfter);
   messages.set(root,{dismiss,remove:null});
  }
  return box;
 }
 window.TCModalFeedback={show,clear,fadeOut};
})();
