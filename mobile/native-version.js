(function () {
  const cap = window.Capacitor;
  if (!cap || !cap.isNativePlatform || !cap.isNativePlatform() || cap.getPlatform() !== 'android') return;
  const panel = document.getElementById('settings-panel-basics');
  if (!panel || document.getElementById('native-app-version-card')) return;
  const card = document.createElement('div');
  card.id = 'native-app-version-card';
  card.className = 'p-4 rounded-2xl bg-white/[0.03] border border-slate-800 space-y-2';
  const heading = document.createElement('h3');
  heading.className = 'font-semibold text-sm text-white';
  heading.textContent = 'Android-App';
  const status = document.createElement('p');
  status.className = 'text-xs text-slate-300';
  status.textContent = 'Version wird ermittelt …';
  const button = document.createElement('button');
  button.className = 'px-5 py-2.5 rounded-xl gold-gradient font-semibold text-xs';
  button.textContent = 'Auf Updates prüfen';
  button.disabled = true;
  const updateStatus = document.createElement('p');
  updateStatus.className = 'text-xs text-slate-300';
  const notes = document.createElement('div');
  notes.className = 'text-xs text-slate-300 space-y-1';
  notes.hidden = true;
  const install = document.createElement('button');
  install.className = 'px-5 py-2.5 rounded-xl gold-gradient font-semibold text-xs';
  install.textContent = 'Update herunterladen und installieren';
  install.hidden = true;
  let pending = null;
  card.append(heading, status, button, updateStatus, notes, install);
  let installed = null;
  button.addEventListener('click', async () => {
    button.disabled = true;
    pending = null;
    install.hidden = true;
    notes.replaceChildren();
    notes.hidden = true;
    updateStatus.textContent = 'Update-Status wird geprüft …';
    let stage = 'D2: Firebase-Sitzung';
    let httpStatus = null;
    try {
      const app = roleFirebaseApp();
      const user = app.auth().currentUser;
      if (!user) throw new Error('No session');
      stage = 'D3: Anmeldetoken';
      const token = await user.getIdToken();
      if (app !== roleFirebaseApp() || user !== app.auth().currentUser) throw new Error('Session changed');
      stage = 'D4: Storage-Netzwerkzugriff';
      const response = await cap.Plugins.CapacitorHttp.get({
        url: 'https://firebasestorage.googleapis.com/v0/b/dominionapp-45bfa.firebasestorage.app/o/updates%2Fproduction%2Fmanifest.json?alt=media',
        headers: { Authorization: 'Firebase ' + token, 'Cache-Control': 'no-cache' },
        disableRedirects: true, connectTimeout: 10000, readTimeout: 10000, responseType: 'json'
      });
      httpStatus = response.status;
      stage = 'D5: Storage-HTTP-Antwort';
      if (response.status !== 200) throw new Error('HTTP error');
      stage = 'D6: Manifest lesen';
      const manifest = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
      if (app !== roleFirebaseApp() || user !== app.auth().currentUser) throw new Error('Session changed');
      stage = 'D7: Manifest validieren';
      if (manifest.schemaVersion !== 1 || manifest.channel !== 'production' || manifest.packageName !== installed.packageName || !Number.isSafeInteger(manifest.versionCode) || manifest.versionCode < 1 || typeof manifest.available !== 'boolean') throw new Error('Invalid manifest');
      if (!manifest.available || manifest.versionCode <= installed.versionCode) {
        updateStatus.textContent = 'Versionsabfrage erfolgreich. Kein freigegebenes neueres Update.';
        return;
      }
      if (!/^[a-f0-9]{64}$/.test(manifest.sha256 || '') || manifest.versionCode > 2147483647 ||
          typeof manifest.versionName !== 'string' || !/^\d+\.\d+(\.\d+)?$/.test(manifest.versionName)) throw new Error('Invalid release');
      updateStatus.textContent = 'Update ' + manifest.versionName + ' verfügbar.';
      const releaseNotes = Array.isArray(manifest.releaseNotes)
        ? manifest.releaseNotes.filter(n => typeof n === 'string' && n.trim()).slice(0,30).map(n => n.slice(0,500))
        : [];
      if (releaseNotes.length) {
        const label = document.createElement('p');
        label.className = 'font-semibold';
        label.textContent = 'Neuerungen in ' + manifest.versionName;
        const list = document.createElement('ul');
        list.className = 'list-disc pl-5 space-y-1';
        for (const note of releaseNotes) {
          const li = document.createElement('li');
          li.textContent = note;
          list.append(li);
        }
        notes.append(label, list);
        notes.hidden = false;
      }
      pending = {app, user, manifest};
      install.hidden = false;
    } catch (e) {
      updateStatus.textContent = 'Update-Vorgang fehlgeschlagen (' + stage + (httpStatus === null ? '' : ', HTTP ' + httpStatus) + ').';
    } finally { button.disabled = false; }
  });
  install.addEventListener('click', async () => {
    if (!pending || install.disabled || button.disabled) return;
    const {app, user, manifest} = pending;
    if (app !== roleFirebaseApp() || user !== app.auth().currentUser) {
      pending = null;
      install.hidden = true;
      notes.hidden = true;
      updateStatus.textContent = 'Sitzung geändert. Bitte erneut auf Updates prüfen.';
      return;
    }
    install.disabled = true;
    button.disabled = true;
    try {
      const freshToken = await user.getIdToken();
      if (app !== roleFirebaseApp() || user !== app.auth().currentUser) throw new Error('Session changed');
      updateStatus.textContent = 'APK wird heruntergeladen und geprüft …';
      const result = await cap.Plugins.DominionUpdate.installUpdate({token: freshToken, sha256: manifest.sha256, versionCode: manifest.versionCode});
      updateStatus.textContent = result.permissionRequired
        ? 'Bitte Installation aus dieser Quelle erlauben, zurückkehren und erneut auf Updates prüfen.'
        : 'APK geprüft. Bitte Installation im Android-Dialog bestätigen.';
    } catch (e) {
      updateStatus.textContent = 'Update konnte nicht vorbereitet werden. Bitte erneut auf Updates prüfen.';
    } finally {
      pending = null;
      install.hidden = true;
      install.disabled = false;
      button.disabled = false;
    }
  });
  panel.prepend(card);
  Promise.resolve().then(() => cap.Plugins.DominionUpdate.getVersion()).then(info => {
    if (info.packageName !== 'app.dominion.mobile' || !Number.isSafeInteger(info.versionCode) || typeof info.versionName !== 'string') throw new Error('Invalid version');
    installed = info;
    button.disabled = false;
    status.textContent = 'Installierte Version: ' + info.versionName + ' (Build ' + info.versionCode + ') · PROD';
  }).catch(() => {
    status.textContent = 'Installierte Android-Version konnte nicht ermittelt werden.';
  });
})();
