const monitorTransferPrefix = 'buaa-monitor-publish-draft-v1:';
const monitorTransferKey = id => monitorTransferPrefix+id;
const monitorTransferExpiry = key => Number(key.slice(monitorTransferPrefix.length).split('-')[0]);
const validMonitorTransfer = id => /^\d{13}-[0-9a-f-]{36}$/.test(id || '');
const monitorPublishPage = 'https://buaavolunteer.cpolar.top/volunteer-monitor/publish.html';
const originalPublishPage = 'https://liuhaoyuray.github.io/buaa-team-schedule-2026/volunteer-monitor/publish.html';

function openVolunteerMonitorBridge() {
  if ([monitorPublishPage,originalPublishPage].includes(location.href.split(/[?#]/)[0]) && window.top === window.self) {
    document.addEventListener('buaa-monitor-publish-request', async event => {
      let message;
      try { message = JSON.parse(event.detail); } catch { return; }
      const {id,type} = message || {};
      if (!validMonitorTransfer(id) || !['read','clear'].includes(type)) return;
      const reply = data => document.dispatchEvent(new CustomEvent('buaa-monitor-publish-result',{
        detail:JSON.stringify({id,type,...data}),
      }));
      try {
        const key = monitorTransferKey(id);
        if (monitorTransferExpiry(key) < Date.now() || type==='clear') {
          await GM.deleteValue(key);
          return reply({state:'cleared'});
        }
        return reply(await GM.getValue(key) || {state:'missing'});
      } catch {
        reply({state:'error',message:'无法读取篡改猴中的采集批次。'});
      }
    });
    return;
  }
  document.addEventListener('buaa-volunteer-monitor-request', async event => {
    let message;
    try { message = JSON.parse(event.detail); } catch { return; }
    if (!/^[a-zA-Z0-9-]{1,90}$/.test(message?.id || '')) return;
    const reply = data => document.dispatchEvent(new CustomEvent('buaa-volunteer-monitor-result', {
      detail: JSON.stringify({id: message.id, ...data}),
    }));
    try {
      if (message.type === 'read') {
        const [roster, report, progress, scope] = await Promise.all([
          GM.getValue(monitorKeys.roster), GM.getValue(monitorKeys.report),
          GM.getValue(monitorKeys.progress), GM.getValue(monitorKeys.scope),
        ]);
        reply({
          roster: roster?.revision !== message.roster ? roster : undefined,
          report: report?.revision !== message.report ? report : undefined,
          progress, enabled: scope?.enabled ?? true,
        });
      } else if (message.type === 'scope') {
        const {revision, enabled, uids, confirmed = {}} = message;
        if (typeof revision !== 'string' || typeof enabled !== 'boolean' ||
          !Array.isArray(uids) || uids.length > 30000 ||
          uids.some(uid => typeof uid !== 'string' || uid.length > 100) ||
          typeof confirmed !== 'object' || !confirmed || Array.isArray(confirmed) ||
          Object.entries(confirmed).some(([uid, id]) => uid.length > 100 || typeof id !== 'string' || id.length > 20)) return;
        const old = await GM.getValue(monitorKeys.scope);
        if (!old || old.revision !== revision || old.enabled !== enabled || old.uids.length !== uids.length ||
            old.uids.some((uid, index) => uid !== uids[index]) || JSON.stringify(old.confirmed || {}) !== JSON.stringify(confirmed)) {
          await GM.setValue(monitorKeys.scope, {revision, enabled, uids, confirmed, schoolAt: Date.now()});
        }
        reply({enabled});
      }
    } catch (error) { reply({error: error.message || '本机同步存储暂不可用。'}); }
  });
}
