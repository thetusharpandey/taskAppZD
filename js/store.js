export const state = { tasks: [], connections: [], checklists: [], hideClosed: false, dependentFilter: 'all', lastSync: null, loading: false };
export function replaceWorkspace(data){ state.tasks=data.tasks||[]; state.connections=data.connections||[]; state.checklists=data.checklists||[]; state.lastSync=Date.now(); }
export function taskByTimestamp(timestamp){ return state.tasks.find(t=>String(t.timestamp)===String(timestamp)); }
