import { CONFIG } from '../config.js';

// API boundary: UI code never reads or writes Google Sheets directly.
export async function getWorkspace(){
  if(!CONFIG.API_URL){
    if(CONFIG.ENABLE_LOCAL_DEMO) return demoWorkspace();
    throw new Error('Google Apps Script URL has not been configured.');
  }
  const url=new URL(CONFIG.API_URL); url.searchParams.set('action','bootstrap');
  const response=await fetch(url,{method:'GET',cache:'no-store'});
  if(!response.ok) throw new Error(`GET failed (${response.status})`);
  const result=await response.json(); if(!result.success) throw new Error(result.error||'Workspace load failed'); return result.data;
}
export async function postAction(action,data){
  if(!CONFIG.API_URL){ if(CONFIG.ENABLE_LOCAL_DEMO) throw new Error('Demo mode is read-only. Configure Apps Script before writing.'); throw new Error('Google Apps Script URL has not been configured.'); }
  const response=await fetch(CONFIG.API_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action,data})});
  const result=await response.json(); if(!result.success) throw new Error(result.error||'Request failed'); return result.data;
}
function demoWorkspace(){
  const now=Date.now(), dayStart=new Date(); dayStart.setUTCHours(0,0,0,0);
  const t1=dayStart.getTime()+10*3600000+15*60000, t2=dayStart.getTime()+13*3600000;
  return {tasks:[{timestamp:t1,description:'Integrate advertiser API and verify authentication parameters.',status:'pending',dependent:'tushar'},{timestamp:t2,description:'Test S2S postback with a sample conversion.',status:'pending',dependent:'bhanu'}],connections:[{source_timestamp:t1,target_timestamp:t2}],checklists:[{task_timestamp:t1,item_id:'demo-1',item_order:1,item_text:'Confirm endpoint and credentials',is_checked:true},{task_timestamp:t1,item_id:'demo-2',item_order:2,item_text:'Run integration test',is_checked:false}]};
}
