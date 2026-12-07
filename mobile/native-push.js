(function () {
  const cap = window.Capacitor;
  if (!cap?.isNativePlatform() || cap.getPlatform() !== 'android') return;
  const plugin = cap.Plugins.DominionPush;
  async function nativeCallable(app, name, data, check = null, valid = null) {
    if (!['registerProductionPushDevice','unregisterProductionPushDevice','getProductionPushPreferences','setProductionPushPreference','setProductionReminderDefaults','setProductionPushDeviceDiscretion'].includes(name)) throw new Error('Unsupported callable');
    const user = app.auth().currentUser;
    if (!user) throw new Error('No session');
    const auth = await user.getIdToken();
    check = check || await cap.Plugins.DominionAppCheck.getToken();
    if (!check?.token || user !== app.auth().currentUser || (valid && !valid())) throw new Error('Session changed or AppCheck unavailable');
    const response = await cap.Plugins.CapacitorHttp.post({
      url: 'https://europe-west1-dominionapp-45bfa.cloudfunctions.net/' + name,
      headers: {'Content-Type':'application/json', Authorization:'Bearer ' + auth, 'X-Firebase-AppCheck':check.token},
      data: {data: data ?? {}}, disableRedirects:true, connectTimeout:10000, readTimeout:15000, responseType:'json'
    });
    const body = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
    if (response.status !== 200 || body?.error || !body || !('result' in body)) {
      const error = new Error('Callable failed');
      error.code = body?.error?.status || 'HTTP_' + response.status;
      throw error;
    }
    return {data:body.result};
  }
  let generation = 0;
  let binding = null;
  let queue = Promise.resolve();
  let optedIn = localStorage.getItem('dominion-native-push-enabled') === 'yes';
  function enqueue(fn) {
    const run = queue.catch(() => {}).then(fn);
    queue = run;
    return run;
  }
  const bindingKey = 'dominion-native-push-binding-v1';
  function savedBinding() {
    try { return JSON.parse(localStorage.getItem(bindingKey)||'null'); } catch (_) { return null; }
  }
  const pendingKey = 'dominion-native-push-pending-v1';
  function pendingBinding() {
    try { return JSON.parse(localStorage.getItem(pendingKey)||'null'); } catch (_) { return null; }
  }
  async function cleanup(previous) {
    if (!previous) return true;
    const app = previous.app || roleApps.get(previous.role);
    if (!app?.auth().currentUser) return false;
    try {
      const reply = await nativeCallable(app,'unregisterProductionPushDevice',{token:previous.token,deviceId:previous.deviceId});
      if (reply.data?.unregistered !== true) return false;
      const saved = savedBinding();
      if (saved?.token === previous.token && saved?.deviceId === previous.deviceId && saved?.role === previous.role)
        localStorage.removeItem(bindingKey);
      const pending = pendingBinding();
      if (pending?.token === previous.token && pending?.deviceId === previous.deviceId && pending?.role === previous.role)
        localStorage.removeItem(pendingKey);
      return true;
    } catch (_) { return false; }
  }
  function invalidate() {
    generation++;
    const previous = binding;
    binding = null;
    const local = plugin.deactivate();
    return enqueue(async () => {
      await local;
      const pending = pendingBinding();
      const pendingCleaned = await cleanup(pending);
      const previousCleaned = await cleanup(previous || savedBinding());
      if (!pendingCleaned || !previousCleaned) console.warn('Native push deregistration pending');
    });
  }
  async function register(prompt) {
    const epoch = generation;
    return enqueue(async () => {
      if (epoch !== generation) return;
      await plugin.deactivate();
      if (!optedIn && !prompt) return;
      const uncertain = pendingBinding();
      const previous = savedBinding();
      const uncertainCleaned = await cleanup(uncertain);
      const previousCleaned = await cleanup(previous);
      const cleaned = uncertainCleaned && previousCleaned;
      if (!cleaned) console.warn('Previous native registration requires atomic replacement');
      if (epoch !== generation) return;
      let app;
      try { app = roleFirebaseApp(); } catch (_) { return; }
      const user = app.auth().currentUser;
      const role = currentRole;
      const valid = () => {
        try { return epoch === generation && app === roleFirebaseApp() && user === app.auth().currentUser; }
        catch (_) { return false; }
      };
      if (!user || !valid()) return;
      let step = 'N1: Android/FCM';
      try {
        const result = await plugin.enable();
        if (!valid()) return;
        const prefs = getDevicePrefs();
        if (!prefs.nativePushDeviceId) {
          prefs.nativePushDeviceId = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2,'0')).join('');
          saveDevicePrefs(prefs);
        }
        if ((!uncertainCleaned && uncertain?.deviceId !== prefs.nativePushDeviceId) || (!previousCleaned && previous?.deviceId !== prefs.nativePushDeviceId)) {
          setPushPermissionStatus('PROD-Push deaktiviert: frühere Geräte-ID muss bereinigt werden',false);
          return;
        }
        step = 'N2: AppCheck';
        const check = await cap.Plugins.DominionAppCheck.getToken();
        if (!check?.token) throw new Error('AppCheck token unavailable');
        if (!valid()) return;
        step = 'N3: Serverregistrierung';
        // Keep the previous binding until the atomic server replacement is confirmed.
        const next = {role,token:result.token,deviceId:prefs.nativePushDeviceId};
        localStorage.setItem(pendingKey, JSON.stringify(next));
        const reply = await nativeCallable(app, 'registerProductionPushDevice', {
          token: result.token, deviceId: prefs.nativePushDeviceId
        }, check, valid);
        if (reply.data?.registered !== true) throw new Error('Registration not confirmed');
        localStorage.setItem(bindingKey, JSON.stringify(next));
        localStorage.removeItem(pendingKey);
        if (!valid()) {
          await cleanup({app,...next});
          return;
        }
        binding = {app,role,token:result.token,deviceId:prefs.nativePushDeviceId};
        step = 'N4: Native Freigabe';
        const mode = typeof discretionEnabled === 'function' ? discretionEnabled() : true;
        await plugin.setDiscretion({enabled:mode});
        if (!valid()) { await plugin.deactivate(); return; }
        await plugin.confirmRegistration({token: result.token, role});
        if (!valid()) { await plugin.deactivate(); return; }
        syncDiscretion(typeof discretionEnabled === 'function' ? discretionEnabled() : true).catch(()=>{});
        optedIn = true;
        localStorage.setItem('dominion-native-push-enabled','yes');
        setPushPermissionStatus('Nativer PROD-Push registriert',true);
      } catch (error) {
        await plugin.deactivate();
        const code = String(error?.code || '').replace(/[^a-zA-Z0-9_/-]/g,'').slice(0,80);
        if (valid()) {
          setPushPermissionStatus(step + ' fehlgeschlagen' + (code ? ' (' + code + ')' : ''),false);
          if (typeof showToast === 'function') showToast(step + ' fehlgeschlagen' + (code ? ' (' + code + ')' : ''),'error');
        }
      }
    });
  }
  function syncDiscretion(enabled) {
    const epoch=generation, expected=binding;
    return enqueue(async()=>{
      if(!expected||epoch!==generation||binding!==expected||currentRole!==expected.role)return;
      const valid=()=>epoch===generation&&binding===expected&&currentRole===expected.role&&typeof discretionEnabled==='function'&&discretionEnabled()===enabled;
      if(!valid())return;
      const reply=await nativeCallable(expected.app,'setProductionPushDeviceDiscretion',{token:expected.token,deviceId:expected.deviceId,enabled},null,valid);
      if(reply.data?.saved!==true)throw new Error('Device preference not confirmed');
    });
  }
  window.DominionNativePush = {invalidate, register, syncDiscretion, prepareCallable(app) {
    const user = app.auth().currentUser;
    const role = currentRole;
    const valid = () => { try { return role === currentRole && app === roleFirebaseApp() && user === app.auth().currentUser; } catch (_) { return false; } };
    if (!user || !valid()) throw new Error('Session changed');
    return {httpsCallable: name => async data => {
      if (!valid()) throw new Error('Session changed');
      const reply = await nativeCallable(app, name, data, null, valid);
      if (!valid()) throw new Error('Session changed');
      return reply;
    }};
  }};
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && optedIn) register(false).catch(() => {});
  });
  invalidate().then(() => register(false)).catch(() => {});
})();
