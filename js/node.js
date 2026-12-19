import { state } from './store.js';
import { postAction } from './api.js';
import { renderTimeline } from './timeline.js';

const $ = s => document.querySelector(s);
function notify(message){const t=$('#toast');t.textContent=message;t.classList.add('visible');setTimeout(()=>t.classList.remove('visible'),2800);}

export function renderNode(task){
  const node=document.createElement('article');
  node.className='task-node'+(task.status==='closed'?' closed':'');
  node.dataset.timestamp=task.timestamp;
  const incoming=document.createElement('button');incoming.type='button';incoming.className='node-port incoming';incoming.title='Drop a connection here (incoming)';incoming.setAttribute('aria-label','Incoming connection port');
  const outgoing=document.createElement('button');outgoing.type='button';outgoing.className='node-port outgoing';outgoing.title='Drag to a later task to create a connection';outgoing.setAttribute('aria-label','Outgoing connection port');
  const head=document.createElement('div');head.className='node-head';
  const title=document.createElement('div');title.className='node-title';title.textContent=(task.description||'').trim().split(/\s+/).slice(0,10).join(' ');
  const meta=document.createElement('div');meta.className='node-meta';
  const time=document.createElement('span');time.className='node-time';time.textContent=new Date(Number(task.timestamp)).toISOString().slice(11,19)+' UTC';
  const dependent=document.createElement('span');dependent.className='node-dependent';dependent.textContent=String(task.dependent||'unassigned').trim().toLowerCase();
  const statusText=document.createElement('span');statusText.className='node-status';statusText.textContent=task.status;
  meta.append(time,dependent,statusText);head.append(title,meta);
  const expanded=document.createElement('div');expanded.className='node-expanded';
  const desc=document.createElement('div');desc.className='node-description';desc.textContent=task.description||'';expanded.append(desc);
  const items=state.checklists.filter(x=>String(x.task_timestamp)===String(task.timestamp)).sort((a,b)=>a.item_order-b.item_order);
  const ul=document.createElement('ul');ul.className='node-checklist';
  for(const item of items){
    const li=document.createElement('li');if(item.is_checked)li.classList.add('checked');
    const cb=document.createElement('input');cb.type='checkbox';cb.checked=Boolean(item.is_checked);cb.disabled=task.status==='closed';
    cb.addEventListener('change',async()=>{try{await postAction('update_checklist_item',{timestamp:task.timestamp,item_id:item.item_id,is_checked:cb.checked});item.is_checked=cb.checked;renderTimeline();}catch(e){cb.checked=!cb.checked;notify(e.message);}});
    const span=document.createElement('span');span.textContent=item.item_text;span.title='Double-click to edit';
    span.addEventListener('dblclick',async()=>{const value=prompt('Edit checklist item',item.item_text);if(value===null)return;try{await postAction('update_checklist_item',{timestamp:task.timestamp,item_id:item.item_id,item_text:value,is_checked:item.is_checked});item.item_text=value;renderTimeline();}catch(e){notify(e.message);}});
    const del=document.createElement('button');del.type='button';del.className='check-delete';del.textContent='×';del.title='Remove checklist item';del.disabled=task.status==='closed';
    del.addEventListener('click',async()=>{if(!confirm('Delete this checklist item?'))return;try{await postAction('delete_checklist_item',{timestamp:task.timestamp,item_id:item.item_id});renderTimeline();}catch(e){notify(e.message);}});
    li.append(cb,span,del);ul.append(li);
  }
  if(items.length)expanded.append(ul);
  const actions=document.createElement('div');actions.className='node-actions';
  const edit=document.createElement('button');edit.type='button';edit.className='node-action';edit.textContent='Edit';edit.addEventListener('click',()=>window.dispatchEvent(new CustomEvent('task:edit',{detail:{task}})));
  const checklist=document.createElement('button');checklist.type='button';checklist.className='node-action';checklist.textContent='+ Checklist item';checklist.disabled=task.status==='closed';
  checklist.addEventListener('click',async()=>{const item_text=prompt('New checklist item');if(item_text===null||!item_text.trim())return;try{await postAction('add_checklist_item',{timestamp:task.timestamp,item_text});await window.dispatchEvent(new Event('task:refresh'));}catch(e){notify(e.message);}});
  const status=document.createElement('button');status.type='button';status.className='node-action';status.textContent=task.status==='closed'?'Reopen':'Close task';
  status.addEventListener('click',async()=>{if(task.status!=='closed'&&items.some(x=>!x.is_checked)){notify('Complete every checklist item before closing this task.');return;}try{await postAction('update_status',{timestamp:task.timestamp,status:task.status==='closed'?'pending':'closed'});await window.dispatchEvent(new Event('task:refresh'));}catch(e){notify(e.message);}});
  actions.append(edit,checklist,status);expanded.append(actions);
  head.addEventListener('click',()=>{node.classList.toggle('expanded');});
  node.append(incoming,head,outgoing,expanded);
  return node;
}
