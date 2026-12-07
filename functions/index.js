'use strict';

// Dominion production: release 2.13 backend. No deployment before secure client authentication
// and restricted RTDB rules are configured.
const { onValueCreated, onValueWritten } = require('firebase-functions/v2/database');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { initializeApp } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
const { getMessaging } = require('firebase-admin/messaging');
const logger = require('firebase-functions/logger');

initializeApp();

const ROOM = 'D+W Connection';
const REGION = 'europe-west1';
const ROLES = new Set(['Master', 'Daisy']);
const ROLE_UIDS = Object.freeze({
  Master: 'ctgxl53FnFfeG75Z3tCiDnijbG43',
  Daisy: 'WH2QtbiWtdcIPgo2VuXu1xPyhD13',
});

function verifiedRole(request) {
  // Match the same UID + custom-claim pair required by the live RTDB rules.
  const role = request.auth?.token?.dominionTestRole;
  const uid = request.auth?.uid;
  if (!ROLES.has(role) || ROLE_UIDS[role] !== uid)
    throw new HttpsError('permission-denied', 'Verified production role and account required.');
  return role;
}

exports.registerProductionPushDevice = onCall({
  region: REGION,
  maxInstances: 2,
  enforceAppCheck: true,
}, async (request) => {
  const role = verifiedRole(request);
  const { token, deviceId } = request.data || {};
  if (typeof token !== 'string' || token.length < 50 || token.length > 4096 ||
      typeof deviceId !== 'string' || !/^[a-zA-Z0-9_-]{16,100}$/.test(deviceId)) {
    throw new HttpsError('invalid-argument', 'Invalid device registration.');
  }
  // Token paths are server-owned and must be denied to RTDB clients.
  const updatedAt = Date.now();
  const result = await getDatabase().ref(`pushDevices/${ROOM}`).transaction(current => {
    const devices = current || {};
    const previous = devices[role]?.[deviceId];
    const discretion = previous?.token === token && previous.discretion === true;
    for (const existingRole of ROLES) {
      const entries = devices[existingRole] || {};
      for (const [id, entry] of Object.entries(entries)) {
        if (id === deviceId || entry?.token === token) delete entries[id];
      }
      devices[existingRole] = entries;
    }
    devices[role][deviceId] = { token, updatedAt, discretion };
    return devices;
  });
  if (!result.committed) throw new HttpsError('aborted', 'Device registration not committed.');
  logger.info('production_push_device_registered', { role });
  return { registered: true };
});

exports.setProductionPushDeviceDiscretion = onCall({region:REGION,maxInstances:2,enforceAppCheck:true},async request=>{
  const role=verifiedRole(request);
  const {token,deviceId,enabled}=request.data||{};
  if(typeof token!=='string'||token.length<50||token.length>4096||typeof deviceId!=='string'||!/^[a-zA-Z0-9_-]{16,100}$/.test(deviceId)||typeof enabled!=='boolean')
    throw new HttpsError('invalid-argument','Invalid device preference.');
  const result=await getDatabase().ref(`pushDevices/${ROOM}/${role}/${deviceId}`).transaction(entry=>entry?.token===token?{...entry,discretion:enabled}:undefined);
  if(!result.committed)throw new HttpsError('failed-precondition','Device registration required.');
  return {saved:true};
});

exports.unregisterProductionPushDevice = onCall({
  region: REGION, maxInstances: 2, enforceAppCheck: true,
}, async request => {
  const role = verifiedRole(request);
  const { token, deviceId } = request.data || {};
  if (typeof token !== 'string' || token.length < 50 || token.length > 4096 ||
      typeof deviceId !== 'string' || !/^[a-zA-Z0-9_-]{16,100}$/.test(deviceId))
    throw new HttpsError('invalid-argument', 'Invalid device registration.');
  const result = await getDatabase().ref(`pushDevices/${ROOM}/${role}/${deviceId}`).transaction(entry =>
    entry?.token === token ? null : undefined);
  const removed = result.committed;
  const absent = !result.snapshot.exists();
  logger.info('production_push_device_unregistered', {role, removed, absent});
  return { unregistered: removed || absent };
});

// New function name deliberately leaves the deployed legacy trigger untouched.
// Deploy only notifyProductionChatV2 after checking the Firebase project and region.
exports.notifyProductionChatV2 = onValueCreated({
  ref: `/rooms/${ROOM}/chatV2/{messageId}`,
  instance: 'dominionapp-45bfa-default-rtdb',
  region: REGION,
  maxInstances: 2,
  retry: false,
}, async (event) => {
  const message = event.data.val();
  if (!message || !ROLES.has(message.sender) ||
      typeof message.id !== 'string' || message.id !== event.params.messageId) {
    logger.warn('production_push_skipped_invalid_message', {
      hasMessage: !!message,
      senderRoleValid: ROLES.has(message?.sender),
      messageIdValid: typeof message?.id === 'string' && message.id === event.params.messageId,
    });
    return;
  }

  const recipient = message.sender === 'Master' ? 'Daisy' : 'Master';
  const chatPreference = await getDatabase().ref('pushPreferences/'+ROOM+'/'+recipient+'/chat').get();
  if (chatPreference.val() === false) return;
  logger.info('production_push_message_received', { sender: message.sender, recipient });

  const devicesSnapshot = await getDatabase().ref(`pushDevices/${ROOM}/${recipient}`).get();
  const devices = devicesSnapshot.val() || {};
  const entries = Object.entries(devices).filter(([, v]) => typeof v?.token === 'string' && v.discretion !== true);
  logger.info('production_push_recipient_devices', { recipient, registeredDevices: entries.length });
  if (!entries.length) return;

  const selected = entries.slice(0, 500); // FCM multicast limit.
  const tokens = selected.map(([, v]) => v.token);
  try {
    const response = await getMessaging().sendEachForMulticast({
      tokens,
      data: {
        recipient,
        title: 'Dominion',
        body: message.audio ? 'Neue Sprachnachricht' : message.image ? 'Neue Bildnachricht' : 'Neue Chatnachricht',
        url: 'https://jnilats33.github.io/Dominion/',
      },
      android: { priority: 'high' },
      webpush: { fcmOptions: { link: 'https://jnilats33.github.io/Dominion/' } },
    });
    const invalid = [];
    const errorCounts = {};
    response.responses.forEach((result, i) => {
      if (!result.success) {
        const code = result.error?.code || 'unknown';
        errorCounts[code] = (errorCounts[code] || 0) + 1;
        if (['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'].includes(code)) {
          invalid.push(selected[i]);
        }
      }
    });
    logger.info('production_push_fcm_result', {
      recipient,
      successCount: response.successCount,
      failureCount: response.failureCount,
      errorCounts,
    });
    await Promise.all(invalid.map(([id, device]) => removeInvalidPushToken(recipient, id, device.token)));
  } catch (error) {
    logger.error('production_push_send_exception', { recipient, code: error.code || 'unknown' });
    throw error;
  }
});



const PUSH_EVENTS = new Set(['chat','task','taskReview','taskDone','taskRejected','taskWithdrawn','taskCorrected','calendar','shopping','rewards','penalty','taskReminder','calendarReminder','rules']);
const PUSH_PREF_PATH = 'pushPreferences/' + ROOM;
exports.getProductionPushPreferences = onCall({region:REGION,maxInstances:2,enforceAppCheck:true},async request => {
  const role=verifiedRole(request);
  const snapshot=await getDatabase().ref(PUSH_PREF_PATH+'/'+role).get();
  const saved=snapshot.val() || {};
  return {preferences:Object.fromEntries([...PUSH_EVENTS].map(key=>[key,saved[key]!==false])),reminderDefaults:saved.reminderDefaults||null};
});
exports.setProductionPushPreference = onCall({region:REGION,maxInstances:2,enforceAppCheck:true},async request => {
  const role=verifiedRole(request);
  const {event,enabled}=request.data || {};
  if(!PUSH_EVENTS.has(event)||typeof enabled!=='boolean')
    throw new HttpsError('invalid-argument','Invalid push preference.');
  await getDatabase().ref(PUSH_PREF_PATH+'/'+role+'/'+event).set(enabled);
  return {saved:true};
});

const REMINDER_OFFSETS = new Set([0,5,15,30,60,120,240,1440,2880,4320,10080,20160]);
exports.setProductionReminderDefaults = onCall({region:REGION,maxInstances:2,enforceAppCheck:true},async request=>{
  const role=verifiedRole(request), data=request.data||{}, result={};
  for(const kind of ['task','cal']){
    const d=data[kind];
    if(!d||typeof d.enabled!=='boolean'||!Array.isArray(d.offsets)||d.offsets.length>12||!d.offsets.every(n=>REMINDER_OFFSETS.has(n)))throw new HttpsError('invalid-argument','Invalid reminder defaults.');
    result[kind]={enabled:d.enabled,offsets:[...new Set(d.offsets)],recipient:'assignee'};
  }
  await getDatabase().ref(PUSH_PREF_PATH+'/'+role+'/reminderDefaults').set(result);
  return {saved:true,defaults:result};
});

// Reuse the existing production FCM device registry and delivery mechanism.
// These listeners do not modify app data and are scoped to the production room.
async function notifyOtherRole(sender, recipient, title, body, kind, preferenceKey = kind, neutral = false) {
  if (!ROLES.has(sender) || !ROLES.has(recipient) || sender === recipient) return;
  return notifyRole(recipient,title,body,kind,preferenceKey,neutral);
}
async function removeInvalidPushToken(recipient, id, token) {
  return getDatabase().ref(`pushDevices/${ROOM}/${recipient}/${id}`).transaction(current =>
    current?.token === token ? null : undefined);
}
async function notifyRole(recipient,title,body,kind,preferenceKey=kind,neutral=false) {
  if (!ROLES.has(recipient)) return {status:'invalid_recipient'};
  if (!PUSH_EVENTS.has(preferenceKey)) return {status:'invalid_preference'};
  const preference=await getDatabase().ref(PUSH_PREF_PATH+'/'+recipient+'/'+preferenceKey).get();
  if (preference.val() === false) { logger.info('production_push_preference_disabled',{recipient,preferenceKey}); return {status:'disabled'}; }
  const snapshot = await getDatabase().ref(`pushDevices/${ROOM}/${recipient}`).get();
  const devices = Object.entries(snapshot.val() || {}).filter(([, value]) => typeof value?.token === 'string' && (value.discretion !== true || neutral === true));
  logger.info('production_push_device_count',{kind,recipient,count:devices.length});
  if (!devices.length) { logger.info('production_push_no_devices',{kind,recipient}); return {status:'no_devices'}; }
  const selected = devices.slice(0, 500);
  const response = await getMessaging().sendEachForMulticast({
    tokens: selected.map(([, value]) => value.token),
    data: {
      recipient,
      title: neutral === true ? 'Dominion' : String(title).slice(0, 100),
      body: neutral === true ? 'Neue Aktivität' : String(body).slice(0, 220),
      kind,
      neutral: neutral === true ? 'true' : 'false',
      issuedAt: String(Date.now()),
      url: 'https://jnilats33.github.io/Dominion/',
    },
    android: { priority: 'high', ...(neutral === true ? {ttl:60000} : {}) },
      webpush: { ...(neutral === true ? {headers:{TTL:'60'}} : {}), fcmOptions: { link: 'https://jnilats33.github.io/Dominion/' } },
  });
  const invalid = [];
  response.responses.forEach((result, index) => {
    if (!result.success && ['messaging/registration-token-not-registered',
      'messaging/invalid-registration-token'].includes(result.error?.code)) {
      invalid.push(selected[index]);
    }
  });
  await Promise.all(invalid.map(([id, device]) => removeInvalidPushToken(recipient, id, device.token)));
  logger.info('production_push_domain_result', {kind, recipient, successCount: response.successCount,
    failureCount: response.failureCount});
  return {status:response.failureCount===0?'accepted':response.successCount>0?'partial':'failed',successCount:response.successCount,failureCount:response.failureCount};
}

function otherRole(sender) {
  return sender === 'Master' ? 'Daisy' : sender === 'Daisy' ? 'Master' : null;
}

function newEntries(before, after) {
  const previousIds = new Set((Array.isArray(before) ? before : []).filter(Boolean).map(item => item.id));
  return (Array.isArray(after) ? after : []).filter(item =>
    item && typeof item.id === 'string' && !previousIds.has(item.id));
}

exports.notifyProductionTaskCreated = onValueWritten({
  ref: `/rooms/${ROOM}/mgmt/aufgaben`,
  instance: 'dominionapp-45bfa-default-rtdb',
  region: REGION, maxInstances: 2, retry: false,
}, async (event) => {
  const before=event.data.before.val(), after=event.data.after.val();
  const created = newEntries(before, after);
  logger.info('production_task_created_scan',{beforeArray:Array.isArray(before),afterArray:Array.isArray(after),beforeCount:Object.keys(before||{}).length,afterCount:Object.keys(after||{}).length,createdCount:created.length});
  for (const task of created.slice(0, 20)) {
    const sender = task.createdBy;
    logger.info('production_task_created_candidate',{id:task.id,sender:ROLES.has(sender)?sender:'invalid',recipient:ROLES.has(task.assignee)?task.assignee:'invalid'});
    if (!ROLES.has(sender) || task.assignee !== otherRole(sender)) { logger.info('production_task_created_skipped',{id:task.id,reason:'role_mismatch'}); continue; }
    await notifyOtherRole(sender, task.assignee, 'Neue Aufgabe für dich',
      `${sender} hat dir eine Aufgabe zugewiesen: ${task.title || 'Ohne Titel'}`, 'task', 'task', task.discreet === false);
  }
});

exports.notifyProductionCalendarChanged = onValueWritten({
  ref: `/rooms/${ROOM}/kalender`,
  instance: 'dominionapp-45bfa-default-rtdb',
  region: REGION, maxInstances: 2, retry: false,
}, async (event) => {
  const before = Array.isArray(event.data.before.val()) ? event.data.before.val() : [];
  const after = Array.isArray(event.data.after.val()) ? event.data.after.val() : [];
  const oldById = new Map(before.filter(item => item?.id).map(item => [item.id, item]));
  const notifiedGroups = new Set();
  for (const entry of after) {
    if (!entry?.id) continue;
    const previous = oldById.get(entry.id);
    const sender = previous ? entry.lastEditedBy : entry.createdBy;
    // For edits, the editor must be recorded by the client; never guess who changed it.
    if (!ROLES.has(sender) || entry.owner !== otherRole(sender)) continue;
    if (previous && ['title','date','time','endDate','endTime','owner'].every(key =>
      (previous[key] || '') === (entry[key] || ''))) continue;
    const dedupeKey = `${entry.groupId || entry.id}:${sender}:${previous ? 'edit' : 'new'}`;
    if (notifiedGroups.has(dedupeKey)) continue;
    notifiedGroups.add(dedupeKey);
    await notifyOtherRole(sender, entry.owner,
      previous ? 'Termin geändert' : 'Neuer Termin für dich',
      `${sender} hat ${previous ? 'deinen Termin geändert' : 'einen Termin eingetragen'}: ${entry.title || 'Ohne Titel'} (${entry.date || ''} ${entry.time || ''})`,
      previous ? 'calendar-updated' : 'calendar-created', 'calendar', entry.discreet === false);
  }
});


function changedRows(before,after) {
  const prev=new Map((Array.isArray(before)?before:[]).filter(x=>x?.id).map(x=>[x.id,x]));
  return (Array.isArray(after)?after:[]).filter(x=>x?.id && JSON.stringify(prev.get(x.id))!==JSON.stringify(x))
    .map(x=>({old:prev.get(x.id),item:x}));
}
function changedFields(old,item,keys) {
  return keys.some(key => JSON.stringify(old?.[key] ?? null) !== JSON.stringify(item?.[key] ?? null));
}
exports.notifyProductionShopping = onValueWritten({
  ref:`/rooms/${ROOM}/einkauf`,instance:'dominionapp-45bfa-default-rtdb',
  region:REGION,maxInstances:2,retry:false
},async event=>{
  for(const {old,item} of changedRows(event.data.before.val(),event.data.after.val()).slice(0,20)){
    if(old && !changedFields(old,item,['name','note','done']))continue;
    const actor=old?item.lastEditedBy:item.createdBy;
    if(!ROLES.has(actor))continue;
    await notifyOtherRole(actor,otherRole(actor),'Einkaufsliste',
      old?'Einkaufsartikel geändert':'Neuer Einkaufsartikel','shopping','shopping',item.discreet === false);
  }
});
exports.notifyProductionPenalty = onValueWritten({
  ref:`/rooms/${ROOM}/strafbuch`,instance:'dominionapp-45bfa-default-rtdb',
  region:REGION,maxInstances:2,retry:false
},async event=>{
  for(const {old,item} of changedRows(event.data.before.val(),event.data.after.val()).slice(0,20)){
    if(old && !changedFields(old,item,['reason','measure','resolved']))continue;
    const actor=old?item.lastEditedBy:item.createdBy;
    if(!ROLES.has(actor))continue;
    await notifyOtherRole(actor,otherRole(actor),'Strafbuch',
      old?'Strafbucheintrag geändert':'Neuer Strafbucheintrag','penalty');
  }
});
exports.notifyProductionTaskReview = onValueWritten({
  ref:`/rooms/${ROOM}/mgmt/aufgaben`,instance:'dominionapp-45bfa-default-rtdb',
  region:REGION,maxInstances:2,retry:false
},async event=>{
  const before=event.data.before.val(), after=event.data.after.val();
  const remaining=new Set((Array.isArray(after)?after:[]).filter(Boolean).map(t=>t.id));
  const removed=(Array.isArray(before)?before:[]).filter(t=>t?.id && t.assignee==='Daisy' && !remaining.has(t.id));
  if(removed.length){
    const feed=(await getDatabase().ref(`rooms/${ROOM}/activityFeed`).get()).val();
    const entries=Array.isArray(feed)?feed:[];
    for(const task of removed){
      const match=entries.find(e=>e?.eventType==='taskWithdrawn' && e.withdrawnTaskId===task.id &&
        e.actorRole==='Master' && e.recipientRole==='Daisy' &&
        typeof e.timestamp==='number' && Math.abs(Date.parse(event.time)-e.timestamp)<300000);
      if(!match)continue;
      logger.info('production_task_push_classified',{preferenceKey:'taskWithdrawn'});
      await notifyOtherRole('Master','Daisy','Aufgabenabschluss','Eine Aufgabe wurde zurückgezogen.','task-review','taskWithdrawn');
    }
  }
  for(const {old,item} of changedRows(before,after)){
    if(!old)continue;
    const actor=item.lastEditedBy;
    const closed=['done','rejected'].includes(item.status);
    if(closed){
      if(actor!=='Master' || item.assignee!=='Daisy')continue;
      if(old.status===item.status && old.closedAt===item.closedAt)continue;
      const corrected=['done','rejected'].includes(old.status);
      const key=corrected?'taskCorrected':item.status==='done'?'taskDone':'taskRejected';
      logger.info('production_task_push_classified',{preferenceKey:key});
      await notifyOtherRole('Master','Daisy','Aufgabenabschluss',
        corrected?'Ein Aufgabenabschluss wurde korrigiert.':item.status==='done'?'Eine Aufgabe wurde als erledigt abgeschlossen.':'Eine Aufgabe wurde als nicht erledigt abgeschlossen.',
        'task-review',key,item.discreet === false);
      continue;
    }
    if(old.status===item.status || actor!=='Daisy' || item.status!=='review')continue;
    logger.info('production_task_push_classified',{preferenceKey:'taskReview'});
    await notifyOtherRole('Daisy','Master','Aufgaben zur Prüfung','Eine Aufgabe wurde zur Prüfung gemeldet.','task-review','taskReview',item.discreet === false);
  }
});
exports.notifyProductionRewards = onValueWritten({
  ref:`/rooms/${ROOM}/rewardLedger`,instance:'dominionapp-45bfa-default-rtdb',
  region:REGION,maxInstances:2,retry:false
},async event=>{
  for(const {old,item} of changedRows(event.data.before.val(),event.data.after.val()).slice(0,20)){
    if(old && (old.redemption?.status === item.redemption?.status ||
        item.redemption?.status !== 'completed'))continue;
    if(!old && !item.redemption)continue;
    const actor=old?item.redemption?.completedBy:item.actorRole;
    if(!ROLES.has(actor))continue;
    await notifyOtherRole(actor,otherRole(actor),'Belohnungen und Einlösungen',
      old?'Einlösung abgeschlossen':'Neue Einlösung','rewards');
  }
});

 
// Production. Local calendar and datetime-local fields use Europe/Berlin.
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { createHash } = require('node:crypto');
const reminderZone = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function reminderTime(value) {
  if(typeof value!=='string')return NaN;
  if(/(?:Z|[+-]\d\d:\d\d)$/.test(value))return Date.parse(value);
  const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if(!m)return NaN;
  const target=Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5],+(m[6]||0));
  // Validate both possible offsets, reject nonexistent spring-forward times,
  // choose the earlier occurrence in the autumn overlap.
  for(const offset of [120,60]){
    const candidate=target-offset*60000;
    const p=Object.fromEntries(reminderZone.formatToParts(candidate).map(x=>[x.type,x.value]));
    if(Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second)===target)return candidate;
  }
  return NaN;
}
function reminderCandidates(room,now,diagnose=false){
  const result=new Map();
  for(const [kind,items] of [['taskReminder',room.mgmt?.aufgaben],['calendarReminder',room.kalender]]){
    for(const item of Object.values(items||{})){
      if(!item||typeof item.id!=='string')continue;
      const task=kind==='taskReminder';
      if(task&&!['open','overdue'].includes(item.status))continue;
      // Old single-value reminders were never active server-side: only explicit new configurations.
      const d=item.reminders;if(!d?.enabled||!Number.isSafeInteger(d.configuredAt)||d.configuredAt<=0||d.configuredAt>now)continue;
      const at=reminderTime(task?item.deadline:item.date+'T'+(item.time||'00:00'));
      if(!Number.isFinite(at))continue;
      const recipients=d.recipient==='both'?[...ROLES]:d.recipient==='assignee'?[task?item.assignee:item.owner]:[d.recipient];
      for(const offset of new Set(Object.values(d.offsets||{}))){
        if(![0,5,15,30,60,120,240,1440,2880,4320,10080,20160].includes(offset))continue;
        // An overdue task may still receive its deadline reminder, never a late advance reminder.
        if(task&&item.status==='overdue'&&offset!==0)continue;
        const due=at-offset*60000;
        if(diagnose && Math.abs(due-now)<=180000) logger.info('production_reminder_evaluation',{id:item.id,kind,offset,due,now,configuredAt:d.configuredAt||null,eligible:!(due>now||due<=now-120000||(Number.isFinite(d.configuredAt)&&due<d.configuredAt))});
        if(due>now||due<=now-120000||(Number.isFinite(d.configuredAt)&&due<d.configuredAt))continue;
        for(const recipient of recipients.filter(r=>ROLES.has(r))){
          const identity=task?item.id:(item.groupId||item.id);
          const key=createHash('sha256').update(JSON.stringify([kind,identity,at,offset,recipient])).digest('hex');
          const previous=result.get(key);
          result.set(key,{key,kind,recipient,at,due,title:String(item.title||''),id:item.id,neutral:item.discreet===false&&(!previous||previous.neutral===true)});
        }
      }
    }
  }
  return [...result.values()];
}
// Atomic deadline processing, independent of connected clients.
function applyExpiredTaskPenalties(room,now,activeSince){
  if(!Number.isSafeInteger(activeSince)||activeSince<=0||activeSince>now)return;
  if(!room||!room.mgmt?.aufgaben)return;
  const tasks=Object.values(room.mgmt.aufgaben).filter(Boolean);
  const ledger=Object.values(room.rewardLedger||{}).filter(Boolean);
  const deleted=new Set(Object.values(room.deletedRewardKeys||{}));
  const booked=new Set(ledger.map(row=>row.id));
  let changed=false;
  for(const task of tasks){
    if(task.assignee!=='Daisy'||task.taskKind==='personal'||task.status!=='open'||!task.id||!task.deadline)continue;
    const deadline=reminderTime(task.deadline);
    if(!Number.isFinite(deadline)||deadline<activeSince||deadline>=now)continue;
    const key='task:'+task.id+':late:'+(task.cycle||0);
    if(deleted.has(key))continue;
    const points=Number(task.minusPoints||0);
    if(!Number.isFinite(points)||points<0)continue;
    task.status='overdue';
    task.history=[...Object.values(task.history||{}).filter(Boolean),{event:'Frist überschritten',at:now}];
    if(points>0&&!booked.has(key)){
      ledger.push({id:key,amount:-points,description:'Frist überschritten: '+task.title,timestamp:now,actorRole:'Master'});
      booked.add(key);
    }
    changed=true;
  }
  if(!changed)return;
  room.rewardLedger=ledger;
  return room;
}

exports.sendProductionReminders = onSchedule({schedule:'every 1 minutes',timeZone:'Europe/Berlin',region:REGION,maxInstances:1,retryCount:0},async()=>{
  const db=getDatabase(),now=Date.now();
  const roomRef=db.ref('rooms/'+ROOM), ledger=db.ref('reminderDispatch/'+ROOM);
  const activation=(await db.ref('deadlineProcessing/'+ROOM+'/activeSince').get()).val();
  if(Number.isSafeInteger(activation)&&activation>0&&activation<=now){
    await roomRef.transaction(current=>applyExpiredTaskPenalties(current,now,activation));
  }
  const room=(await roomRef.get()).val()||{};
  for(const candidate of reminderCandidates(room,now,true)){
    logger.info('production_reminder_candidate',{id:candidate.id,kind:candidate.kind,recipient:candidate.recipient,due:candidate.due});
    // Recheck current item and recipient before claiming a delivery.
    const current=(await roomRef.get()).val()||{};
    const fresh=reminderCandidates(current,Date.now()).find(x=>x.key===candidate.key);
    if(!fresh){logger.info('production_reminder_skipped',{id:candidate.id,reason:'recheck',due:candidate.due});continue;}
    const claim=await ledger.child(candidate.key).transaction(v=>v==null?{claimedAt:now}:undefined);
    if(!claim.committed){logger.info('production_reminder_skipped',{id:candidate.id,reason:'already_claimed',due:candidate.due});continue;}
    try{
      const outcome=await notifyRole(candidate.recipient,candidate.kind==='taskReminder'?'Aufgabenerinnerung':'Terminerinnerung',fresh.title,fresh.kind,fresh.kind,fresh.neutral===true);
      await ledger.child(candidate.key).update({outcome,finishedAt:Date.now()});
      logger.info('production_reminder_outcome',{key:candidate.key,...outcome});
    }catch(error){
      logger.error('production_reminder_delivery_failed',{key:candidate.key,error:String(error)});
      await ledger.child(candidate.key).update({outcome:{status:'uncertain'},finishedAt:Date.now()});
    }
  }
  const old=await ledger.orderByChild('claimedAt').endAt(now-30*86400000).limitToFirst(100).get();
  if(old.exists()){const updates={};old.forEach(x=>{updates[x.key]=null;});await ledger.update(updates);}
});

exports.notifyProductionRuleApplications = onValueWritten({ref:`/rooms/${ROOM}/mgmtApplications`,instance:'dominionapp-45bfa-default-rtdb',region:REGION,maxInstances:2,retry:false},async event=>{
  const before=new Map(Object.values(event.data.before.val()||{}).filter(Boolean).map(a=>[a.id,a]));
  for(const a of Object.values(event.data.after.val()||{}).filter(Boolean)){
    if(a.category!=='regeln'||typeof a.id!=='string')continue;
    const author=a.submittedBy||a.history?.[0]?.role||a.item?.createdBy;
    if(author!=='Daisy')continue;
    const old=before.get(a.id);
    if(old?.status===a.status)continue;
    const title=String(a.item?.title||'Regel');
    if(a.status==='pending')await notifyRole('Master','Regelvorschlag zur Prüfung',title,'rules');
    else if(['approved','rejected','revision'].includes(a.status)&&old?.status==='pending')
      await notifyRole('Daisy',({approved:'Regelvorschlag freigegeben',rejected:'Regelvorschlag abgelehnt',revision:'Regelvorschlag: Nachbesserung'})[a.status],title,'rules');
  }
});

// Catalog applications are distinct from penalty ledger and reward redemption events.
exports.notifyProductionCatalogApplications = onValueWritten({ref:`/rooms/${ROOM}/mgmtApplications`,instance:'dominionapp-45bfa-default-rtdb',region:REGION,maxInstances:2,retry:false},async event=>{
  const before=new Map(Object.values(event.data.before.val()||{}).filter(Boolean).map(a=>[a.id,a]));
  for(const a of Object.values(event.data.after.val()||{}).filter(Boolean)){
    const kind=a.category==='strafen'?'penalty':a.category==='belohnungen'?'rewards':null;
    if(!kind||typeof a.id!=='string')continue;
    const author=a.submittedBy||a.history?.[0]?.role||a.item?.createdBy;
    if(author!=='Daisy')continue;
    const old=before.get(a.id);
    if(old?.status===a.status)continue;
    const label=kind==='penalty'?'Strafantrag':'Belohnungsantrag';
    if(a.status==='pending')await notifyRole('Master',label,'Neuer Antrag zur Prüfung',kind);
    else if(['approved','rejected','revision'].includes(a.status)&&old?.status==='pending')
      await notifyRole('Daisy',label,({approved:'Antrag freigegeben',rejected:'Antrag abgelehnt',revision:'Nachbesserung erforderlich'})[a.status],kind);
  }
});

exports.notifyProductionRuleChanges = onValueWritten({ref:`/rooms/${ROOM}/ruleHistory`,instance:'dominionapp-45bfa-default-rtdb',region:REGION,maxInstances:2,retry:false},async event=>{
  const before=new Set(Object.values(event.data.before.val()||{}).filter(Boolean).map(a=>a.id));
  for(const entry of Object.values(event.data.after.val()||{}).filter(Boolean)){
    if(!entry.id||before.has(entry.id)||entry.action==='Antrag freigegeben')continue;
    if(!['Master','Daisy'].includes(entry.role))continue;
    const recipient=entry.role==='Master'?'Daisy':'Master';
    const changes=Object.values(entry.changes||{}).filter(Boolean);
    const title=changes.find(x=>entry.id.startsWith('rule-history-'+x.id+'-'))?.title||'Regelwerk';
    await notifyRole(recipient,'Regelwerk: '+String(entry.action||'Geändert'),String(title),'rules');
  }
});

