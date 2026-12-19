// Deterministic automatic lattice layout. No coordinates are persisted.
// Nodes are sorted chronologically, then assigned to the least-conflicting grid slot.
const NODE_W=250, NODE_H=88, GAP_X=42, GAP_Y=28;
export function layoutDay(tasks,connections,containerWidth){
  const sorted=[...tasks].sort((a,b)=>Number(a.timestamp)-Number(b.timestamp));
  const columns=Math.max(1,Math.floor((containerWidth+GAP_X)/(NODE_W+GAP_X)));
  const placed=[]; const occupied=new Set();
  const linked=new Map();
  for(const c of connections){const a=String(c.source_timestamp),b=String(c.target_timestamp); if(!linked.has(a))linked.set(a,new Set());if(!linked.has(b))linked.set(b,new Set());linked.get(a).add(b);linked.get(b).add(a);}
  for(let i=0;i<sorted.length;i++){
    const task=sorted[i]; let best=null,bestScore=Infinity;
    // Search rows in order; prefer a lattice slot near already placed linked nodes.
    for(let row=0;row<Math.ceil(sorted.length/columns)+3;row++) for(let col=0;col<columns;col++){
      const key=`${row}:${col}`;if(occupied.has(key))continue;
      let score=row*0.01+Math.abs(col-(i%columns))*0.02;
      const neighbors=linked.get(String(task.timestamp))||new Set();
      for(const p of placed) if(neighbors.has(String(p.task.timestamp))) score+=Math.abs(row-p.row)*0.4+Math.abs(col-p.col)*0.15;
      if(score<bestScore){bestScore=score;best={row,col};}
    }
    occupied.add(`${best.row}:${best.col}`); placed.push({task,...best});
  }
  return placed.map(p=>({...p,x:p.col*(NODE_W+GAP_X),y:p.row*(NODE_H+GAP_Y)}));
}
export const nodeDimensions={width:NODE_W,height:NODE_H};
