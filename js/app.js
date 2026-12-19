import { state, replaceWorkspace } from './store.js';
import { getWorkspace, postAction } from './api.js';
import { renderTimeline } from './timeline.js';
import { DEPENDENTS } from '../config.js';

const $ = selector => document.querySelector(selector);
let editingTimestamp = null;

function toast(message) {
  const element = $('#toast');
  element.textContent = message;
  element.classList.add('visible');
  setTimeout(() => element.classList.remove('visible'), 3000);
}

function populateDependentSelects() {
  const filter = $('#dependent-filter');
  const taskSelect = $('#task-dependent');
  for (const rawName of DEPENDENTS) {
    const name = String(rawName).trim().toLowerCase();
    if (!/^[a-z0-9]+$/.test(name) || !name) continue;

    const filterOption = document.createElement('option');
    filterOption.value = name;
    filterOption.textContent = name;
    filter.append(filterOption);

    const taskOption = document.createElement('option');
    taskOption.value = name;
    taskOption.textContent = name;
    taskSelect.append(taskOption);
  }
  filter.value = state.dependentFilter;
}

async function refresh() {
  state.loading = true;
  $('#sync-state').textContent = 'SYNCING…';
  $('#refresh-btn').disabled = true;
  try {
    replaceWorkspace(await getWorkspace());
    renderTimeline();
    $('#sync-state').textContent = 'SYNCED ' + new Date(state.lastSync).toISOString().slice(11, 19) + ' UTC';
  } catch (error) {
    $('#sync-state').textContent = 'SYNC FAILED';
    toast(error.message);
  } finally {
    state.loading = false;
    $('#refresh-btn').disabled = false;
  }
}

function openCreateDialog() {
  editingTimestamp = null;
  $('#task-dialog-kicker').textContent = 'NEW NODE';
  $('#task-dialog-title').textContent = 'Create task';
  $('#save-task-btn').textContent = 'Create node';
  $('#task-description').value = '';
  $('#task-dependent').value = '';
  $('#task-dialog').showModal();
}

function openEditDialog(task) {
  editingTimestamp = task.timestamp;
  $('#task-dialog-kicker').textContent = 'EDIT NODE';
  $('#task-dialog-title').textContent = 'Edit task';
  $('#save-task-btn').textContent = 'Save changes';
  $('#task-description').value = task.description || '';
  $('#task-dependent').value = String(task.dependent || '').trim().toLowerCase();
  $('#task-dialog').showModal();
}

$('#refresh-btn').addEventListener('click', refresh);
$('#hide-closed').addEventListener('change', event => {
  state.hideClosed = event.target.checked;
  renderTimeline();
});
$('#dependent-filter').addEventListener('change', event => {
  state.dependentFilter = event.target.value;
  renderTimeline();
});
$('#new-task-btn').addEventListener('click', openCreateDialog);
window.addEventListener('task:edit', event => openEditDialog(event.detail.task));
window.addEventListener('task:refresh', refresh);

$('#task-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (event.submitter?.value === 'cancel') {
    $('#task-dialog').close();
    return;
  }

  const description = $('#task-description').value.trim();
  const dependent = $('#task-dependent').value.trim().toLowerCase();
  if (!description || !dependent) {
    toast('Enter a task description and select a dependent.');
    return;
  }

  const button = $('#save-task-btn');
  button.disabled = true;
  try {
    if (editingTimestamp !== null) {
      await postAction('update_task', { timestamp: editingTimestamp, description, dependent });
      $('#task-dialog').close();
      editingTimestamp = null;
      await refresh();
      toast('Task updated.');
    } else {
      await postAction('create_task', { description, dependent });
      $('#task-dialog').close();
      $('#task-description').value = '';
      $('#task-dependent').value = '';
      await refresh();
      toast('Task created.');
    }
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
});

window.addEventListener('resize', () => renderTimeline());
populateDependentSelects();
refresh();
