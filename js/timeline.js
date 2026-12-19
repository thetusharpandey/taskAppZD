import { state } from './store.js';
import { layoutDay } from './layout.js';
import { renderNode } from './node.js';
const dayKey=ts=>new Date(Number(ts)).toISOString().slice(0,10);
const dayStart=key=>Date.parse(`${key}T00:00:00.000Z`);
const NS='http://www.w3.org/2000/svg';
export function renderTimeline(){
  const root=document.querySelector('#timeline'),index=document.querySelector('#date-index'); root.innerHTML='';index.innerHTML='';
  const tasks=state.tasks.filter(t=>(state.dependentFilter==='all'||String(t.dependent||'').trim().toLowerCase()===state.dependentFilter)&&(!state.hideClosed||t.status!=='closed')).sort((a,b)=>Number(a.timestamp)-Number(b.timestamp));
  if(!tasks.length){root.innerHTML='<div class="empty-state">No tasks to display. Create the first node to begin.</div>';return;}
  const groups=new Map();for(const task of tasks){const key=dayKey(task.timestamp);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(task);}
  const today=new Date().toISOString().slice(0,10);
  const layouts=new Map();
  for(const [key,dayTasks] of groups){
    const segment=document.createElement('section');segment.className='day-segment';segment.dataset.day=key;
    const heading=document.createElement('div');heading.className='day-heading';
    const label=document.createElement('span');label.className='day-label';label.textContent=new Date(dayStart(key)).toLocaleDateString('en-GB',{timeZone:'UTC',day:'2-digit',month:'long',year:'numeric'}).toUpperCase();heading.append(label);
    if(key===today){const tag=document.createElement('span');tag.className='today-tag';tag.textContent='TODAY · UTC';heading.append(tag);}
    const rule=document.createElement('span');rule.className='day-rule';heading.append(rule);segment.append(heading);
    const canvas=document.createElement('div');canvas.className='day-canvas';segment.append(canvas);root.append(segment);
    const layout=layoutDay(dayTasks,state.connections,Math.max(500,root.clientWidth-150));layouts.set(key,layout);
    const rows=Math.max(...layout.map(p=>p.row))+1;canvas.style.height=`${Math.max(110,rows*128+20)}px`;
    for(const p of layout){const node=renderNode(p.task);node.style.left=`${p.x}px`;node.style.top=`${p.y}px`;canvas.append(node);}
    const link=document.createElement('a');link.className='date-index-item'+(key===today?' today':'');link.href=`#day-${key}`;link.textContent=key;segment.id=`day-${key}`;index.append(link);
  }
  // One overlay spans the complete timeline, so links can cross day boundaries.
  const rootRect=root.getBoundingClientRect();
  const svg=document.createElementNS(NS,'svg');svg.classList.add('connection-layer','global-connections');
  svg.setAttribute('viewBox',`0 0 ${root.scrollWidth} ${root.scrollHeight}`);
  svg.setAttribute('width',root.scrollWidth);svg.setAttribute('height',root.scrollHeight);
  for(const c of state.connections){
    const sourceNode=root.querySelector(`.task-node[data-timestamp="${c.source_timestamp}"]`);
    const targetNode=root.querySelector(`.task-node[data-timestamp="${c.target_timestamp}"]`);
    if(!sourceNode||!targetNode)continue;
    const a=sourceNode.getBoundingClientRect(),b=targetNode.getBoundingClientRect();
    const x1=a.left-rootRect.left+a.width/2+root.scrollLeft,y1=a.bottom-rootRect.top+root.scrollTop;
    const x2=b.left-rootRect.left+b.width/2+root.scrollLeft,y2=b.top-rootRect.top+root.scrollTop;
    const bend=Math.max(35,Math.abs(y2-y1)*.45);
    const path=document.createElementNS(NS,'path');path.setAttribute('d',`M ${x1} ${y1} C ${x1} ${y1+bend}, ${x2} ${y2-bend}, ${x2} ${y2}`);path.classList.add('connection-path');path.dataset.source=c.source_timestamp;path.dataset.target=c.target_timestamp;path.setAttribute('tabindex','0');path.setAttribute('role','button');path.setAttribute('aria-label','Delete connection');
    path.addEventListener('click',async()=>{if(!confirm('Delete this connection?'))return;try{const {postAction}=await import('./api.js');await postAction('delete_connection',{source_timestamp:c.source_timestamp,target_timestamp:c.target_timestamp});window.dispatchEvent(new Event('task:refresh'));}catch(e){alert(e.message);}});
    svg.append(path);
  }
  root.append(svg);
  setupConnectionDrag(root);
}
function setupConnectionDrag(root){
  // Use document-level pointer listeners rather than pointer capture. This lets
  // elementFromPoint() identify the actual destination port under the cursor.
  root.querySelectorAll('.node-port.outgoing').forEach(port=>{
    port.addEventListener('pointerdown',e=>{
      if(e.button!==0)return;
      e.preventDefault();
      e.stopPropagation();
      const sourceNode=port.closest('.task-node');
      if(!sourceNode)return;
      const source=Number(sourceNode.dataset.timestamp);
      let ghost=document.createElement('div');
      ghost.className='connection-hint';
      ghost.textContent='Release on a later task’s TOP port';
      document.body.append(ghost);
      port.classList.add('dragging');
      let finished=false;

      const move=ev=>{
        ghost.style.left=(ev.clientX+14)+'px';
        ghost.style.top=(ev.clientY+14)+'px';
        const hit=document.elementFromPoint(ev.clientX,ev.clientY);
        root.querySelectorAll('.node-port.incoming').forEach(p=>p.classList.remove('drop-target'));
        const candidate=hit?.closest?.('.node-port.incoming');
        if(candidate && Number(candidate.closest('.task-node')?.dataset.timestamp)>source){
          candidate.classList.add('drop-target');
        }
      };
      const cleanup=()=>{
        if(finished)return;
        finished=true;
        document.removeEventListener('pointermove',move,true);
        document.removeEventListener('pointerup',up,true);
        document.removeEventListener('pointercancel',cancel,true);
        ghost.remove();
        port.classList.remove('dragging');
        root.querySelectorAll('.node-port.incoming').forEach(p=>p.classList.remove('drop-target'));
      };
      const cancel=()=>cleanup();
      const up=async ev=>{
        const hit=document.elementFromPoint(ev.clientX,ev.clientY);
        const targetPort=hit?.closest?.('.node-port.incoming');
        const targetNode=targetPort?.closest('.task-node');
        const target=Number(targetNode?.dataset.timestamp);
        cleanup();
        if(!targetNode || !Number.isFinite(target) || source>=target)return;
        try{
          const {postAction}=await import('./api.js');
          await postAction('create_connection',{source_timestamp:source,target_timestamp:target});
          window.dispatchEvent(new Event('task:refresh'));
        }catch(err){alert(err.message);}
      };
      document.addEventListener('pointermove',move,true);
      document.addEventListener('pointerup',up,true);
      document.addEventListener('pointercancel',cancel,true);
      move(e);
    });
  });
}
